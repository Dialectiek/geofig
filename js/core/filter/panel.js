// Filter panel ("Filter" tab of the right panel): Builder (range sliders with a distribution preview, joined by
// AND / OR) and Expression (free text with autocomplete, brackets, regex). Source-agnostic: it works on
// "filter targets" registered by sources. With more than one target a selector appears at the top.
//
// A filter target (see sources/cbs/index.js for the reference implementation):
//   { key, label,                              // 'cbs', 'CBS areas'
//     itemLabel(): string,                     // noun for counts, e.g. 'PC6'
//     fieldOptionsHtml(selected): string,      // <optgroup>/<option> list for the feature selects
//     fieldInfo(key): { label, unit, decimals },
//     defaultField(): key,
//     values(key): { vals: number[] (sorted), n: number },   // loaded items with a value / all loaded items
//     value(item, key): { s: 'ok'|…, v },     // for range rules
//     completions(): [{ k, d }],               // names for the expression autocomplete
//     knownNames(): Set | null,                // null = not known yet (skip the check)
//     exprValue(item, name): number|string|undefined,
//     emptyNote?(): string,                    // why there are no values (e.g. year not published)
//     note?(): string,                         // extra explanation under the filter
//     changed(): void }                        // re-apply the filter (target recomputes, then calls report())
//
// Range cards work in percentiles (default) or in actual values, per card (toggle "%" / "123"). A percentile range is
// resolved to values against the loaded items (r.lo / r.hi), so the engine, the expression conversion and the
// export always see plain value thresholds; they follow along as more data loads.
//
// API for targets: filter.isOn(key), filter.signature(key), filter.mode(key), filter.passes(key, item),
//                  filter.report(key, { matched, total }), filter.refresh(key)
// API for shared views (share.js): filter.getState(key) / filter.setState(key, state)
import { activeRules, rulesPass, rulesToExpr, fxParse, fxEval, fxTokenize } from './engine.js';
import { NUM_FMT, quantile, fmtShort, esc, debounce } from '../util.js';

const SLIDER_STEPS = 1000;
const HOW_TO = 'Builder: add a feature range and drag its handles; a handle at the end of a slider means open-ended. % ranges are percentiles of the areas loaded now, 123 ranges are actual values. Add more ranges with AND / OR.\n\nExpression: type conditions with fields, comparisons and AND / OR / NOT (see Syntax).\n\nMissing or suppressed values do not match. With no conditions everything is shown.';

