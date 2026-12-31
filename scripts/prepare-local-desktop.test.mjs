import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { localDesktopProfile, prepareLocalDesktop } from './prepare-local-desktop.mjs';

test('local profile limits offline access to read-only and pins both resource fields', () => {
  const text = localDesktopProfile('http://127.0.0.1/callback/fixture1');
  assert.equal(text.split('https://wp.example.test/wp-json/wp-auto/mcp').length, 3);
  assert.ok(text.includes('scopes = ["mcp:read","offline_access"]'));
  assert.doesNotMatch(text, /write|wpauto\.cc/u);
});

test('local profile rejects shared, remote and malformed callbacks', () => {
  for (const uri of ['http://127.0.0.1/callback', 'http://localhost/callback/fixture1',
    'https://other.example.test/callback/fixture1', 'http://127.0.0.1/callback/fixture1?x']) {
    assert.throws(() => localDesktopProfile(uri));
  }
});

test('a fresh local profile is separate from the task directory and cannot overwrite an existing home', async t => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'wpauto-profile-'));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const file = path.join(tmp, 'callback');
  const dir = path.join(tmp, 'test');
  const callback = 'http://127.0.0.1/callback/fixture1';
  await writeFile(file, callback + '\n');
  await prepareLocalDesktop(dir, file);
  const config = path.join(dir, 'home', 'config.toml');
  assert.equal(await readFile(config, 'utf8'), localDesktopProfile(callback));
  await assert.rejects(readFile(path.join(dir, 'WP-Test', 'config.toml')), { code: 'ENOENT' });
  await assert.rejects(prepareLocalDesktop(dir, file), { code: 'EEXIST' });
  assert.equal(await readFile(config, 'utf8'), localDesktopProfile(callback));
});
