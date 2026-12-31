// Offline development only. CI and standalone checkouts use read-only verification.
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { contract, equal, requireTrue, read, json, sha } from './verify.mjs';
import { board, outputs, validate } from './render.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const plugin = basename(dirname(here)) === 'tools';
const home = resolve(here, plugin ? '../..' : '..');
const shared = 'wp-auto-shared';
const mirror = 'tools/wp-auto-shared';
const snapshot = 'docs/COORDINATION.json';
const status = 'docs/PROJECT_STATUS.json';
const dashboard = 'docs/COORDINATION.md';
const sources = ['design.json','words.json','api.json','verify.mjs','render.mjs','sync.mjs'];
const load = file => JSON.parse(read(file));
const digest = data => sha(json(data));
const part = (text, spec, name) => {
  if (!spec.start) return text;
  const a = spec.start + '\n', b = '\n' + spec.end;
  const start = text.indexOf(a), end = text.indexOf(b);
  requireTrue(start >= 0 && end > start && start === text.lastIndexOf(a) && end === text.lastIndexOf(b), name + ' markers');
  return text.slice(start + a.length, end);
};
function collect(dir) {
  return Object.fromEntries(sources.map(name => [name, read(join(dir,name))]));
}
function inputs(dir) {
  const files = collect(dir);
  const [design,words,api] = sources.slice(0,3).map(name => JSON.parse(files[name]));
  validate(design,words);
  return {files,design,words,api};
}

function expected(data, assets, progress) {
  const fields = {inputs:digest(data.files),assets,progress};
  const revision = digest(fields);
  const wanted = {};
  const hashes = {};
  for (const side of ['platform','connector']) {
    const targets = outputs(side,data.design,data.words);
    if (side === 'connector') {
      for (const [name,body] of Object.entries(data.files)) targets[mirror + '/' + name] = {body};
    }
    targets[dashboard] = {body:board(progress,data.api,revision)};
    wanted[side] = targets;
    hashes[side] = Object.fromEntries(Object.entries(targets).map(([name,spec]) => [name,sha(spec.body)]));
  }
  return {wanted,lock:{...fields,revision,outputs:hashes}};
}

function validateLocal(root, side, data) {
  const lock = load(join(root,snapshot));
  equal(lock.inputs, digest(data.files), 'shared inputs, run shared:sync');
  equal(lock.assets,contract(side,root,data.api,data.words), 'brand assets');
  equal(load(join(root,status)),lock.progress[side],side + ' progress');
  const target = expected(data,lock.assets,lock.progress);
  equal(lock,target.lock,'snapshot revision or managed file hashes');
  for (const [name,spec] of Object.entries(target.wanted[side])) {
    equal(part(read(join(root,name)),spec,name),spec.body,name);
  }
  console.log(side + ' local OK · ' + lock.revision.slice(0,12));
}

function safe(root, name) {
  let file = root;
  for (const component of name.split('/')) {
    file = join(file,component);
    if (existsSync(file)) requireTrue(!lstatSync(file).isSymbolicLink(), 'symbolic link ' + name);
  }
  return file;
}

// Stage every change in memory first, then recheck the original bytes before replacement.
function commit(changes) {
  for (const change of changes) {
    const {file,original,content} = change;
    mkdirSync(dirname(file),{recursive:true});
    const temporary = file + '.' + process.pid + '.tmp';
    writeFileSync(temporary,content,{flag:'wx'});
    try {
      const current = existsSync(file) ? readFileSync(file) : null;
      if (current?.equals(Buffer.from(content))) continue;
      requireTrue(original === null ? !current : current && original.equals(current), 'concurrent edit ' + basename(file));
      renameSync(temporary,file);
    } finally {
      if (existsSync(temporary)) unlinkSync(temporary);
    }
  }
}

