import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { CompactSign, exportJWK, generateKeyPair, importJWK, jwtVerify } from 'jose';
import { createAccountAuth, ACCOUNT_AUTH_CLIENT_IP_HEADER, ACCOUNT_AUTH_DELIVERY_ID_HEADER } from '../../account-auth/src/index.js';
import { GrantService } from '@wepuu/pairing';
import { JoseOAuthConsentBootstrapVerifier, localPkcs8KeyCustodyFromEnvironment } from '@wepuu/key-custody';
import { buildControlApi, BetterAuthAccountIdentityProvider, PostgresControlStore } from '../../../apps/control-api/src/server.js';
import { startAuthorizationService } from '../../../apps/authorization-service/src/server.js';
import { GrantViewRepository, PostgresAccountAuthLinkStore, PostgresAccountWorkspaceStore, PostgresGrantRepository,
  PostgresOAuthClientRepository, PostgresSecurityAuditSink, PostgresSigningKeyRepository, SiteRepository } from '../src/index.js';
import { p3dDatabaseUrl, p3dFixture } from './p3d-fixture.js';

const issuer = 'https://auth.tenant-p3d.example.test';
const otherClient = 'wepuu-p3d-secondary';
const fixtureResources = ['https://a.tenant-p3d.example.test/wp-json/wp-auto/mcp', 'https://b.tenant-p3d.example.test/wp-json/wp-auto/mcp'];
const sites = ['site_P3D_TENANT_A', 'site_P3D_TENANT_B'];
const grants = ['grant_P3D_TENANT_A', 'grant_P3D_TENANT_B'];

class Browser {
  readonly cookies = new Map<string, { value: string; path: string; name: string }>();
  constructor(readonly base: string) {}
  accept(response: Response): void {
    for (const raw of response.headers.getSetCookie()) {
      const parts = raw.split(';');
      const pair = parts[0] ?? '';
      const pos = pair.indexOf('=');
      const name = pair.slice(0, pos);
      const value = pair.slice(pos + 1);
      const path = parts.find((p) => p.trim().toLowerCase().startsWith('path='))?.trim().slice(5) ?? '/';
      const key = `${name}:${path}`;
      if (value === '' || parts.some((p) => p.trim().toLowerCase() === 'max-age=0')) this.cookies.delete(key);
      else this.cookies.set(key, { value, path, name });
    }
  }
  async request(path: string, form?: URLSearchParams): Promise<Response> {
    const url = new URL(path, issuer);
    assert.equal(url.origin === issuer, true, 'local_request_origin');
    const cookie = [...this.cookies.values()].filter((entry) => url.pathname === entry.path
      || url.pathname.startsWith(entry.path.endsWith('/') ? entry.path : `${entry.path}/`))
      .map((entry) => `${entry.name}=${entry.value}`).join('; ');
    const response = await fetch(`${this.base}${url.pathname}${url.search}`, {
      method: form === undefined ? 'GET' : 'POST', redirect: 'manual',
      headers: { host: new URL(issuer).host, 'x-forwarded-host': new URL(issuer).host,
        'x-forwarded-proto': 'https', cookie,
        ...(form === undefined ? {} : { 'content-type': 'application/x-www-form-urlencoded',
          ...(url.pathname.startsWith('/interaction/') ? { origin: issuer } : {}) }) },
      ...(form === undefined ? {} : { body: form }), signal: AbortSignal.timeout(10_000)
    });
    this.accept(response);
    return response;
  }
  cookie(): string {
    return [...this.cookies.values()].filter((c) => c.name === '__Host-wepuu_session')
      .map((entry) => `${entry.name}=${entry.value}`).join('; ');
  }
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address !== null && typeof address !== 'string');
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

const options = { skip: p3dDatabaseUrl === undefined, timeout: 120_000 };
test('P3-D real Control/Authorization HTTP and Provider reject cross-account Tenant Consent, Code and Session substitution',
  options, (t) => exerciseClient(t, 'native'));

// Only the registered callback is external. Browser.request never follows it.
test('M1 simulated ChatGPT HTTPS client keeps tenant bindings on exchange, refresh and revocation',
  options, (t) => exerciseClient(t, 'web'));

test('M1 explicit offline consent rejects unchecked approval and allows rotation only for the bound reader',
  options, (t) => exerciseClient(t, 'renewal'));

test('M2 creator requires consent and preserves all five scopes through rotation and revocation',
  options, (t) => exerciseClient(t, 'creation'));

test('M2 creator replay cannot issue a token and invalidates the rotated family',
  options, (t) => exerciseClient(t, 'creation', true));

test('M2 burst defaults to ten refreshes and returns a retryable response',
  options, (t) => exerciseClient(t, 'creation', false, 10));

test('M2 burst does not raise the reader limit alongside an enabled creator',
  options, (t) => exerciseClient(t, 'renewal', false, 10));

