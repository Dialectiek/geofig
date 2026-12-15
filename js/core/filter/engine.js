import { t as tx } from '../i18n.js';   // `t` is used for tokens here
// Filter engine (no DOM): range rules joined by AND / OR, and a small expression language with brackets and regex.
// Works on any "filter target" (see panel.js); the target supplies field values.
//
// Range rules: { uid, join: 'AND'|'OR', field, lo, hi } (lo/hi null = open end). AND binds before OR:
//   A AND B OR C AND D  =  (A AND B) OR (C AND D). Missing / suppressed values never match.

export const activeRules = (rules) => rules.filter((r) => r.lo != null || r.hi != null);

// value(item, field) -> { s: 'ok'|..., v }
export function rulesPass(rules, item, value) {
  const act = activeRules(rules);
  if (!act.length) return true;
  let groupOk = true;
  for (let i = 0; i < act.length; i++) {
    const r = act[i];
    if (i > 0 && r.join === 'OR') { if (groupOk) return true; groupOk = true; }
    if (!groupOk) continue;
    const x = value(item, r.field);
    groupOk = x.s === 'ok' && (r.lo == null || x.v >= r.lo) && (r.hi == null || x.v <= r.hi);
  }
  return groupOk;
}

// Builder rules -> expression text with the same meaning (AND before OR).
export function rulesToExpr(rules) {
  return activeRules(rules).map((r, i) => {
    const parts = [];
    if (r.lo != null) parts.push(`${r.field} >= ${r.lo}`);
    if (r.hi != null) parts.push(`${r.field} <= ${r.hi}`);
    return `${i ? ` ${r.join} ` : ''}${parts.join(' AND ')}`;
  }).join('');
}

