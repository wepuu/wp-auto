import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import test from 'node:test';

const bash = process.platform === 'win32'
  ? resolve(execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim(), '../../../bin/bash.exe')
  : 'bash';
const script = readFileSync('deploy/wpauto-vps/deploy-service.sh', 'utf8');
const digest = 'sha256:' + 'a'.repeat(64);
const ref = 'ghcr.io/wepuu/wp-auto-control@' + digest;
const tag = 'ghcr.io/wepuu/wp-auto-control:latest';

test('rollback preflight is read only, and recovery must prove identity and health', () => {
  const preflight = script.split('  preflight)')[1].split('  deploy)')[0];
  assert.match(preflight, /matches_running "\$current"/u);
  assert.doesNotMatch(preflight, /replace_value|pull |compose |mktemp/u);
  assert.ok(script.includes('matches_running "$current" || fail "health_rollback_identity"'));
  assert.ok(script.includes('matches_running "$target" || fail "rollback_identity"'));
  assert.ok(script.includes('fail "health_rollback_failed"'));
  assert.doesNotMatch(script, /--wait .*?\|\| true/u);
});

test('only healthy matching containers may become rollback targets', () => {
  const functions = script.slice(script.indexOf('valid_image()'), script.indexOf('rollback_file='));
  for (const [configured, observed, expected] of [
    [ref, ref + ' ' + digest + ' healthy', 0],
    [tag, tag + ' ' + digest + ' healthy', 1],
    [digest, digest + ' ' + digest + ' healthy', 1],
    [ref, tag + ' ' + digest + ' healthy', 1],
    [ref, ref + ' ' + digest + ' unhealthy', 1],
    [ref, ref + ' sha256:' + 'b'.repeat(64) + ' healthy', 1],
    [ref, '', 1],
  ]) {
    const input = functions + [
      'set -eu',
      'repository=ghcr.io/wepuu/wp-auto-control',
      'service=control',
      'docker() { case "$1" in image) echo "$IMAGE_ID" ;; inspect) echo "$OBSERVED" ;; *) exit 2 ;; esac; }',
      'matches_running "$CONFIGURED"',
    ].join('\n');
    const result = spawnSync(bash, ['-s'], {
      input, encoding: 'utf8',
      env: { ...process.env, CONFIGURED: configured, OBSERVED: observed, IMAGE_ID: digest },
    });
    assert.equal(result.status, expected);
  }
});
