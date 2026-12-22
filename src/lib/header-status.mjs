import {writeCopy} from './workspace-copy.mjs';
export {writeCopy};
// Verified status text and tone for the header controls. The dot supplements the text.
const BACKEND_UNVERIFIED_TITLE = 'Backendquelle nicht verifiziert';

export function backendPillModel(state = {}) {
  const verified = state?.connection_verified === true && state.schema_verified === true
    && state.instance_verified === true && state.adapter_binding_verified === true;
  if (verified && (state.mode === 'server' || state.mode === 'local')) {
    const title = state.instance_label ? `${state.instance_label}${state.observed_at ? ' · geprüft ' + state.observed_at : ''}` : 'Backend verifiziert';
    const englishTitle = state.instance_label
      ? state.instance_label + (state.observed_at ? ' · checked ' + state.observed_at : '')
      : 'Backend verified';
    return {text: state.mode === 'server' ? 'Backend Server' : 'Backend lokal', tone: 'ok', title, englishTitle};
  }
  return {text: 'Backend unbekannt', tone: 'unknown', title: BACKEND_UNVERIFIED_TITLE};
}

export function backendPillError() {
  return {text: 'Backendstatus nicht verfügbar', tone: 'error', title: 'Die Backend-Metadaten konnten nicht gelesen werden.'};
}

export function computePillModel(data = {}) {
  const fackel = data?.fackel || {};
  const capacity = fackel.capacity || {};
  const priority = fackel.priority?.value;
  const count = capacity.loaded_model_count;
  const measured = Number.isSafeInteger(count) && count >= 0;
  if (!measured && fackel.compute_turn?.active !== true) return computePillError();

  const used = Number.isFinite(capacity.used_gib) && capacity.used_gib >= 0
    ? capacity.used_gib.toFixed(1).replace('.', ',') : null;
  const names = Array.isArray(capacity.loaded_models)
    ? capacity.loaded_models.filter(name => typeof name === 'string' && name.trim()).join(', ') : '';
  const ownership = typeof priority === 'string' && priority ? 'RAM-Priorität: ' + priority.toUpperCase() + '. ' : '';
  const title = ownership + (names ? 'Von Ollama gemeldete Modelle: ' + names + '.'
    : count === 0 ? 'Ollama meldet keine geladenen Modelle.' : 'Modellnamen wurden nicht gemeldet.');
  if (fackel.compute_turn?.active === true) return {text: 'Lokale Inferenz aktiv', tone: 'busy', title};
  if (count > 0) return {text: count + (count === 1 ? ' Modell geladen' : ' Modelle geladen') + (used ? ' · ' + used + ' GiB' : ''), tone: 'idle', title};
  return {text: 'Ollama meldet kein geladenes Modell', tone: 'idle', title};
}

export function computePillError() {
  return {text: 'RAM-Status nicht verfügbar', tone: 'unknown', title: 'Die Belegung konnte nicht gelesen werden.'};
}

export function computePillUnavailable(host) {
  return host === 'signed-out'
    ? {text: 'Anmeldung erforderlich', tone: 'unknown', title: 'Melde dich an, um die Optionen für dieses Gerät zu sehen.'}
    : {text: 'RAM-Status nicht verfügbar', tone: 'unknown', title: 'Dieser Host stellt keine Angaben zu geladenen Modellen oder zur RAM-Belegung bereit.'};
}

export function applyHeaderStatus(button, model) {
  if (!button || !model) return;
  button.dataset.tone = model.tone;
  const control = button.closest('[data-header-status-control]');
  for (const label of control?.querySelectorAll('[data-header-status-text]') || []) {
    if (label.textContent !== model.text) writeCopy(label, model.text);
  }
  const detail = control?.querySelector('[data-header-status-detail]');
  if (detail && detail.textContent !== model.title) writeCopy(detail, model.tone === 'ok'
    ? en => en ? model.englishTitle ?? model.title : model.title
    : model.title);
}

export function initializeHeaderStatusControls(root = document) {
  let active;
  let pinned = false;
  let closingTimer;
  let restoringFocus = false;

  function close(restoreFocus = false) {
    if (!active) return;
    clearTimeout(closingTimer);
    const {trigger, panel} = active;
    active = null;
    pinned = false;
    panel.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) {
      restoringFocus = true;
      trigger.focus({preventScroll: true});
      restoringFocus = false;
    }
  }

  function show(entry, pin = false) {
    clearTimeout(closingTimer);
    if (active !== entry) close();
    active = entry;
    pinned = pinned || pin;
    entry.panel.hidden = false;
    entry.trigger.setAttribute('aria-expanded', 'true');
  }

  for (const control of root.querySelectorAll('[data-header-status-control]')) {
    const trigger = control.querySelector('[data-header-status-trigger]');
    const panel = control.querySelector('[data-header-status-panel]');
    if (!trigger || !panel) continue;
    const entry = {control, trigger, panel};
    control.addEventListener('pointerenter', event => {
      if (event.pointerType === 'mouse' && (!pinned || active === entry)) show(entry);
    });
    control.addEventListener('pointerleave', event => {
      if (event.pointerType !== 'mouse') return;
      closingTimer = setTimeout(() => {
        if (active === entry && !pinned && !control.contains(root.activeElement)) close();
      }, 120);
    });
    control.addEventListener('focusin', () => {
      if (!restoringFocus) show(entry);
    });
    control.addEventListener('focusout', event => {
      if (active === entry && !control.contains(event.relatedTarget)) close();
    });
    trigger.addEventListener('click', () => {
      if (active === entry && pinned) close();
      else show(entry, true);
    });
  }

  root.addEventListener('pointerdown', event => {
    if (active && !active.control.contains(event.target)) close();
  });
  root.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !active) return;
    const restoreFocus = active.control.contains(root.activeElement);
    close(restoreFocus);
    event.preventDefault();
  });
}
