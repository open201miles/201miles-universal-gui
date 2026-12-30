// SPDX-License-Identifier: MIT
import {dispatchProblem} from './role-assignment.mjs';
import {confirmedAgentReply, permissionPolicy} from './agent-permissions.mjs';
import {mile201ChatMessage, mile201ChatNeedsModelChoice} from './mile201-chat.mjs';
import {pageDate, pageEnglish, pair, workspaceCopy, writeCopy} from './workspace-copy.mjs';

const errorMessages = Object.freeze({
  agent_run_already_active: 'Gerade arbeitet schon ein Agent auf diesem Host. Starte diesen, sobald der andere fertig ist.',
  agent_run_no_task_assigned: 'Für diesen Agenten ist keine Aufgabe mehr offen.',
  agent_run_task_changed: 'Die Aufgabe wurde gerade geändert. Versuche es noch einmal.',
  agent_profile_configuration_conflict: 'Der Agent wurde inzwischen geändert. Hier siehst du jetzt den neuen Stand. Versuche es noch einmal.',
  agent_not_set_up: 'Diesen Agenten gibt es nicht mehr.',
  agent_profile_local_model_not_configured: 'Dafür braucht der Host ein lokales Chatmodell.',
  agent_run_role_not_permitted: 'Rollen dieser Art laufen auf diesem Host nicht. Speichere die Rolle neu und aktualisiere dann den Agenten.',
  blueprint_role_prompt_exceeds_chat_context: 'Der Rollentext ist für das Modell zu lang. Kürze ihn in der Rolle.',
});
const runReasons = Object.freeze({
  agent_run_task_changed: 'Die Aufgabe oder die Zuordnung hat sich geändert.',
  agent_run_model_wait_timeout: 'Die Wartezeit auf das Modell ist abgelaufen.',
  agent_run_model_wait_unavailable: 'Der Zugriff auf das Modell ist fehlgeschlagen.',
  agent_run_auto_disabled: 'Die automatische Bearbeitung wurde ausgeschaltet.',
  agent_schedule_inactive: 'Der Zeitplan wurde geändert oder pausiert.',
  agent_run_binding_changed: 'Prüfe das Gerät und die Rolle.',
  get agent_run_legacy_task_list_ambiguous() {
    return pair('Eine ältere Aufgabenliste ließ sich nicht sicher vom Auftrag trennen. Das Modell hat keine Daten erhalten.',
      'An older task list could not be separated from the assignment. Nothing was sent to the model.');
  },
  agent_run_task_too_long: 'Die Aufgabe war für das Modell zu lang.',
  agent_run_model_requested_tools: 'Das Modell wollte Werkzeuge benutzen. Agenten arbeiten ohne Werkzeuge.',
  agent_run_model_failed: 'Das lokale Modell hat nicht geantwortet.',
  agent_run_timeout: 'Das lokale Modell hat nicht rechtzeitig geantwortet.',
  agent_run_memory_unavailable: 'Die Merksätze des Agenten waren nicht lesbar.',
  agent_run_interrupted: 'Der Host wurde während des Laufs beendet.',
  agent_run_stopped: 'Der Lauf wurde angehalten.',
  agent_run_retry_expired: 'Der Lauf wurde nicht wiederholt, weil seit seinem Beginn mehr als 24 Stunden vergangen sind.',
  agent_run_not_started: 'Der Lauf konnte nicht beginnen.',
});

const sourceReasons = ['agent_role_source_removed', 'agent_role_source_changed', 'agent_role_source_unavailable'];
const roleReasons = [...sourceReasons, 'agent_run_role_not_permitted', 'blueprint_role_prompt_exceeds_chat_context'];
// BlueprintStore.agents reports either a verified runtime or a reason from AgentRuns.reason.
const memoryReasons = ['agent_memory_context_unavailable', 'agent_memory_module_unavailable'];
const runtimeReasons = [...roleReasons, ...memoryReasons, 'agent_runtime_unavailable', 'gui_chat_provider_not_configured',
  'gui_chat_local_auth_not_configured', 'gui_chat_library_unavailable'];

export function hostRunsAgents(capabilities) {
  return Array.isArray(capabilities?.endpoints)
    && capabilities.endpoints.some(entry => entry?.method === 'GET' && entry.path === '/api/system/core-agents');
}

// An error detail is a code, or a code and a sentence behind a colon.
const errorCode = detail => typeof detail === 'string' ? detail.split(':', 1)[0] : '';

