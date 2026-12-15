// Shared 3D building layer. Sources plug in two ways:
//
//   Geometry (one):  layer.setGeometry(g) — the source that draws the buildings (3DBAG 3D Tiles today).
//     g = { sourceKey,
//           ready(): bool,  status(): string|null  (e.g. 'Loading…' / 'not available'),
//           setShow(bool), forEachFeature(cb(feature)), isPick(picked): bool,
//           idOf(feature): 16-digit BAG pand id | undefined,
//           yearOf?(feature): number|undefined,     hasYear(): bool   (construction year in the geometry itself)
//           propsOf(feature): object }
//
//   Attributes (any number): layer.addProvider(p) — sources that know something about a building (BAG, 3DBAG
//   tile attributes, later EP-Online …). Their features appear under "Colour buildings by", grouped per provider.
//     p = { key, group, sourceKey,
//           features(): [{ key, label, type: 'num'|'cat'|'none', cats?: [[k,label]], unit?, isYear?,
//                        get(record, feature, { geometryYear(feature) }) }],
//           record?(id), yearOf?(id, feature),
//           update?(ctx)  — ctx = { visible, def, yearCut, hasGeometryYear, height }: load what is needed
//           note?(ctx): string|null,  detailHtml?(id, feature): html section for the "Selected" tab }
//   Providers call layer.changed() when new data arrived.
//   Export (optional): exportColumns(): string[], exportProps(id, feature): object, prepare?(): Promise (load what
//   the export needs, e.g. BAG attributes for the view).
import { CONFIG } from '../core/config.js';
import { fmtShort, esc, debounce } from '../core/util.js';
import { buildScale, scaleLegendHtml, scaleLegendRows, CAT_COLORS, PALETTES } from '../core/palettes.js';
import { attachPicker } from '../core/picker.js';
import { t, locale } from '../core/i18n.js';

const BLD_SPECTRUM = PALETTES.whiteblack;   // buildings have their own spectrum, independent of the area map
const BLD_NODATA = '#c9d9e6';               // no value (or attributes not loaded yet): pale blue, apart from the gray ramp
const BLD_PLAIN = '#f1eee8';
const BLD_SELECTED = '#ffd400';
const NOW_YEAR = new Date().getFullYear();
const PLAIN = { key: 'none', label: t('Plain (no colouring)'), type: 'none' };

