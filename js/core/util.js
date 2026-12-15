import { locale } from './i18n.js';
// Small helpers shared by all modules.
export const $ = (id) => document.getElementById(id);
export const NUM_FMT = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });   // numbers in the interface language
export const rad = (d) => (d * Math.PI) / 180;
export const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const numOrU = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v));

export function quantile(sorted, q) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

// fmt: full value with unit; fmtShort: compact (legend ticks, histogram axes). `d` = { unit, decimals }.
export function fmt(v, d) {
  if (!Number.isFinite(v)) return '–';
  return new Intl.NumberFormat(locale, { minimumFractionDigits: d.decimals || 0, maximumFractionDigits: d.decimals || 0 }).format(v) + (d.unit || '');
}
export function fmtShort(v, d) {
  if (!Number.isFinite(v)) return '–';
  const a = Math.abs(v), dec = d.decimals || 0;
  const digits = a >= 100 ? 0 : a >= 10 ? Math.min(1, dec) : Math.max(1, dec);
  return new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(v);
}

export function debounce(fn, ms) {
  let t = null;
  const wrapped = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  wrapped.now = (...args) => { clearTimeout(t); fn(...args); };
  return wrapped;
}

// Distance in km between lon/lat points (equirectangular; fine at NL scale).
export function distKm(lon1, lat1, lon2, lat2) {
  return Math.hypot((lon1 - lon2) * 111.2 * Math.cos(rad((lat1 + lat2) / 2)), (lat1 - lat2) * 111.2);
}

// Bounding box (lon/lat) of radius rKm around a point.
export function boxAround(lon, lat, rKm) {
  const dLat = rKm / 111.2, dLon = rKm / (111.2 * Math.cos(rad(lat)));
  return { west: lon - dLon, east: lon + dLon, south: lat - dLat, north: lat + dLat };
}