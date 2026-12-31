import { randomUUID } from 'node:crypto';
import type { GrantView, SiteView, TenantMembershipView } from '@wepuu/contracts';
import type { SecurityEventView } from '@wepuu/database';
import {
  flowCopy,
  sharedCopy,
  chineseLabel,
  escapeHtml,
  icon,
  renderFlowPage,
  renderInteractionPage,
  renderShell,
  type DeploymentReadinessReport,
  type PublicDeploymentConfig,
  type ShellOptions
} from '@wepuu/platform-ui';

function hidden(name: string, value: string): string {
  return `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`;
}

export function renderEmailLogin(input: Readonly<{
  csrfToken: string;
  transactionToken: string;
  message?: string;
}>): string {
  const notice = input.message === undefined ? '' : `<p class="form-notice" role="alert" data-zh="${escapeHtml(chineseLabel(input.message))}">${escapeHtml(input.message)}</p>`;
  return renderInteractionPage({
    accountPage: true,
    title: 'Sign in to WePuu',
    heading: 'Welcome Back',
    message: 'Sign in to manage your WordPress sites and AI connections.',
    content: `${notice}<form class="auth-form" method="post" action="/v1/account/email/send">${hidden('csrf', input.csrfToken)}${hidden('transaction', input.transactionToken)}<label for="email" data-zh="邮箱地址">Email address</label><input id="email" name="email" type="email" inputmode="email" autocomplete="email" maxlength="254" required autofocus><button type="submit" data-zh="使用邮箱继续">Continue with Email</button></form>`
  });
}

export function renderEmailVerification(input: Readonly<{
  csrfToken: string;
  transactionToken: string;
  email: string;
  delivery: 'accepted' | 'rejected' | 'unknown';
  message?: string;
  retryAfterSeconds?: number;
}>): string {
  const status = input.delivery === 'accepted'
    ? 'The email provider accepted the request. Delivery to your inbox may take a moment.'
    : input.delivery === 'rejected'
      ? 'The email provider did not accept this request. You can retry after the countdown.'
      : 'We could not confirm whether the provider accepted the request. Check your inbox before requesting another code.';
  const notice = input.message === undefined ? '' : `<p class="form-notice" role="alert" data-zh="${escapeHtml(chineseLabel(input.message))}">${escapeHtml(input.message)}</p>`;
  const retry = Math.max(0, Math.trunc(input.retryAfterSeconds ?? 60));
  return renderInteractionPage({
    accountPage: true,
    title: 'Verify your email',
    heading: 'Check Your Inbox',
    message: 'Enter the 6-digit verification code sent to your email.',
    content: `<p class="muted">${escapeHtml(input.email)}</p><p class="muted" role="status" data-zh="${escapeHtml(chineseLabel(status))}">${escapeHtml(status)}</p>${notice}<form class="auth-form" method="post" action="/v1/account/email/verify">${hidden('csrf', input.csrfToken)}${hidden('transaction', input.transactionToken)}${hidden('email', input.email)}<label for="otp" data-zh="验证码">Verification code</label><input class="otp-input" id="otp" name="otp" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" minlength="6" maxlength="6" required autofocus><button type="submit" data-zh="验证邮箱">Verify Email</button></form><div class="auth-secondary"><form method="post" action="/v1/account/email/resend">${hidden('csrf', input.csrfToken)}${hidden('transaction', input.transactionToken)}${hidden('email', input.email)}<button class="secondary" type="submit" data-retry-after="${String(retry)}">Resend code in ${String(retry)}s</button></form><form method="post" action="/v1/account/email/change">${hidden('csrf', input.csrfToken)}${hidden('transaction', input.transactionToken)}<button class="link-button" type="submit" data-zh="更换邮箱">Use a different email</button></form></div>`
  });
}

export function renderAccountBootstrapRetry(input: Readonly<{
  csrfToken: string;
  transactionToken: string;
}>): string {
  return renderInteractionPage({
    accountPage: true,
    title: 'Finish account setup',
    heading: 'Your email is verified.',
    message: 'We could not finish your workspace setup. Your secure session is still valid, so you do not need another code.',
    content: `<form class="auth-form" method="post" action="/v1/account/bootstrap">${hidden('csrf', input.csrfToken)}${hidden('transaction', input.transactionToken)}<button type="submit" data-zh="重试账户设置">Retry account setup</button></form>`
  });
}

const flowSteps = {
  pairing: {
    connection: 'pairing',
    ...flowCopy.pairing,
    script: 'pairing-v1.js'
  },
  start: {
    connection: 'client',
    ...flowCopy.start,
    script: 'consent-start-v1.js'
  },
  complete: {
    connection: 'client',
    ...flowCopy.complete,
    script: 'consent-complete-v2.js'
  },
  handoff: {
    connection: 'account',
    ...flowCopy.handoff,
    script: 'console-handoff-v1.js'
  }
} as const;

