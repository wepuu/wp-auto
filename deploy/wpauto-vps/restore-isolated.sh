#!/usr/bin/env bash
# Disposable empty PostgreSQL 16 cluster only. No live restore path.
set -Eeuo pipefail
umask 077
[[ $# == 3 ]] || exit 2
target="$1"
archive="$2"
digest="$3"
[[ "$target" =~ ^cd63-restore-[a-z0-9-]+$ && "$digest" =~ ^[0-9a-f]{64}$ ]] || exit 2
[[ -f "$archive" && ! -L "$archive" && "$(stat -c '%a:%u' "$archive")" == 600:0 ]] || exit 2
[[ "$(sha256sum <"$archive" | cut -d' ' -f1)" == "$digest" ]] || exit 2
id="$(docker inspect -f '{{.Id}}' "$target")"
[[ "$id" =~ ^[a-f0-9]{64}$ ]] || exit 2
[[ "$(docker inspect -f '{{index .Config.Labels "wpauto.restore"}}' "$id")" == disposable ]] || exit 2
query() { docker exec "$id" psql -XAtq -v ON_ERROR_STOP=1 -U wpauto -d wpauto -c "$1"; }
[[ "$(query "SELECT current_setting('server_version_num')::int / 10000")" == 16 ]] || exit 2
[[ "$(query "SELECT count(*) FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('public','information_schema')")" == 0 ]] || exit 2
[[ "$(query "SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace")" == 0 ]] || exit 2
roles="wepuu_control wepuu_auth wepuu_audit_writer wepuu_session_reader wepuu_identity_writer wepuu_account_workspace wepuu_account_auth_writer wepuu_account_auth_reader"
ddl="BEGIN;"
for role in $roles; do
  ddl+="CREATE ROLE $role NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;"
done
query "$ddl COMMIT;" >/dev/null
docker exec -i "$id" pg_restore --single-transaction --exit-on-error -U wpauto -d wpauto <"$archive" 2>/dev/null
bash "$(dirname "$0")/check-backup-roles.sh" "$id"
[[ "$(query "SELECT count(*) FROM public.wepuu_schema_migrations WHERE name LIKE '014%'")" == 0 ]] || exit 1
echo WEPUU_RESTORE_IMPORTED
