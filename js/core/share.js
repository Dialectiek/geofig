import { t } from './i18n.js';
// Shared views ("Share this view", under the exports in the Export tab): everything needed to see the same map in another browser,
// as a link (#view=…) or as a .json file. Nothing is uploaded: the state is packed into the link (or file) itself.
//
// Core saves the camera, the background map, which sources are on and every filter. Sources and layers add their
// own part through a slot:
//   share.add(key, { get(): object, set(state): void | string[] | Promise<…> })
//   get() returns plain JSON; set() applies it and may return notes for the user (e.g. "feature x skipped").
// Parts are restored before the filters (filters may use fields a part defines, such as saved features) and the
// camera last.
const VERSION = 1;
const HASH = 'view=';
const LINK_WARN = 8000;   // characters; longer links can be cut off by e-mail and chat apps

// ---------------------------------------------------------------- packing: JSON → deflate → base64url ("z.")
// Browsers without CompressionStream get plain base64url JSON ("j."); both are read back.
const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function streamBytes(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}
async function pack(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream === 'function') return `z.${chunked(await streamBytes(bytes, new CompressionStream('deflate-raw')))}`;
  return `j.${chunked(bytes)}`;
}
function chunked(bytes) {   // btoa on large arrays: in slices, to stay under the argument limit
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function unpack(text) {
  const [kind, data] = [text.slice(0, 2), text.slice(2)];
  let bytes = unb64url(data);
  if (kind === 'z.') bytes = await streamBytes(bytes, new DecompressionStream('deflate-raw'));
  else if (kind !== 'j.') throw new Error(t('unknown link format'));
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function createShare({ view, sources, filter, exporter, ui }) {
  const parts = new Map();   // key -> { get, set }

  // ---------------------------------------------------------------- collect / apply
  function collect() {
    const state = {
      v: VERSION,
      camera: view.cameraState(),
      basemap: view.basemap(),
      off: sources.all().map((s) => s.key).filter((k) => !sources.isEnabled(k)),
      parts: {},
      filters: {},
    };
    for (const [k, p] of parts) { try { state.parts[k] = p.get(); } catch (e) { console.warn(`[share] ${k}`, e); } }
    for (const k of filter.keys()) state.filters[k] = filter.getState(k);
    return state;
  }
  async function apply(state, { fly = false } = {}) {
    if (!state || typeof state !== 'object' || typeof state.v !== 'number') throw new Error(t('this is not a Geofig view'));
    const notes = [];
    if (state.v > VERSION) notes.push(t('made with a newer version of Geofig: some settings may be skipped'));
    const off = new Set(Array.isArray(state.off) ? state.off : []);
    for (const s of sources.all()) sources.setEnabled(s.key, !off.has(s.key));
    if (typeof state.basemap === 'string') view.useBasemap(state.basemap);
    for (const [k, p] of parts) {
      if (!state.parts?.[k]) continue;
      try { const n = await p.set(state.parts[k]); if (Array.isArray(n)) notes.push(...n); } catch (e) { console.warn(`[share] ${k}`, e); notes.push(t('{part}: could not be restored', { part: k })); }
    }
    for (const k of filter.keys()) if (state.filters?.[k]) filter.setState(k, state.filters[k]);
    view.setCamera(state.camera, fly);
    return notes;
  }
  const report = (notes, what) => {
    if (notes.length) ui.toast(t('{what}. Note: {notes}.', { what, notes: notes.join('; ') }));
    else ui.toast(`${what}.`);
  };

  // ---------------------------------------------------------------- link
  async function link() {
    // the receiver sees the link in their own language, so the interface language is not part of it
    const search = new URLSearchParams(location.search); search.delete('lang');
    const qs = search.toString();
    return `${location.origin}${location.pathname}${qs ? `?${qs}` : ''}#${HASH}${await pack(collect())}`;
  }
  async function restoreFromUrl({ fly = false } = {}) {
    const h = location.hash.slice(1);
    if (!h.startsWith(HASH)) return false;
    try {
      const notes = await apply(await unpack(h.slice(HASH.length)), { fly });
      report(notes, t('Opened the shared view'));
    } catch (e) {
      console.warn('[share] link', e);
      ui.toast(t('This shared link could not be opened ({error}). It may have been cut off when it was copied.', { error: e.message }));
    }
    // the address bar goes back to the plain page, so later changes are not mistaken for the shared view
    history.replaceState(null, '', `${location.pathname}${location.search}`);
    return true;
  }
  window.addEventListener('hashchange', () => { restoreFromUrl({ fly: true }); });   // a link pasted into an open tab

  // ---------------------------------------------------------------- file
  function fileName() {
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    return `geofig_view_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.json`;
  }
  async function download() {
    const doc = { geofig: 'view', version: VERSION, created: new Date().toISOString(), link: await link(), state: collect() };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }));
    a.download = fileName();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function openFile(file) {
    try {
      const doc = JSON.parse(await file.text());
      const state = doc?.geofig === 'view' ? doc.state : doc;   // also accept a bare state object
      report(await apply(state, { fly: true }), t('Opened {file}', { file: file.name }));
    } catch (e) {
      console.warn('[share] file', e);
      ui.toast(t('{file} could not be opened: {error}.', { file: file.name, error: e.message }));
    }
  }

  // ---------------------------------------------------------------- "Share" section, under the exports
  const root = document.createElement('div');
  root.className = 'share-block';
  root.id = 'share-block';
  root.innerHTML = `
    <h2 class="lbl-row">${t('Share this view')}${ui.info(t('Saves what you see now: map position, background map, data sources, year, indicator, spectrum and display, filter, saved features and building colours. Everything is packed into the link or file itself; nothing is uploaded.') + '\n\n' + t('To open a shared view, open its link, or open its view file here. Saved features in a shared view are added to your own Features list. Percentage ranges in a filter are worked out from the areas loaded on your screen, and CBS may update its figures, so the selection can differ slightly from what the sender saw.'))}</h2>
    <div class="flt-actions">
      <button id="sh-link" type="button" class="exp-go">${t('Copy link')}</button>
      <button id="sh-file" type="button" title="${t('Save this view as a .json file')}">${t('Download')}</button>
      <button id="sh-open" type="button" title="${t('Open a .json view file')}">${t('Open file')}</button>
      <input id="sh-input" type="file" accept=".json,application/json" hidden>
    </div>
    <input id="sh-out" type="text" readonly hidden aria-label="${t('Link to this view')}" style="width:100%;box-sizing:border-box;margin-top:8px;font:inherit;font-size:12px;padding:5px 7px">
    <p class="note" id="sh-msg" role="status"></p>`;
  exporter.addSection(root);
  const q = (sel) => root.querySelector(sel);
  const out = q('#sh-out'), msg = q('#sh-msg');

  q('#sh-link').addEventListener('click', async () => {
    const url = await link();
    out.value = url; out.hidden = false;
    let copied = false;
    try { await navigator.clipboard.writeText(url); copied = true; } catch { /* not allowed (e.g. not https): select it instead */ }
    if (!copied) { out.focus(); out.select(); }
    msg.textContent = (copied ? t('Link copied.') : t('Copy the link above (Ctrl+C / Cmd+C).'))
      + (url.length > LINK_WARN ? ` ${t('This link is long and may be cut off in e-mail or chat: the view file is safer.')}` : '');
  });
  q('#sh-file').addEventListener('click', () => { download(); msg.textContent = t('View file downloaded.'); });
  q('#sh-open').addEventListener('click', () => q('#sh-input').click());
  q('#sh-input').addEventListener('change', (e) => { const f = e.target.files?.[0]; if (f) openFile(f); e.target.value = ''; });

  return {
    add(key, part) { parts.set(key, part); },
    collect, apply, link, restoreFromUrl,
  };
}