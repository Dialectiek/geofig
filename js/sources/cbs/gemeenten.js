// Municipalities (gemeenten) from CBS Gebiedsindelingen via PDOK (generalised boundaries, one set per year).
// Used by the CBS export to select the postcode areas of one municipality.
import { featureMeta, polygonsOf } from '../../core/geo.js';

const API = 'https://api.pdok.nl/cbs/gebiedsindelingen/ogc/v1/collections/gemeente_gegeneraliseerd/items';

export function createGemeenten({ net }) {
  const cache = new Map();   // year -> Promise<[{ code, name, year, geometry, bbox }]>

  const pick = (p, keys) => { for (const k of keys) if (p[k] != null && p[k] !== '') return p[k]; return undefined; };
  function toItem(f) {
    const p = f.properties || {};
    const code = String(pick(p, ['statcode', 'gemeentecode', 'code']) ?? '');
    const name = String(pick(p, ['statnaam', 'gemeentenaam', 'naam']) ?? code);
    if (!code || !f.geometry) return null;
    return { code, name, year: Number(pick(p, ['jaarcode', 'jaar'])) || null, geometry: f.geometry, bbox: featureMeta(f.geometry).bbox };
  }
  async function fetchAll(url) {
    const out = [];
    await net.fetchAllPages(url, 'cbs', (features) => { for (const f of features) { const it = toItem(f); if (it) out.push(it); } }, 20);
    return out;
  }
  // Municipalities of `year`; if that year is not available yet, the most recent year the service has.
  function list(year) {
    if (!cache.has(year)) {
      cache.set(year, (async () => {
        let items = await fetchAll(`${API}?f=json&limit=1000&jaarcode=${year}`);
        if (!items.length) {   // year not (yet) available, or the filter is ignored: take the latest per code
          const all = await fetchAll(`${API}?f=json&limit=1000`);
          const latest = Math.max(...all.map((g) => g.year || 0));
          items = all.filter((g) => (g.year || 0) === latest);
        }
        const seen = new Set();
        return items.filter((g) => !seen.has(g.code) && seen.add(g.code)).sort((a, b) => a.name.localeCompare(b.name, 'nl'));
      })().catch((e) => { cache.delete(year); throw e; }));
    }
    return cache.get(year);
  }
  return { list };
}

// Point-in-(multi)polygon, even-odd rule (holes handled). pt = [lon, lat].
export function pointInGeometry(pt, geometry) {
  const [x, y] = pt;
  let inside = false;
  for (const poly of polygonsOf(geometry)) {
    for (const ring of poly) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
  }
  return inside;
}
