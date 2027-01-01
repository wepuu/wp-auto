# ADR-028 · Preserve the deployed existing-account login policy

The verified control service baseline implements the existing-account OTP
decision of 2026-10-21. The CD63 branch inherited an earlier registration
default. Keep public registration closed for both the schema and runtime.
Use the existing Better Auth adapter before reserving delivery quota. Unknown
addresses get the same neutral confirmation as known addresses without an
email, reservation, account or Session. Keep IP limits, CSRF, login transaction
checks, expiry and the distinction between a login and a Grant. Use only
synthetic, pre-existing identities in isolated tests.

No schema migration or environmental bypass. Uncertain lookups fail closed.
A rollback must retain the existing-only policy. Do not roll back to the
earlier CD63 archive with registration enabled. The current production
snapshot is an offline recovery source only. It does not by itself authorize
registry publishing, production restoration, account provisioning or rollout.

This change does not alter pairing, OAuth scopes, tenant selection, browser
callbacks, the WordPress connector or the direct MCP data path. Do not put
credentials, recipient data or WordPress content in audit records.
