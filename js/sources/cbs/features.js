// Saved features: named formulas (formula.js), stored in localStorage, that become CBS indicators. Each level (PC6,
// PC4) is computed from its own figures, exactly like the built-in indicators, so every place that lists the
// indicators (Indicator menu, Builder, Expression, Selected tab, export) shows them too.
import { parse, evaluate } from './formula.js';
import { I, INDICATORS, addIndicator, removeIndicator } from './indicators.js';
import { t } from '../../core/i18n.js';

const STORE = 'geofig.features.v1';
const NAME = /^[a-z][a-z0-9_]{0,40}$/;
const BUILT_IN = new Set(INDICATORS.map((d) => d.key));   // features may use these and CBS fields, not other features

// valueOf(f, name, year, props) -> { s, v }: a field or indicator of area f, for the map's year (year null) or another.
export function createFeatures({ valueOf }) {
  let list = [];
  try { list = JSON.parse(localStorage.getItem(STORE) || '[]').filter((x) => x && NAME.test(x.name) && x.formula); } catch { list = []; }

  function toIndicator({ name, formula }) {
    const { ast } = parse(formula);
    return I('Saved features', name, name, { note: formula, decimals: 2, compute: (p, f) => evaluate(ast, (n, y) => valueOf(f, n, y, p)) });
  }
  for (const x of list) { try { addIndicator(toIndicator(x)); } catch { /* a broken formula is skipped */ } }
  const persist = () => localStorage.setItem(STORE, JSON.stringify(list));

  return {
    list: () => list.slice(),
    get: (name) => list.find((x) => x.name === name) || null,
    // Every year that a saved formula names, e.g. [2020, 2024] (those are loaded as well).
    years: () => [...new Set(list.flatMap((x) => { try { return [...parse(x.formula).years]; } catch { return []; } }))],
    // Every name used with a year, e.g. [{ name: 'aantal_inwoners', year: 2020 }] (the export fetches those).
    refs: () => list.flatMap((x) => { try { return parse(x.formula).refs; } catch { return []; } }),
    // Names a formula may use (built-in indicators and CBS fields; not other saved features).
    isBuiltIn: (key) => BUILT_IN.has(key),
    // Check a formula without saving it: null when fine, else { message, pos } (pos = character index).
    check(formula, rawFields) {
      try { parse(formula, rawFields ? new Set([...BUILT_IN, ...rawFields]) : null); return null; }
      catch (e) { return { message: e.message || String(e), pos: e.pos ?? 0 }; }
    },
    // Add or replace (`editing` = the old name). rawFields: the CBS field names (null = not known yet). Returns an error or null.
    save(name, formula, rawFields, editing = null) {
      if (!NAME.test(name)) return t('Name: lowercase letters, digits and _, starting with a letter.');
      if ((BUILT_IN.has(name) || rawFields?.includes(name) || list.some((x) => x.name === name)) && name !== editing) return t('“{name}” is already used.', { name });
      try { parse(formula, rawFields ? new Set([...BUILT_IN, ...rawFields]) : null); } catch (e) { return `${e.message} (${t('character {n}', { n: (e.pos ?? 0) + 1 })})`; }
      if (editing) this.remove(editing);
      list.push({ name, formula });
      addIndicator(toIndicator({ name, formula }));
      persist();
      return null;
    },
    remove(name) {
      list = list.filter((x) => x.name !== name);
      removeIndicator(name);
      persist();
    },
  };
}