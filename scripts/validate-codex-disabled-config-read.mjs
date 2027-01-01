// Pure config/read result validation. No filesystem, process, network or MCP calls.
// The omitted-false representation below is verified only for this pinned backend.
export const VERIFIED_BACKEND_SHA256 = 'f6dbf48cb70f62649c645f26c87dc9bf84cc36986202dfad8e12fb5b8ca70312';

const authKeys = ['bearer_token_env_var', 'http_headers', 'env_http_headers', 'http_headers_helper'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => object(value) && Object.hasOwn(value, key);
const hasStaticAuth = value => authKeys.some(key => own(value, key)) || own(value?.oauth, 'client_secret');

function fixedMismatches(value, expected, { normalizedRequired = false } = {}) {
  if (!object(value)) return ['definition'];
  const checks = {
    url: value.url === expected.resource,
    oauth_resource: value.oauth_resource === expected.resource,
    scopes: Array.isArray(value.scopes) && value.scopes.length === 1 && value.scopes[0] === 'mcp:read',
    enabled: value.enabled === false,
    required: value.required === false || (normalizedRequired && !own(value, 'required')),
    default_tools_approval_mode: value.default_tools_approval_mode === 'prompt',
    client_id: value.oauth?.client_id === expected.clientId,
    callback_url: value.oauth?.callback_url === expected.callbackUrl,
    static_auth_absent: !hasStaticAuth(value),
  };
  return Object.entries(checks).filter(([, ok]) => !ok).map(([key]) => key);
}

/**
 * Validate one requested disabled definition, not GUI editability or Host Catalog.
 * No returned configuration values, file paths or error messages enter the result.
 * Raw required=false remains mandatory; only the pinned normalized projection may omit it.
 */
export function validateDisabledConfigRead(result, expected) {
  const fail = (category, fields = [], evidence = {}) => ({
    status: 'NOT_CONFIRMED', category, mismatchedFields: fields, ...evidence,
    guiVerified: false, hostCatalogVerified: false,
  });
  if (!object(expected) || typeof expected.serverName !== 'string' || typeof expected.resource !== 'string' ||
      typeof expected.clientId !== 'string' || typeof expected.callbackUrl !== 'string' ||
      !['user', 'project'].includes(expected.layerType)) return fail('INVALID_EXPECTATION');
  if (expected.backendSha256 !== VERIFIED_BACKEND_SHA256) return fail('UNVERIFIED_BACKEND_NORMALIZATION');
  if (!object(result) || !object(result.config) || !Array.isArray(result.layers)) return fail('CONFIG_READ_SHAPE_MISMATCH');

  const definitions = [];
  for (const layer of result.layers) {
    if (!object(layer) || !object(layer.name) || !object(layer.config)) return fail('CONFIG_LAYER_SHAPE_MISMATCH');
    const entries = layer.config.mcp_servers;
    if (entries != null && !object(entries)) return fail('CONFIG_LAYER_SHAPE_MISMATCH');
    for (const [name, value] of Object.entries(entries ?? {})) {
      if (name === expected.serverName || value?.url === expected.resource || value?.oauth_resource === expected.resource) {
        definitions.push({ layerType: layer.name.type, active: !layer.disabledReason, name, value });
      }
    }
  }
  if (definitions.length !== 1) return fail('RAW_DEFINITION_COUNT_MISMATCH', [], { relatedDefinitionCount: definitions.length });
  const raw = definitions[0];
  if (!raw.active) return fail('DEFINITION_LAYER_DISABLED');
  if (raw.layerType !== expected.layerType || raw.name !== expected.serverName) return fail('DEFINITION_ORIGIN_MISMATCH');
  const rawMismatch = fixedMismatches(raw.value, expected);
  if (rawMismatch.length) return fail('RAW_FIXED_FIELDS_MISMATCH', rawMismatch);

  const effective = result.config.mcp_servers?.[expected.serverName];
  if (!object(effective)) return fail('EFFECTIVE_DEFINITION_ABSENT');
  const effectiveMismatch = fixedMismatches(effective, expected, { normalizedRequired: true });
  if (effectiveMismatch.length) return fail('EFFECTIVE_FIXED_FIELDS_MISMATCH', effectiveMismatch);
  return {
    status: 'PASS', category: 'SINGLE_DISABLED_DEFINITION_CONFIRMED', layerType: raw.layerType,
    relatedDefinitionCount: 1, rawRequiredExplicitlyFalse: true, effectiveDefinitionPresent: true,
    effectiveEnabledExplicitlyFalse: true,
    normalizedRequiredRepresentation: own(effective, 'required') ? 'EXPLICIT_FALSE' : 'OMITTED_FALSE_PINNED_BACKEND',
    guiVerified: false, hostCatalogVerified: false,
  };
}