export function mile201AgentMessage(error) {
  return workspaceCopy(agentMessage(error));
}

function agentMessage(error) {
  if (error?.outcomeUnknown) return 'Ob die Aktion ausgeführt wurde, ist unklar. Prüfe den aktuellen Laufstatus, bevor du es erneut versuchst.';
  if (error?.timedOut) return 'Der Laufstatus konnte nicht rechtzeitig geprüft werden. Aktualisiere die Ansicht.';
  const code = errorCode(error?.code);
  const issue = dispatchProblem(code);
  if (issue) return issue;
  if (code === 'agent_schedule_active') return pair(
    'Pausiere zuerst die aktiven Zeitpläne dieses Agenten. Prüfe danach, für welche Rolle sie gelten sollen.',
    'Pause this agent’s active schedules first. Then confirm which role they should use.');
  if (code === 'agent_schedule_check_unavailable') return pair(
    'Die Zeitpläne lassen sich gerade nicht prüfen. Die bisherige Rolle bleibt aktiv.',
    'Schedules could not be checked. The previous role is still selected.');
  if (code === 'agent_role_source_removed') return pair(
    'Die Quelle der Rolle wurde entfernt. Installiere sie erneut oder wähle eine andere Rolle.',
    'The source of this role was removed. Install it again or select another role.');
  if (code === 'agent_role_source_changed') return pair(
    'Die Quelle hat sich geändert. Prüfe die neue Fassung, bevor du den Agenten erneut einrichtest.',
    'The source has changed. Review the new version before setting up the agent again.');
  if (code === 'agent_role_source_unavailable') return pair(
    'Die Rollenquelle lässt sich gerade nicht prüfen. Versuche es erneut, sobald sie erreichbar ist.',
    'The role source cannot be checked right now. Try again when it is available.');
  if (code === 'agent_next_task_changed') {
    return pair('Die nächste Aufgabe hat sich geändert. Prüfe die Liste, bevor du den Agenten startest.',
      'The next task has changed. Check the list before starting the agent.');
  }
  if (memoryReasons.includes(code)) {
    return code === 'agent_memory_module_unavailable'
      ? pair('Das Gedächtnismodul ist nicht verfügbar. Unter Berechtigungen kannst du das Gedächtnis ausschalten.',
        'The agent memory module is unavailable. You can turn memory off in Permissions.')
      : pair('Der Host unterstützt die gespeicherte Gedächtnisfreigabe nicht. Prüfe die Berechtigungen.',
        'The host does not support the saved memory setting. Check Permissions.');
  }
  if (Object.hasOwn(errorMessages, code)) return errorMessages[code];
  if (error?.status === 401 || code.startsWith('gui_chat_')) return mile201ChatMessage({status: error?.status, code});
  return 'Der Agentenbereich konnte nicht erreicht oder geprüft werden.';
}

const denied = response => response?.status === 401 || response?.status === 403;

async function result(response, controller) {
  // Denial is authoritative as soon as the headers arrive, even if the body stalls.
  if (denied(response)) {
    controller.abort();
    throw Object.assign(new Error('agent access denied'), {status: response.status});
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error('agent request failed'), {status: response.status, code: payload?.detail});
  return payload;
}

const unconfirmed = message => Object.assign(new Error(message), {outcomeUnknown: true});

