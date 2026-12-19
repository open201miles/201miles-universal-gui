// Read-only interpretation of the existing backend-origin observation.
export function describeBackendOrigin(data, host) {
  const valid = data && typeof data === 'object' && !Array.isArray(data) &&
    (host === 'mile201'
      ? data.schema === undefined && data.declared_mode === 'local' && data.instance_label === 'mile201' && ['local', 'unknown'].includes(data.mode)
      : data.schema === 'ellmos-system-gui.backend-origin.v1');
  const verified = valid && ['connection_verified', 'schema_verified', 'instance_verified', 'adapter_binding_verified']
    .every(key => data[key] === true) && ['server', 'local'].includes(data.mode);
  const observedAt = valid && typeof data.observed_at === 'string' && Number.isFinite(Date.parse(data.observed_at))
    ? data.observed_at : null;
  const label = verified && typeof data.instance_label === 'string' && data.instance_label.trim().length <= 40
    ? data.instance_label.trim() : '';
  return {
    verified: Boolean(verified),
    summary: verified ? 'Backend bestätigt · ' + (data.mode === 'server' ? 'Server' : 'Lokal') : 'Backend-Herkunft nicht bestätigt',
    instance: label ? 'Bestätigte Instanz: ' + label : 'Instanz noch nicht bestätigt',
    observedAt,
    observed: observedAt ? 'Geprüft am ' + new Intl.DateTimeFormat('de-DE', {
      dateStyle: 'medium', timeStyle: 'medium',
    }).format(new Date(observedAt)) + ' Uhr' : 'Noch kein Prüfzeitpunkt',
  };
}

// A lazy panel may be registered before or after a direct URL has selected it.
// Restricted hosts never select a panel outside their allowlist.
export function whenSettingsOpen(key, start, doc = document) {
  const panel = doc.getElementById('pane-' + key);
  if (!panel) return;
  if (panel.dataset.settingsOpened === 'true') start();
  else panel.addEventListener('bach:settings-open', () => start(), {once: true});
}

// Keep one row of tabs. A horizontal adjustment must never move the page vertically.
function setupTabOverflow(bar, buttons, win) {
  if (!bar) return () => {};
  const frame = bar.parentElement;
  const [previous, next] = frame.querySelectorAll('[data-pan]');
  const edges = () => {
    previous.setAttribute('aria-disabled', String(bar.scrollLeft <= 1));
    next.setAttribute('aria-disabled', String(bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 1));
  };
  function reveal(button) {
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const viewport = bar.getBoundingClientRect();
    if (rect.left < viewport.left) bar.scrollLeft -= Math.ceil(viewport.left - rect.left);
    else if (rect.right > viewport.right) bar.scrollLeft += Math.ceil(rect.right - viewport.right);
    edges();
  }
  function update() {
    // Measure the translated labels at their natural width, then page by whole tabs.
    bar.style.removeProperty('--tab-size');
    const widths = buttons.map(button => button.getBoundingClientRect().width);
    const fits = widths.reduce((a, b) => a + b, 0) <= frame.clientWidth + 1;
    previous.hidden = next.hidden = fits;
    if (!fits) {
      const capacity = Math.max(1, Math.floor(bar.clientWidth / Math.max(...widths)));
      bar.style.setProperty('--tab-size', 100 / capacity + '%');
    }
    reveal(buttons.find(button => button.tabIndex === 0));
  }
  for (const control of [previous, next]) {
    control.addEventListener('click', () => {
      if (control.getAttribute('aria-disabled') === 'true') return;
      const {left, right} = bar.getBoundingClientRect();
      const clipped = control === previous
        ? [...buttons].reverse().find(item => item.getBoundingClientRect().left < left - 1)
        : buttons.find(item => item.getBoundingClientRect().right > right + 1);
      reveal(clipped);
    });
  }
  bar.addEventListener('scroll', edges, {passive: true});
  if (win.ResizeObserver) {
    const observer = new win.ResizeObserver(update);
    observer.observe(frame);
  } else win.addEventListener('resize', update);
  bar.ownerDocument.fonts?.ready.then(update);
  update();
  return reveal;
}

// Keep every existing settings section reachable by keyboard and URL.
export function setupSettingsTabs(doc, win, {allowed, onUnavailable = () => {}} = {}) {
  const allButtons = [...doc.querySelectorAll('.tab-btn')];
  const buttons = allowed ? allButtons.filter((button) => allowed.includes(button.dataset.tab)) : allButtons;
  if (allowed) {
    for (const button of allButtons) button.hidden = !buttons.includes(button);
  }
  const panes = [...doc.querySelectorAll('.tab-pane')];
  const reveal = setupTabOverflow(doc.getElementById('settings-tabs'), buttons, win);
  function select(key, { navigate = false, focus = false } = {}) {
    const chosen = buttons.find(button => button.dataset.tab === key);
    if (!chosen || !doc.getElementById('pane-' + key)) return false;
    for (const button of allButtons) {
      const active = button === chosen;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
    }
    for (const pane of panes) {
      const active = pane.id === 'pane-' + key;
      pane.classList.toggle('active', active);
      pane.hidden = !active;
    }
    if (navigate) {
      onUnavailable(null);
      const url = new URL(win.location.href);
      if (url.searchParams.get('tab') !== key) {
        const anchor = url.hash && doc.getElementById(url.hash.slice(1));
        if (anchor && panes.some(pane => pane.hidden && pane.contains(anchor))) url.hash = '';
        url.searchParams.set('tab', key);
        win.history.pushState(null, '', url);
        doc.dispatchEvent?.(new Event('bach:nav-refresh'));
      }
    }
    if (focus) chosen.focus({preventScroll: true});
    reveal(chosen);
    const panel = doc.getElementById('pane-' + key);
    if (panel.dataset.settingsOpened !== 'true') {
      panel.dataset.settingsOpened = 'true';
      panel.dispatchEvent?.(new Event('bach:settings-open'));
    }
    return true;
  }
  function selectFromUrl() {
    const url = new URL(win.location.href);
    const key = url.searchParams.get('tab');
    if (select(key)) {
      onUnavailable(null);
      return;
    }
    select('connections');
    if (allowed && key !== null) {
      onUnavailable(key);
      url.searchParams.set('tab', 'connections');
      win.history.replaceState(win.history.state, '', url);
      doc.dispatchEvent?.(new Event('bach:nav-refresh'));
    } else {
      onUnavailable(null);
    }
  }
  buttons.forEach((button, index) => {
    button.addEventListener('click', () => select(button.dataset.tab, { navigate: true }));
    button.addEventListener('keydown', event => {
      const target = event.key === 'ArrowRight' ? (index + 1) % buttons.length
        : event.key === 'ArrowLeft' ? (index + buttons.length - 1) % buttons.length
        : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : null;
      if (target === null || event.altKey || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      select(buttons[target].dataset.tab, { navigate: true, focus: true });
    });
  });
  win.addEventListener('popstate', selectFromUrl);
  selectFromUrl();
}
