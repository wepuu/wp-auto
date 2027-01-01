import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync('deploy/wpauto-vps/' + file, 'utf8');
test('deploy, recovery and rollback share the same explicit single-origin files', () => {
  const script = read('deploy-service.sh');
  assert.equal(script.match(/compose_service up/g)?.length, 3);
  assert.equal(script.match(/docker compose /g)?.length, 1);
  assert.ok(script.includes('-f compose.yaml -f compose.same-origin.yaml'));
  const config = read('compose.same-origin.yaml');
  assert.equal(config.match(/https:\/\/auth\.wpauto\.cc/g)?.length, 5);
  assert.ok(config.includes('WEPUU_DESKTOP_OFFLINE_CONSENT: "0"'));
  assert.match(config, /apps\/authorization-service\/dist\/main.js/);
  assert.doesNotMatch(config, /migrate|app\.wpauto\.cc/);
});
test('fresh backups retain ACLs and require a bounded role set', () => {
  const backup = read('backup-database.sh');
  assert.match(backup, /--prechange/);
  assert.match(backup, /flock -n/);
  assert.doesNotMatch(backup, /--no-privileges|--no-owner/);
  const roles = read('check-backup-roles.sh');
  const restore = read('restore-isolated.sh');
  assert.equal(roles.match(/^roles=.+$/m)[0], restore.match(/^roles=.+$/m)[0]);
  assert.match(roles, /rolbypassrls/);
  assert.match(roles, /pg_auth_members/);
  assert.match(restore, /wpauto.restore/);
  assert.match(restore, /--single-transaction --exit-on-error/);
  assert.doesNotMatch(restore, /--clean|DROP |pg_dumpall/);
});
test('rollback baseline pins the source and immutable control reference', () => {
  const baseline = JSON.parse(read('control-rollback.json'));
  assert.match(baseline.image, /^ghcr\.io\/wepuu\/wp-auto-control@sha256:[0-9a-f]{64}$/);
  assert.match(baseline.source, /^[0-9a-f]{40}$/);
  assert.equal(baseline.activate, false);
});
