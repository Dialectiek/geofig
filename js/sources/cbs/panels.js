// HTML for the CBS sections of the shared UI: legend, distribution in view, and the "Selected" tab.
// Pure functions: they get everything through `c` (built by sources/cbs/index.js).
import { NUM_FMT, fmt, fmtShort, quantile, esc } from '../../core/util.js';
import { scaleLegendHtml } from '../../core/palettes.js';
import { statTilesHtml, histogramSvg } from '../../core/charts.js';
import { codeStatus, INDICATORS, describeIndicator } from './indicators.js';
import { describeField } from './fields.js';
import { STATUS, CODE_WORD } from './config.js';

export const describe = (r, ind) => (r.s === 'ok' ? (r.label || fmt(r.v, ind)) : STATUS[r.s].label);

export function legendHtml(c) {
  const { S, ind } = c, level = c.L(), scale = level.scale;
  const f = (v) => fmtShort(v, ind);
  let html = `<div class="legend-title">${esc(ind.label)} · ${level.label} · ${S.year}</div><div class="legend-raw">${esc(ind.key)}</div>`;
  if (c.years.isPending(S.year)) {
    html += `<p class="note" style="margin:0 0 6px">${S.year} is not published by CBS yet. Drawn on ${c.years.dataYearFor(S.year)} boundaries, all gray.</p>`;
  } else if (scale?.type === 'continuous' || scale?.type === 'classes') {
    html += scaleLegendHtml(scale, f, ind.unit, c.palette());
  } else {
    html += '<p class="note" style="margin:0">No values loaded for this indicator in this year yet.</p>';
  }
  if (S.lock) html += `<p class="note">${level.locked ? 'Scale locked: other years and places use these same classes.' : 'Scale locks once the areas in view have loaded…'}</p>`;
  if (S.view !== 'flat' && !c.years.isPending(S.year) && scale?.domain) {
    html += `<p class="note">Height: ${f(scale.domain[0])} → 0 m, ${f(scale.domain[1])}${ind.unit} → ${NUM_FMT.format(S.maxHeight * level.heightFactor)} m.</p>`;
  }
  html += `<div class="legend-sep"></div>
    <div class="legend-row"><span class="sw secret"></span>${STATUS.secret.label}</div>
    <div class="legend-row"><span class="sw pending" style="background:${c.statusCss('pending')}"></span>${STATUS.pending.label}</div>
    <div class="legend-row"><span class="sw discontinued"></span>${STATUS.discontinued.label}</div>`;
  if (c.filterOn()) html += `<div class="legend-row"><span class="sw nomatch"></span>Does not match filter (${c.filterMode() === 'hide' ? 'hidden' : 'dimmed'})</div>`;
  if (S.palette === 'gray') html += '<p class="note">Black & white: “filled in later” is shown in amber so it is not mistaken for a gray class.</p>';
  return html;
}

/** counts = { ok, secret, pending, discontinued }, vals sorted; marker = { v, label } | null */
export function distributionHtml(c, counts, vals, marker) {
  const { ind } = c, level = c.L();
  const n = counts.ok + counts.secret + counts.pending + counts.discontinued;
  const pct = (k) => (n ? `${Math.round((counts[k] / n) * 100)}%` : '–');
  const f = (v) => fmtShort(v, ind);
  return statTilesHtml([
    { v: pct('ok'), k: 'with value' }, { v: pct('secret'), k: 'privacy (white)' }, { v: pct('pending'), k: 'later (gray)' },
    { v: f(quantile(vals, 0.5)), k: 'median' }, { v: f(quantile(vals, 0.05)), k: 'p5' }, { v: f(quantile(vals, 0.95)), k: 'p95' },
  ]) + histogramSvg(vals, {
    colorOf: level.scale?.color, f, unit: ind.unit, label: ind.label, itemLabel: level.label,
    marker: marker?.v, markerLabel: marker?.label,
  });
}

function rawCell(v) {
  const s = codeStatus(v);
  if (s === 'ok') return typeof v === 'number' ? new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 }).format(v) : esc(v);
  if (s === null) return esc(v);
  return `<span class="code">${CODE_WORD[s]} (${v ?? 'null'})</span>`;
}

/** Content of the "Selected" tab for area f (null = selection is on the other level). */
export function detailHtml(c, f, inViewVals) {
  const { S, ind } = c, level = c.L();
  if (!f) return `<p class="note" style="margin:0">The selected area is on the other level; zoom ${level.key === 'pc6' ? 'out' : 'in'} to see it again.</p>`;
  const r = level.evals.get(f.id) || { s: 'pending' };
  const pendingYear = c.years.isPending(S.year);
  const dy = c.years.dataYearFor(S.year);
  let html = `<p style="margin:0 0 4px"><b>${level.label} ${esc(f.id)}</b> · ${S.year}${pendingYear ? ` (boundaries ${dy})` : ''} · ${f._areaKm2.toFixed(f._areaKm2 < 1 ? 3 : 1)} km²</p>`;
  html += `<p style="margin:0 0 4px">${esc(ind.label)}: <b>${describe(r, ind)}</b></p>`;
  if (r.s === 'ok' && inViewVals.length) {
    let below = 0; for (const v of inViewVals) if (v < r.v) below++;
    html += `<p class="note" style="margin:0 0 8px">Higher than ${Math.round((below / inViewVals.length) * 100)}% of the ${NUM_FMT.format(inViewVals.length)} ${level.label} with a value in view (marked in the histogram).</p>`;
  }
  if (pendingYear) return html + `<p class="note">No ${S.year} figures published yet.</p>`;
  html += '<table class="detail-table">';
  for (const d of INDICATORS) {
    const x = c.evaluate(f, d, level.key);
    const sub = d.label !== d.key ? d.label : d.note;   // the readable name (a saved feature: its formula)
    html += `<tr><td title="${esc(describeIndicator(d).d)}"><span class="vn"><span class="k">${esc(d.key)}</span>${sub ? `<span class="d">${esc(sub)}</span>` : ''}</span></td><td>${x.s === 'ok' ? (x.label || fmt(x.v, d)) : `<span class="code">${CODE_WORD[x.s]}</span>`}</td></tr>`;
  }
  html += '</table><details><summary>All raw fields</summary><table class="detail-table">';
  for (const k of Object.keys(f.properties).sort()) {
    const d = describeField(k);
    html += `<tr><td><span class="vn"><span class="k">${esc(k)}</span>${d ? `<span class="d">${esc(d)}</span>` : ''}</span></td><td>${rawCell(f.properties[k])}</td></tr>`;
  }
  return html + '</table></details>';
}