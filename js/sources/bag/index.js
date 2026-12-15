// BAG source (PDOK OGC API): attributes per building (pand) — construction year, use, units, status — plus floor
// area from the verblijfsobjecten. An attribute provider for the shared building layer (it draws no geometry
// itself). BAG records are fetched for the area around the view centre when the camera is low enough and the
// chosen colour feature (or the year filter) needs them; they are joined on the 16-digit pand identificatie.
import { boxAround, numOrU, NUM_FMT, esc } from '../../core/util.js';
import './lang.js';
import { t } from '../../core/i18n.js';

const BAG = {
  API: 'https://api.pdok.nl/kadaster/bag/ogc/v2/collections',
  ATTR_HEIGHT: 3500,              // m; attributes are fetched below this camera height
  TILE_X: 0.01, TILE_Y: 0.006,    // ~680 x 670 m per request tile
  PAGE_LIMIT: 1000,
  CONCURRENCY: 3,
  MAX_TILES: 60,
};

const USE_CATS = [['woonfunctie', t('Residential')], ['mixed', t('Residential + other')], ['kantoorfunctie', t('Office')],
  ['winkelfunctie', t('Retail')], ['industriefunctie', t('Industry')], ['bijeenkomstfunctie', t('Assembly')],
  ['onderwijs/zorg', t('Education / health')], ['other', t('Other / no units')]];
const STATUS_CATS = [['Pand in gebruik', t('In use')], ['Pand in gebruik (niet ingemeten)', t('In use (not surveyed)')],
  ['Verbouwing pand', t('Renovation')], ['Bouw gestart', t('Under construction')], ['Bouwvergunning verleend', t('Building permit')],
  ['Sloopvergunning verleend', t('Demolition permit')], ['Pand buiten gebruik', t('Out of use')], ['other', t('Other')]];
function useCategory(g) {
  const parts = String(g || '').toLowerCase().split(/[,;|]/).map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return 'other';
  if (parts.includes('woonfunctie')) return parts.length > 1 ? 'mixed' : 'woonfunctie';
  if (['kantoorfunctie', 'winkelfunctie', 'industriefunctie', 'bijeenkomstfunctie'].includes(parts[0])) return parts[0];
  if (parts[0] === 'onderwijsfunctie' || parts[0] === 'gezondheidszorgfunctie') return 'onderwijs/zorg';
  return 'other';
}
const statusCategory = (st) => (STATUS_CATS.some(([k]) => k === st) ? st : 'other');
export const id16Of = (v) => (String(v ?? '').match(/\d{16}/) || [])[0];

