// Interface language: English (en), Dutch (nl) and Turkish (tr).
//
// Texts are looked up by their English wording, so the code stays readable and a missing translation simply
// shows the English text (nothing is ever blank):
//   t('Export')                                  -> 'Exporteren' (nl)
//   t('{n} of {total} match', { n, total })      '{name}' placeholders are filled from params
// Translations are rows of [English, Dutch, Turkish], so the three can be read side by side. The core's rows are
// in js/core/lang.js; a source keeps its own in js/sources/<key>/lang.js, which calls addTranslationRows(rows) and is
// imported by the source's modules before their texts are used.
//
// What is never translated: raw field and attribute names (CBS, BAG, 3DBAG), filter expressions and formulas,
// saved feature names, place names and licence names, so expressions, exports and shared links work the same in
// every language.
//
// The language comes from ?lang=xx, else the last choice (localStorage), else the browser language, else English.
// Switching reloads the page with the current view as a shared-view link, so nothing is lost (mountLangSwitch).
import CORE_ROWS from './lang.js';

export const LANGS = [
  { code: 'en', label: 'EN', name: 'English', locale: 'en-GB' },
  { code: 'nl', label: 'NL', name: 'Nederlands', locale: 'nl-NL' },
  { code: 'tr', label: 'TR', name: 'Türkçe', locale: 'tr-TR' },
];
const STORE = 'geofig.lang';
const valid = (c) => LANGS.some((l) => l.code === c);
function detect() {
  const q = new URLSearchParams(location.search).get('lang');
  if (valid(q)) return q;
  try { const s = localStorage.getItem(STORE); if (valid(s)) return s; } catch { /* storage blocked */ }
  const n = (navigator.language || 'en').slice(0, 2).toLowerCase();
  return valid(n) ? n : 'en';
}

export const lang = detect();
export const locale = LANGS.find((l) => l.code === lang).locale;
document.documentElement.lang = lang;

const dicts = { en: {}, nl: {}, tr: {} };
export function addTranslations(code, dict) { Object.assign(dicts[code] ||= {}, dict); }
/** rows: [[english, dutch, turkish], …]; an empty translation keeps the English text. */
export function addTranslationRows(rows) {
  for (const [en, nl, tr] of rows) { if (nl) dicts.nl[en] = nl; if (tr) dicts.tr[en] = tr; }
}
addTranslationRows(CORE_ROWS);

export function t(text, params) {
  let s = (lang !== 'en' && dicts[lang]?.[text]) || text;
  if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
  return s;
}

// Translate the static texts of index.html (text nodes and title / placeholder / aria-label attributes) once at start.
export function translateDom(root = document.body) {
  if (lang === 'en') return;
  const d = dicts[lang];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('script, style, code, pre') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const key = n.nodeValue.replace(/\s+/g, ' ').trim();   // whitespace in the HTML source does not matter
    if (key && d[key]) n.nodeValue = `${/^\s/.test(n.nodeValue) ? ' ' : ''}${d[key]}${/\s$/.test(n.nodeValue) ? ' ' : ''}`;
  }
  for (const a of ['title', 'placeholder', 'aria-label', 'alt']) {
    for (const el of root.querySelectorAll(`[${a}]`)) { const v = el.getAttribute(a).trim(); if (d[v]) el.setAttribute(a, d[v]); }
  }
  const title = document.title.trim();
  if (d[title]) document.title = d[title];
}

// EN · NL · TR under the Help button. keepLink(): the current view as a link (share.link), kept across the reload.
export function mountLangSwitch(container, keepLink) {
  if (!container) return;
  container.insertAdjacentHTML('beforeend', `<div class="lang-switch" role="group" aria-label="${t('Language')}">${LANGS.map((l) =>
    `<button type="button" data-lang="${l.code}" lang="${l.code}" title="${l.name}" aria-pressed="${l.code === lang}">${l.label}</button>`).join('')}</div>`);
  container.querySelector('.lang-switch').addEventListener('click', async (e) => {
    const code = e.target.closest('[data-lang]')?.dataset.lang;
    if (!code || code === lang) return;
    try { localStorage.setItem(STORE, code); } catch { /* storage blocked: the ?lang= below still works */ }
    let url = location.href;
    try { url = await keepLink(); } catch { /* no view to keep */ }
    const u = new URL(url, location.href);
    u.searchParams.set('lang', code);
    history.replaceState(null, '', u.href);
    location.reload();
  });
}