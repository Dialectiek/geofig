<p><img src="assets/geofig-logo.png" alt="Geofig" height="64"> <b>v0.1</b></p>

# Geofig NL

Geofig is an open source interface that visualises official open datasets of the Netherlands.
Free to use for all your geospatial figure needs.

Current sources: CBS postcode statistics (PC6 / PC4), BAG buildings and 3DBAG 3D building models, queried live
from PDOK and 3DBAG on a Cesium globe. No downloads, or build step needed.

## What you can do

- Colour the map by any CBS indicator, for any published year, at PC6 (full postcode) or PC4 level, as flat areas,
  extruded areas or bars; lock the scale to compare years on the same classes.
- Show and colour every building (BAG, 3DBAG) by construction year, use, size or height.
- Filter areas with a builder (ranges in percentiles or values) or a text expression, or start from an example question.
- Build your own indicators from formulas (Features), with suggestions and a live check while you type.
- Export tables (GeoJSON / CSV) for the view, a municipality or the whole country, and the map as a figure (PNG) with
  legend and credits.
- Share exactly what you see as a link or a view file.
- Help (top right) starts a short guided tour; an (i) next to a control explains it.
- Every value is shown by its raw name, as the publisher calls it, with a readable description underneath, so what you
  see on screen matches the exports, filter expressions and formulas.