export function createBagSource({ ui, net, sources, view, buildings }) {
  const recs = new Map();       // pand id16 -> { bouwjaar, status, gebruiksdoel, aantal_verblijfsobjecten, opp, vboN }
  const byUuid = new Map(), vboSeen = new Set(), tiles = new Map();
  let queue = [], active = 0;
  const on = () => sources.isEnabled('bag');

  // Colour features. get(record, feature, layer) — layer.geometryYear(f): year carried by the geometry (3DBAG).
  // `bag: true` = needs BAG records; `vbo: true` = also verblijfsobjecten.
  // raw: the BAG attribute name shown in menus and the Selected tab; src: how the value is made, if not one attribute.
  const FEATURES = [
    { key: 'bouwjaar', raw: 'bouwjaar', src: t('3DBAG oorspronkelijkbouwjaar where the 3D tiles carry it'), label: t('Construction year'), type: 'num', isYear: true, get: (b, f, layer) => layer.geometryYear(f) ?? numOrU(b?.bouwjaar) },
    { key: 'units', raw: 'aantal_verblijfsobjecten', label: t('Units per building (verblijfsobjecten)'), type: 'num', bag: true, get: (b) => numOrU(b?.aantal_verblijfsobjecten) },
    { key: 'use', raw: 'gebruiksdoel', label: t('Use (gebruiksdoel)'), type: 'cat', cats: USE_CATS, bag: true, get: (b) => (b ? useCategory(b.gebruiksdoel) : undefined) },
    { key: 'status', raw: 'status', label: t('Status'), type: 'cat', cats: STATUS_CATS, bag: true, get: (b) => (b ? statusCategory(b.status) : undefined) },
    { key: 'area', raw: 'oppervlakte', src: t('sum over the verblijfsobjecten'), label: t('Floor area, total (m²)'), type: 'num', unit: ' m²', bag: true, vbo: true, get: (b) => (b && b.vboN ? b.opp : undefined) },
    { key: 'area_unit', raw: 'oppervlakte', src: t('sum ÷ number of verblijfsobjecten'), label: t('Floor area per unit (m²)'), type: 'num', unit: ' m²', bag: true, vbo: true, get: (b) => (b && b.vboN ? b.opp / b.vboN : undefined) },
  ];

  // ---------------------------------------------------------------- loading
  const wants = (c) => on() && c.visible && (c.def.provider === provider && (c.def.bag || !c.hasGeometryYear)
    || (c.yearCut !== null && !c.hasGeometryYear));
  function clearQueue() { for (const t of queue) tiles.delete(t.key); queue = []; }
  function update(c, force = false) {   // force: load for the export regardless of the colour feature
    if (!on()) { clearQueue(); return; }
    if ((!force && !wants(c)) || c.height > BAG.ATTR_HEIGHT) return;
    const g = view.cameraGround();
    if (!g) return;
    const a = boxAround(g.lon, g.lat, Math.min(2.2, Math.max(0.4, (c.height / 1000) * 0.9)));
    const x0 = Math.floor(a.west / BAG.TILE_X), x1 = Math.floor(a.east / BAG.TILE_X);
    const y0 = Math.floor(a.south / BAG.TILE_Y), y1 = Math.floor(a.north / BAG.TILE_Y);
    const withVbo = force || (c.def.provider === provider && !!c.def.vbo);
    clearQueue();
    const cx = g.lon / BAG.TILE_X, cy = g.lat / BAG.TILE_Y;
    const list = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      list.push({ kind: 'pand', x, y });
      if (withVbo) list.push({ kind: 'vbo', x, y });
    }
    list.sort((p, q) => Math.hypot(p.x + 0.5 - cx, p.y + 0.5 - cy) - Math.hypot(q.x + 0.5 - cx, q.y + 0.5 - cy) || (p.kind === 'pand' ? -1 : 1));
    for (const t of list.slice(0, BAG.MAX_TILES)) {
      const key = `${t.kind}|${t.x}|${t.y}`;
      if (tiles.has(key)) continue;
      tiles.set(key, 'queued');
      queue.push({ ...t, key });
    }
    pump();
  }
  function pump() {
    while (active < BAG.CONCURRENCY && queue.length) {
      const t = queue.shift();
      active++;
      tiles.set(t.key, 'loading');
      loadTile(t)
        .then(() => { tiles.set(t.key, 'done'); buildings.changed(); })
        .catch(() => { tiles.delete(t.key); })
        .finally(() => { active--; pump(); });
    }
  }
  async function loadTile({ kind, x, y }) {
    const bbox = [x * BAG.TILE_X, y * BAG.TILE_Y, (x + 1) * BAG.TILE_X, (y + 1) * BAG.TILE_Y].map((v) => v.toFixed(5)).join(',');
    const url = `${BAG.API}/${kind === 'pand' ? 'pand' : 'verblijfsobject'}/items?f=json&limit=${BAG.PAGE_LIMIT}&bbox=${bbox}`;
    await net.fetchAllPages(url, 'bag', (features) => {
      for (const f of features) {
        const p = f.properties || {};
        if (kind === 'pand') {
          const id = id16Of(p.identificatie);
          if (!id) continue;
          const rec = recs.get(id) || { opp: 0, vboN: 0 };
          Object.assign(rec, { bouwjaar: p.bouwjaar, status: p.status, gebruiksdoel: p.gebruiksdoel, aantal_verblijfsobjecten: p.aantal_verblijfsobjecten });
          recs.set(id, rec);
          if (f.id) byUuid.set(String(f.id), id);
        } else {
          const vid = p.identificatie || f.id;
          if (!vid || vboSeen.has(vid)) continue;
          const opp = numOrU(p.oppervlakte);
          const refs = Array.isArray(p.pand) ? p.pand : p.pand ? [p.pand] : [];
          if (opp === undefined || !refs.length) continue;
          vboSeen.add(vid);
          for (const ref of refs) {
            const id = id16Of(ref) || byUuid.get(String(ref).split('/').pop());
            if (!id) continue;
            const rec = recs.get(id) || { opp: 0, vboN: 0 };
            rec.opp += opp / refs.length; rec.vboN += 1;
            recs.set(id, rec);
          }
        }
      }
    }, 50);
  }

  // ---------------------------------------------------------------- provider for the building layer
  const provider = {
    key: 'bag', group: 'BAG', sourceKey: 'bag',
    features: () => FEATURES,
    record: (id) => (on() ? recs.get(id) : undefined),
    yearOf: (id) => numOrU(on() ? recs.get(id)?.bouwjaar : undefined),
    update,
    note(c) {
      if (c.def.provider === provider && c.def.bag && !on()) return t('BAG source is switched off: “{name}” shows as no value.', { name: c.def.label });
      if (c.def.provider === provider && c.def.bag && c.height > BAG.ATTR_HEIGHT) return t('Zoom in below ~{km} km to load BAG attributes for “{name}”.', { km: BAG.ATTR_HEIGHT / 1000, name: c.def.label });
      if (!on()) return null;
      return t(active || queue.length ? '{n} BAG buildings with attributes loaded (loading…).' : '{n} BAG buildings with attributes loaded.', { n: NUM_FMT.format(recs.size) });
    },
    exportColumns: () => ['bag_bouwjaar', 'bag_status', 'bag_gebruiksdoel', 'bag_verblijfsobjecten', 'bag_oppervlakte_m2'],
    exportProps(id) {
      const b = on() ? recs.get(id) : null;
      if (!b) return {};
      return { bag_bouwjaar: numOrU(b.bouwjaar) ?? null, bag_status: b.status ?? null, bag_gebruiksdoel: b.gebruiksdoel ?? null,
        bag_verblijfsobjecten: numOrU(b.aantal_verblijfsobjecten) ?? null, bag_oppervlakte_m2: b.vboN ? Math.round(b.opp) : null };
    },
    // Export: fetch BAG panden + verblijfsobjecten around the view and wait until done (max 60 s).
    prepare(signal) {
      const h = view.cameraHeight();
      if (!on() || h > BAG.ATTR_HEIGHT) return Promise.resolve();
      update({ visible: true, def: {}, yearCut: null, hasGeometryYear: true, height: h }, true);
      const t0 = Date.now();
      return new Promise((resolve) => {
        const tick = () => (!active && !queue.length) || signal?.aborted || Date.now() - t0 > 60000 ? resolve() : setTimeout(tick, 300);
        tick();
      });
    },
    detailHtml(id) {
      const b = on() ? recs.get(id) : null;
      const row = (label, v, raw) => `<tr><td><span class="vn"><span class="k">${raw}</span><span class="d">${label}</span></span></td><td>${v ?? '<span class="code">n/a</span>'}</td></tr>`;
      let html = '<table class="detail-table">';
      if (b) {
        html += row(t('Construction year'), esc(b.bouwjaar), 'bouwjaar') + row(t('Status'), esc(b.status), 'status') + row(t('Use'), esc(b.gebruiksdoel), 'gebruiksdoel')
          + row(t('Units'), esc(b.aantal_verblijfsobjecten), 'aantal_verblijfsobjecten')
          + row(t('Floor area, total (m²)'), b.vboN ? NUM_FMT.format(b.opp) : undefined, 'oppervlakte');
      } else if (!on()) html += `<tr><td colspan="2" class="note">${t('BAG source is switched off.')}</td></tr>`;
      else html += `<tr><td colspan="2" class="note">${t('BAG attributes load when you zoom in below ~{km} km with a BAG colour feature (or the year filter) selected.', { km: BAG.ATTR_HEIGHT / 1000 })}</td></tr>`;
      return html + '</table>';
    },
  };
  buildings.addProvider(provider);

  // ---------------------------------------------------------------- source contract
  return {
    key: 'bag',
    title: 'BAG',
    sub: t('Buildings & units (panden, verblijfsobjecten) · via PDOK'),
    links: [
      { label: t('Dataset & metadata'), href: 'https://data.overheid.nl/dataset/10491-bag' },
      { label: 'API', href: 'https://api.pdok.nl/kadaster/bag/ogc/v2/' },
      { label: t('Licence: Public Domain Mark 1.0'), href: 'https://creativecommons.org/publicdomain/mark/1.0/' },
    ],
    attribution: t('BAG, Kadaster (public domain)'),
    check: () => net.fetchJSON(`${BAG.API}/pand/items?f=json&limit=1`, null, 8000),
    provider,
    setEnabled(enabled) { if (!enabled) clearQueue(); buildings.changed(); },
  };
}