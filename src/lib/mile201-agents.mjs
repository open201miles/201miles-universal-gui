// SPDX-License-Identifier: MIT
import {mile201ChatMessage, mile201ChatNeedsModelChoice} from './mile201-chat.mjs';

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
  agent_run_task_too_long: 'Die Aufgabe war für das Modell zu lang.',
  agent_run_model_requested_tools: 'Das Modell wollte Werkzeuge benutzen. Agenten arbeiten ohne Werkzeuge.',
  agent_run_model_failed: 'Das lokale Modell hat nicht geantwortet.',
  agent_run_timeout: 'Das lokale Modell hat nicht rechtzeitig geantwortet.',
  agent_run_memory_unavailable: 'Die Merksätze des Agenten waren nicht lesbar.',
  agent_run_interrupted: 'Der Host wurde während des Laufs beendet.',
  agent_run_stopped: 'Der Lauf wurde angehalten.',
});

const roleReasons = ['agent_run_role_not_permitted', 'blueprint_role_prompt_exceeds_chat_context'];

export function hostRunsAgents(capabilities) {
  return Array.isArray(capabilities?.endpoints)
    && capabilities.endpoints.some(entry => entry?.method === 'GET' && entry.path === '/api/system/core-agents');
}

// An error detail is a code, or a code and a sentence behind a colon.
const errorCode = detail => typeof detail === 'string' ? detail.split(':', 1)[0] : '';

export function mile201AgentMessage(error) {
  const code = errorCode(error?.code);
  if (Object.hasOwn(errorMessages, code)) return errorMessages[code];
  if (error?.status === 401 || code.startsWith('gui_chat_')) return mile201ChatMessage({status: error?.status, code});
  return 'Der Agentenbereich konnte nicht erreicht oder geprüft werden.';
}

async function result(response) {
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw Object.assign(new Error('agent request failed'), {status: response.status, code: payload?.detail});
  return payload;
}

const isTask = task => task === null || (Number.isSafeInteger(task?.id) && typeof task.title === 'string');
const isRun = run => run === null || (/^[a-f0-9]{32}$/.test(run?.generation) && typeof run.state === 'string'
  && Number.isSafeInteger(run.task_id));
const isAgent = agent => Number.isSafeInteger(agent?.blueprint_id) && agent.id === 'system-blueprint-' + agent.blueprint_id
  && typeof agent.name === 'string' && isRun(agent.last_run) && isTask(agent.next_task);

/** The agents of this device together with the roles they were set up from. */
export async function loadMile201Agents(fetchImpl = fetch) {
  const [core, studio] = await Promise.all([
    fetchImpl('/api/system/core-agents', {cache: 'no-store', redirect: 'error'}).then(result),
    fetchImpl('/api/agent-studio/blueprints', {cache: 'no-store', redirect: 'error'}).then(result),
  ]);
  if (!Array.isArray(core?.agents) || !core.agents.every(isAgent) || typeof core.configuration_version !== 'string'
    || !Array.isArray(studio?.blueprints)) throw new Error('invalid agent list');
  return {
    configurationVersion: core.configuration_version,
    agents: core.agents.map(agent => ({...agent, role: studio.blueprints.find(role => role?.id === agent.blueprint_id) ?? null})),
  };
}

export async function startMile201Agent(agent, configurationVersion, fetchImpl = fetch) {
  const requestId = crypto.randomUUID().replaceAll('-', '');
  const {execution} = await result(await fetchImpl(`/api/agent-studio/blueprints/${agent.blueprint_id}/start`, {
    method: 'POST', redirect: 'error', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
      expected_version: agent.role?.version, configuration_version: configurationVersion, start_request_id: requestId,
    }),
  })) ?? {};
  if (execution?.worker_id !== agent.id || execution.start_request_id !== requestId) throw new Error('agent start not confirmed');
}

