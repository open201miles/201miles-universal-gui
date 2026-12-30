import {confirmedAgentReply} from './agent-permissions.mjs';
import {dispatchProblem, roleAssignment} from './role-assignment.mjs';
import {newChatId} from './chat-client.mjs';

export const MILE201_CHAT_LIMIT = 16000;
export const MILE201_CHAT_HISTORY_PAGE = 30;

const rolePattern = /^(?:module-role-[1-9][0-9]{0,9}-v[1-9][0-9]{0,9}|library-[a-f0-9]{64})$/;
const chatIdPattern = /^slot:([A-Za-z0-9_-]{1,80}):[a-f0-9]{32}$/;
const validSlot = slot => slot === 'buddha_chat' || typeof slot === 'string' && rolePattern.test(slot);
export const validChatId = id => typeof id === 'string' && (id === 'gui-web' || validSlot(chatIdPattern.exec(id)?.[1]));

/** A transcript never supplies an agent result. It can only link a checked run. */
function singleAttempt(value) {
  if (!confirmedAgentReply(value)) return null;
  const {agent_id, task_id, run, state, reason_code} = value;
  const id = typeof agent_id === 'string' && /^system-blueprint-([1-9]\d*)$/.exec(agent_id);
  if (!id || Number(id[1]) > 2147483647 || !Number.isSafeInteger(task_id) || task_id < 1 ||
      typeof run !== 'string' || !/^[a-f0-9]{32}$/.test(run)) return null;
  if (state === 'completed' || state === 'running') {
    if (reason_code !== null) return null;
  } else if (state === 'interrupted') {
    if (!['agent_run_stopped', 'agent_run_interrupted'].includes(reason_code)) return null;
  } else if (state !== 'blocked' || typeof reason_code !== 'string' || !reason_code.trim()) return null;
  return {agent_id, task_id, run, state, reason_code};
}

function retryable(row) {
  return row.state === 'interrupted' ? row.reason_code === 'agent_run_interrupted'
    : row.state === 'blocked' && ['agent_run_model_failed', 'agent_run_timeout', 'agent_run_not_started'].includes(row.reason_code);
}

export function handoffReceipt(value) {
  const root = singleAttempt(value);
  if (!root) return null;
  if (Object.hasOwn(value, 'follow_up')) {
    const next = singleAttempt(value.follow_up);
    if (!retryable(root) || !next || next.agent_id !== root.agent_id || next.task_id !== root.task_id
      || next.run === root.run || Object.hasOwn(value.follow_up, 'follow_up') || Object.hasOwn(value.follow_up, 'retry_pending')) {
      return null;
    }
    root.follow_up = next;
  }
  if (Object.hasOwn(value, 'retry_pending')) {
    if (value.retry_pending !== true || !retryable(root.follow_up ?? root)) return null;
    root.retry_pending = true;
  }
  return root;
}

export function mile201RoleSlot(search) {
  const values = new URLSearchParams(search).getAll('role');
  if (!values.length) return 'buddha_chat';
  // Readiness must still confirm the selected role and the matching conversation before a POST.
  return values.length === 1 && rolePattern.test(values[0]) ? values[0] : null;
}

export function newMile201ChatId(slot = 'buddha_chat') {
  if (!validSlot(slot)) throw new Mile201ChatError('gui_chat_invalid_id');
  return newChatId(slot);
}

export function mile201ChatHasHistory(capabilities) {
  return Array.isArray(capabilities?.endpoints) && capabilities.endpoints.some(entry => entry?.method === 'GET'
    && entry.path === '/api/chat-control/history' && entry.available === true);
}

// The host sends up to 100 characters of the first prompt. Shorten its titles and
// the ones made here alike, so a title does not change when the page is reloaded.
export function mile201ChatTitle(text) {
  const characters = Array.from(text.trim().replace(/\s+/g, ' '));
  return characters.length > 80 ? characters.slice(0, 79).join('').trimEnd() + '…' : characters.join('');
}

class Mile201ChatError extends Error {
  constructor(code, status = 0, uncertain = false) {
    super(code);
    this.code = code;
    this.status = status;
    this.uncertain = uncertain;
  }
}

async function chatResponse(response, {write = false} = {}) {
  let payload;
  try {
    payload = await response.json();
  } catch {
    // Invalid success responses cannot confirm a write.
  }
  if (!response.ok) {
    const code = typeof payload?.detail === 'string' ? payload.detail : 'invalid_response';
    const rejectedBeforeSave = code === 'agent_role_dispatch_unavailable'
      || code === 'gui_chat_model_failed' || code === 'gui_chat_model_requested_tools'
      || code === 'gui_chat_provider_not_configured' || code === 'gui_chat_library_unavailable';
    throw new Mile201ChatError(code, response.status, write && response.status >= 500 && !rejectedBeforeSave);
  }
  if (!payload || typeof payload !== 'object') throw new Mile201ChatError('invalid_response', response.status, write);
  return payload;
}

