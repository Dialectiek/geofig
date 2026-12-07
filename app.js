/* Geofig NL — bootstrap.
 *
 * index.html loads only this file. It loads CesiumJS (JS + widget CSS) and the dashboard stylesheet, then the
 * module entry point js/main.js. Everything else lives in small ES modules (see README.md):
 *
 *   js/main.js                composition root: creates the core services, registers the sources, starts
 *   js/core/*                 source-agnostic services (viewer, UI shell, source registry, filter, palettes, …)
 *   js/layers/buildings.js    shared 3D building layer (geometry from one source, attributes from any number)
 *   js/sources/<key>/*        one folder per data source (cbs, bag, 3dbag)
 *
 * Serve the folder over http (e.g. `python -m http.server`): ES modules and Cesium's workers do not run from file://.
 */
(() => {
  'use strict';
  const CESIUM_VERSION = '1.124.0';
  const CESIUM_BASE = `https://cdn.jsdelivr.net/npm/cesium@${CESIUM_VERSION}/Build/Cesium/`;
  window.CESIUM_BASE_URL = CESIUM_BASE;

  const showError = (msg) => {
    const st = document.getElementById('status');
    if (st) { st.textContent = msg; st.classList.add('err'); }
  };
  function loadCss(href) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l);
  }
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = () => reject(new Error(`Could not load ${src}`));
      document.head.appendChild(s);
    });
  }

  if (location.protocol === 'file:') {
    showError('Open this dashboard through a local web server (e.g. `python -m http.server`), not as a file.');
    return;
  }
  loadCss(`${CESIUM_BASE}Widgets/widgets.css`);
  loadCss('css/dashboard.css');
  loadScript(`${CESIUM_BASE}Cesium.js`)
    .then(() => import('./js/main.js'))
    .then((m) => m.start())
    .catch((e) => { console.error(e); showError(`${e.message || e}. Check network access to cdn.jsdelivr.net.`); });
})();
