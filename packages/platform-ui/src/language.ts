/// <reference lib="dom" />
export {};

const preference = 'wp-auto.console.language';
type Locale = 'en' | 'zh-CN';
let current: Locale = 'en';
try {
  if (localStorage.getItem(preference) === 'zh-CN') current = 'zh-CN';
} catch {
  // With storage blocked, keep the selection for this document only.
}

// Only explicitly marked UI strings participate. Keep the original DOM, form
// controls, workspace identifiers and authorization values intact.
function bindMessages(): ((chinese: boolean) => void)[] {
  const bindings: ((chinese: boolean) => void)[] = [];
  document.querySelectorAll('[data-zh]').forEach(element => {
    const text = Array.from(element.childNodes).find(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
    const translated = element.getAttribute('data-zh');
    if (!text || !translated) return;
    const original = text.textContent ?? '';
    bindings.push(chinese => { text.textContent = chinese ? translated : original; });
  });
  for (const attribute of ['title', 'aria-label', 'placeholder', 'alt']) {
    const key = 'data-zh-' + attribute;
    document.querySelectorAll('[' + key + ']').forEach(element => {
      const original = element.getAttribute(attribute);
      const translated = element.getAttribute(key);
      if (original && translated) {
        bindings.push(chinese => { element.setAttribute(attribute, chinese ? translated : original); });
      }
    });
  }
  return bindings;
}

function initializeLanguage(): void {
  const trigger = document.querySelector<HTMLButtonElement>('#localeButton');
  const menu = document.querySelector<HTMLElement>('#language-menu');
  if (!trigger || !menu) return;
  const choices = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
  const bindings = bindMessages();

  const retry = document.querySelector<HTMLButtonElement>('button[data-retry-after]');
  let seconds = Number(retry?.dataset['retryAfter'] ?? 0);
  function renderRetry(): void {
    if (!retry) return;
    retry.disabled = seconds > 0;
    retry.textContent = current === 'zh-CN'
      ? (seconds > 0 ? String(seconds) + ' 秒后重新发送' : '重新发送验证码')
      : (seconds > 0 ? 'Resend code in ' + String(seconds) + 's' : 'Resend code');
  }
  if (retry && seconds > 0) {
    const timer = window.setInterval(() => {
      seconds -= 1;
      renderRetry();
      if (seconds <= 0) window.clearInterval(timer);
    }, 1000);
  }

  function apply(locale: Locale): void {
    current = locale;
    const chinese = locale === 'zh-CN';
    document.documentElement.lang = locale;
    for (const update of bindings) update(chinese);
    for (const item of choices) item.setAttribute('aria-checked', String(item.value === locale));
    renderRetry();
    document.dispatchEvent(new Event('wp-auto:language'));
  }
  function close(restoreFocus: boolean): void {
    if (!menu) return;
    menu.hidden = true;
    trigger?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger?.focus({ preventScroll: true });
  }
  function open(): void {
    if (!menu) return;
    menu.hidden = false;
    trigger?.setAttribute('aria-expanded', 'true');
    choices.find(item => item.value === current)?.focus({ preventScroll: true });
  }
  trigger.onclick = () => { if (menu.hidden) open(); else close(true); };
  trigger.onkeydown = event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      open();
    }
  };
  for (const item of choices) {
    item.onclick = () => {
      const locale = item.value === 'zh-CN' ? 'zh-CN' : 'en';
      apply(locale);
      try { localStorage.setItem(preference, locale); } catch { /* Page-only preference. */ }
      close(true);
    };
  }
  menu.onkeydown = event => {
    if (event.key === 'Tab' || event.key === 'Escape') {
      if (event.key === 'Escape') event.preventDefault();
      event.stopPropagation();
      close(true);
      return;
    }
    const index = choices.findIndex(item => item === document.activeElement);
    const count = choices.length;
    const next = { ArrowDown: (index + 1) % count, ArrowUp: (index + count - 1) % count, Home: 0, End: count - 1 };
    if (Object.hasOwn(next, event.key)) {
      event.preventDefault();
      choices[next[event.key as keyof typeof next]]?.focus();
    }
  };
  const dismiss = (event: Event): void => {
    if (!menu.hidden && event.target instanceof Node && !menu.contains(event.target) && !trigger.contains(event.target)) close(false);
  };
  document.addEventListener('click', dismiss);
  document.addEventListener('focusin', dismiss);
  apply(current);
  trigger.hidden = false;
}

// Include search shortcuts created by the console module.
document.addEventListener('DOMContentLoaded', initializeLanguage, { once: true });