- Language: English for now; Dutch and Turkish are in preparation (see [Value names and descriptions](#value-names-and-descriptions)).

## Layout

```
index.html                 page shell; loads styles.css + app.js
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
  ui.js                    UI shell and its slots (see below), incl. the (i) info icons
  autocomplete.js          name suggestions while typing (filter expressions, feature formulas)
  picker.js                searchable menu that shows each value's raw name with its description underneath
  share.js                 "Share this view": the current view as a link (#view=…) or a .json file
  tour.js                  guided tour, started from the Help button
  viewer.js                Cesium viewer, background map, reset view, picking dispatcher
  search.js                location search
  filter/engine.js         filter rules + expression parser (no DOM)
  filter/panel.js          "Filter" tab, works on any registered filter target (ranges in percentiles or values)
  export/panel.js          "Export & Share" tab, works on any registered exporter (GeoJSON / CSV, size limit)
  export/figure.js         map figure export (PNG) with title, legends of the visible layers and credits
js/layers/buildings.js     shared 3D building layer: one geometry source + any number of attribute providers
js/sources/cbs/            CBS (config, years, indicators, areas = primitives, panels = legend/details html, export, index,
                           features + formula = saved features from formulas, fields = English descriptions of
                           the raw CBS field names)
js/sources/bag/            BAG attribute provider
js/sources/3dbag/          3DBAG geometry (3D Tiles, snap to map) + tile-attribute provider
```

## Value names and descriptions

Geofig shows every value by its **raw name**: the name its publisher uses (`gemiddeld_gasverbruik_woning`,
`gebruiksdoel`, `b3_h_dak_max`). That is the name in the exports, in filter expressions and in formulas, so nothing is
hidden or renamed on the way. A short **description** underneath keeps it readable. Menus can be searched on both.

How the descriptions are made:

| Value | Raw name | Description |
|---|---|---|
| Raw CBS field | the CBS field name | an English translation of the Dutch field name (`js/sources/cbs/fields.js`); facility fields follow two patterns, e.g. `huisartsenpraktijk_aantal_binnen_3_km` → "Number of GP practices within 3 km" |
| Computed CBS indicator | Geofig's own key (e.g. `pct_65plus`) | its readable name plus how it is computed from CBS fields, e.g. `aantal_inwoners_65_jaar_en_ouder ÷ aantal_inwoners × 100` (`src` in `js/sources/cbs/indicators.js`) |
| Indicator with a note | its key | the readable name plus the note (e.g. how gas use is converted to kWh) |
| Saved feature | the name you gave it | its formula |
| BAG / 3DBAG attribute | the BAG or 3DBAG attribute name (`raw` / `prop` on a colour feature) | its readable label, plus how it is made when it is not one attribute (e.g. floor area summed over the verblijfsobjecten) |

The descriptions are translations of the field names, not CBS's full definitions; plain-language definitions based on
CBS's own documentation are planned. When Dutch and Turkish are added, the descriptions and the interface are
translated, but the **raw names stay as published in every language**, so expressions, formulas, exports and shared
links work the same for everyone.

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
| `exporter.addExporter(x)` | a card in the Export & Share tab (interface in `export/panel.js`); `status(o)` stays in view, `note(o)` goes behind the (i) |
| `exporter.addSection(el)` | an extra section under the exports (used by "Share this view") |
| `figure.addLegend({ order, legend })` | the source's legend in the exported map figure (interface in `export/figure.js`) |
| `share.add(key, { get, set })` | the source's settings in shared views: links and view files (interface in `core/share.js`) |
| `tour.addStep({ order, target, title, text, before })` | a step in the guided tour (interface in `core/tour.js`) |
| `ui.info(text)` / `ui.setInfo(btn, text)` | an (i) icon: explanations stay out of view until hovered, focused or tapped |
| `view.addPicker({ priority, match })` | hover tooltip + click for what the source draws |
| `net.fetchJSON(url, key)` | requests that mark the source online/offline and stop when it is switched off |
| `bus` / `store` | events (`camera:moved`, `source:toggled`, `selection:changed`, …) and shared values (`year`, `palette`) |
| `buildings.addProvider(p)` / `setGeometry(g)` | add building attributes / building geometry |

## Adding a source

1. Create `js/sources/<key>/index.js` exporting `create<Name>Source(ctx)` that returns
   `{ key, title, sub, links?, attribution?, check?(), mount?(body), setEnabled?(on), start?() }`.
   - `links`: `[{ label, href }]` for the dataset page, metadata and licence, shown at the top of the source header.
   - `attribution`: the credit line printed in exported map figures.
   - `check()`: a small request to the API; it runs at start and every minute and sets the online / offline state.
   - Use only openly licensed data and link its licence.
2. Use the slots above for its legend, distribution, details, filter and picking. Take each slot you use from `ctx`
   in the function signature, e.g. `create<Name>Source({ ui, net, filter, exporter, figure })`. Slots are called with
   `?.` (as in `figure?.addLegend(...)`), so a slot missing from the signature is skipped without an error.
3. For a legend in the exported map figure, call `figure.addLegend({ order, legend() })`. `legend()` returns `null`
   when the layer is not visible, or `{ title, subtitle?, note?, rows: [{ color, label, dashed? }], gradient? }`.
   `scaleLegendRows()` from `js/core/palettes.js` turns a colour scale into rows; remember to import it.
4. Optionally give a filter target example questions: `examples()` returns `[{ label, expr, why }]`; they appear in the
   "Example questions" menu of the Filter tab.
5. Keep the interface calm: only what is needed stays in view; explain controls with `ui.info(text)` next to their label.
   Show values by their raw name with a description underneath (see [Value names and descriptions](#value-names-and-descriptions));
   for a menu, `attachPicker(select, { describe })` from `core/picker.js` does this. Write texts so they can be
   translated later: whole sentences, no text glued together from pieces.
6. Optionally save its settings in shared views with `share.add(key, { get, set })`, and explain it in the guided tour
   with `tour.addStep({ order, target, title, text })` (core steps use orders 10–110; pick one between them).
7. Register it in `js/main.js`: `sources.register(create<Name>Source({ ...ctx, buildings }))`.
8. Add the source to the credits on the About page (`about.html`).

Example: EP-Online energy labels would be a building attribute provider (like `sources/bag`):
`features()` returns e.g. `{ key: 'label', label: 'Energy label', type: 'cat', cats: [['A','A'], …], get: (rec) => rec?.label }`,
`record(id)` looks up the loaded label by BAG pand id, `update(ctx)` loads labels for the view, and `detailHtml(id)`
adds a section to the selected building. The colour menu, legend, tooltip and "Selected" tab then work without changes.

## Contributing

The repository is public: you are welcome to read the code, fork it and build on
it under the [licence](#licence). As Geofig is developed by one person as a side/passion project with limited time, pull requests are not accepted (at least for now...).

**Issues.** Bug reports, ideas and suggestions for new open data sources are very welcome in the issue tracker:
https://github.com/Dialectiek/geofig/issues. Please include what you did, what you expected and what happened; the browser and version; and, for
map problems, the location and zoom level. Screenshots and the browser console output (F12 → Console) help a lot.
For a new source, please include the dataset, its licence and its API.
Please be patient, this is a passion/side project so review might (will) take time :).

**Forks.** If you build your own version from a fork (https://github.com/Dialectiek/geofig):
1. Keep the structure: source-specific code goes in `js/sources/<key>/`, shared behaviour in `js/core/` or `js/layers/`.
   The core must not import from a source. See [Adding a source](#adding-a-source).
2. No build step needed: plain ES modules, served as they are.
3. Use only official, openly licensed data, queried live from the publisher, and credit it: add the dataset page,
   metadata and licence to the source's `links`, and its credit to `attribution`.
4. Test by serving the folder over http (e.g. `python3 -m http.server`) and checking the map, legend, filter,
   Selected tab and Export tab, including the map figure, with the source switched on and off.
   The browser console should show no errors. Also open a shared link and run the tour (Help).
5. Your fork stays under the AGPL-3.0-or-later: keep the copyright and licence notices, and if you share your version
   or run it as a website for others, publish its complete source code under the same licence. Please give it a
   different name to make clear that it is a modified version of Geofig NL.

If you fixed a bug in your fork, feel free to describe the fix in an issue :).

## Contributors

Work done in a fork and brought into Geofig is credited here, with the fork it came from and the pull request or
commit that brought it in, so every contribution can be traced back to its source.

| Contributor | Fork | Contribution | Brought in |
|---|---|---|---|
| [contractibletype](https://github.com/contractibletype) | [contractibletype/geofig](https://github.com/contractibletype/geofig) | Feature addition: expressions (own indicators from formulas, the Features block) | [#1](https://github.com/Dialectiek/geofig/pull/1), merge commit `31b821b`, December 2026 |

## Licence

Copyright (C) 2026 Despoina Kassandra Georgiadi

Geofig NL is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public
License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later
version. It is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied
warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the [LICENSE](LICENSE) file for the full text.

In short: you may use, change and share Geofig, also commercially. If you share a changed version, or run one as a
website for others, you must publish its complete source code under the same licence and keep the copyright and
licence notices.

The licence covers the Geofig code only. The data shown keeps its own licences (CBS and 3DBAG: CC BY 4.0; BAG: public
domain; background maps: see their credits), listed on the About page. CesiumJS is used under the Apache License 2.0.