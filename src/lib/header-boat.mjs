// Boat mode is shared with the appearance settings. Sinking lasts for this browser session.
export const BOAT_MODE_KEY = 'bach-boat-mode';
export const BOAT_MODES = Object.freeze(['on', 'off', 'logo']);
export const SINK_CLICK_THRESHOLD = 3;
export const SINK_WINDOW_MS = 2000;

export function normalizeBoatMode(value) {
  const mode = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return BOAT_MODES.includes(mode) ? mode : 'on';
}

export function recordBoatClick(timestamps, now, windowMs = SINK_WINDOW_MS, threshold = SINK_CLICK_THRESHOLD) {
  const recent = timestamps.filter(t => now - t <= windowMs);
  recent.push(now);
  return {timestamps: recent, sunk: recent.length >= threshold};
}

export function initializeHeaderBoat() {
  const line = document.getElementById('header-ocean-waterline');
  const boat = document.getElementById('header-paper-boat-btn');
  const restore = document.getElementById('header-boat-restore-btn');
  const group = line?.closest('.header-left');
  const sunkKey = 'bach-boat-sunk-session';
  // Read the storage object inside the try block because access itself can fail.
  const readPreference = (store, key) => {
    try { return window[store].getItem(key); } catch { return null; }
  };
  const write = (store, key, value) => {
    try { value === null ? window[store].removeItem(key) : window[store].setItem(key, value); } catch { /* document-only state */ }
  };
  let mode = normalizeBoatMode(readPreference('localStorage', BOAT_MODE_KEY));
  let sunk = readPreference('sessionStorage', sunkKey) === '1';
  let clicks = [];
  let sinkTimer;

  function render() {
    if (line) {
      line.dataset.boatMode = mode;
      line.dataset.boatSunk = String(sunk);
      delete line.dataset.boatSinking;
    }
    if (group) group.dataset.buoyVisible = String(mode !== 'off' && !sunk);
    if (restore) restore.hidden = !sunk || mode === 'off';
    window.dispatchEvent(new CustomEvent('bach-boat-mode-change', {detail: {mode, sunk}}));
  }

  function raise() {
    clearTimeout(sinkTimer);
    clicks = [];
    sunk = false;
    write('sessionStorage', sunkKey, null);
    render();
  }

  window.bachBoatMode = {
    get: () => mode,
    set: value => {
      mode = normalizeBoatMode(value);
      write('localStorage', BOAT_MODE_KEY, mode);
      raise();
    },
  };
  boat?.addEventListener('click', () => {
    if (!line || mode === 'off' || sunk || line.dataset.boatSinking) return;
    const click = recordBoatClick(clicks, Date.now());
    clicks = click.sunk ? [] : click.timestamps;
    if (!click.sunk) return;
    const finish = () => {
      const restoreFocus = document.activeElement === boat;
      sunk = true;
      write('sessionStorage', sunkKey, '1');
      render();
      if (restoreFocus) restore?.focus({preventScroll: true});
    };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return finish();
    line.dataset.boatSinking = 'true';
    sinkTimer = setTimeout(finish, 650); // length of the paperBoatSink animation
  });
  restore?.addEventListener('click', () => {
    raise();
    boat?.focus({preventScroll: true});
  });
  render();
}
