// Shared, source-agnostic settings. Source-specific settings live in each source's own module.
export const CONFIG = {
  GEOCODER: 'https://api.pdok.nl/bzk/locatieserver/search/v3_1/free',
  DEFAULT_BASEMAP: 'osm',
  START_VIEW: 'nl',             // 'nl' = whole Netherlands (same as reset view), or { lon, lat, height, pitch }
  NL_RECT: [3.3, 50.75, 7.25, 53.55],                             // reset view: west, south, east, north
  DETAIL_ZOOM_HEIGHT: 9000,      // m camera height: below = detailed level (PC6, buildings), above = overview (PC4)
  HEALTH_INTERVAL: 60000,        // ms between source health checks
  N_CLASSES: 7,
  EXPORT_MAX_MB: 200,            // exports larger than this are refused ("file too large")
};

const brtRest = (layer) => `https://service.pdok.nl/brt/achtergrondkaart/wmts/v2_0/${layer}/EPSG:3857/{z}/{x}/{y}.png`;
const brtKvp = (layer) => `https://service.pdok.nl/brt/achtergrondkaart/wmts/v2_0?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=default&FORMAT=image/png&TILEMATRIXSET=EPSG:3857&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
export const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const PDOK_CREDIT = 'Kaartgegevens © Kadaster (PDOK)';

// Background maps: each tries its URL variants in order (a variant is dropped after repeated tile errors).
export const BASEMAPS = {
  osm: { label: 'OpenStreetMap', urls: [OSM_URL], credit: '© OpenStreetMap contributors' },
  standaard: { label: 'PDOK map (colour)', urls: [brtRest('standaard'), brtKvp('standaard'), OSM_URL], credit: PDOK_CREDIT },
  none: { label: 'None', urls: [] },
};
