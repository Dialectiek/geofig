<p><img src="assets/geofig-logo.png" alt="Geofig" height="64"> <b>NL</b></p>

# Geofig NL

Geofig is an open source interface that visualises official open datasets of the Netherlands.
Free to use for all your geospatial figure needs.

Current sources: CBS postcode statistics (PC6 / PC4), BAG buildings and 3DBAG 3D building models, queried live
from PDOK and 3DBAG on a Cesium globe. No downloads, no build step.

Run: serve this folder over http (`python -m http.server 8000`) and open `http://localhost:8000`.
ES modules and Cesium's workers do not run from `file://`.

## Layout

```
index.html                 page shell; loads styles.css + app.js
about.html                 About & how-to page (static, no scripts)
favicon.ico, assets/       logo, icon
styles.css                 base styles
app.js                     bootstrap: loads Cesium + css/dashboard.css, then js/main.js
css/dashboard.css          styles for everything the modules add
js/main.js                 composition root: creates services, layers, sources (the only file that knows them all)
js/core/                   source-agnostic services
  config.js                shared settings, background maps
  events.js                event bus + store
  util.js geo.js           helpers
  palettes.js charts.js    spectrums, scales, legend rows, stat tiles, histogram
  net.js                   fetchJSON / fetchAllPages with source health reporting
  sources.js               source registry: header, on/off switch, online/offline/disabled state
  ui.js                    UI shell and its slots (see below)
  viewer.js                Cesium viewer, background map, reset view, picking dispatcher
  search.js                location search
  filter/engine.js         filter rules + expression parser (no DOM)
  filter/panel.js          "Filter" tab, works on any registered filter target (ranges in percentiles or values)
  export/panel.js          "Export" tab, works on any registered exporter (GeoJSON / CSV, size limit)
js/layers/buildings.js     shared 3D building layer: one geometry source + any number of attribute providers
js/sources/cbs/            CBS (config, years, indicators, areas = primitives, panels = legend/details html, export, index)
js/sources/bag/            BAG attribute provider
js/sources/3dbag/          3DBAG geometry (3D Tiles, snap to map) + tile-attribute provider
```

## Slots a source can use (from `ctx`)

| Slot | What |
|---|---|
| `sources.register(src)` | header in the left panel; `src.body` is its content area |
| `ui.left.block(id, title)` | extra block in the left panel |
| `ui.legend.section(id, order)` / `ui.distribution.section(id, order)` | own section in the bottom dock cards |
| `ui.distribution.setCount(text)` | count next to "Distribution in view" |
| `ui.details.show/update/clear` | the "Selected" tab; one owner at a time (`selection:changed` tells the others) |
| `ui.right.addTab(key, label, el)` | an extra tab in the right panel |
| `ui.mapOverlay.badge(id)` / `.add(el)` | top-left map overlay |
| `ui.status` / `ui.progress(key, done, total)` / `ui.toast` / `ui.modal` / `ui.tooltip` | feedback |
| `filter.addTarget(target)` | make the source filterable (interface in `filter/panel.js`) |
| `exporter.addExporter(x)` | a card in the Export tab (interface in `export/panel.js`) |
| `view.addPicker({ priority, match })` | hover tooltip + click for what the source draws |
| `net.fetchJSON(url, key)` | requests that mark the source online/offline and stop when it is switched off |
| `bus` / `store` | events (`camera:moved`, `source:toggled`, `selection:changed`, …) and shared values (`year`, `palette`) |
| `buildings.addProvider(p)` / `setGeometry(g)` | add building attributes / building geometry |

## Adding a source

1. Create `js/sources/<key>/index.js` exporting `create<Name>Source(ctx)` that returns
   `{ key, title, sub, check?(), mount?(body), setEnabled?(on), start?() }`.
2. Use the slots above for its legend, distribution, details, filter and picking.
3. Register it in `js/main.js`: `sources.register(create<Name>Source({ ...ctx, buildings }))`.

Example: EP-Online energy labels would be a building attribute provider (like `sources/bag`):
`features()` returns e.g. `{ key: 'label', label: 'Energy label', type: 'cat', cats: [['A','A'], …], get: (rec) => rec?.label }`,
`record(id)` looks up the loaded label by BAG pand id, `update(ctx)` loads labels for the view, and `detailHtml(id)`
adds a section to the selected building. The colour menu, legend, tooltip and "Selected" tab then work without changes.
