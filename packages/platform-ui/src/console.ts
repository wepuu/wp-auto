/// <reference lib="dom" />
export {};

function one(selector: string, scope: ParentNode = document): HTMLElement {
  const element = scope.querySelector<HTMLElement>(selector);
  if (!element) throw new Error('console_element_missing');
  return element;
}
const side = one('.side');
const menu = one('.menu');
const collapse = one('.collapse');
const mobile = matchMedia('(max-width:900px)');
const search = one('#search') as HTMLDialogElement;
const field = one('input', search) as HTMLInputElement;
const results = one('.results', search);
const guide = one('#guide');

function showMenu(open: boolean): void {
  document.body.classList.toggle('open', open);
  one('.screen').inert = open;
  menu.setAttribute('aria-expanded', String(open));
  if (open) one('.close-nav').focus();
  else if (mobile.matches) menu.focus();
}
menu.onclick = () => { showMenu(true); };
one('.close-nav').onclick = one('.scrim').onclick = () => { showMenu(false); };
mobile.onchange = () => {
  if (document.body.classList.contains('open')) showMenu(false);
};
collapse.onclick = () => {
  const compact = document.body.classList.toggle('compact');
  collapse.setAttribute('aria-expanded', String(!compact));
  updateCollapseLabel();
};

function updateCollapseLabel(): void {
  const compact = document.body.classList.contains('compact');
  const chinese = document.documentElement.lang === 'zh-CN';
  collapse.setAttribute('aria-label', compact
    ? (chinese ? '展开导航' : 'Expand navigation')
    : (chinese ? '收起导航' : 'Collapse navigation'));
}
document.addEventListener('wp-auto:language', updateCollapseLabel);

function syncGuide() {
  const open = location.hash === '#guide';
  if (open && document.body.classList.contains('open')) showMenu(false);
  side.inert = open;
  one('.screen').inert = open;
  if (open) one('a', guide).focus();
}
addEventListener('hashchange', syncGuide);
syncGuide();

const pages = Array.from(side.querySelectorAll<HTMLAnchorElement>('nav a')).map(link => {
  const item = document.createElement('a');
  item.href = link.href;
  item.textContent = link.getAttribute('aria-label');
  item.setAttribute('data-zh', link.getAttribute('data-zh-aria-label') ?? '');
  return item;
});
results.prepend(...pages);
function filterResults() {
  const query = field.value.trim().toLowerCase();
  results.querySelectorAll('a').forEach(item => { item.hidden = !item.textContent.toLowerCase().includes(query); });
  one('[role=status]', search).hidden = Boolean(results.querySelector('a:not([hidden])'));
}
function openSearch() {
  field.value = '';
  filterResults();
  search.showModal();
  field.focus();
}
one('.quick').onclick = openSearch;
field.oninput = filterResults;
field.onkeydown = event => {
  if (event.key === 'Enter') results.querySelector<HTMLAnchorElement>('a:not([hidden])')?.click();
};
const picker = document.querySelector<HTMLDetailsElement>('.map details');
document.addEventListener('click', event => {
  if (picker && event.target instanceof Node && !picker.contains(event.target)) picker.open = false;
});
document.addEventListener('keydown', event => {
  if (search.open) return;
  if (event.key === 'Escape') {
    if (location.hash === '#guide') location.hash = 'main';
    else if (document.body.classList.contains('open')) showMenu(false);
    else if (picker?.open) {
      picker.open = false;
      one('summary', picker).focus();
    }
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !one('.screen').inert) {
    event.preventDefault();
    openSearch();
  }
});