// Bound both headers and body, even when a fetch adapter ignores abort. Never retry a write.
export async function request(send, {timeout = 4000, change = false} = {}) {
  const controller = new AbortController();
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(Object.assign(new Error('agent request timed out'), {timedOut: true}));
        controller.abort();
      }, timeout);
    });
    const read = send(controller.signal).then(response => controller.signal.aborted ? null : result(response, controller));
    return await Promise.race([read, deadline]);
  } catch (error) {
    if (change && !error?.status) throw unconfirmed('agent action not confirmed');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

const positiveId = value => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
const hasTaskPreview = task => positiveId(task?.id) && positiveId(task.version);
const isTask = task => task === null || (Number.isSafeInteger(task?.id) && typeof task.title === 'string');
// The UTC dates are validated by when(). Date.parse alone discards host microseconds.
function utcKey(value) {
  const [seconds, fraction = ''] = value.replace(/(?:Z|\+00:00)$/, '').split('.');
  return seconds + fraction.padEnd(6, '0');
}

const interruptedCodes = ['agent_run_stopped', 'agent_run_interrupted'];
const blockedCodes = [...sourceReasons, 'agent_run_failed', 'agent_run_not_started', 'agent_run_task_too_long',
  'agent_run_model_requested_tools', 'agent_run_model_failed', 'agent_run_timeout', 'agent_run_memory_unavailable',
  'agent_run_legacy_task_list_ambiguous', 'agent_run_task_changed', 'agent_run_auto_disabled', 'agent_schedule_inactive',
  'agent_run_model_wait_timeout', 'agent_run_model_wait_unavailable', 'agent_run_binding_changed'];

// BlueprintStore.agents keeps the active run visible even if the provider goes away.
function matchesRuntime(agent) {
  const active = agent.last_run?.state === 'running';
  if (agent.runtime_verified === true && agent.runtime_reason_code === null) {
    return agent.running === active && agent.status === (active ? 'running' : 'ready');
  }
  return agent.runtime_verified === false && runtimeReasons.includes(agent.runtime_reason_code) &&
    agent.running === null && agent.status === (active ? 'running' : 'configured');
}

// The list already includes the device-scoped run. Never fetch task results to render status.
function hasRunEvidence(agent, profile) {
  const run = agent.last_run;
  if (!profile || !confirmedAgentReply(agent) || !matchesRuntime(agent)) return false;
  if (run === null) return true;
  if (!confirmedAgentReply(run) || run.blueprint_id !== agent.blueprint_id ||
      typeof run.generation !== 'string' || !/^[a-f0-9]{32}$/.test(run.generation) ||
      !Number.isSafeInteger(run.task_id) || run.task_id < 1 || !when(run.started_at)) return false;
  if (run.state === 'running') return isLiveRun(run) && run.error_code === null && run.finished_at === null;
  const consistent = (run.state === 'completed' && run.error_code === null) ||
    (run.state === 'interrupted' && interruptedCodes.includes(run.error_code)) ||
    (run.state === 'blocked' && (blockedCodes.includes(run.error_code) || Boolean(dispatchProblem(run.error_code))));
  return consistent && !!when(run.finished_at) && utcKey(run.finished_at) >= utcKey(run.started_at);
}
// The host's blueprint PathID is a positive signed 32-bit integer.
const isAgent = agent => Number.isInteger(agent?.blueprint_id) && agent.blueprint_id >= 1 && agent.blueprint_id <= 2147483647
  && agent.id === 'system-blueprint-' + agent.blueprint_id
  && typeof agent.name === 'string' && isTask(agent.next_task);

async function loadCoreAgents(fetchImpl, requireDeviceSchema = false, forHandoff = false) {
  const core = await request(signal => fetchImpl('/api/system/core-agents', {cache: 'no-store', redirect: 'error', signal}));
  if (!confirmedAgentReply(core) || (requireDeviceSchema && core.schema !== 'bach.core-system-agents.v1')) {
    throw new Error('invalid device snapshot');
  }
  if (forHandoff && (core.runtime_verified !== true || core.runtime_reason_code !== null ||
      core.run_slot !== 'free' || typeof core.configuration_version !== 'string' ||
      !/^[a-f0-9]{64}$/.test(core.configuration_version))) throw new Error('handoff unavailable');
  if (!Array.isArray(core?.agents) || !core.agents.every(isAgent)
    || new Set(core.agents.map(agent => agent.id)).size !== core.agents.length ||
       typeof core.configuration_version !== 'string' || !core.configuration_version.trim()) throw new Error('invalid agent list');
  // A legacy host can omit the slot. An explicit, contradictory slot cannot
  // confirm a run, its model, or a stop action. Only one agent can own it.
  const active = core.agents.filter(agent => agent.last_run?.state === 'running');
  const conflict = active.length > 1 || (Object.hasOwn(core, 'run_slot') && core.run_slot !== 'running');
  return {
    permissions: permissionPolicy(core),
    ...(typeof core.run_slot === 'string' ? {runSlot: core.run_slot} : {}),
    configurationVersion: core.configuration_version,
    agents: core.agents.map(agent => {
      const deviceProfile = core.schema === 'bach.core-system-agents.v1'
        && Number.isSafeInteger(agent.profile_version) && agent.profile_version > 0;
      const unverified = !hasRunEvidence(agent, deviceProfile) || (conflict && agent.last_run?.state === 'running');
      return {
        ...agent, deviceProfile, unverified, last_run: unverified ? null : agent.last_run,
        ...(typeof core.run_slot === 'string' ? {run_slot: core.run_slot} : {}),
      };
    }),
  };
}

const executionModel = info => typeof info?.model === 'string' && info.model.trim() && typeof info.backend === 'string' && info.backend.trim()
  ? info.model : '';
const executionBackend = info => info?.backend === 'ollama' ? 'Ollama'
  : info?.backend === 'lmstudio' ? 'LM Studio' : '';

// Remember only the device profile versions confirmed in this document.
// A missing row never restores a name or lowers the version required later.
export function createProfileGuard() {
  const versions = new Map();
  function remember(id, version) {
    versions.set(id, Math.max(version, versions.get(id) ?? 0));
  }
  function currentProfile(agent) {
    const floor = versions.get(agent.id);
    if (floor && (!agent.deviceProfile || agent.profile_version < floor)) return false;
    if (agent.deviceProfile) remember(agent.id, agent.profile_version);
    return true;
  }
  return {currentProfile, remember};
}

// Rebuild controls with fresh permissions, but keep a disclosure open only
// when the agent, task and generation still match. No prior text is reused.
export function preserveRunDisclosure(container) {
  const previous = container.querySelector('details.mile-run-identifier');
  if (!previous) return () => {};
  const focused = previous.contains(container.ownerDocument.activeElement);
  const expanded = previous.open;
  const key = previous.dataset.run;
  return () => {
    const current = container.querySelector('details.mile-run-identifier');
    if (!key || current?.dataset.run !== key) return;
    current.open = expanded;
    if (focused) current.querySelector('summary')?.focus({preventScroll: true});
  };
}

// Run numbers remain available on demand, without replacing the agent's chosen name.
export function createRunIdentifier(doc, generation, agentId, taskId) {
  const details = doc.createElement('details');
  details.className = 'mile-run-identifier';
  details.dataset.run = JSON.stringify([agentId, taskId, generation]);
  const label = doc.createElement('summary');
  label.dataset.key = 'run-' + details.dataset.run;
  writeCopy(label, en => pair('Lauf-ID', 'Run ID', en));
  const code = doc.createElement('code');
  code.dir = 'ltr';
  code.textContent = generation;
  details.append(label, code);
  return details;
}

// One device-scoped snapshot supplies both the task labels and the read-only dashboard.
export async function loadDashboardAgents(capabilities, fetchImpl = fetch, currentProfile = () => true) {
  const unknown = 'Laufstatus unbestätigt';
  const empty = {names: new Map(), message: unknown};
  if (!Array.isArray(capabilities?.endpoints) || !capabilities.endpoints.some(entry =>
    entry?.method === 'GET' && entry.path === '/api/system/core-agents' && entry.available === true)) {
    return {...empty, message: 'Der aktuelle Laufstatus ist hier nicht verfügbar.'};
  }
  let snapshot;
  try {
    snapshot = await loadCoreAgents(fetchImpl, true);
  } catch (error) {
    if (error?.status === 401) return {...empty, message: 'Melde dieses Gerät an, um den Agentenbereich zu sehen.'};
    if (error?.status === 403) return {...empty, message: en => pair(
      'Dieses Gerät darf den Laufstatus nicht lesen.', 'This device cannot access run status.', en)};
    return empty;
  }
  const {runSlot} = snapshot;
  const agents = snapshot.agents.filter(currentProfile);
  const stale = agents.length !== snapshot.agents.length;
  const names = new Map(agents.map(agent => [agent.id, agent.name]));
  const pending = agents.some(agent => agent.deviceProfile && Number.isSafeInteger(agent.pending_replies) && agent.pending_replies > 0);
  // Match the refresh cadence of the agent page while work is in flight.
  // Never poll an unavailable or unauthorized endpoint.
  const interval = agents.some(agent => agent.last_run?.state === 'running') ? 4000 :
    runSlot === 'running' || runSlot === 'standby' || pending ||
    agents.some(agent => agent.deviceProfile && agent.auto_work === true) ? 10000 : 0;
  const revision = JSON.stringify([runSlot, stale, snapshot.configurationVersion, agents.map(agent => [
    agent.id, agent.name, agent.unverified, agent.last_run?.generation, agent.last_run?.state, modelPhase(agent.last_run),
    agent.last_run?.task_id, agent.last_run?.task_title, agent.pending_replies, agent.model_source,
    agent.active_execution?.model, agent.active_execution?.backend, agent.auto_work,
  ])]);
  const base = {names, pending, interval, revision};
  const running = agents.filter(agent => agent.last_run?.state === 'running');
  if (running.length > 1 || (running.length && runSlot !== 'running')) return {...base, message: unknown};
  if (running.length) {
    const [agent] = running;
    const label = agentDisplayLabel(agent.id, agent.name);
    const execution = agent.model_source === 'host' && agent.active_execution;
    const run = agent.last_run;
    return {...base, agentId: agent.id, generation: run.generation, model: executionModel(execution), backend: executionBackend(execution),
      taskId: run.task_id, taskTitle: typeof run.task_title === 'string' ? run.task_title.trim() : '',
      message: currentActivity(run, label)};
  }
  if (stale || agents.some(agent => agent.unverified)) return {...base, message: unknown};
  if (runSlot === 'standby') return {...base, message: en => pair(
    'Eine andere Instanz verwaltet die Läufe.', 'Another instance manages runs.', en)};
  if (runSlot === 'running') return {...base, message: en => pair(
    'Der Laufplatz ist gerade belegt.', 'The run slot is in use.', en)};
  if (runSlot !== 'free') return {...base, message: unknown};
  return {...base, message: agents.length ? 'Gerade arbeitet kein Agent.' : 'Du hast noch keinen Agenten.'};
}

/** Names of this device's agents by id. Empty if the host cannot say: a task then shows the id as before. */
export async function loadMile201AgentNames(fetchImpl = fetch) {
  try {
    const core = await request(signal => fetchImpl('/api/system/core-agents', {cache: 'no-store', redirect: 'error', signal}));
    if (!confirmedAgentReply(core)) return new Map();
    return new Map(core.agents.filter(isAgent).map(agent => [agent.id, agent.name]));
  } catch {
    return new Map();
  }
}

// The number tells agents of the same name apart, and an agent from a person of that name.
export function agentNumber(id) {
  const match = typeof id === 'string' && /^system-blueprint-([1-9]\d*)$/.exec(id);
  return match ? 'Agent ' + match[1] : '';
}

export function agentDisplayLabel(id, name) {
  const number = agentNumber(id);
  return number ? name + ' (' + number + ')' : name;
}

/** How tasks show an assignee. */
export function agentAssigneeLabel(names, id, kind) {
  if (kind && kind !== 'agent') return id;
  return names.has(id) ? agentDisplayLabel(id, names.get(id)) : id;
}

/** The id behind such a label. Any other text stays what the person typed. */
export function agentAssigneeId(names, text) {
  return [...names.keys()].find(id => agentAssigneeLabel(names, id).trim() === text.trim()) ?? text;
}

async function loadRoles(fetchImpl) {
  try {
    const studio = await request(signal => fetchImpl('/api/agent-studio/blueprints', {
      cache: 'no-store', redirect: 'error', signal,
    }), {timeout: 2000});
    return confirmedAgentReply(studio) && Array.isArray(studio?.blueprints) ? studio.blueprints : null;
  } catch (error) {
    if (denied(error)) throw error;
    return null;
  }
}

/** The agents of this device together with the roles they were set up from. */
function verifiedChoices(agent) {
  if (!Object.hasOwn(agent, 'role_bindings')) return true;
  const roles = agent.role_bindings;
  return Array.isArray(roles) && roles.length > 0 && roles.length <= 16
    && roles.every(role => typeof role?.id === 'string' && /^[a-zA-Z0-9._:-]{1,255}$/.test(role.id)
      && typeof role.source_revision === 'string' && /^[a-f0-9]{40}$/.test(role.source_revision)
      && ['neutral', 'brief', 'steps', 'detailed'].includes(role.style))
    && new Set(roles.map(role => role.id)).size === roles.length;
}

/** Only device-owned, materialized agents can receive an explicit chat task. */
export async function chatTaskRecipients(fetchImpl = fetch) {
  const {agents, configurationVersion} = await loadCoreAgents(fetchImpl, true, true);
  if (agents.some(agent => agent.unverified || agent.status === 'running' || !verifiedChoices(agent))) {
    throw new Error('unconfirmed agent list');
  }
  return {
    configurationVersion,
    agents: agents.filter(agent => agent.status === 'ready' && agent.enabled === true && agent.mode === 'safe'
      && agent.runtime_verified === true && positiveId(agent.blueprint_version) && agent.name.trim()),
  };
}

export async function loadMile201Agents(fetchImpl = fetch) {
  // Propagate denial immediately from either source. Defer other core failures
  // until the concurrent, time-bounded role read can no longer report a denial.
  const snapshot = loadCoreAgents(fetchImpl).catch(error => {
    if (denied(error)) throw error;
    return {error};
  });
  const [core, roles] = await Promise.all([snapshot, loadRoles(fetchImpl)]);
  if ('error' in core) throw core.error;
  // Only a start needs the current role version. Stop still requires fresh core evidence.
  return {
    ...core,
    agents: core.agents.map(agent => {
      const role = roles?.find(role => role?.id === agent.blueprint_id) ?? null;
      return {...agent, role, roleUnavailable: !Number.isSafeInteger(role?.version) || role.version < 1};
    }),
  };
}

export async function startMile201Agent(agent, configurationVersion, fetchImpl = fetch) {
  if (!isAgent(agent) || !matchesRuntime(agent) || agent.status !== 'ready' || agent.unverified || agent.roleUnavailable ||
      !hasTaskPreview(agent.next_task)) {
    throw new Error('agent start unavailable');
  }
  const {id: taskId, version: taskVersion} = agent.next_task;
  const requestId = crypto.randomUUID().replaceAll('-', '');
  const receipt = await request(signal => fetchImpl(`/api/agent-studio/blueprints/${agent.blueprint_id}/start`, {
    method: 'POST', redirect: 'error', signal, headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
      expected_version: agent.role?.version, configuration_version: configurationVersion, start_request_id: requestId,
      expected_task_id: taskId, expected_task_version: taskVersion,
    }),
  }), {change: true}) ?? {};
  const {execution} = receipt;
  if (!confirmedAgentReply(receipt) || execution?.worker_id !== agent.id ||
      execution.start_request_id !== requestId || execution.task_id !== taskId) {
    throw unconfirmed('agent start not confirmed');
  }
}