export function renderFlowProgress(kind: keyof typeof flowSteps): string {
  const view = flowSteps[kind];
  return renderFlowPage({
    connection: view.connection, title: view.title + ' · WP-Auto', titleZh: view.zh + ' · WP-Auto',
    card: `<h1 id="flow-heading" data-zh="${escapeHtml(view.zh)}">${view.title}</h1>
      <p class="flow-intro" data-zh="${escapeHtml(view.introZh)}">${escapeHtml(view.intro)}</p>
      <div class="flow-steps" aria-hidden="true">
        <span>${kind === 'handoff' ? 'WP-Auto' : kind === 'start' ? 'MCP' : 'WordPress'}</span>
        <i></i><span data-zh="${escapeHtml(view.stepZh)}">${escapeHtml(view.step)}</span><i></i>
        ${kind === 'start' ? '<span>WordPress</span>' : '<span data-zh="完成">Done</span>'}
      </div>
      <div class="flow-status" data-state="pending">
        <span class="status-mark" aria-hidden="true">${icon('circlecheck')}${icon('alert')}${icon('clock')}</span>
        <p id="status" role="status" aria-atomic="true" data-pending="${escapeHtml(view.status)}" data-pending-zh="${escapeHtml(view.statusZh)}">${escapeHtml(view.status)}</p>
      </div>
      <noscript>Enable JavaScript to continue. 请启用 JavaScript 后继续。</noscript>
      <div class="flow-tip">${icon('shield')}<span data-zh="${escapeHtml(view.tipZh)}">${escapeHtml(view.tip)}</span></div>
      <script src="/assets/${view.script}" defer></script>
      <script type="module" src="/assets/console/flow.js"></script>`
  });
}

type Section = ShellOptions['active'];

export interface TenantPageModel {
  readonly deployment: PublicDeploymentConfig;
  readonly membership: TenantMembershipView;
  readonly sites: readonly SiteView[];
  readonly grants: readonly GrantView[];
  readonly events: readonly SecurityEventView[];
  readonly csrfToken: string;
  readonly activity?: {
    readonly page: number;
    readonly outcome?: 'success' | 'denied' | 'error';
    readonly hasNext: boolean;
  };
}

function status(value: string): string {
  return `<span class="status ${escapeHtml(value)}" data-zh="${escapeHtml(chineseLabel(value))}">${escapeHtml(value)}</span>`;
}

function page(model: TenantPageModel, active: Section, title: string, eyebrow: string, body: string): string {
  const root = `/app/tenants/${encodeURIComponent(model.membership.tenantId)}`;
  const searchItems = [
    ...model.sites.map(site => ({ label: site.displayHostname, href: `${root}/sites/${encodeURIComponent(site.id)}` })),
    ...model.grants.map(grant => {
      const host = model.sites.find(s => s.id === grant.siteId)?.displayHostname;
      return {
        label: `${grant.clientId} · ${grant.status} · ${host ?? 'Unavailable'}`,
        chinese: `${grant.clientId} · ${chineseLabel(grant.status)} · ${host ?? '不可用'}`,
        href: `${root}/grants/${encodeURIComponent(grant.id)}`
      };
    })
  ];
  return renderShell({ title, eyebrow, active, tenantId: model.membership.tenantId, deployment: model.deployment,
    role: model.membership.role, pendingCount: model.grants.filter(g => g.status === 'pending').length, searchItems, body });
}

function actionForm(action: string, label: string, csrfToken: string, dangerous = true): string {
  return `<form method="post" action="${escapeHtml(action)}"><input type="hidden" name="csrf" value="${escapeHtml(csrfToken)}"><input type="hidden" name="idempotency_key" value="${randomUUID().replaceAll('-', '')}"><button type="submit" data-zh="${escapeHtml(chineseLabel(label))}"${dangerous ? ' class="danger"' : ''}>${escapeHtml(label)}</button></form>`;
}

function grantRevocationForm(tenantPath: string, grant: GrantView, csrfToken: string): string {
  if (grant.status !== 'active' && grant.status !== 'pending') return '';
  return actionForm(`${tenantPath}/grants/${encodeURIComponent(grant.id)}/revoke`,
    grant.status === 'pending' ? 'Cancel pending grant' : 'Revoke grant', csrfToken);
}

