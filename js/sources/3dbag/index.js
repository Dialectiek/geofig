// 3DBAG source: 3D building models as Cesium 3D Tiles (LoD 1.2 / 1.3 / 2.2). It is the geometry of the shared
// building layer and also an attribute provider (the attributes carried by the tiles: roof heights, volumes, …).
import { numOrU, quantile, debounce, esc } from '../../core/util.js';
import { id16Of } from '../bag/index.js';
import './lang.js';
import { t, locale } from '../../core/i18n.js';

const TDBAG = {
  BASE: 'https://data.3dbag.nl/v20250903/cesium3dtiles',   // + /lod12|lod13|lod22/tileset.json
  DEFAULT_LOD: 'lod22',
  GROUND_TARGET: 1.0,   // m: the areas are drawn at 1 m
  GEOID_NL: 43,         // m: NAP → ellipsoid, approximately, in NL
};
const TD_LABELS = {
  b3_h_dak_max: t('Roof height, max (m)'), b3_h_dak_50p: t('Roof height, median (m)'), b3_h_dak_70p: t('Roof height, 70th pct (m)'),
  b3_h_dak_min: t('Roof height, min (m)'), b3_h_maaiveld: t('Ground level (m NAP)'), b3_opp_grond: t('Ground area (m²)'),
  b3_opp_dak_plat: t('Flat roof area (m²)'), b3_opp_dak_schuin: t('Sloped roof area (m²)'), b3_opp_buitenmuur: t('Outer wall area (m²)'),
  b3_opp_scheidingsmuur: t('Party wall area (m²)'), b3_bouwlagen: t('Storeys (estimate)'), b3_dak_type: t('Roof type'),
  b3_volume_lod22: t('Volume LoD2.2 (m³)'), b3_volume_lod12: t('Volume LoD1.2 (m³)'), b3_volume_lod13: t('Volume LoD1.3 (m³)'),
  oorspronkelijkbouwjaar: t('Construction year (3DBAG)'),
};
const TD_SKIP = /^(identificatie|fid|id|begingeldigheid|eindgeldigheid|eindregistratie|tijdstipregistratie|documentdatum|documentnummer|voorkomenidentificatie|b3_pand_deel_id|b3_dd_id|rdf_seealso|tile_id)$/i;
const tileProp = (feat, name) => { try { return feat.getProperty(name); } catch (e) { return undefined; } };

