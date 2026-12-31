import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDisabledConfigRead, VERIFIED_BACKEND_SHA256 } from './validate-codex-disabled-config-read.mjs';

const serverName = 'wepuu-p3e2a-wepuu';
const resource = 'https://mcp.e2j-r1.invalid/mcp';
const expected = { serverName, resource, clientId: 'wepuu-e2e-codex', callbackUrl: 'http://127.0.0.1/callback',
  layerType: 'user', backendSha256: VERIFIED_BACKEND_SHA256 };
const definition = () => ({ url: resource, oauth_resource: resource, scopes: ['mcp:read'], enabled: false,
  required: false, default_tools_approval_mode: 'prompt', oauth: { client_id: expected.clientId, callback_url: expected.callbackUrl } });
function fixture(layerType = 'user') {
  const raw = definition(), effective = structuredClone(raw);
  delete effective.required;
  return { config: { mcp_servers: { [serverName]: effective } }, origins: {}, layers: [
    { name: { type: 'project' }, disabledReason: null, config: { mcp_servers: layerType === 'project' ? { [serverName]: raw } : {} } },
    { name: { type: 'user' }, disabledReason: null, config: { mcp_servers: layerType === 'user' ? { [serverName]: raw } : {} } },
  ] };
}
const run = value => validateDisabledConfigRead(value, expected);
const raw = value => value.layers.find(l => l.name.type === 'user').config.mcp_servers[serverName];
const typed = value => value.config.mcp_servers[serverName];

test('minimal legacy reproduction: missing normalized required is not a missing disabled target', () => {
  const value = fixture();
  assert.equal(typed(value).required === false, false);
  assert.equal(raw(value).required, false);
  const result = run(value);
  assert.equal(result.status, 'PASS');
  assert.equal(result.normalizedRequiredRepresentation, 'OMITTED_FALSE_PINNED_BACKEND');
});
test('explicit normalized required=false also passes', () => { const v = fixture(); typed(v).required = false; assert.equal(run(v).status, 'PASS'); });
test('project definition passes only when project origin is expected', () => {
  const v = fixture('project'); assert.equal(validateDisabledConfigRead(v, { ...expected, layerType: 'project' }).status, 'PASS');
  assert.equal(run(v).category, 'DEFINITION_ORIGIN_MISMATCH');
});
test('empty project layer does not shadow the user definition', () => { const v = fixture(); v.layers[0].config = {}; assert.equal(run(v).status, 'PASS'); });
test('raw required must remain explicitly false', () => { const v = fixture(); delete raw(v).required; assert.equal(run(v).category, 'RAW_FIXED_FIELDS_MISMATCH'); });
test('normalized required=true is rejected', () => { const v = fixture(); typed(v).required = true; assert.deepEqual(run(v).mismatchedFields, ['required']); });
test('null normalized required is not omission', () => { const v = fixture(); typed(v).required = null; assert.equal(run(v).status, 'NOT_CONFIRMED'); });
test('string false is not a boolean default', () => { const v = fixture(); typed(v).required = 'false'; assert.equal(run(v).status, 'NOT_CONFIRMED'); });
test('unverified backend may not use the omitted-default rule', () => { assert.equal(validateDisabledConfigRead(fixture(), { ...expected, backendSha256: 'other' }).category, 'UNVERIFIED_BACKEND_NORMALIZATION'); });
test('missing effective definition is not accepted via layers alone', () => { const v = fixture(); delete v.config.mcp_servers[serverName]; assert.equal(run(v).category, 'EFFECTIVE_DEFINITION_ABSENT'); });
test('disabled layer is distinct from an enabled layer with enabled=false', () => { const v = fixture(); v.layers[1].disabledReason = 'untrusted'; assert.equal(run(v).category, 'DEFINITION_LAYER_DISABLED'); });
test('same-name duplicate is rejected', () => { const v = fixture(); v.layers[0].config.mcp_servers[serverName] = definition(); assert.equal(run(v).category, 'RAW_DEFINITION_COUNT_MISMATCH'); });
test('same-resource alias is rejected', () => { const v = fixture(); v.layers[0].config.mcp_servers.alias = definition(); assert.equal(run(v).category, 'RAW_DEFINITION_COUNT_MISMATCH'); });
test('effective enabled=true is rejected', () => { const v = fixture(); typed(v).enabled = true; assert.deepEqual(run(v).mismatchedFields, ['enabled']); });
test('missing enabled does not default to disabled', () => { const v = fixture(); delete typed(v).enabled; assert.equal(run(v).status, 'NOT_CONFIRMED'); });
test('scope expansion is rejected', () => { const v = fixture(); typed(v).scopes.push('mcp:write'); assert.equal(run(v).status, 'NOT_CONFIRMED'); });
test('resource mismatch is rejected', () => { const v = fixture(); typed(v).oauth_resource = 'https://other.invalid/mcp'; assert.equal(run(v).status, 'NOT_CONFIRMED'); });
test('client mismatch is rejected', () => { const v = fixture(); typed(v).oauth.client_id = 'other'; assert.equal(run(v).status, 'NOT_CONFIRMED'); });
test('callback mismatch is rejected', () => { const v = fixture(); typed(v).oauth.callback_url += '/other'; assert.equal(run(v).status, 'NOT_CONFIRMED'); });
test('fixed prompt approval is required', () => { const v = fixture(); typed(v).default_tools_approval_mode = 'approve'; assert.equal(run(v).status, 'NOT_CONFIRMED'); });
test('null layers are unconfirmed, not an empty configuration', () => { const v = fixture(); v.layers = null; assert.equal(run(v).category, 'CONFIG_READ_SHAPE_MISMATCH'); });
test('malformed layer fails closed', () => { const v = fixture(); v.layers[0].config = null; assert.equal(run(v).category, 'CONFIG_LAYER_SHAPE_MISMATCH'); });
test('secrets in raw/effective/unrelated data never enter diagnostics', () => {
  for (const source of ['raw', 'effective', 'unrelated']) {
    const v = fixture();
    if (source === 'raw') raw(v).oauth.client_secret = 'SENSITIVE_SENTINEL';
    if (source === 'effective') typed(v).http_headers = { Authorization: 'SENSITIVE_SENTINEL' };
    if (source === 'unrelated') v.config.account = { token: 'SENSITIVE_SENTINEL' };
    const result = run(v);
    assert.ok(!JSON.stringify(result).includes('SENSITIVE_SENTINEL'));
    assert.equal(result.status, source === 'unrelated' ? 'PASS' : 'NOT_CONFIRMED');
  }
});
