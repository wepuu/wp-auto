/// <reference lib="dom" />
export {};

// The existing handoff scripts own navigation, submission and their status
// messages. Only observe the public status line, including synchronous errors
// that may have been rendered before this module ran.
type Outcome = 'success' | 'error' | 'notice';
// shared:start
const outcomes = new Map<string, readonly [Outcome, string]>([
  ['Invalid pairing request.', ['error', '配对请求无效。请返回 WordPress 重新发起连接。']],
  ['No pending pairing request.', ['notice', '暂无待处理的配对请求。请从 WordPress 后台发起连接。']],
  ['Pairing completed. You may return to WordPress.', ['success', '网站已连接。你可以返回 WordPress。']],
  ['Pairing failed. Return to WordPress and start again.', ['error', '网站配对失败。请返回 WordPress 重新发起连接。']],
  ['Invalid authorization request.', ['error', '授权请求无效。请返回客户端重新发起请求。']],
  ['No pending authorization request.', ['notice', '暂无待处理的授权请求。请从客户端发起授权。']],
  ['Authorization setup failed.', ['error', '无法准备授权请求。请返回客户端检查连接。']],
  ['Authorization setup failed. You may retry this page.', ['error', '无法准备授权请求。请返回客户端查看授权状态。']],
  ['Invalid consent result.', ['error', '授权结果无效。请返回客户端检查授权状态。']],
  ['No pending consent result.', ['notice', '暂无待确认的授权结果。']],
  ['Consent completion failed.', ['error', '未能完成授权。请返回客户端检查授权状态。']],
  ['Consent completion failed. You may retry this page.', ['error', '未能完成授权。请返回客户端检查授权状态。']],
  ['Consent completed.', ['success', '授权已完成。你可以返回客户端。']],
  ['Consent denied.', ['notice', '已拒绝授权。你可以返回客户端。']],
  ['This sign-in link is invalid or expired.', ['error', '登录链接无效或已过期。请从控制台重新登录。']],
  ['Sign-in could not be completed. Start again from the console.', ['error', '无法完成登录。请从控制台重新登录。']]
]);
// shared:end

function observeStatus(line: HTMLElement, box: HTMLElement): void {
  let english = line.textContent;
  const paint = (): void => {
    const result = outcomes.get(english);
    const pending = english === line.dataset['pending'];
    box.dataset['state'] = pending ? 'pending' : result?.[0] ?? 'notice';
    const chinese = pending ? line.dataset['pendingZh'] : result?.[1];
    const text = document.documentElement.lang === 'zh-CN' && chinese ? chinese : english;
    // Updating just the text node avoids feeding the childList observer back
    // into itself. The protocol scripts replace the whole line via textContent.
    if (line.firstChild instanceof Text) line.firstChild.data = text;
  };
  new MutationObserver(() => {
    english = line.textContent;
    paint();
  }).observe(line, { childList: true });
  document.addEventListener('wp-auto:language', paint);
  paint();
}

const line = document.querySelector<HTMLElement>('#status');
const box = document.querySelector<HTMLElement>('.flow-status');
if (line && box) observeStatus(line, box);
