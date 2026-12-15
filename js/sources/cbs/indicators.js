// CBS PC6/PC4 values and indicator definitions (no DOM, no Cesium).
//
// Special CBS values
//   -99997  secret / suppressed for privacy     -> status 'secret'       (drawn white)
//   -99995  published in a later CBS version    -> status 'pending'      (drawn gray; null / missing field too)
//   -99991  no longer published at this level   -> status 'discontinued' (no fill)
// An indicator: { group, key, label, compute(props, feature) -> { s, v, label? }, levels?, unit, decimals, domain?, note,
//   src }  src: where the value comes from, in CBS field names (the key itself for a plain CBS field; e.g.
//   "a ÷ b" for a percentage). Shown under the name in the indicator picker and the Selected tab.
import './lang.js';
import { t } from '../../core/i18n.js';

export const GAS_KWH_PER_M3 = 9.77;

export function codeStatus(v) {
  if (v === null || v === undefined || v === '') return 'pending';
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return null;
  if (n === -99997) return 'secret';
  if (n === -99995) return 'pending';
  if (n <= -99990) return 'discontinued';
  return 'ok';
}
export function raw(field) {
  return (p) => {
    const v = p[field];
    const s = codeStatus(v);
    return s === 'ok' ? { s, v: Number(v) } : { s: s || 'discontinued' };
  };
}
export function combine(parts) {
  if (parts.some((x) => x.s === 'secret')) return 'secret';
  if (parts.some((x) => x.s === 'discontinued')) return 'discontinued';
  if (parts.some((x) => x.s === 'pending')) return 'pending';
  return 'ok';
}
export function ratio(num, den, scale = 100) {
  const fn = raw(num), fd = raw(den);
  return Object.assign((p) => {
    const a = fn(p), b = fd(p);
    const s = combine([a, b]);
    if (s !== 'ok') return { s };
    if (b.v <= 0) return { s: 'secret' };
    return { s, v: (a.v / b.v) * scale };
  }, { src: `${num} ÷ ${den}${scale === 100 ? ' × 100' : ''}` });
}
export function incomeBand(p) {
  const v = p.mediaan_inkomen_huishouden;
  const s = codeStatus(v);
  if (s && s !== 'ok') return { s };
  if (typeof v !== 'string') return { s: 'discontinued' };
  if (/onclassificeerbaar|geheim/i.test(v)) return { s: 'secret', label: v };
  const m = v.match(/(\d{1,3})\s*-\s*(\d{1,3})/);
  if (!m) return { s: 'discontinued', label: v };
  return { s: 'ok', v: (Number(m[1]) + Number(m[2])) / 2, label: v };
}
incomeBand.src = t('mediaan_inkomen_huishouden (midpoint of the band)');

