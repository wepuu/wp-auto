import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import type { Provider } from 'oidc-provider';
import type { KeyCustody, SigningKeyDescriptor } from '@wepuu/key-custody';
import {
  DenyAllAccountRegistry,
  DenyAllGrantClaimsResolver,
  DenyAllResourceRegistry,
  allowRegisteredNativeLoopbackPort,
  createAuthorizationProvider,
  refreshTokenTtl,
  type OidcAdapterShape
} from '../src/index.js';

test('refresh TTL enforces 30-day inactivity and 90-day absolute family life', () => {
  const day = 24 * 60 * 60;
  assert.equal(refreshTokenTtl({}, 1_000), 30 * day);
  assert.equal(refreshTokenTtl({ iiat: 1_000 }, 1_000 + 70 * day), 20 * day);
  assert.equal(refreshTokenTtl({ iiat: 1_000 }, 1_000 + 90 * day), 1);
});

test('native loopback redirect permits only a registered 127.0.0.1 path with a dynamic port', async () => {
  const client = { redirectUris: ['http://127.0.0.1/callback'] };
  const provider = {
    Client: { find: async (clientId: string) => clientId === 'codex-client' ? client : undefined }
  } as unknown as Provider;
  const allowed = new URL('https://auth.example.test/auth?client_id=codex-client&redirect_uri=http%3A%2F%2F127.0.0.1%3A53123%2Fcallback');
  assert.equal(await allowRegisteredNativeLoopbackPort(provider, allowed), true);
  assert.equal(client.redirectUris.includes('http://127.0.0.1:53123/callback'), true);

  for (let port = 53124; port < 53134; port += 1) {
    const bounded = new URL(`https://auth.example.test/auth?client_id=codex-client&redirect_uri=${encodeURIComponent(`http://127.0.0.1:${port}/callback`)}`);
    assert.equal(await allowRegisteredNativeLoopbackPort(provider, bounded), true);
  }
  assert.equal(client.redirectUris.length, 9);
  assert.equal(client.redirectUris[0], 'http://127.0.0.1/callback');
  assert.equal(client.redirectUris.includes('http://127.0.0.1:53123/callback'), false);

  for (const redirect of [
    'http://localhost:53123/callback',
    'http://127.0.0.1:53123/other',
    'http://127.0.0.1:53123/callback?next=1',
    'http://user@127.0.0.1:53123/callback',
    'https://127.0.0.1:53123/callback',
    'http://127.0.0.2:53123/callback'
  ]) {
    const rejected = new URL(`https://auth.example.test/auth?client_id=codex-client&redirect_uri=${encodeURIComponent(redirect)}`);
    assert.equal(await allowRegisteredNativeLoopbackPort(provider, rejected), false, redirect);
  }
  const unknown = new URL('https://auth.example.test/auth?client_id=unknown&redirect_uri=http%3A%2F%2F127.0.0.1%3A53123%2Fcallback');
  assert.equal(await allowRegisteredNativeLoopbackPort(provider, unknown), false);
});

test('native loopback redirect requires the exact registered callback-specific path', async () => {
  const callback = 'http://127.0.0.1/callback/Abcd_1234-xy';
  const client = { redirectUris: ['http://127.0.0.1/callback', callback] };
  const provider = {
    Client: { find: async (clientId: string) => clientId === 'codex-client' ? client : undefined }
  } as unknown as Provider;
  const allowed = new URL(
    `https://auth.example.test/auth?client_id=codex-client&redirect_uri=${encodeURIComponent('http://127.0.0.1:53123/callback/Abcd_1234-xy')}`
  );
  assert.equal(await allowRegisteredNativeLoopbackPort(provider, allowed), true);
  assert.equal(client.redirectUris.includes('http://127.0.0.1:53123/callback/Abcd_1234-xy'), true);

  for (const redirect of [
    'http://127.0.0.1:53123/callback/Other_123456',
    'http://127.0.0.1:53123/callback/Abcd_1234-xy/extra',
    'http://127.0.0.1:53123/callback/Abcd_1234-xy?next=1',
    'http://localhost:53123/callback/Abcd_1234-xy'
  ]) {
    const rejected = new URL(
      `https://auth.example.test/auth?client_id=codex-client&redirect_uri=${encodeURIComponent(redirect)}`
    );
    assert.equal(await allowRegisteredNativeLoopbackPort(provider, rejected), false, redirect);
  }
});

function memoryAdapter(): new (model: string) => OidcAdapterShape {
  return class MemoryAdapter implements OidcAdapterShape {
    static readonly values = new Map<string, Record<string, unknown>>();
    readonly #model: string;
    constructor(model: string) { this.#model = model; }
    #key(id: string): string { return `${this.#model}:${id}`; }
    async upsert(id: string, payload: Record<string, unknown>): Promise<void> { MemoryAdapter.values.set(this.#key(id), payload); }
    async find(id: string): Promise<Record<string, unknown> | undefined> { return MemoryAdapter.values.get(this.#key(id)); }
    async destroy(id: string): Promise<void> { MemoryAdapter.values.delete(this.#key(id)); }
    async consume(id: string): Promise<void> {
      const value = await this.find(id);
      if (value !== undefined) await this.upsert(id, { ...value, consumed: Math.floor(Date.now() / 1_000) });
    }
    async findByUid(): Promise<undefined> { return undefined; }
    async findByUserCode(): Promise<undefined> { return undefined; }
    async revokeByGrantId(): Promise<void> {}
  };
}

function fakeCustody(kid = 'kms-key-0001'): KeyCustody {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const descriptor: SigningKeyDescriptor = {
    kid,
    algorithm: 'RS256',
    publicKey: pair.publicKey,
    publicJwk: { ...pair.publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' }
  };
  return {
    async describeSigningKey() { return descriptor; },
    async sign(input) { return sign('RSA-SHA256', input, pair.privateKey); }
  };
}

test('authorization provider publishes metadata and public-only JWKS through external signing', async (t) => {
  const provider = await createAuthorizationProvider({
    issuer: 'https://auth.example.test',
    cookieKeys: ['a'.repeat(32), 'b'.repeat(32)],
    keyCustody: fakeCustody(),
    adapter: memoryAdapter(),
    resourceRegistry: new DenyAllResourceRegistry(),
    grantClaimsResolver: new DenyAllGrantClaimsResolver(),
    accountRegistry: new DenyAllAccountRegistry()
  });
  const server = createServer(provider.callback());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error === undefined ? resolve() : reject(error))));
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  const metadata = await (await fetch(`${base}/.well-known/openid-configuration`)).json() as Record<string, unknown>;
  assert.equal(metadata['issuer'], 'https://auth.example.test');
  assert.deepEqual(metadata['code_challenge_methods_supported'], ['S256']);
  assert.equal(metadata['authorization_response_iss_parameter_supported'], true);
  assert.deepEqual(metadata['scopes_supported'], ['openid', 'offline_access']);
  const discovery = await fetch(`${base}/.well-known/oauth-authorization-server`, { redirect: 'manual' });
  assert.equal(discovery.status, 200);
  const oauth = await discovery.json() as Record<string, unknown>;
  for (const field of ['issuer', 'authorization_endpoint', 'token_endpoint', 'revocation_endpoint', 'jwks_uri']) {
    assert.equal(typeof oauth[field], 'string', field);
    assert.equal(oauth[field], metadata[field], field);
  }
  assert.deepEqual(oauth['code_challenge_methods_supported'], ['S256']);
  assert.equal(oauth['authorization_response_iss_parameter_supported'], true);
  const methods = oauth['token_endpoint_auth_methods_supported'];
  assert.ok(Array.isArray(methods) && methods.includes('none'), 'public_client_auth_method');
  assert.equal(oauth['registration_endpoint'], undefined);
  const jwks = await (await fetch(`${base}/jwks`)).json() as { keys: Array<Record<string, unknown>> };
  assert.equal(jwks.keys[0]?.['kid'], 'kms-key-0001');
  assert.equal(jwks.keys[0]?.['d'], undefined);
});

test('M1 predefined web clients enforce exact callbacks and identify the issuer on errors', async (t) => {
  const stable = 'https://chatgpt.com/connector_platform_oauth_redirect';
  const specific = 'https://chatgpt.com/connector/oauth/m1-example';
  const provider = await createAuthorizationProvider({
    issuer: 'https://auth.example.test',
    cookieKeys: ['a'.repeat(32), 'b'.repeat(32)],
    keyCustody: fakeCustody(),
    adapter: memoryAdapter(),
    clients: [
      { clientId: 'm1-stable', redirectUris: [stable] },
      { clientId: 'm1-specific', redirectUris: [specific] }
    ],
    resourceRegistry: new DenyAllResourceRegistry(),
    grantClaimsResolver: new DenyAllGrantClaimsResolver(),
    accountRegistry: new DenyAllAccountRegistry()
  });
  const server = createServer(provider.callback());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error === undefined ? resolve() : reject(error))));
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  for (const [id, registered, other] of [
    ['m1-stable', stable, specific], ['m1-specific', specific, stable]
  ] as const) {
    const client = await provider.Client.find(id);
    assert.ok(client);
    assert.equal(client.tokenEndpointAuthMethod, 'none');
    for (const uri of [registered, other, registered + '/', registered + '?x=1', registered.replace('https:', 'http:')]) {
      const request = new URL('/auth', provider.issuer);
      request.searchParams.set('client_id', id);
      request.searchParams.set('redirect_uri', uri);
      assert.equal(await allowRegisteredNativeLoopbackPort(provider, request), uri === registered);
      assert.equal(client.redirectUriAllowed(uri), uri === registered);
    }
    assert.deepEqual(client.redirectUris, [registered]);
    // Omit the required PKCE challenge. Never follow the external redirect.
    const params = new URLSearchParams({
      client_id: id, redirect_uri: registered, response_type: 'code', state: 'm1-error-check'
    });
    const response = await fetch(`http://127.0.0.1:${address.port}/auth?${params}`, { redirect: 'manual' });
    assert.equal(response.status, 303);
    const location = response.headers.get('location');
    assert.ok(location);
    const target = new URL(location);
    assert.equal(target.origin + target.pathname, registered);
    assert.deepEqual(target.searchParams.getAll('iss'), [provider.issuer]);
    assert.equal(target.searchParams.get('state'), 'm1-error-check');
    assert.equal(target.searchParams.get('error'), 'invalid_request');
    assert.equal(target.searchParams.has('code'), false);
  }
});

test('JWKS publishes active then overlap keys without private material', async (t) => {
  const active = fakeCustody();
  const previous = fakeCustody('kms-key-previous');
  const previousDescriptor = await previous.describeSigningKey();
  const provider = await createAuthorizationProvider({
    issuer: 'https://auth.example.test',
    cookieKeys: ['a'.repeat(32), 'b'.repeat(32)],
    keyCustody: active,
    verificationKeys: [{ descriptor: previousDescriptor, status: 'retiring' }],
    adapter: memoryAdapter(),
    resourceRegistry: new DenyAllResourceRegistry(),
    grantClaimsResolver: new DenyAllGrantClaimsResolver(),
    accountRegistry: new DenyAllAccountRegistry()
  });
  const server = createServer(provider.callback());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error === undefined ? resolve() : reject(error))));
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object');
  const jwks = await (await fetch(`http://127.0.0.1:${address.port}/jwks`)).json() as { keys: Array<Record<string, unknown>> };
  assert.equal(jwks.keys.length, 2);
  assert.ok(jwks.keys.every((key) => key['d'] === undefined && key['alg'] === 'RS256'));
});

