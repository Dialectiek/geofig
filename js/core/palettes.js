// Colour spectrums and classification, shared by every layer (areas, buildings, future sources).
import { quantile } from './util.js';
import { CONFIG } from './config.js';
import { t } from './i18n.js';

export function hslToHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return '#' + [f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

// Light ends of magma/inferno/plasma are cut before near-white (white = "suppressed for privacy" on the area map).
export const PALETTES = {
  // Geofig house spectrum "Fig": aubergine → fig purple → plum → brick → amber → gold → cream; between magma and
  // the earlier Fig, built in OKLCH with even lightness steps. figcb: colour-blind safe (aubergine → indigo → blue
  // → teal → olive → yellow, cividis-like); adjacent steps stay apart under protan/deutan/tritan simulation.
  fig: ['#220433', '#560553', '#882359', '#b54648', '#d67047', '#e9a35e', '#f5d297'],
  cb: ['#280432', '#342563', '#335085', '#357d8d', '#829f5b', '#c7b84b', '#fce260'],
  magma: ['#0e0b2b', '#400f74', '#762181', '#ad347c', '#e34e65', '#fb8761', '#fec68a'],
  cyan: [72, 63, 54, 45, 36, 27, 18].map((l) => hslToHex(193, 100, l)),   // TU Delft cyan, light -> dark
  viridis: ['#440154', '#443983', '#31688e', '#21918c', '#35b779', '#90d743', '#fde725'],
  inferno: ['#10092d', '#470b6a', '#7d1e6d', '#b3325a', '#e15635', '#f98c0a', '#f8cd37'],
  plasma: ['#2a0593', '#6700a8', '#9c179e', '#c5407e', '#e4695e', '#f9983e', '#fcce25'],
  whiteblack: ['#f7f7f7', '#d9d9d9', '#b8b8b8', '#969696', '#737373', '#4d4d4d', '#1f1f1f'],
};
export const PALETTE_LABELS = {
  fig: 'Fig', cb: t('Colour-blind friendly'), magma: 'Magma', cyan: t('TU Delft cyan'), viridis: 'Viridis', inferno: 'Inferno', plasma: 'Plasma', whiteblack: t('White -black'),
};
// Fixed-order categorical colours (identity), never cycled; the 8th slot is "Other".
export const CAT_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#9aa0a6'];

function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
export function interp(stops, t) {
  t = Math.min(1, Math.max(0, t));
  const pos = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(pos)), f = pos - i;
  const a = hexToRgb(stops[i]), b = hexToRgb(stops[i + 1]);
  return '#' + a.map((v, k) => Math.round(v + (b[k] - v) * f).toString(16).padStart(2, '0')).join('');
}

/**
 * Build a colour scale for numeric values.
 * opts: { colors, classify: 'quantile'|'equal'|'continuous', domain?: [min,max], nClasses? }
 * returns { type: 'classes'|'continuous'|'empty', color(v), norm(v), domain, breaks?, colors?, min?, max?, sig }
 */
export function buildScale(values, opts) {
  if (!values.length) return { type: 'empty' };
  const sorted = values.slice().sort((a, b) => a - b);
  const colors = opts.colors;
  const n = opts.nClasses || CONFIG.N_CLASSES;
  const domain = opts.domain || [quantile(sorted, 0.02), quantile(sorted, 0.98)];
  const norm = (v) => (domain[1] > domain[0] ? Math.min(1, Math.max(0, (v - domain[0]) / (domain[1] - domain[0]))) : 0.5);
  const sig = domain.map((d) => Number(d.toPrecision(2))).join(',');   // changes only when the range really moves
  if (opts.classify === 'continuous') return { type: 'continuous', domain, norm, sig, color: (v) => interp(colors, norm(v)) };
  let breaks = [];
  if (opts.classify === 'equal') for (let i = 1; i < n; i++) breaks.push(domain[0] + ((domain[1] - domain[0]) * i) / n);
  else { for (let i = 1; i < n; i++) breaks.push(quantile(sorted, i / n)); breaks = [...new Set(breaks)]; }
  const k = breaks.length + 1;
  const classColors = k === colors.length ? colors : Array.from({ length: k }, (_, i) => interp(colors, k === 1 ? 0.5 : i / (k - 1)));
  const classOf = (v) => { let i = 0; while (i < breaks.length && v >= breaks[i]) i++; return i; };
  return { type: 'classes', breaks, colors: classColors, domain, norm, sig, min: sorted[0], max: sorted[sorted.length - 1], color: (v) => classColors[classOf(v)] };
}

/** The same scale (class breaks, domain) with other colours: used when the spectrum changes while the scale is locked. */
export function recolorScale(scale, colors) {
  if (scale?.type === 'continuous') return { ...scale, color: (v) => interp(colors, scale.norm(v)) };
  if (scale?.type !== 'classes') return scale;
  const k = scale.colors.length;
  const classColors = k === colors.length ? colors : Array.from({ length: k }, (_, i) => interp(colors, k === 1 ? 0.5 : i / (k - 1)));
  const classOf = (v) => { let i = 0; while (i < scale.breaks.length && v >= scale.breaks[i]) i++; return i; };
  return { ...scale, colors: classColors, color: (v) => classColors[classOf(v)] };
}

/** Legend rows as data, for drawn legends such as the exported figure: { rows: [{ color, label }], gradient? }. */
export function scaleLegendRows(scale, f, unit = '', gradientColors = null) {
  if (scale?.type === 'continuous') return { rows: [], gradient: { colors: gradientColors || [], from: `≤ ${f(scale.domain[0])}`, to: `≥ ${f(scale.domain[1])}${unit}` } };
  if (scale?.type !== 'classes') return { rows: [] };
  const edges = [scale.min, ...scale.breaks, scale.max];
  return { rows: scale.colors.map((c, i) => {
    const last = i === scale.colors.length - 1;
    return { color: c, label: i === 0 ? `< ${f(edges[1])}` : last ? `≥ ${f(edges[i])}${unit}` : `${f(edges[i])} – ${f(edges[i + 1])}` };
  }) };
}

/** Legend rows (HTML) for a scale built by buildScale. f(v) formats a value; unit is appended to the last row. */
export function scaleLegendHtml(scale, f, unit = '', gradientColors = null) {
  if (scale.type === 'continuous') {
    return `<div class="gradient" style="background:linear-gradient(90deg,${(gradientColors || []).join(',')})"></div>
      <div class="grad-ticks"><span>≤ ${f(scale.domain[0])}</span><span>≥ ${f(scale.domain[1])}${unit}</span></div>`;
  }
  if (scale.type !== 'classes') return '';
  const edges = [scale.min, ...scale.breaks, scale.max];
  return scale.colors.map((c, i) => {
    const last = i === scale.colors.length - 1;
    const label = i === 0 ? `< ${f(edges[1])}` : last ? `≥ ${f(edges[i])}${unit}` : `${f(edges[i])} – ${f(edges[i + 1])}`;
    return `<div class="legend-row"><span class="sw" style="background:${c}"></span>${label}</div>`;
  }).join('');
}