/** Let an agent take its assigned tasks by itself, or stop that. The host saves it with the current version of the role. */
export async function setMile201AutoWork(agent, configurationVersion, autoWork, fetchImpl = fetch) {
  const saved = await result(await fetchImpl(`/api/agent-studio/blueprints/${agent.blueprint_id}/materialize`, {
    method: 'POST', redirect: 'error', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
      expected_version: agent.role?.version, configuration_version: configurationVersion,
      execution: {backend: agent.backend, model: agent.model, mode: 'safe', auto_work: autoWork},
    }),
  }));
  if (saved?.slot_id !== agent.id || saved.auto_work !== autoWork) throw new Error('agent setting not confirmed');
}

export async function stopMile201Agent(agent, fetchImpl = fetch) {
  const {generation} = agent.last_run;
  const {execution} = await result(await fetchImpl(`/api/agent-studio/blueprints/${agent.blueprint_id}/runs/${generation}/stop`, {
    method: 'POST', redirect: 'error',
  })) ?? {};
  if (execution?.generation !== generation || execution.terminal !== true) throw new Error('agent stop not confirmed');
}

function when(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('de-DE', {dateStyle: 'short', timeStyle: 'short'});
}

/** What the checkbox for working by itself does, and what it leaves alone. */
export function autoWorkHint(agent) {
  return 'Das gilt für offene Aufgaben, die du diesem Agenten gibst. Aufgaben aus Zeitplänen beginnen zu ihrer Zeit. Eine Aufgabe, an der schon ein Agent gearbeitet hat, startest du selbst.'
    + (agent.role && agent.role.version !== agent.blueprint_version
      ? ' Wenn du das änderst, übernimmt der Agent auch die neue Fassung der Rolle. Ein laufender Auftrag behält die alte.' : '');
}

/** What the page says about one agent. `rows` are label, text, task to link (or null) and a note. */
export function describeMile201Agent(agent) {
  const {last_run: run, next_task: next, runtime_reason_code: reason, role} = agent;
  const running = run?.state === 'running';
  const rows = [];
  if (run) {
    const task = {id: run.task_id, title: run.task_title || 'Aufgabe ' + run.task_id};
    if (running) {
      rows.push({label: 'Jetzt', text: '', task, note: 'seit ' + when(run.started_at)});
    } else {
      const text = run.state === 'completed'
        ? run.task_status === 'review' ? 'Fertig, wartet auf deine Prüfung:' : 'Fertig:'
        : run.state === 'interrupted' ? 'Nicht fertig:' : 'Gescheitert:';
      const why = run.state === 'completed' ? ''
        : Object.hasOwn(runReasons, run.error_code ?? '') ? runReasons[run.error_code] : 'Der Lauf ist an einem internen Fehler gescheitert.';
      rows.push({label: 'Zuletzt', text, task, note: [when(run.finished_at), why].filter(Boolean).join(' · ')});
    }
  }
  if (next || !reason) rows.push({label: 'Als Nächstes', text: next ? '' : 'Keine offene Aufgabe', task: next, note: ''});
  if (role && role.version !== agent.blueprint_version) {
    rows.push({label: 'Rolle', text: 'Die Rolle wurde geändert. Der Agent arbeitet bis zur Aktualisierung mit der vorigen Fassung.', task: null, note: ''});
  }
  const state = running ? {id: 'running', label: 'Arbeitet gerade', icon: 'activity'}
    : reason ? {id: 'unavailable', label: 'Nicht startbar', icon: 'alert-circle'}
    : {id: 'ready', label: 'Bereit', icon: 'circle-check'};
  return {
    state, rows,
    reason: reason && !running ? mile201AgentMessage({code: reason}) : '',
    action: running ? 'stop' : !reason ? (next ? 'start' : 'assign') : roleReasons.includes(reason) ? 'role'
      : mile201ChatNeedsModelChoice({ready: false, code: reason}) ? 'model' : 'none',
  };
}
