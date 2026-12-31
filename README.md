# WePuu Platform

[Shared UI and contract workflow](wp-auto-shared/README.md) · [Cross-project progress](docs/COORDINATION.md)

WePuu Platform is the planned OAuth 2.1 control plane for the WePuu WordPress
MCP connector. It handles browser authorization, site pairing, scoped grants,
short-lived tokens, revocation, and signing-key rotation while keeping the MCP
data plane direct between the client and WordPress.

## Status

Phase 2.0.0 and Phase 2.0.1 are accepted. The local provider, HTTPS,
persistence, PHP, and Codex 0.154.0 pre-registered OAuth gates pass; Auth0 is
rejected for the frozen S256 profile and WorkBuddy 5.5.2 is unsupported. The
Phase 2.0.1 executable work remains isolated under `spikes/oauth-conformance/`.
Phase 2.0.2 Platform Foundation is accepted and closed after local, historical
live AWS KMS, and hosted CI validation. It provides:
strict TypeScript packages, an authorization service, a control API,
PostgreSQL RLS, content-free audit records, and an asymmetric signing
adapter. Later ADR-016 work replaced AWS KMS runtime signing with encrypted
local PKCS#8 custody; the historical KMS evidence remains part of the closed
phase record.
Phase 2.0.3 is accepted and closed. Platform tranche 2.0.3A implements tenant-scoped
site/pairing/grant persistence, SSRF-safe verification, Ed25519 site proofs,
external OIDC account login, hashed server-side sessions, and fail-closed
authorization resolvers. The real WordPress connector tranche 2.0.3B adds an
explicit fragment-safe Connect handoff, site-ID-bound Ed25519 pairing proof,
and local opaque grant storage. The signing runtime is pinned to Node 26.7+
and uses `jose` with an encrypted local RSA-3072 PKCS#8 key; real wp-admin
pairing, consent, domain migration/re-pair, cleanup, and the historical GitHub OIDC/KMS
acceptance all pass. Phase 2.0.4A/2.0.4B are accepted and closed. They add real authorization interactions, opaque
code/refresh lookup, atomic refresh replay revocation, database-backed endpoint
limits, managed signing-key lifecycle/JWKS overlap, durable signed revocation
delivery, and connector-local deny state. Phase 2.0.5 scoped Bearer integration
has completed implementation and exit validation on its isolated platform and
connector branches; every exit gate passed, and it was accepted and closed on
2026-09-29. Phase 2.0.6 security and resilience qualification is accepted and
closed after deterministic, live HTTPS/Codex, hosted dual-KMS and immutable
available-capability review gates passed. Phase 2.0.7A product shell and
portable runtime are accepted on `main` after PR, post-merge and hosted
single/two-key KMS validation. Phase 2.0.7B1 release-readiness is accepted and
closed on `main` at merge commit `a57b422` after PR #4 and post-merge CI passed.
ADR-016 local signing was merged at `7007caf`. The operator separately
authorized the bounded ADR-017 single-VPS deployment on 2026-10-09. Production
Auth0 login and the WordPress pairing, PKCE, access/refresh, revocation and
direct-MCP acceptance flow passed by 2026-10-10. This remains an operator
validation deployment: connector changes, general release expansion and Phase
2.0.7B2 are not authorized.

