# CD63 control recovery and same-origin rollout

Review candidate based on 967d47cd. No production activation. The plugin remains at 955c2623.
The control recovery artifact is historical. Never deploy it as an upgrade.
See deploy/wpauto-vps/control-rollback.json. The registry digest was read back and
the local image identity matched the audited snapshot. Before any change verify
the current runtime state again. A local image ID remains blocked until a separately
approved baseline transition establishes a running, healthy repository digest.
Do not change the active reference or the previous recovery pointer based only on this file.

## Operator checklist

1. Install the reviewed files as a set only after approval. Keep the service
   deployment script and both Compose files under the same change control.
   The deployment helper uses compose.yaml plus compose.same-origin.yaml on
   deploy, recovery and rollback. Direct Compose commands using only the base
   file select the split profile and must not be used for this rollout.
   Keep the original entry host, explicit service commands and the authorization
   switch at zero. Any later enablement requires a separately reviewed overlay,
   the guarded database profile and an authorized maintenance window.
2. Drain writers. Run the root-owned backup-database.sh with --prechange
   for a fresh release copy. The role checker must be beside it. Verify the
   recorded checksum independently. Protect copies off-host before retention
   cleanup. Keep key custody and cluster credentials separate. Do not use an
   earlier no-privileges dump as proof of full recovery.
3. Use restore-isolated.sh only for a newly provisioned disposable PostgreSQL 16
   container named cd63-restore-<suffix> with label wpauto.restore=disposable,
   bootstrap administrator and empty database wpauto, no live bindings and no
   external access. Arguments are the container name, root-owned mode 0600
   dump and trusted SHA-256. Inspect the target and input provenance first.
   Eight exact NOLOGIN roles are provisioned without credentials. Reject
   unexpected membership, privilege drift or missing roles. On failure discard
   the test cluster. Import success alone never proves readiness.
4. Compare the ledger, RLS policies, role attributes, grants, object owners,
   signing state and guarded triggers. Check effective privileges and restore
   readiness. Do not restore an old authorization state over a live database.
   Separately reconcile revocations and outstanding outbox events before any
   disaster recovery. Never include migration 014 in production.
5. Verify the snapshot and approval scope before any live run. A rollback
   preserves both v2 guards, the OTP budget and the existing-account policy.
   Check both services, control and authorization separately. A failed
   identity or health check means stop and isolate traffic.

## Evidence scope

The local drill used synthetic credentials, mock mail and isolated networks,
real service images, PostgreSQL 16.10 and a separate clean recovery cluster.
Host Docker operations for the backup scripts were adapted inside the test
containers. Deployment shell fault injection used simulated Docker and HTTP
commands. Production routing, identity, live grants and hosted CI for this
change are unverified. No website data or MCP content entered the control plane.
