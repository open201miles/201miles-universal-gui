// SPDX-License-Identifier: MIT
import {agentDisplayLabel} from './mile201-agents.mjs';
import {confirmedAgentReply} from './agent-permissions.mjs';
import {agentPanel} from './agent-permission-dialogs.mjs';
import {pair} from './workspace-copy.mjs';

const make = (tag, text = '') => Object.assign(document.createElement(tag), {textContent: text});
const action = text => Object.assign(make('button', text), {type: 'button', className: 'btn'});
const headers = {'Content-Type': 'application/json'};

export function profileFeatures(caps) {
  function available(method, path) {
    return caps?.endpoints?.some(e => e?.method === method && e.path === path && e.available === true);
  }
  return {
    offer: !!available('POST', '/api/agents/{id}/skill-actions/offer'),
    rename: !!available('POST', '/api/agents/{id}/display-name'),
    read: !!available('GET', '/api/agents/{id}/skill-actions') && !!available('POST', '/api/agents/{id}/skill-actions'),
  };
}

async function checked(response) {
  if (!response.ok) throw Object.assign(new Error('profile request failed'), {status: response.status});
  const payload = await response.json();
  if (!confirmedAgentReply(payload)) throw new Error('unconfirmed');
  return payload;
}

function validName(value) {
  return value.trim().length && Array.from(value.trim()).length <= 160 &&
    !/[\p{C}\p{Zl}\p{Zp}]/u.test(value) && !/^system-blueprint-\d+$/i.test(value.trim());
}

async function rename(agent, version, name, signal, fetchImpl = fetch) {
  const receipt = await checked(await fetchImpl(`/api/agents/${agent.id}/display-name`, {
    method: 'POST', signal, redirect: 'error', headers,
    body: JSON.stringify({display_name: name, configuration_version: version}),
  }));
  if (receipt?.slot_id !== agent.id || receipt.display_name !== name || !Number.isSafeInteger(receipt.profile_version)
    || receipt.profile_version !== agent.profile_version + 1 || typeof receipt.configuration_version !== 'string'
    || !receipt.configuration_version || receipt.configuration_version === version) throw new Error('unconfirmed');
  const current = await checked(await fetchImpl('/api/system/core-agents', {signal, cache: 'no-store', redirect: 'error'}));
  const rows = current?.agents?.filter(a => a.id === agent.id);
  if (rows?.length !== 1 || rows[0].name !== receipt.name || rows[0].display_name !== name
    || rows[0].profile_version !== receipt.profile_version || rows[0].blueprint_version !== agent.blueprint_version
    || current.configuration_version !== receipt.configuration_version) throw new Error('stale profile');
  return receipt.profile_version;
}

async function listReads(agent, signal, fetchImpl = fetch) {
  const data = await checked(await fetchImpl(`/api/agents/${agent.id}/skill-actions`, {
    signal, cache: 'no-store', redirect: 'error',
  }));
  if (!Array.isArray(data?.pending) || !Array.isArray(data?.recent)) throw new Error('invalid read list');
  return data;
}

const roleFields = ['source_ref', 'revision', 'label', 'mode', 'provider', 'profile_version', 'blueprint_version'];
const outcomes = new Set(['idle', 'ready', 'available', 'unavailable', 'pending', 'ok']);
const positive = value => Number.isSafeInteger(value) && value > 0;
const token = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(value);
const evidence = row => confirmedAgentReply(row) && positive(row.profile_version) && positive(row.blueprint_version)
  && typeof row.revision === 'string' && /^[a-f0-9]{40}$/.test(row.revision)
  && typeof row.source_ref === 'string' && /^skill:[a-z0-9][a-z0-9_.-]{0,79}:[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(row.source_ref)
  && typeof row.label === 'string' && row.label.trim().length > 0 && Array.from(row.label).length <= 255
  && !/[\p{C}\p{Zl}\p{Zp}]/u.test(row.label) && identifier(row.mode) && identifier(row.provider);
const onlyFields = (row, fields) => Object.keys(row).every(key =>
  key === 'ok' || key === 'success' || roleFields.includes(key) || fields.includes(key));
const matches = (item, agent) => evidence(item) && onlyFields(item, ['approval_id'])
  && item.profile_version === agent.profile_version
  && item.blueprint_version === agent.blueprint_version && token(item.approval_id);
const assignment = value => token(value) || (typeof value === 'string'
  && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value));
