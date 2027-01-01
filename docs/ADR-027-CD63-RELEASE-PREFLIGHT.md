# ADR-027 · CD63 release preflight

Candidate for review. No production operation or rollout is authorized here.
Keep ADR-021 resource selection, ADR-023 trigger bodies and ADR-026 migration scope.
No OAuth protocol, connector capability or public data-flow change is authorized.

## Operator boundary

Install v2 only against the exact authorization ledger (001–013 and 015).
Use an approved backup and maintenance window. Acquire bounded write locks
before changing any trigger. A busy table, unknown or missing migration, stale
checksum, or existing v2 installation aborts the transaction. Roll back that
transaction on error. A running service never installs or repairs the profile.
Keep the default off. For application rollback turn off guarded consent with
separate approval and retain the database guards. Never add 014 to production.

Before pulling a new image require the current immutable repository digest to
resolve locally to the running, healthy container, including its configured
reference. A local image ID or revision label alone is not evidence of registry
provenance. Retain the previous rollback pointer until validation succeeds.
After a failed deployment check the restored identity and health before
reporting recovery. A failed recovery requires operator intervention.

No automatic conversion of local IDs, publication, migration, credential
access, new Grant or change to the client-to-WordPress data plane.