function trend(records: readonly { createdAt: string }[], id: string): string {
  // Cumulative creation dates of the records counted today, not historical status.
  const day = 86_400_000;
  const today = Math.floor(Date.now() / day);
  const buckets = Array<number>(14).fill(0);
  for (const item of records) {
    const index = Math.max(0, Math.min(13, 13 + Math.floor(Date.parse(item.createdAt) / day) - today));
    buckets[index] = (buckets[index] ?? 0) + 1;
  }
  let total = 0;
  let y = 35;
  const path = buckets.map((count, i) => {
    const prev = y;
    total += count;
    y = 35 - Math.round(30 * total / Math.max(1, records.length));
    const x = i * 8 + 2;
    return i === 0 ? `M2 ${String(y)}` : `C${String(x - 4)} ${String(prev)} ${String(x - 4)} ${String(y)} ${String(x)} ${String(y)}`;
  }).join('');
  return `<svg class="spark" viewBox="0 0 110 45" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".28"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    <path d="${path}V45H2Z" fill="url(#${id})"/><path d="${path}" stroke="currentColor" fill="none" stroke-width="2"/>
    <circle cx="106" cy="${String(y)}" r="2.6" fill="currentColor"/></svg>`;
}

function overviewStats(model: TenantPageModel, root: string): string {
  const tiles = [
    ['globe', 'Connected sites', model.sites.filter(s => s.status === 'active'), '/sites?status=active'],
    ['key', 'Active grants', model.grants.filter(g => g.status === 'active'), '/grants?status=active'],
    ['clock', 'Pending requests', model.grants.filter(g => g.status === 'pending'), '/grants?status=pending']
  ] as const;
  const latest = model.events.slice(0, 19).reverse();
  const bars = latest.map(e => `<i class="${escapeHtml(e.outcome)}"></i>`).join('');
  return `<div class="stats">${tiles.map(([glyph, label, items, route]) =>
    `<a class="panel stat ${glyph}" href="${root}${route}" data-zh-title="按创建日期统计当前记录，显示近 14 天的累计数量" title="Current records by creation date, cumulative over 14 days">
      <span data-zh="${chineseLabel(label)}"><i>${icon(glyph)}</i>${label}</span><strong>${String(items.length)}</strong>${trend(items, glyph + '-fill')}</a>`).join('')}
    <a class="panel stat shield" href="${root}/activity" data-zh-title="最近的安全检查结果，按时间从早到晚排列" title="Latest security outcomes, oldest to newest">
      <span data-zh="最近结果"><i>${icon('shield')}</i>Latest result</span><strong data-zh="${escapeHtml(chineseLabel(model.events[0]?.outcome ?? 'No events'))}">${escapeHtml(model.events[0]?.outcome ?? 'No events')}</strong>
      <span class="bars" aria-hidden="true">${bars}</span></a></div>`;
}

function connectionMap(model: TenantPageModel, root: string, mapSite?: string): string {
  const sites = model.sites.filter(site => site.status === 'active');
  const site = sites.find(s => s.id === mapSite) ?? sites[0];
  if (!site) {
    return `<section class="panel map"><h2 data-zh="连接概览">Connection map</h2><div class="empty">
      <img src="/assets/console/wpCore.webp" alt=""><strong data-zh="尚未连接网站">No connected sites</strong>
      <a href="#guide" data-zh="从 WordPress 开始配对">Start pairing from WordPress</a></div></section>`;
  }
  const grants = model.grants.filter(g => g.siteId === site.id && g.status === 'active');
  const visible = grants.slice(0, 4);
  const points = visible.length === 1 ? [[83, 44]] : visible.length === 2 ? [[17, 44], [83, 44]]
    : visible.length === 3 ? [[17, 20], [83, 44], [17, 69]] : [[17, 20], [83, 20], [17, 69], [83, 69]];
  const wires = visible.map((_, i) => {
    const [x = 17, y = 44] = points[i] ?? [];
    const sign = x < 50 ? -1 : 1;
    const row = String(y * 2.4);
    const path = `M${String(x * 6)} ${row}H${String(300 + sign * 150)}C${String(300 + sign * 107)} ${row} ${String(300 + sign * 117)} 120 ${String(300 + sign * 72)} 120`;
    return `<path d="${path}" stroke="#3472ff" stroke-width="6" opacity=".16"/><path d="${path}" stroke="#407cea" stroke-width="1.5"/><path d="${path}" class="pulse" stroke="#96d8ff" stroke-width="2" stroke-dasharray="10 135"/>`;
  }).join('');
  const nodes = visible.map(grant => `<a class="node" href="${root}/grants/${encodeURIComponent(grant.id)}"
    title="${escapeHtml(grant.clientId)} · ${escapeHtml(grant.scopes.join(', '))}">${icon('mcp')}<span>${escapeHtml(grant.clientId)}</span></a>`).join('');
  return `<section class="panel map"><div class="spread ph"><h2 data-zh="连接概览">Connection map</h2>
    <details><summary><span>${escapeHtml(site.displayHostname)}</span>${icon('down')}</summary>
      <div class="picker">${sites.map(s => `<a href="${root}?mapSite=${encodeURIComponent(s.id)}"${site.id === s.id ? ' aria-current="true"' : ''}>${escapeHtml(s.displayHostname)}</a>`).join('')}</div>
    </details></div>
    <div class="network">
      <svg class="wires" viewBox="0 0 600 240" preserveAspectRatio="none" fill="none" aria-hidden="true">
        <g stroke="#578fff" opacity=".14"><ellipse cx="300" cy="122" rx="115" ry="93"/><ellipse cx="300" cy="122" rx="143" ry="116" stroke-dasharray="2 9"/></g>${wires}</svg>
      <a class="core" href="${root}/sites/${encodeURIComponent(site.id)}"><img data-zh-alt="查看 ${escapeHtml(site.displayHostname)} 网站详情" alt="Open ${escapeHtml(site.displayHostname)}" src="/assets/console/wpCore.webp"></a>
      <div class="nodes">${nodes}</div>
    </div>
    ${grants.length > 4 ? `<a class="more" data-zh="查看全部 ${String(grants.length)} 项授权" href="${root}/sites/${encodeURIComponent(site.id)}">View all ${String(grants.length)} grants</a>` : ''}
    <p class="mapnote" data-zh="${grants.length ? 'AI 客户端直连 WordPress，WP‑Auto 不存储或中转网站内容。' : '暂无有效授权。请使用此网站的 MCP 资源地址连接客户端。'}">${icon('shield')}${grants.length ? 'AI clients connect directly to WordPress. WP-Auto never stores or relays site content.' : 'No active grants. Connect a client using this site’s MCP resource.'}</p></section>`;
}