The P1 Better Auth account boundary and P2 Email OTP + Resend runtime are
deployed in the bounded operator environment. Real email delivery, OTP
verification, stable account mapping and `/app` entry passed on 2026-10-11.
P3-A core acceptance is complete: the first-authorization fix in PR #33 is
deployed from its exact images and the positive Email OTP
OAuth/PKCE/Consent/direct-MCP browser
regression passed. The repaired, newly paired Site passed the positive
OAuth/MCP regression, repeat G1 Refresh Replay and isolated G2 RFC 7009
revocation acceptance on 2026-10-12. P3-B1A compatibility preflight initially
passed for Windows Codex Desktop `26.727.4816.0`, but the first real Desktop
OAuth attempt failed closed on 2026-10-13 because its callback-specific path
did not match the pre-registered stable callback. No Grant changed. Full
acceptance and controlled-use readiness remain false. A fixed-purpose local
candidate now supports adding and exactly rolling back that single observed
callback-specific redirect without changing the existing Grant. The exact
production registration and unchanged-image Authorization restart passed on
2026-10-13; its independent operation record was merged in PR #51. A subsequent
task-terminal CLI retry failed with a missing issuer despite a correct issuer
in the browser callback. Its historical root cause remains unconfirmed.
Current fixed-executable CLI/app-server local issuer tests pass. See
`docs/P3B1B_ISSUER_DIAGNOSTICS_VALIDATION_2026-10-13.md`.
The current Desktop did not list the temporary project server. A read-only
configuration probe found a disabled project layer, and one approved temporary
user-config entry enabled the fixed OAuth profile; see
`docs/P3B1B_DESKTOP_CONFIG_LOADING_VALIDATION_2026-10-13.md`.
The real GUI retry then passed on Desktop package `26.1007.2314.0`: the exact
23-tool name set, one direct site-health call and unchanged Grant/Connector/Outbox
postchecks passed. The temporary global entry was removed without clearing
credentials or revoking the Grant. At that point P3-B2/P3-B3 remained pending.
See `docs/P3B1B_CODEX_DESKTOP_PRODUCTION_ACCEPTANCE_2026-10-13.md`.
The 2026-10-14 resource-bound Authorization hotfix, six-step same-Tenant
Site/resource/Grant isolation revalidation and independent Site B Application
Password acceptance subsequently passed. Their failure history and exact
temporary-credential cleanup are preserved separately:
`docs/P3B2D_AUTHORIZATION_HOTFIX_PRODUCTION_DEPLOYMENT_2026-10-14.md`,
`docs/P3B2D_SECOND_SITE_ISOLATION_ACCEPTANCE_2026-10-14.md`, and
`docs/P3B3_APPLICATION_PASSWORD_PRODUCTION_ACCEPTANCE_2026-10-14.md`.
`P3B2_SITE_ISOLATION_PASS=True` and `P3B3_APPLICATION_PASSWORD_PASS=True`;
`P3_FULL_ACCEPTANCE_PASS=False`, `READY_FOR_CONTROLLED_USE=False`, and
`NOT_READY_FOR_PUBLIC_REGISTRATION=True` remain unchanged. This is not
independent Tenant/revocation isolation proof. P3-C2B/C2C Site B cleanup is
complete: its compute/storage and exclusive certificate materials were
removed after backup, the operator manually removed the Cloudflare DNS record,
and the exact-host Nginx entry now rejects HTTP and TLS rather than routing to
another site. Platform Site/Grant/Outbox history remains. The replacement Site
A Codex Grant is active; the earlier original Grant remains revoked. The
unrelated `app.wpauto.cc` endpoint returned 526 before and after cleanup; P4-A
is not deployed and was not changed. Main deployment, migration 014, and P4-A
remain out of scope. See
`docs/P3C2B_SITE_B_RESOURCE_CLEANUP_2026-10-15.md` and
`docs/P3C2C_SITE_B_INGRESS_RETIREMENT_2026-10-15.md`.
P4-A
is a local candidate that separates the SaaS console onto
`app.wpauto.cc` while retaining Better Auth and the OAuth issuer on
`auth.wpauto.cc`; no P4-A production change is authorized. See ADR-018 through
ADR-020, `docs/P3A_PRODUCTION_POSITIVE_ACCEPTANCE_2026-10-11.md`,
`docs/P3A_TOKEN_LIFECYCLE_PREFLIGHT_2026-10-11.md`,
`docs/P3A6_PRODUCTION_CLIENT_PREREGISTRATION_2026-10-11.md` and the
corresponding validation records. The lifecycle test client is now
pre-registered. The first production G1 attempt rotated R0 to R1 but did not
pass: a Node 26 response-stream error stopped validation, the isolated Grant
was revoked with the wrong `token_revoked` reason, and its outbox delivery
failed. See
`docs/P3A7_G1_REFRESH_REPLAY_PRODUCTION_ACCEPTANCE_2026-10-11.md`. G1 remains
failed as historical evidence. A successful isolated repeat is recorded in
`docs/P3A7_G1_REFRESH_REPLAY_PRODUCTION_ACCEPTANCE_2026-10-12.md`. The
successful G2 and aggregate P3-A conclusion are recorded in
`docs/P3A7_G2_TOKEN_REVOCATION_PRODUCTION_ACCEPTANCE_2026-10-12.md`.
The fixed-digest Authorization repair and pairing-scoped Connector correction
were deployed to the bounded test environment on 2026-10-12. Runtime and
protocol health passed. The first fresh pairing failed closed because its
configured Tenant did not belong to the active account; after the Tenant guard
was deployed and the correct workspace Tenant was used, a new Site paired
successfully. The positive OAuth/PKCE/MCP and normal refresh regression then
passed, followed by the successful isolated G1 and G2 lifecycle tests. See
`docs/P3A7_REPLAY_FIX_VALIDATION_2026-10-11.md`,
`docs/P3A7_PRODUCTION_REPAIR_DEPLOYMENT_2026-10-12.md`, and the successful G1
record linked above.
The callback mismatch and local correction validation are recorded in
`docs/P3B1B_CODEX_DESKTOP_CALLBACK_MISMATCH_2026-10-13.md` and
`docs/P3B1B_EXACT_CALLBACK_FIX_VALIDATION_2026-10-13.md`. The bounded
production registration is recorded in
`docs/P3B1B_PRODUCTION_CALLBACK_REGISTRATION_2026-10-13.md`.

