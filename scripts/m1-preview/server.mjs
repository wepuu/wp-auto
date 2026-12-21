// Standalone disposable MCP fixture. Never mount site data or credentials.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const uri = 'ui://wpauto/preview-v2.html';
const resource = { uri, name: 'Synthetic preview', mimeType: 'text/html;profile=mcp-app' };
const html = readFileSync(new URL('./preview.html', import.meta.url), 'utf8');
const preview = Object.freeze({ site: 'author-one.test', article: 42, revision: 3, action: 'schedule',
  time: '2027-01-05T09:00:00+08:00', zone: 'Asia/Shanghai', published: false });
const scenarios = new Map([
  ['baseline', {}], ['site_change', { site: 'author-two.test' }], ['revision_change', { revision: 4 }],
  ['schedule_change', { time: '2027-01-05T10:00:00+08:00' }], ['repeat', {}]
]);
function receipt(choice, outcome) {
  return { ...result('演示结束，未发布。'), structuredContent: {
    choice, outcome, userVerified: false, publishAuthorized: false, published: false
  } };
}
const tools = [
  { name: 'm1_preview', description: 'Show a fixed, fictional scheduling preview for the user. No publishing.',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    inputSchema: { type: 'object', properties: { scenario: { type: 'string', enum: [...scenarios.keys()] } },
      additionalProperties: false },
    _meta: { ui: { resourceUri: uri }, 'openai/outputTemplate': uri } },
  { name: 'm1_record_choice', description: 'Record a temporary demo choice from the preview. No site access.',
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    inputSchema: { type: 'object', properties: { ref: { type: 'string', format: 'uuid' },
      choice: { type: 'string', enum: ['confirm', 'cancel'] } }, required: ['ref', 'choice'], additionalProperties: false },
    _meta: { ui: { visibility: ['app'] }, 'openai/visibility': 'private', 'openai/widgetAccessible': true } }
];
const result = (text, isError = false) => ({ content: [{ type: 'text', text }], isError });
export function fixture(now = Date.now, count = () => {}) {
  const pending = new Map();
  return function rpc(method, params = {}) {
    const args = params?.arguments ?? {};
    if (method === 'initialize') return {
      protocolVersion: ['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(params?.protocolVersion)
        ? params.protocolVersion : '2025-11-25',
      capabilities: { tools: {}, resources: {} }, serverInfo: { name: 'wpauto-m1-preview', version: '1.0.0' }
    };
    if (method === 'ping') return {};
    if (method === 'tools/list') return { tools };
    if (method === 'resources/list') return { resources: [resource] };
    if (method === 'resources/templates/list') return { resourceTemplates: [] };
    if (method === 'resources/read' && params?.uri === uri) {
      count('resource');
      return { contents: [{ ...resource, text: html, _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } } } }] };
    }
    if (method !== 'tools/call') return undefined;
    const at = now();
    for (const [ref, entry] of pending) if (entry.expiry <= at) pending.delete(ref);
    if (args && typeof args === 'object' && !Array.isArray(args)) {
      const scenario = Object.hasOwn(args, 'scenario') ? args.scenario : 'baseline';
      if (params.name === 'm1_preview' && Object.keys(args).every(key => key === 'scenario')
        && scenarios.has(scenario) && pending.size < 128) {
        const ref = randomUUID();
        const snapshot = { ...preview };
        // The fixture changes its own current state after taking the snapshot.
        // Only predefined synthetic scenarios are selectable, never real targets.
        pending.set(ref, { snapshot, current: { ...snapshot, ...scenarios.get(scenario) },
          expiry: at + 300000, outcome: undefined });
        count(`preview_${scenario}`);
        // Correlation only. The caller may be any HTTP client, including a non-human.
        return { ...result('虚构排期预览。请在卡片中确认演示或取消。不会发布文章。'),
          structuredContent: { ...snapshot, scenario }, _meta: { previewRef: ref, scenario } };
      }
      if (params.name === 'm1_record_choice' && Object.keys(args).length === 2
        && ['confirm','cancel'].includes(args.choice) && pending.has(args.ref)) {
        const entry = pending.get(args.ref);
        if (entry.outcome !== undefined) {
          count('already_final');
          return receipt(args.choice, 'already_final');
        }
        const mismatch = ['site', 'article', 'revision', 'action', 'time', 'zone']
          .find(key => entry.snapshot[key] !== entry.current[key]);
        entry.outcome = args.choice === 'cancel' ? 'cancelled'
          : mismatch ? `changed_${mismatch}` : 'unverified_confirmation';
        count(entry.outcome);
        // No documented user-action attestation enters this isolated endpoint.
        return receipt(args.choice, entry.outcome);
      }
    }
    count('rejected');
    return result('Invalid, expired or used preview. No change.', true);
  };
}

export function serve(count) {
  const rpc = fixture(Date.now, count);
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.url !== '/m1-preview/mcp') return res.writeHead(404).end();
    if (req.method !== 'POST') return res.writeHead(405, { Allow: 'POST' }).end();
    if (req.headers.origin && req.headers.origin !== 'https://chatgpt.com') return res.writeHead(403).end();
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return res.writeHead(415).end();
    try {
      let body = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 16384) return res.writeHead(413).end();
      }
      const { jsonrpc, id, method, params } = JSON.parse(body);
      if (jsonrpc !== '2.0' || typeof method !== 'string') return res.writeHead(400).end();
      if (id === undefined) return res.writeHead(202).end();
      if (typeof id !== 'string' && !Number.isSafeInteger(id)) return res.writeHead(400).end();
      const value = rpc(method, params);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc, id, ...(value === undefined
        ? { error: { code: -32601, message: 'Unsupported' } } : { result: value }) }));
    } catch { res.writeHead(400).end(); }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  serve(stage => console.log(stage)).listen(8080, '0.0.0.0');
}
