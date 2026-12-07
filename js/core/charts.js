// Small chart helpers for the dock cards, usable by any source.
import { quantile } from './util.js';

/** Row of stat tiles: items = [{ v, k }] (value, caption). */
export const statTilesHtml = (items) => `<div class="stats">${items.map((s) => `<div class="stat"><div class="v">${s.v}</div><div class="k">${s.k}</div></div>`).join('')}</div>`;

/**
 * Histogram of sorted numeric values as an SVG string ('' when there is too little data).
 * opts: { colorOf(v), f(v) (axis format), unit, label, itemLabel, marker?: number, markerLabel?: string, bins? }
 */
export function histogramSvg(vals, opts) {
  if (vals.length < 2 || !opts.colorOf) return '';
  const lo = quantile(vals, 0.005), hi = quantile(vals, 0.995);
  if (!(hi > lo)) return '';
  const f = opts.f, unit = opts.unit || '';
  const nb = opts.bins || 24, w = 300, h = 120, pad = { l: 4, r: 4, t: 16, b: 18 };
  const bins = new Array(nb).fill(0);
  for (const v of vals) bins[Math.min(nb - 1, Math.max(0, Math.floor(((v - lo) / (hi - lo)) * nb)))]++;
  const maxC = Math.max(...bins), bw = (w - pad.l - pad.r) / nb;
  let svg = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Distribution of ${opts.label} in view">`;
  svg += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${h - pad.b}" y2="${h - pad.b}" stroke="#d0d0cc"/>`;
  bins.forEach((c, i) => {
    if (!c) return;
    const bh = ((h - pad.t - pad.b) * c) / maxC;
    const x = pad.l + i * bw + 1, y = h - pad.b - bh;
    const a = lo + ((hi - lo) * i) / nb, b = lo + ((hi - lo) * (i + 1)) / nb;
    svg += `<rect class="bar" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="${opts.colorOf((a + b) / 2)}"><title>${f(a)} – ${f(b)}${unit}: ${c} ${opts.itemLabel || ''}</title></rect>`;
  });
  if (opts.marker != null && Number.isFinite(opts.marker)) {
    const t = Math.min(1, Math.max(0, (opts.marker - lo) / (hi - lo)));
    const mx = pad.l + t * (w - pad.l - pad.r);
    const anchor = t > 0.8 ? 'end' : t < 0.2 ? 'start' : 'middle';
    svg += `<line x1="${mx}" x2="${mx}" y1="${pad.t - 4}" y2="${h - pad.b}" stroke="#191919" stroke-width="2"/>`;
    if (opts.markerLabel) svg += `<text x="${mx}" y="${pad.t - 6}" text-anchor="${anchor}" font-size="10" font-weight="600" fill="#191919">${opts.markerLabel}</text>`;
  }
  svg += `<text class="axis" x="${pad.l}" y="${h - 4}">${f(lo)}</text>`;
  svg += `<text class="axis" x="${w - pad.r}" y="${h - 4}" text-anchor="end">${f(hi)}${unit}</text></svg>`;
  return `<div class="hist">${svg}</div>`;
}
