# ADR-029 · Serialize provider cleanup for the same grant

Candidate only. CI run 53075654869 returned HTTP 500 instead of 400 on a
consumed refresh token. The HTTP assertion does not establish a SQLSTATE.
oidc-provider 9.12.2 calls several revokeByGrantId adapters concurrently.
Each removes the entire grant's artifacts. Only the refresh adapter also
changes the business grant and expires refresh rows. Competing scans can
lock the same rows in different orders. Serialize these transactions before
their first write using one transaction-scoped advisory lock per grant.
Hash collisions can delay unrelated cleanup but never select a grant.
Keep the existing timeout and propagate storage failures. No retries, error
translation, schema changes, startup migrations or new privileges.

Keep the original replay, tenant, scope, invalid_grant and outbox assertions.
Test all three adapter calls against a held lock and check that a distinct
grant can progress. OAuth and direct WordPress data flow are unchanged.
No MCP arguments, content or token values are logged. Rollback requires
draining writers and restoring a reviewed compatible version, preserving
the v2 triggers. Do not mix old and new writers or roll back to a version
with an open replay failure without separate review.

Local evidence: typecheck and the isolated multi-site provider suite passed
(6/6), including the unchanged replay and new concurrency assertions.
Full-suite and hosted CI evidence is recorded against the resulting commit.
