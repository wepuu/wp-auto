import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('images launch services directly without running migrations', () => {
  for (const [name, app] of [['Control', 'control-api'], ['Authorization', 'authorization-service']]) {
    const text = readFileSync('deploy/' + name + '.Containerfile', 'utf8');
    const cmd = text.split(/\r?\n/u).filter(line => line.startsWith('CMD '));
    assert.deepEqual(cmd, ['CMD ["node", "apps/' + app + '/dist/main.js"]']);
    assert.doesNotMatch(text, /^ENTRYPOINT|cli\.js migrate/mu);
  }
});

test('only authorization receives the explicit default-off Desktop switch', () => {
  const text = readFileSync('deploy/wpauto-vps/compose.yaml', 'utf8');
  const lines = text.split(/\r?\n/u).filter(line => line.includes('DESKTOP_OFFLINE_CONSENT'));
  assert.deepEqual(lines, ['      WEPUU_DESKTOP_OFFLINE_CONSENT: "${WEPUU_DESKTOP_OFFLINE_CONSENT:-0}"']);
  assert.ok(text.indexOf(lines[0]) > text.indexOf('WEPUU_AUTH_PORT: 3001'));
});

test('manual publication waits for the same validation with read-only access', () => {
  const validation = readFileSync('.github/workflows/phase-2-foundation.yml', 'utf8');
  const publication = readFileSync('.github/workflows/publish-production-images.yml', 'utf8').replaceAll('\r\n', '\n');
  assert.match(validation, /^  workflow_call:$/mu);
  assert.ok(publication.includes('  validate:\n    uses: ./.github/workflows/phase-2-foundation.yml\n  publish:\n    needs: validate\n'));
  assert.doesNotMatch(publication.split('  publish:')[0], /packages: write|secrets: inherit/u);
  assert.doesNotMatch(publication, /always\(\)|continue-on-error/u);
});

test('both the new image and the saved rollback reference require repository digests', () => {
  const example = readFileSync('deploy/wpauto-vps/runtime.env.example', 'utf8');
  const script = readFileSync('deploy/wpauto-vps/deploy-service.sh', 'utf8');
  for (const service of ['control', 'authorization']) {
    assert.ok(example.split(/\r?\n/u).includes(
      'WEPUU_' + service.toUpperCase() + '_IMAGE=ghcr.io/wepuu/wp-auto-' + service + '@sha256:SET_ON_VPS',
    ));
  }
  const deploy = script.split('  deploy)')[1].split('  rollback)')[0];
  for (const ref of ['current', 'target']) {
    const check = deploy.indexOf('valid_image "$' + ref + '" || fail');
    assert.ok(check >= 0 && check < deploy.indexOf('docker pull'));
    const checkpoint = deploy.indexOf('>"$checkpoint"');
    assert.ok(check < checkpoint && checkpoint < deploy.indexOf('mv -fT "$checkpoint" "$rollback_file"'));
    const pull = deploy.indexOf('docker pull');
    const before = deploy.indexOf('matches_running "$current"');
    const after = deploy.indexOf('matches_running "$current"', pull);
    assert.ok(check < before && before < pull && pull < after && after < checkpoint);
    assert.ok(deploy.indexOf('matches_running "$current"', checkpoint) > checkpoint);
  }
  assert.ok(script.includes('valid_image "$target" || fail "rollback_image_reference"'));
});

test('self-hosted fonts ship with their copyright and license in the platform package', () => {
  const assets = 'packages/platform-ui/assets/';
  for (const [font, notice, owner] of [
    ['inter.woff2', 'Inter-LICENSE.txt', '2016 The Inter Project Authors'],
    ['dm-mono.woff2', 'DM-Mono-LICENSE.txt', '2020 The DM Mono Project Authors'],
  ]) {
    assert.equal(readFileSync(assets + font).toString('ascii', 0, 4), 'wOF2');
    const license = readFileSync(assets + notice, 'utf8');
    assert.ok(license.startsWith('Copyright ' + owner));
    assert.ok(license.includes('SIL OPEN FONT LICENSE Version 1.1'));
    assert.ok(license.includes('PERMISSION & CONDITIONS'));
    assert.ok(license.includes('DISCLAIMER'));
  }
});
