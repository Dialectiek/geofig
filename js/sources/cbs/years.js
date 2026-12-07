// Which CBS years are published, and how the API wants the year filter (jaarcode / datetime / none).
import { CBS } from './config.js';

export function createYears({ net, api }) {
  const info = {};           // year -> { published, assumed? }
  let filterMode = null;     // 'jaarcode' | 'datetime' | 'none'

  const latestPublished = () => {
    const pub = CBS.YEARS.filter((y) => info[y]?.published);
    return pub.length ? Math.max(...pub) : CBS.ASSUMED_LATEST_PUBLISHED;
  };
  const isPending = (y) => info[y]?.published === false;
  const dataYearFor = (y) => (isPending(y) ? latestPublished() : y);
  function params(y) {
    if (filterMode === 'jaarcode') return `&jaarcode=${y}`;
    if (filterMode === 'datetime') return `&datetime=${y}-07-01T00:00:00Z`;
    return '';
  }

  async function tryFilter(mode, y) {
    const param = mode === 'jaarcode' ? `&jaarcode=${y}` : `&datetime=${y}-07-01T00:00:00Z`;
    try {
      const fc = await net.fetchJSON(`${api}?f=json&limit=5${param}`, 'cbs');
      const feats = fc.features || [];
      return { respected: feats.every((f) => Number(f.properties?.jaarcode) === y), count: feats.length };
    } catch (e) {
      if (e.status === 400) return { respected: false, count: 0 };
      throw e;
    }
  }
  // Probe each year; returns true when the API honoured a year filter.
  async function probe() {
    for (const y of CBS.YEARS) {
      let result = null;
      const modes = filterMode && filterMode !== 'none' ? [filterMode] : ['jaarcode', 'datetime'];
      for (const m of modes) {
        const r = await tryFilter(m, y);
        if (r.respected) { filterMode = m; result = r; break; }
      }
      if (result) info[y] = { published: result.count > 0 };
      else { filterMode = filterMode || 'none'; info[y] = { published: y <= CBS.ASSUMED_LATEST_PUBLISHED, assumed: true }; }
    }
    return filterMode !== 'none';
  }
  function assumeAll() {
    for (const y of CBS.YEARS) info[y] = info[y] || { published: y <= CBS.ASSUMED_LATEST_PUBLISHED, assumed: true };
  }
  return { info, probe, assumeAll, isPending, dataYearFor, params };
}
