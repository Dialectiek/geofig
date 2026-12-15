import { t } from '../i18n.js';
// Map figure export (PNG): the current map view with a title, the legends of the visible layers, the active
// filter and the credits of the sources in use. Registered as a card in the Export tab.
//
// Sources and layers add a legend with  figure.addLegend({ order, legend() })  where legend() returns null (nothing to
// show) or { title, subtitle?, note?, rows: [{ color, label, outline?, dashed? }], gradient?: { colors, from, to } }.
// note: e.g. the active filter, printed under the figure title.
// The figure title is the first legend's title. Credits come from each enabled source's `attribution` plus the
// background map.
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const INK = '#191919', MUTED = '#555555';
const LOGO_URL = new URL('../../../assets/geofig-logo.png', import.meta.url).href;   // drawn at the top of the title box
let logo = null;
async function loadLogo() {
  if (!logo) logo = fetch(LOGO_URL).then((r) => (r.ok ? r.blob() : Promise.reject(r.status))).then(createImageBitmap)
    .catch((e) => { console.warn('[figure] logo not loaded', e); logo = null; return null; });
  return logo;
}

export function createFigureExporter({ view, sources, exporter }) {
  const legends = [];
  const sorted = () => legends.slice().sort((a, b) => (a.order ?? 100) - (b.order ?? 100));

  async function produce(o, progress) {
    const scale = o.resolution === '2x' ? 2 : 1;
    progress(t('rendering the map…'));
    const mapBlob = await view.capture(scale);
    const img = await createImageBitmap(mapBlob);
    const k = img.width / view.scene.canvas.clientWidth;          // CSS px -> image px
    const items = sorted().map((l) => l.legend()).filter(Boolean);
    if (!legends.length) console.warn('[figure] no legends registered: check that createCbsSource and createBuildingLayer receive `figure` (js/main.js ctx).');
    const logoImg = await loadLogo();

    const credits = [
      ...sources.all().filter((s) => s.attribution && sources.isEnabled(s.key)).map((s) => s.attribution),
      view.basemapCredit(),
    ].filter(Boolean);
    const px = (n) => Math.round(n * k);
    const font = (size, weight = 400) => `${weight} ${px(size)}px ${FONT}`;
    const cv = document.createElement('canvas');
    let g = cv.getContext('2d');
    // footer: credits (wrapped) on the left, "Made with Geofig NL" on the right
    const right = `${t('Made with Geofig NL')} · ${new Date().toISOString().slice(0, 10)}`;
    g.font = font(10.5, 600);
    const rw = g.measureText(right).width;
    const creditLines = wrap(g, `${t('Data:')} ${credits.join(' · ')}`, font(10.5), img.width - rw - px(40));
    const lineH = px(14), footH = px(16) + creditLines.length * lineH;
    cv.width = img.width; cv.height = img.height + footH;
    g = cv.getContext('2d');
    g.drawImage(img, 0, 0);

    // title box (top left): logo, then the title of the first legend
    const lines = [];
    if (items[0]?.title) lines.push([items[0].title, font(16, 700), INK]);
    if (items[0]?.subtitle) lines.push([items[0].subtitle, font(12), MUTED]);
    if (items[0]?.note) lines.push([items[0].note, font(11), MUTED]);
    const maxW = img.width * 0.6;
    const wrapped = [];
    for (const [txt, f, c] of lines) for (const w of wrap(g, txt, f, maxW)) wrapped.push([w, f, c]);
    const logoH = logoImg ? px(26) : 0, logoW = logoImg ? Math.round(logoImg.width * logoH / logoImg.height) : 0;
    if (!logoImg && !wrapped.length) wrapped.push(['Geofig NL', font(16, 700), INK]);
    panel(g, px(12), px(12), wrapped, px(10), px(4), logoImg && { img: logoImg, w: logoW, h: logoH, gap: wrapped.length ? px(8) : 0 });

    // legend box (bottom left)
    const rows = [];
    items.forEach((it, i) => {
      if (i) rows.push({ gap: true });
      if (i || items.length > 1) rows.push({ text: it.title, font: font(12, 700), color: INK });
      if (it.gradient) rows.push({ gradient: it.gradient });
      for (const r of it.rows || []) rows.push({ swatch: r, text: r.label, font: font(11), color: INK });
    });
    if (rows.length) legendPanel(g, px(12), img.height - px(12), rows, px);

    // footer
    g.fillStyle = '#ffffff'; g.fillRect(0, img.height, cv.width, footH);
    g.fillStyle = MUTED; g.font = font(10.5); g.textBaseline = 'top';
    creditLines.forEach((t, i) => g.fillText(t, px(12), img.height + px(8) + i * lineH));
    g.fillStyle = '#5b2149'; g.font = font(10.5, 600);
    g.fillText(right, cv.width - rw - px(12), img.height + px(8));

    progress('saving…');
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    return { blob, ext: 'png' };
  }

  // ---------------------------------------------------------------- drawing helpers
  function wrap(g, text, f, maxW) {
    g.font = f;
    const words = String(text).split(' '), out = [];
    let line = '';
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (g.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
    }
    if (line) out.push(line);
    return out;
  }
  function box(g, x, y, w, h, r) {
    g.fillStyle = 'rgba(255,255,255,0.93)';
    g.strokeStyle = 'rgba(0,0,0,0.12)';
    g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); g.stroke();
  }
  function panel(g, x, y, lines, pad, gap, head = null) {
    const sizes = lines.map(([t, f]) => { g.font = f; return { w: g.measureText(t).width, h: parseInt(f.split(' ')[1], 10) * 1.25 }; });
    const w = Math.max(head ? head.w : 0, ...sizes.map((s) => s.w)) + 2 * pad;
    const h = sizes.reduce((a, s) => a + s.h, 0) + 2 * pad + gap * Math.max(0, lines.length - 1) + (head ? head.h + head.gap : 0);
    box(g, x, y, w, h, pad / 2);
    let yy = y + pad;
    if (head) { g.drawImage(head.img, x + pad, yy, head.w, head.h); yy += head.h + head.gap; }
    lines.forEach(([t, f, c], i) => {
      g.font = f; g.fillStyle = c; g.textBaseline = 'top';
      g.fillText(t, x + pad, yy); yy += sizes[i].h + gap;
    });
  }
  function legendPanel(g, x, yBottom, rows, px) {
    const pad = px(10), sw = px(14), rowH = px(17), gapH = px(8), gradH = px(30);
    const gradW = px(170);
    let w = 0, h = 0;
    for (const r of rows) {
      if (r.gap) { h += gapH; continue; }
      if (r.gradient) { h += gradH; w = Math.max(w, gradW); continue; }
      g.font = r.font;
      w = Math.max(w, g.measureText(r.text).width + (r.swatch ? sw + px(7) : 0));
      h += rowH;
    }
    w += 2 * pad; h += 2 * pad;
    const y0 = yBottom - h;
    box(g, x, y0, w, h, pad / 2);
    let yy = y0 + pad;
    for (const r of rows) {
      if (r.gap) { yy += gapH; continue; }
      if (r.gradient) {
        const gr = g.createLinearGradient(x + pad, 0, x + pad + gradW, 0);
        r.gradient.colors.forEach((c, i, a) => gr.addColorStop(a.length > 1 ? i / (a.length - 1) : 0, c));
        g.fillStyle = gr; g.fillRect(x + pad, yy + px(2), gradW, px(11));
        g.fillStyle = MUTED; g.font = `400 ${px(10.5)}px ${FONT}`; g.textBaseline = 'top';
        g.fillText(r.gradient.from, x + pad, yy + px(16));
        const tw = g.measureText(r.gradient.to).width;
        g.fillText(r.gradient.to, x + pad + gradW - tw, yy + px(16));
        yy += gradH; continue;
      }
      let tx = x + pad;
      if (r.swatch) {
        const s = r.swatch;
        g.fillStyle = s.color || '#ffffff';
        g.fillRect(tx, yy + (rowH - sw) / 2, sw, sw);
        g.strokeStyle = s.outline || 'rgba(0,0,0,0.35)'; g.lineWidth = Math.max(1, px(1));
        if (s.dashed) g.setLineDash([px(3), px(2)]);
        g.strokeRect(tx, yy + (rowH - sw) / 2, sw, sw);
        g.setLineDash([]);
        tx += sw + px(7);
      }
      g.font = r.font; g.fillStyle = r.color; g.textBaseline = 'middle';
      g.fillText(r.text, tx, yy + rowH / 2);
      yy += rowH;
    }
  }

  // ---------------------------------------------------------------- Export tab card
  exporter.addExporter({
    key: 'figure',
    order: 5,
    defaultOn: true,
    label: 'Map figure (PNG)',
    available: () => ({ ok: true }),
    scopes: () => [{ key: 'view', label: 'The current map view.' }],
    options: () => [{ key: 'resolution', label: 'Resolution', default: '1x', items: [{ key: '1x', label: 'Screen' }, { key: '2x', label: 'Double (for print)' }] }],
    note: () => t('Contains the map only (no panels), with title, legend, active filter and data credits drawn in. Check that the credits fit your use.'),
    columns: () => [],
    fileName: () => {
      const slug = (sorted().map((l) => l.legend()).find(Boolean)?.title || 'map').toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
      return `geofig_figure_${slug}`;
    },
    produce,
  });

  return { addLegend(l) { legends.push(l); } };
}