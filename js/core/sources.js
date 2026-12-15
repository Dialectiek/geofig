// Source registry: one collapsible header per data source in the left panel, with an on/off switch, a health
// state (checking / online / offline / disabled) and a body the source fills with its own controls.
//
// A source is a plain object (see README.md):
//   { key, title, sub,                       // header texts
//     links?: [{ label, href }],             // dataset page, metadata, licence: shown at the top of the header body
//     attribution?: string,                  // credit line used in exported figures
//     check?(): Promise,                     // health check (rejects = offline); run at start and every minute
//     mount?(body: HTMLElement),             // draw controls into the header body
import { CONFIG } from './config.js';
import { t, locale } from './i18n.js';

export function createSources({ ui, bus }) {
  const list = [];
  const states = {};
  const disabled = new Set();

  function setState(key, st) {
    if (disabled.has(key) && st !== 'disabled') return;   // a switched-off source stays "disabled"
    const prev = states[key];
    if (prev === st) return;
    states[key] = st;
    const box = document.getElementById(`src-${key}`);
    if (box) {
      box.classList.toggle('online', st === 'online');
      box.classList.toggle('offline', st === 'offline');
      box.classList.toggle('disabled', st === 'disabled');
      box.querySelector('.src-state').textContent = { checking: t('checking…'), online: t('online'), offline: t('offline'), disabled: t('disabled') }[st] || st;
      const time = new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
      box.querySelector('.src-headrow').title = st === 'offline' ? t('Could not be reached at {time}; re-checked every minute.', { time })
        : st === 'online' ? t('Reachable (checked {time}); re-checked every minute.', { time }) : '';
    }
    bus.emit('source:state', { key, state: st, prev });
  }

  async function check(src) {
    if (disabled.has(src.key) || !src.check) { if (!src.check && !disabled.has(src.key)) setState(src.key, 'online'); return; }
    try { await src.check(); setState(src.key, 'online'); } catch (e) { setState(src.key, 'offline'); }
  }

  function register(src) {
    list.push(src);
    ui.left.sources.insertAdjacentHTML('beforeend', `
      <div class="src collapsed" id="src-${src.key}">
        <div class="src-headrow">
          <button class="src-head" type="button" aria-expanded="false" title="${t('Show or hide the settings of this source')}">
            <span class="src-dot"></span><span class="src-title">${src.title}</span><span class="src-sub">${src.sub || ''}</span><span class="src-state">${t('checking…')}</span>
          </button>
          <label class="src-switch" title="${t('Use this source (off = no requests, layer hidden)')}"><input type="checkbox" checked aria-label="${t('Use {source}', { source: src.title })}"><span></span></label>
        </div>
        <div class="src-body"></div>
      </div>`);
    const box = document.getElementById(`src-${src.key}`);
    const head = box.querySelector('.src-head');
    head.addEventListener('click', () => { box.classList.toggle('collapsed'); head.setAttribute('aria-expanded', String(!box.classList.contains('collapsed'))); });
    box.querySelector('.src-switch input').addEventListener('change', async (e) => {
      const on = e.target.checked;
      if (on) { disabled.delete(src.key); setState(src.key, 'checking'); } else { disabled.add(src.key); setState(src.key, 'disabled'); }
      src.setEnabled?.(on);
      bus.emit('source:toggled', { key: src.key, enabled: on });
      if (on) await check(src);
    });
    src.body = box.querySelector('.src-body');
    if (src.links?.length) {
      src.body.insertAdjacentHTML('beforeend', `<p class="src-links">${src.links.map((l) =>
        `<a href="${l.href}" target="_blank" rel="noopener">${l.label}</a>`).join(' · ')}</p>`);
    }
    setState(src.key, 'checking');
    src.mount?.(src.body);
    return src;
  }

  return {
    register,
    get: (key) => list.find((s) => s.key === key),
    all: () => list.slice(),
    isEnabled: (key) => !disabled.has(key),
    // switch a source on or off as if its switch was clicked (used by shared views)
    setEnabled(key, on) {
      const input = document.querySelector(`#src-${key} .src-switch input`);
      if (!input || input.checked === !!on) return;
      input.checked = !!on;
      input.dispatchEvent(new Event('change'));
    },
    state: (key) => states[key],
    setState,
    async checkAll() { for (const s of list) await check(s); },
    startHealthLoop() { setInterval(() => { for (const s of list) check(s); }, CONFIG.HEALTH_INTERVAL); },
  };
}