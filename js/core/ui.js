// UI shell: takes the elements of index.html and turns them into generic slots that any source can fill.
//
//   ui.left.sources        <section> where the source registry draws one header per source
//   ui.left.block(id, h)   an extra block in the left panel (e.g. "Map")
//   ui.left.adopt(sel)     the original index.html blocks a source may move into its own header (by element id)
//   ui.right.addTab(key, label, el)  a tab in the right panel ("Filter", "Selected", …)
//   ui.legend.section(id)  / ui.distribution.section(id)   a section in the bottom dock cards
//   ui.details             the "Selected" tab: one owner at a time (area, building, …)
//   ui.mapOverlay          top-left column on the map (badges, search)
//   ui.status / ui.progress / ui.toast / ui.modal / ui.tooltip
//   ui.info(text) / ui.setInfo(btn, text)   an (i) icon: explanations stay out of view until hovered, focused or tapped
import { $, esc } from './util.js';
import { t } from './i18n.js';

export function createUI({ bus }) {
  const mapWrap = $('map-wrap');
  const original = {
    yearSwitch: $('year-switch'), yearNote: $('year-note'), indicator: $('indicator'), indicatorNote: $('indicator-note'),
    classify: $('classify'), palette: $('palette'), lock: $('lock'), opacity: $('opacity'),
    legend: $('legend'), stats: $('stats'), hist: $('histogram'), viewCount: $('view-count'),
    detailBlock: $('detail-block'), detail: $('detail'), detailClose: $('detail-close'),
    searchForm: $('search-form'), search: $('search'),
  };

  // ---------------------------------------------------------------- left panel: sources + extra blocks
  const panelHead = document.querySelector('#panel .panel-head');
  panelHead.insertAdjacentHTML('afterend', `<section class="block" id="src-block"><h2>${t('Data sources')}</h2></section>`);
  const sourcesEl = $('src-block');
  let lastBlock = sourcesEl;
  const left = {
    sources: sourcesEl,
    block(id, title) {
      lastBlock.insertAdjacentHTML('afterend', `<section class="block" id="${id}">${title ? `<h2>${title}</h2>` : ''}</section>`);
      lastBlock = $(id);
      return lastBlock;
    },
    original,
  };

  // ---------------------------------------------------------------- map overlays
  mapWrap.insertAdjacentHTML('beforeend', `
    <div id="map-tl"></div>
    <div id="pc6-modal" hidden role="dialog" aria-modal="true"><div class="box"><h3 id="pc6-modal-title"></h3><div id="pc6-modal-body"></div><button id="pc6-modal-ok" type="button">${t('OK')}</button></div></div>
    <div id="pc6-toast" hidden role="status"><span id="pc6-toast-text"></span><button id="pc6-toast-close" type="button" aria-label="${t('Close')}">✕</button></div>
    <button id="rp-open" type="button" hidden>☰ ${t('Filter & details')}</button>`);
  const mapTL = $('map-tl');
  const mapOverlay = {
    badge(id) { mapTL.insertAdjacentHTML('beforeend', `<div class="map-badge" id="${id}"></div>`); return $(id); },
    add(elm) { mapTL.appendChild(elm); return elm; },
  };
  $('zoom-hint')?.remove();
  [$('tooltip'), $('progress')].forEach((x) => { if (x) x.style.zIndex = '6'; });

  const modalEl = $('pc6-modal'), toastEl = $('pc6-toast');
  $('pc6-modal-ok').addEventListener('click', () => { modalEl.hidden = true; });
  $('pc6-toast-close').addEventListener('click', () => { toastEl.hidden = true; });
  function modal(title, html) { $('pc6-modal-title').textContent = title; $('pc6-modal-body').innerHTML = html; modalEl.hidden = false; }
  let toastTimer = null;
  function toast(text) {
    $('pc6-toast-text').textContent = text; toastEl.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.hidden = true; }, 9000);
  }

  // ---------------------------------------------------------------- status line + shared progress bar
  const statusEl = $('status'), progressEl = $('progress'), progressBar = $('progress-bar');
  function status(msg, isErr = false) { statusEl.textContent = msg; statusEl.classList.toggle('err', isErr); }
  status.isError = () => statusEl.classList.contains('err');
  const jobs = new Map();   // key -> { done, total }
  function progress(key, done, total) {
    if (!total || done >= total) jobs.delete(key); else jobs.set(key, { done, total });
    let d = 0, t = 0;
    for (const j of jobs.values()) { d += j.done; t += j.total; }
    progressEl.hidden = !t;
    progressBar.style.width = t ? `${(d / t) * 100}%` : '0';
  }

  // ---------------------------------------------------------------- tooltip
  const tooltipEl = $('tooltip');
  const tooltip = {
    show(html, pos) {
      tooltipEl.innerHTML = html; tooltipEl.hidden = false;
      const W = mapWrap.clientWidth, H = mapWrap.clientHeight;
      let x = pos.x + 14, y = pos.y + 14;
      if (x + 260 > W) x = pos.x - 274;
      if (y + 90 > H) y = pos.y - 104;
      tooltipEl.style.left = `${x}px`; tooltipEl.style.top = `${y}px`;
    },
    hide() { tooltipEl.hidden = true; },
  };

  // ---------------------------------------------------------------- bottom dock: cards with sections
  mapWrap.insertAdjacentHTML('beforeend', '<div id="dock"></div>');
  const dockEl = $('dock');
  function card(id, title) {
    dockEl.insertAdjacentHTML('beforeend', `
      <section class="dock-card" id="dock-${id}">
        <button class="dock-head" type="button" aria-expanded="true"><span class="dock-title">${title} <span class="dock-count"></span></span><span class="chev">▾</span></button>
        <div class="dock-body"></div>
      </section>`);
    const c = $(`dock-${id}`);
    const head = c.querySelector('.dock-head');
    head.addEventListener('click', () => { c.classList.toggle('collapsed'); head.setAttribute('aria-expanded', String(!c.classList.contains('collapsed'))); });
    const body = c.querySelector('.dock-body');
    const sections = new Map();
    return {
      el: c,
      setCount(text) { c.querySelector('.dock-count').textContent = text || ''; },
      // A section per source / layer, sorted by `order` (then creation); separated by a thin line when more
      // than one has content.
      section(sid, order = 100) {
        if (sections.has(sid)) return sections.get(sid);
        const s = document.createElement('div');
        s.className = 'dock-section'; s.dataset.section = sid; s.dataset.order = String(order);
        const after = [...body.children].find((x) => Number(x.dataset.order) > order);
        body.insertBefore(s, after || null); sections.set(sid, s);
        return s;
      },
    };
  }
  const legend = card('legend', t('Legend'));
  const distribution = card('dist', t('Distribution in view'));
  // the original legend / distribution blocks of index.html are no longer used as such
  original.legend.closest('.block')?.remove();
  original.stats.closest('.block')?.remove();

  // ---------------------------------------------------------------- right panel with tabs
  document.body.insertAdjacentHTML('beforeend', `
    <aside id="rpanel" aria-label="${t('Filter and details')}">
      <header class="rp-head"><span>${t('Filter & details')}</span><button id="rp-close" type="button" aria-label="${t('Close panel')}">✕</button></header>
      <div class="seg rp-tabs" role="tablist"></div>
      <div class="rp-tabpanels"></div>
    </aside>`);
  const rpanel = $('rpanel'), tabsEl = rpanel.querySelector('.rp-tabs'), panelsEl = rpanel.querySelector('.rp-tabpanels');
  const tabs = new Map();
  const right = {
    open(open = true) { rpanel.hidden = !open; $('rp-open').hidden = open; },
    // opts.first: put the tab first and make it the active one.
    addTab(key, label, contentEl, opts = {}) {
      tabsEl.insertAdjacentHTML(opts.first ? 'afterbegin' : 'beforeend', `<button type="button" role="tab" data-tab="${key}" aria-checked="false">${label} <span class="tab-badge"></span></button>`);
      if (opts.first) panelsEl.prepend(contentEl); else panelsEl.appendChild(contentEl);
      tabs.set(key, contentEl);
      tabsEl.querySelector(`[data-tab="${key}"]`).addEventListener('click', () => right.show(key));
      if (opts.first || tabs.size === 1) right.show(key); else contentEl.hidden = true;
    },
    show(key) {
      for (const [k, c] of tabs) c.hidden = k !== key;
      tabsEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.tab === key)));
      bus.emit('right:tab', { key });
    },
    badge(key, text) { const b = tabsEl.querySelector(`[data-tab="${key}"] .tab-badge`); if (b) b.textContent = text || ''; },
  };
  $('rp-close').addEventListener('click', () => right.open(false));
  $('rp-open').addEventListener('click', () => right.open(true));

  // ---------------------------------------------------------------- "Selected" tab: one owner at a time
  const det = original.detailBlock;
  det.hidden = false;
  const detTitle = det.querySelector('h2');
  let owner = null, onClose = null;
  const details = {
    get owner() { return owner; },
    /** Take the tab: { owner, title, badge, html, onClose }. Opens the right panel on this tab. */
    show({ owner: o, title, badge, html, onClose: close }, focus = true) {
      const changed = owner !== o;
      owner = o; onClose = close || null;
      detTitle.firstChild.textContent = `${title} `;
      original.detailClose.hidden = false;
      original.detail.innerHTML = html;
      right.badge('detail', badge ? `· ${badge}` : '');
      if (focus) { right.open(true); right.show('detail'); }
      if (changed) bus.emit('selection:changed', { owner: o });
    },
    /** Refresh the content if `o` still owns the tab. */
    update(o, { title, badge, html }) {
      if (owner !== o) return;
      if (title) detTitle.firstChild.textContent = `${title} `;
      if (badge !== undefined) right.badge('detail', badge ? `· ${badge}` : '');
      if (html !== undefined) original.detail.innerHTML = html;
    },
    clear(o) {
      if (o && owner !== o) return;
      const prev = owner;
      owner = null; onClose = null;
      detTitle.firstChild.textContent = `${t('Selected')} `;
      original.detailClose.hidden = true;
      original.detail.innerHTML = `<p class="note" style="margin:0">${t('Click an area or a building on the map to see its figures here.')}</p>`;
      right.badge('detail', '');
      if (prev) bus.emit('selection:changed', { owner: null });
    },
  };
  original.detailClose.addEventListener('click', () => { const fn = onClose; details.clear(); fn?.(); });
  right.addTab('detail', t('Selected'), det);
  details.clear();

  // ---------------------------------------------------------------- info icons
  // Only what is needed stays in view; explanations sit behind an (i) next to the control they explain.
  // ui.info(text) returns the HTML of the icon (hidden when text is empty); ui.setInfo(btn, text) changes its text.
  const info = (text, label = t('More information')) =>
    `<button type="button" class="info-i" aria-label="${esc(label)}" data-tip="${esc(text || '')}"${text ? '' : ' hidden'}>i</button>`;
  function setInfo(btn, text) {
    if (!btn) return;
    btn.dataset.tip = text || '';
    btn.hidden = !text;
    if (btn === tipFor) { if (text) showTip(btn); else hideTip(); }
  }
  const tip = document.createElement('div');
  tip.id = 'info-tip'; tip.className = 'info-tip'; tip.setAttribute('role', 'tooltip'); tip.hidden = true;
  document.body.appendChild(tip);
  let tipFor = null;
  function showTip(btn) {
    if (!btn.dataset.tip) return;
    tip.textContent = btn.dataset.tip;
    tip.hidden = false;
    tipFor?.removeAttribute('aria-describedby');
    tipFor = btn; btn.setAttribute('aria-describedby', 'info-tip');
    const r = btn.getBoundingClientRect(), m = 8, w = tip.offsetWidth, h = tip.offsetHeight;
    const x = Math.min(Math.max(m, r.left + r.width / 2 - w / 2), innerWidth - w - m);
    let y = r.bottom + 6;
    if (y + h > innerHeight - m) y = r.top - h - 6;   // no room below: above the icon
    tip.style.left = `${x}px`; tip.style.top = `${Math.max(m, y)}px`;
  }
  function hideTip() { tip.hidden = true; tipFor?.removeAttribute('aria-describedby'); tipFor = null; }
  const iconOf = (e) => e.target.closest?.('.info-i');
  document.addEventListener('mouseover', (e) => {
    const b = iconOf(e);
    if (b) showTip(b);
    else if (tipFor && !tipFor.isConnected) hideTip();   // its panel was redrawn
  });
  document.addEventListener('mouseout', (e) => { const b = iconOf(e); if (b && b === tipFor && !b.contains(e.relatedTarget) && document.activeElement !== b) hideTip(); });
  document.addEventListener('focusin', (e) => { const b = iconOf(e); if (b) showTip(b); });
  document.addEventListener('focusout', (e) => { if (iconOf(e) === tipFor) hideTip(); });
  // a tap shows it (touch screens); inside a <label> the click must not tick the checkbox
  document.addEventListener('click', (e) => {
    const b = iconOf(e);
    if (!b) { if (tipFor) hideTip(); return; }
    e.preventDefault(); e.stopPropagation(); showTip(b);
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && tipFor) hideTip(); });
  document.addEventListener('scroll', () => { if (tipFor) hideTip(); }, true);

  return { left, right, legend, distribution, details, mapOverlay, mapWrap, status, progress, toast, modal, tooltip, info, setInfo };
}