function utcDate(value: string): string {
  const date = new Date(value);
  const format = (locale: string): string => date.toLocaleString(locale, { timeZone: 'UTC' }) + ' UTC';
  return `<span data-zh="${escapeHtml(format('zh-CN'))}">${escapeHtml(format('en-US'))}</span>`;
}

function timestamp(value: string): string {
  const date = new Date(value);
  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  const label = minutes >= 1440 || minutes < 0 ? date.toISOString().slice(0, 10)
    : minutes >= 60 ? `${String(Math.floor(minutes / 60))}h ago` : minutes > 0 ? `${String(minutes)}m ago` : 'Just now';
  const chinese = minutes >= 1440 || minutes < 0 ? date.toLocaleDateString('zh-CN', { timeZone: 'UTC' })
    : minutes >= 60 ? `${String(Math.floor(minutes / 60))} 小时前` : minutes > 0 ? `${String(minutes)} 分钟前` : '刚刚';
  return `<time data-zh="${chinese}" data-zh-title="${date.toLocaleString('zh-CN', { timeZone: 'UTC' })} UTC" datetime="${date.toISOString()}" title="${date.toUTCString()}">${label}</time>`;
}

function pendingRequests(model: TenantPageModel, root: string): string {
  const pending = model.grants.filter(g => g.status === 'pending');
  const requests = pending.slice(0, 2).map(grant => {
    const site = model.sites.find(s => s.id === grant.siteId);
    return `<article><div class="row"><i class="tile">${icon('mcp')}</i>
      <div class="request-name"><strong>${escapeHtml(grant.clientId)}</strong><small${site ? '' : ' data-zh="网站不可用"'}>${escapeHtml(site?.displayHostname ?? 'Site unavailable')}</small></div>
      ${timestamp(grant.createdAt)}</div><div class="spread">
      <div class="tags">${grant.scopes.map(scope => `<span>${escapeHtml(scope)}</span>`).join('')}</div>
      <a class="review" href="${root}/grants/${encodeURIComponent(grant.id)}" data-zh="审核">Review</a></div></article>`;
  }).join('');
  return `<section class="panel queue"><div class="spread ph"><h2 data-zh="待处理授权 ">Pending requests ${pending.length ? `<b class="count">${String(pending.length)}</b>` : ''}</h2>
    <a href="${root}/grants?status=pending" data-zh="查看全部">View all</a></div>
    ${requests || `<div class="empty" data-zh="新的授权请求会显示在这里。">${icon('circlecheck')}<strong data-zh="暂无待处理请求">All caught up</strong>New authorization requests will appear here.</div>`}</section>`;
}

