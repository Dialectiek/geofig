// Cesium primitives for the CBS areas: one "entry" per loaded tile (fill, flat fill under extrusions, outline,
// hexagon bars). Colours are recoloured in place; geometry is rebuilt only when heights change.
//
// `style` (supplied by the CBS source) decides how things look:
//   style.view()                      'flat' | 'extrude' | 'bars'
//   style.fill(level, id)             Cesium.Color
//   style.outline(level, id)          Cesium.Color
//   style.bar(level, id)              Cesium.Color
//   style.height(level, id)           metres (top of extrusion / bar)
//   style.raised(level, id)           true = has a value and passes the filter (extruded / gets a bar)
//   style.geomKey(level)              string; geometry is rebuilt when it changes
import { polygonsOf, ringPositions } from '../../core/geo.js';

const PRIM_KEYS = ['fill', 'fillFlat', 'outline', 'bars'];

export function createAreaPrimitives({ Cesium, view, style }) {
  const { scene } = view;
  const colorAttr = (c) => ({ color: Cesium.ColorGeometryInstanceAttribute.fromColor(c) });

  function destroy(entry) {
    for (const k of PRIM_KEYS) if (entry[k]) { scene.primitives.remove(entry[k]); entry[k] = null; }
  }
  function setVisible(entry, show) {
    for (const k of PRIM_KEYS) if (entry[k]) entry[k].show = show;
  }

  function build(entry, store) {
    destroy(entry);
    const level = entry.level;
    const mode = style.view();
    const extrude = mode === 'extrude';
    const vf = extrude ? Cesium.PerInstanceColorAppearance.VERTEX_FORMAT : Cesium.PerInstanceColorAppearance.FLAT_VERTEX_FORMAT;
    const fillInst = [], flatInst = [], lineInst = [], barInst = [];
    entry.instIds = []; entry.flatIds = []; entry.outIds = []; entry.barIds = [];
    for (const id of entry.ids) {
      const f = store.get(id);
      if (!f) continue;
      const raised = style.raised(level, id);
      const ex = extrude && raised;
      const top = ex ? style.height(level, id) : undefined;
      const lineH = ex ? top + 0.5 : 1.5 * level.heightFactor;
      polygonsOf(f.geometry).forEach((poly, part) => {
        const outer = ringPositions(Cesium, poly[0]);
        if (!outer) return;
        const holes = poly.slice(1).map((r) => ringPositions(Cesium, r)).filter(Boolean).map((h) => new Cesium.PolygonHierarchy(h));
        const hierarchy = new Cesium.PolygonHierarchy(outer, holes);
        let geom, line;
        try {
          geom = Cesium.PolygonGeometry.createGeometry(new Cesium.PolygonGeometry({
            polygonHierarchy: hierarchy, height: ex ? 0 : level.heightFactor, extrudedHeight: top,
            vertexFormat: ex ? vf : Cesium.PerInstanceColorAppearance.FLAT_VERTEX_FORMAT,
          }));
          line = Cesium.PolygonOutlineGeometry.createGeometry(new Cesium.PolygonOutlineGeometry({ polygonHierarchy: hierarchy, height: lineH }));
        } catch (e) { return; }   // skip an invalid ring instead of losing the whole tile
        if (!geom) return;
        const iid = `${level.key}|${id}#${part}`;
        const inst = new Cesium.GeometryInstance({ geometry: geom, id: iid, attributes: colorAttr(style.fill(level, id)) });
        if (extrude && !ex) { entry.flatIds.push([iid, id]); flatInst.push(inst); }
        else { entry.instIds.push([iid, id]); fillInst.push(inst); }
        if (line) {
          entry.outIds.push([`${iid}#o`, id]);
          lineInst.push(new Cesium.GeometryInstance({ geometry: line, id: `${iid}#o`, attributes: colorAttr(style.outline(level, id)) }));
        }
      });
      if (mode === 'bars' && f._centroid && raised) {
        const h = style.height(level, id);
        const bar = Cesium.CylinderGeometry.createGeometry(new Cesium.CylinderGeometry({
          length: h, topRadius: level.barRadius, bottomRadius: level.barRadius, slices: 6,
          vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT,
        }));
        if (bar) {
          const enu = Cesium.Transforms.eastNorthUpToFixedFrame(Cesium.Cartesian3.fromDegrees(f._centroid[0], f._centroid[1], 0));
          const modelMatrix = Cesium.Matrix4.multiplyByTranslation(enu, new Cesium.Cartesian3(0, 0, h / 2), new Cesium.Matrix4());
          const bid = `${level.key}|${id}#bar`;
          entry.barIds.push([bid, id]);
          barInst.push(new Cesium.GeometryInstance({ geometry: bar, modelMatrix, id: bid, attributes: colorAttr(style.bar(level, id)) }));
        }
      }
    }
    const add = (instances, appearance, extra = {}) => scene.primitives.add(new Cesium.Primitive({ geometryInstances: instances, asynchronous: false, appearance, ...extra }));
    if (fillInst.length) entry.fill = add(fillInst, new Cesium.PerInstanceColorAppearance({ flat: !extrude, translucent: true, closed: extrude }));
    if (flatInst.length) entry.fillFlat = add(flatInst, new Cesium.PerInstanceColorAppearance({ flat: true, translucent: true }));
    if (lineInst.length) entry.outline = add(lineInst, new Cesium.PerInstanceColorAppearance({ flat: true, translucent: true, renderState: { lineWidth: 1 } }), { allowPicking: false });
    if (barInst.length) entry.bars = add(barInst, new Cesium.PerInstanceColorAppearance({ translucent: false, closed: true }));
    entry.builtKey = style.geomKey(level);
  }

  // Recolour in place. Returns false if a primitive has not rendered yet (then retried after the next frame).
  function recolor(entry) {
    const level = entry.level;
    const set = (prim, ids, colorOf) => {
      if (!prim) return;
      for (const [iid, id] of ids) {
        const a = prim.getGeometryInstanceAttributes(iid);
        if (a) a.color = Cesium.ColorGeometryInstanceAttribute.toValue(colorOf(level, id), a.color);
      }
    };
    try {
      set(entry.fill, entry.instIds, style.fill);
      set(entry.fillFlat, entry.flatIds, style.fill);
      set(entry.outline, entry.outIds, style.outline);
      set(entry.bars, entry.barIds, style.bar);
      return true;
    } catch (e) { return false; }
  }
  let pending = new Set();
  scene.postRender.addEventListener(() => {
    if (!pending.size) return;
    const still = new Set();
    for (const e of pending) if (!recolor(e)) still.add(e);
    pending = still;
    view.requestRender();
  });
  const recolorSoon = (entry) => { if (!recolor(entry)) pending.add(entry); };
  const needsBuild = (entry) => entry.builtKey !== style.geomKey(entry.level) || !(entry.fill || entry.fillFlat);

  return { build, destroy, setVisible, recolorSoon, needsBuild };
}