/** Let an agent take its assigned tasks by itself, or stop that. The host saves it with the current version of the role. */
export async function setMile201AutoWork(agent, configurationVersion, autoWork, fetchImpl = fetch) {
  if (!Number.isSafeInteger(agent.blueprint_version) || agent.blueprint_version < 1 ||
      agent.role?.version !== agent.blueprint_version || agent.role.id !== agent.blueprint_id ||
      !Number.isSafeInteger(agent.profile_version) || agent.profile_version < 1 || typeof autoWork !== 'boolean') {
    throw new Error('agent profile needs explicit setup');
  }
  const saved = await request(signal => fetchImpl(`/api/agent-studio/blueprints/${agent.blueprint_id}/materialize`, {
    method: 'POST', redirect: 'error', signal, headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
      expected_version: agent.role?.version, configuration_version: configurationVersion,
      execution: {backend: agent.backend, model: agent.model, mode: 'safe', auto_work: autoWork},
    }),
  }), {change: true});
  if (!confirmedAgentReply(saved) || saved.slot_id !== agent.id || saved.auto_work !== autoWork || saved.worker_started !== false ||
      saved.profile_version !== agent.profile_version + 1 || typeof saved.configuration_version !== 'string' ||
      !saved.configuration_version.trim() || saved.configuration_version === configurationVersion ||
      ['memory_mode', 'allow_task_context'].some(key => Object.hasOwn(agent, key) && saved[key] !== agent[key])) {
    throw unconfirmed('agent setting not confirmed');
  }
  return saved;
}

