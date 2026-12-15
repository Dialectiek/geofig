// CBS source: PC6 / PC4 statistics from the PDOK OGC API, drawn as coloured (optionally extruded) areas.
//
// Plugs into the core through the generic slots only:
//   source header      year switch, indicator, spectrum & display settings (moved from index.html)
//   ui.legend          section 'cbs'          ui.distribution   section 'cbs' (+ card count)
//   ui.details         owner 'cbs'            ui.mapOverlay     level badge
//   filter             target 'cbs'           view.addPicker    areas (priority 0)
//   exporter           'cbs' (Export tab)
//   store 'year'       the reference year for other layers (building year cut-off)
import { CONFIG } from '../../core/config.js';
import { NUM_FMT, debounce, esc, fmtShort } from '../../core/util.js';
import { attachAutocomplete } from '../../core/autocomplete.js';
import { PALETTES, PALETTE_LABELS, buildScale, recolorScale, scaleLegendRows } from '../../core/palettes.js';
import { featureMeta, polygonsOf, bboxIntersects } from '../../core/geo.js';
import { CBS, STATUS, PENDING_BW, createLevels, levelForHeight } from './config.js';
import { createYears } from './years.js';
import { codeStatus, INDICATORS, I, RAW_GROUP, SKIP_RAW, indicatorByKey, raw, describeIndicator } from './indicators.js';
import { attachPicker } from '../../core/picker.js';
import { describeField } from './fields.js';
import { createFeatures } from './features.js';
import { createAreaPrimitives } from './areas.js';
import { legendHtml, distributionHtml, detailHtml, describe } from './panels.js';
import { createCbsExporter } from './export.js';
import './lang.js';
import { t as tx } from '../../core/i18n.js';   // `t` is a tile in this file

