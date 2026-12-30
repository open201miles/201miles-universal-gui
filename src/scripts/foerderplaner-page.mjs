// /foerderplaner: Förderbericht über den Cloud-Weg mit Pseudonymisierung (T-20261107-347299705).
// Logik und Backend-Vertrag: src/lib/report-session.mjs. Gründe werden nur per textContent gezeigt.
import {
  buildPrompt, createProfile, generateReport, importFolder, loadReadiness, reasonView, reportWarnings, startSession,
} from '../lib/report-session.mjs';

const $ = id => document.getElementById(id);
const newCase = () => ({sessionId: '', ready: false, busy: false, controller: new AbortController()});
let activeCase = newCase();

function updateControls() {
  $('report-cloud-steps').disabled = !activeCase.ready || activeCase.busy;
}

function showReason(view) {
  const box = $('report-reason');
  if (!box) return;
  if (!view) { box.hidden = true; return; }
  $('report-reason-title').textContent = view.title;
  $('report-reason-text').textContent = view.text;
  $('report-reason-next').textContent = view.next;
  $('report-reason-next').hidden = !view.next;
  $('report-reason-code').textContent = view.code ? `Code: ${view.code}` : '';
  box.dataset.blocked = String(view.blocked);
  box.hidden = false;
  box.scrollIntoView({block: 'nearest'});
}

function setStatus(id, text) {
  const node = $(id);
  if (node) node.textContent = text;
}

function clearNotices(id) {
  const panel = $(id);
  panel.hidden = true;
  panel.replaceChildren();
}

function showNotices(id, warnings) {
  const {complete, skipped, review} = reportWarnings(warnings);
  const panel = $(id);
  panel.replaceChildren();
  if (!complete) panel.textContent = 'Der Dienst hat nicht bestätigt, ob alle Dateien gelesen wurden. Prüfe die Akte.';
  else if (!skipped.length && !review.length) panel.textContent = 'Alle Dateien wurden gelesen.';
  for (const [heading, lines] of [['Ausgelassene Dateien', skipped], ['Verarbeitet, aber bitte prüfen', review]]) {
    if (!lines.length) continue;
    const title = document.createElement('h3');
    title.textContent = heading;
    const list = document.createElement('ul');
    for (const line of lines) {
      const item = document.createElement('li');
      item.textContent = line;
      list.append(item);
    }
    panel.append(title, list);
  }
  panel.hidden = false;
}

function resetGeneration() {
  setStatus('report-generate-status', '');
  clearNotices('report-generate-notices');
}

function hidePrompt() {
  resetGeneration();
  clearNotices('report-prompt-notices');
  setStatus('report-prompt-status', '');
  $('report-prompt').value = '';
  $('report-prompt-box').hidden = true;
  setStatus('report-copy-status', '');
}

// Eine Sitzung je Fall; BACH hält sie im Speicher, bis der Dienst neu startet.
async function withSession(reportCase, action) {
  const signal = reportCase.controller.signal;
  if (!reportCase.sessionId) {
    const started = await startSession({signal});
    if (reportCase !== activeCase) return;
    if (reasonView(started)) return started;
    if (typeof started.session_id !== 'string' || !started.session_id.trim()) {
      throw new Error('mile201 hat keine Sitzung bestätigt.');
    }
    reportCase.sessionId = started.session_id;
    setStatus('report-session-id', reportCase.sessionId);
  }
  return action(reportCase.sessionId, {signal});
}

async function step(statusId, action, describe) {
  const reportCase = activeCase;
  if (!reportCase.ready || reportCase.busy) return;
  reportCase.busy = true;
  updateControls();
  showReason(null);
  setStatus(statusId, 'Läuft …');
  try {
    const data = await withSession(reportCase, action);
    if (reportCase !== activeCase) return;
    const view = reasonView(data);
    if (view) {
      if (view.blocked) hidePrompt();
      showReason(view);
      setStatus(statusId, view.blocked ? 'Gesperrt, nichts gesendet' : 'Fehlgeschlagen');
      return null;
    }
    setStatus(statusId, describe(data));
    return data;
  } catch (error) {
    if (reportCase !== activeCase) return;
    showReason({blocked: false, code: '', title: 'Schritt nicht ausgeführt', text: error.message, next: ''});
    setStatus(statusId, 'Fehlgeschlagen');
    return null;
  } finally {
    if (reportCase === activeCase) {
      reportCase.busy = false;
      updateControls();
    }
  }
}

