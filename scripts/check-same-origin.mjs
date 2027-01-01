// Offline only. No Docker engine operations, production files or live requests.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import assert from 'node:assert/strict';
const here=dirname(fileURLToPath(import.meta.url));
const load=p=>readFileSync(resolve(here,p),'utf8');
const sha=x=>createHash('sha256').update(x).digest('hex');
const base=resolve(here,'../deploy/wpauto-vps/compose.yaml');
const overlay=resolve(here,'../deploy/wpauto-vps/compose.same-origin.yaml');
const origin='https://auth.wpauto.cc';
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(path|systemroot|windir|home|userprofile|temp|tmp|programdata|programfiles|appdata|localappdata)$/i.test(k)));
env.COMPOSE_DISABLE_ENV_FILE='1';
for(const [,key] of readFileSync(base,'utf8').matchAll(/\$\{(WEPUU_\w+):\?\}/g))env[key]='offline-check';
for(const service of ['control','authorization'])env['WEPUU_'+service.toUpperCase()+'_IMAGE']='ghcr.io/wepuu/wp-auto-'+service+'@sha256:'+sha('simulation-'+service);
function render(withOverlay,flag){
  const args=['compose','-p','cd63-config-review','-f',base];
  if(withOverlay)args.push('-f',overlay);
  args.push('config','--format','json');
  return JSON.parse(execFileSync('docker',args,{cwd:here,env:{...env,WEPUU_DESKTOP_OFFLINE_CONSENT:flag},stdio:'pipe',windowsHide:true})).services;
}
function check(s){
  for(const [name,entry,port] of [['control','control-api',3000],['authorization','authorization-service',3001]]){
    const unit=s[name],e=unit.environment;
    assert.equal(unit.image,env['WEPUU_'+name.toUpperCase()+'_IMAGE'],'image');
    assert.deepEqual(unit.command,['node','apps/'+entry+'/dist/main.js'],'entry');
    for(const key of ['WEPUU_CONTROL_PUBLIC_ORIGIN','WEPUU_AUTH_PUBLIC_ORIGIN','WEPUU_ISSUER'])assert.equal(e[key],origin,'origin');
    if(name==='control')assert.equal(e.WEPUU_APP_PUBLIC_ORIGIN,origin,'split');
    else assert.equal(e.WEPUU_DESKTOP_OFFLINE_CONSENT,'0','flag');
    assert.equal(e.WEPUU_LOCAL_DESKTOP_CONSENT,undefined,'local');
    assert.equal(e.WEPUU_DEPLOYMENT_MODE,'production','mode');
    assert(unit.read_only && unit.volumes.every(v=>v.read_only),'mount');
    assert(unit.ports.length===1 && unit.ports[0].host_ip==='127.0.0.1' && unit.ports[0].target===port,'port');
  }
}
const raw=render(false,'0'), safe=render(true,'0');
assert.equal(raw.control.environment.WEPUU_APP_PUBLIC_ORIGIN,'https://app.wpauto.cc');
assert.throws(()=>check(raw));check(safe);check(render(true,'1'));
assert.deepEqual(raw.postgres,safe.postgres);
for(const name of ['control','authorization']){
  const copy=structuredClone(safe[name]);assert.equal(raw[name].command,null);copy.command=raw[name].command;
  delete copy.environment.WEPUU_CONTROL_PUBLIC_ORIGIN;
  if(name==='control')copy.environment.WEPUU_APP_PUBLIC_ORIGIN='https://app.wpauto.cc';
  assert.deepEqual(copy,raw[name]);
}
const cases=[
 ['split',s=>s.control.environment.WEPUU_APP_PUBLIC_ORIGIN='https://app.wpauto.cc'],
 ['entry',s=>delete s.authorization.command],
 ['flag',s=>s.authorization.environment.WEPUU_DESKTOP_OFFLINE_CONSENT='1'],
 ['origin',s=>s.authorization.environment.WEPUU_ISSUER='https://wrong.example.test'],
 ['image',s=>s.control.image='local:latest'],
 ['local',s=>s.authorization.environment.WEPUU_LOCAL_DESKTOP_CONSENT='1'],
 ['mount',s=>s.control.volumes[0].read_only=false],
 ['port',s=>s.control.ports[0].host_ip='0.0.0.0']
];
for(const [reason,change] of cases){
  const bad=structuredClone(safe);change(bad);
  assert.throws(()=>check(bad),e=>e.code==='ERR_ASSERTION' && e.message.includes(reason));
}
console.log('OFFLINE_CONFIG_PASS default-off forced-off original-rejected negatives='+cases.length);
