// Autocomplete for a text box with names in it (the Filter tab's Expression editor, the feature formula editor).
// Suggests names while typing: ↑ ↓ to move, Enter or Tab to accept, Esc to close, click to pick.
//
//   attachAutocomplete(input, { items, years?, onAccept? }) -> { hide() }
//     items(): [{ k, d }]        names to suggest (k) with a short description (d); searched by start, then anywhere
//     years?(): [{ y, d }]       when given, typing "name[" suggests these years, e.g. { y: 2020, d: 'published' }
//     onAccept?()                called after a suggestion is inserted (e.g. to re-check the text)
// The suggestion list is a <ul class="fx-ac"> in the input's .fx-wrap parent (both are created when missing).
import { esc } from './util.js';

const WORD = /[A-Za-z0-9_]/;

export function attachAutocomplete(input, { items, years = null, onAccept = null }) {
  let wrap = input.parentElement;
  if (!wrap.classList.contains('fx-wrap')) {
    wrap = document.createElement('div');
    wrap.className = 'fx-wrap';
    input.before(wrap);
    wrap.appendChild(input);
  }
  let list = wrap.querySelector('.fx-ac');
  if (!list) {
    list = document.createElement('ul');
    list.className = 'fx-ac'; list.hidden = true; list.setAttribute('role', 'listbox');
    wrap.appendChild(list);
  }

  // What is being typed at the caret: a name (kind 'name') or the year inside "name[…" (kind 'year').
  function tokenAtCaret() {
    const v = input.value, c = input.selectionStart;
    const before = v.slice(0, c);
    if (years) {
      const m = /[A-Za-z_][A-Za-z0-9_]*\s*\[\s*(\d{0,4})$/.exec(before);
      if (m) return { kind: 'year', start: c - m[1].length, end: c, text: m[1] };
    }
    let a = c;
    while (a > 0 && WORD.test(v[a - 1])) a--;
    const quotes = (v.slice(0, a).match(/["']/g) || []).length;   // no suggestions inside quoted text / regex
    if (quotes % 2 === 1) return null;
    return { kind: 'name', start: a, end: c, text: v.slice(a, c) };
  }

  let shown = [], index = 0;
  function candidates(tok) {
    if (tok.kind === 'year') {
      return years().filter((x) => String(x.y).startsWith(tok.text)).map((x) => ({ k: `${x.y}]`, d: x.d, year: true }));
    }
    const p = tok.text.toLowerCase(), all = items();
    const starts = all.filter((x) => x.k.toLowerCase().startsWith(p));
    const contains = all.filter((x) => !x.k.toLowerCase().startsWith(p) && (x.k.toLowerCase().includes(p) || x.d.toLowerCase().includes(p)));
    return [...starts, ...contains].slice(0, 12);
  }
  function show() {
    const tok = tokenAtCaret();
    if (!tok || (tok.kind === 'name' && (!tok.text || /^\d/.test(tok.text)))) { hide(); return; }
    shown = candidates(tok);
    if (!shown.length || (shown.length === 1 && shown[0].k === tok.text)) { hide(); return; }
    index = 0;
    list.innerHTML = shown.map((x, i) => `<li role="option" data-i="${i}" aria-selected="${i === 0}"><span class="k">${esc(x.k)}</span><span class="d">${esc(x.d)}</span></li>`).join('');
    list.hidden = false;
  }
  function hide() { list.hidden = true; shown = []; }
  function accept(i) {
    const tok = tokenAtCaret(), item = shown[i];
    if (!tok || !item) return;
    const v = input.value;
    let insert, rest;
    if (item.year) { insert = item.k; rest = v.slice(tok.end).replace(/^\d*\s*\]?/, ''); }   // "2020]" replaces any typed digits and "]"
    else { insert = `${item.k} `; rest = v.slice(tok.end).replace(/^[A-Za-z0-9_]*\s?/, ''); }
    input.value = v.slice(0, tok.start) + insert + rest;
    const caret = tok.start + insert.length;
    input.setSelectionRange(caret, caret);
    input.focus();
    hide();
    onAccept?.();
  }

  input.addEventListener('input', show);
  input.addEventListener('click', show);
  input.addEventListener('blur', () => setTimeout(hide, 150));
  input.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      index = (index + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      list.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === index)));
      list.children[index]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); accept(index); }
    else if (e.key === 'Escape') { e.stopPropagation(); hide(); }
  });
  list.addEventListener('mousedown', (e) => { const li = e.target.closest('li'); if (li) { e.preventDefault(); accept(Number(li.dataset.i)); } });

  return { hide };
}