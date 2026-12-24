// SPDX-License-Identifier: MIT
import {scopes} from './agent-permissions.mjs';
import {sharingNotice} from './agent-permission-dialogs.mjs';
import {pageEnglish, pair as local, workspaceCopy} from './workspace-copy.mjs';

const SCHEMA = 'mile201.agent-memory.v1';
const errorMessages = Object.freeze({
  agent_memory_module_unavailable: 'Das Gedächtnis-Modul fehlt auf diesem Host. Der Agent arbeitet ohne Merksätze.',
  agent_memory_store_unavailable: 'Das Gedächtnis ist gerade nicht erreichbar. Versuche es gleich noch einmal.',
  agent_memory_full: 'Das Gedächtnis dieses Agenten ist voll. Lösche einen Merksatz oder kürze den neuen.',
  agent_memory_content_invalid: 'Dieser Merksatz ist leer oder zu lang.',
  agent_memory_entry_not_found: 'Dieser Merksatz wurde schon gelöscht.',
});

function memoryEndpoints(capabilities) {
  return Array.isArray(capabilities?.endpoints)
    ? capabilities.endpoints.filter(entry => entry?.method === 'GET' && entry.path === '/api/agents/{id}/memory')
    : [];
}

export function hostKeepsAgentMemory(capabilities) {
  const reads = memoryEndpoints(capabilities);
  // Older hosts advertise the route without an availability field.
  return reads.length > 0 && reads.every(entry => entry.available === true || !Object.hasOwn(entry, 'available'));
}

export function memoryUnavailableReason(capabilities) {
  const reads = memoryEndpoints(capabilities);
  if (!reads.length || hostKeepsAgentMemory(capabilities)) return null;
  return reads.some(entry => entry.available === false && entry.reason_code === 'agent_memory_module_unavailable')
    ? 'moduleMissing' : 'unavailable';
}

export function agentMemoryErrorMessage(error) {
  if (Object.hasOwn(errorMessages, error?.code ?? '')) return errorMessages[error.code];
  if (error?.status === 401) return 'Prüfe deine Geräteanmeldung.';
  return 'Die Merksätze konnten nicht geladen oder geändert werden.';
}

async function result(response, agentId, access) {
  if ([401, 403].includes(response.status)) throw Object.assign(new Error('memory access denied'), {status: response.status});
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error('agent memory request failed'), {status: response.status, code: payload?.detail});
  if (access && (payload?.scope !== access.scope || payload?.memory_mode !== access.mode)) throw new Error('wrong memory scope');
  if (payload?.schema !== SCHEMA || payload.agent_id !== agentId || !Array.isArray(payload.entries)
    || !payload.entries.every(entry => Number.isSafeInteger(entry?.id) && typeof entry.content === 'string')
    || !Number.isSafeInteger(payload.max_entry_chars)) throw new Error('invalid agent memory response');
  return payload;
}

function allowedScope(access) {
  if (!scopes(access?.mode).includes(access?.scope)) throw new Error('forbidden memory scope');
  return access.scope;
}

export async function loadAgentMemory(agentId, fetchImpl = fetch, access, signal) {
  return result(await fetchImpl(access === undefined
    ? `/api/agents/${encodeURIComponent(agentId)}/memory`
    : `/api/agents/${encodeURIComponent(agentId)}/memory?scope=${allowedScope(access)}`,
    {cache: 'no-store', redirect: 'error', signal}), agentId, access);
}

export async function addAgentMemory(agentId, content, fetchImpl = fetch, access, signal) {
  return result(await fetchImpl(access === undefined
    ? `/api/agents/${encodeURIComponent(agentId)}/memory`
    : `/api/agents/${encodeURIComponent(agentId)}/memory?scope=${allowedScope(access)}`, {
    method: 'POST', redirect: 'error', signal, headers: {'Content-Type': 'application/json'}, body: JSON.stringify({content}),
  }), agentId, access);
}

export async function removeAgentMemory(agentId, entryId, fetchImpl = fetch, access, signal) {
  return result(await fetchImpl(access === undefined
    ? `/api/agents/${encodeURIComponent(agentId)}/memory/${entryId}`
    : `/api/agents/${encodeURIComponent(agentId)}/memory/${entryId}?scope=${allowedScope(access)}`, {
    method: 'DELETE', redirect: 'error', signal,
  }), agentId, access);
}