export function createBuildingLayer({ Cesium, bus, store, ui, sources, view, exporter, figure, share }) {
  const B = { enabled: true, color: 'bouwjaar', yearCut: null, yearFromCbs: false, scale: null, cats: null, selected: null };
  let geometry = null;
  const providers = [];
  const el = {};
  const legendEl = ui.legend.section('buildings', 50);

  // ---------------------------------------------------------------- features, visibility
  const allFeatures = () => providers.flatMap((p) => p.features().map((d) => ({ ...d, provider: p })));
  const featureDef = (key = B.color) => allFeatures().find((d) => d.key === key) || PLAIN;
  const yearCut = () => (B.yearFromCbs ? store.get('year') ?? null : B.yearCut);
  const geomOn = () => !!geometry && sources.isEnabled(geometry.sourceKey);
  const visible = () => B.enabled && geomOn() && geometry.ready() && view.cameraHeight() < CONFIG.DETAIL_ZOOM_HEIGHT;
  function valueOf(def, f) {
    if (def.type === 'none') return undefined;
    const id = geometry.idOf(f);
    return def.get(def.provider.record?.(id), f, layerCtx);
  }
  const layerCtx = { geometryYear: (f) => geometry?.yearOf?.(f) };
  function yearOf(f) {
    const y = geometry.yearOf?.(f);
    if (y !== undefined) return y;
    const id = geometry.idOf(f);
    for (const p of providers) { const v = p.yearOf?.(id, f); if (v !== undefined) return v; }
    return undefined;
  }
  const ctx = () => ({ visible: visible(), def: featureDef(), yearCut: yearCut(), hasGeometryYear: !!geometry?.hasYear(), height: view.cameraHeight() });

  function refresh() {
    if (geometry) geometry.setShow(visible());
    for (const p of providers) p.update?.(ctx());
    renderNote();
    renderLegend();
    view.requestRender();
  }
  const refreshSoon = debounce(refresh, 100);

  // ---------------------------------------------------------------- colouring
  const colorCache = new Map();
  const cesiumColor = (css) => { let c = colorCache.get(css); if (!c) { c = Cesium.Color.fromCssColorString(css); colorCache.set(css, c); } return c; };
  function recolor() {
    if (!geometry?.ready()) { renderLegend(); return; }
    const def = featureDef();
    const cut = yearCut();
    B.scale = null; B.cats = null;
    if (def.type === 'num') {
      const vals = [];
      geometry.forEachFeature((f) => { const v = valueOf(def, f); if (Number.isFinite(v)) vals.push(v); });
      B.scale = buildScale(vals, { colors: BLD_SPECTRUM, classify: 'quantile' });
    } else if (def.type === 'cat') {
      if (def.cats) B.cats = def.cats.map(([k, label], i) => ({ k, label, css: CAT_COLORS[Math.min(i, CAT_COLORS.length - 1)] }));
      else {   // free text attribute: 7 most frequent values + "Other"
        const counts = new Map();
        geometry.forEachFeature((f) => { const v = valueOf(def, f); if (v !== undefined) counts.set(String(v), (counts.get(String(v)) || 0) + 1); });
        const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 7).map(([k]) => k);
        B.cats = [...top.map((k, i) => ({ k, label: k, css: CAT_COLORS[i] })), { k: '__other', label: t('Other'), css: CAT_COLORS[7] }];
      }
    }
    const selId = B.selected?.id;
    geometry.forEachFeature((f) => {
      const id = geometry.idOf(f);
      if (cut !== null) { const yr = yearOf(f); f.show = yr === undefined || yr <= cut; }   // unknown year stays visible
      else f.show = true;
      let css;
      if (id && id === selId) css = BLD_SELECTED;
      else if (def.type === 'none') css = BLD_PLAIN;
      else {
        const v = valueOf(def, f);
        if (def.type === 'num') css = Number.isFinite(v) && B.scale?.color ? B.scale.color(v) : BLD_NODATA;
        else if (v === undefined) css = BLD_NODATA;
        else css = (B.cats.find((c) => c.k === String(v)) || B.cats[B.cats.length - 1]).css;
      }
      f.color = cesiumColor(css);
    });
    renderLegend();
    renderNote();
    renderDetail();   // attributes may have arrived since the click
    view.requestRender();
  }
  const recolorSoon = debounce(recolor, 150);

  // ---------------------------------------------------------------- legend, note, details
  const fmtVal = (def, v) => (def.isYear ? String(Math.round(v)) : fmtShort(v, { decimals: 0 }));
  function renderLegend() {
    if (!visible()) { legendEl.innerHTML = ''; return; }
    const def = featureDef();
    let html = `<div class="legend-title">${t('Buildings')} · ${esc(def.label)}</div>${def.type !== 'none' ? `<div class="legend-raw">${esc(rawName(def))}</div>` : ''}`;
    if (def.type === 'num' && (B.scale?.type === 'classes' || B.scale?.type === 'continuous')) html += scaleLegendHtml(B.scale, (v) => fmtVal(def, v), def.unit || '', BLD_SPECTRUM);
    else if (def.type === 'cat' && B.cats) for (const c of B.cats) html += `<div class="legend-row"><span class="sw" style="background:${c.css}"></span>${esc(c.label)}</div>`;
    else if (def.type === 'num') html += `<p class="note" style="margin:0">${t('No values loaded yet.')}</p>`;
    if (def.type !== 'none') html += `<div class="legend-row"><span class="sw" style="background:${BLD_NODATA}"></span>${t('No value / not loaded yet')}</div>`;
    html += `<div class="legend-row"><span class="sw" style="background:${BLD_SELECTED}"></span>${t('Selected building')}</div>`;
    legendEl.innerHTML = html;
  }
  // Why no buildings are drawn stays in view (short); details about the colouring go behind the (i).
  function renderNote() {
    if (!el.note) return;
    let msg = '', tip = '';
    const st = geometry?.status();
    if (!geometry) msg = t('No building geometry source registered.');
    else if (!geomOn()) msg = t('{source} source is switched off: no buildings.', { source: sources.get(geometry.sourceKey)?.title || geometry.sourceKey });
    else if (!B.enabled) msg = '';
    else if (st) msg = st;
    else if (!visible()) msg = t('Zoom in to PC6 level to see buildings (camera below ~{km} km).', { km: CONFIG.DETAIL_ZOOM_HEIGHT / 1000 });
    else {
      const c = ctx();
      const own = c.def.provider?.note?.(c);
      tip = own || providers.map((p) => p !== c.def.provider && p.note?.(c)).find(Boolean) || '';
    }
    if (yearCut() !== null) tip += `${tip ? '\n\n' : ''}${t('Year filter: BAG only holds current buildings, so demolished ones are missing for earlier years.')}`;
    el.note.textContent = msg;
    el.note.hidden = !msg;
    ui.setInfo(el.colorInfo, tip);
  }
  function renderDetail() {
    const s = B.selected;
    if (!s || ui.details.owner !== 'buildings') return;
    ui.details.update('buildings', { html: detailHtml(s) });
  }
  function detailHtml(s) {
    let html = `<p style="margin:0 0 6px"><b>BAG pand ${s.id || t('(no id)')}</b></p>`;
    for (const p of providers) {
      const part = p.detailHtml?.(s.id, s.feature, s.props);
      if (part) html += part;
    }
    return html;
  }
  function select(f) {
    let props = {};
    try { props = geometry.propsOf(f); } catch (e) { /* no metadata */ }
    B.selected = { id: geometry.idOf(f), feature: f, props };
    ui.details.show({
      owner: 'buildings', title: t('Selected building'), badge: B.selected.id ? `…${B.selected.id.slice(-6)}` : '',
      html: detailHtml(B.selected), onClose: () => { B.selected = null; recolorSoon(); },
    });
    recolorSoon();
  }
  bus.on('selection:changed', ({ owner }) => { if (owner !== 'buildings' && B.selected) { B.selected = null; recolorSoon(); } });

  view.addPicker({
    priority: 10,   // buildings stand on top of the areas
    match(picked) {
      if (!geometry || !visible() || !geometry.isPick(picked)) return null;
      return {
        tooltip() {
          const def = featureDef(), id = geometry.idOf(picked);
          if (def.type === 'none') return `<b>${t('Building {id}', { id: id || '' })}</b>`;
          const v = valueOf(def, picked);
          const rec = def.provider.record?.(id);
          const vTxt = v === undefined ? (def.provider.record && !rec ? t('{source} not loaded yet', { source: def.provider.group }) : t('no value'))
            : def.type === 'cat' ? ((def.cats || []).find(([k]) => k === String(v))?.[1] || String(v))
            : def.isYear ? String(v) : new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(v);
          return `<b>${t('Building {id}', { id: id || '' })}</b><br>${esc(def.label)}<br><b>${esc(vTxt)}</b>`;
        },
        click: () => select(picked),
      };
    },
  });

  // ---------------------------------------------------------------- controls
  // the raw attribute name of a colour feature (BAG `raw`, 3DBAG `prop`), shown in the menu, legend and Selected tab
  const rawName = (d) => d.raw || d.prop || d.key;
  function buildColorSelect() {
    if (!el.color) return;
    const opt = (d) => `<option value="${d.key}"${d.key === B.color ? ' selected' : ''}>${esc(d.label)}</option>`;
    let html = '';
    providers.forEach((p, i) => {
      const list = [...p.features()];
      if (i === 0) list.unshift(PLAIN);
      if (list.length) html += `<optgroup label="${esc(p.group)}">${list.map(opt).join('')}</optgroup>`;
    });
    el.color.innerHTML = html || opt(PLAIN);
  }
  const showYear = () => { if (el.yearVal) el.yearVal.textContent = B.yearFromCbs ? t('{year} (CBS year)', { year: store.get('year') }) : B.yearCut === null ? t('all years') : String(B.yearCut); };
  function mountControls(container) {
    container.insertAdjacentHTML('beforeend', `
      <label class="check"><input id="bld-show" type="checkbox" checked> ${t('Show buildings (PC6 zoom only)')}</label>
      <label class="lbl" for="bld-year" style="margin-top:8px">${t('Built up to')} <b id="bld-year-val">${t('all years')}</b></label>
      <input id="bld-year" type="range" min="1800" max="${NOW_YEAR}" step="1" value="${NOW_YEAR}">
      <label class="check"><input id="bld-year-cbs" type="checkbox"> ${t('Same as CBS data year')}</label>
      <div class="lbl lbl-row" style="margin-top:8px"><label for="bld-color">${t('Colour buildings by')}</label>${ui.info('', t('About the building colours'))}</div>
      <select id="bld-color"></select>
      <p class="note" id="bld-note" hidden></p>`);
    const q = (id) => container.querySelector(`#${id}`);
    Object.assign(el, { show: q('bld-show'), year: q('bld-year'), yearVal: q('bld-year-val'), yearCbs: q('bld-year-cbs'), color: q('bld-color'), note: q('bld-note'), colorInfo: container.querySelector('#bld-color').previousElementSibling.querySelector('.info-i') });
    el.show.addEventListener('change', () => { B.enabled = el.show.checked; refresh(); });
    el.year.addEventListener('input', () => {
      const v = Number(el.year.value);
      B.yearCut = v >= NOW_YEAR ? null : v;
      showYear(); recolorSoon(); refreshSoon();
    });
    el.yearCbs.addEventListener('change', () => { B.yearFromCbs = el.yearCbs.checked; el.year.disabled = B.yearFromCbs; showYear(); recolorSoon(); refreshSoon(); });
    el.color.addEventListener('change', () => { B.color = el.color.value; recolorSoon(); refreshSoon(); });
    buildColorSelect();
    // the colour menu shows each attribute's raw name with its description underneath, and can be searched
    attachPicker(el.color, {
      label: t('Colour buildings by'),
      describe: (o) => {
        const d = featureDef(o.value);
        if (d === PLAIN) return { k: 'none', d: PLAIN.label };
        return { k: rawName(d), d: [d.label !== rawName(d) ? d.label : '', d.src].filter(Boolean).join(' · ') };
      },
    });
    showYear();
    renderNote();

    // Shared views (core/share.js): show buildings, "built up to" year and the colouring.
    share?.add('buildings', {
      get: () => ({ enabled: B.enabled, color: B.color, yearCut: B.yearCut, yearFromCbs: B.yearFromCbs }),
      set(s) {
        if (typeof s.enabled === 'boolean') { B.enabled = s.enabled; el.show.checked = s.enabled; }
        if (typeof s.color === 'string') { B.color = s.color; buildColorSelect(); }   // an attribute that is not loaded yet is picked once it is
        B.yearCut = Number.isInteger(s.yearCut) && s.yearCut >= 1800 && s.yearCut < NOW_YEAR ? s.yearCut : null;
        el.year.value = String(B.yearCut ?? NOW_YEAR);
        if (typeof s.yearFromCbs === 'boolean') { B.yearFromCbs = s.yearFromCbs; el.yearCbs.checked = s.yearFromCbs; el.year.disabled = s.yearFromCbs; }
        showYear(); recolorSoon(); refreshSoon();
      },
    });
  }

  // ---------------------------------------------------------------- legend for the exported map figure
  figure?.addLegend({
    order: 50,
    legend() {
      if (!visible()) return null;
      const def = featureDef();
      let rows = [], gradient;
      if (def.type === 'num') ({ rows, gradient } = scaleLegendRows(B.scale, (v) => fmtVal(def, v), def.unit || '', BLD_SPECTRUM));
      else if (def.type === 'cat' && B.cats) rows = B.cats.map((c) => ({ color: c.css, label: c.label }));
      if (def.type !== 'none') rows.push({ color: BLD_NODATA, label: t('No value / not loaded') });
      return { title: t('Buildings: {name}', { name: def.label }), rows, gradient };
    },
  });

  // ---------------------------------------------------------------- export (one row per BAG pand, no geometry)
  exporter?.addExporter({
    key: 'buildings',
    order: 50,
    defaultOn: false,
    label: 'Buildings (BAG / 3DBAG)',
    available() {
      if (visible()) return { ok: true };
      const st = geometry?.status();
      if (!geometry || !geomOn()) return { ok: false, reason: t('Needs the 3DBAG source switched on.') };
      if (!B.enabled) return { ok: false, reason: t('Buildings are switched off (BAG header → Show buildings).') };
      return { ok: false, reason: st || t('Zoom in to PC6 level (camera below ~{km} km) to export buildings.', { km: CONFIG.DETAIL_ZOOM_HEIGHT / 1000 }) };
    },
    scopes: () => [{ key: 'view', label: t('Buildings in the loaded 3D tiles (about what is on screen).') }],
    note: () => `${t('One row per BAG building (pand id) with BAG and 3DBAG attributes, no geometry. BAG attributes are fetched for up to ~2 km around the view centre; buildings further out keep only their 3DBAG attributes.')} ${
      yearCut() !== null ? t('The CBS filter does not apply to buildings; the “built up to {year}” setting does.', { year: yearCut() }) : t('The CBS filter does not apply to buildings.')}`,
    columns: () => ['bag_pand_id', ...new Set(providers.flatMap((p) => p.exportColumns?.() || []))],
    fileName: () => `geofig_buildings_view${yearCut() !== null ? `_upto${yearCut()}` : ''}`,
    meta: () => ({ source: 'BAG (Kadaster, via PDOK) and 3DBAG (3dbag.nl)', built_up_to: yearCut(), scope: 'loaded 3D tiles' }),
    async collect(o, emit, progress, signal) {
      progress(t('loading BAG attributes for the view…'));
      await Promise.all(providers.map((p) => p.prepare?.(signal)));
      if (signal.aborted) return;
      const seen = new Set();
      geometry.forEachFeature((f) => {
        if (f.show === false) return;   // hidden by the "built up to" year
        const id = geometry.idOf(f);
        if (!id || seen.has(id)) return;   // a building can consist of several parts
        seen.add(id);
        const properties = { bag_pand_id: id };
        for (const p of providers) Object.assign(properties, p.exportProps?.(id, f));
        emit({ properties, geometry: null });
      });
      progress(t('{n} buildings', { n: seen.size }));
    },
  });

  // ---------------------------------------------------------------- reactions
  bus.on('camera:moved', refreshSoon);
  bus.on('source:toggled', () => { refresh(); recolorSoon(); });
  bus.on('store:year', () => { if (B.yearFromCbs) { showYear(); recolorSoon(); refreshSoon(); } });

  return {
    setGeometry(g) { geometry = g; refreshSoon(); },
    addProvider(p) { providers.push(p); buildColorSelect(); refreshSoon(); },
    /** A provider or the geometry got new data. opts.features: its feature list changed. */
    changed(opts = {}) { if (opts.features) buildColorSelect(); recolorSoon(); refreshSoon(); },
    mountControls,
    visible,
    refresh,
  };
}