export function renderOverview(model: TenantPageModel, mapSite?: string): string {
  const root = `/app/tenants/${encodeURIComponent(model.membership.tenantId)}`;
  const recent = model.events.slice(0, 5).map(event =>
    `<tr><td><div class="row" data-zh="${escapeHtml(chineseLabel(event.eventName))}"><i class="tile ${escapeHtml(event.outcome)}">${icon('shield')}</i>${escapeHtml(event.eventName)}</div></td>
      <td data-zh="${escapeHtml(chineseLabel(event.reason))}">${escapeHtml(event.reason)}</td><td>${status(event.outcome)}</td><td>${timestamp(event.occurredAt)}</td></tr>`).join('');
  return page(model, 'overview', 'Overview', 'Workspace security', `
    <div class="spread title"><h1 data-zh="概览">Overview</h1><a class="button" href="#guide" data-zh=" 连接网站">${icon('plus')} Connect site</a></div>
    ${overviewStats(model, root)}
    <div class="dashboard">${connectionMap(model, root, mapSite)}${pendingRequests(model, root)}</div>
    <section class="panel recent"><div class="spread ph"><h2 data-zh="最近活动">Recent activity</h2><a href="${root}/activity" data-zh="查看全部">View all</a></div>
      ${recent ? `<div class="table-wrap"><table><thead><tr><th data-zh="事件">Event</th><th data-zh="原因">Reason</th><th data-zh="结果">Result</th><th data-zh="时间">Time</th></tr></thead><tbody>${recent}</tbody></table></div>`
        : '<div class="empty" data-zh="暂无安全活动记录。">No security events have been recorded.</div>'}</section>`);
}