export function createCbsSource({ Cesium, store, bus, ui, net, sources, view, filter, exporter, figure, share, tour }) {
  const LEVELS = createLevels();
  const years = createYears({ net, api: LEVELS.pc6.api });
  const S = {
    year: CBS.DEFAULT_YEAR, indicator: CBS.DEFAULT_INDICATOR, level: 'pc6',
    classify: 'quantile', palette: CBS.DEFAULT_PALETTE, reverse: false, opacity: 0.85, lock: false,
    view: 'flat', maxHeight: CBS.MAX_HEIGHT,
    queue: [], active: 0, total: 0, done: 0, ready: false,
    rawFields: null, selected: null, notified: new Set(), inViewVals: [],
  };
  const L = () => LEVELS[S.level];
  const on = () => sources.isEnabled('cbs');
  const legendEl = ui.legend.section('cbs', 10);
  const distEl = ui.distribution.section('cbs', 10);
  const el = {};
  let badge = null;

  // ---------------------------------------------------------------- values
  const palette = () => (S.reverse ? PALETTES[S.palette].slice().reverse() : PALETTES[S.palette]);
  const statusCss = (s) => (s === 'pending' && S.palette === 'gray' ? PENDING_BW : (STATUS[s] || STATUS.pending).css);
  const indicatorFor = (key) => indicatorByKey.get(key) || I(RAW_GROUP, key, key);
  const currentIndicator = () => indicatorFor(S.indicator);
  // Saved features (features.js): a field or indicator of area f, for the map's year or another loaded year.
  function valueOf(f, name, year, props) {
    if (year != null && f._years) return f._years.get(year)?.get(f.id)?.get(name) || { s: 'discontinued' };   // export: fetched there
    const p = year == null ? props : LEVELS[f.level]?.data.get(year)?.get(f.id)?.properties;
    if (!p) return { s: 'discontinued' };   // that year is not loaded (yet), or the postcode did not exist then
    const ind = indicatorByKey.get(name);
    return ind ? ind.compute(p, f) : raw(name)(p);
  }
  const features = createFeatures({ valueOf });
  // Values of the given names for one area of another year (the export fetches municipality / NL years itself).
  const snapshot = (f, names) => new Map(names.map((n) => [n, valueOf({ ...f, _areaKm2: f.geometry ? featureMeta(f.geometry).areaKm2 : undefined }, n, null, f.properties)]));
  function evaluate(f, ind, levelKey) {
    if (years.isPending(S.year)) return { s: 'pending' };
    if (ind.levels && !ind.levels.includes(levelKey)) return { s: 'discontinued' };
    return ind.compute(f.properties, f);
  }
  const currentStore = () => L().data.get(years.dataYearFor(S.year)) || new Map();
  const filterOn = () => filter.isOn('cbs');
  const passes = (level, id) => !level.pass || level.pass.get(id) !== false;

  // ---------------------------------------------------------------- colours + heights (used by areas.js)
  const colorCache = new Map();
  function cesiumColor(css, alpha) {
    const k = `${css}|${alpha}`;
    let c = colorCache.get(k);
    if (!c) { c = css ? Cesium.Color.fromCssColorString(css).withAlpha(alpha) : new Cesium.Color(0, 0, 0, 0); colorCache.set(k, c); }
    return c;
  }
  const valueCss = (level, r) => (r && r.s === 'ok' && level.scale?.color ? level.scale.color(r.v) : statusCss(r?.s || 'pending'));
  const style = {
    view: () => S.view,
    fill(level, id) {
      const r = level.evals.get(id) || { s: 'pending' };
      const css = valueCss(level, r);
      if (!passes(level, id)) return filter.mode('cbs') === 'hide' || !css ? cesiumColor(null, 0) : cesiumColor(css, 0.3);
      if (!css) return cesiumColor(null, 0);
      if (r.s !== 'ok') return cesiumColor(css, 1);                       // white/gray always opaque
      return cesiumColor(css, S.view === 'bars' ? 0.28 : S.opacity);      // under bars the polygon is a faint base
    },
    // Light outline on coloured areas, mid-gray on white/gray/empty ones: same-colour neighbours stay distinct.
    outline(level, id) {
      if (!passes(level, id)) return filter.mode('cbs') === 'hide' ? cesiumColor(null, 0) : cesiumColor('#6f6f6f', 0.5);
      const r = level.evals.get(id);
      return r && r.s === 'ok' && S.view !== 'bars' ? cesiumColor('#ffffff', 0.9) : cesiumColor('#6f6f6f', 0.85);
    },
    bar: (level, id) => cesiumColor(valueCss(level, level.evals.get(id)), 1),
    height(level, id) {
      const r = level.evals.get(id);
      const base = 3 * level.heightFactor;
      if (!r || r.s !== 'ok' || !level.scale?.norm) return base;
      return base + level.scale.norm(r.v) * S.maxHeight * level.heightFactor;
    },
    raised: (level, id) => level.evals.get(id)?.s === 'ok' && passes(level, id),
    geomKey: (level) => `${S.view}|${S.maxHeight}|${S.view === 'flat' ? '' : `${S.year}|${S.indicator}|${level.scale?.sig}|${filter.signature('cbs')}`}`,
  };
  const prims = createAreaPrimitives({ Cesium, view, style });
  const isVisible = (entry) => on() && entry.level.key === S.level && entry.dy === years.dataYearFor(S.year);

  // ---------------------------------------------------------------- level + tile loading
  function updateLevel() {
    const prev = S.level;
    S.level = levelForHeight(S.level, view.cameraHeight());
    if (badge) {
      badge.hidden = !on();
      badge.textContent = S.level === 'pc6' ? tx('Showing PC6 · zoom out for PC4 averages') : tx('Showing PC4 (CBS figures per 4-digit postcode) · zoom in for PC6');
    }
    return prev !== S.level;
  }
  function tilesInView(level, a) {
    const x0 = Math.floor(a.west / level.tileX), x1 = Math.floor(a.east / level.tileX);
    const y0 = Math.floor(a.south / level.tileY), y1 = Math.floor(a.north / level.tileY);
    const out = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([x, y]);
    const cx = a.center.lon / level.tileX, cy = a.center.lat / level.tileY;
    out.sort((p, q) => Math.hypot(p[0] + 0.5 - cx, p[1] + 0.5 - cy) - Math.hypot(q[0] + 0.5 - cx, q[1] + 0.5 - cy));
    return out.slice(0, level.maxTiles);
  }
  const areaOf = (level) => view.viewArea(level.minRadiusKm, level.maxRadiusKm);
  function clearQueue() { for (const t of S.queue) t.level.tiles.delete(t.key); S.queue = []; }
  function scheduleLoad() {
    if (!S.ready) return;   // wait until the year filter is known, or tiles would be cached without it
    clearQueue();
    if (!on()) { updateProgress(); return; }
    const level = L();
    const a = areaOf(level);
    if (!a) { updateProgress(); return; }
    const dy = years.dataYearFor(S.year);
    for (const y of [dy, ...features.years().filter((x) => x !== dy)]) {   // + other years saved features use (data only)
      for (const [tx, ty] of tilesInView(level, a)) {
        const key = `${y}|${tx}|${ty}`;
        const st = level.tiles.get(key);
        if (st === 'done' || st === 'loading') continue;
        level.tiles.set(key, 'queued');
        S.queue.push({ level, key, dy: y, tx, ty, extra: y !== dy });
      }
    }
    S.total = S.queue.length + S.active;
    S.done = 0;
    updateProgress();
    pump();
  }
  function pump() {
    while (S.active < CBS.CONCURRENCY && S.queue.length) {
      const t = S.queue.shift();
      S.active++;
      t.level.tiles.set(t.key, 'loading');
      loadTile(t)
        .then((ids) => { t.level.tiles.set(t.key, 'done'); onTileLoaded(t, ids); })
        .catch((e) => {
          t.level.tiles.delete(t.key);
          if (on()) ui.status(tx('CBS request failed ({error}). Move the map to retry. If this repeats, check network/CORS access to api.pdok.nl.', { error: e.message }), true);
        })
        .finally(() => {
          S.active--; S.done++; updateProgress(); pump();
          if (S.lock && !L().locked && !S.active && !S.queue.length) scheduleRecompute();   // a waiting lock can take hold now
        });
    }
  }
  async function loadTile({ level, dy, tx, ty }) {
    const bbox = [tx * level.tileX, ty * level.tileY, (tx + 1) * level.tileX, (ty + 1) * level.tileY].map((v) => v.toFixed(5)).join(',');
    if (!level.data.has(dy)) level.data.set(dy, new Map());
    const data = level.data.get(dy);
    const added = [];
    await net.fetchAllPages(`${level.api}?f=json&limit=${CBS.PAGE_LIMIT}&bbox=${bbox}${years.params(dy)}`, 'cbs', (features) => {
      for (const f of features) {
        const p = f.properties || {};
        const id = p[level.idField] != null ? String(p[level.idField]) : null;
        if (Number(p.jaarcode) !== dy || !id || !f.geometry) continue;
        if (data.has(id)) continue;          // already drawn by a neighbouring tile
        const meta = featureMeta(f.geometry);
        data.set(id, { id, level: level.key, geometry: f.geometry, properties: p, _areaKm2: meta.areaKm2, _bbox: meta.bbox, _centroid: meta.centroid });
        added.push(id);
        if (!S.rawFields) addRawFields(p);
      }
    });
    return added;
  }
  function onTileLoaded(t, ids) {
    if (!ids.length) return;
    if (t.extra) { scheduleRecompute(); return; }   // another year for a saved feature: nothing to draw
    t.level.prims.set(t.key, { level: t.level, dy: t.dy, ids, fill: null, fillFlat: null, outline: null, bars: null });
    scheduleRecompute();
  }
  function updateProgress() {
    const busy = S.active > 0 || S.queue.length > 0;
    ui.progress('cbs', busy ? S.done : 0, busy ? S.total : 0);
    if (!on()) return;
    if (busy) ui.status(tx('Loading {level} tiles {done}/{total}…', { level: L().label, done: S.done, total: S.total }));
    else if (!ui.status.isError()) {
      const dy = years.dataYearFor(S.year);
      const n = L().data.get(dy)?.size || 0;
      ui.status(n ? tx(years.isPending(S.year) ? '{n} {level} loaded ({year} boundaries). Click an area for details.' : '{n} {level} loaded ({year}). Click an area for details.', { n: NUM_FMT.format(n), level: L().label, year: dy })
        : tx('Move the camera over NL to load data.'));
    }
  }

  // ---------------------------------------------------------------- recompute: scale, filter, colours, panels
  const scheduleRecompute = debounce(() => recompute(), 120);
  function recompute() {
    const level = L();
    const dy = years.dataYearFor(S.year);
    const data = currentStore();
    const ind = currentIndicator();
    level.evals = new Map();
    const values = [];
    for (const [id, f] of data) {
      const r = evaluate(f, ind, level.key);
      level.evals.set(id, r);
      if (r.s === 'ok' && Number.isFinite(r.v)) values.push(r.v);
    }
    level.pass = null;
    if (filterOn()) {
      level.pass = new Map();
      let n = 0;
      for (const [id, f] of data) { const ok = filter.passes('cbs', f); level.pass.set(id, ok); if (ok) n++; }
      filter.report('cbs', { matched: n, total: data.size });
    } else filter.refresh('cbs');
    // Lock scale: the scale is frozen only once the areas in view have finished loading and it has values, so it
    // never locks an empty or half-loaded scale. It stays locked across years (to compare them) and pans.
    if (S.lock && level.locked) level.scale = level.locked;
    else {
      level.scale = buildScale(values, { colors: palette(), classify: S.classify, domain: ind.domain });
      const loaded = S.ready && !S.active && !S.queue.length && !years.isPending(S.year);
      if (S.lock && loaded && level.scale.type !== 'empty') level.locked = level.scale;
    }
    for (const lv of Object.values(LEVELS)) {
      for (const entry of lv.prims.values()) {
        if (lv === level && entry.dy === dy && on()) {
          if (prims.needsBuild(entry)) prims.build(entry, data);
          else prims.recolorSoon(entry);
        }
        prims.setVisible(entry, isVisible(entry));
      }
    }
    ui.tooltip.hide();
    renderLegend();
    renderPanels();
    highlightSelected();
    updateProgress();
    checkIndicatorPublished(ind, data.size);
    store.set('year', S.year);
    view.requestRender();
  }

  // Toast when the chosen indicator has no values at all for this year in the loaded areas.
  function checkIndicatorPublished(ind, n) {
    if (years.isPending(S.year) || n < 20 || S.active || S.queue.length) return;
    const counts = { ok: 0, secret: 0, pending: 0, discontinued: 0 };
    for (const r of L().evals.values()) counts[r.s]++;
    if (counts.ok > 0) return;
    const key = `${S.year}|${ind.key}|${S.level}`;
    if (S.notified.has(key)) return;
    S.notified.add(key);
    const lbl = L().label;
    if (counts.pending >= n * 0.9) ui.toast(tx('“{name}” for {year} has not been published yet at {level} level (CBS fills it in later).', { name: ind.label, year: S.year, level: lbl }));
    else if (counts.discontinued >= n * 0.9) ui.toast(tx('“{name}” is not published at {level} level.', { name: ind.label, level: lbl }));
    else ui.toast(tx('“{name}” has no published values for {year} in the loaded {level} areas.', { name: ind.label, year: S.year, level: lbl }));
  }

  // ---------------------------------------------------------------- legend, distribution, selected area
  const panelCtx = () => ({ S, L, ind: currentIndicator(), years, palette, statusCss, filterOn, filterMode: () => filter.mode('cbs'), evaluate });
  const OFF_NOTE = `<p class="note" style="margin:0">${tx('CBS source is switched off.')}</p>`;
  function renderLegend() { legendEl.innerHTML = on() ? legendHtml(panelCtx()) : OFF_NOTE; }

  function inViewValues() {
    const level = L();
    const area = areaOf(level);
    const counts = { ok: 0, secret: 0, pending: 0, discontinued: 0 };
    const vals = [];
    for (const [id, f] of currentStore()) {
      if (area && !bboxIntersects(f._bbox, area)) continue;
      if (!passes(level, id)) continue;
      const r = level.evals.get(id);
      if (!r) continue;
      counts[r.s]++;
      if (r.s === 'ok') vals.push(r.v);
    }
    vals.sort((a, b) => a - b);
    return { counts, vals };
  }
  const selectedFeature = () => (S.selected && S.selected.level === S.level ? currentStore().get(S.selected.id) || null : null);
  function renderPanels() {
    if (!on()) { ui.distribution.setCount(''); distEl.innerHTML = OFF_NOTE; renderDetail(); return; }
    const { counts, vals } = inViewValues();
    const n = counts.ok + counts.secret + counts.pending + counts.discontinued;
    ui.distribution.setCount(n ? tx(filterOn() ? '{n} {level} matching filter' : '{n} {level}', { n: NUM_FMT.format(n), level: L().label }) : '');
    const sel = selectedFeature(), r = sel ? L().evals.get(sel.id) : null;
    distEl.innerHTML = distributionHtml(panelCtx(), counts, vals, r && r.s === 'ok' ? { v: r.v, label: sel.id } : null);
    S.inViewVals = vals;
    renderDetail();
  }
  function renderDetail() {
    if (!S.selected || ui.details.owner !== 'cbs') return;
    const f = selectedFeature();
    ui.details.update('cbs', { title: f ? tx('Selected {level}', { level: L().label }) : tx('Selected area'), badge: f ? f.id : '', html: detailHtml(panelCtx(), f, S.inViewVals) });
  }
  function select(hit) {
    S.selected = hit;
    ui.details.show({ owner: 'cbs', title: tx('Selected {level}', { level: L().label }), badge: hit.id, html: '', onClose: clearSelection });
    renderPanels();
    highlightSelected();
  }
  function clearSelection() { S.selected = null; renderPanels(); highlightSelected(); }
  bus.on('selection:changed', ({ owner }) => { if (owner !== 'cbs' && S.selected) clearSelection(); });

  let highlight = [];
  function highlightSelected() {
    highlight.forEach((e) => view.viewer.entities.remove(e));
    highlight = [];
    const f = on() ? selectedFeature() : null;
    if (f) {
      const level = L();
      const h = S.view === 'extrude' && level.evals.get(f.id)?.s === 'ok' ? style.height(level, f.id) + 2 : 3 * level.heightFactor;
      for (const poly of polygonsOf(f.geometry)) {
        const ring = poly[0];
        if (!ring || ring.length < 3) continue;
        highlight.push(view.viewer.entities.add({
          polyline: { positions: Cesium.Cartesian3.fromDegreesArrayHeights(ring.flatMap(([x, y]) => [x, y, h])), width: 3, material: Cesium.Color.fromCssColorString('#191919') },
        }));
      }
    }
    view.requestRender();
  }

  // ---------------------------------------------------------------- picking (our primitives pick as 'pc6|<id>#…')
  function fromPick(picked) {
    if (!picked || typeof picked.id !== 'string') return null;
    const m = /^(pc6|pc4)\|([^#]+)/.exec(picked.id);
    return m ? { level: m[1], id: m[2] } : null;
  }
  view.addPicker({
    priority: 0,
    match(picked) {
      const hit = fromPick(picked);
      if (!hit || !on()) return null;
      return {
        tooltip() {
          const r = hit.level === S.level ? L().evals.get(hit.id) : null;
          if (!r) return null;
          const ind = currentIndicator();
          return `<b>${L().label} ${hit.id}</b><br>${ind.label}<br><b>${describe(r, ind)}</b>`;
        },
        click: () => select(hit),
      };
    },
  });

  // ---------------------------------------------------------------- controls (in the CBS header)
  function indicatorOptionsHtml(selected) {
    const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const groups = new Map([['Saved features', []]]);   // saved features first (group names are keys; shown translated)
    for (const d of INDICATORS) { if (!groups.has(d.group)) groups.set(d.group, []); groups.get(d.group).push(d); }
    let html = '';
    for (const [g, list] of groups) {
      if (!list.length) continue;
      html += `<optgroup label="CBS · ${esc(tx(g))}">${list.map((d) => `<option value="${d.key}"${d.key === selected ? ' selected' : ''}>${esc(d.label)}</option>`).join('')}</optgroup>`;
    }
    if (S.rawFields?.length) {
      html += `<optgroup label="CBS · ${tx(RAW_GROUP)}">${S.rawFields.map((k) => `<option value="${k}"${k === selected && !indicatorByKey.has(k) ? ' selected' : ''}>${k}</option>`).join('')}</optgroup>`;
    }
    return html;
  }
  function buildIndicatorSelect() {
    el.indicator.innerHTML = indicatorOptionsHtml(S.indicator);
    showNote();
  }
  const showNote = () => ui.setInfo(el.indicatorInfo, currentIndicator().note || '');   // behind the (i); a saved feature: its formula
  function addRawFields(props) {
    S.rawFields = Object.keys(props).sort().filter((k) => {
      if (SKIP_RAW.has(k)) return false;
      const v = props[k];
      return typeof v === 'number' || (typeof v === 'string' && Number.isFinite(Number(v)));
    });
    buildIndicatorSelect();
    filter.refresh('cbs', { fields: true });
  }
  function buildYearSwitch() {
    el.yearSwitch.innerHTML = '';
    for (const y of CBS.YEARS) {
      const info = years.info[y];
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(y === S.year));
      b.innerHTML = `${y}<span class="badge">${info == null ? '…' : info.published ? (info.assumed ? tx('assumed') : tx('published')) : tx('not yet')}</span>`;
      b.addEventListener('click', () => {
        S.year = y;   // a locked scale stays: the years are compared on the same classes
        buildYearSwitch(); scheduleLoad(); recompute(); notifyUnpublishedYear();
      });
      el.yearSwitch.appendChild(b);
    }
    const info = years.info[S.year];
    ui.setInfo(el.yearInfo, info && info.published === false
      ? tx('CBS has not published {year} data yet; it turns into a coloured map automatically once it appears in the API.', { year: S.year })
      : S.year >= 2023 ? tx('Recent years are completed by CBS over ~3 years: gray areas / fields will fill in later.') : '');
  }
  function notifyUnpublishedYear() {
    if (!years.isPending(S.year)) return;
    ui.modal(tx('{year} data not published yet', { year: S.year }),
      tx('CBS has not yet published PC6/PC4 statistics for <b>{year}</b> in the PDOK API.<br><br>The map shows the {boundaries} postcode boundaries in <b>gray</b> (= filled in later). It switches to colour automatically once {year} appears in the API.',
        { year: S.year, boundaries: years.dataYearFor(S.year) }));
  }
  const unlockAll = () => { for (const lv of Object.values(LEVELS)) lv.locked = null; };
  // spectrum or reverse changed: a locked scale keeps its class breaks and only gets the new colours
  const recolorLocked = () => { for (const lv of Object.values(LEVELS)) if (lv.locked) lv.locked = recolorScale(lv.locked, palette()); };

  function mount(body) {
    const o = ui.left.original;
    Object.assign(el, { yearSwitch: o.yearSwitch, yearNote: o.yearNote, indicator: o.indicator, indicatorNote: o.indicatorNote, classify: o.classify, palette: o.palette, lock: o.lock, opacity: o.opacity });
    // the year, indicator and spectrum/display blocks of index.html move into this header
    body.append(o.yearSwitch.closest('.block'), o.indicator.closest('.block'), o.classify.closest('.block'));
    // their explanations go behind an (i) next to the label instead of a note under the control
    const infoAfter = (lbl, label) => { lbl.classList.add('lbl-row'); lbl.insertAdjacentHTML('beforeend', ui.info('', label)); return lbl.querySelector('.info-i'); };
    el.yearInfo = infoAfter(o.yearSwitch.previousElementSibling, tx('About the data years'));
    el.indicatorInfo = infoAfter(o.indicator.closest('.block').querySelector('label.lbl'), tx('About this indicator'));
    o.yearNote.hidden = true; o.indicatorNote.hidden = true;
    // Saved features get their own section in the left panel, between Data sources and Map.
    const fb = ui.left.block('feat-block', tx('Features'));
    fb.insertAdjacentHTML('beforeend', `<div id="feat-list" style="margin-bottom:8px"></div>
      <a href="#" id="feat-new">+ ${tx('feature')}</a>
      <div id="feat-form" hidden>
        <input type="search" id="feat-name" placeholder="${tx('name, e.g. total_gas_m3')}" aria-label="${tx('Feature name')}" autocomplete="off">
        <textarea id="feat-formula" rows="4" placeholder="${tx('formula, e.g. gemiddeld_gasverbruik_woning * aantal_woningen')}" aria-label="${tx('Formula')}" spellcheck="false" style="width:100%;box-sizing:border-box;padding:6px 8px;resize:vertical"></textarea>
        <button type="button" id="feat-save">${tx('Save')}</button> <button type="button" id="feat-cancel">${tx('Cancel')}</button>${ui.info(tx('A feature is a formula over CBS fields and indicators, with the same names as in the Expression tab. Start typing and pick a name from the suggestions; after a name, type [ to pick another year (name[2020]). Use + - * / and ( ); comparisons (> < =) and AND / OR / NOT give 1 or 0. Formulas cannot use other saved features. Saved features can colour the map, be filtered on and be exported; they are stored in this browser.'), tx('How to write a formula'))}
        <p class="note fx-msg" id="feat-msg" role="status"></p>
      </div>`);
    el.palette.innerHTML = '';
    for (const [k, label] of Object.entries(PALETTE_LABELS)) el.palette.appendChild(new Option(label, k, false, k === S.palette));
    el.lock.closest('label').insertAdjacentHTML('afterend', `<label class="check"><input id="reverse" type="checkbox"> ${tx('Reverse spectrum')}</label>`);
    el.opacity.value = String(S.opacity);
    el.classify.closest('.block').insertAdjacentHTML('beforeend', `
      <div>
        <label class="lbl" for="view-mode">${tx('View')}</label>
        <select id="view-mode">
          <option value="flat">${tx('Flat polygons')}</option>
          <option value="extrude">${tx('Extruded polygons (height = value)')}</option>
          <option value="bars">${tx('Hexagon bars (height = value)')}</option>
        </select>
      </div>
      <div>
        <label class="lbl" for="max-height">${tx('Max height')} <span id="max-height-val"></span></label>
        <input id="max-height" type="range" min="50" max="1500" step="50" value="${S.maxHeight}">
      </div>`);
    const q = (id) => body.querySelector(`#${id}`);
    el.reverse = q('reverse'); el.view = q('view-mode'); el.maxHeight = q('max-height'); el.maxHeightVal = q('max-height-val');

    el.indicator.addEventListener('change', () => { S.indicator = el.indicator.value; unlockAll(); showNote(); renderFeatures(); recompute(); });
    // The indicator menu shows each value's raw name with its description underneath, and can be searched.
    attachPicker(el.indicator, {
      label: tx('Indicator'),
      describe: (o) => { const d = indicatorByKey.get(o.value); return d ? describeIndicator(d) : { k: o.value, d: describeField(o.value) || tx('raw CBS field') }; },
    });
    // "+ feature": a named formula that becomes an indicator (features.js); saving selects it.
    const fq = (id) => fb.querySelector(`#${id}`), help = '';   // the explanation is behind the (i)
    let editing = null;   // name of the feature being edited
    const openForm = (ft) => { editing = ft?.name || null; fq('feat-name').value = ft?.name || ''; fq('feat-formula').value = ft?.formula || ''; checkFormula(); fq('feat-form').hidden = false; fq('feat-name').focus(); };
    // Live check while typing, like the Filter tab's Expression editor: ✓ Valid, or the error and where it is.
    function checkFormula() {
      const box = fq('feat-formula'), msg = fq('feat-msg'), src = box.value;
      box.classList.remove('bad', 'good'); msg.className = 'note fx-msg';
      if (!src.trim()) { msg.textContent = help; return; }
      const err = features.check(src, S.rawFields);
      if (!err) {
        box.classList.add('good'); msg.classList.add('good');
        msg.textContent = S.rawFields ? tx('✓ Valid') : tx('✓ Valid (field names are checked once data has loaded)');
        return;
      }
      box.classList.add('bad'); msg.classList.add('bad');
      const snippet = src.slice(Math.max(0, err.pos - 18), err.pos + 18).replace(/\n/g, ' ');
      msg.textContent = `${err.message} (${tx('at character {n}', { n: err.pos + 1 })}: …${snippet}…)`;
    }
    const checkSoon = debounce(checkFormula, 250);
    fq('feat-formula').addEventListener('input', checkSoon);
    // Suggestions while typing: CBS indicators and fields (formulas cannot use other saved features), AND / OR / NOT,
    // and after "name[" the data years.
    attachAutocomplete(fq('feat-formula'), {
      items: () => [
        ...INDICATORS.filter((d) => features.isBuiltIn(d.key)).map((d) => ({ k: d.key, d: `${d.label} · ${tx('computed')}` })),
        ...(S.rawFields || []).filter((k) => !indicatorByKey.has(k)).map((k) => ({ k, d: describeField(k) || tx('raw CBS field') })),
        { k: 'AND', d: tx('both are true (1 / 0)') }, { k: 'OR', d: tx('either is true (1 / 0)') }, { k: 'NOT', d: tx('the opposite (1 / 0)') },
      ],
      years: () => CBS.YEARS.map((y) => ({ y, d: years.info[y]?.published === false ? tx('that year (not published yet)') : tx('that year') })),
      onAccept: checkFormula,
    });
    const renderFeatures = () => {   // one box per feature, styled like the data sources: name (click = colour the map by it), edit and delete, formula below
      fq('feat-list').innerHTML = features.list().map((x) => `<div class="src" data-name="${esc(x.name)}"><div class="src-headrow">
        <button type="button" class="src-head" data-f="show"><span class="src-title">${esc(x.name)}</span></button>
        <span class="src-state" style="margin-right:10px;white-space:nowrap"><a href="#" data-f="edit">${tx('edit')}</a>&nbsp;&nbsp;<a href="#" data-f="delete">${tx('delete')}</a></span></div>
        <div class="src-body note" style="margin:0;overflow-wrap:anywhere">${esc(x.formula)}</div></div>`).join('');
    };
    const featuresChanged = () => { unlockAll(); buildIndicatorSelect(); renderFeatures(); filter.refresh('cbs', { fields: true }); scheduleLoad(); recompute(); };
    renderFeatures();
    fq('feat-new').addEventListener('click', (e) => { e.preventDefault(); openForm(null); });
    fq('feat-cancel').addEventListener('click', () => { fq('feat-form').hidden = true; });
    fq('feat-save').addEventListener('click', () => {
      const name = fq('feat-name').value.trim(), err = features.save(name, fq('feat-formula').value.trim(), S.rawFields, editing);
      if (err) { const m = fq('feat-msg'); m.textContent = err; m.className = 'note fx-msg bad'; return; }
      fq('feat-form').hidden = true;
      S.indicator = name; featuresChanged();
    });
    fq('feat-list').addEventListener('click', (e) => {
      const a = e.target.closest('[data-f]'), ft = features.get(e.target.closest('[data-name]')?.dataset.name);
      if (!a || !ft) return;
      e.preventDefault();
      if (a.dataset.f === 'show') { S.indicator = ft.name; unlockAll(); buildIndicatorSelect(); renderFeatures(); recompute(); }
      else if (a.dataset.f === 'edit') openForm(ft);
      else if (confirm(tx('Delete the feature “{name}”?', { name: ft.name }))) { features.remove(ft.name); S.indicator = CBS.DEFAULT_INDICATOR; featuresChanged(); }
    });
    el.classify.addEventListener('change', () => { S.classify = el.classify.value; unlockAll(); recompute(); });
    el.palette.addEventListener('change', () => { S.palette = el.palette.value; recolorLocked(); store.set('palette', S.palette); recompute(); });
    el.reverse.addEventListener('change', () => { S.reverse = el.reverse.checked; recolorLocked(); recompute(); });
    // ticking Lock: recompute() locks each level's scale once its areas in view have loaded
    el.lock.addEventListener('change', () => { S.lock = el.lock.checked; unlockAll(); recompute(); });
    el.opacity.addEventListener('input', () => { S.opacity = Number(el.opacity.value); recompute(); });
    el.view.addEventListener('change', () => { S.view = el.view.value; recompute(); });
    const showMax = () => { el.maxHeightVal.textContent = `(${tx('{m} m at PC6, ×{f} at PC4', { m: el.maxHeight.value, f: LEVELS.pc4.heightFactor })})`; };
    showMax();
    el.maxHeight.addEventListener('input', showMax);
    el.maxHeight.addEventListener('change', () => { S.maxHeight = Number(el.maxHeight.value); if (S.view !== 'flat') recompute(); });

    // Shared views (core/share.js): year, indicator, classification, spectrum, display and the saved features.
    share?.add('cbs', {
      get: () => ({ year: S.year, indicator: S.indicator, classify: S.classify, palette: S.palette, reverse: S.reverse,
        opacity: S.opacity, view: S.view, maxHeight: S.maxHeight, features: features.list().map(({ name, formula }) => ({ name, formula })) }),
      set(s) {
        const notes = [], has = (sel, v) => [...sel.options].some((o) => o.value === v);
        // saved features first: the indicator and the filter may use them
        for (const ft of Array.isArray(s.features) ? s.features : []) {
          if (typeof ft?.name !== 'string' || typeof ft?.formula !== 'string') continue;
          const mine = features.get(ft.name);
          if (mine?.formula === ft.formula) continue;
          if (mine && !confirm(tx('The shared view uses a feature “{name}” with a different formula.\n\nShared: {shared}\nYours: {yours}\n\nReplace yours with the shared one?', { name: ft.name, shared: ft.formula, yours: mine.formula }))) {
            notes.push(tx('your own feature “{name}” was kept, so the map can differ', { name: ft.name })); continue;
          }
          const err = features.save(ft.name, ft.formula, null, mine ? ft.name : null);
          if (err) notes.push(tx('feature “{name}” skipped ({error})', { name: ft.name, error: err }));
        }
        if (CBS.YEARS.includes(s.year)) S.year = s.year;
        if (typeof s.indicator === 'string' && s.indicator) S.indicator = s.indicator;
        if (has(el.classify, s.classify)) { S.classify = s.classify; el.classify.value = s.classify; }
        if (PALETTES[s.palette]) { S.palette = s.palette; el.palette.value = s.palette; }
        if (typeof s.reverse === 'boolean') { S.reverse = s.reverse; el.reverse.checked = s.reverse; }
        if (Number.isFinite(s.opacity)) { S.opacity = Math.min(1, Math.max(0.3, s.opacity)); el.opacity.value = String(S.opacity); }
        if (has(el.view, s.view)) { S.view = s.view; el.view.value = s.view; }
        if (Number.isFinite(s.maxHeight)) { S.maxHeight = Math.min(1500, Math.max(50, s.maxHeight)); el.maxHeight.value = String(S.maxHeight); showMax(); }
        S.lock = false; el.lock.checked = false;   // a locked scale is tied to the sender's loaded data
        unlockAll(); buildIndicatorSelect(); renderFeatures(); buildYearSwitch();
        store.set('year', S.year); store.set('palette', S.palette);
        filter.refresh('cbs', { fields: true });
        scheduleLoad(); recompute();
        if (S.ready) notifyUnpublishedYear();
        return notes;
      },
    });

    // Guided tour (core/tour.js): the CBS settings and the Features block.
    tour?.addStep({ order: 50, target: '#src-cbs', title: 'Statistics per postcode (CBS)',
      text: 'Choose the <b>year</b> and the <b>indicator</b> that colours the map. Zoomed in, the areas are <b>PC6</b> postcodes (such as 1012AB: a street or part of one); zoomed out, <b>PC4</b> (such as 1012). <b>Classification</b> and <b>Spectrum</b> decide how values become colours; <b>Lock scale</b> keeps the same classes when you switch years, so years can be compared. The <b>(i)</b> next to <b>Data year</b>, and next to other controls, explains them.',
      before() {   // open the CBS settings for this step, and fold them again afterwards if they were folded
        const box = document.getElementById('src-cbs'), head = box?.querySelector('.src-head');
        if (!box?.classList.contains('collapsed')) return null;
        head.click();
        return () => { if (!box.classList.contains('collapsed')) head.click(); };
      } });
    tour?.addStep({ order: 90, target: '#feat-block', title: 'Features: your own indicators',
      text: 'Make an indicator from a formula. For example, <code>gemiddeld_gasverbruik_woning * aantal_woningen</code> gives the total gas use of an area. To use another year, add <code>[2021]</code> after a name. Names are suggested as you type. A saved feature can colour the map. You can also filter on it and export it. It is kept in this browser.' });

    badge = ui.mapOverlay.badge('pc6-level');
    buildIndicatorSelect();
    buildYearSwitch();
    updateLevel();
    store.set('year', S.year);
    store.set('palette', S.palette);
  }

  // ---------------------------------------------------------------- filter target
  filter.addTarget({
    key: 'cbs',
    label: 'CBS areas (PC6 / PC4)',
    exprPlaceholder: 'aantal_inwoners > 300 AND (percentage_huurwoningen > 20 OR pct_65plus >= 25) AND postcode6 ~ "^18"',
    itemLabel: () => L().label,
    fieldOptionsHtml: (sel) => indicatorOptionsHtml(sel),
    fieldInfo: (key) => indicatorFor(key),
    defaultField: () => S.indicator,
    values(key) {
      const level = L(), data = currentStore(), ind = indicatorFor(key);
      const vals = [];
      for (const f of data.values()) { const x = evaluate(f, ind, level.key); if (x.s === 'ok' && Number.isFinite(x.v)) vals.push(x.v); }
      vals.sort((a, b) => a - b);
      return { vals, n: data.size };
    },
    value: (f, key) => evaluate(f, indicatorFor(key), f.level),
    completions: () => [
      ...INDICATORS.map((d) => ({ k: d.key, d: `${d.label} · ${tx('computed')}` })),
      ...(S.rawFields || []).filter((k) => !indicatorByKey.has(k)).map((k) => ({ k, d: describeField(k) || tx('raw CBS field') })),
      { k: 'id', d: tx('area postcode (text)') }, { k: 'postcode6', d: tx('PC6 postcode (text)') }, { k: 'postcode', d: tx('PC4 postcode') },
    ],
    knownNames: () => (S.rawFields ? new Set([...INDICATORS.map((d) => d.key), ...S.rawFields, 'id', 'postcode6', 'postcode']) : null),
    // Indicator keys use the same computation as the map; raw fields the published value.
    exprValue(f, name) {
      if (name === 'id') return f.id;
      if (indicatorByKey.has(name)) {
        const x = evaluate(f, indicatorByKey.get(name), f.level);
        return x.s === 'ok' ? (x.label ?? x.v) : undefined;
      }
      if (years.isPending(S.year)) return undefined;
      const v = f.properties[name];
      const st = codeStatus(v);
      if (st === 'ok') return Number(v);
      if (st === null) return String(v);   // genuine text such as an income band or postcode
      return undefined;
    },
    emptyNote: () => (years.isPending(S.year) ? ` (${tx('{year} is not published yet', { year: S.year })})` : ''),
    note: () => tx('Applies to the level on screen ({level}); counts such as residents are PC4 totals when zoomed out.', { level: L().label }),
    // Example questions (Filter tab). Thresholds are illustrative; users adjust them in the expression editor.
    examples: () => [
      { label: 'Busy postcodes with many rented homes', expr: 'aantal_inwoners > 300 AND percentage_huurwoningen > 20',
        why: 'More than 300 residents and over 20% rented dwellings.' },
      { label: 'Ageing neighbourhoods', expr: 'pct_65plus >= 30', why: 'At least 30% of residents are 65 or older.' },
      { label: 'Old housing with high gas use', expr: 'pct_pre1945 >= 50 AND gemiddeld_gasverbruik_woning > 1500',
        why: 'Mostly pre-1945 dwellings using more than 1,500 m³ of gas a year: candidates for insulation.' },
      { label: 'Possible energy poverty risk', expr: 'gemiddelde_woz_waarde_woning < 250 AND gemiddeld_gasverbruik_woning > 1400 AND pct_benefits >= 10',
        why: 'Low property values, high gas use and many residents on benefits together.' },
      { label: 'Single-person households in rented homes', expr: 'pct_single >= 50 AND percentage_huurwoningen >= 50',
        why: 'At least half single-person households and at least half rented dwellings.' },
      { label: 'Far from a train station', expr: 'dichtstbijzijnde_treinstation_afstand_in_km > 5',
        why: 'More than 5 km by road to the nearest train station.' },
    ],
    changed: () => recompute(),
  });

  // ---------------------------------------------------------------- legend for the exported map figure
  figure?.addLegend({
    order: 10,
    legend() {
      if (!on()) return null;
      const ind = currentIndicator(), level = L(), pending = years.isPending(S.year);
      const { rows, gradient } = pending ? { rows: [] } : scaleLegendRows(level.scale, (v) => fmtShort(v, ind), ind.unit, palette());
      rows.push({ color: statusCss('secret'), label: tx('Suppressed for privacy') }, { color: statusCss('pending'), label: tx('Filled in later by CBS') });
      if (filterOn()) rows.push({ color: '#ffffff', label: filter.mode('cbs') === 'hide' ? tx('Does not match the filter (hidden)') : tx('Does not match the filter (dimmed)'), dashed: true });
      const f = filter.describe('cbs');
      return { title: ind.label, subtitle: `CBS · ${level.label} · ${S.year}${pending ? ` (${tx('not published; {year} boundaries', { year: years.dataYearFor(S.year) })})` : ''}`,
        note: f ? tx('Filter: {filter}', { filter: f }) : '', rows, gradient };
    },
  });

  // ---------------------------------------------------------------- export
  exporter?.addExporter(createCbsExporter({ LEVELS, S, L, years, net, filter, evaluate, currentStore, areaOf, passes, on, featureRefs: () => features.refs(), snapshot }));

  // ---------------------------------------------------------------- reactions
  bus.on('camera:moved', () => {
    const switched = updateLevel();
    scheduleLoad();
    if (switched) recompute(); else renderPanels();
  });
  bus.on('source:state', ({ key, state, prev }) => {
    if (key === 'cbs' && prev === 'offline' && state === 'online') { ui.status('', false); scheduleLoad(); }
  });

  // ---------------------------------------------------------------- source contract
  return {
    key: 'cbs',
    title: 'CBS',
    sub: tx('Postcode statistics PC6 / PC4 · via PDOK'),
    links: [
      { label: tx('Dataset'), href: 'https://www.pdok.nl/introductie/-/article/cbspostcode6' },
      { label: tx('Metadata (NGR)'), href: 'https://www.nationaalgeoregister.nl/geonetwork/srv/api/records/e9841ae6-8f1d-460f-9506-a6b5ed2dc15f' },
      { label: 'API', href: 'https://api.pdok.nl/cbs/postcode6/ogc/v1' },
      { label: tx('Licence: CC BY 4.0'), href: 'https://creativecommons.org/licenses/by/4.0/' },
      { label: tx('Municipal boundaries (NGR)'), href: 'https://www.nationaalgeoregister.nl/geonetwork/srv/dut/catalog.search#/metadata/effe1ab0-073d-437c-af13-df5c5e07d6cd' },
    ],
    attribution: tx('CBS Kerncijfers per postcode (CC BY 4.0); postcode areas: CBS and Esri Nederland'),
    check: () => net.fetchJSON(`${LEVELS.pc6.api}?f=json&limit=1`, null, 8000),
    mount,
    setEnabled(enabled) {
      if (!enabled) { clearQueue(); updateProgress(); ui.tooltip.hide(); }
      updateLevel();
      scheduleLoad();
      recompute();
    },
    async start() {
      recompute();
      ui.status(tx('Checking which years CBS has published…'));
      try {
        const ok = await years.probe();
        if (!ok) ui.status(tx('The API ignored the year filter: years are filtered in the browser (slower).'), true);
      } catch (e) {
        ui.status(tx('Could not reach the PDOK API ({error}). Check network/CORS access to api.pdok.nl.', { error: e.message }), true);
        years.assumeAll();
      }
      S.ready = true;
      buildYearSwitch();
      scheduleLoad();
      recompute();
      notifyUnpublishedYear();
    },
    // read-only view for other modules / the console
    get year() { return S.year; },
  };
}