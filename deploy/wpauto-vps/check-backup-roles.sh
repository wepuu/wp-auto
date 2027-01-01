#!/usr/bin/env bash
# Only static role definitions are admitted. Never export role passwords.
set -Eeuo pipefail
umask 077
container="$1"
roles="wepuu_control wepuu_auth wepuu_audit_writer wepuu_session_reader wepuu_identity_writer wepuu_account_workspace wepuu_account_auth_writer wepuu_account_auth_reader"
for role in $roles; do
  state="$(docker exec "$container" psql -XAtq -v ON_ERROR_STOP=1 -U wpauto -d wpauto -c "
    SELECT count(*) FROM pg_roles r
    WHERE rolname='$role' AND NOT (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole
      OR rolinherit OR rolbypassrls OR rolreplication)
      AND rolconfig IS NULL AND NOT EXISTS (
        SELECT 1 FROM pg_auth_members WHERE member=r.oid OR roleid=r.oid)")"
  [[ "$state" == 1 ]] || { echo 'role_profile_mismatch' >&2; exit 1; }
done
