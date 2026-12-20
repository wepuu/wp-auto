import assert from 'node:assert/strict';
import test from 'node:test';
import { Script } from 'node:vm';
import { fixture, serve } from './m1-preview/server.mjs';

test('preview has no model supplied target and the UI decision cannot authorize publication', () => {
  let now = 0;
  const rpc = fixture(() => now);
  const preview = (args = {}) => rpc('tools/call', { name: 'm1_preview', arguments: args });
  const decide = (ref, choice, extra) => rpc('tools/call', {
    name: 'm1_record_choice', arguments: { ref, choice, ...extra }
  });
  const tools = rpc('tools/list').tools;
  assert.deepEqual(tools[1]._meta.ui.visibility, ['app']);
  const widget = rpc('resources/read', { uri: tools[0]._meta.ui.resourceUri }).contents[0];
  new Script(widget.text.split('<script>')[1].split('</script>')[0]);
  assert.equal(preview({ confirmed: true }).isError, true);
  for (const choice of ['cancel','confirm']) {
    const { _meta, ...visible } = preview();
    const ref = _meta.previewRef;
    assert.equal(JSON.stringify(visible).includes(ref), false);
    for (const key of ['site','article','revision','time','grant','confirmed']) {
      assert.equal(decide(ref, choice, { [key]: 'other' }).isError, true);
    }
    assert.equal(decide('invalid', choice).isError, true);
    assert.deepEqual(decide(ref, choice).structuredContent,
      { choice, userVerified: false, publishAuthorized: false, published: false });
    assert.equal(decide(ref, 'confirm').isError, true);
  }
  const old = preview();
  now += 300000;
  assert.equal(decide(old._meta.previewRef, 'confirm').isError, true);
});

test('standalone preview HTTP server exposes only the synthetic MCP route', async t => {
  const s = serve();
  await new Promise(resolve => s.listen(0, '127.0.0.1', resolve));
  t.after(() => s.close());
  const url = 'http://127.0.0.1:' + s.address().port + '/m1-preview/mcp';
  assert.equal((await fetch(url)).status, 405);
  assert.equal((await fetch(url + '?secret=none')).status, 404);
  const post = (method, origin) => fetch(url, { method: 'POST', headers: {
    'content-type': 'application/json', ...(origin ? { origin } : {})
  }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {} }) });
  assert.equal((await post('initialize', 'https://other.test')).status, 403);
  assert.equal((await (await post('tools/list')).json()).result.tools.length, 2);
  assert.equal((await (await post('publish')).json()).error.code, -32601);
});
