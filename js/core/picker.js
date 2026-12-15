// Searchable picker shown in place of a <select>: each option shows its raw name with a short description underneath
// (same look as the autocomplete), grouped like the select's <optgroup>s, with a search box on top.
// The <select> stays in the page (hidden) as the source of truth: code keeps reading select.value and listening to
// its 'change' event, and the picker follows any change to its options (MutationObserver).
//
//   attachPicker(select, { describe(option) -> { k, d }, label? }) -> { refresh(), close() }
//     describe: the raw name (k, monospace) and description (d) of an <option>
import { esc } from './util.js';
import { t } from './i18n.js';

let openPicker = null;   // only one open at a time

export function attachPicker(select, { describe, label = t('Choose') }) {
  const wrap = document.createElement('div');
  wrap.className = 'pk';
  select.after(wrap);
  select.hidden = true;
  wrap.innerHTML = `
    <button type="button" class="pk-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(label)}"></button>
    <div class="pk-pop" hidden>
      <input type="search" class="pk-find" placeholder="${t('Search a field or description')}" aria-label="${t('Search')}" autocomplete="off" spellcheck="false">
      <ul class="pk-list" role="listbox" aria-label="${esc(label)}"></ul>
    </div>`;
  const btn = wrap.querySelector('.pk-btn'), pop = wrap.querySelector('.pk-pop');
  const find = wrap.querySelector('.pk-find'), list = wrap.querySelector('.pk-list');
  const item = (o) => describe(o) || { k: o.value, d: o.textContent };
  const nameHtml = ({ k, d }) => `<span class="k">${esc(k)}</span>${d ? `<span class="d">${esc(d)}</span>` : ''}`;

  function refresh() {
    const o = select.selectedOptions[0];
    btn.innerHTML = `<span class="vn">${o ? nameHtml(item(o)) : '<span class="d">…</span>'}</span><i class="pk-chev" aria-hidden="true">▾</i>`;
    if (!pop.hidden) renderList();
  }
  let shown = [], active = 0;
  function renderList() {
    const q = find.value.trim().toLowerCase();
    shown = [];
    let html = '';
    const groups = select.querySelectorAll('optgroup').length ? [...select.querySelectorAll('optgroup')] : [select];
    for (const g of groups) {
      const opts = [...g.querySelectorAll('option')].map((o) => ({ o, ...item(o) }))
        .filter((x) => !q || x.k.toLowerCase().includes(q) || (x.d || '').toLowerCase().includes(q));
      if (!opts.length) continue;
      if (g !== select) html += `<li class="pk-grp" role="presentation">${esc(g.label)}</li>`;
      for (const x of opts) {
        const i = shown.push(x) - 1;
        html += `<li role="option" class="pk-it" data-i="${i}" aria-selected="${x.o.selected}">${nameHtml(x)}</li>`;
      }
    }
    list.innerHTML = html || `<li class="pk-none" role="presentation">${t('Nothing found')}</li>`;
    active = Math.max(0, shown.findIndex((x) => x.o.selected));
    mark();
  }
  function mark() {
    list.querySelectorAll('.pk-it').forEach((li) => li.classList.toggle('on', Number(li.dataset.i) === active));
    list.querySelector('.pk-it.on')?.scrollIntoView({ block: 'nearest' });
  }
  // the list floats above everything (fixed), under the button, or above it when there is no room below
  function place() {
    const r = btn.getBoundingClientRect(), m = 8, below = innerHeight - r.bottom - m, above = r.top - m;
    const up = below < 260 && above > below;
    pop.style.left = `${r.left}px`; pop.style.width = `${r.width}px`;
    pop.style.top = up ? '' : `${r.bottom + 3}px`;
    pop.style.bottom = up ? `${innerHeight - r.top + 3}px` : '';
    list.style.maxHeight = `${Math.max(140, Math.min(360, (up ? above : below) - 50))}px`;
  }
  function open() {
    if (openPicker && openPicker !== api) openPicker.close();
    refresh();
    openPicker = api;
    pop.hidden = false; btn.setAttribute('aria-expanded', 'true');
    place();
    find.value = ''; renderList(); find.focus();
  }
  function close() {
    if (pop.hidden) return;
    pop.hidden = true; btn.setAttribute('aria-expanded', 'false');
    if (openPicker === api) openPicker = null;
  }
  function choose(i) {
    const x = shown[i]; if (!x) return;
    close(); btn.focus();
    if (select.value === x.o.value) return;
    select.value = x.o.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    refresh();
  }

  btn.addEventListener('click', () => (pop.hidden ? open() : close()));
  find.addEventListener('input', renderList);
  find.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (shown.length) { active = (active + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; mark(); }
    } else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); }
  });
  list.addEventListener('mousedown', (e) => { const li = e.target.closest('.pk-it'); if (li) { e.preventDefault(); choose(Number(li.dataset.i)); } });
  document.addEventListener('pointerdown', (e) => { if (!wrap.contains(e.target)) close(); }, true);
  document.addEventListener('scroll', (e) => { if (!pop.hidden && !pop.contains(e.target)) close(); }, true);   // the panel moved
  addEventListener('resize', () => { if (!pop.hidden) place(); });
  // follow the select: options rebuilt, or value set by code
  new MutationObserver(refresh).observe(select, { childList: true, subtree: true, attributes: true });
  select.addEventListener('change', refresh);

  const api = { refresh, close };
  refresh();
  return api;
}