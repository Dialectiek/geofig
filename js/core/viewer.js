// Cesium viewer: background maps, lighting, camera helpers, reset-view button, and one picking dispatcher that
// asks each registered layer in turn whether it owns what is under the mouse.
import { CONFIG, BASEMAPS, OSM_URL } from './config.js';
import { boxAround } from './util.js';
import { t } from './i18n.js';

export function createViewer({ Cesium, ui, bus }) {
  const viewer = new Cesium.Viewer('map', {
    baseLayer: false,
    baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: true,
    navigationHelpButton: false, animation: false, timeline: false, fullscreenButton: false,
    infoBox: false, selectionIndicator: false, requestRenderMode: true, maximumRenderTimeChange: Infinity,
  });
  window.pc6Viewer = viewer;   // handy for debugging in the browser console
  const scene = viewer.scene;
  scene.globe.baseColor = Cesium.Color.fromCssColorString('#d9e0e6');   // shown only where no map tile is drawn
  scene.skyAtmosphere.show = false;
  scene.fog.enabled = false;
  scene.globe.showGroundAtmosphere = false;
  const S0 = CONFIG.START_VIEW;
  viewer.camera.setView(S0 === 'nl'
    ? { destination: Cesium.Rectangle.fromDegrees(...CONFIG.NL_RECT) }
    : { destination: Cesium.Cartesian3.fromDegrees(S0.lon, S0.lat, S0.height), orientation: { heading: 0, pitch: Cesium.Math.toRadians(S0.pitch), roll: 0 } });
  // Fixed light from above (not the real sun, which can be "night"): roofs/tops lit, walls slightly darker.
  (() => {
    const enu = Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(5.3, 52.2, 0));
    const col = (i) => Cesium.Matrix4.getColumn(enu, i, new Cesium.Cartesian4());
    const e = col(0), n = col(1), u = col(2);
    const dir = new Cesium.Cartesian3(-u.x + 0.35 * e.x + 0.25 * n.x, -u.y + 0.35 * e.y + 0.25 * n.y, -u.z + 0.35 * e.z + 0.25 * n.z);
    scene.light = new Cesium.DirectionalLight({ direction: Cesium.Cartesian3.normalize(dir, dir), intensity: 2.0 });
  })();
  const requestRender = () => scene.requestRender();

  // ---------------------------------------------------------------- background map (+ "Map" block in the left panel)
  let basemapKey = CONFIG.DEFAULT_BASEMAP, basemapCredit = '', basemapSelect = null;
  function setBasemap(key, idx = 0) {
    basemapKey = key;
    basemapCredit = '';
    viewer.imageryLayers.removeAll();
    const bm = BASEMAPS[key];
    if (bm.urls.length) {
      const provider = new Cesium.UrlTemplateImageryProvider({
        url: bm.urls[idx], tilingScheme: new Cesium.WebMercatorTilingScheme(), maximumLevel: 19,
        credit: bm.urls[idx] === OSM_URL ? '© OpenStreetMap contributors' : bm.credit,
      });
      basemapCredit = bm.urls[idx] === OSM_URL ? '© OpenStreetMap contributors' : bm.credit;
      const started = Date.now();
      let errors = 0;
      provider.errorEvent.addEventListener(() => {
        if (basemapKey !== key || Date.now() - started > 20000 || ++errors !== 8) return;
        if (idx + 1 < bm.urls.length) {
          if (bm.urls[idx + 1] === OSM_URL) ui.toast(t('“{map}” could not be loaded; showing OpenStreetMap instead.', { map: t(bm.label) }));
          setBasemap(key, idx + 1);
        } else ui.toast(t('Background map “{map}” could not be loaded. Pick another one under Map → Background map.', { map: t(bm.label) }));
      });
      viewer.imageryLayers.add(new Cesium.ImageryLayer(provider));
    }
    requestRender();
  }
  function mountBasemapControl(container) {
    container.insertAdjacentHTML('beforeend', `
      <label class="lbl" for="basemap">${t('Background map')}</label>
      <select id="basemap">${Object.entries(BASEMAPS).map(([k, b]) => `<option value="${k}"${k === basemapKey ? ' selected' : ''}>${t(b.label)}</option>`).join('')}</select>`);
    basemapSelect = container.querySelector('#basemap');
    basemapSelect.addEventListener('change', (e) => setBasemap(e.target.value));
  }
  // for shared views (share.js): switch to a background map by key, keeping the menu in step
  function useBasemap(key) {
    if (!BASEMAPS[key] || key === basemapKey) return;
    setBasemap(key);
    if (basemapSelect) basemapSelect.value = key;
  }
  setBasemap(basemapKey);

  // ---------------------------------------------------------------- camera helpers
  const cameraHeight = () => viewer.camera.positionCartographic.height;
  function cameraGround() {   // ground point at the centre of the screen
    const c = scene.canvas;
    const hit = viewer.camera.pickEllipsoid(new Cesium.Cartesian2(c.clientWidth / 2, c.clientHeight / 2));
    if (!hit) return null;
    const carto = Cesium.Cartographic.fromCartesian(hit);
    return { lon: Cesium.Math.toDegrees(carto.longitude), lat: Cesium.Math.toDegrees(carto.latitude) };
  }
  // Area around the screen centre; radius = camera height × factor, clamped (a tilted view would reach the horizon).
  function viewArea(minKm, maxKm, factor = 1.1) {
    const g = cameraGround();
    if (!g) return null;
    const rKm = Math.min(maxKm, Math.max(minKm, (cameraHeight() / 1000) * factor));
    return { ...boxAround(g.lon, g.lat, rKm), center: g, rKm };
  }
  viewer.camera.moveEnd.addEventListener(() => bus.emit('camera:moved', { height: cameraHeight(), ground: cameraGround() }));
  // Camera position and angles, for shared views (share.js): degrees and metres, angles in radians.
  function cameraState() {
    const c = viewer.camera, p = c.positionCartographic, r = (v, d) => Number(v.toFixed(d));
    const ang = (a) => { const t = Math.atan2(Math.sin(a), Math.cos(a)); return Math.abs(t) < 1e-4 ? 0 : r(t, 4); };   // -π..π, 2π → 0
    return { lon: r(Cesium.Math.toDegrees(p.longitude), 6), lat: r(Cesium.Math.toDegrees(p.latitude), 6), h: r(p.height, 1),
      heading: ang(c.heading), pitch: ang(c.pitch), roll: ang(c.roll) };
  }
  function setCamera(s, fly = false) {
    const ok = (v) => typeof v === 'number' && Number.isFinite(v);
    if (!s || ![s.lon, s.lat, s.h].every(ok)) return;
    const opts = { destination: Cesium.Cartesian3.fromDegrees(s.lon, s.lat, s.h),
      orientation: { heading: ok(s.heading) ? s.heading : 0, pitch: ok(s.pitch) ? s.pitch : -Math.PI / 2, roll: ok(s.roll) ? s.roll : 0 } };
    if (fly) { viewer.camera.flyTo({ ...opts, duration: 1.2 }); return; }   // moveEnd follows when the flight ends
    viewer.camera.setView(opts);
    requestRender();
    bus.emit('camera:moved', { height: cameraHeight(), ground: cameraGround() });
  }

  // ---------------------------------------------------------------- reset view (next to the 3D / 2D / Columbus picker)
  (() => {
    const toolbar = viewer.container.querySelector('.cesium-viewer-toolbar');
    if (!toolbar) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cesium-button cesium-toolbar-button pc6-reset-view';
    btn.title = t('Reset view to the whole Netherlands');
    btn.setAttribute('aria-label', btn.title);
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><circle cx="12" cy="12" r="2.5"/></svg>';
    btn.addEventListener('click', () => viewer.camera.flyTo({ destination: Cesium.Rectangle.fromDegrees(...CONFIG.NL_RECT), duration: 1.2 }));
    toolbar.insertBefore(btn, toolbar.firstChild);
  })();

  // ---------------------------------------------------------------- picking dispatcher
  // A picker: { priority (higher first), match(picked) -> null | { tooltip(): html|null, click(): void } }
  const pickers = [];
  function addPicker(p) { pickers.push(p); pickers.sort((a, b) => (b.priority || 0) - (a.priority || 0)); }
  function resolve(picked) {
    if (!picked) return null;
    for (const p of pickers) { const m = p.match(picked); if (m) return m; }
    return null;
  }
  const handler = new Cesium.ScreenSpaceEventHandler(scene.canvas);
  let hoverPos = null;
  handler.setInputAction((m) => {
    const first = !hoverPos;
    hoverPos = m.endPosition;
    if (!first) return;
    requestAnimationFrame(() => {
      const pos = hoverPos; hoverPos = null;
      const hit = resolve(scene.pick(pos));
      const html = hit?.tooltip?.();
      if (!html) { ui.tooltip.hide(); scene.canvas.style.cursor = ''; return; }
      ui.tooltip.show(html, pos);
      scene.canvas.style.cursor = 'pointer';
    });
  }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
  handler.setInputAction((c) => { resolve(scene.pick(c.position))?.click?.(); }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

  // Fly to a point; offset south so the target sits at the screen centre with a -55° pitch.
  function flyToPoint(lon, lat, height) {
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(lon, lat - (height * 0.7) / 111200, height),
      orientation: { heading: 0, pitch: Cesium.Math.toRadians(-55), roll: 0 },
    });
  }

  // Map image for figure export: render at `scale` × the screen resolution, let tiles settle (max ~4 s), read the canvas.
  async function capture(scale = 1) {
    const old = viewer.resolutionScale;
    viewer.resolutionScale = old * scale;
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    // in render-on-demand mode a frame is only drawn when requested; resize applies the new resolution
    const draw = () => { viewer.resize(); scene.requestRender(); viewer.render(); };
    const settled = () => scene.globe.tilesLoaded && scene.primitives._primitives.every((p) => !(p instanceof Cesium.Cesium3DTileset) || !p.show || p.tilesLoaded);
    try {
      for (let i = 0; i < 60; i++) { draw(); if (i > 2 && settled()) break; await frame(); }
      draw();
      const url = scene.canvas.toDataURL('image/png');   // synchronous: read before the browser clears the WebGL buffer
      return await (await fetch(url)).blob();
    } finally {
      viewer.resolutionScale = old;
      viewer.resize();
      requestRender();
    }
  }

  return { viewer, scene, requestRender, cameraHeight, cameraGround, viewArea, addPicker, mountBasemapControl, flyToPoint, capture,
    basemapCredit: () => basemapCredit, basemap: () => basemapKey, useBasemap, cameraState, setCamera };
}