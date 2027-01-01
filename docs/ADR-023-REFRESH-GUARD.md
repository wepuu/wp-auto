# ADR-023 · Explicit native consent and refresh write ordering

Candidate only, 2026-12-31. No deployment or change to the accepted login, pairing or consent contract. Extends ADR-021 and ADR-022. Keep the local-only experiment independent.

## Decision

Default off. WEPUU_DESKTOP_OFFLINE_CONSENT=1 is bounded to the deployment issuer and an isolated integration issuer. Require the registered Codex client and verified loopback callback, unambiguous code + S256 request, state, resource and exactly mcp:read with offline_access. Request a visible consent decision only when prompt is absent. Never add offline scope, relax redirect rules or authorize a previously session-bound request silently. Keep the existing expiry, rotation, replay, signing, consent and WordPress capability rules.

Install packages/database/profiles/refresh-guard-v1.sql as a separate reviewed transaction after 001–013, never on startup. Do not include console migration 014. No new runtime role privileges or table columns. The profile covers all refresh families in the selected database. Require the active trigger pair before enabling compatibility. Before rollout inventory existing token shapes in aggregate, verify the migration owner can see protected rows, drain legacy writers, review locking impact and test backups. No mixed unguarded deployments.

The provider consumes and saves in separate transactions. Gate each refresh write against the globally unique Grant and exact live binding. Take shared row locks until commit, with NOWAIT to prevent a token-row / Grant-row lock cycle. A competing state change fails closed. Expire outstanding family members on Grant revocation within that transaction. Only revocation code owns outbox emission. A lost race after consumption requires fresh authorization. Already issued JWTs remain subject to the existing connector event and expiry window. This does not provide instantaneous distributed revocation or atomic network delivery.

## Rollback

Disable the new flag and drain issuance before rollback. Retain database protection and revoke affected grants explicitly. Removing the triggers requires a separately approved maintenance window with refresh issuance stopped and equivalent safeguards in place. Do not revive expired rows or roll back revocations. No MCP payload or WordPress credential crosses the platform boundary.

## Dependency review

The high-severity audit gate requires Better Auth 1.7.16, Zod 4.6.6 and compatible lockfile patches for cross-spawn and js-yaml. Keep ADR-018/019 session storage, secret rotation, mock OTP and existing schema unchanged. Validate against the installed migrations with no generated schema changes. Preserve historical generator versions in frozen records. Do not restore vulnerable dependencies as an operational rollback.

## 2027-01-01 · Guard revision 2, local review only

Keep v1 as historical input. Install refresh-guard-v2.sql once on a drained 001–013 database, either fresh or replacing the v1 triggers transactionally. Retain the old functions for provenance. Check the candidate manifest before execution. Reject unknown or conflicting flags. Require the deployed issuer in production mode. Run the guarded path under the isolated Desktop issuer without the legacy switch. Verify trigger event types, coverage, enabled state, security context and pinned function bodies. Use an uncached check for refresh writes in the same transaction as the write. Restrict changes to persisted tokens to a single consumption or expiry shortening. Roll back application switches with the database guards retained. No live migration, deployment or connector changes.