export async function checkMile201Chat(chatId, {fetchImpl = fetch, signal} = {}) {
  if (!validChatId(chatId)) throw new Mile201ChatError('gui_chat_invalid_id');
  const query = new URLSearchParams({chat_id: chatId});
  const response = await fetchImpl('/api/chat-control/readiness?' + query, {
    cache: 'no-store', redirect: 'error', signal,
  });
  const result = await chatResponse(response);
  if (result.chat_id !== chatId || result.load_required !== false) {
    throw new Mile201ChatError('invalid_response');
  }
  if (result.ok === true && result.readiness_state === 'ready') {
    if (rolePattern.test(chatIdPattern.exec(chatId)?.[1])) {
      const role = result.role_context;
      if (!role || typeof role.title !== 'string' || !role.title.trim() || !Array.isArray(role.sources)
          || !role.sources.every(x => typeof x === 'string' && x.length <= 255)) throw new Mile201ChatError('invalid_response');
      return {ready: true, role};
    }
    return {ready: true};
  }
  if (result.ok === false && result.readiness_state === 'unavailable') {
    return {ready: false, code: result.reason_code};
  }
  throw new Mile201ChatError('invalid_response');
}

export async function sendMile201Chat(chatId, prompt, {fetchImpl = fetch, onSending} = {}) {
  if (typeof prompt !== 'string' || !prompt.trim() || Array.from(prompt).length > MILE201_CHAT_LIMIT) {
    throw new Mile201ChatError('gui_chat_empty_prompt');
  }
  const readiness = await checkMile201Chat(chatId, {fetchImpl});
  if (!readiness.ready) return readiness;
  onSending?.();
  let response;
  try {
    response = await fetchImpl('/api/chat-control/chat', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({chat_id: chatId, prompt}),
      cache: 'no-store',
      redirect: 'error',
    });
  } catch {
    throw new Mile201ChatError('network_error', 0, true);
  }
  const result = await chatResponse(response, {write: true});
  if (!confirmedAgentReply(result) || result.ok !== true || result.chat_id !== chatId || typeof result.answer !== 'string' || !result.answer.trim()) {
    throw new Mile201ChatError('invalid_response', response.status, true);
  }
  const labels = chatEvidence(chatId, readiness.role?.sources, result);
  const raw = response.headers?.get?.('X-Mile201-Chat-Sequence');
  const sequence = raw && /^[1-9]\d*$/.test(raw) && Number(raw) <= 2147483647 ? Number(raw) : null;
  return {ready: true, answer: result.answer, ...labels, ...(sequence ? {sequence} : {})};
}

// A copied module role has no selectable sources. Direct library slots
// use their sole explicit source. Composed roles also need a resolved route.
function chatEvidence(chatId, known, result) {
  const slot = chatIdPattern.exec(chatId)?.[1];
  if (!known || !slot || new Set(known).size !== known.length
      || !known.every(source => /^[A-Za-z0-9._:-]{1,255}$/.test(source))) return {};
  const direct = slot.startsWith('library-');
  const assignment = roleAssignment(result.role_assignment);
  if (Object.hasOwn(result, 'role_assignment') && !assignment) return {};
  if (!Object.hasOwn(result, 'route')) {
    if (!assignment) return {};
    const bound = direct ? known.length === 1 && known[0] === assignment.source && assignment.reason === 'explicit'
      : !known.length && assignment.reason === 'fixed_role';
    return bound ? {assignment} : {};
  }
  const route = result.route;
  if (route?.status !== 'resolved' || route.authority !== 'none' || !known.includes(route.source_ref)
      || typeof route.source_revision !== 'string' || !/^[a-f0-9]{40}$/.test(route.source_revision)
      || !['explicit', 'intent', 'fixed_role'].includes(route.reason)
      || (direct && (known.length !== 1 || route.reason !== 'explicit'))
      || (route.reason === 'fixed_role' && known.length !== 1)) return {};
  if (assignment && (assignment.source !== route.source_ref || assignment.revision !== route.source_revision
      || assignment.reason !== route.reason)) return {};
  return {source: route.source_ref, ...(assignment ? {assignment} : {})};
}

