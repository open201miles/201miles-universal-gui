// A decorative buoy. Keep the existing appearance preference and its three stored values.
export const BOAT_MODE_KEY = 'bach-boat-mode';
export const BOAT_MODES = Object.freeze(['on', 'off', 'logo']);

export function normalizeBoatMode(value) {
  const mode = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return BOAT_MODES.includes(mode) ? mode : 'on';
}

export function initializeHeaderBoat() {
  const line = document.getElementById('header-ocean-waterline');
  let saved;
  try { saved = window.localStorage.getItem(BOAT_MODE_KEY); } catch { /* storage may be blocked */ }
  let mode = normalizeBoatMode(saved);

  function render() {
    if (line) line.dataset.boatMode = mode;
    window.dispatchEvent(new CustomEvent('bach-boat-mode-change', {detail: {mode}}));
  }

  window.bachBoatMode = {
    get: () => mode,
    set(value) {
      mode = normalizeBoatMode(value);
      try { window.localStorage.setItem(BOAT_MODE_KEY, mode); } catch { /* document-only state */ }
      render();
    },
  };
  window.addEventListener('storage', event => {
    if (event.key !== BOAT_MODE_KEY && event.key !== null) return;
    mode = normalizeBoatMode(event.newValue);
    render();
  });
  render();
}