export function renderSites(model: TenantPageModel, activeOnly = false): string {
  const root = `/app/tenants/${encodeURIComponent(model.membership.tenantId)}/sites`;
  const sites = activeOnly ? model.sites.filter(s => s.status === 'active') : model.sites;
  const rows = sites.map(site => {
    const path = `${root}/${encodeURIComponent(site.id)}`;
    return `<tr><td><div class="row"><i class="tile">${icon('globe')}</i><div><a href="${path}">${escapeHtml(site.displayHostname)}</a>
      <small>${escapeHtml(site.resource)}</small></div></div></td><td>${status(site.status)}</td><td>${escapeHtml(site.protocolVersion)}</td>
      <td>${site.status === 'active' ? actionForm(path + '/disconnect', 'Disconnect site', model.csrfToken) : ''}</td></tr>`;
  }).join('');
  return page(model, 'sites', 'Sites', 'Resource inventory', `
    <div class="spread title"><h1 data-zh="网站管理">Sites</h1><a class="button" href="#guide" data-zh=" 连接网站">${icon('plus')} Connect site</a></div>
    <nav class="tabs" aria-label="Site status" data-zh-aria-label="网站状态"><a href="${root}"${activeOnly ? '' : ' aria-current="page"'} data-zh="全部网站">All sites</a>
      <a href="${root}?status=active"${activeOnly ? ' aria-current="page"' : ''} data-zh="${escapeHtml(sharedCopy.connected[1])}">${escapeHtml(sharedCopy.connected[0])}</a></nav>
    <section class="panel flat">${rows ? `<div class="table-wrap"><table class="site-list"><thead><tr><th data-zh="网站和完整 MCP 资源地址">Site and exact MCP resource</th><th data-zh="状态">Status</th><th data-zh="协议版本">Protocol</th><th data-zh="操作">Action</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<div class="empty"><strong data-zh="尚未连接网站。">No sites connected.</strong><a href="#guide" data-zh="从 WordPress 开始配对">Start pairing from WordPress</a></div>'}</section>`);
}

export function renderGrants(model: TenantPageModel, filter?: 'active' | 'pending'): string {
  const tenantPath = `/app/tenants/${encodeURIComponent(model.membership.tenantId)}`;
  const grants = model.grants.filter(g => !filter || g.status === filter);
  const tabs = (['', 'active', 'pending'] as const).map(value =>
    `<a data-zh="${chineseLabel(value || 'All grants')}" href="${tenantPath}/grants${value ? '?status=' + value : ''}"${(filter ?? '') === value ? ' aria-current="page"' : ''}>${value || 'All grants'}</a>`).join('');
  const rows = grants.map(grant => {
    const site = model.sites.find(s => s.id === grant.siteId);
    return `<tr><td><div class="row"><i class="tile">${icon('mcp')}</i><div>
      <a href="${tenantPath}/grants/${encodeURIComponent(grant.id)}">${escapeHtml(grant.clientId)}</a>
      <small${site ? '' : ' data-zh="网站不可用"'}>${escapeHtml(site?.displayHostname ?? 'Site unavailable')}</small></div></div></td>
      <td><div class="tags">${grant.scopes.map(scope => `<span>${escapeHtml(scope)}</span>`).join('')}</div></td>
      <td>${status(grant.status)}</td><td>${grantRevocationForm(tenantPath, grant, model.csrfToken)}</td></tr>`;
  }).join('');
  return page(model, 'grants', 'Authorizations', 'Authorization ceiling', `<h1 data-zh="授权管理">Authorizations</h1>
    <p class="lede" data-zh="查看各客户端对网站的访问权限。WordPress 会在每次请求时检查本地权限。">Review access for each client and site. WordPress checks local permissions on every request.</p>
    <nav class="tabs" aria-label="Grant status" data-zh-aria-label="授权状态">${tabs}</nav>
    <section class="panel flat">${rows ? `<div class="table-wrap"><table><thead><tr><th data-zh="客户端与网站">Client and site</th><th data-zh="权限范围">Scopes</th><th data-zh="状态">Status</th><th data-zh="操作">Action</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : '<div class="empty" data-zh="请从兼容的 MCP 客户端发起授权。"><strong data-zh="没有匹配的授权。">No matching grants.</strong>Consent begins from a compatible MCP client.</div>'}</section>`);
}

export function renderActivity(model: TenantPageModel): string {
  const rows = model.events.map((event) => `<tr><td data-zh="${escapeHtml(chineseLabel(event.eventName))}">${escapeHtml(event.eventName)}</td><td>${status(event.outcome)}</td><td data-zh="${escapeHtml(chineseLabel(event.reason))}">${escapeHtml(event.reason)}</td><td><code>${escapeHtml(event.correlationId)}</code></td><td>${utcDate(event.occurredAt)}</td></tr>`).join('');
  const activity = model.activity ?? { page: 1, hasNext: false };
  const tenantPath = `/app/tenants/${encodeURIComponent(model.membership.tenantId)}/activity`;
  const query = (pageNumber: number): string => {
    const parameters = new URLSearchParams({ page: String(pageNumber) });
    if (activity.outcome !== undefined) parameters.set('outcome', activity.outcome);
    return `${tenantPath}?${parameters.toString()}`;
  };
  const options = ['', 'success', 'denied', 'error'].map((value) => `<option data-zh="${chineseLabel(value || 'All outcomes')}" value="${value}"${activity.outcome === value ? ' selected' : ''}>${value === '' ? 'All outcomes' : value}</option>`).join('');
  const previous = activity.page > 1 ? `<a class="button" href="${query(activity.page - 1)}" data-zh="上一页">Previous</a>` : '<span></span>';
  const next = activity.hasNext ? `<a class="button" href="${query(activity.page + 1)}" data-zh="下一页">Next</a>` : '<span></span>';
  return page(model, 'activity', 'Security activity', 'Content-free audit', `<h1 data-zh="安全活动">Security activity</h1><p class="lede" data-zh="这里只记录安全检查结果和标识符，不包含 MCP 参数、返回结果、令牌或 WordPress 内容。">This record contains security outcomes and opaque identifiers. It does not contain MCP arguments, results, tokens or WordPress content.</p><form class="filter-bar" method="get" action="${tenantPath}"><label data-zh="处理结果">Outcome<select name="outcome">${options}</select></label><button type="submit" data-zh="应用筛选">Apply filter</button></form><section class="panel flat"><div class="table-wrap">${rows === '' ? '<div class="empty" data-zh="没有符合筛选条件的安全活动。">No security activity matches this view.</div>' : `<table class="activity-list"><thead><tr><th data-zh="事件">Event</th><th data-zh="处理结果">Outcome</th><th data-zh="原因">Reason</th><th data-zh="关联 ID">Correlation</th><th data-zh="时间">Time</th></tr></thead><tbody>${rows}</tbody></table>`}</div><nav class="pager" aria-label="Activity pages" data-zh-aria-label="活动分页">${previous}<span data-zh="第 ${String(activity.page)} 页">Page ${String(activity.page)}</span>${next}</nav></section>`);
}

export function renderSiteDetail(model: TenantPageModel, siteId: string): string {
  const site = model.sites.find((candidate) => candidate.id === siteId);
  if (site === undefined) throw new Error('site_not_found');
  const grants = model.grants.filter((grant) => grant.siteId === site.id);
  const tenantPath = `/app/tenants/${encodeURIComponent(model.membership.tenantId)}`;
  return page(model, 'sites', site.displayHostname, 'Site trust record', `<p><a href="${tenantPath}/sites" data-zh="← 全部网站">&larr; All sites</a></p><h1>${escapeHtml(site.displayHostname)}</h1><p class="lede" data-zh="此工作空间已绑定到指定的 WordPress MCP 资源。更改源站地址后需要重新配对。">This record binds one exact WordPress MCP resource to this workspace. Changing the origin requires a new pairing.</p><div class="grid"><section class="panel span-8"><h2 data-zh="资源详情">Exact resource</h2><dl class="detail-list"><div><dt data-zh="资源地址">Resource</dt><dd><code>${escapeHtml(site.resource)}</code></dd></div><div><dt data-zh="状态">Status</dt><dd>${status(site.status)}</dd></div><div><dt data-zh="协议版本">Protocol</dt><dd>${escapeHtml(site.protocolVersion)}</dd></div><div><dt data-zh="配对时间">Paired</dt><dd>${utcDate(site.createdAt)}</dd></div></dl></section><aside class="panel span-4"><h2 data-zh="有效授权">Active grants</h2><div class="metric">${String(grants.filter((grant) => grant.status === 'active').length)}</div><ul class="workspace-list">${grants.filter(g => g.status === 'active').map(g => `<li><a href="${tenantPath}/grants/${encodeURIComponent(g.id)}">${escapeHtml(g.clientId)}</a></li>`).join('')}</ul></aside><section class="panel span-8"><h2 data-zh="连接管理">Connection controls</h2><p data-zh="断开连接会撤销网站绑定和相关授权，WordPress 内容将保留。">Disconnecting revokes the site relationship and its grants. It does not remove WordPress content.</p>${site.status === 'active' ? actionForm(`${tenantPath}/sites/${encodeURIComponent(site.id)}/disconnect`, 'Disconnect site', model.csrfToken) : '<p class="muted" data-zh="此网站当前未启用。">This site is not active.</p>'}</section></div>`);
}

export function renderGrantDetail(model: TenantPageModel, grantId: string): string {
  const grant = model.grants.find((candidate) => candidate.id === grantId);
  if (grant === undefined) throw new Error('grant_not_found');
  const site = model.sites.find((candidate) => candidate.id === grant.siteId);
  const tenantPath = `/app/tenants/${encodeURIComponent(model.membership.tenantId)}`;
  return page(model, 'grants', 'Grant detail', 'Authorization record', `<p><a href="${tenantPath}/grants" data-zh="← 全部授权">&larr; All grants</a></p><h1 data-zh="客户端授权">Client authorization</h1><p class="lede" data-zh="此授权限定了最大权限范围。每次调用工具时，WordPress 仍会核查本地用户身份、操作权限和对象访问权限。">This grant sets a maximum scope. WordPress still evaluates its local user, capability and object permissions for every tool call.</p><div class="grid"><section class="panel span-8"><h2 data-zh="授权信息">Binding</h2><dl class="detail-list"><div><dt data-zh="客户端">Client</dt><dd><code>${escapeHtml(grant.clientId)}</code></dd></div><div><dt data-zh="网站">Site</dt><dd>${site === undefined ? '<span class="muted" data-zh="不可用">Unavailable</span>' : `<a href="${tenantPath}/sites/${encodeURIComponent(site.id)}">${escapeHtml(site.displayHostname)}</a>`}</dd></div><div><dt data-zh="状态">Status</dt><dd>${status(grant.status)}</dd></div><div><dt data-zh="授权确认版本">Consent version</dt><dd>${escapeHtml(grant.consentVersion)}</dd></div><div><dt data-zh="创建时间">Created</dt><dd>${utcDate(grant.createdAt)}</dd></div></dl></section><aside class="panel span-4"><h2 data-zh="${grant.status === 'pending' ? '请求的权限' : '已批准的权限'}">${grant.status === 'pending' ? 'Requested scopes' : 'Approved scopes'}</h2><ul class="scope-list">${grant.scopes.map((scope) => `<li>${escapeHtml(scope)}</li>`).join('')}</ul></aside><section class="panel span-8"><h2 data-zh="授权管理">Authorization control</h2><p data-zh="${grant.status === 'pending' ? '客户端正在等待授权。请在原授权流程中确认，或在此取消请求。' : '撤销授权将使关联的刷新令牌系列失效，系统会向已配对的网站发送不含内容的撤销通知。'}">${grant.status === 'pending' ? 'This client is waiting for consent. Complete consent in the original authorization flow or cancel this request here.' : 'Revoking this grant invalidates its refresh family and schedules a content-free revocation event for the paired site.'}</p>${grantRevocationForm(tenantPath, grant, model.csrfToken) || '<p class="muted" data-zh="此授权当前未生效。">This grant is not active.</p>'}</section></div>`);
}

export function renderCompatibility(input: Readonly<{ deployment: PublicDeploymentConfig }>): string {
  return renderShell({
    title: 'Compatibility', eyebrow: 'Verified client paths', active: 'compatibility', deployment: input.deployment,
    body: `<h1 data-zh="AI 客户端兼容性">AI client compatibility</h1><p class="lede" data-zh="只有通过实际 OAuth 授权和 MCP 直连测试的客户端才会标为支持。仅凭文档说明无法确认兼容性。">A client appears as supported only after its real OAuth and direct MCP path passes. Documentation claims alone do not establish compatibility.</p><section class="panel flat"><div class="table-wrap"><table class="compatibility-list"><thead><tr><th data-zh="客户端">Client</th><th data-zh="版本">Version</th><th data-zh="注册方式">Registration path</th><th data-zh="结果">Result</th></tr></thead><tbody><tr><td>Codex</td><td><code>0.154.0</code></td><td data-zh="预注册客户端，授权码模式 + PKCE S256">Pre-registered Authorization Code + PKCE S256</td><td>${status('success')}</td></tr><tr><td>WorkBuddy / codebuddy</td><td><code>5.5.2 / 2.137.1</code></td><td data-zh="尚未验证符合标准的连接方式">No standards-compliant path verified</td><td>${status('denied')}</td></tr></tbody></table></div><p class="muted" data-zh="兼容性矩阵版本：${escapeHtml(input.deployment.release.compatibilityMatrixVersion)}。新版客户端通过相同的验收测试后才能确认兼容性。">Matrix version: ${escapeHtml(input.deployment.release.compatibilityMatrixVersion)}. Newer client versions remain unverified until the same acceptance suite passes.</p></section>`
  });
}

export function renderReadiness(input: Readonly<{ deployment: PublicDeploymentConfig; report: DeploymentReadinessReport }>): string {
  const checks = input.report.checks.map((check) => `<div class="readiness-item ${check.status}"><strong data-zh="${escapeHtml(chineseLabel(check.label))}">${escapeHtml(check.label)}</strong> ${status(check.status)}<p class="muted" data-zh="${escapeHtml(chineseLabel(check.detail))}">${escapeHtml(check.detail)}</p></div>`).join('');
  return renderShell({
    title: 'Release readiness', eyebrow: 'Fail-closed release gate', active: 'readiness', deployment: input.deployment,
    body: `<h1 data-zh="${input.report.ready ? '发布配置已就绪' : '尚未开放公开发布'}">${input.report.ready ? 'Configuration is release-ready.' : 'Public release stays locked.'}</h1><p class="lede" data-zh="查看各项必需配置是否就绪。此页面不会显示凭据、凭据路径、客户端密钥或密钥材料。">This view reports whether required categories are configured. It never returns secrets, credential paths, client secrets or key material.</p><div class="grid"><section class="panel span-8"><h2 data-zh="就绪检查">Readiness checks</h2><div class="readiness-grid">${checks}</div></section><aside class="panel span-4"><h2 data-zh="候选版本">Candidate</h2><dl class="detail-list"><div><dt data-zh="版本">Version</dt><dd>${escapeHtml(input.deployment.release.version)}</dd></div><div><dt data-zh="修订版本">Revision</dt><dd><code>${escapeHtml(input.deployment.release.revision)}</code></dd></div><div><dt data-zh="签名方式">Signing</dt><dd data-zh="受保护的本地 PKCS#8 密钥">Protected local PKCS#8</dd></div></dl></aside></div>`
  });
}

