// Export panel ("Export" tab of the right panel). Source-agnostic: sources and layers register "exporters"; each one
// becomes a card with its own options, and one Export button writes one file per ticked (and available) exporter.
// Rows are serialised as they arrive, so a file that would pass CONFIG.EXPORT_MAX_MB is stopped early.
// Other panels can add a section under the exports with addSection(el) (the "Share" section does).
//
// An exporter (reference: sources/cbs/export.js, layers/buildings.js):
//   { key, label, order?,                           // 'cbs', 'CBS areas', card order (default 100)
//     available(): { ok, reason? },                 // e.g. buildings only when zoomed in and switched on
//     scopes(): [{ key, label }],                   // where to take the items from ('view', 'nl-pc6', …)
//     fieldSets?(): [{ key, label }],               // optional choice of attributes
//     geometries?(): [{ key, label }],              // optional choice of geometry (first = default)
//     options?(opts): [{ key, label, items: [{ key, label }] | null, placeholder?, default? }]   // extra selects, e.g. a
//                                                   // municipality; items null = still loading
//     validate?(opts): string|null,                 // reason the export cannot start (e.g. nothing chosen)
//     attach?({ refresh }),                         // called once; refresh() redraws the cards (after async loads)
//     status?(opts): string,                        // short line kept in view, e.g. which filter applies
//     note?(opts): string,                          // explanation, behind the (i) next to the card title
//     warning?(opts): string|null,                  // shown highlighted, e.g. "very large file"
//     columns(opts): string[],                      // property names, in order (CSV header)
//     fileName(opts): string,                       // without extension
//     meta?(opts): object,                          // written as "geofig" member of the GeoJSON
//     collect(opts, emit, progress, signal): Promise<void>    // row exports (GeoJSON / CSV)
//     produce?(opts, progress, signal): Promise<{ blob, ext }> }  // or a ready-made file (e.g. the map figure)
//        emit({ properties, geometry|null }) per row; progress(text); throw / check signal.aborted to stop.
import { CONFIG } from '../config.js';
import { NUM_FMT, esc, debounce } from '../util.js';
import { t } from '../i18n.js';

class TooLarge extends Error {}