// ------------------------------------------------------------------ indicators
export const I = (group, key, label, opts = {}) => ({
  group, key, label, compute: opts.compute || raw(key), levels: opts.levels || null,
  unit: opts.unit || '', decimals: opts.decimals ?? 0, domain: opts.domain || null, note: opts.note || '',
  src: opts.src || opts.compute?.src || (opts.compute ? '' : key),
});
// Raw name and description of an indicator, as shown in the picker and the Selected tab: { k, d }.
export function describeIndicator(d) {
  const parts = [];
  if (d.label && d.label !== d.key) parts.push(d.label);
  if (d.src && d.src !== d.key) parts.push(d.src); else if (d.note) parts.push(d.note);
  return { k: d.key, d: parts.join(' · ') };
}
export const INDICATORS = [
  I('Energy', 'gemiddeld_gasverbruik_woning', t('Gas use per dwelling (m³)'), { unit: ' m³' }),
  I('Energy', 'gas_kwh', t('Gas use per dwelling (kWh)'), {
    compute: (p) => { const r = raw('gemiddeld_gasverbruik_woning')(p); return r.s === 'ok' ? { s: 'ok', v: r.v * GAS_KWH_PER_M3 } : r; },
    unit: ' kWh', note: t('Converted at {n} kWh/m³.', { n: GAS_KWH_PER_M3 }), src: `gemiddeld_gasverbruik_woning × ${GAS_KWH_PER_M3}`,
  }),
  I('Energy', 'gemiddeld_elektriciteitsverbruik_woning', t('Electricity use per dwelling (kWh)'), { unit: ' kWh' }),
  I('Population', 'aantal_inwoners', t('Residents'), { note: t('A count: PC4 totals are much larger than PC6 values, so each level has its own scale.') }),
  I('Population', 'density', t('Residents per km²'), {
    compute: (p, f) => { const r = raw('aantal_inwoners')(p); return r.s !== 'ok' ? r : f._areaKm2 > 0 ? { s: 'ok', v: r.v / f._areaKm2 } : { s: 'secret' }; },
    note: t('Area computed from the polygon.'), src: t('aantal_inwoners ÷ area of the postcode (km²)'),
  }),
  I('Population', 'pct_65plus', t('Residents 65+ (%)'), { compute: ratio('aantal_inwoners_65_jaar_en_ouder', 'aantal_inwoners'), unit: '%', decimals: 1 }),
  I('Population', 'pct_0_15', t('Residents 0–15 (%)'), { compute: ratio('aantal_inwoners_0_tot_15_jaar', 'aantal_inwoners'), unit: '%', decimals: 1 }),
  I('Population', 'gemiddelde_huishoudensgrootte', t('Average household size'), { decimals: 1 }),
  I('Population', 'aantal_part_huishoudens', t('Private households')),
  I('Population', 'pct_single', t('Single-person households (%)'), { compute: ratio('aantal_eenpersoonshuishoudens', 'aantal_part_huishoudens'), unit: '%', decimals: 1 }),
  I('Population', 'pct_singleparent', t('Single-parent households (% of households)'), { compute: ratio('aantal_eenouderhuishoudens', 'aantal_part_huishoudens'), unit: '%', decimals: 1 }),
  I('Housing', 'aantal_woningen', t('Dwellings')),
  I('Housing', 'gemiddelde_woz_waarde_woning', t('Average WOZ value (× €1,000)')),
  I('Housing', 'percentage_koopwoningen', t('Owner-occupied (%)'), { unit: '%' }),
  I('Housing', 'percentage_huurwoningen', t('Rented (%)'), { unit: '%' }),
  I('Housing', 'pct_corp', t('Housing-association rentals (%)'), { compute: ratio('aantal_huurwoningen_in_bezit_woningcorporaties', 'aantal_woningen'), unit: '%', decimals: 1 }),
  I('Housing', 'pct_pre1945', t('Dwellings built before 1945 (%)'), { compute: ratio('aantal_woningen_bouwjaar_voor_1945', 'aantal_woningen'), unit: '%', decimals: 1 }),
  I('Housing', 'pct_multi', t('Multi-family dwellings (%)'), { compute: ratio('aantal_meergezins_woningen', 'aantal_woningen'), unit: '%', decimals: 1 }),
  I('Housing', 'pct_vacant', t('Unoccupied dwellings (%)'), { compute: ratio('aantal_niet_bewoonde_woningen', 'aantal_woningen'), unit: '%', decimals: 1 }),
  I('Income & social', 'mediaan_inkomen_huishouden', t('Median household income band (percentile midpoint)'), {
    compute: incomeBand, domain: [0, 100],
    note: t('CBS publishes this band at PC6 for 2015–2019 only; expect no values for 2023–2025.'),
  }),
  I('Income & social', 'gemiddeld_inkomen_huishouden', t('Average household income (× €1,000, PC4 only)'), { levels: ['pc4'], decimals: 1 }),
  I('Income & social', 'pct_benefits', t('Residents on benefits below AOW age (%)'), { compute: ratio('aantal_personen_met_uitkering_onder_aowlft', 'aantal_inwoners'), unit: '%', decimals: 1 }),
  I('Origin', 'percentage_geb_nederland_herkomst_nederland', t('Born in NL, Dutch origin (%)'), { unit: '%' }),
  I('Facilities', 'dichtstbijzijnde_huisartsenpraktijk_afstand_in_km', t('Distance to GP practice (km)'), { unit: ' km', decimals: 1 }),
  I('Facilities', 'dichtstbijzijnde_grote_supermarkt_afstand_in_km', t('Distance to large supermarket (km)'), { unit: ' km', decimals: 1 }),
  I('Facilities', 'dichtstbijzijnde_treinstation_afstand_in_km', t('Distance to train station (km)'), { unit: ' km', decimals: 1 }),
];
export const RAW_GROUP = 'All raw fields';
export const SKIP_RAW = new Set(['id', 'postcode6', 'postcode', 'jaarcode', 'startdatum', 'einddatum', 'mediaan_inkomen_huishouden']);
export const indicatorByKey = new Map(INDICATORS.map((d) => [d.key, d]));

// Saved features (features.js) are indicators added at run time; these keep the list and the lookup in step.
export function removeIndicator(key) {
  const i = INDICATORS.findIndex((d) => d.key === key);
  if (i >= 0) INDICATORS.splice(i, 1);
  indicatorByKey.delete(key);
}
export function addIndicator(d) { removeIndicator(d.key); INDICATORS.push(d); indicatorByKey.set(d.key, d); }