export async function stopMile201Agent(agent, fetchImpl = fetch) {
  const {generation, task_id} = agent.last_run;
  const latest = (await loadCoreAgents(fetchImpl)).agents.find(item => item.id === agent.id);
  if (latest?.last_run?.state !== 'running' || latest.blueprint_id !== agent.blueprint_id ||
      latest.profile_version < agent.profile_version ||
      latest.last_run.generation !== generation || latest.last_run.task_id !== task_id ||
      !when(agent.last_run.started_at) || utcKey(latest.last_run.started_at) !== utcKey(agent.last_run.started_at)) {
    throw new Error('agent run changed');
  }
  const receipt = await request(signal => fetchImpl(`/api/agent-studio/blueprints/${agent.blueprint_id}/runs/${generation}/stop`, {
    method: 'POST', redirect: 'error', signal,
  }), {change: true});
  const {success, runtime_verified, execution, started_at, finished_at} = receipt ?? {};
  if (!confirmedAgentReply(receipt) || success !== true || runtime_verified !== true || execution?.schema !== 'bach.worker-execution.v1' ||
      execution.generation !== generation || execution.worker_id !== agent.id ||
      execution.worker_thread_started !== true ||
      typeof execution.service_instance !== 'string' || !/^[a-f0-9]{32}$/.test(execution.service_instance) ||
      typeof execution.start_request_id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(execution.start_request_id) ||
      !when(started_at) || !when(finished_at) || utcKey(started_at) !== utcKey(latest.last_run.started_at) ||
      utcKey(finished_at) < utcKey(started_at) ||
      execution.task_id !== task_id || execution.terminal !== true || execution.state !== 'interrupted' ||
      execution.error_code !== 'agent_run_stopped') throw unconfirmed('agent stop not confirmed');
}