export function createFilterPanel({ ui }) {
  const targets = new Map();      // key -> { target, st: { kind, rules, expr, compiled, mode }, stats: Map, report }
  let current = null;             // active target key
  let ruleUid = 0;

  const root = document.createElement('section');
  root.className = 'block';
  root.id = 'flt-block';
  root.innerHTML = `
    <h2 class="lbl-row">Filter${ui.info(HOW_TO, 'How filtering works')}</h2>
    <div id="flt-target-row" hidden><label class="lbl" for="flt-target">Filter on</label><select id="flt-target"></select></div>
    <div id="flt-ex-row" hidden>
      <div class="lbl lbl-row"><label for="flt-examples">Example questions</label>${ui.info('', 'About this example')}</div>
      <select id="flt-examples"><option value="">Try an example…</option></select>
    </div>
    <div class="seg flt-tabs" role="tablist">
      <button type="button" role="tab" data-kind="builder" aria-checked="true">Builder</button>
      <button type="button" role="tab" data-kind="expr" aria-checked="false">Expression</button>
    </div>
    <div id="flt-builder">
      <div id="flt-rows"></div>
      <div class="flt-actions">
        <button id="flt-to-expr" type="button" title="Copy these conditions into the expression editor">→ Expression</button>
      </div>
    </div>
    <div id="flt-expr" hidden>
      <div class="fx-wrap">
        <textarea id="fx-input" rows="4" spellcheck="false" autocomplete="off"></textarea>
        <ul id="fx-ac" class="fx-ac" hidden role="listbox"></ul>
      </div>
      <div id="fx-msg" class="fx-msg"></div>
      <details class="fx-help"><summary>Syntax</summary>
        <p>Fields autocomplete as you type (↑ ↓, Enter or Tab).</p>
        <p><code>&gt; &gt;= &lt; &lt;= = !=</code> compare numbers (text: = / != ignore case) ·
        <code>~</code> / <code>!~</code> regex match / no match on the text value, e.g. <code>postcode6 ~ "^18[0-2]"</code> ·
        <code>AND OR NOT ( )</code>; without brackets AND goes before OR.</p>
        <p>A missing or suppressed value makes a comparison false (so <code>NOT</code> includes it).</p>
      </details>
    </div>
    <div class="flt-actions">
      <button id="flt-clear" type="button">Clear</button>
      <select id="flt-mode" aria-label="Non-matching items">
        <option value="dim">Dim non-matching</option>
        <option value="hide">Hide non-matching</option>
      </select>
      <span id="flt-count" class="flt-count"></span>
    </div>`;
  ui.right.addTab('filter', 'Filter', root, { first: true });
  const q = (sel) => root.querySelector(sel);
  const el = {
    targetRow: q('#flt-target-row'), target: q('#flt-target'), rows: q('#flt-rows'),
    fx: q('#fx-input'), ac: q('#fx-ac'), msg: q('#fx-msg'), count: q('#flt-count'), info: q('h2 .info-i'), exInfo: q('#flt-ex-row .info-i'), mode: q('#flt-mode'),
  };

  const T = () => targets.get(current);
  const changed = debounce(() => T()?.target.changed(), 120);

  // ---------------------------------------------------------------- per-target evaluation API
  function compiledPasses(entry, item) {
    const { st, target } = entry;
    if (st.kind === 'expr') return st.compiled ? fxEval(st.compiled, item, (it, name) => target.exprValue(it, name)) : true;
    return rulesPass(st.rules, item, (it, field) => target.value(it, field));
  }
  const api = {
    addTarget(target) {
      targets.set(target.key, { target, st: { kind: 'builder', rules: [], expr: '', compiled: null, mode: 'dim' }, stats: new Map(), report: null });
      el.target.insertAdjacentHTML('beforeend', `<option value="${target.key}">${esc(target.label)}</option>`);
      el.targetRow.hidden = targets.size < 2;
      if (!current) selectTarget(target.key);
    },
    isOn(key) {
      const e = targets.get(key); if (!e) return false;
      return e.st.kind === 'expr' ? !!e.st.compiled : activeRules(e.st.rules).length > 0;
    },
    signature(key) {
      const e = targets.get(key); if (!e) return '';
      const s = e.st;
      return (s.kind === 'expr' ? `x:${s.compiled ? s.expr : ''}` : activeRules(s.rules).map((r) => `${r.join}${r.field}${r.lo}~${r.hi}`).join('|')) + s.mode;
    },
    mode: (key) => targets.get(key)?.st.mode || 'dim',
    passes(key, item) { const e = targets.get(key); return !e || compiledPasses(e, item); },
    // Fields a target's active filter uses (builder fields, or the known names in the expression).
    fieldsUsed(key) {
      const e = targets.get(key); if (!e || !api.isOn(key)) return [];
      if (e.st.kind === 'builder') return [...new Set(activeRules(e.st.rules).map((r) => r.field))];
      const known = e.target.knownNames();
      return [...new Set(fxTokenize(e.st.expr).filter((t) => t.t === 'id' && (!known || known.has(t.v))).map((t) => t.v))];
    },
    // Active filter as expression text (percent ranges resolved to their current value thresholds); '' when off.
    describe(key) {
      const e = targets.get(key); if (!e || !api.isOn(key)) return '';
      return e.st.kind === 'expr' ? e.st.expr.trim() : rulesToExpr(e.st.rules);
    },
    keys: () => [...targets.keys()],
    // Plain copy of a target's filter (tab, rules with their % or value ranges, expression, dim / hide).
    getState(key) {
      const e = targets.get(key); if (!e) return null;
      const s = e.st;
      return { kind: s.kind, mode: s.mode, expr: s.expr,
        rules: s.rules.map(({ join, field, unit, lo, hi, plo, phi }) => ({ join, field, unit, lo, hi, plo, phi })) };
    },
    setState(key, s) {
      const e = targets.get(key); if (!e || !s) return;
      const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
      const st = e.st;
      st.kind = s.kind === 'expr' ? 'expr' : 'builder';
      st.mode = s.mode === 'hide' ? 'hide' : 'dim';
      st.expr = typeof s.expr === 'string' ? s.expr : '';
      st.rules = (Array.isArray(s.rules) ? s.rules : []).filter((r) => r && typeof r.field === 'string').map((r) => ({
        uid: ++ruleUid, join: r.join === 'OR' ? 'OR' : 'AND', field: r.field, unit: r.unit === 'value' ? 'value' : 'pct',
        lo: num(r.lo), hi: num(r.hi), plo: num(r.plo), phi: num(r.phi) }));
      try { st.compiled = st.expr.trim() ? fxParse(st.expr, e.target.knownNames()) : null; } catch { st.compiled = null; }
      if (key === current) { selectTarget(key); if (st.kind === 'expr') applyExpr(); else { changed(); renderStatus(); } }
      else e.target.changed();
    },
    report(key, rep) { const e = targets.get(key); if (!e) return; e.report = rep; if (key === current) renderStatus(); },
    // opts.fields: the target's field list changed (e.g. raw fields discovered) → redraw the cards / re-check the expression
    refresh(key, opts = {}) {
      if (key !== current) return;
      if (opts.fields) {
        const { st } = T();
        if (st.kind === 'expr' && st.expr) applyExpr(); else if (st.rules.length) renderRows();
      }
      renderStatus();
    },
  };

  // ---------------------------------------------------------------- builder cards
  function computeRuleStats(r) {
    const { target } = T();
    const info = target.fieldInfo(r.field);
    const { vals, n } = target.values(r.field);
    const stats = T().stats;
    if (!vals.length) { stats.set(r.uid, { vals, n, info }); return false; }
    let b0 = quantile(vals, 0.01), b1 = quantile(vals, 0.99);   // slider ends; beyond them = open-ended
    if (!(b1 > b0)) { b0 = vals[0]; b1 = vals[vals.length - 1]; }
    if (!(b1 > b0)) b1 = b0 + 1;
    const span = b1 - b0;
    const dec = span > 50 ? 0 : span > 5 ? 1 : span > 0.5 ? 2 : 3;
    const round = (v) => Number(v.toFixed(dec));
    // share of values below v (0..1), by binary search
    const rank = (v) => { let a = 0, b = vals.length; while (a < b) { const m = (a + b) >> 1; if (vals[m] < v) a = m + 1; else b = m; } return a / vals.length; };
    stats.set(r.uid, {
      vals, b0, b1, n, info, rank, round,
      toVal: (pos) => round(b0 + (pos / SLIDER_STEPS) * span),
      toPos: (v) => Math.round(Math.min(1, Math.max(0, (v - b0) / span)) * SLIDER_STEPS),
    });
    return r.unit === 'pct' ? resolvePct(r) : false;
  }
  // Percentile range -> value thresholds on the loaded values. Returns true when they changed.
  function resolvePct(r) {
    const st = T().stats.get(r.uid);
    if (!st?.vals.length) return false;   // nothing loaded right now: keep the last thresholds
    const lo = r.plo == null ? null : st.round(quantile(st.vals, r.plo / 100));
    const hi = r.phi == null ? null : st.round(quantile(st.vals, r.phi / 100));
    const diff = lo !== r.lo || hi !== r.hi;
    r.lo = lo; r.hi = hi;
    return diff;
  }
  const pctTxt = (p) => `p${Number(p.toFixed(1))}`;
  function histogramSvg(r, st) {
    return r.unit === 'pct' ? percentileSvg(r, st) : valueSvg(r, st);
  }
  // Percent mode: 30 slices of ~3.3 % of the loaded items each; bar height = value at that percentile.
  function percentileSvg(r, st) {
    const nb = 30, w = 290, h = 54, pad = 2, bw = (w - 2 * pad) / nb;
    const lo = r.plo ?? 0, hi = r.phi ?? 100;
    let svg = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(st.info.label)} by percentile">`;
    for (let i = 0; i < nb; i++) {
      const pa = (100 * i) / nb, pb = (100 * (i + 1)) / nb;
      const va = quantile(st.vals, pa / 100), vb = quantile(st.vals, pb / 100), vm = quantile(st.vals, (pa + pb) / 200);
      const t = Math.min(1, Math.max(0.04, (vm - st.b0) / (st.b1 - st.b0)));
      const bh = (h - 4) * t;
      const inRange = pb > lo && pa < hi;
      svg += `<rect x="${(pad + i * bw + 0.5).toFixed(1)}" y="${(h - bh).toFixed(1)}" width="${Math.max(1, bw - 1.5).toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" style="fill:${inRange ? 'var(--fig-red)' : '#d9d9d6'}"><title>${pctTxt(pa)}–${pctTxt(pb)}: ${fmtShort(va, st.info)} – ${fmtShort(vb, st.info)}${st.info.unit || ''}</title></rect>`;
    }
    return svg + '</svg>';
  }
  function valueSvg(r, st) {
    const nb = 30, w = 290, h = 54, pad = 2;
    const bins = new Array(nb).fill(0);
    for (const v of st.vals) bins[Math.min(nb - 1, Math.max(0, Math.floor(((v - st.b0) / (st.b1 - st.b0)) * nb)))]++;
    const maxC = Math.max(1, ...bins), bw = (w - 2 * pad) / nb;
    let svg = `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Distribution of ${esc(st.info.label)}">`;
    bins.forEach((c, i) => {
      if (!c) return;
      const a = st.b0 + ((st.b1 - st.b0) * i) / nb, b = st.b0 + ((st.b1 - st.b0) * (i + 1)) / nb;
      const inRange = (r.lo == null || b > r.lo) && (r.hi == null || a < r.hi);
      const bh = Math.max(1.5, ((h - 4) * c) / maxC);
      svg += `<rect x="${(pad + i * bw + 0.5).toFixed(1)}" y="${(h - bh).toFixed(1)}" width="${Math.max(1, bw - 1.5).toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" style="fill:${inRange ? 'var(--fig-red)' : '#d9d9d6'}"><title>${fmtShort(a, st.info)} – ${fmtShort(b, st.info)}${st.info.unit || ''}: ${c}</title></rect>`;
    });
    return svg + '</svg>';
  }
  // Refresh one card from its rule (fromSlider: do not touch the slider the user is dragging).
  function updateCard(r, fromSlider = false) {
    const card = el.rows.querySelector(`.rc[data-uid="${r.uid}"]`);
    if (!card) return;
    const { target, stats } = T();
    const st = stats.get(r.uid) || (computeRuleStats(r), stats.get(r.uid));
    const body = card.querySelector('.rc-body'), empty = card.querySelector('.rc-empty');
    const noun = target.itemLabel();
    card.classList.toggle('active', r.lo != null || r.hi != null);
    if (!st.vals.length) {
      body.hidden = true; empty.hidden = false;
      empty.textContent = `No ${noun} values loaded for this feature${target.emptyNote ? target.emptyNote() : ''}.`;
      return;
    }
    body.hidden = false; empty.hidden = true;
    card.querySelector('.rc-hist').innerHTML = histogramSvg(r, st);
    const pct = r.unit === 'pct';
    card.querySelectorAll('[data-unit]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.unit === r.unit)));
    const lo = card.querySelector('input[data-k=lo]'), hi = card.querySelector('input[data-k=hi]');
    const pa = pct ? (r.plo == null ? 0 : Math.round((r.plo / 100) * SLIDER_STEPS)) : r.lo == null ? 0 : st.toPos(r.lo);
    const pb = pct ? (r.phi == null ? SLIDER_STEPS : Math.round((r.phi / 100) * SLIDER_STEPS)) : r.hi == null ? SLIDER_STEPS : st.toPos(r.hi);
    if (!fromSlider) { lo.value = pa; hi.value = pb; }
    const fill = card.querySelector('.fill');
    fill.style.left = `${(pa / SLIDER_STEPS) * 100}%`;
    fill.style.width = `${((pb - pa) / SLIDER_STEPS) * 100}%`;
    const loT = card.querySelector('input[data-k=loText]'), hiT = card.querySelector('input[data-k=hiText]');
    if (document.activeElement !== loT) loT.value = (pct ? r.plo : r.lo) ?? '';
    if (document.activeElement !== hiT) hiT.value = (pct ? r.phi : r.hi) ?? '';
    loT.placeholder = pct ? 'from 0 %' : `min (${fmtShort(st.vals[0], st.info)})`;
    hiT.placeholder = pct ? 'to 100 %' : `max (${fmtShort(st.vals[st.vals.length - 1], st.info)})`;
    loT.setAttribute('aria-label', pct ? 'Minimum percentile' : 'Minimum value');
    hiT.setAttribute('aria-label', pct ? 'Maximum percentile' : 'Maximum value');
    card.querySelectorAll('.rc-pct').forEach((x) => { x.hidden = !pct; });
    let inR = 0;
    for (const v of st.vals) if ((r.lo == null || v >= r.lo) && (r.hi == null || v <= r.hi)) inR++;
    const u = st.info.unit || '';
    const thresholds = pct && (r.lo != null || r.hi != null)
      ? `${r.plo == null ? 'p0' : pctTxt(r.plo)}–${r.phi == null ? 'p100' : pctTxt(r.phi)} = ${r.lo == null ? 'min' : fmtShort(r.lo, st.info)} – ${r.hi == null ? 'max' : fmtShort(r.hi, st.info)}${u} · ` : '';
    card.querySelector('.rc-n').textContent = r.lo == null && r.hi == null
      ? `Full range · ${NUM_FMT.format(st.vals.length)} of ${NUM_FMT.format(st.n)} loaded ${noun} have a value${pct ? ' (percentiles of these)' : ''}`
      : `${thresholds}${NUM_FMT.format(inR)} of ${NUM_FMT.format(st.n)} loaded ${noun} in range (this condition alone)`;
  }
  function renderRows() {
    const { target, st } = T();
    const rules = st.rules;
    el.rows.innerHTML = rules.length ? rules.map((r, i) => `
      ${i > 0 ? `<div class="flt-join" data-uid="${r.uid}">
        <button type="button" data-join="AND" aria-pressed="${r.join === 'AND'}">AND</button>
        <button type="button" data-join="OR" aria-pressed="${r.join === 'OR'}">OR</button></div>` : ''}
      <div class="rc" data-uid="${r.uid}">
        <div class="rc-head">
          <select data-k="field" aria-label="Feature">${target.fieldOptionsHtml(r.field)}</select>
          <span class="rc-unit" role="group" aria-label="Range in">
            <button type="button" data-unit="pct" aria-pressed="${r.unit === 'pct'}" title="Range in percentiles of the loaded values">%</button>
            <button type="button" data-unit="value" aria-pressed="${r.unit === 'value'}" title="Range in actual values">123</button>
          </span>
          <button class="x" type="button" data-k="remove" aria-label="Remove condition">✕</button>
        </div>
        <p class="rc-empty note" hidden></p>
        <div class="rc-body">
          <div class="rc-hist"></div>
          <div class="rc-dual"><div class="track"></div><div class="fill"></div>
            <input type="range" data-k="lo" min="0" max="${SLIDER_STEPS}" step="1" value="0" aria-label="Minimum">
            <input type="range" data-k="hi" min="0" max="${SLIDER_STEPS}" step="1" value="${SLIDER_STEPS}" aria-label="Maximum">
          </div>
          <div class="rc-vals">
            <input data-k="loText" inputmode="decimal" aria-label="Minimum value"><span class="rc-pct" hidden>%</span><span>–</span>
            <input data-k="hiText" inputmode="decimal" aria-label="Maximum value"><span class="rc-pct" hidden>%</span>
            <button type="button" class="rc-reset" data-k="reset" title="Back to the full range">reset</button>
          </div>
          <div class="rc-n note"></div>
        </div>
      </div>`).join('') + `<div class="rc-add-row">
        <button type="button" class="rc-add" data-add="AND"><b>+</b> AND feature range</button>
        <button type="button" class="rc-add" data-add="OR"><b>+</b> OR feature range</button></div>`
      : '<button type="button" class="rc-add rc-add-first" data-add="AND"><b>+</b> Add a feature range</button>';
    let moved = false;
    for (const r of rules) { moved = computeRuleStats(r) || moved; updateCard(r); }
    if (moved) changed();
    renderStatus();
  }

  function renderStatus() {
    const entry = T();
    if (!entry) return;
    const { target, st, report } = entry;
    // keep the cards' distributions in step with the loaded data
    let moved = false;
    if (st.kind === 'builder') for (const r of st.rules) { moved = computeRuleStats(r) || moved; updateCard(r, document.activeElement?.closest?.('.rc-dual') != null); }
    if (moved) changed();   // percentile thresholds shifted with the loaded data
    if (api.isOn(current) && report) el.count.textContent = `${NUM_FMT.format(report.matched)} of ${NUM_FMT.format(report.total)} ${target.itemLabel()} match`;
    else if (st.kind === 'expr' && st.expr.trim() && !st.compiled) el.count.textContent = 'Expression invalid · filter off';
    else el.count.textContent = '';
    const hasOr = st.kind === 'builder' && activeRules(st.rules).some((r, i) => i > 0 && r.join === 'OR');
    // explanations live behind the (i) next to "Filter"
    ui.setInfo(el.info, [HOW_TO, api.isOn(current) && target.note ? target.note() : '',
      hasOr ? 'AND is evaluated before OR: A AND B OR C = (A AND B) OR C (use the Expression tab for brackets).' : ''].filter(Boolean).join('\n\n'));
  }

  // ---------------------------------------------------------------- expression editor
  function tokenAtCaret() {
    const v = el.fx.value, c = el.fx.selectionStart;
    let a = c;
    while (a > 0 && /[A-Za-z0-9_]/.test(v[a - 1])) a--;
    const before = v.slice(0, a);   // no autocomplete inside quoted text / regex
    const quotes = (before.match(/"/g) || []).length + (before.match(/'/g) || []).length;
    if (quotes % 2 === 1) return null;
    return { start: a, end: c, text: v.slice(a, c) };
  }
  let acItems = [], acIndex = 0;
  function candidates(prefix) {
    const p = prefix.toLowerCase();
    const items = [...T().target.completions(),
      { k: 'AND', d: 'both conditions' }, { k: 'OR', d: 'either condition' }, { k: 'NOT', d: 'negate the next condition' }];
    const starts = items.filter((x) => x.k.toLowerCase().startsWith(p));
    const contains = items.filter((x) => !x.k.toLowerCase().startsWith(p) && (x.k.toLowerCase().includes(p) || x.d.toLowerCase().includes(p)));
    return [...starts, ...contains].slice(0, 12);
  }
  function showAc() {
    const tok = tokenAtCaret();
    if (!tok || !tok.text || /^\d/.test(tok.text)) { hideAc(); return; }
    acItems = candidates(tok.text);
    if (!acItems.length || (acItems.length === 1 && acItems[0].k === tok.text)) { hideAc(); return; }
    acIndex = 0;
    el.ac.innerHTML = acItems.map((x, i) => `<li role="option" data-i="${i}" aria-selected="${i === 0}"><span class="k">${esc(x.k)}</span><span class="d">${esc(x.d)}</span></li>`).join('');
    el.ac.hidden = false;
  }
  function hideAc() { el.ac.hidden = true; acItems = []; }
  function acceptAc(i) {
    const tok = tokenAtCaret(), item = acItems[i];
    if (!tok || !item) return;
    const v = el.fx.value, insert = item.k + ' ';
    el.fx.value = v.slice(0, tok.start) + insert + v.slice(tok.end).replace(/^[A-Za-z0-9_]*\s?/, '');
    const caret = tok.start + insert.length;
    el.fx.setSelectionRange(caret, caret);
    el.fx.focus();
    hideAc();
    applyExpr();
  }
  function applyExpr() {
    const { st, target } = T();
    const src = el.fx.value;
    st.expr = src;
    el.fx.classList.remove('bad', 'good');
    el.msg.className = 'fx-msg';
    if (!src.trim()) { st.compiled = null; el.msg.textContent = 'Empty: everything is shown.'; changed(); renderStatus(); return; }
    try {
      const known = target.knownNames();
      st.compiled = fxParse(src, known);
      el.fx.classList.add('good'); el.msg.classList.add('good');
      el.msg.textContent = known ? '✓ Valid' : '✓ Valid (field names are checked once data has loaded)';
    } catch (e) {
      st.compiled = null;
      el.fx.classList.add('bad'); el.msg.classList.add('bad');
      const pos = e.pos ?? 0;
      const snippet = src.slice(Math.max(0, pos - 18), pos + 18).replace(/\n/g, ' ');
      el.msg.textContent = `${e.message || String(e)} (at character ${pos + 1}: …${snippet}…)`;
    }
    changed();
    renderStatus();
  }

  // ---------------------------------------------------------------- tabs, target switch, wiring
  function setKind(kind) {
    const { st } = T();
    st.kind = kind;
    root.querySelectorAll('.flt-tabs button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.kind === kind)));
    q('#flt-builder').hidden = kind !== 'builder';
    q('#flt-expr').hidden = kind !== 'expr';
    if (kind === 'expr') applyExpr(); else { changed(); renderStatus(); }
  }
  function selectTarget(key) {
    current = key;
    el.target.value = key;
    const { st, target } = T();
    el.fx.placeholder = target.exprPlaceholder || 'e.g. field_a > 300 AND (field_b > 20 OR field_c >= 25)';
        el.fx.value = st.expr;
    el.mode.value = st.mode;
    const ex = target.examples?.() || [];
    q('#flt-ex-row').hidden = !ex.length;
    q('#flt-examples').innerHTML = `<option value="">Try an example…</option>${ex.map((e, i) => `<option value="${i}">${esc(e.label)}</option>`).join('')}`;
    ui.setInfo(el.exInfo, '');
    root.querySelectorAll('.flt-tabs button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.kind === st.kind)));
    q('#flt-builder').hidden = st.kind !== 'builder';
    q('#flt-expr').hidden = st.kind !== 'expr';
    renderRows();
  }
  el.target.addEventListener('change', () => selectTarget(el.target.value));
  // example questions: fill the expression editor with a ready-made filter that users can then adjust
  q('#flt-examples').addEventListener('change', (e) => {
    const ex = T().target.examples?.()[Number(e.target.value)];
    if (!ex) return;
    el.fx.value = ex.expr;
    setKind('expr');
    ui.setInfo(el.exInfo, `${ex.label}: ${ex.why ? `${ex.why} ` : ''}Thresholds are examples: edit the expression to fit your question.`);
    e.target.value = '';
  });
  root.querySelectorAll('.flt-tabs button').forEach((b) => b.addEventListener('click', () => setKind(b.dataset.kind)));
  q('#flt-clear').addEventListener('click', () => {
    const { st } = T();
    if (st.kind === 'expr') { el.fx.value = ''; applyExpr(); return; }
    st.rules = []; renderRows(); changed();
  });
  q('#flt-to-expr').addEventListener('click', () => {
    const txt = rulesToExpr(T().st.rules);
    if (txt) el.fx.value = txt;
    setKind('expr');
    el.fx.focus();
  });
  el.mode.addEventListener('change', () => { T().st.mode = el.mode.value; changed(); });

  const fxDebounced = debounce(applyExpr, 300);
  el.fx.addEventListener('input', () => { showAc(); fxDebounced(); });
  el.fx.addEventListener('click', showAc);
  el.fx.addEventListener('blur', () => setTimeout(hideAc, 150));
  el.fx.addEventListener('keydown', (e) => {
    if (el.ac.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      acIndex = (acIndex + (e.key === 'ArrowDown' ? 1 : -1) + acItems.length) % acItems.length;
      el.ac.querySelectorAll('li').forEach((li, i) => li.setAttribute('aria-selected', String(i === acIndex)));
      el.ac.children[acIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); acceptAc(acIndex); }
    else if (e.key === 'Escape') hideAc();
  });
  el.ac.addEventListener('mousedown', (e) => { const li = e.target.closest('li'); if (li) { e.preventDefault(); acceptAc(Number(li.dataset.i)); } });

  const ruleOf = (node) => T().st.rules.find((r) => String(r.uid) === node.closest('[data-uid]')?.dataset.uid);
  el.rows.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) { T().st.rules.push({ uid: ++ruleUid, join: add.dataset.add, field: T().target.defaultField(), lo: null, hi: null, unit: 'pct', plo: null, phi: null }); renderRows(); return; }
    const t = e.target, r = ruleOf(t);
    if (!r) return;
    if (t.dataset.join) { r.join = t.dataset.join; renderRows(); changed(); }
    else if (t.dataset.k === 'remove') { T().st.rules = T().st.rules.filter((x) => x !== r); renderRows(); changed(); }
    else if (t.dataset.k === 'reset') { r.lo = null; r.hi = null; r.plo = null; r.phi = null; updateCard(r); changed(); }
    else if (t.dataset.unit && t.dataset.unit !== r.unit) {
      const st = T().stats.get(r.uid);
      if (t.dataset.unit === 'pct') {   // keep the same selection, expressed as percentiles
        const toP = (v) => (v == null || !st?.rank ? null : Number((st.rank(v) * 100).toFixed(1)));
        r.plo = toP(r.lo); r.phi = toP(r.hi);
        if (r.plo === 0) r.plo = null;
        if (r.phi === 100) r.phi = null;
        r.unit = 'pct';
        resolvePct(r);
      } else r.unit = 'value';          // r.lo / r.hi already hold the resolved values
      updateCard(r); changed();
    }
  });
  el.rows.addEventListener('change', (e) => {
    const t = e.target, r = ruleOf(t);
    if (!r) return;
    if (t.dataset.k === 'field') { r.field = t.value; r.lo = null; r.hi = null; r.plo = null; r.phi = null; computeRuleStats(r); updateCard(r); changed(); }
    if (t.dataset.k === 'loText' || t.dataset.k === 'hiText') {
      let v = t.value.trim() === '' ? null : Number(t.value.replace(',', '.').replace('%', ''));
      if (v !== null && !Number.isFinite(v)) return;
      if (r.unit === 'pct') {
        if (v !== null) v = Math.min(100, Math.max(0, v));
        if (t.dataset.k === 'loText') r.plo = v === 0 ? null : v; else r.phi = v === 100 ? null : v;
        if (r.plo != null && r.phi != null && r.plo > r.phi) [r.plo, r.phi] = [r.phi, r.plo];
        resolvePct(r);
      } else {
        if (t.dataset.k === 'loText') r.lo = v; else r.hi = v;
        if (r.lo != null && r.hi != null && r.lo > r.hi) [r.lo, r.hi] = [r.hi, r.lo];
      }
      updateCard(r); changed();
    }
  });
  el.rows.addEventListener('input', (e) => {
    const t = e.target, r = ruleOf(t);
    if (!r || (t.dataset.k !== 'lo' && t.dataset.k !== 'hi')) return;
    const st = T().stats.get(r.uid);
    if (!st?.toVal) return;
    const card = t.closest('.rc');
    let a = Number(card.querySelector('input[data-k=lo]').value), b = Number(card.querySelector('input[data-k=hi]').value);
    if (a > b) { if (t.dataset.k === 'lo') { a = b; t.value = a; } else { b = a; t.value = b; } }
    if (r.unit === 'pct') {                        // 0.1 % steps; a handle at the end = open-ended
      r.plo = a <= 0 ? null : Number(((a / SLIDER_STEPS) * 100).toFixed(1));
      r.phi = b >= SLIDER_STEPS ? null : Number(((b / SLIDER_STEPS) * 100).toFixed(1));
      resolvePct(r);
    } else {
      r.lo = a <= 0 ? null : st.toVal(a);          // a handle at the end = open-ended (includes outliers)
      r.hi = b >= SLIDER_STEPS ? null : st.toVal(b);
    }
    updateCard(r, true);
    changed();
  });

  return api;
}