const receiptFields = row => evidence(row) && assignment(row.assignment_id)
  && onlyFields(row, ['assignment_id', 'status', 'outcome', 'started_at', 'ended_at'])
  && [row.started_at, row.ended_at].every(at => at == null ||
    (typeof at === 'string' && Number.isFinite(Date.parse(at))));
const completed = (row, item) => receiptFields(row) && row.status === 'completed'
  && outcomes.has(row.outcome) && roleFields.every(field => row[field] === item[field]);

function unique(rows, key) {
  const keys = new Map();
  for (const row of rows) keys.set(row?.[key], (keys.get(row?.[key]) ?? 0) + 1);
  return rows.filter(row => keys.get(row?.[key]) === 1);
}

const sameOffer = (a, b) => roleFields.every(field => a[field] === b[field]);
const pingPong = row => row?.source_ref === 'skill:pingpong:pingpong';
const statusReader = row => pingPong(row)
  && row.label === 'PingPong' && row.mode === 'ListenSync' && row.provider === 'codex';
const preparable = (row, agent) => evidence(row) && statusReader(row)
  && onlyFields(row, [])
  && row.profile_version === agent.profile_version && row.blueprint_version === agent.blueprint_version;

// The same rules apply to the first response, a refreshed panel and a reopened profile.
function pendingReads(data, agent, offers) {
  const available = data.available_read;
  const singleReader = offers && preparable(available, agent) && data.pending.filter(pingPong).length === 1;
  return unique(data.pending, 'approval_id').filter(row => matches(row, agent)
    && (!offers || !pingPong(row) || (singleReader && sameOffer(available, row))));
}

async function prepareRead(agent, reader, signal, fetchImpl = fetch) {
  const {source_ref, revision, profile_version, blueprint_version} = reader;
  const result = await checked(await fetchImpl(`/api/agents/${agent.id}/skill-actions/offer`, {
    method: 'POST', redirect: 'error', signal, headers,
    body: JSON.stringify({source_ref, revision, profile_version, blueprint_version}),
  }));
  if (!matches(result, agent) || !sameOffer(result, reader)) throw new Error('unconfirmed offer');
  const current = await listReads(agent, signal, fetchImpl);
  const offered = pendingReads(current, agent, true).find(row => row.approval_id === result.approval_id);
  if (!offered || !sameOffer(offered, reader)) {
    throw new Error('no matching offer');
  }
  return current;
}

async function confirmRead(agent, item, signal, fetchImpl = fetch) {
  const result = await checked(await fetchImpl(`/api/agents/${agent.id}/skill-actions`, {
    method: 'POST', redirect: 'error', signal, headers,
    body: JSON.stringify({approval_id: item.approval_id, confirm: true}),
  }));
  if (!completed(result, item)) throw new Error('unconfirmed action');
  const current = await listReads(agent, signal, fetchImpl);
  const receipts = current.recent.filter(row => row?.assignment_id === result.assignment_id);
  if (receipts.length !== 1 || !completed(receipts[0], item) || receipts[0].outcome !== result.outcome
      || receipts[0].started_at !== result.started_at || receipts[0].ended_at !== result.ended_at
      || current.pending.some(row => row?.approval_id === item.approval_id)) throw new Error('no matching receipt');
  return current;
}

