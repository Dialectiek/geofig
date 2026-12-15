// Location search (PDOK Locatieserver), shown on the map under the badges.
import { CONFIG } from './config.js';
import { t } from './i18n.js';

export function mountSearch({ ui, net, view }) {
  const form = ui.left.original.searchForm, input = ui.left.original.search;
  const oldBlock = form.closest('.block');
  form.classList.add('map-search');
  ui.mapOverlay.add(form);
  if (oldBlock && !oldBlock.querySelector('input, select, button')) oldBlock.remove();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    try {
      const res = await net.fetchJSON(`${CONFIG.GEOCODER}?q=${encodeURIComponent(q)}&rows=1&fl=centroide_ll,type,weergavenaam`, null);
      const doc = res.response?.docs?.[0];
      const m = doc?.centroide_ll?.match(/POINT\(([-\d.]+) ([-\d.]+)\)/);
      if (!m) { ui.status(t('No location found for “{q}”.', { q }), true); return; }
      const height = { postcode: 900, adres: 600, gemeente: 7000, woonplaats: 5000 }[doc.type] ?? 2500;
      view.flyToPoint(Number(m[1]), Number(m[2]), height);
      ui.status(t('Showing {place}', { place: doc.weergavenaam }));
    } catch (err) { ui.status(t('Search failed ({error}).', { error: err.message }), true); }
  });
}