test('M2 burst opt-in allows twenty and still enforces rotation',
  options, (t) => exerciseClient(t, 'creation', false, 20));

test('M3 isolated publishing requires consent, rotates and revokes',
  options, (t) => exerciseClient(t, 'publication'));

test('M3 isolated replay still revokes the entire rotated family',
  options, (t) => exerciseClient(t, 'publication', true));

test('M3 isolated owner revocation invalidates refresh before MCP dispatch',
  options, (t) => exerciseClient(t, 'publication', false, undefined, true));

async function exerciseClient(t: TestContext, mode: 'native' | 'web' | 'renewal' | 'creation' | 'publication', replay = false,
  burst?: 10 | 20, ownerRevokes = false) {
  const publishing = mode === 'publication';
  const creation = publishing || mode === 'creation';
  const renewable = creation || mode === 'renewal';
  const permissions = publishing ? ['mcp:read', 'mcp:publish'] : creation
    ? ['mcp:read', 'mcp:content.write', 'mcp:media.write', 'mcp:taxonomy.write', 'mcp:seo.write']
    : ['mcp:read'];
  const clientId = mode === 'native' ? 'wepuu-e2e-lifecycle'
    : publishing ? 'wpauto-chatgpt-publish-demo' : creation ? 'wpauto-chatgpt-create-demo' : mode === 'renewal' ? 'wpauto-chatgpt-read-demo' : 'm1-simulated-web';
  const concurrentCreator = mode === 'renewal' && burst === 10;
  const resources = mode === 'renewal'
    ? ['https://author-one.test/wp-json/wp-auto/mcp', 'https://author-two.test/wp-json/wp-auto/mcp'] : fixtureResources;
  const callback = mode === 'native' ? 'http://127.0.0.1:49152/callback'
    : 'https://chatgpt.com/connector_platform_oauth_redirect';
  const { database, databaseUrl, pool, directory, cleanup } = await p3dFixture(t);
  const rsa = generateKeyPairSync('rsa', { modulusLength: 3072 });
  const passphrase = randomBytes(32).toString('base64url');
  const privateKeyFile = join(directory, 'key.pem');
  const passphraseFile = join(directory, 'passphrase');
  const keyring = join(directory, 'keyring.json');
  const authSecretsFile = join(directory, 'account-auth.json');
  await writeFile(privateKeyFile, rsa.privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase }), { mode: 0o600 });
  await writeFile(passphraseFile, passphrase, { mode: 0o600 });
  await writeFile(keyring, JSON.stringify({ keys: [{ slot: 'p3d', privateKeyFile, passphraseFile }] }), { mode: 0o600 });
  const secrets = [{ version: 1, value: randomBytes(48).toString('base64url') }];
  await writeFile(authSecretsFile, JSON.stringify({ secrets }), { mode: 0o600 });
  const environment = { WEPUU_DATABASE_URL: databaseUrl, WEPUU_CONTROL_PUBLIC_ORIGIN: issuer,
    ...(publishing ? { WEPUU_M3_PUBLISH_PROFILE: JSON.stringify({ issuer, clientId, resources: [resources[0]] }) }
      : creation || concurrentCreator ? { WEPUU_M2_CREATION_PROFILE: JSON.stringify({
      issuer, clientId: concurrentCreator ? 'wpauto-chatgpt-create-demo' : clientId,
      resources: [resources[0]], ...(burst === 20 || concurrentCreator ? { refreshLimitPerMinute: 20 } : {})
    }) } : {}),
    ...(mode === 'renewal' ? { WEPUU_M1_OFFLINE_PROFILE: JSON.stringify({ issuer, clientId, resources }) } : {}),
    WEPUU_SIGNING_KEYRING_FILE: keyring, WEPUU_ACCOUNT_AUTH_SECRETS_FILE: authSecretsFile,
    WEPUU_OAUTH_ARTIFACT_KEYS_JSON: JSON.stringify([randomBytes(32).toString('base64url')]),
    WEPUU_RATE_LIMIT_HMAC_KEY: randomBytes(32).toString('base64url') };
  const custody = await localPkcs8KeyCustodyFromEnvironment(environment, 'p3d');
  const key = await custody.describeSigningKey();
  const signing = new PostgresSigningKeyRepository(database);
  await signing.publish({ kid: key.kid, custodyReference: 'p3d', publicJwk: key.publicJwk,
    publishedAt: new Date(Date.now() - 21 * 60_000) });
  assert.equal(await signing.activate(key.kid), true);
  async function register(id: string, redirect: string) {
    const digest = createHash('sha256').update(JSON.stringify({ clientId: id, redirectUris: [redirect] })).digest('hex');
    await pool.query(`INSERT INTO oauth.clients (client_id,registration_mode,redirect_uris,metadata_digest,status)
      VALUES ($1,'pre-registered',$2::jsonb,$3,'active')`, [id, JSON.stringify([redirect]), digest]);
  }
  if (mode === 'native') {
    await new PostgresOAuthClientRepository(database).provisionP3aLifecycleTestClient();
    await register(otherClient, 'http://127.0.0.1/callback');
  } else {
    // Both clients need a valid callback to exercise the tenant checks, not just redirect validation.
    await register(clientId, callback);
    if (concurrentCreator) await register('wpauto-chatgpt-create-demo', callback);
    await register(otherClient, callback);
  }
  let currentOtp = '';
  const auth = createAccountAuth({ databaseUrl, applicationName: 'p3d-tenant-login', publicOrigin: issuer, secrets,
    otpSendProtection: { key: randomBytes(32) },
    emailSender: { async send(message) { currentOtp = message.otp; return 'accepted'; } } });
  cleanup(() => auth.close());
  const links = new PostgresAccountAuthLinkStore(database);
  const accounts: Array<{ accountId: string; homeTenantId: string }> = [];
  const logins: Response[] = [];
  for (let i = 0; i < 2; i++) {
    const email = `account${i}@tenant-p3d.example.test`;
    const headers = { origin: issuer, 'content-type': 'application/json',
      [ACCOUNT_AUTH_DELIVERY_ID_HEADER]: `delivery_P3D_TENANT_${i}`, [ACCOUNT_AUTH_CLIENT_IP_HEADER]: `192.0.2.${i + 10}` };
    assert.equal((await auth.handle(new Request(`${issuer}/api/auth/email-otp/send-verification-otp`, {
      method: 'POST', headers, body: JSON.stringify({ email, type: 'sign-in' }) }))).status, 200, 'mock_login_send');
    const login = await auth.handle(new Request(`${issuer}/api/auth/sign-in/email-otp`, {
      method: 'POST', headers, body: JSON.stringify({ email, otp: currentOtp }) }));
    assert.equal(login.status, 200, 'mock_login_verified');
    const cookie = login.headers.getSetCookie().find((c) => c.startsWith('__Host-wepuu_session='));
    assert.ok(cookie);
    const session = await auth.getSession(new Headers({ cookie: cookie.split(';')[0] ?? '' }));
    assert.ok(session);
    accounts.push(await links.provision(session.userId));
    logins.push(login);
  }
  assert.equal(accounts[0]?.accountId !== accounts[1]?.accountId, true);
  assert.equal(accounts[0]?.homeTenantId !== accounts[1]?.homeTenantId, true);
  const siteKeys = await Promise.all([generateKeyPair('EdDSA', { crv: 'Ed25519' }), generateKeyPair('EdDSA', { crv: 'Ed25519' })]);
  const jwks = await Promise.all(siteKeys.map(async (pair, i) => ({ ...await exportJWK(pair.publicKey), kid: `key_P3D_SITE_${i}`, alg: 'EdDSA', use: 'sig' })));
  for (let i = 0; i < 2; i++) {
    await pool.query(`INSERT INTO platform.sites (tenant_id,id,resource_uri,display_hostname,status,protocol_version,site_public_jwk,site_key_thumbprint)
      VALUES ($1,$2,$3,$4,'active','1',$5::jsonb,$6)`,
    [accounts[i]?.homeTenantId, sites[i], resources[i], new URL(resources[i] ?? '').hostname, JSON.stringify(jwks[i]), 't'.repeat(64)]);
  }
  const port = await freePort();
  const running = await startAuthorizationService({ issuer, databaseUrl, host: '127.0.0.1', port,
    cookieKeys: [randomBytes(32).toString('base64url'), randomBytes(32).toString('base64url')] }, environment);
  cleanup(() => running.close());
  const browsers = logins.map((login) => { const jar = new Browser(`http://127.0.0.1:${port}`); jar.accept(login); return jar; });
  const begun = new Map<string, { challenge: string }>();
  const business = (context: { tenantId: string; accountId: string; correlationId: string }) => new GrantService({
    repository: new PostgresGrantRepository(database, context), signer: custody.consentRequestSigner(), platformIssuer: issuer });
  if (publishing) {
    const owner = accounts[0];
    const other = accounts[1];
    assert.ok(owner && other && sites[0] && resources[0]);
    const context = { tenantId: owner.homeTenantId, accountId: owner.accountId, correlationId: 'm3_recovery_test' };
    const input = { tenantId: owner.homeTenantId, subjectId: owner.accountId, siteId: sites[0], clientId,
      scopes: ['mcp:read', 'mcp:publish'] as const, resource: resources[0], consentVersion: '1' };
    const begin = (suffix: string) => business(context).begin({ ...input,
      grantId: 'grant_M3_expired_' + suffix, idempotencyKey: 'idempotency_M3_expired_' + suffix });
    const stale = await begin('old');
    assert.equal((await begin('old')).grantId, stale.grantId);
    await assert.rejects(begin('too_soon'));
    const expire = async (id: string) => {
      const result = await pool.query("UPDATE platform.grants SET consent_expires_at=now()-interval '1 second' WHERE id=$1 AND status='pending'", [id]);
      assert.equal(result.rowCount, 1);
    };
    await expire(stale.grantId);
    await assert.rejects(begin('old'), /consent_no_longer_pending/u);
    await assert.rejects(business({ ...context, tenantId: other.homeTenantId, accountId: other.accountId }).begin({
      ...input, grantId: 'grant_M3_wrong_owner', idempotencyKey: 'idempotency_M3_wrong_owner' }));
    assert.equal((await pool.query("SELECT 1 FROM platform.grants WHERE id=$1 AND status='pending'", [stale.grantId])).rowCount, 1);
    const race = await Promise.allSettled([begin('new_a'), begin('new_b')]);
    const winners = race.filter((result) => result.status === 'fulfilled');
    assert.equal(winners.length, 1);
    assert.equal((await pool.query("SELECT 1 FROM platform.grants WHERE id=$1 AND status='revoked'", [stale.grantId])).rowCount, 1);
    assert.equal((await pool.query('SELECT 1 FROM oauth.revocation_outbox WHERE grant_id=$1', [stale.grantId])).rowCount, 1);
    const winner = winners[0];
    assert.ok(winner);
    await expire(winner.value.grantId);
  }
  const control = buildControlApi({ publicOrigin: issuer,
    identityProvider: new BetterAuthAccountIdentityProvider({ auth, links }),
    store: new PostgresControlStore(database), audit: new PostgresSecurityAuditSink(database),
    workspace: new PostgresAccountWorkspaceStore(database), oauthIssuer: issuer,
    oauthConsentBootstrap: new JoseOAuthConsentBootstrapVerifier(key.publicKey, key.kid),
    grants: {
      async start(context, input) {
        const site = await database.withTenant(context, (client) => new SiteRepository().findActive(client, context.tenantId, input.siteId));
        if (site === undefined) throw new Error('test_site_access_denied');
        const grantId = grants[sites.indexOf(input.siteId)];
        assert.ok(grantId);
        const result = await business(context).begin({ tenantId: context.tenantId, subjectId: context.accountId, siteId: site.id,
          grantId, clientId: input.clientId, scopes: input.scopes, resource: site.resource, consentVersion: '1', idempotencyKey: input.idempotencyKey });
        begun.set(grantId, { challenge: result.challenge });
        return { grantId: result.grantId, consentUrl: `${new URL(site.resource).origin}/wp-admin/#request=${result.request}`, expiresAt: result.expiresAt };
      },
      async complete(context, input) { await business(context).complete({ tenantId: context.tenantId, ...input }); }
    }
  });
  cleanup(() => control.close());
  const controlAddress = await control.listen({ host: '127.0.0.1', port: 0 });
  async function controlRequest(index: number, path: string, body?: Record<string, unknown>): Promise<Response> {
    const response = await fetch(`${controlAddress}${path}`, { method: body === undefined ? 'GET' : 'POST', redirect: 'manual',
      headers: { host: new URL(issuer).host, origin: issuer, cookie: browsers[index]?.cookie() ?? '',
        'content-type': 'application/json', 'idempotency-key': `idempotency_P3D_${randomBytes(16).toString('hex')}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10_000) });
    return response;
  }
  for (let i = 0; i < 2; i++) {
    const own = await controlRequest(i, `/v1/tenants/${accounts[i]?.homeTenantId}`);
    assert.equal(own.status, 200, 'own_tenant_access');
    assert.equal((await controlRequest(i, `/v1/tenants/${accounts[1 - i]?.homeTenantId}`)).status, 404, 'foreign_tenant_denied');
    const ownGrant = await controlRequest(i, `/v1/tenants/${accounts[i]?.homeTenantId}/sites/${sites[i]}/grants`, { client_id: clientId, scopes: permissions });
    assert.equal(ownGrant.status, 201, 'own_grant_begin');
    assert.equal(((await ownGrant.json()) as { grant_id?: string }).grant_id === grants[i], true);
  }
  const completeProof = async (i: number) => {
    const now = Math.floor(Date.now() / 1000);
    const challenge = begun.get(grants[i] ?? '')?.challenge;
    assert.ok(challenge);
    const pair = siteKeys[i];
    assert.ok(pair);
    const proof = await new CompactSign(Buffer.from(JSON.stringify({ kind: 'consent', protocol_version: '1',
      iss: new URL(resources[i] ?? '').hostname, platform_issuer: issuer, tenant_id: accounts[i]?.homeTenantId,
      site_id: sites[i], grant_id: grants[i], subject_id: accounts[i]?.accountId, client_id: clientId,
      aud: resources[i], resource: resources[i], scope: permissions, decision: 'approved', challenge, iat: now, exp: now + 60 })))
      .setProtectedHeader({ alg: 'EdDSA', typ: 'wepuu-site-proof+jwt', kid: jwks[i]?.kid }).sign(pair.privateKey);
    return { proof, challenge, decision: 'approved' };
  };
  const proofs = await Promise.all([completeProof(0), completeProof(1)]);
  for (let i = 0; i < 2; i++) {
    const other = 1 - i;
    assert.equal((await controlRequest(i, `/v1/tenants/${accounts[other]?.homeTenantId}/grants/${grants[other]}/complete`, proofs[other])).status, 400, 'foreign_consent_denied');
    for (const chosenClient of [clientId, otherClient]) {
      assert.equal((await controlRequest(i, `/v1/tenants/${accounts[other]?.homeTenantId}/sites/${sites[other]}/grants`,
        { client_id: chosenClient, scopes: ['mcp:read'] })).status, 400, 'foreign_grant_start_denied');
    }
    assert.equal((await controlRequest(i, `/v1/tenants/${accounts[i]?.homeTenantId}/sites/${sites[other]}/grants`,
      { client_id: clientId, scopes: permissions })).status, 400, 'site_substitution_denied');
    assert.equal((await controlRequest(i, `/v1/tenants/${accounts[i]?.homeTenantId}/grants/${grants[i]}/complete`, proofs[i])).status, 204, 'own_signed_consent');
  }

  async function interaction(actor: number, resourceIndex: number, selectedClient = clientId, scope = 'mcp:read',
    explicitConsent = true) {
    const jar = browsers[actor]; assert.ok(jar);
    const verifier = randomBytes(32).toString('base64url');
    const state = randomBytes(24).toString('base64url');
    const params = new URLSearchParams({ client_id: selectedClient, response_type: 'code', redirect_uri: callback,
      resource: resources[resourceIndex] ?? '', scope, state,
      code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') });
    if (explicitConsent) params.set('prompt', 'consent');
    let path = `/auth?${params}`;
    for (let i = 0; i < 12; i++) {
      const response = await jar.request(path);
      assert.equal(response.status < 500, true, 'unexpected_server_failure');
      if (response.status === 200) return { path, verifier, state, bootstrap: undefined };
      const location = response.headers.get('location'); assert.ok(location, 'authorization_redirect');
      const target = new URL(location, issuer);
      if (target.pathname === '/v1/consent/start') {
        const bootstrap = new URLSearchParams(target.hash.slice(1)).get('request'); assert.ok(bootstrap);
        return { path, verifier, state, bootstrap };
      }
      assert.equal(target.origin === issuer, true, 'no_unexpected_redirect');
      path = location;
    }
    throw new Error('test_redirect_limit');
  }
  async function code(actor: number, scope = 'mcp:read', explicitConsent = true) {
    const jar = browsers[actor]; assert.ok(jar);
    const request = await interaction(actor, actor, clientId, scope, explicitConsent);
    assert.equal(request.bootstrap, undefined, 'own_grant_resolved');
    const page = await jar.request(request.path);
    const html = await page.text();
    const csrf = /name="csrf" value="([^"]+)"/u.exec(html)?.[1]; assert.ok(csrf);
    assert.equal(html.includes('name="offline_consent"'), renewable);
    if (creation) assert.ok(html.includes(publishing ? 'separate WordPress confirmation' : 'editing post and page drafts'));
    let response = await jar.request(request.path, new URLSearchParams({ csrf, decision: 'approve',
      ...(renewable ? { offline_consent: 'yes' } : {}) }));
    for (let i = 0; i < 8; i++) {
      assert.equal(response.status < 500, true, 'consent_no_server_error');
      const location = response.headers.get('location'); assert.ok(location);
      const target = new URL(location, issuer);
      if (target.origin === new URL(callback).origin) {
        assert.equal(target.pathname === new URL(callback).pathname && !target.hash, true, 'exact_callback');
        assert.equal(target.searchParams.get('iss') === issuer, true);
        assert.equal(target.searchParams.get('state') === request.state, true);
        const value = target.searchParams.get('code'); assert.ok(value);
        return { ...request, code: value };
      }
      response = await jar.request(location);
    }
    throw new Error('test_resume_limit');
  }
  // Web token requests are server-to-server, without the account's browser cookie.
  const endpoint = new Browser(`http://127.0.0.1:${port}`);
  const exchange = (actor: number, request: { code: string; verifier: string }, resourceIndex = actor, selectedClient = clientId) => {
    const jar = mode === 'native' ? browsers[actor] : endpoint; assert.ok(jar);
    return jar.request('/token', new URLSearchParams({ grant_type: 'authorization_code', client_id: selectedClient,
      code: request.code, code_verifier: request.verifier, redirect_uri: callback, resource: resources[resourceIndex] ?? '' }));
  };
  let localRef: string | undefined;
  async function checkToken(i: number, response: Response, offline: boolean) {
    const body = await response.json() as { access_token: string; refresh_token?: string; error?: string };
    const category = ['invalid_grant', 'invalid_request', 'invalid_target', 'invalid_scope', 'access_denied'].includes(body.error ?? '')
      ? body.error : 'unknown';
    assert.equal(response.status, 200, `own_code_exchange_${category}`);
    assert.equal(typeof body.refresh_token, offline ? 'string' : 'undefined');
    const verified = await jwtVerify(body.access_token, await importJWK(key.publicJwk, 'RS256'), { issuer, audience: resources[i], algorithms: ['RS256'] });
    const p = verified.payload;
    assert.equal(verified.protectedHeader.typ, 'at+jwt');
    assert.equal(verified.protectedHeader.kid === key.kid, true);
    assert.equal(p.sub === accounts[i]?.accountId && p['tenant_id'] === accounts[i]?.homeTenantId
      && p['site_id'] === sites[i] && p['grant_id'] === grants[i] && p['client_id'] === clientId
      && p.aud === resources[i] && typeof p['scope'] === 'string'
      && p['scope'].split(' ').sort().join(' ') === [...permissions].sort().join(' '), true, 'exact_own_token_binding');
    if (publishing && !ownerRevokes && !replay && process.env['M3_LOOPBACK_FIXTURE'] === '1') {
      const { seedLocalSite, usePublisher } = await import('./m3-loopback.js');
      const seed = localRef ? undefined : await seedLocalSite({
        port, subject: accounts[0]?.accountId,
        tenant: accounts[0]?.homeTenantId,
        pem: rsa.publicKey.export({ type: 'spki', format: 'pem' }),
        jwk: { ...key.publicJwk, kid: key.kid, use: 'sig', alg: 'RS256' }
      });
      if (seed) {
        await pool.query('UPDATE platform.sites SET site_public_jwk=$1 WHERE id=$2 AND tenant_id=$3',
          [JSON.stringify(seed.siteKey), sites[0], accounts[0]?.homeTenantId]);
        await (await import('./m3-loopback.js')).checkLocalSite(true);
      }
      const target = localRef ?? seed?.id;
      assert.ok(target);
      localRef = await usePublisher(body.access_token, target);
    }
    return body.refresh_token;
  }
  async function ownToken(i: number) {
    await checkToken(i, await exchange(i, await code(i)), false);
  }
  if (renewable) {
    const scope = permissions.join(' ') + ' openid offline_access';
    const foreign = await interaction(1, 0, clientId, scope, false);
    assert.ok(foreign.bootstrap);
    assert.equal((await controlRequest(1, '/v1/oauth/consent/start', { request: foreign.bootstrap })).status, 400);
    const jar = browsers[0]; assert.ok(jar);
    for (const decision of ['approve', 'deny']) {
      const request = await interaction(0, 0, clientId, scope, false);
      const html = await (await jar.request(request.path)).text();
      assert.ok(html.includes('name="offline_consent" value="yes">'));
      const csrf = /name="csrf" value="([^"]+)"/u.exec(html)?.[1]; assert.ok(csrf);
      const form = new URLSearchParams({ csrf, decision });
      if (decision === 'deny') form.set('offline_consent', 'yes');
      let response: Response = await jar.request(request.path, form);
      for (let i = 0; i < 8; i++) {
        const target: URL = new URL(response.headers.get('location') ?? '', issuer);
        if (target.origin === new URL(callback).origin) {
          assert.equal(target.searchParams.get('error'), 'access_denied');
          assert.equal(target.searchParams.has('code'), false);
          break;
        }
        assert.ok(i < 7);
        response = await jar.request(target.href);
      }
    }
    assert.equal((await pool.query("SELECT 1 FROM oauth.secret_artifacts WHERE model IN ('AuthorizationCode','RefreshToken')")).rowCount, 0);
    const first = await checkToken(0, await exchange(0, await code(0, scope, false)), true);
    assert.ok(first);
    const independent = creation ? undefined : await checkToken(1, await exchange(1, await code(1, scope, false)), true);
    const refresh = (token: string, site = 0) => endpoint.request('/token', new URLSearchParams({
      client_id: clientId, grant_type: 'refresh_token', refresh_token: token, resource: resources[site] ?? ''
    }));
    if (burst) {
      // Keep the entire burst in one PostgreSQL fixed-minute window.
      const { rows } = await pool.query<{ seconds: number }>(
        'SELECT EXTRACT(second FROM clock_timestamp())::float8 AS seconds'
      );
      const second = rows[0]?.seconds ?? 0;
      if (second >= 45) await new Promise((resolve) => setTimeout(resolve, (61 - second) * 1000));
      let current = first;
      for (let i = 0; i < burst; i++) {
        const next = await checkToken(0, await refresh(current), true);
        assert.ok(next && next !== current);
        current = next;
      }
      const blocked = await refresh(current);
      const body = await blocked.json() as Record<string, unknown>;
      assert.equal(blocked.headers.get('retry-after'), '60');
      assert.match(blocked.headers.get('cache-control') ?? '', /no-store/u);
      assert.equal(blocked.status, 429);
      assert.equal(body['error'], 'temporarily_unavailable');
      assert.ok(!('access_token' in body) && !('refresh_token' in body));
      const active = await pool.query(`SELECT 1 FROM oauth.secret_artifacts
        WHERE model='RefreshToken' AND consumed_at IS NULL AND expires_at > now()
        AND payload->>'grantId' = $1`, [grants[0]]);
      assert.equal(active.rowCount, 1, 'budget_rejection_preserves_credential');
      // Observe a real fixed-window reset once, without changing clocks or counters.
      if (burst !== 20) return;
      const boundary = await pool.query<{ wait: number }>(
        'SELECT (61 - EXTRACT(second FROM clock_timestamp()))::float8 AS wait'
      );
      await new Promise((resolve) => setTimeout(resolve, (boundary.rows[0]?.wait ?? 61) * 1000));
      const recovered = await checkToken(0, await refresh(current), true);
      assert.ok(recovered && recovered !== current);
      assert.equal((await refresh(current)).status, 400, 'replay_denied');
      assert.equal((await refresh(recovered)).status, 400, 'family_revoked');
      return;
    }
    const rotated = await checkToken(0, await refresh(first), true);
    assert.ok(rotated && rotated !== first);
    if (replay) {
      for (const credential of [first, rotated]) {
        const attempt = await refresh(credential);
        assert.equal(attempt.status, 400);
        const body = await attempt.json() as Record<string, unknown>;
        assert.ok(body['error'] === 'invalid_grant' && !('access_token' in body) && !('refresh_token' in body));
      }
      return;
    }
    const family = async () => (await pool.query<{ total: number; consumed: number }>(
      `SELECT count(*)::int AS total, count(consumed_at)::int AS consumed FROM oauth.secret_artifacts
       WHERE model='RefreshToken' AND payload->>'grantId'=$1`, [grants[0]])).rows[0];
    const beforeRevocation = ownerRevokes ? await family() : undefined;
    if (ownerRevokes) {
      const owner = accounts[0];
      const grant = grants[0];
      assert.ok(owner && grant);
      const context = { tenantId: owner.homeTenantId, accountId: owner.accountId, correlationId: 'm3_owner_revoke_test' };
      assert.ok(await database.withTenant(context, (client) =>
        new GrantViewRepository().revoke(client, context.tenantId, grant)));
    } else assert.equal((await endpoint.request('/token/revocation', new URLSearchParams({
      client_id: clientId, token: rotated, token_type_hint: 'refresh_token'
    }))).status, 200);
    const denied = await refresh(rotated);
    assert.equal(denied.status, 400);
    const rejection = await denied.json() as Record<string, unknown>;
    if (ownerRevokes) {
      const code = rejection['error'] === 'access_denied' ? 'access_denied'
        : rejection['error'] === 'invalid_grant' ? 'invalid_grant' : 'other';
      const issued = 'access_token' in rejection || 'refresh_token' in rejection;
      const rows = await pool.query(`SELECT 1 FROM oauth.secret_artifacts
        WHERE model='RefreshToken' AND payload->>'grantId'=$1 AND consumed_at IS NULL AND expires_at>now()`, [grants[0]]);
      console.log('owner_response_' + code + '_issued_' + String(issued) + '_remaining_' + String(rows.rowCount));
      assert.deepEqual(await family(), beforeRevocation, 'no_rotation_after_owner_revocation');
      assert.equal((await refresh(rotated)).status, 400);
      assert.deepEqual(await family(), beforeRevocation, 'repeat_denial_does_not_rotate');
    }
    assert.ok(rejection['error'] === 'invalid_grant' && !('access_token' in rejection) && !('refresh_token' in rejection));
    if (publishing) {
      assert.ok(denied.headers.get('content-type')?.includes('application/json'));
      assert.ok(denied.headers.get('cache-control')?.includes('no-store'));
      assert.equal((await pool.query("SELECT 1 FROM platform.grants WHERE id=$1 AND status='revoked'", [grants[0]])).rowCount, 1);
      console.log(ownerRevokes ? 'owner_refresh_invalid_grant' : 'token_refresh_invalid_grant');
    }
    assert.equal((await pool.query("SELECT 1 FROM platform.grants WHERE id=$1 AND status='active'", [grants[1]])).rowCount, 1);
    if (localRef) await (await import('./m3-loopback.js')).checkLocalSite(false);
    if (creation) return;
    assert.ok(independent);
    const otherRotated = await checkToken(1, await refresh(independent, 1), true);
    assert.ok(otherRotated && otherRotated !== independent);
    const wrongAudience = await refresh(otherRotated, 0);
    assert.equal(wrongAudience.status, 400, 'cross_domain_refresh_rejected');
    const rejected = await wrongAudience.json() as Record<string, unknown>;
    assert.ok(!('access_token' in rejected) && !('refresh_token' in rejected));
    return;
  }
  if (mode === 'web') {
    // A first-time approval page alone does not preserve offline_access without prompt=consent.
    const request = await code(0, 'mcp:read offline_access', false);
    await checkToken(0, await exchange(0, request), false);
  }
  await ownToken(0); await ownToken(1);
  const baseline = JSON.stringify((await pool.query('SELECT tenant_id,id,site_id,subject_id,client_id,status,scopes,updated_at FROM platform.grants ORDER BY id')).rows);
  for (let i = 0; i < 2; i++) {
    for (const selectedClient of [clientId, otherClient]) {
      const cross = await interaction(i, 1 - i, selectedClient);
      assert.ok(cross.bootstrap, 'foreign_resource_requires_unavailable_local_consent');
      const denied = await controlRequest(i, '/v1/oauth/consent/start', { request: cross.bootstrap });
      assert.equal(denied.status, 400, 'foreign_resource_bootstrap_denied');
      assert.equal(((await denied.json()) as { error?: string }).error, 'invalid_request');
    }
    const wrongResource = await exchange(i, await code(i), 1 - i);
    assert.equal(wrongResource.status, 400);
    const denied = await wrongResource.json() as { error?: string; access_token?: string };
    assert.equal(denied.access_token, undefined);
    assert.equal(['invalid_target', 'invalid_scope', 'access_denied', 'invalid_grant'].includes(denied.error ?? ''), true);
    const wrongPkce = await code(i);
    const pkce = await exchange(i, { ...wrongPkce, verifier: randomBytes(32).toString('base64url') });
    assert.equal(pkce.status, 400);
    const pkceBody = await pkce.json() as { error?: string; access_token?: string };
    assert.equal(pkceBody.error, 'invalid_grant'); assert.equal(pkceBody.access_token, undefined);
    const sessionRows = await pool.query<{ artifact_id: string }>("SELECT artifact_id FROM oauth.provider_artifacts WHERE model='Session' AND payload->>'accountId'=$1", [accounts[i]?.accountId]);
    assert.equal(sessionRows.rowCount, 1, 'one_provider_session_per_account');
    await pool.query(`UPDATE oauth.provider_artifacts SET payload=jsonb_set(payload,$2::text[],to_jsonb($3::text))
      WHERE model='Session' AND artifact_id=$1`, [sessionRows.rows[0]?.artifact_id, ['authorizations', clientId, 'grantId'], grants[1 - i]]);
    await ownToken(i); // Resource-bound loader ignores the foreign Session pointer.
    assert.equal(JSON.stringify((await pool.query('SELECT tenant_id,id,site_id,subject_id,client_id,status,scopes,updated_at FROM platform.grants ORDER BY id')).rows) === baseline, true, 'no_cross_tenant_or_duplicate_business_grant');
  }
  const artifacts = await pool.query<{ artifact_id: string; payload: { accountId?: string; clientId?: string } }>("SELECT artifact_id,payload FROM oauth.provider_artifacts WHERE model='Grant'");
  assert.equal(artifacts.rowCount, 2, 'two_exact_provider_grants');
  for (let i = 0; i < 2; i++) {
    const grant = artifacts.rows.find((r) => r.artifact_id === grants[i]);
    assert.equal(grant?.payload.accountId === accounts[i]?.accountId && grant?.payload.clientId === clientId, true);
  }
  if (mode === 'web') {
    // Request offline access explicitly. The token endpoint must work without browser cookies.
    async function issue(index: number) {
      const request = await code(index, 'mcp:read offline_access');
      const token = await checkToken(index, await exchange(index, request), true);
      assert.ok(token);
      return token;
    }
    const refresh = (index: number, token: string) => endpoint.request('/token', new URLSearchParams({
      client_id: clientId, grant_type: 'refresh_token', refresh_token: token, resource: resources[index] ?? ''
    }));
    const first = await issue(0);
    const other = await issue(1);
    const rotated = await checkToken(0, await refresh(0, first), true);
    assert.ok(rotated && rotated !== first, 'refresh_rotated');
    const revoked = await endpoint.request('/token/revocation', new URLSearchParams({
      client_id: clientId, token: other, token_type_hint: 'refresh_token'
    }));
    assert.equal(revoked.status, 200);
    const denied = await refresh(1, other);
    assert.equal(denied.status, 400);
    const result = await denied.json() as Record<string, unknown>;
    assert.ok(result['error'] === 'invalid_grant' && !('access_token' in result) && !('refresh_token' in result));
    await checkToken(0, await refresh(0, rotated), true);
  }
}
