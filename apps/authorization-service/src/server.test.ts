import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INTERACTION_REFERRER_POLICY,
  CONSENT_INTERACTION_CSP,
  CONSENT_SUBMISSION_SCRIPT,
  authorizationErrorDiagnostic,
  consentBootstrapLocation,
  consentInteractionCsp,
  consentInteractionResult,
  consentGrantUpdatePlan,
  createGrantRevocationContext,
  interactionResource,
  interactionSubmissionHeaderRejection,
  normalizeAuthorizationResources,
  requireRenewalConsent,
  loadOfflineProfile,
  loadCreationProfile,
  loadPublishingProfile,
  oauthConsentBootstrapMatches,
  oauthResumeStageDiagnostic,
  providerGrantRevocationReason,
  safeOAuthFailure,
  serverErrorDiagnostic
} from './server.js';

const resource = 'https://site.example.test/wp-json/wp-auto/mcp';

const issuer = 'https://auth.example.test';
const clientId = 'wpauto-chatgpt-read-demo';
const client = { clientId, redirectUris: ['https://chatgpt.com/connector_platform_oauth_redirect'] };
const config = { issuer, clientId, resources: [resource, 'https://second.test/wp-json/wp-auto/mcp'] };
const env = { WEPUU_M1_OFFLINE_PROFILE: JSON.stringify(config) };

test('M3 publisher is explicit, single-site and cannot combine draft or legacy permissions', () => {
  const id = 'wpauto-chatgpt-publish-demo';
  const entry = { ...client, clientId: id };
  const value = { issuer, clientId: id, resources: [resource] };
  const load = (input: unknown) => loadPublishingProfile(
    { WEPUU_M3_PUBLISH_PROFILE: JSON.stringify(input) }, issuer, [entry]);
  assert.equal(loadPublishingProfile({}, issuer, []), undefined);
  assert.throws(() => loadPublishingProfile({}, issuer, [entry]));
  assert.throws(() => load({ ...value, resources: config.resources }));
  assert.throws(() => load({ ...value, refreshLimitPerMinute: 20 }));
  const profile = load(value);
  const scope = 'openid offline_access mcp:read mcp:publish';
  const params = { scope, client_id: id, resource, response_type: 'code' };
  assert.ok(requireRenewalConsent(new URLSearchParams(params), profile));
  for (const override of [{ client_id: clientId }, { client_id: 'ordinary' }, { resource: config.resources[1] ?? '' },
    { scope: scope + ' mcp:content.write' }, { scope: 'mcp:read mcp:publish' }, { prompt: 'none' }]) {
    assert.equal(requireRenewalConsent(new URLSearchParams({ ...params, ...override }), profile), false);
  }
});

test('M2 creator is single-site, explicit and independent of the reader', () => {
  const id = 'wpauto-chatgpt-create-demo';
  const clients = [client, { ...client, clientId: id }];
  const create = { issuer, clientId: id, resources: [resource] };
  const settings = { ...env, WEPUU_M2_CREATION_PROFILE: JSON.stringify(create) };
  const creator = loadCreationProfile(settings, issuer, clients);
  const reader = loadOfflineProfile(settings, issuer, clients);
  assert.equal(creator?.burstResource, undefined);
  const enabled = { ...settings, WEPUU_M2_CREATION_PROFILE: JSON.stringify({ ...create, refreshLimitPerMinute: 20 }) };
  assert.equal(loadCreationProfile(enabled, issuer, clients)?.burstResource, resource);
  assert.deepEqual(loadOfflineProfile(enabled, issuer, clients), reader);
  assert.throws(() => loadOfflineProfile({
    WEPUU_M1_OFFLINE_PROFILE: JSON.stringify({ ...config, refreshLimitPerMinute: 20 })
  }, issuer, clients));
  assert.equal(loadCreationProfile(env, issuer, [client]), undefined);
  assert.throws(() => loadCreationProfile(env, issuer, clients));
  assert.throws(() => loadCreationProfile(settings, issuer, [client]));
  for (const patch of [{ resources: config.resources }, { clientId }, { issuer: issuer + '/' },
    { refreshLimitPerMinute: 21 }, { refreshLimitPerMinute: '20' }, { refreshLimitPerMinute: 0 }]) {
    assert.throws(() => loadCreationProfile({
      WEPUU_M2_CREATION_PROFILE: JSON.stringify({ ...create, ...patch })
    }, issuer, clients));
  }
  const scope = 'openid offline_access mcp:read mcp:content.write mcp:media.write mcp:taxonomy.write mcp:seo.write';
  const request = { client_id: id, scope, resource, response_type: 'code' };
  for (const changes of [{ scope: scope + ' mcp:publish' }, { resource: config.resources[1] ?? '' },
    { prompt: 'none' }, ...scope.split(' ').map((item) => ({ scope: scope.replace(item, '').trim() }))]) {
    assert.equal(requireRenewalConsent(new URLSearchParams({ ...request, ...changes }), creator), false);
  }
  assert.equal(requireRenewalConsent(new URLSearchParams({ ...request, client_id: clientId }), reader), false);
  const params = new URLSearchParams(request);
  assert.equal(requireRenewalConsent(params, creator), true);
  assert.equal(params.get('prompt'), 'consent');
});