const value = id => $(id)?.value ?? '';

$('report-import-form')?.addEventListener('submit', event => {
  event.preventDefault();
  hidePrompt();
  const folder = value('report-folder');
  step('report-import-status', (id, options) => importFolder(id, folder, options),
    data => `${data.imported_count} Dateien übernommen.`);
});

$('report-profile-form')?.addEventListener('submit', event => {
  event.preventDefault();
  hidePrompt();
  const form = {
    clientName: value('report-client-name'), geburtsdatum: value('report-birthdate'), parents: value('report-parents'),
    address: value('report-address'), terms: value('report-terms'),
  };
  step('report-profile-status', (id, options) => createProfile(id, form, options),
    data => `Profil angelegt: Tarnname ${data.tarnname}, ${data.mappings_count} Ersetzungen.`);
});

$('report-prompt-form')?.addEventListener('submit', event => {
  event.preventDefault();
  hidePrompt();
  const form = {
    period: value('report-period'), knowledgeBase: $('report-kb')?.checked !== false, instructions: value('report-instructions'),
  };
  step('report-prompt-status', (id, options) => buildPrompt(id, form, options), result => {
    if (typeof result.prompt !== 'string' || !result.prompt.trim()) throw new Error('mile201 hat keinen Prompt bestätigt.');
    showNotices('report-prompt-notices', result.warnings);
    $('report-prompt').value = result.prompt;
    $('report-prompt-box').hidden = false;
    return `Prompt bereit (${result.prompt_length} Zeichen).`;
  });
});

$('report-copy')?.addEventListener('click', async () => {
  const reportCase = activeCase;
  const prompt = value('report-prompt');
  if (!prompt || reportCase.busy || !reportCase.ready || $('report-prompt-box').hidden) return;
  try {
    await navigator.clipboard.writeText(prompt);
    if (reportCase === activeCase && value('report-prompt') === prompt) setStatus('report-copy-status', 'Kopiert.');
  } catch (_error) {
    if (reportCase !== activeCase || value('report-prompt') !== prompt) return;
    $('report-prompt')?.select();
    setStatus('report-copy-status', 'Bitte manuell kopieren (Strg+C).');
  }
});

$('report-generate-form')?.addEventListener('submit', event => {
  event.preventDefault();
  resetGeneration();
  const response = value('report-response');
  step('report-generate-status', (id, options) => generateReport(id, response, options),
    data => {
      if (typeof data.output_path !== 'string' || !data.output_path.trim()) {
        throw new Error('mile201 hat keinen Ausgabepfad für den Bericht bestätigt.');
      }
      showNotices('report-generate-notices', data.warnings);
      return `Bericht erstellt: ${data.output_path}`;
    });
});

$('report-new-case')?.addEventListener('click', () => {
  activeCase.controller.abort();
  activeCase = newCase();
  $('report-cloud-steps').querySelectorAll('form').forEach(form => form.reset());
  setStatus('report-session-id', 'noch keine');
  hidePrompt();
  showReason(null);
  for (const id of ['report-import-status', 'report-profile-status'])
    setStatus(id, '');
  checkReadiness();
});

async function checkReadiness() {
  const reportCase = activeCase;
  updateControls();
  setStatus('report-mode-cloud-state', 'Bereitschaft wird geprüft …');
  const state = await loadReadiness({signal: reportCase.controller.signal});
  if (reportCase !== activeCase) return;
  reportCase.ready = state.cloudReady;
  updateControls();
  setStatus('report-mode-cloud-state', state.cloudReady
    ? 'Bereit: Namenserkennung vorhanden, Datenschutz-Sperre aktiv.'
    : 'Gesperrt: Der Cloud-Weg ist auf diesem Rechner nicht bereit (Grund unten).');
  if (state.reason) showReason(state.reason);
}

document.addEventListener('bach:page-connected', () => checkReadiness(), {once: true});
