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

// Keep every existing settings section reachable by keyboard and URL.
export function setupSettingsTabs(doc, win, {allowed, onUnavailable = () => {}} = {}) {
  const allButtons = [...doc.querySelectorAll('.tab-btn')];
  const buttons = allowed ? allButtons.filter((button) => allowed.includes(button.dataset.tab)) : allButtons;
  if (allowed) {
    for (const button of allButtons) button.hidden = !buttons.includes(button);
  }
  const panes = [...doc.querySelectorAll('.tab-pane')];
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
        url.searchParams.set('tab', key);
        win.history.pushState(null, '', url);
        doc.dispatchEvent?.(new Event('bach:nav-refresh'));
      }
    }
    if (focus) chosen.focus();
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
