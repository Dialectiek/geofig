// Exporter for the CBS areas (see core/export/panel.js for the interface).
// In view: the loaded areas of the level on screen that intersect the view. Whole NL: pages through the PDOK API
// for the chosen level and data year, filtering page by page so only matching rows are kept.
// The active CBS filter applies in both cases (percent ranges use their current value thresholds).
import { NUM_FMT } from '../../core/util.js';
import { CONFIG } from '../../core/config.js';
import { featureMeta, bboxIntersects } from '../../core/geo.js';
import { INDICATORS, indicatorByKey } from './indicators.js';
import { CBS } from './config.js';
import { createGemeenten, pointInGeometry } from './gemeenten.js';
import { t } from '../../core/i18n.js';

const NL_PAGES_MAX = 700;   // 465k PC6 / 1000 per page, with margin

// c = { LEVELS, S, L, years, net, filter, evaluate, currentStore, areaOf, passes, on }
export function createCbsExporter(c) {
  const { LEVELS, S, years, net, filter } = c;
  const levelOf = (o) => (/pc4$/.test(o.scope) ? LEVELS.pc4 : /pc6$/.test(o.scope) ? LEVELS.pc6 : c.L());
  const gemeenten = createGemeenten({ net });
  let gmItems = null, gmYear = null, gmError = null, refresh = () => {};
  function loadGemeenten() {
    const y = years.dataYearFor(S.year);
    if (gmYear === y && (gmItems || gmError)) return;
    gmYear = y; gmItems = null; gmError = null;
    gemeenten.list(y).then((list) => { if (gmYear === y) { gmItems = list; refresh(); } })
      .catch((e) => { if (gmYear === y) { gmError = e.message || String(e); refresh(); } });
  }
  const gmOf = (o) => gmItems?.find((g) => g.code === o.gm) || null;
  const slug = (t) => String(t).toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  function fieldList(o) {
    const ind = INDICATORS.map((d) => d.key);
    if (o.fields === 'all') return [...ind, ...(S.rawFields || []).filter((k) => !indicatorByKey.has(k))];
    if (o.fields === 'filter') return [...new Set([S.indicator, ...filter.fieldsUsed('cbs')])];
    return ind;
  }
  function row(f, o, fields, dy) {
    const p = { [f.level === 'pc4' ? 'postcode4' : 'postcode6']: f.id, level: f.level.toUpperCase(), year: S.year, data_year: dy };
    for (const k of fields) {
      const d = indicatorByKey.get(k);
      if (d) { const x = c.evaluate(f, d, f.level); p[k] = x.s === 'ok' ? (x.label ?? x.v) : null; }
      else p[k] = f.properties[k] ?? null;   // raw field as published (CBS codes such as −99997 kept)
    }
    let geometry = null;
    if (o.geometry === 'polygon') geometry = f.geometry;
    else if (o.geometry === 'centroid') {
      const ctr = f._centroid || featureMeta(f.geometry).centroid;
      geometry = ctr ? { type: 'Point', coordinates: [Number(ctr[0].toFixed(6)), Number(ctr[1].toFixed(6))] } : null;
    }
    return { properties: p, geometry };
  }

  return {
    key: 'cbs',
    order: 10,
    defaultOn: false,
    label: 'CBS areas (PC6 / PC4)',
    available: () => (c.on() ? { ok: true } : { ok: false, reason: t('The CBS source is switched off.') }),
    scopes: () => [
      { key: 'view', label: t('In view ({level} on screen, loaded areas)', { level: c.L().label }) },
      { key: 'gm-pc6', label: 'Municipality · PC6' },
      { key: 'gm-pc4', label: 'Municipality · PC4' },
      { key: 'nl-pc4', label: 'Whole NL · PC4 (~4,000 areas)' },
      { key: 'nl-pc6', label: 'Whole NL · PC6 (~465,000 areas)' },
    ],
    fieldSets: () => [
      { key: 'indicators', label: t('Computed indicators ({n})', { n: INDICATORS.length }) },
      { key: 'filter', label: 'Only the map indicator + filter fields' },
      { key: 'all', label: 'Indicators + all raw CBS fields' },
    ],
    geometries: () => [
      { key: 'none', label: 'None (postcode + attributes only)' },
      { key: 'centroid', label: 'Centroid point' },
      { key: 'polygon', label: 'Postcode polygon (large)' },
    ],
    attach(api) { refresh = api.refresh; },
    options(o) {
      if (!o.scope?.startsWith('gm-')) return [];
      loadGemeenten();
      return [{ key: 'gm', label: t('Municipality ({year} boundaries)', { year: gmYear }), items: gmItems && gmItems.map((g) => ({ key: g.code, label: g.name })),
        placeholder: gmError ? t('Could not load municipalities ({error})', { error: gmError }) : gmItems ? t('Choose a municipality…') : t('Loading municipalities…') }];
    },
    validate(o) {
      if (o.scope?.startsWith('gm-') && !gmOf(o)) return gmError ? t('municipalities could not be loaded ({error}).', { error: gmError }) : t('choose a municipality first.');
      return null;
    },
    // Highlighted warning for exports that get very large (whole NL and/or shapes).
    warning(o) {
      const nl = o.scope?.startsWith('nl-'), geo = o.geometry && o.geometry !== 'none';
      if (!nl && !geo) return null;
      const f = filter.isOn('cbs');
      const parts = [];
      if (o.scope === 'nl-pc6') parts.push(f ? t('Very large export: all ~465,000 PC6 areas are downloaded first, which takes several minutes.')
        : t('Very large export: all ~465,000 PC6 areas are downloaded first, which takes several minutes, and without a filter the file will likely pass the size limit.'));
      else if (o.scope === 'nl-pc4') parts.push(t('Large export: all ~4,000 PC4 areas of the Netherlands are downloaded.'));
      if (o.geometry === 'polygon') parts.push(o.scope === 'nl-pc6' ? t('With postcode polygons it will exceed the size limit unless the filter is very narrow.') : t('Postcode polygons make the file many times larger.'));
      else if (o.geometry === 'centroid' && nl) parts.push(t('Centroid points add a little to the file size.'));
      if (!parts.length) return null;
      parts.push(t('Files above {mb} MB are refused.', { mb: CONFIG.EXPORT_MAX_MB }));
      return parts.join(' ');
    },
    status() {   // kept in view
      const f = filter.describe('cbs');
      return f ? t('Filter applies: {filter}', { filter: f }) : t('No filter: all areas are exported.');
    },
    note(o) {   // behind the (i)
      const parts = [t('Computed indicators are empty when suppressed for privacy, not yet published or not available; raw CBS fields keep the CBS codes (−99997 privacy, −99995 filled in later).')];
      const f = filter.describe('cbs');
      if (years.isPending(S.year)) parts.push(t('{year} is not published yet: values will be empty.', { year: S.year }));
      if (o.scope !== 'view' && f && filter.fieldsUsed('cbs').length) parts.push(t('Percent ranges use the thresholds of the areas loaded now.'));
      if (o.scope?.startsWith('gm-')) parts.push(t('A postcode belongs to the municipality when its centre lies inside the (generalised) municipal boundary.'));
      return parts.join(' ');
    },
    columns(o) {
      const lv = levelOf(o);
      return [lv.key === 'pc4' ? 'postcode4' : 'postcode6', 'level', 'year', 'data_year', ...fieldList(o)];
    },
    fileName(o) {
      const g = gmOf(o);
      const where = o.scope === 'view' ? 'view' : o.scope.startsWith('gm-') && g ? `${g.code}_${slug(g.name)}` : 'nl';
      return `geofig_${levelOf(o).key}_${S.year}_${where}${filter.isOn('cbs') ? '_filtered' : ''}`;
    },
    meta: (o) => ({
      source: 'CBS Kerncijfers per postcode via PDOK OGC API (CC BY 4.0); postcode areas: Esri Nederland',
      level: levelOf(o).label, year: S.year, data_year: years.dataYearFor(S.year), scope: o.scope,
      municipality: gmOf(o) ? { code: gmOf(o).code, name: gmOf(o).name, boundary_year: gmOf(o).year ?? gmYear, rule: 'postcode centre inside generalised boundary' } : null,
      filter: filter.describe('cbs') || null,
      note: 'Computed indicators are null when suppressed (privacy), not yet published or not available; raw fields keep the CBS codes (-99997 privacy, -99995 filled in later).',
    }),
    async collect(o, emit, progress, signal) {
      const lv = levelOf(o);
      const dy = years.dataYearFor(S.year);
      const fields = fieldList(o);
      const filtered = filter.isOn('cbs');
      let n = 0;
      if (o.scope === 'view') {
        const area = c.areaOf(lv);
        for (const [id, f] of c.currentStore()) {
          if (area && !bboxIntersects(f._bbox, area)) continue;
          if (!c.passes(lv, id)) continue;
          emit(row(f, o, fields, dy)); n++;
        }
        progress(t('{n} areas', { n: NUM_FMT.format(n) }));
        return;
      }
      // municipality / whole NL: stream the API, keep only matching rows
      const yp = years.params(dy);
      const gm = o.scope.startsWith('gm-') ? gmOf(o) : null;
      if (!yp && lv.key === 'pc6' && !gm) throw new Error(t('the API ignores the year filter, so a nationwide PC6 export would download every year; export in view instead'));
      const bbox = gm ? `&bbox=${gm.bbox.map((v) => v.toFixed(5)).join(',')}` : '';
      // Saved features that use other years (e.g. x[2020]): fetch those years for the same area first, keeping only
      // the values the formulas use (year -> id -> name -> { s, v }).
      const extra = new Map(), refs = c.featureRefs();
      for (const y of new Set(refs.map((r) => r.year))) {
        const names = [...new Set(refs.filter((r) => r.year === y).map((r) => r.name))], m = new Map();
        extra.set(y, m);
        let url = `${lv.api}?f=json&limit=${CBS.PAGE_LIMIT}${years.params(y)}${bbox}`;
        for (let page = 0; url && page < NL_PAGES_MAX; page++) {
          if (signal.aborted) return;
          const fc = await net.fetchJSON(url, 'cbs', 60000);
          for (const raw of fc.features || []) {
            const p = raw.properties || {}, id = p[lv.idField] != null ? String(p[lv.idField]) : null;
            if (id && Number(p.jaarcode) === y && !m.has(id)) m.set(id, c.snapshot({ id, level: lv.key, properties: p, geometry: raw.geometry }, names));
          }
          progress(t('saved features: {year} figures, {n} {level}…', { year: y, n: NUM_FMT.format(m.size), level: lv.label }));
          url = (fc.links || []).find((l) => l.rel === 'next')?.href || null;
        }
      }
      const ids = new Set();   // a feature can come back on two pages
      let seen = 0, total = null;
      let next = `${lv.api}?f=json&limit=${CBS.PAGE_LIMIT}${yp}${bbox}`;
      for (let page = 0; next && page < NL_PAGES_MAX; page++) {
        if (signal.aborted) return;
        const fc = await net.fetchJSON(next, 'cbs', 60000);
        if (total == null && Number.isFinite(fc.numberMatched)) total = fc.numberMatched;
        for (const raw of fc.features || []) {
          const p = raw.properties || {};
          const id = p[lv.idField] != null ? String(p[lv.idField]) : null;
          if (!id || Number(p.jaarcode) !== dy || ids.has(id)) continue;
          ids.add(id);
          let ctr = null;
          if (gm) {   // inside the municipality: postcode centre within its boundary
            ctr = raw.geometry ? featureMeta(raw.geometry).centroid : null;
            if (!ctr || !pointInGeometry(ctr, gm.geometry)) continue;
          }
          seen++;
          const f = { id, level: lv.key, properties: p, geometry: raw.geometry, _centroid: ctr, _years: extra.size ? extra : null };
          if (filtered && !filter.passes('cbs', f)) continue;
          emit(row(f, o, fields, dy)); n++;
        }
        progress(gm ? t('{place}: {seen} {level} found, {n} match…', { place: gm.name, seen: NUM_FMT.format(seen), level: lv.label, n: NUM_FMT.format(n) })
          : total ? t('downloaded {seen} of {total} {level}, {n} match…', { seen: NUM_FMT.format(seen), total: NUM_FMT.format(total), level: lv.label, n: NUM_FMT.format(n) })
            : t('downloaded {seen} {level}, {n} match…', { seen: NUM_FMT.format(seen), level: lv.label, n: NUM_FMT.format(n) }));
        next = (fc.links || []).find((l) => l.rel === 'next')?.href || null;
      }
    },
  };
}