## Architecture

```text
Codex / WorkBuddy -- OAuth browser flow --> WePuu control plane
       |                                  (authorization only)
       +-- Bearer token + MCP calls ----> WordPress connector
                                          (direct data plane)
```

The platform provides a direct WordPress data plane from the client and is not
an MCP gateway. In other words, the direct WordPress data plane is client to
connector; the platform does not carry WordPress content, media,
SEO values, email data, tool arguments, or tool results, and it never stores
WordPress passwords or Application Passwords.

## Frozen decisions

- Authorization Code + PKCE S256, PRM, AS metadata, RFC 8707 resource, and exact
  per-site audience.
- Short JWT access tokens, rotating opaque refresh values, immediate local grant
  revocation, and overlapping JWKS rotation.
- Explicit administrator-initiated site pairing and per-user local consent.
- Existing Application Password access and the connector's 23-tool catalog remain
  independent and intact.
- Authentication, tenant boundaries, audience validation, token validation, and
  uncertain security states fail closed.

## Foundation workspace

Requirements are Node.js 26.7 through Node 26.x, pnpm 11.19.0, Docker Desktop, and PostgreSQL 16
through the local test fixture. No `.env` file or local production signing key
is supported.

```powershell
pnpm install --frozen-lockfile
docker compose -f compose.test.yaml up -d --wait postgres
$env:WEPUU_TEST_DATABASE_URL = 'postgresql://postgres:conformance@127.0.0.1:55433/wepuu_test'
pnpm check
pnpm test:database
docker compose -f compose.test.yaml down
```

The authorization service requires exactly one active `local-pkcs8` RSA-3072
key in `oauth.signing_key_metadata`; published and retiring keys are
verification-only. The encrypted PKCS#8 private key and its passphrase are
separate protected files referenced by `WEPUU_SIGNING_KEYRING_FILE`. The
control API selects its logical key with `WEPUU_SIGNING_KEY_SLOT`. Public JWK
metadata is compared at startup and every signature rechecks that the active
`kid` remains active.

Authorization startup also requires two rotating cookie keys plus one or two
32-byte versioned OAuth-artifact HMAC keys in
`WEPUU_OAUTH_ARTIFACT_KEYS_JSON`, and an independent 32-byte
`WEPUU_RATE_LIMIT_HMAC_KEY`. These values are process/secret-manager inputs;
they must not be stored in `.env`, fixtures, logs, evidence, or Git.

Signing processes start normally through `pnpm start:control` and
`pnpm start:authorization`; no AWS/OpenSSL provider registration is required.

The P2 candidate requires a versioned Better Auth secret key ring through the
protected file path `WEPUU_ACCOUNT_AUTH_SECRETS_FILE`. Production email
delivery uses `WEPUU_EMAIL_DELIVERY=resend`, a Resend API key read from
`WEPUU_RESEND_API_KEY_FILE`, and a configured `WEPUU_RESEND_FROM`. Local and
ordinary CI tests use the in-process mock sender and never contact Resend.
Grant creation additionally requires a
separate 32-byte `WEPUU_GRANT_IDEMPOTENCY_HMAC_KEY`; it deterministically
derives retry-safe consent challenges while PostgreSQL stores only their
digests. Secrets are process environment values or secret-manager injections
only; they must not be placed in `.env`, logs, or Git.

## Documentation map