function statusText(row) {
  if (row.status === 'interrupted') return pair('Unterbrochen', 'Interrupted');
  if (row.status === 'error') return pair('Fehlgeschlagen', 'Failed');
  const values = {
    idle: pair('Keine offenen Aufrufe', 'Idle'), ready: pair('Bereit', 'Ready'),
    available: pair('Verfügbar', 'Available'), unavailable: pair('Nicht verfügbar', 'Unavailable'),
    pending: pair('Ausstehend', 'Pending'), ok: pair('Erfolgreich', 'Successful'),
  };
  return row.status === 'completed' && Object.hasOwn(values, row.outcome) ? values[row.outcome]
    : pair('Abschluss unbestätigt', 'Completion unconfirmed');
}

export function editProfile({agent, features, version, afterSave, onUnconfirmed}) {
  const {box, content, actions, dispose, active, bounded} =
    agentPanel(pair('Agentenprofil', 'Agent profile') + ' · ' + agentDisplayLabel(agent.id, agent.name));
  box.dataset.profilePanel = '';
  content.append(make('code', agent.id));
  const notice = make('p');
  notice.setAttribute('role', 'status');
  const reads = make('section');
  reads.className = 'profile-reads';
  let writing = false;
  const unknown = () => pair('Änderung nicht bestätigt. Bitte aktualisieren und das Ergebnis prüfen.',
    'Change not confirmed. Refresh and check the result.');
  const denied = err => {
    if (err?.status !== 401 && err?.status !== 403) return false;
    writing = false;
    dispose();
    onUnconfirmed(() => pair('Gerätezugriff fehlt. Bitte erneut anmelden.', 'Device access lost. Sign in again.'));
    return true;
  };
  const hold = () => {
    writing = true;
    for (const control of box.querySelectorAll('button:not([data-close-profile]), input')) control.disabled = true;
    notice.textContent = pair('Wird geprüft …', 'Checking…');
  };
  actions.querySelector('button').dataset.closeProfile = '';
  box.addEventListener('close', () => { if (writing) onUnconfirmed(unknown); }, {once: true});

  if (features.rename) {
    const label = make('label', pair('Anzeigename', 'Display name'));
    const field = make('input');
    field.dataset.displayName = '';
    field.autofocus = true;
    field.autocomplete = 'off';
    field.value = agent.name;
    field.className = 'agent-display-name';
    field.required = true;
    label.append(field);
    content.append(label, make('p', pair('Rollen, Aufgaben und Berechtigungen bleiben erhalten.',
      'Roles, tasks and permissions stay the same.')));
    const save = action(pair('Namen speichern', 'Save name'));
    save.dataset.nameSave = '';
    save.classList.add('btn-primary');
    const sync = () => {
      save.disabled = writing || !validName(field.value) || field.value.trim() === agent.name;
      field.setAttribute('aria-invalid', String(!validName(field.value)));
      notice.textContent = !validName(field.value)
        ? pair('Nutze 1 bis 160 sichtbare Zeichen. Eine Agenten-ID ist kein Name.',
          'Use 1 to 160 printable characters. An agent ID cannot be a name.') : '';
    };
    async function update(name) {
      if (writing || !active()) return;
      hold();
      try {
        const profile = await bounded(signal => rename(agent, version, name, signal));
        if (!active()) return;
        writing = false;
        dispose();
        await afterSave(profile);
      } catch (e) {
        if (!box.open || !box.isConnected || denied(e)) return;
        writing = false;
        dispose();
        onUnconfirmed(unknown);
      }
    }
    field.oninput = sync;
    field.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && !save.disabled) save.click(); };
    save.onclick = () => { if (!save.disabled) void update(field.value.trim()); };
    if (agent.display_name) {
      const reset = action(pair('Rollentitel verwenden', 'Use role title'));
      reset.onclick = () => update(null);
      content.append(reset);
    }
    sync();
    actions.append(save);
  }

  async function submitRead(button, row, prepare) {
    if (writing || button.disabled || !button.isConnected || !active()) return;
    hold();
    try {
      const fresh = await bounded(signal => prepare
        ? prepareRead(agent, row, signal) : confirmRead(agent, row, signal));
      if (!active()) return;
      writing = false;
      render(fresh);
      for (const control of box.querySelectorAll('input, button:not([data-name-save])')) control.disabled = false;
      box.querySelector('input')?.dispatchEvent(new Event('input'));
      notice.textContent = prepare
        ? pair('Vorbereitet. Erst „Einmal lesen“ prüft den Status.', 'Ready. Only “Read once” checks the status.')
        : pair('Leseaktion bestätigt.', 'Read confirmed.');
      notice.tabIndex = -1;
      notice.focus();
    } catch (e) {
      if (!box.open || !box.isConnected || denied(e)) return;
      writing = false;
      reads.replaceChildren();
      notice.textContent = prepare
        ? pair('Vorbereitung nicht bestätigt. Öffne das Profil erneut, um die Freigabe zu prüfen.',
          'Preparation unconfirmed. Reopen the profile to check the approval.')
        : pair('Leseaktion nicht bestätigt. Schließe das Profil und prüfe den letzten Beleg.',
          'Read not confirmed. Close the profile and check the latest receipt.');
    }
  }

  function render(data) {
    reads.replaceChildren(make('h3', pair('Leseaktionen', 'Read actions')));
    const reader = data.available_read;
    const pending = pendingReads(data, agent, features.offer);
    const canPrepare = features.offer && !data.pending.length && preparable(reader, agent);
    if (canPrepare || pending.some(statusReader)) reads.append(make('p', pair(
      'Eingehende Aufrufe prüfen. Du siehst nur den Status. Es wird nichts gesendet.',
      'Check for incoming calls. You see only the status. Nothing is sent.')));
    if (canPrepare) {
      const prepare = action(pair('PingPong-Prüfung vorbereiten', 'Prepare PingPong check'));
      prepare.dataset.prepareRead = '';
      prepare.onclick = () => submitRead(prepare, reader, true);
      reads.append(make('code', reader.source_ref + ' · ' + reader.revision.slice(0, 12)), prepare);
    } else if (!pending.length) {
      reads.append(make('p', pair('Keine Leseaktion freigegeben.', 'No approved read available.')));
    }
    for (const row of pending) {
      const label = make('strong', row.label);
      const source = make('code', row.source_ref + ' · ' + row.revision.slice(0, 12));
      const once = action(pair('Einmal lesen', 'Read once'));
      once.setAttribute('aria-label', once.textContent + ' · ' + row.label);
      once.dataset.confirmRead = '';
      once.onclick = () => submitRead(once, row, false);
      reads.append(label, source, make('span', row.provider + ' · ' + row.mode), once);
    }
    const receipts = unique(data.recent, 'assignment_id').filter(receiptFields);
    if (receipts.length) reads.append(make('h3', pair('Letzte Belege', 'Recent receipts')));
    for (const row of receipts.slice(0, 5)) {
      const receipt = make('p');
      receipt.dataset.readReceipt = '';
      receipt.append(make('strong', row.label + ' · ' + statusText(row)), make('br'), make('code', row.source_ref));
      if (row.ended_at && Number.isFinite(Date.parse(row.ended_at))) {
        receipt.append(make('br'), document.createTextNode(new Date(row.ended_at).toLocaleString()));
      }
      reads.append(receipt);
    }
  }

  content.append(notice);
  if (features.read) {
    content.append(reads);
    reads.append(make('p', pair('Leseaktionen werden geladen …', 'Loading read actions…')));
  }
  box.showModal();
  if (features.read) {
    void bounded(signal => listReads(agent, signal)).then(data => {
      if (active() && !writing) render(data);
    }).catch(e => {
      if (!box.open || !box.isConnected || denied(e)) return;
      if (!active()) {
        writing = false;
        dispose();
        onUnconfirmed(() => pair('Leseaktionen sind derzeit nicht verfügbar. Bitte aktualisieren.',
          'Read actions unavailable. Please refresh.'));
        return;
      }
      reads.replaceChildren(make('p', pair('Leseaktionen sind derzeit nicht verfügbar.', 'Read actions unavailable.')));
    });
  }
  return dispose;
}
