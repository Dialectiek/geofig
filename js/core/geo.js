// Geometry helpers for GeoJSON polygons (lon/lat).
import { rad } from './util.js';

export function ringArea(c) {
  const R = 6378137; let a = 0;
  for (let i = 0, n = c.length; i < n; i++) {
    const p1 = c[i], p2 = c[(i + 1) % n];
    a += (rad(p2[0]) - rad(p1[0])) * (2 + Math.sin(rad(p1[1])) + Math.sin(rad(p2[1])));
  }
  return Math.abs((a * R * R) / 2);
}

// Planar centroid of a ring in degrees (fine at postcode scale).
export function ringCentroid(r) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const [x0, y0] = r[i], [x1, y1] = r[(i + 1) % n];
    const f = x0 * y1 - x1 * y0;
    a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  if (Math.abs(a) < 1e-14) return r[0];
  return [cx / (3 * a), cy / (3 * a)];
}

export const polygonsOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []);

// Area (km²), bbox and centroid (of the largest part) of a (Multi)Polygon.
export function featureMeta(geom) {
  let area = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, best = null, bestA = -1;
  for (const poly of polygonsOf(geom)) {
    const outerA = poly[0] ? ringArea(poly[0]) : 0;
    if (outerA > bestA) { bestA = outerA; best = poly[0]; }
    poly.forEach((r, i) => { area += i === 0 ? ringArea(r) : -ringArea(r); });
    for (const [x, y] of poly[0] || []) {
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  return { areaKm2: area / 1e6, bbox: [minX, minY, maxX, maxY], centroid: best ? ringCentroid(best) : null };
}

export const bboxIntersects = (b, a) => !(b[2] < a.west || b[0] > a.east || b[3] < a.south || b[1] > a.north);

// Ring -> Cartesian3[] (closing point and consecutive duplicates removed); null if degenerate.
export function ringPositions(Cesium, ring, h = 0) {
  const pts = [];
  for (const [x, y] of ring) {
    const last = pts[pts.length - 1];
    if (!last || last[0] !== x || last[1] !== y) pts.push([x, y]);
  }
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
  if (pts.length < 3) return null;
  return Cesium.Cartesian3.fromDegreesArrayHeights(pts.flatMap(([x, y]) => [x, y, h]));
}
