// Composition root: creates the core services, the shared layers and the sources, and wires them together.
// To add a data source: write js/sources/<key>/index.js (see README.md) and register it below.
import { createBus } from './core/events.js';
import { createUI } from './core/ui.js';
import { createSources } from './core/sources.js';
import { createNet } from './core/net.js';
import { createViewer } from './core/viewer.js';
import { mountSearch } from './core/search.js';
import { createFilterPanel } from './core/filter/panel.js';
import { createExportPanel } from './core/export/panel.js';
import { createBuildingLayer } from './layers/buildings.js';
import { createCbsSource } from './sources/cbs/index.js';
import { createBagSource } from './sources/bag/index.js';
import { createTdbagSource } from './sources/3dbag/index.js';
import { createFigureExporter } from './core/export/figure.js';
import { createShare } from './core/share.js';
import { createTour } from './core/tour.js';
import { t, lang, translateDom, mountLangSwitch } from './core/i18n.js';

export async function start() {
  const Cesium = window.Cesium;
  translateDom(document.body);         // the static texts of index.html, in the chosen language (EN / NL / TR)
  if (lang !== 'en') document.querySelectorAll('a[href="about.html"]').forEach((a) => { a.href = `about-${lang}.html`; });   // About page in that language
  const { bus, store } = createBus();
  const ui = createUI({ bus });
  const sources = createSources({ ui, bus });
  const net = createNet(sources);
  const view = createViewer({ Cesium, ui, bus });
  const filter = createFilterPanel({ ui });
  const exporter = createExportPanel({ ui, bus });
  const figure = createFigureExporter({ view, sources, exporter });
  const share = createShare({ view, sources, filter, exporter, ui });
  const tour = createTour({ ui });     // "Help" next to the logo; sources add their own steps
  mountLangSwitch(document.querySelector('.panel-head'), () => share.link());   // EN · NL · TR under Help; keeps the view
  const ctx = { Cesium, bus, store, ui, sources, net, view, filter, exporter, figure, share, tour };
  
  // Shared layers (used by several sources)
  const buildings = createBuildingLayer(ctx);

  // Sources: one header each in the left panel, in this order.
  sources.register(createCbsSource(ctx));
  const bag = sources.register(createBagSource({ ...ctx, buildings }));
  buildings.mountControls(bag.body);   // building display settings live under the BAG header
  sources.register(createTdbagSource({ ...ctx, buildings }));
  // sources.register(createEpOnlineSource({ ...ctx, buildings }));   // e.g. a future attribute provider

  view.mountBasemapControl(ui.left.block('map-block', t('Map')));
  mountSearch(ctx);                    // on the map, under the source badges

  await share.restoreFromUrl();        // a shared link (#view=…): apply it before the sources start loading

  const started = sources.all().map((s) => Promise.resolve().then(() => s.start?.()).catch((e) => console.error(`[${s.key}] start failed`, e)));
  await sources.checkAll();
  sources.startHealthLoop();
  await Promise.all(started);

  window.geofig = { ...ctx, buildings };   // for debugging in the browser console
}