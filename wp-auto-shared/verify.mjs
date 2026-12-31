// Offline source checks only. Never load a runtime, credentials, a database or a site.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function requireTrue(ok, label) {
  if (!ok) throw new Error('Mismatch: ' + label);
}
export function equal(actual, expected, label) {
  requireTrue(JSON.stringify(actual) === JSON.stringify(expected), label);
}
export const sha = data => createHash('sha256').update(data).digest('hex');
export const read = path => readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
export const json = data => JSON.stringify(data, null, 2) + '\n';

function part(source, pattern, label) {
  const match = source.match(pattern);
  requireTrue(match, label);
  return match[1];
}
const strings = text => [...text.matchAll(/'([^']+)'/g)].map(m => m[1]);
const fields = text => [...text.matchAll(/'(\w+)'\s*=>/g)].map(m => m[1]).sort();
const scopeList = text => strings(text).filter(s => s.startsWith('mcp:'));
const list = (source, pattern) => [...source.matchAll(pattern)].map(m => m.slice(1));
const has = (text, token, label) => requireTrue(text.includes(token), label);

export function contract(side, root, spec, words) {
  const file = name => read(join(root, name));
  requireTrue(['platform','connector'].includes(side), 'project role');
  const { tools, scopes, proofFields, resource, proof, revocations, consentAction, protocol } = spec;
  for (const version of [spec.platform,spec.connector]) requireTrue(/^\d+\.\d+\.\d+$/.test(version),'project version');
  equal(spec.version, 1, 'schema version');
  equal([tools.length, new Set(tools.map(t => t[0])).size, scopes.length], [23, 23, 5], 'frozen base catalog');
  equal([...new Set(tools.map(t => t[1]))], scopes, 'ordered scope ceiling');
  equal(words.languages, ['en', 'zh-CN'], 'languages');
  equal(Object.keys(words.permissions), scopes, 'permission descriptions');
  requireTrue(/^[a-z.-]+$/.test(words.storage), 'preference key');
  for (const handoff of [spec.pairing,spec.consent]) {
    requireTrue(/^\/v1\/[a-z/]+$/.test(handoff.path) && /^[a-z]+$/.test(handoff.fragment),'handoff');
  }
  const assets = side === 'platform' ? 'packages/platform-ui/assets/' : 'src/Admin/assets/';
  const assetHashes = {};
  for (const name of ['brandIcon.svg','wpCore.webp','inter.woff2']) {
    const path = join(root, assets, name);
    assetHashes[name] = sha(name.endsWith('.svg') ? read(path) : readFileSync(path));
  }
  if (side === 'platform') {
    equal(JSON.parse(file('package.json')).version, spec.platform, 'platform version');
    const types = file('packages/contracts/src/index.ts');
    equal(list(types, /\['(wp-auto\/[^']+)', '(mcp:[^']+)'\]/g), tools, 'TS tool bindings');
    equal(strings(part(types, /McpScopeSchema = z.enum\(\[([^\]]+)\]/, 'TS scope schema')), scopes, 'TS scope order');
    const auth = file('apps/authorization-service/src/server.ts');
    const provider = file('packages/oauth-provider/src/index.ts');
    for (const [body, pattern] of [[auth,/const mcpScopeOrder = \[([^\]]+)\]/],
      [provider,/const mcpScopes = \[([^\]]+)\]/],[provider,/OAuthScopeSchema = z.enum\(\[([^\]]+)\]/]]) {
      equal(scopeList(part(body, pattern, 'OAuth scopes')), scopes, 'OAuth scopes');
    }
    const control = file('apps/control-api/src/server.ts');
    const main = file('apps/control-api/src/main.ts');
    for (const [name, key] of [['pairing','pairingStartScript'],['consent','consentCompleteScript']]) {
      const flow = spec[name];
      has(control, "app.get('" + flow.path + "',", name + ' route');
      const block = part(control, new RegExp('const ' + key + ' = `([^`]+)`'), name + ' script');
      has(block, "URLSearchParams(location.hash.slice(1)).get('" + flow.fragment + "')", name + ' fragment');
      equal(list(block, /typeof input\.(\w+) !== 'string'/g).flat().sort(), [...flow.fields].sort(), name + ' input fields');
      has(block, "method: 'POST'", name + ' post');
    }
    has(main, "'/wp-admin/admin-post.php?action=" + consentAction + "'", 'WordPress consent path');
    has(main, 'consentUrl.hash = new URLSearchParams({ request:', 'consent request fragment');
    const pairing = file('packages/pairing/src/index.ts');
    has(pairing, "PAIRING_PROTOCOL_VERSION = '" + protocol + "'", 'pairing version');
    has(pairing, "new URL('" + proof + "', resourceUrl.origin)", 'proof route');
    has(pairing, "method: 'POST'", 'proof method');
    const params = part(pairing, /const body = Buffer.from\(JSON.stringify\(\{([^}]+)\}/, 'proof body');
    equal(list(params, /^\s*(\w+)(?::.*)?$/gm).flat().sort(), proofFields, 'proof request fields');
    const worker = file('apps/authorization-service/src/revocation-worker.ts');
    has(worker, "parsed.pathname !== '" + resource + "'", 'resource');
    has(worker, "new URL('" + revocations + "', parsed.origin)", 'revocation route');
    has(worker, "method: 'POST'", 'revocation method');
    has(file('packages/platform-ui/src/language.ts'), "const preference = '" + words.storage + "'", 'console preference');
    for (const id of Object.keys(words.common)) {
      const consumer = id === 'connected' ? file('apps/control-api/src/ui.ts') : auth;
      for (const index of [0, 1]) has(consumer, 'sharedCopy.' + id + '[' + index + ']', 'platform label ' + id);
    }
    has(auth, 'Object.hasOwn(permissionCopy, scope)', 'permission view');
  } else {
    has(file('wepuu-auto-connector.php'), "define( 'WP_AUTO_CONNECTOR_VERSION', '" + spec.connector + "' );", 'plugin version');
    const policy = file('src/OAuth/ScopePolicy.php');
    equal(list(policy, /'(wp-auto\/[^']+)'\s*=>\s*'(mcp:[^']+)'/g), tools, 'PHP tool bindings');
    const verifier = file('src/Grants/ConsentRequestVerifier.php');
    equal(strings(part(verifier, /const SCOPES\s*=\s*array\(([^)]+)\)/, 'PHP scopes')), scopes, 'PHP scope order');
    for (const [path, expected] of [['Mcp/McpServerRegistrar', resource],['Pairing/PairingRestController', proof],['OAuth/RevocationController', revocations]]) {
      const source = file('src/' + path + '.php');
      const ns = part(source, /const ROUTE_NAMESPACE\s*=\s*'([^']+)'/, path);
      const route = part(source, /const ROUTE\s*=\s*'([^']+)'/, path);
      equal('/wp-json/' + ns + '/' + route, expected, path);
      if (expected !== resource) requireTrue(/register_rest_route\(\s*self::ROUTE_NAMESPACE,\s*'\/' \. self::ROUTE,\s*array\(\s*'methods'\s*=>\s*'POST'/.test(source), path + ' method');
    }
    const state = file('src/Pairing/PairingStateRepository.php');
    equal(strings(part(state, /\$expected_keys = array\(([^)]+)\)/, 'proof keys')), proofFields, 'PHP proof fields');
    has(state, "'" + protocol + "' !== $request['protocol_version']", 'PHP protocol');
    const start = file('src/Pairing/AdminPairingController.php');
    const consent = file('src/Grants/ConsentController.php');
    for (const [source, flow] of [[start,spec.pairing],[consent,spec.consent]]) {
      has(source, "'" + flow.path + '#' + flow.fragment + "='", 'plugin handoff');
    }
    equal(fields(part(start, /\$payload = SiteIdentity::base64url_encode\(([\s\S]+?)\n\s*\);/, 'payload')), [...spec.pairing.fields].sort(), 'plugin pairing fields');
    equal(fields(part(consent, /\$result = array\(([\s\S]+?)\n\s*\);/, 'decision')), [...spec.consent.fields].sort(), 'plugin consent fields');
    for (const prefix of ['admin_post_','admin_post_nopriv_']) has(consent, "'" + prefix + consentAction + "'", 'consent hook');
    has(consent, "p.get('request')", 'consent fragment');
    equal(list(consent, /'(mcp:[^']+)'\s*=> Vocabulary::pair\( '(mcp:[^']+)' \)/g),
      scopes.map(scope => [scope,scope]), 'plugin scope labels');
    const ids = new Set([...Object.keys(words.connector), ...Object.keys(words.common), ...scopes]);
    const used = new Set();
    for (const name of ['Admin/Screen','Admin/AdminPage','Grants/ConsentController','Publishing']) {
      const php = file('src/' + name + '.php');
      for (const [key] of list(php, /Vocabulary::pair\( '([^']+)' \)/g)) used.add(key);
    }
    equal([...used].sort(), [...ids].sort(), 'missing or unused plugin vocabulary');
    equal(part(file('src/Admin/assets/connector.js'),/const key\s*= '([^']+)'/, 'plugin key'),words.storage,'plugin preference');
  }
  return assetHashes;
}