export function when(value) {
  // The host writes UTC timestamps with optional microseconds. Reject calendar rollovers too.
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(value)) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.getUTCFullYear() < 1 || !date.toISOString().startsWith(value.slice(0, 19))) return '';
  return pageEnglish()
    ? pageDate(date)
    : date.toLocaleString('de-DE', {dateStyle: 'short', timeStyle: 'short'});
}

// Core snapshots and history use different names for terminal fields.
export function isLiveRun(run) {
  return confirmedAgentReply(run) && run.state === 'running'
    && run.reason_code == null && run.error_code == null && run.finished_at == null && run.ended_at == null
    && run.next_attempt_at == null && (!Object.hasOwn(run, 'terminal') || run.terminal === false);
}

// Unknown phases are compatible with older hosts and keep the usual stop action.
function modelPhase(run) {
  return isLiveRun(run) && ['waiting', 'resumed'].includes(run.model_phase) ? run.model_phase : '';
}

export function runningBadge(run) {
  const phase = modelPhase(run);
  if (phase === 'waiting') return {id: 'running', label: 'Wartet auf Modell', icon: 'clock'};
  if (phase === 'resumed') return {id: 'running', label: 'Wieder aufgenommen', icon: 'activity'};
  return {id: 'running', label: 'Arbeitet gerade', icon: 'activity'};
}

