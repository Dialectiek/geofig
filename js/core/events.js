// Tiny publish/subscribe bus plus a shared key/value store, so modules talk without importing each other.
//
// Events used by the core:
//   'camera:moved'        { height, ground }           after every camera move (debounced by Cesium's moveEnd)
//   'source:state'        { key, state }               a source became checking / online / offline / disabled
//   'source:toggled'      { key, enabled }             the user switched a source on/off
//   'selection:changed'   { owner }                    a module took the "Selected" tab (others clear their highlight)
//   'filter:changed'      { target }                   the filter for a target changed
// Store keys (store.set emits 'store:<key>'):
//   'year'                the reference year (set by CBS; used e.g. by the building year cut-off)
//   'palette'             the area spectrum (other layers may follow it)
export function createBus() {
  const handlers = new Map();
  const values = new Map();
  const bus = {
    on(evt, fn) {
      if (!handlers.has(evt)) handlers.set(evt, new Set());
      handlers.get(evt).add(fn);
      return () => handlers.get(evt)?.delete(fn);
    },
    emit(evt, payload) {
      for (const fn of [...(handlers.get(evt) || [])]) {
        try { fn(payload); } catch (e) { console.error(`[bus] ${evt} handler failed`, e); }
      }
    },
  };
  const store = {
    get: (k) => values.get(k),
    set(k, v) { if (values.get(k) === v) return; values.set(k, v); bus.emit(`store:${k}`, v); },
  };
  return { bus, store };
}
