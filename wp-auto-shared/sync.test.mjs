import test from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, renameSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { coordinate } from './sync.mjs';
import { read, json } from './verify.mjs';

const platform = resolve(import.meta.dirname, '..');
const connector = resolve(process.env.WP_AUTO_CONNECTOR_DIR || join(platform, '../wp-auto-connector'));
const status = 'docs/PROJECT_STATUS.json';
const dashboard = 'docs/COORDINATION.md';
const words = 'wp-auto-shared/words.json';
const palette = 'wp-auto-shared/design.json';
const pluginCss = 'src/Admin/assets/connector.css';
const pluginWords = 'src/Admin/Vocabulary.php';
const platformWords = 'packages/platform-ui/src/messages.ts';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),'wp-auto-shared-'));
  t.after(() => {
    assert.equal(dirname(dir),resolve(tmpdir()));
    assert.ok(dir.startsWith(join(tmpdir(),'wp-auto-shared-')));
    rmSync(dir,{recursive:true,force:true});
  });
  const a = join(dir,'wp-platform'), b = join(dir,'wp-auto-connector');
  for (const [src,dest,paths] of [
    [platform,a,['wp-auto-shared','package.json','packages/platform-ui/src','packages/platform-ui/assets',
      'apps/control-api/src/main.ts','apps/control-api/src/ui.ts','apps/control-api/src/server.ts',
      'apps/authorization-service/src/server.ts','apps/authorization-service/src/revocation-worker.ts',
      ...['contracts','pairing','oauth-provider'].map(p => 'packages/'+p+'/src/index.ts')]],
    [connector,b,['tools/wp-auto-shared','src','wepuu-auto-connector.php','tools/coordinate.php']]
  ]) {
    for (const path of [...paths,status,dashboard,'docs/COORDINATION.json']) {
      const target = join(dest,path);
      mkdirSync(dirname(target),{recursive:true});
      cpSync(join(src,path),target,{recursive:true});
    }
  }
  return {a,b,run:(write=false) => coordinate(a,b,write)};
}
function change(root,path,from,to) {
  const target = join(root,path);
  const current = read(target);
  assert.ok(current.includes(from));
  writeFileSync(target,current.replace(from,to));
}
function edit(root,path,mutate) {
  const target = join(root,path);
  const value = JSON.parse(read(target));
  mutate(value);
  writeFileSync(target,json(value));
}