export async function readMile201ChatHistory({chatId, slot = 'buddha_chat', offset = 0, signal} = {}, fetchImpl = fetch) {
  const query = new URLSearchParams({limit: String(MILE201_CHAT_HISTORY_PAGE), offset: String(offset)});
  if (chatId) {
    if (!validChatId(chatId)) throw new Mile201ChatError('gui_chat_invalid_id');
    query.set('chat_id', chatId);
  } else if (slot !== 'buddha_chat') {
    if (!validSlot(slot)) throw new Mile201ChatError('gui_chat_invalid_id');
    query.set('slot_id', slot);
  }
  const response = await fetchImpl('/api/chat-control/history?' + query, {cache: 'no-store', redirect: 'error', signal});
  const result = await chatResponse(response);
  if (!confirmedAgentReply(result) || result.ok !== true || typeof result.has_more !== 'boolean') throw new Mile201ChatError('invalid_response');
  if (chatId) {
    if (result.chat_id !== chatId || !Array.isArray(result.turns) || !result.turns.every((turn, index) =>
      Number.isSafeInteger(turn?.sequence) && turn.sequence > (result.turns[index - 1]?.sequence ?? 0)
      && typeof turn.prompt === 'string' && typeof turn.answer === 'string')) {
      throw new Mile201ChatError('invalid_response');
    }
    // Never let extra archive fields impersonate a fresh dispatch receipt.
    const turns = result.turns.map(turn => ({
      sequence: turn.sequence, prompt: turn.prompt, answer: turn.answer,
      created_at: typeof turn.created_at === 'string' ? turn.created_at : null,
      ...(Object.hasOwn(turn, 'handoff') ? {handoff: confirmedAgentReply(turn) ? handoffReceipt(turn.handoff) : null} : {}),
    }));
    return {turns, hasMore: result.has_more};
  }
  if (!Array.isArray(result.sessions) || !result.sessions.every(session =>
    validChatId(session?.chat_id) && (session.chat_id === 'gui-web' ? slot === 'buddha_chat'
      : session.chat_id.startsWith('slot:' + slot + ':')) && typeof session.title === 'string'
    && Number.isSafeInteger(session.turn_count) && session.turn_count >= 0)) {
    throw new Mile201ChatError('invalid_response');
  }
  return {sessions: result.sessions, hasMore: result.has_more};
}

const reasonMessages = Object.freeze({
  agent_role_source_removed: 'Die Rollenquelle wurde entfernt.',
  agent_role_source_changed: 'Die Rollenquelle wurde geändert. Prüfe die neue Version in der Bibliothek.',
  agent_role_source_unavailable: 'Die Rollenquelle kann gerade nicht geprüft werden.',
  agent_route_ambiguous: 'Wähle die Fachrolle mit @ und der angezeigten Kennung am Anfang deiner Nachricht.',
  agent_route_missing: 'Die gewünschte Fachrolle gehört nicht zu diesem Agenten.',
  agent_route_split: 'Teile den Auftrag auf und wähle je Nachricht eine Fachrolle.',
  gui_chat_binding_changed: 'Die Konfiguration dieses Gesprächs hat sich geändert. Öffne einen neuen Chat.',
  gui_chat_concurrent_turn: 'Der Verlauf wurde inzwischen geändert. Prüfe den aktuellen Chatverlauf vor einem erneuten Senden.',
  gui_chat_empty_prompt: 'Gib eine Nachricht mit höchstens 16.000 Zeichen ein.',
  gui_chat_library_unavailable: 'Die lokale Chat-Komponente ist nicht verfügbar.',
  gui_chat_local_auth_not_configured: 'Die lokale Chat-Anmeldung ist nicht eingerichtet.',
  gui_chat_loopback_only: 'Dieser Chat ist nur am lokalen Host verfügbar.',
  gui_chat_model_failed: 'Das lokale Modell konnte nicht antworten.',
  gui_chat_model_requested_tools: 'Das lokale Modell hat keinen verwendbaren Antworttext geliefert.',
  gui_chat_model_unavailable: 'Das konfigurierte lokale Modell ist gerade nicht erreichbar.',
  gui_chat_provider_not_configured: 'Für diesen Host ist kein lokales Chat-Modell eingerichtet.',
  gui_chat_store_unavailable: 'Der lokale Gesprächsspeicher ist gerade nicht erreichbar.',
});

/** Whether the model card in the settings helps with this readiness result. */
export function mile201ChatNeedsModelChoice({ready, code}) {
  return !ready && ['gui_chat_provider_not_configured', 'gui_chat_model_unavailable'].includes(code);
}

export function mile201ChatMessage(value) {
  if (value?.status === 401 || value?.code === 'device_credential_required') return 'Prüfe deine Geräteanmeldung.';
  const code = value?.code;
  if (code === 'agent_role_dispatch_unavailable') return dispatchProblem(code);
  if (Object.hasOwn(reasonMessages, code)) return reasonMessages[code];
  if (value?.status === 403) return 'Diese Geräteanmeldung hat keinen Zugriff auf den Chat.';
  return 'Der lokale Chat konnte nicht erreicht oder geprüft werden.';
}
