import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AccountPrincipal, GrantView, SiteView, TenantContext, TenantMembershipView, TenantView } from '@wepuu/contracts';
import type { SecurityEventView } from '@wepuu/database';
import type { SecurityAuditEvent, SecurityAuditSink } from '@wepuu/security-audit';
import { createAccountAuth, MockOtpEmailSender, type AccountAuth } from '@wepuu/account-auth';
import { Database, PostgresAccountLoginTransactionStore } from '@wepuu/database';
import { PairingDiagnosticError } from '@wepuu/pairing';
import {
  buildControlApi,
  SessionAccountIdentityProvider,
  type AccountIdentityProvider,
  type AccountLoginTransactionStore,
  type ConsoleAuthStore,
  type ControlStore,
  type PairingOperations
} from './server.js';

const tenantId = '018f47a8-66e9-7b24-a43d-8a84a9b3f822';

class MemoryAudit implements SecurityAuditSink {
  readonly events: SecurityAuditEvent[] = [];
  write(event: SecurityAuditEvent): Promise<void> { this.events.push(event); return Promise.resolve(); }
}

class StaticIdentity implements AccountIdentityProvider {
  readonly #principal: AccountPrincipal | undefined;
  constructor(principal?: AccountPrincipal) { this.#principal = principal; }
  authenticate(): Promise<AccountPrincipal | undefined> { return Promise.resolve(this.#principal); }
}

class StaticStore implements ControlStore {
  readonly contexts: TenantContext[] = [];
  readonly sites: SiteView[] = [];
  readonly grants: GrantView[] = [];
  readonly events: SecurityEventView[] = [];
  revokedGrant: string | undefined;
  findTenant(context: TenantContext): Promise<TenantView> {
    this.contexts.push(context);
    return Promise.resolve({ id: context.tenantId, status: 'active', createdAt: '2026-09-16T00:00:00.000Z' });
  }
  listSecurityEvents(
    _context: TenantContext,
    limit: number,
    offset = 0,
    outcome?: SecurityEventView['outcome']
  ): Promise<readonly SecurityEventView[]> {
    const filtered = outcome === undefined ? this.events : this.events.filter((event) => event.outcome === outcome);
    return Promise.resolve(filtered.slice(offset, offset + limit));
  }
  listSites(): Promise<readonly SiteView[]> { return Promise.resolve(this.sites); }
  findActiveSite(): Promise<SiteView | undefined> { return Promise.resolve(undefined); }
  listGrants(): Promise<readonly GrantView[]> { return Promise.resolve(this.grants); }
  revokeGrant(_context: TenantContext, grantId: string): Promise<boolean> {
    this.revokedGrant = grantId;
    return Promise.resolve(true);
  }
  disconnectSite(): Promise<boolean> { return Promise.resolve(true); }
}

class StaticAccountAuth implements AccountAuth {
  signedOut = false;
  session: Awaited<ReturnType<AccountAuth['getSession']>> = undefined;
  sessionAfterHandle: Awaited<ReturnType<AccountAuth['getSession']>> = undefined;
  deliveryOutcome: ReturnType<AccountAuth['takeDeliveryOutcome']> = 'accepted';
  lastRequest: { method: string; url: string; contentType?: string; clientIp?: string; origin?: string; body: string } | undefined;
  async handle(request: Request) {
    this.lastRequest = {
      method: request.method,
      url: request.url,
      ...(request.headers.get('content-type') === null ? {} : { contentType: request.headers.get('content-type') ?? '' }),
      ...(request.headers.get('x-wepuu-client-ip') === null ? {} : { clientIp: request.headers.get('x-wepuu-client-ip') ?? '' }),
      ...(request.headers.get('origin') === null ? {} : { origin: request.headers.get('origin') ?? '' }),
      body: await request.text()
    };
    const headers = new Headers({ 'content-type': 'application/json' });
    headers.append('set-cookie', '__Host-wepuu_state=state; Secure; HttpOnly; Path=/');
    headers.append('set-cookie', '__Host-wepuu_nonce=nonce; Secure; HttpOnly; Path=/');
    if (request.url.endsWith('/sign-in/email-otp') && this.sessionAfterHandle !== undefined) {
      this.session = this.sessionAfterHandle;
      headers.append('set-cookie', '__Host-wepuu_session=new-session; Secure; HttpOnly; SameSite=Lax; Path=/');
    }
    return new Response('{"ok":true}', {
      status: 200,
      headers
    });
  }
  getSession() { return Promise.resolve(this.session); }
  takeDeliveryOutcome() { return this.deliveryOutcome; }
  signOut() {
    this.signedOut = true;
    return Promise.resolve(new Response(null, {
      status: 204,
      headers: { 'set-cookie': '__Host-wepuu_session=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax' }
    }));
  }
  close() { return Promise.resolve(); }
}

class MemoryLoginTransactions implements AccountLoginTransactionStore {
  token = 't'.repeat(43);
  returnPath = '/app';
  boundEmail: string | undefined;
  completed = false;
  failCompletion = false;
  create(returnPath: string) {
    this.returnPath = returnPath;
    return Promise.resolve({ token: this.token, returnPath, expiresAt: new Date(Date.now() + 600_000) });
  }
  bindEmail(_token: string, _csrf: string, email: string) {
    this.boundEmail = email;
    return Promise.resolve();
  }
  restart() {
    this.token = 'r'.repeat(43);
    this.boundEmail = undefined;
    return Promise.resolve({ token: this.token, returnPath: this.returnPath, expiresAt: new Date(Date.now() + 600_000) });
  }
  complete() {
    if (this.failCompletion) return Promise.reject(new Error('bootstrap_failed'));
    this.completed = true;
    return Promise.resolve({
      accountId: 'account_12345678', homeTenantId: tenantId, accountStatus: 'active' as const,
      returnPath: this.returnPath
    });
  }
}

class MemoryConsoleAuth implements ConsoleAuthStore {
  readonly requestId = `console_${'r'.repeat(32)}`;
  readonly browserSecret = 'b'.repeat(43);
  readonly code = 'c'.repeat(43);
  consumed = false;
  createLogin(returnPath: string) {
    return Promise.resolve({
      requestId: this.requestId, browserSecret: this.browserSecret,
      returnPath, expiresAt: new Date(Date.now() + 300_000)
    });
  }
  authorizeLogin() {
    return Promise.resolve({ requestId: this.requestId, code: this.code, expiresAt: new Date(Date.now() + 300_000) });
  }
  exchangeLogin(input: { requestId: string; browserSecret: string; code: string }) {
    if (input.requestId !== this.requestId || input.browserSecret !== this.browserSecret || input.code !== this.code
        || this.consumed) return Promise.reject(new Error('invalid'));
    this.consumed = true;
    return Promise.resolve({
      token: 's'.repeat(43), accountId: 'account_12345678', authenticationTime: 1,
      returnPath: '/app/account', expiresAt: new Date(Date.now() + 43_200_000)
    });
  }
  resolveSession() { return Promise.resolve(undefined); }
  beginLogout() { return Promise.resolve({ requestId: `console_${'l'.repeat(32)}` }); }
  validateLogout() { return Promise.resolve('/app'); }
}

void test('split domains use a fragment handoff and independent host-only console session', async () => {
  const accountAuth = new StaticAccountAuth();
  accountAuth.session = {
    sessionId: 'auth_session_console', userId: 'auth_user_console',
    createdAt: new Date(), expiresAt: new Date(Date.now() + 43_200_000)
  };
  const consoleAuth = new MemoryConsoleAuth();
  const app = buildControlApi({
    identityProvider: new StaticIdentity({
      accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'email_otp'
    }),
    consoleIdentityProvider: new StaticIdentity(), consoleAuth,
    store: new StaticStore(), audit: new MemoryAudit(), accountAuth,
    authOrigin: 'https://auth.example.test', appOrigin: 'https://app.example.test'
  });

  const start = await app.inject({
    method: 'GET', url: '/v1/console/login?return_to=%2Fapp%2Faccount', headers: { host: 'app.example.test' }
  });
  assert.equal(start.statusCode, 303);
  assert.equal(start.headers.location,
    `https://auth.example.test/v1/account/console/authorize?request=${consoleAuth.requestId}`);
  const loginCookieName = `__Host-wepuu_console_login_${consoleAuth.requestId}`;
  assert.match(String(start.headers['set-cookie']), new RegExp(`${loginCookieName}=`));
  assert.doesNotMatch(String(start.headers['set-cookie']), /Domain=/ui);

  const authorize = await app.inject({
    method: 'GET', url: `/v1/account/console/authorize?request=${consoleAuth.requestId}`,
    headers: { host: 'auth.example.test', cookie: '__Host-wepuu_session=authority' }
  });
  assert.equal(authorize.statusCode, 303);
  const callback = new URL(String(authorize.headers.location));
  assert.equal(callback.origin, 'https://app.example.test');
  assert.equal(callback.pathname, '/v1/session/callback');
  assert.equal(callback.search, '');
  assert.equal(new URLSearchParams(callback.hash.slice(1)).get('code'), consoleAuth.code);

  const exchange = await app.inject({
    method: 'POST', url: '/v1/session/exchange',
    headers: {
      host: 'app.example.test', origin: 'https://app.example.test',
      cookie: `${loginCookieName}=${consoleAuth.browserSecret}`,
      'content-type': 'application/json'
    },
    payload: { request: consoleAuth.requestId, code: consoleAuth.code }
  });
  assert.equal(exchange.statusCode, 200);
  assert.deepEqual(exchange.json(), { location: '/app/account' });
  assert.match(String(exchange.headers['set-cookie']), /__Host-wepuu_console=/u);
  assert.doesNotMatch(String(exchange.headers['set-cookie']), /__Host-wepuu_session=/u);
  assert.doesNotMatch(String(exchange.headers['set-cookie']), /Domain=/ui);

  const replay = await app.inject({
    method: 'POST', url: '/v1/session/exchange',
    headers: {
      host: 'app.example.test', origin: 'https://app.example.test',
      cookie: `${loginCookieName}=${consoleAuth.browserSecret}`,
      'content-type': 'application/json'
    },
    payload: { request: consoleAuth.requestId, code: consoleAuth.code }
  });
  assert.equal(replay.statusCode, 400);

  const legacy = await app.inject({ method: 'GET', url: '/app/account', headers: { host: 'auth.example.test' } });
  assert.equal(legacy.statusCode, 303);
  assert.equal(legacy.headers.location, 'https://app.example.test/app/account');

  for (const path of ['/v1/account/tenants', '/v1/account/deployment-readiness']) {
    const appBoundary = await app.inject({ method: 'GET', url: path, headers: { host: 'app.example.test' } });
    assert.notEqual(appBoundary.statusCode, 404);
    const authBoundary = await app.inject({ method: 'GET', url: path, headers: { host: 'auth.example.test' } });
    assert.equal(authBoundary.statusCode, 404);
  }
  await app.close();
});

void test('raw Better Auth routes are not public', async () => {
  const accountAuth = new StaticAccountAuth();
  const app = buildControlApi({
    identityProvider: new StaticIdentity(), store: new StaticStore(), audit: new MemoryAudit(),
    accountAuth, publicOrigin: 'https://platform.example.test'
  });
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/example?mode=test',
    headers: { 'content-type': 'application/json' },
    payload: { safe: true }
  });
  assert.equal(response.statusCode, 404);
  assert.equal(accountAuth.lastRequest, undefined);
  await app.close();
});

void test('real Fastify HTTP ingress enforces Better Auth database limits and completes Email OTP', {
  skip: process.env['WEPUU_TEST_DATABASE_URL'] === undefined
}, async (t) => {
  const connectionString = process.env['WEPUU_TEST_DATABASE_URL'];
  assert.ok(connectionString);
  const database = new Database({ connectionString, applicationName: 'wepuu-email-otp-http-test' });
  t.after(() => database.close());
  await database.migrate();
  const admin = database.poolForMigrationsAndTests;
  await admin.query('TRUNCATE platform.account_login_transactions');
  await admin.query('TRUNCATE platform.accounts CASCADE');
  await admin.query('TRUNCATE auth."user" CASCADE');
  await admin.query('TRUNCATE auth."rateLimit"');
  // ADR-028: the login fixture represents existing users, never registration.
  await admin.query(`INSERT INTO auth."user" (id,name,email,"emailVerified") VALUES
    ('otp_http_existing','Existing','http@test.example',true),
    ('otp_attempt_existing','Existing','attempt-limit@example.test',true)`);
  let deliveredOtp: string | undefined;
  let deliveryCount = 0;
  const accountAuth = createAccountAuth({
    databaseUrl: connectionString,
    applicationName: 'wepuu-email-otp-http-auth-test',
    publicOrigin: 'https://platform.example.test',
    secrets: [{ version: 1, value: 'email-otp-http-test-secret-value-000000000000000000' }],
    databaseRole: 'wepuu_account_auth_writer',
    emailSender: new MockOtpEmailSender(({ otp }) => {
      deliveryCount += 1;
      deliveredOtp = otp;
      return Promise.resolve('accepted');
    }),
    rateLimit: { sendWindowSeconds: 60, sendMax: 1, verifyWindowSeconds: 300, verifyMax: 5 }
  });
  t.after(() => accountAuth.close());
  const app = buildControlApi({
    identityProvider: new StaticIdentity(), store: new StaticStore(), audit: new MemoryAudit(),
    accountAuth,
    loginTransactions: new PostgresAccountLoginTransactionStore(database),
    publicOrigin: 'https://platform.example.test'
  });
  let observedError: Error | undefined;
  app.addHook('onError', (_request, _reply, error, done) => {
    observedError = error;
    done();
  });
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  t.after(() => app.close());

  const start = await fetch(`${address}/v1/account/login?return_to=%2Fapp`, { redirect: 'manual' });
  assert.equal(start.status, 200, observedError?.stack);
  const page = await start.text();
  const transaction = /name="transaction" value="([A-Za-z0-9_-]{43})"/u.exec(page)?.[1];
  const csrfToken = /name="csrf" value="([A-Za-z0-9_-]{43})"/u.exec(page)?.[1];
  assert.ok(transaction);
  assert.ok(csrfToken);
  const csrfCookie = start.headers.getSetCookie().find((value) => value.startsWith('__Host-wepuu_csrf='));
  assert.ok(csrfCookie);
  const cookie = csrfCookie.split(';', 1)[0] ?? '';
  const sendBody = new URLSearchParams({ transaction, csrf: csrfToken, email: ' Http@Test.Example ' });
  const send = await fetch(`${address}/v1/account/email/send`, {
    method: 'POST', redirect: 'manual',
    headers: {
      origin: 'https://platform.example.test', cookie,
      'content-type': 'application/x-www-form-urlencoded',
      'x-forwarded-for': '203.0.113.99'
    },
    body: sendBody
  });
  assert.equal(send.status, 200);
  assert.equal(deliveryCount, 1);
  assert.match(deliveredOtp ?? '', /^\d{6}$/u);

  const concurrent = await Promise.all(Array.from({ length: 6 }, () => fetch(
    `${address}/v1/account/email/resend`, {
      method: 'POST', redirect: 'manual',
      headers: {
        origin: 'https://platform.example.test', cookie,
        'content-type': 'application/x-www-form-urlencoded',
        'x-forwarded-for': `${Math.floor(Math.random() * 200) + 1}.0.0.1`
      },
      body: sendBody
    }
  )));
  assert.deepEqual(concurrent.map((response) => response.status), [429, 429, 429, 429, 429, 429]);
  assert.equal(deliveryCount, 1);
  const persistedLimit = await admin.query<{ key: string; count: number }>(
    'SELECT "key", "count" FROM auth."rateLimit" WHERE "key" LIKE $1',
    ['127.0.0.1|%send-verification-otp']
  );
  assert.equal(persistedLimit.rowCount, 1);

  const verify = await fetch(`${address}/v1/account/email/verify`, {
    method: 'POST', redirect: 'manual',
    headers: {
      origin: 'https://platform.example.test', cookie,
      'content-type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({ transaction, csrf: csrfToken, email: 'http@test.example', otp: deliveredOtp ?? '' })
  });
  assert.equal(verify.status, 303);
  assert.equal(verify.headers.get('location'), '/app');
  const sessionCookie = verify.headers.getSetCookie().find((value) => value.startsWith('__Host-wepuu_session='));
  assert.ok(sessionCookie);
  assert.match(sessionCookie, /Secure/u);
  assert.match(sessionCookie, /HttpOnly/u);
  assert.match(sessionCookie, /SameSite=Lax/ui);
  assert.doesNotMatch(sessionCookie, /Domain=/ui);
  assert.equal(JSON.stringify((await admin.query('SELECT "identifier", "value" FROM auth."verification"')).rows)
    .includes(deliveredOtp ?? 'missing'), false);
  assert.equal((await admin.query('SELECT 1 FROM platform.account_auth_links')).rowCount, 1);

  await admin.query('TRUNCATE auth."rateLimit"');
  const secondStart = await fetch(`${address}/v1/account/login?return_to=%2Finteraction%2Fretry`, { redirect: 'manual' });
  const secondPage = await secondStart.text();
  const secondTransaction = /name="transaction" value="([A-Za-z0-9_-]{43})"/u.exec(secondPage)?.[1];
  const secondCsrf = /name="csrf" value="([A-Za-z0-9_-]{43})"/u.exec(secondPage)?.[1];
  const secondCookieHeader = secondStart.headers.getSetCookie()
    .find((value) => value.startsWith('__Host-wepuu_csrf='));
  assert.ok(secondTransaction);
  assert.ok(secondCsrf);
  assert.ok(secondCookieHeader);
  const secondCookie = secondCookieHeader.split(';', 1)[0] ?? '';
  const secondEmail = 'attempt-limit@example.test';
  const secondSend = await fetch(`${address}/v1/account/email/send`, {
    method: 'POST', redirect: 'manual',
    headers: {
      origin: 'https://platform.example.test', cookie: secondCookie,
      'content-type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({ transaction: secondTransaction, csrf: secondCsrf, email: secondEmail })
  });
  assert.equal(secondSend.status, 200);
  const verificationLifetime = await admin.query<{ lifetime: string }>(
    `SELECT extract(epoch FROM ("expiresAt" - "createdAt"))::text AS lifetime
     FROM auth."verification" ORDER BY "createdAt" DESC LIMIT 1`
  );
  const lifetimeSeconds = Number(verificationLifetime.rows[0]?.lifetime);
  assert.ok(lifetimeSeconds >= 299 && lifetimeSeconds <= 300);
  const wrongBody = new URLSearchParams({
    transaction: secondTransaction, csrf: secondCsrf, email: secondEmail,
    otp: deliveredOtp === '000000' ? '111111' : '000000'
  });
  const wrongStatuses: number[] = [];
  for (let attempt = 0; attempt < 6; attempt += 1) {
    wrongStatuses.push((await fetch(`${address}/v1/account/email/verify`, {
      method: 'POST', redirect: 'manual',
      headers: {
        origin: 'https://platform.example.test', cookie: secondCookie,
        'content-type': 'application/x-www-form-urlencoded'
      },
      body: wrongBody
    })).status);
  }
  assert.deepEqual(wrongStatuses.slice(0, 5), [400, 400, 400, 400, 400]);
  assert.equal(wrongStatuses[5], 429);
});

class StaticWorkspace {
  ensuredAccount: string | undefined;
  readonly memberships: readonly TenantMembershipView[];
  constructor(memberships: readonly TenantMembershipView[] = [{
    tenantId, role: 'owner', status: 'active', createdAt: '2026-09-16T00:00:00.000Z', isHome: true
  }]) { this.memberships = memberships; }
  ensurePersonalWorkspace(accountId: string): Promise<TenantMembershipView> {
    this.ensuredAccount = accountId;
    const membership = this.memberships[0];
    if (membership === undefined) return Promise.reject(new Error('workspace_missing'));
    return Promise.resolve(membership);
  }
  listMemberships(): Promise<readonly TenantMembershipView[]> { return Promise.resolve(this.memberships); }
}

class StaticPairing implements PairingOperations {
  input: { resource: string; verifier: string } | undefined;
  context: TenantContext | undefined;
  pair(context: TenantContext, input: { readonly resource: string; readonly verifier: string }) {
    this.context = context;
    this.input = input;
    return Promise.resolve({ siteId: 'site_00000001' });
  }
}

class StaticGrants {
  startInput: Record<string, unknown> | undefined;
  completeInput: Record<string, unknown> | undefined;
  start(_context: TenantContext, input: Record<string, unknown>) {
    this.startInput = input;
    return Promise.resolve({
      grantId: 'grant_00000001',
      consentUrl: 'https://site.example.test/wp-admin/admin-post.php?action=wp_auto_connector_consent_start#request=redacted',
      expiresAt: new Date('2026-09-23T00:02:00.000Z')
    });
  }
  complete(_context: TenantContext, input: Record<string, unknown>) {
    this.completeInput = input;
    return Promise.resolve();
  }
}

class StaticOAuthConsentBootstrap {
  token: string | undefined;
  subjectId: string | undefined;
  claims = {
    interactionUid: 'interaction_12345678', clientId: 'client_00000001',
    resource: 'https://site.example.test/wp-json/wp-auto/mcp', scopes: ['mcp:read'] as const,
    subjectId: 'account_12345678', jwtId: 'b'.repeat(32)
  };
  verify(token: string, expected: { readonly subjectId: string }) {
    this.token = token;
    this.subjectId = expected.subjectId;
    if (token !== 'signed.bootstrap.request') return Promise.reject(new Error('invalid'));
    return Promise.resolve(this.claims);
  }
}

void test('denies requests without a server-authenticated account and never reflects content', async () => {
  const audit = new MemoryAudit();
  const app = buildControlApi({ identityProvider: new StaticIdentity(), store: new StaticStore(), audit });
  const canary = 'MCP_TOOL_INPUT_MUST_NOT_ENTER_CONTROL_PLANE';
  const response = await app.inject({ method: 'GET', url: `/v1/tenants/${tenantId}?body=${canary}` });
  assert.equal(response.statusCode, 401);
  assert.deepEqual(response.json(), { error: 'unauthenticated' });
  assert.equal(JSON.stringify(audit.events).includes(canary), false);
  await app.close();
});

void test('consent completion bootstrap consumes only a fragment and never reflects result data', async () => {
  const app = buildControlApi({ identityProvider: new StaticIdentity(), store: new StaticStore(), audit: new MemoryAudit() });
  const response = await app.inject({ method: 'GET', url: '/v1/consent/complete' });
  assert.equal(response.statusCode, 200);
  assert.match(response.headers['content-security-policy'] ?? '', /script-src 'self'/u);
  assert.equal(response.headers['cache-control'], 'no-store');
  const script = await app.inject({ method: 'GET', url: '/assets/consent-complete-v1.js' });
  assert.equal(script.body.includes('location.hash'), true);
  const resumeScript = await app.inject({ method: 'GET', url: '/assets/consent-complete-v2.js' });
  assert.match(resumeScript.body, /local_consent_request/u);
  assert.match(resumeScript.body, /form\.method = 'post'/u);
  assert.doesNotMatch(resumeScript.body, /[?&]local_consent_request=/u);
  assert.equal(response.body.includes('MCP_TOOL_INPUT'), false);
  await app.close();
});

void test('OAuth consent bootstrap creates one exact pending grant through the authenticated account boundary', async () => {
  const store = new StaticStore();
  store.sites.push({
    id: 'site_00000001', tenantId, resource: 'https://site.example.test/wp-json/wp-auto/mcp',
    displayHostname: 'site.example.test', status: 'active', protocolVersion: '1',
    createdAt: '2026-09-16T00:00:00.000Z'
  });
  const grants = new StaticGrants();
  const bootstrap = new StaticOAuthConsentBootstrap();
  const app = buildControlApi({
    identityProvider: new StaticIdentity({
      accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'email_otp'
    }),
    store, audit: new MemoryAudit(), publicOrigin: 'https://platform.example.test',
    grants, workspace: new StaticWorkspace(), oauthIssuer: 'https://platform.example.test',
    oauthConsentBootstrap: bootstrap
  });
  const page = await app.inject({ method: 'GET', url: '/v1/consent/start' });
  assert.equal(page.statusCode, 200);
  assert.doesNotMatch(page.body, /client_00000001|site\.example\.test/u);
  const script = await app.inject({ method: 'GET', url: '/assets/consent-start-v1.js' });
  assert.match(script.body, /location\.hash/u);
  assert.match(script.body, /sessionStorage/u);
  assert.doesNotMatch(script.body, /JSON\.parse|atob/u);

  const payload = { request: 'signed.bootstrap.request' };
  const forbidden = await app.inject({
    method: 'POST', url: '/v1/oauth/consent/start',
    headers: { origin: 'https://evil.example.test' }, payload
  });
  assert.equal(forbidden.statusCode, 403);
  const invalidReturn = await app.inject({
    method: 'POST', url: '/v1/oauth/consent/start',
    headers: { origin: 'https://platform.example.test' },
    payload: { request: 'tampered.bootstrap.request' }
  });
  assert.equal(invalidReturn.statusCode, 400);
  const started = await app.inject({
    method: 'POST', url: '/v1/oauth/consent/start',
    headers: { origin: 'https://platform.example.test' }, payload
  });
  assert.equal(started.statusCode, 201);
  assert.equal(bootstrap.token, 'signed.bootstrap.request');
  assert.equal(bootstrap.subjectId, 'account_12345678');
  assert.equal(grants.startInput?.['siteId'], 'site_00000001');
  assert.equal(grants.startInput?.['clientId'], 'client_00000001');
  assert.deepEqual(grants.startInput?.['scopes'], ['mcp:read']);
  assert.match(String(grants.startInput?.['idempotencyKey']), /^oauth_[A-Za-z0-9_-]{43}$/u);
  assert.equal(started.json<{ consent_url: string }>().consent_url.startsWith('https://site.example.test/'), true);
  assert.equal(started.json<{ return_path: string }>().return_path, '/interaction/interaction_12345678');
  await app.close();
});

void test('grant start and completion require exact origin, exact scopes and idempotency', async () => {
  const grants = new StaticGrants();
  const audit = new MemoryAudit();
  const app = buildControlApi({
    identityProvider: new StaticIdentity({ accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'oidc' }),
    store: new StaticStore(), audit, publicOrigin: 'https://platform.example.test', grants
  });
  const path = `/v1/tenants/${tenantId}/sites/site_00000001/grants`;
  const denied = await app.inject({ method: 'POST', url: path, headers: { origin: 'https://evil.example.test', 'idempotency-key': 'idempotency_00000001' }, payload: { client_id: 'client_00000001', scopes: ['mcp:read'] } });
  assert.equal(denied.statusCode, 403);
  const invalid = await app.inject({ method: 'POST', url: path, headers: { origin: 'https://platform.example.test', 'idempotency-key': 'idempotency_00000001' }, payload: { client_id: 'client_00000001', scopes: ['mcp:content.write', 'mcp:read'] } });
  assert.equal(invalid.statusCode, 400);
  const started = await app.inject({ method: 'POST', url: path, headers: { origin: 'https://platform.example.test', 'idempotency-key': 'idempotency_00000001' }, payload: { client_id: 'client_00000001', scopes: ['mcp:read', 'mcp:content.write'] } });
  assert.equal(started.statusCode, 201);
  assert.equal(grants.startInput?.['siteId'], 'site_00000001');

  const completed = await app.inject({ method: 'POST', url: `/v1/tenants/${tenantId}/grants/grant_00000001/complete`, headers: { origin: 'https://platform.example.test', 'idempotency-key': 'idempotency_00000002' }, payload: { proof: 'a.b.c', challenge: 'c'.repeat(43), decision: 'denied' } });
  assert.equal(completed.statusCode, 204);
  assert.equal(grants.completeInput?.['decision'], 'denied');
  assert.equal(JSON.stringify(audit.events).includes('a.b.c'), false);
  await app.close();
});

void test('derives tenant context from route plus authenticated principal', async () => {
  const store = new StaticStore();
  const app = buildControlApi({
    identityProvider: new StaticIdentity({ accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'oidc' }),
    store,
    audit: new MemoryAudit()
  });
  const response = await app.inject({ method: 'GET', url: `/v1/tenants/${tenantId}` });
  assert.equal(response.statusCode, 200);
  const context = store.contexts[0];
  assert.ok(context);
  assert.equal(context.tenantId, tenantId);
  assert.equal(context.accountId, 'account_12345678');
  await app.close();
});

void test('readiness fails closed and exposes no dependency details', async () => {
  const app = buildControlApi({
    identityProvider: new StaticIdentity(),
    store: new StaticStore(),
    audit: new MemoryAudit(),
    readiness: () => Promise.reject(new Error('database secret detail'))
  });
  const response = await app.inject({ method: 'GET', url: '/health/ready' });
  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.json(), { error: 'temporarily_unavailable' });
  assert.equal(response.body.includes('secret'), false);
  await app.close();
});

void test('hashed server-side session authenticates mutations and idempotency key is mandatory', async () => {
  const store = new StaticStore();
  const identity = new SessionAccountIdentityProvider({
    resolve(sessionHash) {
      assert.equal(sessionHash.byteLength, 32);
      return Promise.resolve({ accountId: 'account_12345678', authenticationTime: 1 });
    }
  });
  const app = buildControlApi({
    identityProvider: identity, store, audit: new MemoryAudit(), publicOrigin: 'https://platform.example.test'
  });
  const url = `/v1/tenants/${tenantId}/grants/grant_00000001/revoke`;
  const cookie = `__Host-wepuu_session=${'s'.repeat(43)}`;
  assert.equal((await app.inject({ method: 'POST', url, headers: { cookie, origin: 'https://platform.example.test' } })).statusCode, 400);
  const response = await app.inject({
    method: 'POST',
    url,
    headers: { cookie, origin: 'https://platform.example.test', 'idempotency-key': 'idempotency_0000000001' }
  });
  assert.equal(response.statusCode, 204);
  assert.equal(store.revokedGrant, 'grant_00000001');
  await app.close();
});

void test('Email OTP login protects return state and reaches Better Auth through the HTTP handler', async () => {
  const accountAuth = new StaticAccountAuth();
  const transactions = new MemoryLoginTransactions();
  const app = buildControlApi({
    identityProvider: new StaticIdentity({ accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'oidc' }),
    store: new StaticStore(),
    audit: new MemoryAudit(),
    accountAuth,
    loginTransactions: transactions,
    publicOrigin: 'https://platform.example.test'
  });
  const start = await app.inject({ method: 'GET', url: '/v1/account/login?return_to=%2Fv1%2Faccount%2Fsession' });
  assert.equal(start.statusCode, 200);
  assert.match(start.body, /Welcome Back/u);
  assert.match(start.body, /data-zh="欢迎回来"/u);
  assert.match(start.body, /id="localeButton"/u);
  assert.equal(start.headers['referrer-policy'], 'same-origin');
  assert.equal(start.body.includes('return_to'), false);
  const csrf = /name="csrf" value="([A-Za-z0-9_-]{43})"/u.exec(start.body)?.[1];
  const transaction = /name="transaction" value="([A-Za-z0-9_-]{43})"/u.exec(start.body)?.[1];
  assert.ok(csrf);
  assert.equal(transaction, transactions.token);
  const csrfCookie = String(start.headers['set-cookie']).split(';', 1)[0];
  const cookie = `legacy=${'x'.repeat(4_096)}; ${csrfCookie}`;
  const sent = await app.inject({
    method: 'POST', url: '/v1/account/email/send',
    headers: {
      origin: 'https://platform.example.test', cookie,
      'content-type': 'application/x-www-form-urlencoded',
      'x-forwarded-for': '203.0.113.77'
    },
    payload: new URLSearchParams({ csrf, transaction, email: ' User@Example.Test ' }).toString()
  });
  assert.equal(sent.statusCode, 200);
  assert.match(sent.body, /Check Your Inbox/u);
  assert.match(sent.body, /data-zh="请查收邮件"/u);
  assert.match(sent.body, /data-retry-after=/u);
  assert.doesNotMatch(sent.body, /email-otp-v1\.js/u);
  assert.equal(transactions.boundEmail, 'user@example.test');
  assert.deepEqual(accountAuth.lastRequest, {
    method: 'POST',
    url: 'https://platform.example.test/api/auth/email-otp/send-verification-otp',
    contentType: 'application/json',
    clientIp: '127.0.0.1',
    origin: 'https://platform.example.test',
    body: '{"email":"user@example.test","type":"sign-in"}'
  });
  assert.deepEqual(sent.headers['set-cookie'], [
    '__Host-wepuu_state=state; Secure; HttpOnly; Path=/',
    '__Host-wepuu_nonce=nonce; Secure; HttpOnly; Path=/'
  ]);
  const external = await app.inject({ method: 'GET', url: '/v1/account/login?return_to=https%3A%2F%2Fevil.example' });
  assert.equal(external.statusCode, 400);
  await app.close();
});

void test('removed Auth0 routes are absent and never reflect provider parameters', async () => {
  const app = buildControlApi({
    identityProvider: new StaticIdentity(),
    store: new StaticStore(),
    audit: new MemoryAudit(),
    accountAuth: new StaticAccountAuth(),
    publicOrigin: 'https://platform.example.test'
  });
  const response = await app.inject({
    method: 'GET',
    url: '/v1/account/oidc/callback?code=secret-code&state=secret-state',
    headers: { cookie: '__Host-wepuu_oidc_tx=a.b.c.d.e' }
  });
  assert.equal(response.statusCode, 404);
  const evidence = response.body;
  assert.equal(evidence.includes('secret-code'), false);
  assert.equal(evidence.includes('secret-state'), false);
  await app.close();
});

void test('SSR workspace redirects unauthenticated users and renders a content-free grant view', async () => {
  const denied = buildControlApi({ identityProvider: new StaticIdentity(), store: new StaticStore(), audit: new MemoryAudit() });
  const redirect = await denied.inject({ method: 'GET', url: '/app' });
  assert.equal(redirect.statusCode, 303);
  assert.equal(redirect.headers.location, '/v1/account/login?return_to=%2Fapp');
  await denied.close();

  const store = new StaticStore();
  store.grants.push({
    id: 'grant_00000001', tenantId, siteId: 'site_00000001', subjectId: 'subject_CANARY',
    clientId: 'client_00000001', scopes: ['mcp:read'], status: 'active', consentVersion: '1',
    createdAt: '2026-09-16T00:00:00.000Z'
  });
  const app = buildControlApi({
    identityProvider: new StaticIdentity({ accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'oidc' }),
    store, workspace: new StaticWorkspace(), audit: new MemoryAudit(), publicOrigin: 'https://platform.example.test'
  });
  const page = await app.inject({ method: 'GET', url: `/app/tenants/${tenantId}/grants` });
  assert.equal(page.statusCode, 200);
  assert.match(page.headers['content-security-policy'] ?? '', /default-src 'none'/u);
  assert.equal(page.body.includes('subject_CANARY'), false);
  assert.equal(page.body.includes('client_00000001'), true);
  assert.equal(page.body.includes('MCP data travels direct'), true);
  const csrf = /name="csrf" value="([A-Za-z0-9_-]{43})"/u.exec(page.body)?.[1];
  assert.ok(csrf);
  const cookie = String(page.headers['set-cookie']).split(';')[0];
  const action = `/app/tenants/${tenantId}/grants/grant_00000001/revoke`;
  const payload = new URLSearchParams({ csrf, idempotency_key: 'idempotency_00000001' }).toString();
  const crossOrigin = await app.inject({
    method: 'POST', url: action,
    headers: { cookie, origin: 'https://evil.example.test', 'content-type': 'application/x-www-form-urlencoded' }, payload
  });
  assert.equal(crossOrigin.statusCode, 403);
  const revoked = await app.inject({
    method: 'POST', url: action,
    headers: { cookie, origin: 'https://platform.example.test', 'content-type': 'application/x-www-form-urlencoded' }, payload
  });
  assert.equal(revoked.statusCode, 303);
  assert.equal(revoked.headers.location, `/app/tenants/${tenantId}/grants`);
  assert.equal(store.revokedGrant, 'grant_00000001');
  await app.close();
});

void test('pending grant cancellation uses the existing exact-target CSRF-protected action', async () => {
  const store = new StaticStore();
  store.grants.push({
    id: 'grant_PENDING01', tenantId, siteId: 'site_00000001', subjectId: 'subject_CANARY',
    clientId: 'client_00000001', scopes: ['mcp:read'], status: 'pending', consentVersion: '1',
    createdAt: '2026-09-16T00:00:00.000Z'
  });
  const app = buildControlApi({
    identityProvider: new StaticIdentity({ accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'oidc' }),
    store, workspace: new StaticWorkspace(), audit: new MemoryAudit(), publicOrigin: 'https://platform.example.test'
  });
  try {
    const action = `/app/tenants/${tenantId}/grants/grant_PENDING01/revoke`;
    const list = await app.inject({ method: 'GET', url: `/app/tenants/${tenantId}/grants` });
    const detail = await app.inject({ method: 'GET', url: `/app/tenants/${tenantId}/grants/grant_PENDING01` });
    for (const page of [list, detail]) {
      assert.equal(page.statusCode, 200);
      assert.ok(page.body.includes(`method="post" action="${action}"`));
      assert.ok(page.body.includes('Cancel pending grant'));
      assert.equal(page.body.includes('subject_CANARY'), false);
    }
    const csrf = /name="csrf" value="([A-Za-z0-9_-]{43})"/u.exec(detail.body)?.[1];
    assert.ok(csrf);
    const cookie = String(detail.headers['set-cookie']).split(';')[0];
    const payload = new URLSearchParams({ csrf, idempotency_key: 'idempotency_PENDING01' }).toString();
    const wrongOrigin = await app.inject({ method: 'POST', url: action,
      headers: { cookie, origin: 'https://evil.example.test', 'content-type': 'application/x-www-form-urlencoded' }, payload });
    assert.equal(wrongOrigin.statusCode, 403);
    const wrongCsrf = await app.inject({ method: 'POST', url: action,
      headers: { cookie, origin: 'https://platform.example.test', 'content-type': 'application/x-www-form-urlencoded' },
      payload: new URLSearchParams({ csrf: 'x'.repeat(43), idempotency_key: 'idempotency_PENDING01' }).toString() });
    assert.equal(wrongCsrf.statusCode, 403);
    assert.equal(store.revokedGrant, undefined);
    const cancelled = await app.inject({ method: 'POST', url: action,
      headers: { cookie, origin: 'https://platform.example.test', 'content-type': 'application/x-www-form-urlencoded' }, payload });
    assert.equal(cancelled.statusCode, 303);
    assert.equal(store.revokedGrant, 'grant_PENDING01');
    for (const state of ['active', 'suspended', 'revoked'] as const) {
      const target = store.grants[0];
      assert.ok(target);
      store.grants.splice(0, 1, { ...target, status: state });
      const page = await app.inject({ method: 'GET', url: `/app/tenants/${tenantId}/grants/grant_PENDING01` });
      assert.equal(page.body.includes(`method="post" action="${action}"`), state === 'active');
      assert.equal(page.body.includes('Cancel pending grant'), false);
    }
  } finally {
    await app.close();
  }
});

void test('bootstrap failure preserves the Better Auth session and offers an idempotent retry', async () => {
  const accountAuth = new StaticAccountAuth();
  accountAuth.sessionAfterHandle = {
    sessionId: 'auth_session_retry', userId: 'auth_user_retry',
    createdAt: new Date(), expiresAt: new Date(Date.now() + 60_000)
  };
  const transactions = new MemoryLoginTransactions();
  transactions.failCompletion = true;
  const app = buildControlApi({
    identityProvider: new StaticIdentity(), store: new StaticStore(), audit: new MemoryAudit(),
    accountAuth, loginTransactions: transactions, publicOrigin: 'https://platform.example.test'
  });
  const start = await app.inject({ method: 'GET', url: '/v1/account/login?return_to=%2Fapp' });
  const csrfToken = /name="csrf" value="([A-Za-z0-9_-]{43})"/u.exec(start.body)?.[1];
  const transaction = /name="transaction" value="([A-Za-z0-9_-]{43})"/u.exec(start.body)?.[1];
  assert.ok(csrfToken);
  assert.ok(transaction);
  const cookie = String(start.headers['set-cookie']).split(';', 1)[0];
  const failed = await app.inject({
    method: 'POST', url: '/v1/account/email/verify',
    headers: {
      origin: 'https://platform.example.test', cookie,
      'content-type': 'application/x-www-form-urlencoded'
    },
    payload: new URLSearchParams({
      csrf: csrfToken, transaction, email: 'retry@example.test', otp: '123456'
    }).toString()
  });
  assert.equal(failed.statusCode, 503);
  assert.match(failed.body, /do not need another code/u);
  assert.match(failed.body, /Retry account setup/u);
  assert.match(String(failed.headers['set-cookie']), /__Host-wepuu_session=new-session/u);
  assert.equal(transactions.completed, false);
  await app.close();
});

void test('session status and logout require server session and exact origin', async () => {
  const accountAuth = new StaticAccountAuth();
  let resolveCalls = 0;
  const identity = new SessionAccountIdentityProvider({
    resolve() {
      resolveCalls += 1;
      return Promise.resolve({ accountId: 'account_12345678', authenticationTime: 1 });
    }
  });
  const app = buildControlApi({
    identityProvider: identity,
    store: new StaticStore(),
    audit: new MemoryAudit(),
    accountAuth,
    publicOrigin: 'https://platform.example.test'
  });
  const cookie = `__Host-wepuu_session=${'s'.repeat(43)}`;
  assert.equal((await app.inject({
    method: 'GET', url: '/v1/account/session', headers: { cookie: '__Host-wepuu_session=malformed' }
  })).statusCode, 401);
  assert.equal(resolveCalls, 0);
  assert.deepEqual((await app.inject({ method: 'GET', url: '/v1/account/session', headers: { cookie } })).json(), {
    authenticated: true
  });
  assert.equal((await app.inject({
    method: 'POST', url: '/v1/account/logout', headers: { cookie, origin: 'https://attacker.example' }
  })).statusCode, 403);
  const logout = await app.inject({
    method: 'POST', url: '/v1/account/logout', headers: { cookie, origin: 'https://platform.example.test' }
  });
  assert.equal(logout.statusCode, 204);
  assert.equal(accountAuth.signedOut, true);
  assert.match(String(logout.headers['set-cookie']), /__Host-wepuu_session=; Max-Age=0/u);
  await app.close();
});

void test('pairing start page consumes fragment client-side without reflecting verifier', async () => {
  const app = buildControlApi({ identityProvider: new StaticIdentity(), store: new StaticStore(), audit: new MemoryAudit() });
  const response = await app.inject({ method: 'GET', url: '/v1/pairing/start' });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.includes('PAIRING_VERIFIER_CANARY'), false);
  assert.match(response.body, /pairing-v1\.js/u);
  assert.match(response.headers['content-security-policy'] ?? '', /script-src 'self'/u);
  const script = await app.inject({ method: 'GET', url: '/assets/pairing-v1.js' });
  assert.match(script.body, /history\.replaceState/u);
  assert.equal(response.headers['referrer-policy'], 'same-origin');
  await app.close();
});

void test('pairing mutation requires exact origin and server-authenticated tenant context', async () => {
  const pairing = new StaticPairing();
  const audit = new MemoryAudit();
  const app = buildControlApi({
    identityProvider: new StaticIdentity({ accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'oidc' }),
    store: new StaticStore(), workspace: new StaticWorkspace(), audit, pairing, publicOrigin: 'https://platform.example.test'
  });
  const payload = { resource: 'https://site.example.test/wp-json/wp-auto/mcp', verifier: 'v'.repeat(43) };
  assert.equal((await app.inject({ method: 'POST', url: `/v1/tenants/${tenantId}/pairing`, payload })).statusCode, 403);
  const response = await app.inject({
    method: 'POST', url: `/v1/tenants/${tenantId}/pairing`,
    headers: { origin: 'https://platform.example.test' }, payload
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { site_id: 'site_00000001', status: 'active' });
  assert.equal(pairing.context?.tenantId, tenantId);
  assert.deepEqual(pairing.input, payload);
  assert.equal(JSON.stringify(audit.events).includes(payload.verifier), false);
  await app.close();
});

void test('pairing rejects a missing or non-administrative tenant membership before proof processing', async () => {
  const payload = {
    resource: 'https://site.example.test/wp-json/wp-auto/mcp',
    verifier: 'SECRET_TENANT_MISMATCH_VERIFIER'.padEnd(43, 'x')
  };
  const deniedMemberships: readonly (readonly TenantMembershipView[])[] = [
    [{
      tenantId: '118f47a8-66e9-7b24-a43d-8a84a9b3f822', role: 'owner', status: 'active',
      createdAt: '2026-09-16T00:00:00.000Z', isHome: true
    }],
    [{
      tenantId, role: 'member', status: 'active', createdAt: '2026-09-16T00:00:00.000Z', isHome: true
    }]
  ];
  for (const memberships of deniedMemberships) {
    const pairing = new StaticPairing();
    const audit = new MemoryAudit();
    const diagnostics: unknown[] = [];
    const app = buildControlApi({
      identityProvider: new StaticIdentity({
        accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'email_otp'
      }),
      store: new StaticStore(), workspace: new StaticWorkspace(memberships), audit, pairing,
      pairingDiagnostics: { write(event) { diagnostics.push(event); } },
      publicOrigin: 'https://platform.example.test'
    });
    const response = await app.inject({
      method: 'POST', url: `/v1/tenants/${tenantId}/pairing`,
      headers: { origin: 'https://platform.example.test' }, payload
    });
    assert.equal(response.statusCode, 400);
    assert.deepEqual(response.json(), { error: 'invalid_request' });
    assert.equal(pairing.context, undefined);
    assert.equal(pairing.input, undefined);
    assert.equal(diagnostics.length, 1);
    const diagnostic = diagnostics[0] as Record<string, unknown>;
    assert.equal(diagnostic['stage'], 'state');
    assert.equal(diagnostic['code'], 'pairing.tenant_access_denied');
    assert.deepEqual(Object.keys(diagnostic).sort(), ['code', 'correlationId', 'occurredAt', 'stage']);
    assert.equal(JSON.stringify(diagnostics).includes('SECRET_'), false);
    assert.equal(audit.events.at(-1)?.eventName, 'tenant.access_denied');
    assert.equal(audit.events.at(-1)?.reason, 'membership_missing');
    await app.close();
  }
});

void test('pairing permits an active tenant administrator', async () => {
  const pairing = new StaticPairing();
  const workspace = new StaticWorkspace([{
    tenantId, role: 'administrator', status: 'active',
    createdAt: '2026-09-16T00:00:00.000Z', isHome: false
  }]);
  const app = buildControlApi({
    identityProvider: new StaticIdentity({
      accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'email_otp'
    }),
    store: new StaticStore(), workspace, audit: new MemoryAudit(), pairing,
    publicOrigin: 'https://platform.example.test'
  });
  const response = await app.inject({
    method: 'POST', url: `/v1/tenants/${tenantId}/pairing`,
    headers: { origin: 'https://platform.example.test' },
    payload: { resource: 'https://site.example.test/wp-json/wp-auto/mcp', verifier: 'v'.repeat(43) }
  });
  assert.equal(response.statusCode, 200);
  assert.equal(pairing.context?.tenantId, tenantId);
  await app.close();
});

void test('pairing diagnostics remain internal, bounded and content-free', async () => {
  const audit = new MemoryAudit();
  const events: unknown[] = [];
  const app = buildControlApi({
    identityProvider: new StaticIdentity({ accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'oidc' }),
    store: new StaticStore(), workspace: new StaticWorkspace(), audit, publicOrigin: 'https://platform.example.test',
    pairing: {
      async pair() {
        throw new PairingDiagnosticError('persistence', 'pairing.persistence_failed', new Error('SECRET_SQL_DETAIL'));
      }
    },
    pairingDiagnostics: { write(event) { events.push(event); } }
  });
  const response = await app.inject({
    method: 'POST', url: `/v1/tenants/${tenantId}/pairing`,
    headers: { origin: 'https://platform.example.test' },
    payload: { resource: 'https://site.example.test/wp-json/wp-auto/mcp', verifier: 'SECRET_VERIFIER'.padEnd(43, 'x') }
  });
  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.json(), { error: 'invalid_request' });
  assert.equal(events.length, 1);
  const event = events[0] as Record<string, unknown>;
  assert.deepEqual(Object.keys(event).sort(), ['code', 'correlationId', 'occurredAt', 'stage']);
  assert.equal(event['stage'], 'persistence');
  assert.equal(event['code'], 'pairing.persistence_failed');
  assert.equal(JSON.stringify(events).includes('SECRET_'), false);
  assert.equal(audit.events.at(-1)?.eventName, 'pairing.denied');
  assert.equal(audit.events.at(-1)?.reason, 'proof_invalid');
  await app.close();
});

void test('pairing diagnostic sink failure preserves the generic fail-closed response', async () => {
  const app = buildControlApi({
    identityProvider: new StaticIdentity({ accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'oidc' }),
    store: new StaticStore(), workspace: new StaticWorkspace(), audit: new MemoryAudit(), publicOrigin: 'https://platform.example.test',
    pairing: { async pair() { throw new Error('SECRET_UNKNOWN_DETAIL'); } },
    pairingDiagnostics: { write() { throw new Error('SECRET_SINK_DETAIL'); } }
  });
  const response = await app.inject({
    method: 'POST', url: `/v1/tenants/${tenantId}/pairing`, headers: { origin: 'https://platform.example.test' },
    payload: { resource: 'https://site.example.test/wp-json/wp-auto/mcp', verifier: 'v'.repeat(43) }
  });
  assert.equal(response.statusCode, 400);
  assert.deepEqual(response.json(), { error: 'invalid_request' });
  await app.close();
});

void test('release-readiness pages expose verified metadata without identity subjects or secrets', async () => {
  const store = new StaticStore();
  store.sites.push({
    id: 'site_00000001', tenantId, resource: 'https://site.example.test/wp-json/wp-auto/mcp',
    displayHostname: 'site.example.test', status: 'active', protocolVersion: '1',
    createdAt: '2026-10-07T00:00:00.000Z'
  });
  store.grants.push({
    id: 'grant_00000001', tenantId, siteId: 'site_00000001', subjectId: 'subject_MUST_NOT_RENDER',
    clientId: 'client_00000001', scopes: ['mcp:read'], status: 'active', consentVersion: '1',
    createdAt: '2026-10-07T00:00:00.000Z'
  });
  const app = buildControlApi({
    identityProvider: new StaticIdentity({ accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'oidc' }),
    store, workspace: new StaticWorkspace(), audit: new MemoryAudit(), publicOrigin: 'https://platform.example.test',
    deploymentReadiness: {
      ready: false,
      checks: [{ id: 'signing', label: 'Local signing custody', status: 'pending', detail: 'Configure protected key files.' }]
    }
  });
  const site = await app.inject({ method: 'GET', url: `/app/tenants/${tenantId}/sites/site_00000001` });
  assert.equal(site.statusCode, 200);
  assert.match(site.body, /Changing the origin requires a new pairing/u);
  const grant = await app.inject({ method: 'GET', url: `/app/tenants/${tenantId}/grants/grant_00000001` });
  assert.equal(grant.statusCode, 200);
  assert.equal(grant.body.includes('subject_MUST_NOT_RENDER'), false);
  assert.match(grant.body, /WordPress still evaluates its local user/u);
  const compatibility = await app.inject({ method: 'GET', url: '/app/compatibility' });
  assert.equal(compatibility.statusCode, 200);
  assert.match(compatibility.body, /WorkBuddy \/ codebuddy/u);
  assert.match(compatibility.body, /No standards-compliant path verified/u);
  const readiness = await app.inject({ method: 'GET', url: '/app/readiness' });
  assert.equal(readiness.statusCode, 200);
  assert.match(readiness.body, /Public release stays locked/u);
  assert.equal(readiness.body.includes('AWS_ROLE_ARN'), false);
  await app.close();
});

void test('activity filtering and pagination use bounded content-free records', async () => {
  const store = new StaticStore();
  for (let index = 0; index < 25; index += 1) {
    store.events.push({
      id: String(index + 1), occurredAt: `2026-10-07T00:${String(index).padStart(2, '0')}:00.000Z`,
      eventName: 'account.authentication_denied', outcome: 'denied', reason: 'identity_missing',
      correlationId: `correlation_${String(index).padStart(2, '0')}`, service: 'control-api'
    });
  }
  const app = buildControlApi({
    identityProvider: new StaticIdentity({ accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'oidc' }),
    store, workspace: new StaticWorkspace(), audit: new MemoryAudit(), publicOrigin: 'https://platform.example.test'
  });
  const first = await app.inject({ method: 'GET', url: `/app/tenants/${tenantId}/activity?outcome=denied&page=1` });
  assert.equal(first.statusCode, 200);
  assert.match(first.body, /Page 1/u);
  assert.match(first.body, />Next</u);
  const second = await app.inject({ method: 'GET', url: `/app/tenants/${tenantId}/activity?outcome=denied&page=2` });
  assert.equal(second.statusCode, 200);
  assert.match(second.body, />Previous</u);
  assert.doesNotMatch(second.body, />Next</u);
  assert.equal((await app.inject({ method: 'GET', url: `/app/tenants/${tenantId}/activity?outcome=unknown` })).statusCode, 400);
  await app.close();
});

void test('operations metrics require a dedicated token and contain no request content', async () => {
  const token = 'operations-token-that-is-at-least-32-characters';
  const app = buildControlApi({
    identityProvider: new StaticIdentity(), store: new StaticStore(), audit: new MemoryAudit(),
    operationsMetricsToken: token, readiness: () => Promise.resolve()
  });
  assert.equal((await app.inject({ method: 'GET', url: '/livez?content=WORDPRESS_CANARY' })).statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/readyz' })).statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/internal/metrics' })).statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: '/internal/metrics', headers: { authorization: 'Bearer wrong' } })).statusCode, 404);
  const metrics = await app.inject({
    method: 'GET', url: '/internal/metrics', headers: { authorization: `Bearer ${token}` }
  });
  assert.equal(metrics.statusCode, 200);
  assert.match(metrics.body, /wepuu_control_requests_total/u);
  assert.equal(metrics.body.includes(token), false);
  assert.equal(metrics.body.includes('WORDPRESS_CANARY'), false);
  await app.close();
});