test('edits on either project converge, generated CSS preserves unrelated edits and reruns are clean', t => {
  const {a,b,run} = fixture(t);
  assert.equal(run().count,0);
  edit(b,status,c => { c.next = '检查窄屏布局'; });
  edit(a,status,c => { c.summary = '复核授权页面'; });
  edit(a,words,c => { c.common.deny = ['Decline','拒绝本次请求']; });
  edit(a,palette,c => { c.bg = '#040608'; });
  change(b,pluginCss,'--gutter:', '/* local */ --gutter:');
  assert.throws(() => run(), /Out of sync/);
  assert.ok(run(true).count > 0);
  assert.equal(run(true).count,0);
  assert.equal(read(join(a,dashboard)),read(join(b,dashboard)));
  assert.match(read(join(a,dashboard)),/检查窄屏布局/);
  assert.match(read(join(b,dashboard)),/复核授权页面/);
  for (const path of [join(a,platformWords),join(b,pluginWords)]) {
    assert.match(read(path),/拒绝本次请求/);
    assert.match(read(path),/Decline/);
  }
  assert.match(read(join(b,pluginCss)),/local \*\/ --gutter/);
  for (const path of [join(a,'packages/platform-ui/assets/console.css'),join(b,pluginCss),join(b,'src/review.css')]) {
    assert.match(read(path),/#040608/);
  }
});

test('manual edits to managed output stop all writes before either project changes', t => {
  const {a,b,run} = fixture(t);
  edit(a,words,c => { c.common.deny[1] = '拒绝授权'; });
  const previous = read(join(a,platformWords));
  change(b,pluginWords,'final class Vocabulary','class Vocabulary');
  assert.throws(() => run(true),/outside the generator/);
  assert.equal(read(join(a,platformWords)),previous);
  assert.doesNotMatch(read(join(b,pluginWords)),/final class Vocabulary/);
});

test('contract drift, unsafe translations and unrecognized statuses fail closed', t => {
  const {a,b,run} = fixture(t);
  for (const [root,path,from,to] of [
    [a,'packages/contracts/src/index.ts','wp-auto/site-info','wp-auto/site-detail'],
    [b,'src/Grants/ConsentController.php',"Vocabulary::pair( 'mcp:read' )","Vocabulary::pair( 'mcp:seo.write' )"],
    [b,'src/OAuth/ScopePolicy.php','mcp:read','mcp:publish'],
    [b,'src/Pairing/PairingStateRepository.php',"'pairing_attempt_id'","'attempt_id'"],
    [a,'apps/control-api/src/server.ts',"get('payload')","get('body')"],
    [b,'src/Grants/ConsentController.php','/v1/consent/complete#result=', '/v1/consent/complete?result='],
    [b,'src/OAuth/RevocationController.php',"'revocations'","'revoked'"],
    [a,words,'"connected": [','"connected": ["<b>bad</b>",'],
    [a,palette,'"bg":','"bg":"url(invalid)","old":'],
    [b,status,'"project": "connector"','"project": "platform"']
  ]) {
    const previous = read(join(root,path));
    change(root,path,from,to);
    assert.throws(() => run(true),/Mismatch/,path);
    writeFileSync(join(root,path), previous);
  }
  assert.equal(run().count,0);
});

test('watch picks up both owners and stops on command', async t => {
  const {a,b,run} = fixture(t);
  const child = spawn(process.execPath,[join(a,'wp-auto-shared/sync.mjs'),'watch'],{
    cwd:a, windowsHide:true, env:{...process.env,WP_AUTO_CONNECTOR_DIR:b}, stdio:['ignore','pipe','pipe']
  });
  const done = once(child,'exit');
  try {
    await once(child.stdout,'data',{signal:AbortSignal.timeout(10000)});
    for (const [source,destination,marker] of [[b,a,'插件侧联动检查'],[a,b,'平台侧联动检查']]) {
      edit(source,status,x => { x.summary = marker; });
      const deadline = Date.now() + 12000;
      while (!read(join(destination,dashboard)).includes(marker)) {
        assert.ok(Date.now() < deadline, 'watch did not update partner');
        await delay(150);
      }
    }
  } finally {
    child.kill();
    await done;
  }
  assert.equal(run().count,0);
});

function command(root,script,ci=false) {
  const env = {...process.env};
  for (const key of ['WP_AUTO_CONNECTOR_DIR','WP_AUTO_PLATFORM_DIR','CI']) delete env[key];
  if (ci) env.CI = 'true';
  return spawnSync(process.execPath,[join(root,script),'auto'],{
    cwd:root,env,windowsHide:true,encoding:'utf8',timeout:15000
  });
}

test('normal development commands converge from either checkout, CI never writes', t => {
  const {a,b,run} = fixture(t);
  const pluginCli = 'tools/wp-auto-shared/sync.mjs';
  const build = 'packages/platform-ui/src/prepare-build.ts';
  edit(b,status,c => { c.summary = '插件同步测试'; });
  const stale = read(join(a,dashboard));
  assert.equal(command(b,pluginCli,true).status,1);
  assert.equal(read(join(a,dashboard)),stale);
  assert.equal(command(b,pluginCli).status,0);
  assert.match(read(join(a,dashboard)),/插件同步测试/);
  edit(a,words,c => { c.common.deny = ['Decline','拒绝本次请求']; });
  assert.equal(command(a,build,true).status,1);
  assert.doesNotMatch(read(join(b,pluginWords)),/拒绝本次请求/);
  assert.equal(command(a,build).status,0);
  assert.match(read(join(b,pluginWords)),/拒绝本次请求/);
  assert.equal(run().count,0);
  change(b,pluginWords,'final class Vocabulary','class Vocabulary');
  assert.equal(command(a,build).status,1);
  assert.doesNotMatch(read(join(b,pluginWords)),/final class Vocabulary/);
});

test('standalone projects verify locally, and stripped image builds need no sibling', t => {
  const {a,b} = fixture(t);
  const build = 'packages/platform-ui/src/prepare-build.ts';
  const dir = join(dirname(a),'image');
  cpSync(join(a,build),join(dir,build));
  assert.equal(command(dir,build).status,0);
  mkdirSync(join(dir,'docs'));
  assert.notEqual(command(dir,build).status,0);
  renameSync(a,join(dirname(a),'isolated-platform'));
  const result = command(b,'tools/wp-auto-shared/sync.mjs');
  assert.equal(result.status,0);
  assert.match(result.stdout,/connector local OK/);
  renameSync(b,join(dirname(a),'isolated-connector'));
  assert.match(command(join(dirname(a),'isolated-platform'),build).stdout,/platform local OK/);
});