test('provider Grant preserves a preassigned platform grant id', async () => {
  const provider = await createAuthorizationProvider({
    issuer: 'https://auth.example.test',
    cookieKeys: ['a'.repeat(32), 'b'.repeat(32)],
    keyCustody: fakeCustody(),
    adapter: memoryAdapter(),
    resourceRegistry: new DenyAllResourceRegistry(),
    grantClaimsResolver: new DenyAllGrantClaimsResolver(),
    accountRegistry: new DenyAllAccountRegistry(),
    clients: [{ clientId: 'client_00000001', redirectUris: ['http://127.0.0.1/callback'] }]
  });
  const platformGrantId = 'grant_000000000000000000000001';
  const grant = new provider.Grant({ accountId: 'account_00000001', clientId: 'client_00000001' });
  Object.assign(grant, { jti: platformGrantId });
  grant.addResourceScope('https://site.example.test/wp-json/wp-auto/mcp', 'mcp:read');
  assert.equal(await grant.save(), platformGrantId);
  assert.ok(await provider.Grant.find(platformGrantId));
});

test('provider Grant can add OIDC consent to an existing resource grant', async () => {
  const provider = await createAuthorizationProvider({
    issuer: 'https://auth.example.test',
    cookieKeys: ['a'.repeat(32), 'b'.repeat(32)],
    keyCustody: fakeCustody(),
    adapter: memoryAdapter(),
    resourceRegistry: new DenyAllResourceRegistry(),
    grantClaimsResolver: new DenyAllGrantClaimsResolver(),
    accountRegistry: new DenyAllAccountRegistry(),
    clients: [{ clientId: 'client_00000001', redirectUris: ['http://127.0.0.1/callback'] }]
  });
  const platformGrantId = 'grant_000000000000000000000001';
  const initial = new provider.Grant({ accountId: 'account_00000001', clientId: 'client_00000001' });
  Object.assign(initial, { jti: platformGrantId });
  initial.addResourceScope('https://site.example.test/wp-json/wp-auto/mcp', 'mcp:read');
  await initial.save();

  const existing = await provider.Grant.find(platformGrantId);
  assert.ok(existing);
  existing.addOIDCScope('openid offline_access');
  assert.equal(await existing.save(), platformGrantId);

  const updated = await provider.Grant.find(platformGrantId);
  assert.ok(updated);
  assert.deepEqual(new Set(updated.getOIDCScope().split(' ')), new Set(['openid', 'offline_access']));
  assert.equal(updated.getResourceScope('https://site.example.test/wp-json/wp-auto/mcp'), 'mcp:read');
});
