// SPDX-License-Identifier: MIT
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

async function result(response, agentId) {
  if ([401, 403].includes(response.status)) throw Object.assign(new Error('memory access denied'), {status: response.status});
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error('agent memory request failed'), {status: response.status, code: payload?.detail});
  if (payload?.schema !== SCHEMA || payload.agent_id !== agentId || !Array.isArray(payload.entries)
    || !payload.entries.every(entry => Number.isSafeInteger(entry?.id) && typeof entry.content === 'string')
    || !Number.isSafeInteger(payload.max_entry_chars)) throw new Error('invalid agent memory response');
  return payload;
}

export async function loadAgentMemory(agentId, fetchImpl = fetch) {
  return result(await fetchImpl(`/api/agents/${encodeURIComponent(agentId)}/memory`, {cache: 'no-store', redirect: 'error'}), agentId);
}

export async function addAgentMemory(agentId, content, fetchImpl = fetch) {
  return result(await fetchImpl(`/api/agents/${encodeURIComponent(agentId)}/memory`, {
    method: 'POST', redirect: 'error', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({content}),
  }), agentId);
}

export async function removeAgentMemory(agentId, entryId, fetchImpl = fetch) {
  return result(await fetchImpl(`/api/agents/${encodeURIComponent(agentId)}/memory/${entryId}`, {
    method: 'DELETE', redirect: 'error',
  }), agentId);
}

export function createMemoryDialog({document}) {
  const get = id => document.getElementById('memory-' + id);
  const empty = get('empty');
  const dialog = get('editor'), form = get('form'), input = get('content'), list = get('entries'), status = get('status');
  let agent = null, busy = false;

  function show({entries, max_entry_chars: limit}) {
    input.maxLength = limit;
    form.hidden = false;
    list.replaceChildren(...entries.map(({id, content}) => {
      const item = document.createElement('li'), text = document.createElement('span'), remove = document.createElement('button');
      text.textContent = content;
      Object.assign(remove, {type: 'button', className: 'btn', textContent: 'Löschen'});
      remove.setAttribute('aria-label', 'Merksatz löschen: ' + content);
      remove.addEventListener('click', () => run(current => removeAgentMemory(current, id), 'Merksatz gelöscht.'));
      item.append(text, remove);
      return item;
    }));
    empty.hidden = entries.length > 0;
  }

  async function run(action, done) {
    if (!dialog.open || !dialog.isConnected || busy || !agent) return false;
    const current = agent;
    busy = true;
    dialog.setAttribute('aria-busy', 'true');
    try {
      const state = await action(current.id);
      if (!dialog.open || !dialog.isConnected || agent !== current) return false;  // Closed, or opened for another agent meanwhile.
      show(state);
      status.textContent = done;
      status.dataset.error = 'false';
      return true;
    } catch (error) {
      if (agent === current) {
        if ([401, 403].includes(error.status)) invalidate();
        status.textContent = agentMemoryErrorMessage(error);
        status.dataset.error = 'true';
      }
      return false;
    } finally {
      if (agent === current) busy = false;
      dialog.removeAttribute('aria-busy');
      if (agent === current && !form.hidden) input.focus();  // A deleted entry takes its button, and the focus, with it.
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const content = input.value.trim();
    if (content && await run(id => addAgentMemory(id, content), 'Merksatz gespeichert. Er gilt ab dem nächsten Lauf.')) input.value = '';
  });
  function invalidate() {
    agent = null;
    input.value = '';
    list.replaceChildren();
    form.hidden = empty.hidden = true;
    status.textContent = '';
    dialog.removeAttribute('aria-busy');
    if (dialog.open) dialog.close();
  }
  dialog.addEventListener('close', () => { if (!dialog.open) invalidate(); });

  return {invalidate,
    get active() { return !!agent && dialog.open; },
    check(rows) {
      if (agent && !rows.some(row => row.id === agent.id && row.profile_version === agent.version)) invalidate();
    },
    async open(next) {
    agent = next;
    busy = false;
    get('title').textContent = 'Merksätze · ' + next.name;
    input.value = '';
    list.replaceChildren();
    form.hidden = empty.hidden = true;
    status.textContent = 'Merksätze werden geladen …';
    status.dataset.error = 'false';
    dialog.showModal();
    await run(loadAgentMemory, '');
  }};
}