export function currentActivity(run, label) {
  const phase = modelPhase(run);
  if (phase === 'waiting') return en => pair('{0} wartet auf das Modell.', '{0} is waiting for the model.', en, label);
  if (phase === 'resumed') return en => pair('{0} arbeitet weiter.', '{0} has resumed work.', en, label);
  return en => pair('{0} arbeitet gerade.', '{0} is working right now.', en, label);
}

export function runReason(code) {
  const issue = dispatchProblem(code);
  if (issue) return issue;
  if (code === 'agent_role_source_removed') return pair(
    'Die Rollenquelle war vor dem Start entfernt worden.', 'The role source was missing at the start of the run.');
  if (code === 'agent_role_source_changed') return pair(
    'Die Rollenquelle hatte sich vor dem Start geändert.', 'The role source had changed before the run.');
  if (code === 'agent_role_source_unavailable') return pair(
    'Die Rollenquelle ließ sich beim Start nicht prüfen.', 'The role source could not be verified at the start of the run.');
  return Object.hasOwn(runReasons, code ?? '') ? runReasons[code]
    : 'Der Lauf ist an einem internen Fehler gescheitert.';
}

/** What the checkbox for working by itself does, and what it leaves alone. */
export function autoWorkHint(agent) {
  if (agent.role && agent.role.version !== agent.blueprint_version) {
    return pair('Die Rolle hat sich geändert. Prüfe sie und richte den Agenten erneut ein, bevor du die Automatik änderst.',
      'The role has changed. Review it and update the agent before changing automatic work.');
  }
  return 'Das gilt für offene Aufgaben, die du diesem Agenten gibst. Aufgaben aus Zeitplänen beginnen zu ihrer Zeit. Eine Aufgabe, an der schon ein Agent gearbeitet hat, startest du selbst.';
}