export function renderAccount(input: Readonly<{
  deployment: PublicDeploymentConfig;
  memberships: readonly TenantMembershipView[];
  csrfToken: string;
}>): string {
  const workspaces = input.memberships.map((membership) => `<li><a href="/app/tenants/${encodeURIComponent(membership.tenantId)}"><strong data-zh="工作空间 ${escapeHtml(membership.tenantId.slice(0, 8))}">Workspace ${escapeHtml(membership.tenantId.slice(0, 8))}</strong><br><span class="muted" data-zh="${escapeHtml(chineseLabel(membership.role))}${membership.isHome ? ' · 默认' : ''}">${escapeHtml(membership.role)}${membership.isHome ? ' &middot; home' : ''}</span></a></li>`).join('');
  return renderShell({
    title: 'Account', eyebrow: 'Account and data', active: 'account', deployment: input.deployment,
    body: `<h1 data-zh="账户设置">Account settings</h1><p class="lede" data-zh="WP-Auto 只保存账户和授权设置，不存储 WordPress 密码、应用程序密码、网站内容或 MCP 请求与响应数据。">WP-Auto stores your account and authorization settings. It does not store your WordPress password, Application Password, content or MCP payloads.</p><div class="grid"><section class="panel span-8"><h2 data-zh="工作空间">Workspaces</h2><ul class="workspace-list">${workspaces}</ul></section><aside class="panel span-4"><h2 data-zh="会话">Session</h2><p data-zh="退出登录将结束当前浏览器会话。">Signing out revokes this browser session.</p>${actionForm('/app/logout', 'Sign out', input.csrfToken, false)}</aside><section class="panel span-8"><h2 data-zh="数据管理">Data controls</h2><p data-zh="系统已支持经验证的数据删除。数据保留、存储地区和法律政策尚未最终确定，暂不接受公开删除申请。">Verified deletion is implemented internally, but public deletion requests remain disabled while retention, residency and legal policies are being finalized.</p><p class="muted" data-zh="此页面未创建任何删除申请。">No request has been created from this page.</p></section></div>`
  });
}