export function createExportPanel({ ui, bus }) {
  const exporters = [];
  const opts = new Map();          // key -> { on, scope, fields, geometry }
  let format = 'geojson';
  let running = null;              // AbortController while exporting

  const root = document.createElement('section');
  root.className = 'block';
  root.id = 'exp-block';
  root.innerHTML = `
    <h2>${t('Export & Share')}</h2>
    <div id="exp-files"></div>
    <div class="lbl lbl-row" style="margin-top:12px">${t('Tables (areas, buildings)')}${ui.info(t('Exports the attributes of the features (not their shapes, unless you choose a geometry). The active filter applies.'))}</div>
    <div class="seg" id="exp-format" role="radiogroup" aria-label="${t('Table format')}">
      <button type="button" role="radio" data-fmt="geojson" aria-checked="true">GeoJSON</button>
      <button type="button" role="radio" data-fmt="csv" aria-checked="false">CSV</button>
    </div>
    <div id="exp-cards"></div>
    <div class="flt-actions">
      <button id="exp-go" type="button" class="exp-go">${t('Export')}</button>
      <button id="exp-cancel" type="button" hidden>${t('Cancel')}</button>
      ${ui.info(t('Files above {mb} MB are refused: add a filter, pick fewer attributes or export in view.', { mb: CONFIG.EXPORT_MAX_MB }))}
    </div>
    <p class="exp-msg" id="exp-msg" role="status"></p>`;
  ui.right.addTab('export', t('Export & Share'), root);
  const q = (s) => root.querySelector(s);
  const cardsEl = q('#exp-cards'), filesEl = q('#exp-files'), msg = q('#exp-msg'), go = q('#exp-go'), cancel = q('#exp-cancel');
  const say = (text, kind = '') => { msg.textContent = text; msg.className = `exp-msg ${kind}`; };

  const select = (name, list, sel) => `<select data-k="${name}">${list.map((o) => `<option value="${o.key}"${o.key === sel ? ' selected' : ''}>${esc(t(o.label))}</option>`).join('')}</select>`;
  function optsOf(x) {
    let o = opts.get(x.key);
    if (!o) { o = { on: x.defaultOn ?? true, scope: x.scopes()[0]?.key, fields: x.fieldSets?.()[0]?.key, geometry: x.geometries?.()[0]?.key }; opts.set(x.key, o); }
    return { ...o, format };
  }
  // ready-made files (map figure) sit above the table format choice, which does not apply to them
  function render() {
    const files = exporters.filter((x) => x.produce), tables = exporters.filter((x) => !x.produce);
    filesEl.innerHTML = files.map(card).join('');
    cardsEl.innerHTML = tables.length ? tables.map(card).join('') : `<p class="note">${t('Nothing to export yet.')}</p>`;
  }
  function card(x) {
    const o = optsOf(x), av = x.available();
    const row = (label, html) => `<label class="exp-row"><span>${label}</span>${html}</label>`;
    // a single area is not a choice: its description joins the explanation behind the (i)
    const single = x.scopes().length > 1 ? '' : t(x.scopes()[0]?.label || '');
    const tip = [single, x.note?.(o) || ''].filter(Boolean).join('\n\n');
    const status = x.status?.(o) || '';
    return `<div class="exp-card${av.ok ? '' : ' off'}" data-key="${x.key}">
      <label class="check exp-title"><input type="checkbox" data-k="on"${o.on ? ' checked' : ''}${av.ok ? '' : ' disabled'}> ${esc(t(x.label))}${ui.info(tip, t('About {what}', { what: t(x.label) }))}</label>
      ${av.ok ? '' : `<p class="note exp-reason">${esc(av.reason || t('Not available right now.'))}</p>`}
      <div class="exp-opts"${av.ok ? '' : ' hidden'}>
        ${x.scopes().length > 1 ? row(t('Area'), select('scope', x.scopes(), o.scope)) : ''}
        ${(x.options?.(o) || []).map((sp) => row(esc(t(sp.label)), sp.items
          ? `<select data-k="${sp.key}">${sp.default === undefined ? `<option value="">${esc(t(sp.placeholder || 'Choose…'))}</option>` : ''}${sp.items.map((it) => `<option value="${esc(it.key)}"${it.key === (o[sp.key] ?? sp.default) ? ' selected' : ''}>${esc(t(it.label))}</option>`).join('')}</select>`
          : `<select disabled><option>${esc(t(sp.placeholder || 'Loading…'))}</option></select>`)).join('')}
        ${x.fieldSets ? row(t('Attributes'), select('fields', x.fieldSets(), o.fields)) : ''}
        ${x.geometries && format === 'geojson' ? row(t('Geometry'), select('geometry', x.geometries(), o.geometry)) : ''}
        ${x.warning?.(o) ? `<p class="exp-warn" role="note">⚠ ${esc(x.warning(o))}</p>` : ''}
        ${status ? `<p class="note exp-note">${esc(status)}</p>` : ''}
      </div>
    </div>`;
  }
  const renderSoon = debounce(render, 250);
  root.addEventListener('change', (e) => {
    const card = e.target.closest('.exp-card'); if (!card) return;
    const o = opts.get(card.dataset.key);
    const k = e.target.dataset.k;
    if (k === 'on') o.on = e.target.checked; else if (k) o[k] = e.target.value;
    render();
  });
  root.querySelectorAll('#exp-format button').forEach((b) => b.addEventListener('click', () => {
    format = b.dataset.fmt;
    root.querySelectorAll('#exp-format button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    render();
  }));
  bus.on('right:tab', ({ key }) => { if (key === 'export') render(); });
  bus.on('camera:moved', () => { if (!root.hidden && !running) renderSoon(); });
  bus.on('source:toggled', () => { if (!running) renderSoon(); });

  // ---------------------------------------------------------------- writing
  const csvCell = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  async function runOne(x, signal) {
    const o = optsOf(x);
    if (x.produce) {   // ready-made file
      const { blob, ext } = await x.produce(o, (t) => say(`${x.label}: ${t}`), signal);
      if (signal.aborted) throw new DOMException('cancelled', 'AbortError');
      if (blob.size > CONFIG.EXPORT_MAX_MB * 1048576) throw new TooLarge();
      download(blob, `${x.fileName(o)}.${ext}`);
      return { n: 1, mb: blob.size / 1048576, name: `${x.fileName(o)}.${ext}`, file: true };
    }
    const cols = x.columns(o);
    const limit = CONFIG.EXPORT_MAX_MB * 1024 * 1024;
    const chunks = [];
    let bytes = 0, n = 0;
    const push = (s) => { bytes += s.length; if (bytes > limit) throw new TooLarge(); chunks.push(s); };
    if (format === 'csv') push(`${cols.map(csvCell).join(',')}\n`);
    else push(`{"type":"FeatureCollection","name":${JSON.stringify(x.fileName(o))},"geofig":${JSON.stringify({ ...(x.meta?.(o) || {}), exported: new Date().toISOString() })},"features":[\n`);
    const emit = (row) => {
      const p = row.properties;
      if (format === 'csv') push(`${cols.map((c) => csvCell(p[c])).join(',')}\n`);
      else {
        const props = {}; for (const c of cols) props[c] = p[c] ?? null;
        push(`${n ? ',\n' : ''}${JSON.stringify({ type: 'Feature', geometry: row.geometry || null, properties: props })}`);
      }
      n++;
    };
    const progress = (t) => say(`${x.label}: ${t}`);
    await x.collect(o, emit, progress, signal);
    if (signal.aborted) throw new DOMException('cancelled', 'AbortError');
    if (format !== 'csv') push('\n]}\n');
    const ext = format === 'csv' ? 'csv' : 'geojson';
    const blob = new Blob(chunks, { type: format === 'csv' ? 'text/csv' : 'application/geo+json' });
    download(blob, `${x.fileName(o)}.${ext}`);
    return { n, mb: blob.size / 1048576, name: `${x.fileName(o)}.${ext}` };
  }
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  go.addEventListener('click', async () => {
    const todo = exporters.filter((x) => optsOf(x).on && x.available().ok);
    if (!todo.length) { say(t('Nothing selected that can be exported right now.'), 'bad'); return; }
    for (const x of todo) { const err = x.validate?.(optsOf(x)); if (err) { say(`${t(x.label)}: ${err}`, 'bad'); return; } }
    running = new AbortController();
    go.disabled = true; cancel.hidden = false;
    const done = [];
    try {
      for (const x of todo) {
        try {
          const r = await runOne(x, running.signal);
          done.push(`${r.name}: ${r.file ? '' : `${t('{n} features', { n: NUM_FMT.format(r.n) })}, `}${r.mb < 0.1 ? '<0.1' : r.mb.toFixed(1)} MB`);
        } catch (e) {
          if (e instanceof TooLarge) { say(t('{what}: file too large (over {mb} MB). Add a filter, pick fewer attributes or export in view only.', { what: t(x.label), mb: CONFIG.EXPORT_MAX_MB }), 'bad'); return; }
          throw e;
        }
      }
      say(t('Exported {files}.', { files: done.join(' · ') }), 'good');
    } catch (e) {
      say(e.name === 'AbortError' || running.signal.aborted ? t('Export cancelled.') : t('Export failed: {error}', { error: e.message || e }), 'bad');
    } finally {
      running = null; go.disabled = false; cancel.hidden = true;
      ui.progress('export', 0, 0);
    }
  });
  cancel.addEventListener('click', () => running?.abort());

  return {
    addExporter(x) { exporters.push(x); x.attach?.({ refresh: () => { if (!running) render(); } }); exporters.sort((a, b) => (a.order ?? 100) - (b.order ?? 100)); render(); },
    refresh: render,
    addSection(el) { root.appendChild(el); },
  };
}