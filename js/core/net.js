import { t } from './i18n.js';
// fetch() wrapper: JSON, timeout, and source-health reporting (network error / timeout / HTTP ≥ 500 → source
// offline; success → online). `sources` is the registry (js/core/sources.js); pass sourceKey = null for none.
export function createNet(sources) {
  async function fetchJSON(url, sourceKey = null, timeoutMs = 30000) {
    if (sourceKey && !sources.isEnabled(sourceKey)) throw new Error(t('{source} is switched off', { source: sourceKey }));
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(url, { headers: { Accept: 'application/geo+json, application/json' }, signal: ctrl.signal });
    } catch (e) {
      if (sourceKey) sources.setState(sourceKey, 'offline');
      throw new Error(e.name === 'AbortError' ? t('timeout') : t('network error'));
    } finally { clearTimeout(timer); }
    if (!res.ok) {
      if (sourceKey && res.status >= 500) sources.setState(sourceKey, 'offline');
      const err = new Error(`HTTP ${res.status}`); err.status = res.status; throw err;
    }
    if (sourceKey) sources.setState(sourceKey, 'online');
    return res.json();
  }

  // Page through an OGC API Features collection (rel="next" links). onPage(features) per page.
  async function fetchAllPages(url, sourceKey, onPage, maxPages = 200) {
    let next = url, n = 0;
    while (next && n++ < maxPages) {
      const fc = await fetchJSON(next, sourceKey);
      onPage(fc.features || []);
      next = (fc.links || []).find((l) => l.rel === 'next')?.href || null;
    }
  }
  return { fetchJSON, fetchAllPages };
}