test('M1 dedicated registration, issuer and exact resources must match the offline profile', () => {
  assert.equal(loadOfflineProfile({}, issuer, []), undefined);
  assert.throws(() => loadOfflineProfile({}, issuer, [client]));
  assert.throws(() => loadOfflineProfile(env, issuer, []));
  assert.throws(() => loadOfflineProfile(env, issuer + '/', [client]));
  assert.throws(() => loadOfflineProfile(env, issuer, [{ clientId, redirectUris: [issuer] }]));
  assert.throws(() => loadOfflineProfile({ WEPUU_M1_RENEWAL_ISSUER: issuer }, issuer, []));
  assert.throws(() => loadOfflineProfile({ WEPUU_M1_OFFLINE_PROFILE: '{' }, issuer, [client]));
  for (const bad of [resource, resource + '/', resource + '?q', resource + '#', 'https://*.test/wp-json/wp-auto/mcp',
    resource.replace('https:', 'http:'), resource.replace('site.', 'user@site.'), resource.replace('site.', '-site.')]) {
    assert.throws(() => loadOfflineProfile({
      WEPUU_M1_OFFLINE_PROFILE: JSON.stringify({ ...config, resources: [resource, bad] })
    }, issuer, [client]));
  }
});

test('M1 renewal requires an explicit read-only request and never overrides a prompt', () => {
  const profile = loadOfflineProfile(env, issuer, [client]);
  const params = new URLSearchParams({ client_id: clientId, resource,
    scope: 'openid mcp:read offline_access', response_type: 'code' });
  assert.equal(requireRenewalConsent(params, undefined), false);
  for (const [key, value] of Object.entries({ resource: resource + '/', prompt: 'none', request: 'invalid',
    request_uri: 'invalid', scope: 'openid mcp:read offline_access mcp:seo.write', response_type: 'token' })) {
    const changed = new URLSearchParams(params);
    changed.set(key, value);
    assert.equal(requireRenewalConsent(changed, profile), false);
  }
  for (const key of ['resource', 'scope', 'client_id', 'response_type']) {
    const duplicate = new URLSearchParams(params);
    duplicate.append(key, 'other');
    assert.equal(requireRenewalConsent(duplicate, profile), false);
  }
  const other = new URLSearchParams(params);
  other.set('client_id', 'm1-chatgpt-oidc');
  assert.equal(requireRenewalConsent(other, profile), true);
  assert.equal(other.has('prompt'), false);
  const missing = new URLSearchParams(params);
  missing.set('scope', 'openid mcp:read');
  assert.equal(requireRenewalConsent(missing, profile), false);
  assert.equal(requireRenewalConsent(params, profile), true);
  assert.equal(params.get('prompt'), 'consent');
  assert.equal(requireRenewalConsent(params, profile), true);
  params.set('resource', 'https://second.test/wp-json/wp-auto/mcp');
  assert.equal(requireRenewalConsent(params, profile), true);
  params.set('resource', 'https://second.test.evil.test/wp-json/wp-auto/mcp');
  assert.equal(requireRenewalConsent(params, profile), false);
});

test('provider request context identifies only an explicit consumed refresh replay', () => {
  assert.equal(providerGrantRevocationReason({
    oidc: {
      route: 'token',
      params: { grant_type: 'refresh_token' },
      entities: { RefreshToken: { consumed: 1_760_000_000 } }
    }
  }), 'refresh_replay');
  for (const context of [
    undefined,
    { oidc: { route: 'revocation', params: {}, entities: { RefreshToken: { consumed: 1 } } } },
    { oidc: { route: 'token', params: { grant_type: 'authorization_code' }, entities: {} } },
    { oidc: { route: 'token', params: { grant_type: 'refresh_token' }, entities: { RefreshToken: {} } } }
  ]) {
    assert.equal(providerGrantRevocationReason(context), 'token_revoked');
  }
});