- [Roadmap](docs/ROADMAP.md)
- [Architecture](docs/ARCHITECTURE.md)
- [OAuth contract](docs/PHASE_2_0_AUTH_CONTRACT.md)
- [ADR-003 provider gate](docs/ADR-003-OAUTH-ENGINE-SELECTION.md)
- [ADR-004 token profile](docs/ADR-004-TOKEN-AND-SIGNING-PROFILE.md)
- [ADR-005 platform foundation](docs/ADR-005-PLATFORM-FOUNDATION.md)
- [ADR-006 site pairing proof](docs/ADR-006-SITE-PAIRING-PROOF.md)
- [ADR-007 external account OIDC](docs/ADR-007-EXTERNAL-ACCOUNT-OIDC.md)
- [ADR-008 Node 26 KMS JOSE runtime](docs/ADR-008-NODE-26-KMS-JOSE-RUNTIME.md)
- [ADR-016 local JOSE signing custody](docs/ADR-016-LOCAL-JOSE-SIGNING-CUSTODY.md)
- [ADR-017 initial single-VPS deployment](docs/ADR-017-SINGLE-VPS-PRODUCTION-DEPLOYMENT.md)
- [ADR-018 Better Auth account boundary](docs/ADR-018-BETTER-AUTH-ACCOUNT-BOUNDARY.md)
- [ADR-019 Better Auth Email OTP](docs/ADR-019-BETTER-AUTH-EMAIL-OTP.md)
- [P1 Better Auth validation](docs/P1_BETTER_AUTH_VALIDATION_2026-10-10.md)
- [P2 Email OTP validation](docs/P2_EMAIL_OTP_VALIDATION_2026-10-10.md)
- [Production deployment validation](docs/PRODUCTION_DEPLOYMENT_2026-10-09.md)
- [Production OAuth end-to-end validation](docs/PRODUCTION_OAUTH_CONSENT_RESUME_VALIDATION_2026-10-10.md)
- [ADR-017 operations runbook](docs/ADR_017_OPERATIONS_RUNBOOK.md)
- [ADR-017 operations closeout](docs/ADR_017_OPERATIONS_CLOSEOUT_2026-10-10.md)
- [ADR-017 operations automation validation](docs/ADR_017_OPERATIONS_AUTOMATION_2026-10-10.md)
- [Local signing test plan](docs/PHASE_2_0_LOCAL_SIGNING_TEST_PLAN.md)
- [Local signing validation](docs/PHASE_2_0_LOCAL_SIGNING_VALIDATION.md)
- [Phase 2.0.3 test plan](docs/PHASE_2_0_3_TEST_PLAN.md)
- [Phase 2.0.3 validation](docs/PHASE_2_0_3_VALIDATION.md)
- [Phase 2.0.3 versions](docs/PHASE_2_0_3_VERSION_MATRIX.md)
- [Phase 2.0.2 validation](docs/PHASE_2_0_2_VALIDATION.md)
- [Phase 2.0.2 versions](docs/PHASE_2_0_2_VERSION_MATRIX.md)
- [AWS KMS test setup](docs/AWS_KMS_TEST_SETUP.md)
- [Phase 2.0.7B1 test plan](docs/PHASE_2_0_7B_TEST_PLAN.md)
- [Phase 2.0.7B1 validation](docs/PHASE_2_0_7B_VALIDATION.md)
- [Phase 2.0.7B1 compatibility](docs/PHASE_2_0_7B_COMPATIBILITY_MATRIX.md)
- [Portable deployment](docs/PORTABLE_DEPLOYMENT.md)
- [Phase 2.0.1 validation](docs/PHASE_2_0_1_VALIDATION.md)
- [Phase 2.0.1 compatibility](docs/PHASE_2_0_1_COMPATIBILITY_MATRIX.md)
- [Phase 2.0.1 evidence](docs/PHASE_2_0_1_EVIDENCE.json)

## Authority and compatibility

The accepted connector remains a separately governed repository and is never
modified by platform-only validation. ADR-016 validation used connector commit
`92971ce` read-only. Codex CLI 0.154.0 and WorkBuddy 5.5.2 / codebuddy 2.137.1
are historical version-specific results; documentation claims alone do not
establish support for later client versions.

## Standards baseline

- [MCP Authorization, 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
- [OAuth 2.1](https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/15/)
- [OAuth Security BCP, RFC 9700](https://www.rfc-editor.org/info/rfc9700)
- [Protected Resource Metadata, RFC 9728](https://www.rfc-editor.org/info/rfc9728)
- [Authorization Server Metadata, RFC 8414](https://www.rfc-editor.org/info/rfc8414)
- [Resource Indicators, RFC 8707](https://www.rfc-editor.org/info/rfc8707)
