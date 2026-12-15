// CBS source settings: API endpoints, years and the two area levels (PC6 detailed, PC4 overview).
import { CONFIG } from '../../core/config.js';
import './lang.js';
import { t } from '../../core/i18n.js';

export const CBS = {
  YEARS: [2021, 2022, 2023, 2024, 2025],
  DEFAULT_YEAR: 2023,
  DEFAULT_INDICATOR: 'gemiddeld_gasverbruik_woning',
  DEFAULT_PALETTE: 'fig',
  ASSUMED_LATEST_PUBLISHED: 2024,   // only used if the API ignores both year filters
  HYSTERESIS: 800,                  // m around CONFIG.DETAIL_ZOOM_HEIGHT before switching level
  PAGE_LIMIT: 1000,
  CONCURRENCY: 4,
  MAX_HEIGHT: 400,                  // m, default top of extrusions / bars at PC6
};

// Everything level-specific lives here; caches are per level and per data year.
export function createLevels() {
  const base = () => ({ data: new Map(), tiles: new Map(), prims: new Map(), evals: new Map(), pass: null, scale: null, locked: null });
  return {
    pc6: {
      key: 'pc6', label: 'PC6', idField: 'postcode6',
      api: 'https://api.pdok.nl/cbs/postcode6/ogc/v1/collections/postcode6/items',
      tileX: 0.04, tileY: 0.025, maxTiles: 60, minRadiusKm: 1.5, maxRadiusKm: 9,
      barRadius: 30, heightFactor: 1, ...base(),
    },
    pc4: {
      key: 'pc4', label: 'PC4', idField: 'postcode',
      api: 'https://api.pdok.nl/cbs/postcode4/ogc/v1/collections/postcode4/items',
      tileX: 0.5, tileY: 0.3, maxTiles: 90, minRadiusKm: 8, maxRadiusKm: 260,
      barRadius: 900, heightFactor: 12, ...base(),
    },
  };
}

// Level for a camera height (with hysteresis so it does not flip back and forth at the boundary).
export function levelForHeight(current, h) {
  if (current === 'pc6' && h > CONFIG.DETAIL_ZOOM_HEIGHT + CBS.HYSTERESIS) return 'pc4';
  if (current === 'pc4' && h < CONFIG.DETAIL_ZOOM_HEIGHT - CBS.HYSTERESIS) return 'pc6';
  return current;
}

export const STATUS = {
  secret: { label: t('Suppressed for privacy (−99997)'), css: '#ffffff' },
  pending: { label: t('Filled in later by CBS (−99995 / not yet published)'), css: '#a3a3a3' },
  discontinued: { label: t('Not published at this level (−99991 / other code)'), css: null },
};
export const PENDING_BW = '#f0c75e';   // "filled in later" in the black & white spectrum (gray would read as a class)
export const CODE_WORD = { secret: t('privacy'), pending: t('later'), discontinued: t('n/a') };