test('provider revocation contexts remain isolated across concurrent requests', async () => {
  const context = createGrantRevocationContext();
  let releaseReplay!: () => void;
  const replayBarrier = new Promise<void>((resolve) => { releaseReplay = resolve; });
  const replay = context.run({
    oidc: {
      route: 'token', params: { grant_type: 'refresh_token' },
      entities: { RefreshToken: { consumed: 1 } }
    }
  }, async () => {
    await replayBarrier;
    return context.resolve();
  });
  const revocation = context.run({
    oidc: { route: 'revocation', params: {}, entities: { RefreshToken: { consumed: 1 } } }
  }, async () => {
    releaseReplay();
    await Promise.resolve();
    return context.resolve();
  });
  assert.deepEqual(await Promise.all([replay, revocation]), ['refresh_replay', 'token_revoked']);
  assert.equal(context.resolve(), 'token_revoked');
});

test('OAuth resume stage diagnostics contain no request or tenant data', () => {
  assert.deepEqual(oauthResumeStageDiagnostic('interaction_ended'), {
    event: 'oauth.interaction_ended'
  });
  assert.deepEqual(oauthResumeStageDiagnostic('authorization_accepted'), {
    event: 'oauth.authorization_accepted'
  });
  assert.deepEqual(oauthResumeStageDiagnostic('authorization_success'), {
    event: 'oauth.authorization_success'
  });
});

test('interaction form preserves a verifiable Origin without disclosing its path', () => {
  assert.equal(INTERACTION_REFERRER_POLICY, 'strict-origin');
});

test('consent submission locks after the first decision under a hash-pinned CSP', () => {
  assert.match(CONSENT_SUBMISSION_SCRIPT, /dataset\.submitting === 'true'/u);
  assert.match(CONSENT_SUBMISSION_SCRIPT, /setAttribute\('aria-disabled', 'true'\)/u);
  assert.doesNotMatch(CONSENT_SUBMISSION_SCRIPT, /\.disabled = true/u);
  assert.match(CONSENT_SUBMISSION_SCRIPT, /decision\.value = submitter\.value/u);
  assert.match(CONSENT_INTERACTION_CSP, /script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/u);
  assert.doesNotMatch(CONSENT_INTERACTION_CSP, /unsafe-inline/u);
});

test('consent CSP allows only the exact validated callback origin', () => {
  const loopback = consentInteractionCsp('http://127.0.0.1:49152/callback?client=value');
  assert.match(loopback ?? '', /form-action 'self' http:\/\/127\.0\.0\.1:49152/u);
  assert.doesNotMatch(loopback ?? '', /callback|client=value|\*/u);

  const web = consentInteractionCsp('https://client.example.test/oauth/callback');
  assert.match(web ?? '', /form-action 'self' https:\/\/client\.example\.test/u);
  assert.doesNotMatch(web ?? '', /oauth\/callback/u);
});

test('consent CSP rejects unsafe or ambiguous callback origins', () => {
  assert.equal(consentInteractionCsp('http://client.example.test/callback'), undefined);
  assert.equal(consentInteractionCsp('http://127.0.0.1/callback'), undefined);
  assert.equal(consentInteractionCsp('https://user:secret@client.example.test/callback'), undefined);
  assert.equal(consentInteractionCsp('https://client.example.test/callback#fragment'), undefined);
  assert.equal(consentInteractionCsp('not-a-url'), undefined);
  assert.equal(consentInteractionCsp(undefined), undefined);
});

test('interaction resource accepts a string or bounded identical repetitions', () => {
  assert.equal(interactionResource({ resource }), resource);
  assert.equal(interactionResource({ resource: [resource, resource] }), resource);
  assert.equal(interactionResource({ resource: [resource, resource, resource, resource] }), resource);
});

test('interaction resource rejects ambiguity, invalid types and excessive repetitions', () => {
  assert.equal(interactionResource({}), undefined);
  assert.equal(interactionResource({ resource: [] }), undefined);
  assert.equal(interactionResource({ resource: [resource, 'https://other.example.test/mcp'] }), undefined);
  assert.equal(interactionResource({ resource: [resource, 1] }), undefined);
  assert.equal(interactionResource({ resource: Array(5).fill(resource) }), undefined);
});