void test('console overview maps only active grants for the displayed site and preserves workspace isolation', async t => {
  const store = new StaticStore();
  const root = `/app/tenants/${tenantId}`;
  const anonymous = buildControlApi({ identityProvider: new StaticIdentity(), store, audit: new MemoryAudit() });
  t.after(() => anonymous.close());
  const redirect = await anonymous.inject({ method: 'GET', url: root });
  assert.equal(redirect.statusCode, 303);
  assert.doesNotMatch(redirect.body, /Connection map/u);

  const app = buildControlApi({
    identityProvider: new StaticIdentity({ accountId: 'account_12345678', authenticationTime: 1, authenticationMethod: 'oidc' }),
    store, workspace: new StaticWorkspace(), audit: new MemoryAudit(), publicOrigin: 'https://platform.example.test'
  });
  t.after(() => app.close());
  const get = (url: string) => app.inject({ method: 'GET', url });
  const other = await get('/app/tenants/018f47a8-66e9-7b24-a43d-8a84a9b3f823?mapSite=site_00000001');
  assert.equal(other.statusCode, 404);
  assert.equal(store.contexts.length, 0);
  const empty = await get(root);
  assert.match(empty.body, /No connected sites/u);
  assert.match(empty.body, /No events/u);
  assert.doesNotMatch(empty.body, /Healthy|Alex Chen|greatppt|class="node"/u);

  const createdAt = '2026-10-07T00:00:00.000Z';
  for (const id of ['site_00000001', 'site_00000002']) {
    store.sites.push({ id, tenantId, displayHostname: id + '.example.test', status: 'active', protocolVersion: '1',
      resource: `https://${id}.example.test/wp-json/wp-auto/mcp`, createdAt });
    store.grants.push({ id: 'grant_' + id, tenantId, siteId: id, subjectId: 'subject_CANARY',
      clientId: 'client_00000001', scopes: ['mcp:read'], status: 'active', consentVersion: '1', createdAt });
  }
  store.grants.push({ id: 'grant_PENDING01', tenantId, siteId: 'site_00000002', subjectId: 'subject_CANARY',
    clientId: 'client_pending', scopes: ['mcp:read'], status: 'pending', consentVersion: '1', createdAt });
  const overview = await get(root + '?mapSite=site_00000002');
  assert.equal(overview.statusCode, 200);
  assert.match(overview.body, /<span data-zh="最近结果"><i>/u);
  assert.doesNotMatch(overview.body, /<\/\w+ data-zh/u);
  assert.match(overview.headers['content-security-policy'] ?? '', /font-src 'self'/u);
  assert.match(overview.body, /class="core" href="[^"]+sites\/site_00000002"/u);
  assert.match(overview.body, /class="node" href="[^"]+grants\/grant_site_00000002"/u);
  assert.doesNotMatch(overview.body, /class="node" href="[^"]+grants\/(grant_site_00000001|grant_PENDING01)"|subject_CANARY|<script>|style="/u);
  assert.match(overview.body, /class="review" href="[^"]+grants\/grant_PENDING01"/u);
  const detail = await get(root + '/grants/grant_PENDING01');
  assert.match(detail.body, /Requested scopes/u);
  assert.doesNotMatch(detail.body, /Approved scopes/u);
  const list = await get(root + '/grants?status=pending');
  assert.match(list.body, /Cancel pending grant/u);
  assert.doesNotMatch(list.body, /Revoke grant/u);
  const active = await get(root + '/grants?status=active');
  assert.match(active.body, /Revoke grant/u);
  assert.doesNotMatch(active.body, /Cancel pending grant/u);
  assert.equal(store.revokedGrant, undefined);
});