export function createTdbagSource({ Cesium, bus, ui, sources, view, buildings }) {
  const { scene, viewer } = view;
  const T = {
    lod: TDBAG.DEFAULT_LOD, tileset: null, error: false, loading: false, contents: new Set(), shader: null,
    autoGround: true, groundShift: 0, groundMode: null, offset: 0, hasYear: false, features: [], propIds: [], readyPromise: null,
  };
  const el = {};
  const UP_NL = Cesium.Ellipsoid.WGS84.geodeticSurfaceNormal(Cesium.Cartesian3.fromDegrees(5.3, 52.2, 0), new Cesium.Cartesian3());

  // ---------------------------------------------------------------- tileset
  function forEachFeature(cb) {
    const walk = (c) => {
      if (!c) return;
      if (c.innerContents) c.innerContents.forEach(walk);
      const n = c.featuresLength || 0;
      for (let i = 0; i < n; i++) cb(c.getFeature(i));
    };
    for (const c of T.contents) walk(c);
  }
  const isPick = (p) => !!p && typeof p.getProperty === 'function' && !!T.tileset
    && (p.tileset === T.tileset || p.primitive === T.tileset || p.content?.tileset === T.tileset);

  async function loadTileset() {
    if (T.tileset) { scene.primitives.remove(T.tileset); T.tileset = null; }
    T.contents.clear(); T.groundShift = 0; T.groundMode = null;
    T.loading = true; buildings.refresh();
    try {
      const ts = await Cesium.Cesium3DTileset.fromUrl(`${TDBAG.BASE}/${T.lod}/tileset.json`, { maximumScreenSpaceError: 16, show: false });
      ts.tileLoad.addEventListener(onTileLoad);
      ts.allTilesLoaded.addEventListener(() => groundSoon());   // snap again once the view has finished loading
      ts.tileUnload.addEventListener((tile) => { T.contents.delete(tile.content); });
      ts.tileFailed.addEventListener(() => { T.error = true; sources.setState('3dbag', 'offline'); });
      // Height shift in the vertex shader (world-space vector -> model space). Changing tileset.modelMatrix
      // repeatedly breaks bounding-volume updates in Cesium 1.124, and a uniform is cheap to update.
      // Colours: REPLACE uses the building colour as-is (default HIGHLIGHT multiplies it with 3DBAG's gray model
      // colour), and UNLIT skips Cesium's lighting; a light face shading from the screen-space normal keeps the 3D form.
      T.shader = new Cesium.CustomShader({
        lightingModel: Cesium.LightingModel.UNLIT,
        uniforms: { u_shift: { type: Cesium.UniformType.VEC3, value: new Cesium.Cartesian3() } },
        vertexShaderText: `void vertexMain(VertexInput vsInput, inout czm_modelVertexOutput vsOutput) {
          vsOutput.positionMC += (czm_inverseModel * vec4(u_shift, 0.0)).xyz;
        }`,
        fragmentShaderText: `void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
          vec3 n = normalize(cross(dFdx(fsInput.attributes.positionEC), dFdy(fsInput.attributes.positionEC)));
          float up = abs(dot(n, czm_lightDirectionEC));   // scene light points down from above: roofs ≈ 1, walls lower
          material.diffuse *= mix(0.80, 1.0, up);
        }`,
      });
      ts.customShader = T.shader;
      ts.colorBlendMode = Cesium.Cesium3DTileColorBlendMode.REPLACE;
      T.tileset = scene.primitives.add(ts);
      T.error = false;
      sources.setState('3dbag', 'online');
      applyOffset();
    } catch (e) {
      T.error = true;
      sources.setState('3dbag', 'offline');
      ui.toast(t('3DBAG buildings could not be loaded ({error}).', { error: e.message || e }));
    }
    T.loading = false;
    buildings.refresh();
  }
  function onTileLoad(tile) {
    const c = tile.content;
    if (!c) return;
    T.contents.add(c);
    T.error = false;
    sources.setState('3dbag', 'online');
    if (!T.features.length) discoverTileProperties(c);
    groundSoon();
    buildings.changed();
  }
  // List the attributes carried by the tiles (whatever this release contains) as colour options.
  function discoverTileProperties(content) {
    let feat = null;
    const find = (c) => { if (feat || !c) return; if (c.featuresLength) feat = c.getFeature(0); (c.innerContents || []).forEach(find); };
    find(content);
    if (!feat || typeof feat.getPropertyIds !== 'function') return;
    const ids = feat.getPropertyIds() || [];
    T.hasYear = ids.includes('oorspronkelijkbouwjaar');
    T.propIds = ids.filter((id) => id !== 'identificatie');
    T.features = ids.filter((id) => !TD_SKIP.test(id) && id !== 'oorspronkelijkbouwjaar').map((id) => {
      const v = tileProp(feat, id);
      const isNum = typeof v === 'number' || (typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) && !/type|status/i.test(id));
      return { key: `3d:${id}`, prop: id, label: TD_LABELS[id] || id, type: isNum ? 'num' : 'cat', unit: /opp_/.test(id) ? ' m²' : /volume/.test(id) ? ' m³' : '',
        get: (rec, f) => (isNum ? numOrU(tileProp(f, id)) : (tileProp(f, id) ?? undefined)) };
    }).sort((a, b) => (TD_LABELS[a.prop] ? 0 : 1) - (TD_LABELS[b.prop] ? 0 : 1) || a.label.localeCompare(b.label));
    buildings.changed({ features: true });
  }

  // ---------------------------------------------------------------- snap to the map plane
  // The globe here is a flat ellipsoid at 0 m, but 3DBAG buildings carry real heights (NAP, stored as ellipsoidal
  // ≈ NAP + ~43 m geoid), so they would float. Snap them to the map plane: pick buildings on screen, read where each
  // is drawn (pickPosition) and subtract its relative height above ground from 3DBAG (roof b3_h_dak_50p − ground
  // b3_h_maaiveld) → the drawn height of the ground under it. All buildings are then shifted so that ground sits on
  // the map plane. Re-done after camera moves / tile loads, so it follows the local ground level.
  // Without those attributes: NAP ground level (if present, else 0) + 43 m as an approximation.
  const roofNap = (f) => numOrU(tileProp(f, 'b3_h_dak_50p')) ?? numOrU(tileProp(f, 'b3_h_dak_70p')) ?? numOrU(tileProp(f, 'b3_h_dak_max'));
  const groundNap = (f) => numOrU(tileProp(f, 'b3_h_maaiveld'));
  // Every point picked on a building lies at or below the top of the model, which is (drawn ground + top height
  // above ground). So drawn hit height − (top − b3_h_maaiveld) is a LOWER bound for the drawn ground: exact when
  // the hit is on the highest part of the roof (flat roofs, ridges), lower for hits on slopes or walls. The highest
  // lower bounds therefore give the ground; wall and annex hits cannot pull it off. (Before: the 80th percentile of
  // single estimates, which wall/annex hits and the whole-building roof attribute could shift by metres.)
  // Model top per LoD: LoD 2.2 reaches b3_h_dak_max; LoD 1.2 / 1.3 blocks are extruded to about b3_h_dak_70p.
  const topNap = (f) => (T.lod === 'lod22'
    ? numOrU(tileProp(f, 'b3_h_dak_max')) ?? roofNap(f)
    : numOrU(tileProp(f, 'b3_h_dak_70p')) ?? roofNap(f));
  function snapGroundEstimate() {
    if (!scene.pickPositionSupported) return undefined;
    const W = scene.canvas.clientWidth, H = scene.canvas.clientHeight;
    // Candidate points on a 27 x 16 grid over the lower 5/7 of the screen (skips sky / far horizon), visited in a
    // spread-out order; stop after 24 buildings or 240 picks. Dense enough to find a few buildings when only a
    // small cluster is on screen; in a built-up view it stops early.
    const pts = [];
    for (let i = 1; i <= 27; i++) for (let j = 0; j < 16; j++) pts.push([(W * i) / 28, H * (2 / 7 + (5 / 7) * ((j + 0.5) / 16))]);
    const lows = [];
    for (let k = 0, tries = 0; k < pts.length && tries < 240 && lows.length < 24; k++) {
      const [x, y] = pts[(k * 97) % pts.length];   // 97 is coprime with 432: visits every point once, scattered
      const pos = new Cesium.Cartesian2(x, y);
      tries++;
      const f = scene.pick(pos);
      if (!isPick(f)) continue;
      const g = groundNap(f), top = topNap(f);
      if (g === undefined || top === undefined) continue;
      const p = scene.pickPosition(pos);
      if (!p) continue;
      const drawn = Cesium.Cartographic.fromCartesian(p).height - T.offset;   // undo the shift already applied
      lows.push(drawn - (top - g));
    }
    if (lows.length < 2) return undefined;
    lows.sort((a, b) => b - a);
    // second-highest bound (one stray pick cannot decide); with only 2 hits, the higher one
    return { h: lows.length >= 3 ? lows[1] : lows[0], n: lows.length };
  }
  function medianNapGround() {
    const vals = [];
    let k = 0;
    forEachFeature((f) => { if (k++ % 7) return; const g = groundNap(f); if (g !== undefined) vals.push(g); });
    vals.sort((a, b) => a - b);
    return vals.length ? quantile(vals, 0.5) : undefined;
  }
  const note = (text) => ui.setInfo(el.groundInfo, text);   // how the buildings were placed: behind the (i) next to auto height
  function updateGround() {
    if (!T.tileset) return;
    if (!T.autoGround) { T.groundShift = 0; note(t('Auto height off: buildings at their stored heights.')); applyOffset(); return; }
    if (!buildings.visible()) return;
    // Flat views (camera pitch above −25°) mostly hit walls, which under-estimate the ground: keep an existing snap then.
    if (T.groundMode === 'snap' && viewer.camera.pitch > Cesium.Math.toRadians(-25)) { applyOffset(); return; }
    const snap = snapGroundEstimate();
    if (snap && snap.h > -100 && snap.h < 500) {
      const shift = Math.round((TDBAG.GROUND_TARGET - snap.h) * 2) / 2;
      if (Math.abs(shift - T.groundShift) >= 0.5 || T.groundMode !== 'snap') T.groundShift = shift;
      T.groundMode = 'snap';
      note(t('Snapped to the map: buildings shifted {m} m (drawn ground level from {n} buildings on screen).', { m: T.groundShift, n: snap.n }));
    } else if (T.groundMode !== 'snap') {
      const g = medianNapGround();
      T.groundShift = Math.round((TDBAG.GROUND_TARGET - TDBAG.GEOID_NL - (g ?? 0)) * 2) / 2;
      T.groundMode = 'approx';
      note(t(g === undefined ? 'Approximate height (no ground-level attribute in the tiles): shifted {m} m.' : 'Approximate height (no buildings to snap to yet): shifted {m} m.', { m: T.groundShift }));
    }
    applyOffset();
  }
  const groundSoon = debounce(updateGround, 700);
  function applyOffset() {
    T.offset = T.groundShift;
    if (T.shader) T.shader.setUniform('u_shift', Cesium.Cartesian3.multiplyByScalar(UP_NL, T.offset, new Cesium.Cartesian3()));
    view.requestRender();
  }
  bus.on('camera:moved', groundSoon);

  // ---------------------------------------------------------------- building layer: geometry + attribute provider
  const geometry = {
    sourceKey: '3dbag',
    ready: () => !!T.tileset,
    status: () => (T.loading ? t('Loading 3DBAG buildings…') : !T.tileset ? t('3DBAG buildings are not available right now.') : null),
    setShow(show) { if (T.tileset && T.tileset.show !== show) { T.tileset.show = show; if (show) groundSoon(); } },
    forEachFeature,
    isPick,
    idOf: (f) => id16Of(tileProp(f, 'identificatie')),
    yearOf: (f) => numOrU(tileProp(f, 'oorspronkelijkbouwjaar')),
    hasYear: () => T.hasYear,
    propsOf(f) { const props = {}; for (const id of f.getPropertyIds() || []) props[id] = tileProp(f, id); return props; },
  };
  const cell = (id, v) => {
    if (v === null || v === undefined || v === '') return '<span class="code">n/a</span>';
    if (typeof v === 'number') return /jaar/i.test(id) ? String(v) : new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(v);
    return esc(v);
  };
  const provider = {
    key: '3dbag', group: '3DBAG', sourceKey: '3dbag',
    features: () => T.features,
    exportColumns: () => T.propIds,
    exportProps(id, f) { const o = {}; for (const k of T.propIds) { const v = tileProp(f, k); o[k] = v === undefined || v === '' ? null : v; } return o; },
    detailHtml(id, feature, props) {
      const ids = Object.keys(props || {});
      if (!ids.length) return '';
      let html = `<h3 style="font-size:13px;margin:12px 0 4px">${t('3DBAG attributes')}</h3><table class="detail-table">`;
      for (const k of ids.sort()) html += `<tr><td><span class="vn"><span class="k">${esc(k)}</span>${TD_LABELS[k] ? `<span class="d">${esc(TD_LABELS[k])}</span>` : ''}</span></td><td>${cell(k, props[k])}</td></tr>`;
      return html + '</table>';
    },
  };

  // ---------------------------------------------------------------- source contract
  function mount(body) {
    body.insertAdjacentHTML('beforeend', `
      <div class="lbl lbl-row">${t('Level of detail')}${ui.info(t('LoD 1.2 (blocks) is the lightest to load; LoD 1.3 adds roof height steps; LoD 2.2 has full roof shapes.'), t('About level of detail'))}</div>
      <div class="seg" id="bld-lod" role="radiogroup" aria-label="${t('3DBAG level of detail')}">
        ${['lod12', 'lod13', 'lod22'].map((l) => `<button type="button" role="radio" data-lod="${l}" aria-checked="${l === T.lod}">LoD ${l[3]}.${l[4]}</button>`).join('')}
      </div>
      <label class="check" style="margin-top:8px"><input id="bld-ground" type="checkbox" checked> ${t('Stand buildings on the map (auto height)')}${ui.info('', t('How the buildings were placed'))}</label>
      <button type="button" class="link" id="bld-resnap">${t('Snap again to this view')}</button>`);
    el.groundInfo = body.querySelector('#bld-ground').closest('label').querySelector('.info-i');
    body.querySelector('#bld-ground').addEventListener('change', (e) => { T.autoGround = e.target.checked; updateGround(); });
    body.querySelector('#bld-resnap').addEventListener('click', () => { T.groundMode = null; updateGround(); });
    body.querySelectorAll('#bld-lod button').forEach((btn) => btn.addEventListener('click', () => {
      if (T.lod === btn.dataset.lod) return;
      T.lod = btn.dataset.lod;
      body.querySelectorAll('#bld-lod button').forEach((x) => x.setAttribute('aria-checked', String(x === btn)));
      T.readyPromise = loadTileset();
    }));
    buildings.setGeometry(geometry);
    buildings.addProvider(provider);
  }
  return {
    key: '3dbag',
    title: '3DBAG',
    sub: t('3D building models (3D Tiles) · v2025.09.03'),
    links: [
      { label: t('Website'), href: 'https://3dbag.nl' },
      { label: t('Documentation'), href: 'https://docs.3dbag.nl/en/' },
      { label: t('Licence: CC BY 4.0'), href: 'https://creativecommons.org/licenses/by/4.0/' },
    ],
    attribution: t('3DBAG by 3DGI and TU Delft (CC BY 4.0)'),
    check: () => (T.readyPromise || Promise.resolve()).then(() => { if (T.error || !T.tileset) throw new Error(t('3DBAG unavailable')); }),
    mount,
    setEnabled: () => buildings.refresh(),
    start() { T.readyPromise = loadTileset(); },
  };
}