test('authorization entrypoint folds only bounded identical resource parameters', () => {
  const duplicated = new URL(`https://platform.example.test/auth?resource=${encodeURIComponent(resource)}&resource=${encodeURIComponent(resource)}`);
  assert.equal(normalizeAuthorizationResources(duplicated), true);
  assert.deepEqual(duplicated.searchParams.getAll('resource'), [resource]);

  const distinct = new URL(`https://platform.example.test/auth?resource=${encodeURIComponent(resource)}&resource=${encodeURIComponent('https://other.example.test/mcp')}`);
  assert.equal(normalizeAuthorizationResources(distinct), false);
  const excessive = new URL('https://platform.example.test/auth');
  for (let index = 0; index < 5; index += 1) excessive.searchParams.append('resource', resource);
  assert.equal(normalizeAuthorizationResources(excessive), false);
  assert.equal(normalizeAuthorizationResources(new URL('https://platform.example.test/auth?resource=')), false);
});

test('interaction submission headers require a same-origin URL-encoded POST', () => {
  const expectedOrigin = 'https://auth.example.test';
  assert.equal(interactionSubmissionHeaderRejection({
    method: 'POST', contentType: 'application/x-www-form-urlencoded', origin: expectedOrigin, expectedOrigin
  }), undefined);
  assert.equal(interactionSubmissionHeaderRejection({
    method: 'POST', contentType: 'application/x-www-form-urlencoded;charset=UTF-8', origin: expectedOrigin, expectedOrigin
  }), undefined);
  assert.deepEqual(interactionSubmissionHeaderRejection({
    method: 'GET', contentType: undefined, origin: undefined, expectedOrigin
  }), { status: 405, reason: 'method_or_content_type' });
  assert.deepEqual(interactionSubmissionHeaderRejection({
    method: 'POST', contentType: 'application/x-www-form-urlencoded', origin: 'https://other.example.test', expectedOrigin
  }), { status: 403, reason: 'origin_unexpected' });
  assert.deepEqual(interactionSubmissionHeaderRejection({
    method: 'POST', contentType: 'application/x-www-form-urlencoded', origin: undefined, expectedOrigin
  }), { status: 403, reason: 'origin_missing' });
  assert.deepEqual(interactionSubmissionHeaderRejection({
    method: 'POST', contentType: 'application/x-www-form-urlencoded', origin: 'null', expectedOrigin
  }), { status: 403, reason: 'origin_null' });
});

test('OAuth failure diagnostics expose only bounded class and machine code', () => {
  const error = Object.assign(new TypeError('token and request detail must not be logged'), {
    code: 'ERR_SAFE_CODE', error: 'invalid_request'
  });
  assert.deepEqual(safeOAuthFailure(error), {
    name: 'TypeError', code: 'ERR_SAFE_CODE', oauthError: 'invalid_request'
  });
  assert.deepEqual(safeOAuthFailure(Object.assign(new Error('secret'), { name: 'SessionNotFound' })), {
    name: 'SessionNotFound'
  });
  assert.deepEqual(safeOAuthFailure(Object.assign(new Error('invalid_request'), {
    name: 'SessionNotFound',
    error: 'invalid_request',
    error_description: 'authorization session and cookie identifier mismatch'
  })), {
    name: 'SessionNotFound', oauthError: 'invalid_request', reason: 'authorization_cookie_mismatch'
  });
  assert.deepEqual(safeOAuthFailure(Object.assign(new Error('invalid_request'), {
    name: 'SessionNotFound',
    error_description: 'attacker-controlled detail must not be logged'
  })), { name: 'SessionNotFound' });
  assert.deepEqual(safeOAuthFailure(Object.assign(new Error('secret'), { code: 'unsafe-detail' })), { name: 'Error' });
  assert.deepEqual(safeOAuthFailure({ message: 'secret' }), { name: 'UnknownError' });
});

test('authorization error diagnostics remain content-free and omit error detail', () => {
  const error = Object.assign(new TypeError('token, redirect URI and request detail must not be logged'), {
    code: 'ERR_SAFE_CODE', error: 'invalid_request', error_description: 'attacker-controlled detail'
  });
  const diagnostic = authorizationErrorDiagnostic(error);
  assert.deepEqual(diagnostic, {
    event: 'oauth.authorization_error',
    name: 'TypeError',
    code: 'ERR_SAFE_CODE',
    oauthError: 'invalid_request'
  });
  assert.doesNotMatch(JSON.stringify(diagnostic), /token|redirect|attacker/u);
});

