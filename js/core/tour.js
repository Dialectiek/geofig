import { t } from './i18n.js';
// Guided tour: highlights one part of the interface at a time and explains it in a small card next to it.
// Starts only when the user clicks "Help" (top right of the left panel). ← / → or the buttons move, Esc ends it.
// On a first visit a small hint next to Help says "New here? Take a 2-minute tour"; it goes away for good once it
// is clicked, closed, or the user starts using the map (localStorage).

const HINT_SEEN = 'geofig.tourHint.v1';
//
// Steps are added by core (here) and by sources (e.g. CBS adds its settings and Features):
//   tour.addStep({ order, target?, title, text, before?() })
//     target: CSS selector of the part to highlight (none = a card in the middle of the screen)
//     text:   HTML (short: 1–3 sentences); title and text are written in English and translated when shown (t())
//     before(): prepares the interface (open a panel, a tab); may return a function that undoes it
// While the tour runs, the rest of the page cannot be clicked; afterwards the right panel is as it was.

export function createTour({ ui }) {
  const steps = [];
  let i = -1, undo = null, saved = null;

  // ---------------------------------------------------------------- elements
  const blocker = document.createElement('div');
  blocker.className = 'tour-blocker'; blocker.hidden = true;
  const hole = document.createElement('div');
  hole.className = 'tour-hole'; hole.hidden = true;
  const card = document.createElement('div');
  card.className = 'tour-card'; card.hidden = true;
  card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-labelledby', 'tour-title');
  card.tabIndex = -1;
  document.body.append(blocker, hole, card);

  // "Help" button, top right of the left panel (next to the logo)
  const head = document.querySelector('.panel-head');
  head?.insertAdjacentHTML('afterbegin', `
    <button type="button" class="help-btn" id="tour-start" title="${t('Take a short tour of Geofig')}"><span class="help-q" aria-hidden="true">?</span>${t('Help')}</button>`);
  document.getElementById('tour-start')?.addEventListener('click', () => start());

  // first-visit hint under the Help button
  let seen = true;
  try { seen = localStorage.getItem(HINT_SEEN) === '1'; } catch { /* storage blocked: no hint */ }
  let hint = null;
  function hideHint() {
    if (!hint) return;
    hint.remove(); hint = null;
    try { localStorage.setItem(HINT_SEEN, '1'); } catch { /* ignore */ }
    document.removeEventListener('pointerdown', onUse, true);
  }
  function onUse(e) { if (!e.target.closest('.tour-hint, #tour-start')) hideHint(); }   // using anything else = no hint needed
  if (!seen && head) {
    head.insertAdjacentHTML('beforeend', `
      <div class="tour-hint" role="note">
        <button type="button" class="tour-hint-go">${t('New here? Take a 2-minute tour')}</button>
        <button type="button" class="tour-hint-x" aria-label="${t('Close this hint')}">✕</button>
      </div>`);
    hint = head.querySelector('.tour-hint');
    hint.querySelector('.tour-hint-go').addEventListener('click', () => start());
    hint.querySelector('.tour-hint-x').addEventListener('click', hideHint);
    setTimeout(() => document.addEventListener('pointerdown', onUse, true), 0);
  }

  // ---------------------------------------------------------------- core steps (sources add their own)
  const rightTab = (key) => () => { ui.right.open(true); ui.right.show(key); };
  const coreSteps = [
    { order: 10, title: 'Welcome to Geofig',
      text: 'Geofig shows official open data of the Netherlands on a 3D map: statistics per postcode from <b>CBS</b> and every building from <b>BAG</b> and <b>3DBAG</b>, taken live from the publishers.<br><br>This tour shows the main parts in a few short steps. Use the buttons or ← →; Esc ends the tour.' },
    { order: 20, target: '#map-wrap', title: 'The map',
      text: '<b>Drag</b> to move, <b>scroll</b> to zoom, and hold <b>Ctrl</b> while dragging (or use the middle mouse button) to tilt and turn. Hover an area to see its value; click it for all its figures. Zoom in close and the buildings appear in 3D.' },
    { order: 30, target: '#search-form', title: 'Search',
      text: 'Type a postcode (such as 1012 or 1012AB), a place or a municipality and press Enter to fly there.' },
    { order: 40, target: '#src-block', title: 'Data sources',
      text: '<b>CBS</b> gives statistics per postcode, <b>BAG</b> (Kadaster) the buildings and their addresses, <b>3DBAG</b> (TU Delft) the 3D building models. <b>Online</b> means the source can be reached right now. The switch turns a source on or off; click its name to open its settings.' },
    { order: 60, target: '#dock', title: 'Legend & Distribution',
      text: 'The <b>legend</b> shows which colour stands for which values. <b>White</b> areas are suppressed by CBS for privacy (too few residents or homes); <b>grey</b> means “filled in later”: CBS completes recent years over about three years. <b>Distribution in view</b> shows how the values on screen are spread.' },
    { order: 70, target: '#rpanel', before: rightTab('detail'), title: 'Selected',
      text: 'Click an area or a building and its figures appear here, including how it compares with the other areas in view.' },
    { order: 80, target: '#rpanel', before: rightTab('filter'), title: 'Filter',
      text: 'Ask the map a question. In the <b>Builder</b>, add a feature range and drag its handles (<b>%</b> = percentile of the areas loaded, <b>123</b> = actual values) and combine ranges with AND / OR. Or type an <b>Expression</b> (names are suggested as you type), or start from an <b>example question</b>. Areas that do not match are dimmed or hidden.' },
    { order: 100, target: '#rpanel', before: rightTab('export'), title: 'Export & Share',
      text: 'Download the map as a <b>figure</b> (PNG) with title, legend and credits, or the data as a <b>table</b> (GeoJSON or CSV) for the areas in view, a municipality or the whole country. <b>Share this view</b> makes a link or a file that opens exactly what you see: position, data, filter and features.' },
    { order: 110, target: '.panel-head', title: 'Help is close by',
      text: 'An <b>(i)</b> next to a control explains it: hover or tap it. <b>Help</b> (top right) starts this tour again, and the <b>About</b> page tells more about the data and how to cite Geofig. Enjoy exploring!' },
  ];
  coreSteps.forEach(addStep);

  function addStep(step) { steps.push(step); steps.sort((a, b) => a.order - b.order); }

  // ---------------------------------------------------------------- running
  function start() {
    if (i >= 0) return;
    hideHint();
    const rp = document.getElementById('rpanel');
    saved = { rpOpen: rp ? !rp.hidden : false, tab: document.querySelector('.rp-tabs [aria-checked="true"]')?.dataset.tab, focus: document.activeElement };
    blocker.hidden = false; card.hidden = false;
    go(0);
  }
  function end() {
    if (i < 0) return;
    undo?.(); undo = null;
    i = -1;
    blocker.hidden = true; hole.hidden = true; card.hidden = true;
    if (saved) { if (saved.tab) ui.right.show(saved.tab); ui.right.open(saved.rpOpen); saved.focus?.focus?.(); }
  }
  function go(n) {
    if (n < 0 || n >= steps.length) { end(); return; }
    undo?.(); undo = null;
    i = n;
    const s = steps[i];
    const r = s.before?.();
    if (typeof r === 'function') undo = r;
    const last = i === steps.length - 1;
    card.innerHTML = `
      <div class="tour-top"><span class="tour-count">${t('Step {n} of {total}', { n: i + 1, total: steps.length })}</span>
        <button type="button" class="tour-x" data-t="end" aria-label="${t('End the tour')}">✕</button></div>
      <h3 id="tour-title">${t(s.title)}</h3>
      <div class="tour-text">${t(s.text)}</div>
      <div class="tour-nav">
        <button type="button" data-t="end" class="tour-skip">${last ? t('Close') : t('Skip tour')}</button>
        <span>${i > 0 ? `<button type="button" data-t="back">${t('Back')}</button>` : ''}
        <button type="button" data-t="next" class="tour-next">${last ? t('Finish') : t('Next')}</button></span>
      </div>`;
    // let the interface settle (panels opening) before measuring
    requestAnimationFrame(() => requestAnimationFrame(() => { place(); card.querySelector('.tour-next')?.focus(); }));
  }
  function place() {
    if (i < 0) return;
    const s = steps[i], el = s.target ? document.querySelector(s.target) : null;
    const m = 12, vw = innerWidth, vh = innerHeight;
    card.style.visibility = 'hidden'; card.style.left = '0px'; card.style.top = '0px';
    const cw = card.offsetWidth, ch = card.offsetHeight;
    if (!el || !el.getClientRects().length) {   // no target (or not shown): card in the middle, whole page dimmed
      hole.hidden = false;
      Object.assign(hole.style, { left: `${vw / 2}px`, top: `${vh / 2}px`, width: '0px', height: '0px' });
      card.style.left = `${(vw - cw) / 2}px`; card.style.top = `${Math.max(m, (vh - ch) / 2)}px`;
      card.style.visibility = '';
      return;
    }
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect(), pad = 6;
    const box = { l: Math.max(4, r.left - pad), t: Math.max(4, r.top - pad), r: Math.min(vw - 4, r.right + pad), b: Math.min(vh - 4, r.bottom + pad) };
    hole.hidden = false;
    Object.assign(hole.style, { left: `${box.l}px`, top: `${box.t}px`, width: `${box.r - box.l}px`, height: `${box.b - box.t}px` });
    // beside the highlighted part where there is room: right, left, below, above; otherwise inside it, at the top
    const clampY = (y) => Math.min(Math.max(m, y), vh - ch - m), clampX = (x) => Math.min(Math.max(m, x), vw - cw - m);
    let x, y;
    if (vw - box.r >= cw + 2 * m) { x = box.r + m; y = clampY(box.t); }
    else if (box.l >= cw + 2 * m) { x = box.l - cw - m; y = clampY(box.t); }
    else if (vh - box.b >= ch + 2 * m) { x = clampX(box.l); y = box.b + m; }
    else if (box.t >= ch + 2 * m) { x = clampX(box.l); y = box.t - ch - m; }
    else { x = clampX(box.l + (box.r - box.l - cw) / 2); y = clampY(box.t + 2 * m); }
    card.style.left = `${x}px`; card.style.top = `${y}px`;
    card.style.visibility = '';
  }

  card.addEventListener('click', (e) => {
    const t = e.target.closest('[data-t]')?.dataset.t;
    if (t === 'next') go(i + 1); else if (t === 'back') go(i - 1); else if (t === 'end') end();
  });
  document.addEventListener('keydown', (e) => {
    if (i < 0) return;
    if (e.key === 'Escape') { e.preventDefault(); end(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(i + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(i - 1); }
    else if (e.key === 'Tab') {   // keep keyboard focus inside the card
      const f = [...card.querySelectorAll('button')];
      if (!f.length) return;
      const k = f.indexOf(document.activeElement);
      if (e.shiftKey && k <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && k === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  }, true);
  addEventListener('resize', () => place());

  return { addStep, start, end };
}