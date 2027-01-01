#!/usr/bin/env bash
set -Eeuo pipefail

export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
umask 077

root="/opt/wpauto"
runtime="${root}/config/runtime.env"
rollback_dir="${root}/rollback"
lock="/var/lock/wpauto-deploy.lock"

fail() {
  printf 'WEPUU_DEPLOY_FAIL check=%s\n' "$1" >&2
  exit 1
}

[[ $# -ge 2 ]] || fail "arguments"
action="$1"
service="$2"

case "$service" in
  control)
    variable="WEPUU_CONTROL_IMAGE"
    repository="ghcr.io/wepuu/wp-auto-control"
    local_health="http://127.0.0.1:3000/health/ready"
    ;;
  authorization)
    variable="WEPUU_AUTHORIZATION_IMAGE"
    repository="ghcr.io/wepuu/wp-auto-authorization"
    local_health="http://127.0.0.1:3001/health/ready"
    ;;
  *) fail "service" ;;
esac

cd "$root"
[[ -f "$runtime" && ! -L "$runtime" ]] || fail "runtime_file"
[[ "$(stat -c '%a:%u:%g' "$runtime")" == "600:0:0" ]] || fail "runtime_permissions"
if [[ "$action" != preflight ]]; then
  install -d -m 0700 -o root -g root "$rollback_dir"
  exec 9>"$lock"
  flock -n 9 || fail "concurrent_deploy"
fi

read_value() {
  local count
  count="$(grep -c "^${variable}=" "$runtime" || true)"
  [[ "$count" == "1" ]] || fail "runtime_image_entry"
  grep "^${variable}=" "$runtime" | cut -d= -f2-
}

replace_value() {
  local value="$1" temporary
  temporary="$(mktemp "${root}/config/runtime.env.XXXXXX")"
  trap 'rm -f "${temporary:-}"' RETURN
  awk -v key="$variable" -v value="$value" \
    'index($0, key "=") == 1 { print key "=" value; next } { print }' \
    "$runtime" >"$temporary"
  chown root:root "$temporary"
  chmod 0600 "$temporary"
  mv -f "$temporary" "$runtime"
  trap - RETURN
}

valid_image() {
  local target="$1" digest
  digest="${target#"${repository}@sha256:"}"
  [[ "$target" == "${repository}@sha256:${digest}" && "$digest" =~ ^[0-9a-f]{64}$ ]]
}

# Compare the actual running container with the local immutable reference.
# Do not trust a label, the existence of a rollback file, or a mutable tag.
matches_running() {
  local ref="$1" expected observed
  valid_image "$ref" || return 1
  expected="$(docker image inspect --format '{{.Id}}' "$ref" 2>/dev/null)" || return 1
  [[ "$expected" =~ ^sha256:[0-9a-f]{64}$ ]] || return 1
  observed="$(docker inspect --format '{{.Config.Image}} {{.Image}} {{.State.Health.Status}}' "wpauto-${service}-1" 2>/dev/null)" || return 1
  [[ "$observed" == "$ref $expected healthy" ]]
}

compose_service() {
  # Pin both files. Do not inherit a different Compose project or file selection.
  docker compose --project-name wpauto --env-file config/runtime.env \
    -f compose.yaml -f compose.same-origin.yaml "$@"
}

rollback_file="${rollback_dir}/${service}.image"
current="$(read_value)"

case "$action" in
  preflight)
    [[ $# == 2 ]] || fail "arguments"
    valid_image "$current" || fail "rollback_source_reference"
    matches_running "$current" || fail "rollback_source_mismatch"
    printf 'WEPUU_PREFLIGHT_OK service=%s\n' "$service"
    ;;
  deploy)
    [[ $# == 3 ]] || fail "arguments"
    target="$3"
    valid_image "$target" || fail "image_reference"
    [[ "$target" != "$current" ]] || fail "image_unchanged"
    valid_image "$current" || fail "rollback_source_reference"
    matches_running "$current" || fail "rollback_source_mismatch"
    docker pull "$target" >/dev/null
    [[ "$(read_value)" == "$current" ]] && matches_running "$current" || fail "rollback_source_changed"
    checkpoint="$(mktemp "${rollback_dir}/${service}.image.XXXXXX")"
    printf '%s\n' "$current" >"$checkpoint"
    mv -fT "$checkpoint" "$rollback_file"
    replace_value "$target"
    if ! compose_service up -d --no-deps --wait "$service" >/dev/null \
      || ! matches_running "$target" \
      || ! curl --fail --silent --show-error --output /dev/null --max-time 10 "$local_health" \
      || ! curl --fail --silent --show-error --output /dev/null --max-time 10 https://auth.wpauto.cc/health/ready; then
      replace_value "$current"
      compose_service up -d --no-deps --wait "$service" >/dev/null || fail "health_rollback_failed"
      matches_running "$current" || fail "health_rollback_identity"
      curl --fail --silent --show-error --output /dev/null --max-time 10 "$local_health" || fail "health_rollback_unhealthy"
      fail "health_rollback_applied"
    fi
    printf 'WEPUU_DEPLOY_OK service=%s\n' "$service"
    ;;
  rollback)
    [[ $# == 2 && -f "$rollback_file" && ! -L "$rollback_file" ]] || fail "rollback_reference"
    target="$(<"$rollback_file")"
    valid_image "$target" || fail "rollback_image_reference"
    docker image inspect "$target" >/dev/null 2>&1 || docker pull "$target" >/dev/null
    replace_value "$target"
    compose_service up -d --no-deps --wait "$service" >/dev/null
    matches_running "$target" || fail "rollback_identity"
    curl --fail --silent --show-error --output /dev/null --max-time 10 "$local_health" || fail "rollback_health"
    printf 'WEPUU_ROLLBACK_OK service=%s\n' "$service"
    ;;
  *) fail "action" ;;
esac