test('server error diagnostics remain content-free and omit internal detail', () => {
  const diagnostic = serverErrorDiagnostic(new Error('database, account and request detail must not be logged'));
  assert.deepEqual(diagnostic, { event: 'oauth.server_error', name: 'Error' });
  assert.doesNotMatch(JSON.stringify(diagnostic), /database|account|request/u);
});

test('consent result follows the oidc-provider example for new and existing grants', () => {
  assert.deepEqual(consentInteractionResult(undefined, 'grant_new'), {
    consent: { grantId: 'grant_new' }
  });
  assert.deepEqual(consentInteractionResult('grant_existing', 'grant_existing'), {
    consent: {}
  });
});

test('missing platform consent carries only an opaque signed request in the URL fragment', () => {
  const request = 'eyJhbGciOiJSUzI1NiJ9.eyJraW5kIjoib2F1dGhfY29uc2VudF9ib290c3RyYXAifQ.signature';
  const location = consentBootstrapLocation(request);
  assert.equal(location, `/v1/consent/start#request=${request}`);
  assert.equal(location.includes(resource), false);
});

test('local WordPress denial can resume only the exact originating OAuth interaction', () => {
  const expected = {
    interactionUid: 'interaction_12345678', clientId: 'client_00000001', resource, scopes: ['mcp:read']
  };
  assert.equal(oauthConsentBootstrapMatches(expected, expected), true);
  assert.equal(oauthConsentBootstrapMatches({ ...expected, interactionUid: 'interaction_other1' }, expected), false);
  assert.equal(oauthConsentBootstrapMatches({ ...expected, clientId: 'client_other001' }, expected), false);
  assert.equal(oauthConsentBootstrapMatches({ ...expected, resource: 'https://other.example.test/mcp' }, expected), false);
  assert.equal(oauthConsentBootstrapMatches({ ...expected, scopes: ['mcp:content.write'] }, expected), false);
});

test('consent grant update reuses the exactly bound grant and only missing approved values', () => {
  assert.deepEqual(consentGrantUpdatePlan({
    providerGrantId: 'grant_000000000000000000000001',
    platformGrantId: 'grant_000000000000000000000001',
    resource,
    scopes: ['mcp:read'],
    promptDetails: {
      missingOIDCScope: ['openid', 'offline_access'],
      missingOIDCClaims: ['sub']
    }
  }), {
    existingGrantId: 'grant_000000000000000000000001',
    oidcScopes: ['openid', 'offline_access'],
    oidcClaims: ['sub'],
    resourceScopes: []
  });

  assert.deepEqual(consentGrantUpdatePlan({
    providerGrantId: undefined,
    platformGrantId: 'grant_000000000000000000000001',
    resource,
    scopes: ['mcp:read'],
    promptDetails: { missingResourceScopes: { [resource]: ['mcp:read'] } }
  }), {
    oidcScopes: [], oidcClaims: [], resourceScopes: [{ resource, scopes: ['mcp:read'] }]
  });
});

test('consent grant update fails closed on grant, resource, scope and OIDC expansion', () => {
  const base = {
    providerGrantId: 'grant_other',
    platformGrantId: 'grant_expected',
    resource,
    scopes: ['mcp:read'],
    promptDetails: {}
  } as const;
  assert.throws(() => consentGrantUpdatePlan(base), (error: unknown) =>
    error instanceof Error && 'category' in error && error.category === 'grant.binding_mismatch');
  assert.throws(() => consentGrantUpdatePlan({
    ...base, providerGrantId: undefined, promptDetails: { missingOIDCScope: ['profile'] }
  }), (error: unknown) => error instanceof Error && 'category' in error && error.category === 'grant.scope_mismatch');
  assert.throws(() => consentGrantUpdatePlan({
    ...base, providerGrantId: undefined,
    promptDetails: { missingResourceScopes: { 'https://other.example.test/mcp': ['mcp:read'] } }
  }), (error: unknown) => error instanceof Error && 'category' in error && error.category === 'grant.resource_mismatch');
  assert.throws(() => consentGrantUpdatePlan({
    ...base, providerGrantId: undefined,
    promptDetails: { missingResourceScopes: { [resource]: ['mcp:content.write'] } }
  }), (error: unknown) => error instanceof Error && 'category' in error && error.category === 'grant.scope_mismatch');
});
