// Formulas for saved features (no DOM): numbers from CBS fields and indicators, optionally of another year.
//   name, name[2020]            a CBS field or indicator (of the map's year, or of that year)
//   + - * / ( )                 arithmetic           > >= < <= = !=   comparison → 1 / 0
//   AND OR NOT                  combine comparisons (1 / 0)
// evaluate() returns { s, v } like the indicators: when an input is not 'ok' its status is passed on (combine()),
// and dividing by 0 gives no value ('discontinued').
import { combine } from './indicators.js';
import { t as tx } from '../../core/i18n.js';

const OPS = ['>=', '<=', '!=', '<>', '==', '>', '<', '=', '+', '-', '*', '/', '(', ')'];

function tokenize(src) {
  const toks = [];
  let i = 0;
  while (i < src.length) {
    if (/\s/.test(src[i])) { i++; continue; }
    const rest = src.slice(i);
    let m = /^\d+(?:[.,]\d+)?/.exec(rest);
    if (m) { toks.push({ t: 'num', v: Number(m[0].replace(',', '.')), pos: i }); i += m[0].length; continue; }
    m = /^([A-Za-z_][A-Za-z0-9_]*)(?:\s*\[\s*(\d{4})\s*\])?/.exec(rest);
    if (m) {
      const up = m[1].toUpperCase();
      toks.push(['AND', 'OR', 'NOT'].includes(up) && !m[2] ? { t: 'kw', v: up, pos: i } : { t: 'name', v: m[1], year: m[2] ? Number(m[2]) : null, pos: i });
      i += m[0].length; continue;
    }
    const op = OPS.find((o) => rest.startsWith(o));
    if (!op) throw { message: tx('Unexpected “{got}”', { got: src[i] }), pos: i };
    toks.push({ t: 'op', v: op === '<>' ? '!=' : op === '==' ? '=' : op, pos: i });
    i += op.length;
  }
  return toks;
}

// parse(text, known) -> { ast, names: Set, years: Set, refs: [{ name, year }] (names with a year) }; known = Set of allowed names (null = do not check).
export function parse(src, known = null) {
  const toks = tokenize(src), names = new Set(), years = new Set(), refs = [];
  let k = 0;
  const peek = () => toks[k], isOp = (...v) => peek()?.t === 'op' && v.includes(peek().v), isKw = (v) => peek()?.t === 'kw' && peek().v === v;
  const fail = (msg) => { throw { message: msg, pos: peek()?.pos ?? src.length }; };
  const or = () => { let a = and(); while (isKw('OR')) { k++; a = { op: 'OR', a, b: and() }; } return a; };
  const and = () => { let a = not(); while (isKw('AND')) { k++; a = { op: 'AND', a, b: not() }; } return a; };
  const not = () => (isKw('NOT') ? (k++, { op: 'NOT', a: not() }) : cmp());
  const cmp = () => { const a = sum(); if (isOp('>', '>=', '<', '<=', '=', '!=')) { const op = toks[k++].v; return { op, a, b: sum() }; } return a; };
  const sum = () => { let a = term(); while (isOp('+', '-')) { const op = toks[k++].v; a = { op, a, b: term() }; } return a; };
  const term = () => { let a = unary(); while (isOp('*', '/')) { const op = toks[k++].v; a = { op, a, b: unary() }; } return a; };
  const unary = () => (isOp('-') ? (k++, { op: 'neg', a: unary() }) : primary());
  function primary() {
    const t = peek();
    if (!t) fail(tx('The formula ends too early'));
    if (t.t === 'num') { k++; return { num: t.v }; }
    if (t.t === 'name') {
      if (known && !known.has(t.v)) fail(tx('Unknown field “{name}”', { name: t.v }));
      k++; names.add(t.v); if (t.year) { years.add(t.year); refs.push({ name: t.v, year: t.year }); }
      return { name: t.v, year: t.year };
    }
    if (isOp('(')) { k++; const e = or(); if (!isOp(')')) fail(tx('Missing “)”')); k++; return e; }
    return fail(tx('Unexpected “{got}”', { got: t.v }));
  }
  if (!toks.length) fail(tx('Empty formula'));
  const ast = or();
  if (k < toks.length) fail(tx('Unexpected “{got}”', { got: peek().v }));
  return { ast, names, years, refs };
}

// get(name, year) -> { s, v } for one area.
export function evaluate(n, get) {
  if ('num' in n) return { s: 'ok', v: n.num };
  if (n.name) return get(n.name, n.year);
  const a = evaluate(n.a, get), b = n.b ? evaluate(n.b, get) : { s: 'ok', v: 0 };
  const s = combine([a, b]);
  if (s !== 'ok') return { s };
  const x = a.v, y = b.v;
  switch (n.op) {
    case 'neg': return { s, v: -x };
    case 'NOT': return { s, v: x ? 0 : 1 };
    case '+': return { s, v: x + y };
    case '-': return { s, v: x - y };
    case '*': return { s, v: x * y };
    case '/': return y === 0 ? { s: 'discontinued' } : { s, v: x / y };
    case 'AND': return { s, v: x && y ? 1 : 0 };
    case 'OR': return { s, v: x || y ? 1 : 0 };
    case '>': return { s, v: x > y ? 1 : 0 };
    case '>=': return { s, v: x >= y ? 1 : 0 };
    case '<': return { s, v: x < y ? 1 : 0 };
    case '<=': return { s, v: x <= y ? 1 : 0 };
    case '=': return { s, v: x === y ? 1 : 0 };
    default: return { s, v: x !== y ? 1 : 0 };
  }
}