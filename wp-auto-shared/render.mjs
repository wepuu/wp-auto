import { equal, requireTrue, json } from './verify.mjs';

const ident = /^[a-zA-Z][a-zA-Z0-9_]*$/;
function label(value) {
  requireTrue(typeof value === 'string' && value.trim() && !/[<>&"\x00-\x1F]/u.test(value), 'plain text label');
}
function pair(value) {
  requireTrue(Array.isArray(value) && value.length === 2, 'language pair');
  value.forEach(label);
  requireTrue(/\p{Script=Han}/u.test(value[1]), 'Chinese label');
}
export function validate(design, words) {
  equal(Object.keys(design).sort(), 'bg side card line soft sub quiet blue ink green red r g pad'.split(' ').sort(), 'design tokens');
  for (const [key, value] of Object.entries(design)) {
    const pattern = ['r','g','pad'].includes(key) ? /^\d{1,2}px$/ : /^#[a-f0-9]{6}$/i;
    requireTrue(typeof value === 'string' && pattern.test(value), 'design ' + key);
  }
  for (const section of [words.common, words.connector, words.reserved]) {
    for (const [id, value] of Object.entries(section)) {
      requireTrue(ident.test(id), 'label key');
      pair(value);
    }
  }
  for (const id of Object.keys(words.common)) requireTrue(!Object.hasOwn(words.connector,id), 'duplicate label');
  for (const {icon,title,detail} of Object.values(words.permissions)) {
    requireTrue(ident.test(icon), 'permission icon');
    pair(title);
    pair(detail);
  }
  for (const item of Object.entries(words.platform)) pair(item);
  for (const [en, [kind, zh]] of Object.entries(words.outcomes)) {
    requireTrue(['error','success','notice'].includes(kind), 'flow state');
    pair([en,zh]);
  }
  equal(Object.keys(words.steps), ['pairing','start','complete','handoff'], 'flow pages');
  for (const fields of Object.values(words.steps)) {
    equal(Object.keys(fields), ['title','intro','step','status','tip'], 'flow page fields');
    Object.values(fields).forEach(pair);
  }
}

function typescript(words) {
  const permissions = {};
  for (const [scope,entry] of Object.entries(words.permissions)) {
    permissions[scope] = [entry.icon, ...entry.title, ...entry.detail];
  }
  const steps = {};
  for (const [screen,fields] of Object.entries(words.steps)) {
    const copy = {};
    for (const [name,[en,zh]] of Object.entries(fields)) {
      copy[name] = en;
      copy[name === 'title' ? 'zh' : name + 'Zh'] = zh;
    }
    steps[screen] = copy;
  }
  return [
    '// Generated from wp-auto-shared/words.json. Run pnpm shared:sync.',
    'const labels = new Map<string, string>(Object.entries(' + JSON.stringify(words.platform,null,2) + '));',
    'export function chineseLabel(label: string): string {\n  return labels.get(label) ?? label;\n}',
    ...Object.entries({sharedCopy:words.common, permissionCopy:permissions, flowCopy:steps}).map(
      ([name,data]) => 'export const ' + name + ' = ' + json(data).trim() + ' as const;')
  ].join('\n\n') + '\n';
}

function php(words) {
  const labels = {...words.common,...words.connector};
  for (const [scope,entry] of Object.entries(words.permissions)) labels[scope] = entry.detail;
  const quote = value => "'" + value.replaceAll('\\','\\\\').replaceAll("'","\\'") + "'";
  const cases = Object.entries(labels).map(([name, [en,zh]]) =>
    "\t\t\tcase " + quote(name) + ":\n\t\t\t\treturn array( __( " + quote(en) + ", 'wepuu-auto-connector' ), " + quote(zh) + " );");
  return `<?php
/**
 * Generated from wp-auto-shared/words.json. Keep WordPress gettext literals.
 *
 * @package WPAutoConnector
 */

namespace WPAuto\\Connector\\Admin;

defined( 'ABSPATH' ) || exit;

/** Bilingual interface text only. */
final class Vocabulary {
	/**
	 * Look up a static label.
	 *
	 * @param string $name Label identifier.
	 * @return array{string,string}
	 * @throws \\LogicException If a source label was removed.
	 */
	public static function pair( string $name ): array {
		switch ( $name ) {
${cases.join('\n')}
			default:
				throw new \\LogicException( 'unknown_ui_label' );
		}
	}
}
`;
}

// Only the named sections are managed. Never replace a whole handwritten stylesheet.
export function outputs(side, design, words) {
  const result = {};
  const platform = side === 'platform';
  const prefix = platform ? '--' : '--wpa-';
  const tokens = Object.entries(design).map(([name,value]) => (platform ? '  ' : '\t') + prefix + name + ':' + value + ';').join('\n');
  const css = platform ? ['packages/platform-ui/assets/console.css'] : ['src/Admin/assets/connector.css','src/review.css'];
  for (const path of css) result[path] = {body:tokens, start:'/* shared:start */', end:'/* shared:end */'};
  if (platform) {
    const literal = value => "'" + JSON.stringify(value).slice(1,-1).replaceAll("'", "\\'") + "'";
    const rows = Object.entries(words.outcomes).map(([en,[kind,zh]]) =>
      '  [' + literal(en) + ', [' + literal(kind) + ', ' + literal(zh) + ']]');
    result['packages/platform-ui/src/flow.ts'] = {
      start:'// shared:start', end:'// shared:end',
      body:'const outcomes = new Map<string, readonly [Outcome, string]>([\n' + rows.join(',\n') + '\n]);'
    };
    result['packages/platform-ui/src/messages.ts'] = {body:typescript(words)};
  } else {
    result['src/Admin/Vocabulary.php'] = {body:php(words)};
  }
  return result;
}

export function board(status, api, revision) {
  const lines = ['# WP-Auto 双项目开发进度', '', '共享快照 `' + revision + '`。由两端的 docs/PROJECT_STATUS.json 生成。', '',
    '| 项目 | 版本 | 阶段 | 当前进度 | 下一步 |','| --- | --- | --- | --- | --- |'];
  const stages = { planned:'计划中', developing:'开发中', local:'本地验证', blocked:'受阻', review:'待复核' };
  for (const project of ['platform','connector']) {
    const record = status[project];
    equal(Object.keys(record).sort(), ['next','project','stage','summary'], project + ' progress fields');
    equal(record.project,project,project + ' progress owner');
    requireTrue(Object.hasOwn(stages, record.stage),project + ' stage');
    for (const text of [record.summary,record.next]) {
      label(text);
      requireTrue(text.length <= 200 && !/[|\x60\[\]\\]/.test(text) && !text.includes('://'), 'plain progress summary');
    }
    lines.push('| ' + [project,api[project],stages[record.stage],record.summary,record.next].join(' | ') + ' |');
  }
  return lines.join('\n') + '\n\n仅记录开发进度。线上联调、安装验收和发布审批单独记录。\n';
}