// ---- expression filter: tokenizer + recursive-descent parser -> evaluator
// expr := or ; or := and (OR and)* ; and := not (AND not)* ; not := NOT not | '(' expr ')' | operand op operand
const FX_OPS = { '>': '>', '>=': '>=', '≥': '>=', '<': '<', '<=': '<=', '≤': '<=', '=': '=', '==': '=', '!=': '!=', '≠': '!=', '<>': '!=', '~': '~', '=~': '~', '!~': '!~' };
export function fxTokenize(src) {
  const toks = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    const start = i;
    if (c === '"' || c === "'" || c === '/') {
      let v = ''; i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === '\\' && src[i + 1] === c) { v += c; i += 2; continue; }   // \" \' \/ escape the delimiter
        if (src[i] === '\\' && i + 1 < src.length) { v += src[i] + src[i + 1]; i += 2; continue; }   // keep regex escapes like \d
        v += src[i++];
      }
      if (src[i] !== c) throw { message: c === '/' ? tx('Unclosed regex starting here') : tx('Unclosed text starting here'), pos: start };
      i++; toks.push({ t: 'str', v, pos: start }); continue;
    }
    const num = /^(\d+(?:[.,]\d+)?|[.,]\d+)/.exec(src.slice(i));
    if (num) { toks.push({ t: 'num', v: Number(num[1].replace(',', '.')), pos: start }); i += num[1].length; continue; }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) {
      const w = id[0], up = w.toUpperCase();
      toks.push(['AND', 'OR', 'NOT'].includes(up) ? { t: 'kw', v: up, pos: start } : { t: 'id', v: w, pos: start });
      i += w.length; continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '&&') { toks.push({ t: 'kw', v: 'AND', pos: start }); i += 2; continue; }
    if (two === '||') { toks.push({ t: 'kw', v: 'OR', pos: start }); i += 2; continue; }
    if (FX_OPS[two]) { toks.push({ t: 'op', v: FX_OPS[two], pos: start }); i += 2; continue; }
    if (FX_OPS[c]) { toks.push({ t: 'op', v: FX_OPS[c], pos: start }); i++; continue; }
    if (c === '!') { toks.push({ t: 'kw', v: 'NOT', pos: start }); i++; continue; }
    if (c === '(' || c === ')') { toks.push({ t: c, pos: start }); i++; continue; }
    if (c === '-') { toks.push({ t: '-', pos: start }); i++; continue; }
    throw { message: tx('Unexpected character “{c}”', { c }), pos: start };
  }
  return toks;
}
export function fxParse(src, known) {   // known: Set of field names, or null = do not check (data not loaded yet)
  const toks = fxTokenize(src);
  if (!toks.length) return null;
  let k = 0;
  const peek = () => toks[k];
  const endPos = src.length;
  const fail = (msg, tok) => { throw { message: msg, pos: tok ? tok.pos : endPos }; };
  function operand() {
    const t = toks[k];
    if (!t) fail(tx('Expected a field, number or text'));
    if (t.t === '-' && toks[k + 1]?.t === 'num') { k += 2; return { type: 'num', v: -toks[k - 1].v }; }
    if (t.t === 'num') { k++; return { type: 'num', v: t.v }; }
    if (t.t === 'str') { k++; return { type: 'str', v: t.v, pos: t.pos }; }
    if (t.t === 'id') {
      if (known && !known.has(t.v)) fail(tx('Unknown field “{name}”', { name: t.v }), t);
      k++; return { type: 'field', name: t.v };
    }
    fail(tx('Expected a field, number or text, got “{got}”', { got: t.v ?? t.t }), t);
  }
  function comparison() {
    const t = peek();
    if (t && t.t === 'kw' && t.v === 'NOT') { k++; return { type: 'not', a: comparison() }; }
    if (t && t.t === '(') {
      k++;
      const e = orExpr();
      if (peek()?.t !== ')') fail(tx('Missing “)”'), peek());
      k++; return e;
    }
    const l = operand();
    const opTok = peek();
    if (!opTok || opTok.t !== 'op') fail(tx('Expected a comparison operator (> >= < <= = != ~ !~)'), opTok);
    k++;
    const r = operand();
    const node = { type: 'cmp', op: opTok.v, l, r };
    if (node.op === '~' || node.op === '!~') {
      if (r.type !== 'str') fail(tx('A regex needs text on the right, e.g. postcode6 ~ "^18"'), opTok);
      try { node.re = new RegExp(r.v, 'i'); } catch (e) { fail(tx('Invalid regex: {error}', { error: e.message }), r); }
    }
    return node;
  }
  function andExpr() {
    let a = comparison();
    while (peek()?.t === 'kw' && peek().v === 'AND') { k++; a = { type: 'and', a, b: comparison() }; }
    return a;
  }
  function orExpr() {
    let a = andExpr();
    while (peek()?.t === 'kw' && peek().v === 'OR') { k++; a = { type: 'or', a, b: andExpr() }; }
    return a;
  }
  const ast = orExpr();
  if (k < toks.length) fail(tx('Unexpected “{got}” (missing AND / OR?)', { got: toks[k].v ?? toks[k].t }), toks[k]);
  return ast;
}
export function fxEval(n, item, valueOf) {   // valueOf(item, fieldName) -> number | string | undefined
  switch (n.type) {
    case 'or': return fxEval(n.a, item, valueOf) || fxEval(n.b, item, valueOf);
    case 'and': return fxEval(n.a, item, valueOf) && fxEval(n.b, item, valueOf);
    case 'not': return !fxEval(n.a, item, valueOf);
    case 'cmp': {
      const a = n.l.type === 'field' ? valueOf(item, n.l.name) : n.l.v, b = n.r.type === 'field' ? valueOf(item, n.r.name) : n.r.v;
      if (a === undefined || b === undefined) return false;
      if (n.op === '~') return n.re.test(String(a));
      if (n.op === '!~') return !n.re.test(String(a));
      const na = typeof a === 'number' ? a : Number(a), nb = typeof b === 'number' ? b : Number(b);
      const numeric = Number.isFinite(na) && Number.isFinite(nb) && (typeof a === 'number' || typeof b === 'number');
      if (n.op === '=' || n.op === '!=') {
        const eq = numeric ? Math.abs(na - nb) < 1e-9 : String(a).toLowerCase() === String(b).toLowerCase();
        return n.op === '=' ? eq : !eq;
      }
      if (!numeric) return false;
      return n.op === '>' ? na > nb : n.op === '>=' ? na >= nb : n.op === '<' ? na < nb : na <= nb;
    }
    default: return false;
  }
}