export function coordinate(platform, connector, apply = false) {
  requireTrue(resolve(platform) !== resolve(connector), 'two distinct projects');
  const data = inputs(join(platform,shared));
  const {words, api} = data;
  const assets = contract('platform',platform,api,words);
  equal(contract('connector',connector,api,words),assets,'shared brand assets');
  const roots = {platform,connector};
  const progress = {platform:load(join(platform,status)),connector:load(join(connector,status))};
  const {wanted,lock} = expected(data,assets,progress);
  const changes = [];
  const queue = (root,name,spec,previous) => {
    const file = safe(root,name);
    const original = existsSync(file) ? readFileSync(file) : null;
    const raw = original?.toString('utf8') ?? '';
    const text = raw.replaceAll('\r\n','\n');
    const current = part(text,spec,name);
    if (current === spec.body) return;
    if (apply && original !== null) {
      requireTrue(sha(current) === previous, name + ' changed outside the generator, preserve and review manually');
    }
    const next = spec.start ? text.slice(0, text.indexOf(spec.start)) + spec.start + '\n' + spec.body + '\n' + text.slice(text.indexOf(spec.end)) : spec.body;
    equal(part(next,spec,name),spec.body,name + ' planned output');
    const content = raw.includes('\r\n') ? next.replaceAll('\n','\r\n') : next;
    changes.push({name,file,original,content});
  };
  const snapshots = [];
  for (const [side,root] of Object.entries(roots)) {
    const path = safe(root,snapshot);
    const previous = existsSync(path) ? read(path) : null;
    const prior = previous === null ? null : JSON.parse(previous);
    for (const [name,spec] of Object.entries(wanted[side])) {
      queue(root,name,spec,prior?.outputs?.[side]?.[name]);
    }
    snapshots.push([root,previous]);
  }
  for (const [root,previous] of snapshots) {
    queue(root,snapshot,{body:json(lock)},previous && sha(previous));
  }
  if (changes.length && !apply) throw new Error('Out of sync: ' + changes.map(c => c.name).join(', '));
  if (apply && changes.length) {
    commit(changes);
    coordinate(platform,connector,false);
  }
  return {revision:lock.revision, count:changes.length};
}

async function main(mode) {
  const local = () => validateLocal(home,plugin ? 'connector' : 'platform',inputs(here));
  if (mode === 'local' || (mode === 'auto' && process.env.CI)) return local();
  requireTrue(['auto','sync','check','watch'].includes(mode),'unknown coordination command');
  const platform = plugin ? resolve(process.env.WP_AUTO_PLATFORM_DIR || join(home,'../wp-platform')) : home;
  const connector = plugin ? home : resolve(process.env.WP_AUTO_CONNECTOR_DIR || join(home,'../wp-auto-connector'));
  const explicit = plugin ? process.env.WP_AUTO_PLATFORM_DIR : process.env.WP_AUTO_CONNECTOR_DIR;
  const partner = plugin ? platform : connector;
  if (mode === 'auto' && !explicit && !existsSync(partner)) return local();
  // Only the integrated repository includes the development entry point.
  requireTrue(existsSync(join(connector,'tools/coordinate.php')), 'integrated connector checkout');
  requireTrue(existsSync(join(platform,shared,'sync.mjs')), 'platform coordination source');
  const boot = collect(here);
  const verifyEngine = () => {
    for (const name of sources.slice(3)) {
      equal(read(join(platform,shared,name)),boot[name],'tooling changed, restart from platform with pnpm shared:sync');
    }
  };
  let previous = '';
  do {
    let message;
    try {
      verifyEngine();
      const result = coordinate(platform,connector,mode !== 'check');
      message = 'Both projects OK · ' + result.revision.slice(0,12);
      if (result.count) console.log('Updated files: ' + result.count);
    } catch (error) {
      if (mode !== 'watch') throw error;
      message = report(error);
    }
    if (message !== previous) console.log(message);
    previous = message;
    if (mode === 'watch') await sleep(1500);
  } while (mode === 'watch');
}
function report(error) {
  if (error instanceof SyntaxError) return 'Invalid shared JSON. Check the source files.';
  if (error.code) return error.code + ' ' + basename(error.path || 'coordination');
  return /^(Mismatch: |Out of sync: )/.test(error.message) ? error.message : 'Coordination failed. Check the input schema.';
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2] || 'check').catch(error => { console.error(report(error)); process.exitCode = 1; });
}