export function createMemoryDialog({document}) {
  const get = id => document.getElementById('memory-' + id);
  const empty = get('empty');
  const dialog = get('editor'), form = get('form'), input = get('content'), list = get('entries'), status = get('status');
  const select = get('scope'), notice = get('sharing');
  let session = null;

  function clear() {
    input.value = '';
    list.replaceChildren();
    form.hidden = empty.hidden = true;
    status.textContent = '';
  }

  function show(current, {entries, max_entry_chars: limit}) {
    input.maxLength = limit;
    form.hidden = false;
    list.replaceChildren(...entries.map(({id, content}) => {
      const item = document.createElement('li'), text = document.createElement('span'), remove = document.createElement('button');
      text.textContent = content;
      Object.assign(remove, {type: 'button', className: 'btn', textContent: local('Löschen', 'Delete')});
      remove.setAttribute('aria-label', local('Merksatz löschen: {0}', 'Delete agent note: {0}', undefined, content));
      remove.addEventListener('click', () => run(current, () =>
        removeAgentMemory(current.agent.id, id, undefined, current.access, current.controller.signal), local('Merksatz gelöscht.', 'Agent note deleted.')));
      item.append(text, remove);
      return item;
    }));
    empty.hidden = entries.length > 0;
  }

  async function run(current, action, done) {
    if (!dialog.isConnected || !dialog.open || current !== session || current.busy) return;
    current.busy = true;
    dialog.setAttribute('aria-busy', 'true');
    try {
      const state = await action();
      if (!dialog.isConnected || !dialog.open || session !== current) return;
      show(current, state);
      status.textContent = done;
      status.dataset.error = 'false';
    } catch (error) {
      if (!dialog.isConnected || !dialog.open || session !== current) return;
      if ([401, 403].includes(error.status)) return invalidate();
      clear();
      status.textContent = workspaceCopy(agentMemoryErrorMessage(error), pageEnglish());
      status.dataset.error = 'true';
    } finally {
      if (session === current) {
        current.busy = false;
        dialog.removeAttribute('aria-busy');
        if (dialog.open && !form.hidden) input.focus();
      }
    }
  }

  function invalidate() {
    session?.controller.abort();
    session = null;
    clear();
    dialog.removeAttribute('aria-busy');
    if (dialog.open) dialog.close();
  }

  function switchScope(agent) {
    session?.controller.abort();
    clear();
    const access = agent.mode === undefined ? undefined : {mode: agent.mode, scope: select.value};
    const controller = new AbortController();
    const current = session = {agent, access, busy: false, controller};
    notice.hidden = access?.scope !== 'shared';
    form.querySelector('button').textContent = notice.hidden
      ? local('Hinzufügen', 'Add agent note') : local('Merksatz teilen', 'Share agent note');
    notice.textContent = notice.hidden ? '' : sharingNotice();
    status.textContent = local('Merksätze werden geladen …', 'Loading agent notes …');
    status.dataset.error = 'false';
    return run(current, () => loadAgentMemory(agent.id, undefined, access, controller.signal), '');
  }

  select.addEventListener('change', () => { if (dialog.open && session) switchScope(session.agent); });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const current = session, content = input.value.trim();
    if (!content || form.hidden || !current || current.busy || !dialog.open) return;
    if (current.access?.scope === 'shared' && !confirm(local('Diesen Merksatz für andere berechtigte Agenten freigeben?',
      'Share this agent note with other permitted agents?'))) return;
    input.value = '';
    run(current, () => addAgentMemory(current.agent.id, content, undefined, current.access, current.controller.signal),
      local('Merksatz gespeichert.', 'Agent note saved.'));
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    invalidate();
  });

  return {invalidate, open(next) {
    get('title').textContent = local('Merksätze · {0}', 'Agent notes · {0}', undefined, next.name);
    get('empty').textContent = local('Noch keine Merksätze.', 'No agent notes yet.');
    get('scope-title').textContent = local('Anzeigen und speichern in', 'View and save in');
    get('scope-label').hidden = next.mode === undefined;
    select.replaceChildren(...scopes(next.mode).map(scope => new Option(
      scope === 'private' ? local('Eigene Merksätze', "This agent's own notes") : local('Gemeinsame Merksätze', 'Shared agent notes'), scope)));
    form.querySelector('label').firstChild.textContent = local('Neuer Merksatz', 'New agent note');
    dialog.showModal();
    return switchScope(next);
  }};
}