void test('console serves only the named local UI assets with their correct content types', async t => {
  const app = buildControlApi({ identityProvider: new StaticIdentity(), store: new StaticStore(), audit: new MemoryAudit() });
  t.after(() => app.close());
  for (const [file, mime] of [
    ['console.css', 'text/css'], ['console.js', 'text/javascript'], ['language.js', 'text/javascript'], ['brandIcon.svg', 'image/svg+xml'],
    ['icons.svg', 'image/svg+xml'], ['waves.svg', 'image/svg+xml'], ['wpCore.webp', 'image/webp'],
    ['linkArt.webp', 'image/webp'], ['lockArt.webp', 'image/webp'], ['inter.woff2', 'font/woff2'], ['dm-mono.woff2', 'font/woff2']
  ] as const) {
    const response = await app.inject({ method: 'GET', url: '/assets/console/' + file });
    assert.equal(response.statusCode, 200, file);
    assert.equal(String(response.headers['content-type']).split(';')[0], mime);
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.ok(response.rawPayload.length > 0);
  }
  assert.equal((await app.inject({ method: 'GET', url: '/assets/console/console.js.map' })).statusCode, 404);
});

void test('standalone flow pages localize every emitted result without using request data', async t => {
  const app = buildControlApi({ identityProvider: new StaticIdentity(), store: new StaticStore(), audit: new MemoryAudit() });
  t.after(() => app.close());
  const get = (url: string) => app.inject({ method: 'GET', url });
  const translator = await get('/assets/console/flow.js');
  assert.equal(translator.statusCode, 200);
  assert.doesNotMatch(translator.body, /fetch\(|location\.|sessionStorage|localStorage|innerHTML|\.submit\(/u);
  for (const [route, script, heading] of [
    ['/v1/pairing/start', 'pairing-v1', '连接 WordPress 网站'],
    ['/v1/consent/start', 'consent-start-v1', '在 WordPress 中确认访问权限'],
    ['/v1/consent/complete', 'consent-complete-v2', 'WordPress 授权'],
    ['/v1/session/callback', 'console-handoff-v1', '登录工作空间']
  ] as const) {
    const page = await get(route + '?untrusted=NOT_FOR_DISPLAY');
    assert.equal(page.statusCode, 200);
    assert.equal(page.headers['cache-control'], 'no-store');
    assert.match(page.body, /id="localeButton"/u);
    assert.ok(page.body.includes(heading));
    assert.match(page.body, /id="status" role="status"/u);
    assert.match(page.body, /src="\/assets\/console\/flow\.js"/u);
    assert.doesNotMatch(page.body, /NOT_FOR_DISPLAY|<form|type="submit"|unsafe-inline/u);
    assert.equal(page.body.split('/assets/' + script + '.js').length, 2);
    const handler = await get('/assets/' + script + '.js');
    const updates = Array.from(handler.body.matchAll(/status\.textContent = ([^;]+);/gu));
    assert.ok(updates.length > 0);
    for (const [, expression] of updates) {
      for (const [, message] of (expression ?? '').matchAll(/'([^']+\.)'/gu)) {
        assert.ok(translator.body.includes(`['${message}',`), script);
      }
    }
  }
});
