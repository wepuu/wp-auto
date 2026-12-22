// Test client only. Uses the same isolated loopback as the disposable WordPress server.
import { connect } from 'node:net';
import assert from 'node:assert/strict';

async function fixture(port: number, metadata: object): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => { if (port === 41893) socket.write(JSON.stringify(metadata) + '\n'); });
    socket.setTimeout(10000, () => socket.destroy(new Error('fixture_timeout')));
    socket.on('error', reject);
    let data = '';
    socket.on('data', (chunk: Buffer) => { data += chunk.toString(); });
    socket.on('end', () => {
      if (data) resolve(data);
      else reject(new Error('fixture_setup'));
    });
  });
}

export async function usePublisher(token: string, input: number | string): Promise<string> {
  let session = '';
  let id = 0;
  async function rpc(method: string, params: object) {
    const notify = method === 'notifications/initialized';
    const response = await fetch('http://127.0.0.1/?rest_route=/wp-auto/mcp', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(session ? { 'mcp-session-id': session, 'mcp-protocol-version': '2025-06-18' } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', method, params, ...(notify ? {} : { id: ++id }) })
    });
    assert.ok(response.ok, 'mcp_http_' + String(response.status));
    session = response.headers.get('mcp-session-id') ?? session;
    if (notify) { await response.text(); return; }
    const message = await response.json() as {result?: { isError?: boolean; structuredContent?: unknown;
      content?: {text?: string}[] }};
    assert.ok(message.result && !message.result.isError, 'mcp_result');
    return message.result;
  }
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'local', version: '1' } });
  await rpc('notifications/initialized', {});
  const prepare = typeof input === 'number';
  const result = await rpc('tools/call', prepare
    ? { name: 'wp-auto-publish-prepare', arguments: {id: input, operation: 'publish'} }
    : { name: 'wp-auto-publish-status', arguments: {ref: input} });
  assert.ok(result);
  const data = (result.structuredContent ?? JSON.parse(result.content?.[0]?.text ?? '{}')) as {ref?: string;status?: string};
  assert.ok(typeof data.ref === 'string' && data.status === 'pending' && (prepare || data.ref === input), 'intent_binding');
  return data.ref;
}

export async function seedLocalSite(metadata: object) {
  const seed = JSON.parse(await fixture(41893, metadata)) as { id: number; siteKey: object };
  assert.ok(Number.isSafeInteger(seed.id) && seed.id > 0 && seed.siteKey);
  return seed;
}

export async function checkLocalSite(active: boolean) {
  const result = await fixture(41894, {});
  assert.ok(result === (active ? 'active' : 'denied'), 'unexpected_grant_status');
}