/** What the page says about one agent. `rows` are label, text, task to link (or null) and a note. */
export function describeMile201Agent(agent) {
  const {next_task: next, runtime_reason_code: reason, role} = agent;
  const unverified = agent.unverified || !matchesRuntime(agent);
  const run = unverified ? null : agent.last_run;
  const running = run?.state === 'running';
  const rows = [];
  if (run) {
    const task = {id: run.task_id, title: run.task_title || workspaceCopy('Aufgabe ' + run.task_id)};
    if (running) {
      const start = when(run.started_at);
      rows.push({label: 'Jetzt', text: '', task, note: start ? workspaceCopy('seit') + ' ' + start : ''});
    } else {
      const text = run.state === 'completed'
        ? run.task_status === 'review' ? 'Fertig, wartet auf deine Prüfung:' : 'Fertig:'
        : run.state === 'interrupted' ? 'Nicht fertig:' : 'Gescheitert:';
      const why = run.state === 'completed' ? '' : runReason(run.error_code);
      rows.push({label: 'Zuletzt', text, task, note: [when(run.finished_at), workspaceCopy(why)].filter(Boolean).join(' · ')});
    }
  }
  if (!unverified && (next || !reason)) rows.push({label: 'Als Nächstes', text: next ? '' : 'Keine offene Aufgabe', task: next, note: ''});
  if (role && role.version !== agent.blueprint_version) {
    rows.push({label: 'Rolle', text: 'Die Rolle wurde geändert. Der Agent arbeitet bis zur Aktualisierung mit der vorigen Fassung.', task: null, note: ''});
  }
  if (!unverified && agent.model_source === 'host') {
    if (running && executionModel(agent.active_execution)) {
      rows.push({label: pair('Laufendes Modell', 'Current model'), text: executionModel(agent.active_execution), task: null,
        note: executionBackend(agent.active_execution), name: executionModel(agent.active_execution)});
    }
    const selected = executionModel(agent.next_execution);
    rows.push({label: pair('Nächstes Hostmodell', 'Next host model'),
      text: selected || pair('Kein Modell gewählt', 'No model selected'), task: null,
      note: selected ? executionBackend(agent.next_execution) : '', name: selected || undefined});
    if (Number.isSafeInteger(agent.pending_replies) && agent.pending_replies > 0) rows.push({
      label: pair('Nach dem Anhalten', 'After stopping'),
      text: pair('Der Modellserver kann noch rechnen. Späte Antworten werden verworfen.',
        'The model server may still be working. Late replies are discarded.'), task: null, note: '',
    });
  }
  if (agent.deviceProfile) {
    rows.push({label: 'Profilquelle', text: 'Geräteprofil in mile201', task: null, note: ''});
    rows.push({label: 'Zuletzt konfiguriert', text: when(agent.configured_at) || 'Zeitpunkt unbekannt', task: null, note: ''});
  }
  if (unverified) return {
    state: {id: 'unavailable', label: 'Laufstatus unbestätigt', icon: 'alert-circle'},
    rows, reason: 'Der letzte Lauf lässt sich nicht prüfen. Aktualisiere die Ansicht.', action: 'none',
  };
  const roleWarning = agent.roleUnavailable ? 'Die Rolle lässt sich nicht prüfen. Aktualisiere die Ansicht.' : '';
  if (!running && !reason && !roleWarning && next && !hasTaskPreview(next)) return {
    state: {id: 'unavailable', label: 'Nicht startbar', icon: 'alert-circle'},
    rows, reason: pair('Die Aufgabenversion fehlt oder ist ungültig. Aktualisiere die Ansicht und bei Bedarf den Host.',
      'The task version is missing or invalid. Refresh this page and update the host if needed.'), action: 'none',
  };
  if (!running && !reason && roleWarning) return {
    state: {id: 'unavailable', label: 'Nicht startbar', icon: 'alert-circle'},
    rows, reason: roleWarning, action: 'none',
  };
  if (!running && !reason && next && agent.run_slot && agent.run_slot !== 'free') return {
    state: {id: 'unavailable', label: pair('Wartet', 'Waiting'), icon: 'clock'}, rows, action: 'none',
    reason: agent.run_slot === 'running'
      ? pair('Ein anderer Agent belegt gerade den Laufplatz.', 'Another agent is using the run slot.')
      : pair('Dieser Host kann gerade keinen Lauf übernehmen.', 'This host cannot start a run right now.'),
  };
  const state = running ? runningBadge(run)
    : reason ? {id: 'unavailable', label: 'Nicht startbar', icon: 'alert-circle'}
    : {id: 'ready', label: 'Bereit', icon: 'circle-check'};
  return {
    state, rows,
    reason: reason && !running ? mile201AgentMessage({code: reason}) : roleWarning,
    action: running ? 'stop' : !reason ? (next ? 'start' : 'assign') : roleReasons.includes(reason) ? 'role'
      : mile201ChatNeedsModelChoice({ready: false, code: reason}) ? 'model' : 'none',
  };
}
