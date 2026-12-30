// SPDX-License-Identifier: MIT
// All agents and runs of this host, also those another paired device controls. Reading only.
import {confirmedAgentReply} from './agent-permissions.mjs';
import {assignmentFacts, roleAssignment} from './role-assignment.mjs';
import {agentDisplayLabel, isLiveRun, request, runReason, runningBadge, when} from './mile201-agents.mjs';
import {workspaceCopy} from './workspace-copy.mjs';

export const RUN_HISTORY_PATH = '/api/agent-studio/runs';

export function hostListsRuns(capabilities) {
  return Array.isArray(capabilities?.endpoints)
    && capabilities.endpoints.some(entry => entry?.method === 'GET' && entry.path === RUN_HISTORY_PATH);
}

const isOwned = row => confirmedAgentReply(row) && typeof row.agent_id === 'string'
  && /^system-blueprint-[1-9]\d*$/.test(row.agent_id) && typeof row.agent_name === 'string' && typeof row.own === 'boolean';
const isAgent = row => isOwned(row) && ['running', 'ready', 'configured'].includes(row.status);
const isRun = row => isOwned(row) && typeof row.run === 'string' && /^[a-f0-9]{32}$/.test(row.run)
  && Number.isSafeInteger(row.task_id) && row.task_id > 0
  && ['running', 'completed', 'blocked', 'interrupted'].includes(row.state)
  && [row.task_title, row.task_status].every(value => value === null || typeof value === 'string')
  && !!when(row.started_at) && (row.state === 'running' ? row.ended_at === null && isLiveRun(row) : !!when(row.ended_at))
  && (row.next_attempt_at === null || !!when(row.next_attempt_at));

const startLabels = new Map([
  ['manual', 'Manuell'], ['appointment', 'Termin'], ['routine', 'Routine'],
  ['automatic', 'Selbstständig'], ['chat_handoff', 'Aus dem Chat'],
]);

// The schedule belongs to this attempt. Older hosts and other devices omit the receipt.
function startCause(row) {
  const value = row?.start_cause;
  if (row?.own !== true || !confirmedAgentReply(row) || !value || typeof value !== 'object'
      || Array.isArray(value) || !Object.hasOwn(value, 'kind') || !startLabels.has(value.kind)) return null;
  if (value.kind !== 'routine' && value.kind !== 'appointment') return Object.keys(value).length === 1 ? value : null;
  const {trigger_id: id, trigger_revision: revision, scheduled_for: due} = value;
  if (Object.keys(value).length !== 4 || !['trigger_id', 'trigger_revision', 'scheduled_for'].every(k => Object.hasOwn(value, k))
      || typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,127}$/.test(id)
      || !Number.isSafeInteger(revision) || revision <= 0 || !when(due)
      || !/^.{19}(?:\.(?!000000)\d{6})?\+00:00$/.test(due)) return null;
  return value;
}

/** Facets are evidence from the owning device only. An unknown value is never a role or a provider. */
export function runFacets(row) {
  const cause = startCause(row);
  const assignment = row.own === true && confirmedAgentReply(row) && roleAssignment(row.role_assignment);
  return {start: startLabels.get(cause?.kind) ?? 'Unbekannt', role: assignment?.source ?? '',
    access: assignment?.backend ?? ''};
}

// The host has one execution slot. History can include deleted profiles, but
// a current run must agree with the live profile on this device.
function consistent(agents, runs) {
  if (new Set(agents.map(row => row.agent_id)).size !== agents.length
      || new Set(runs.map(row => row.run)).size !== runs.length) return false;
  // A deleted agent can be absent, but its owner cannot change between attempts or pages.
  const owners = new Map(agents.map(row => [row.agent_id, row.own]));
  for (const row of runs) {
    if (owners.has(row.agent_id) && owners.get(row.agent_id) !== row.own) return false;
    owners.set(row.agent_id, row.own);
  }
  const busy = agents.filter(row => row.status === 'running');
  const current = runs.filter(row => row.state === 'running');
  if (busy.length > 1 || current.length > 1) return false;
  return !current.length || (busy.length === 1 && busy[0].agent_id === current[0].agent_id
    && busy[0].own === current[0].own);
}

/** One page of runs, the newest first. `before` is the last run already read. */
export async function loadMile201Runs({before = '', limit = 20, taskId} = {}, fetchImpl = fetch) {
  const query = new URLSearchParams({limit: String(limit), ...(before && {before})});
  if (taskId !== undefined) {
    if (!Number.isSafeInteger(taskId) || taskId < 1) throw new Error('invalid task id');
    query.set('task_id', String(taskId));
  }
  const list = await request(signal => fetchImpl('/api/agent-studio/runs?' + query, {cache: 'no-store', redirect: 'error', signal}));
  if (!confirmedAgentReply(list) || list.schema !== 'mile201.agent-runs.v1' || !Array.isArray(list.agents) || !list.agents.every(isAgent)
    || !Array.isArray(list.runs) || !list.runs.every(isRun) || typeof list.has_more !== 'boolean'
    || !consistent(list.agents, list.runs)) {
    throw new Error('invalid list of runs');
  }
  // An older host may silently ignore a filter or cursor. Never show another task's runs.
  if (list.runs.some(row => row.run === before || (taskId !== undefined && row.task_id !== taskId))
      || (list.has_more && !list.runs.length)) throw new Error('invalid run page');
  return {agents: list.agents, runs: list.runs, hasMore: list.has_more};
}

/** A completed first page replaces the whole list, including its cursor. */
export function mergeMile201Runs(shown, fresh) {
  if (!fresh.hasMore) return fresh;
  const last = fresh.runs.at(-1)?.run;
  const at = shown?.runs.findIndex(row => row.run === last) ?? -1;
  if (at < 0 || at === shown.runs.length - 1) return fresh;
  const tail = shown.runs.slice(at + 1);
  // A refresh cannot confirm an old running state outside its own window.
  if (tail.some(row => row.state === 'running')) return fresh;
  const runs = [...fresh.runs, ...tail];
  return consistent(fresh.agents, runs) ? {...fresh, runs, hasMore: shown.hasMore} : fresh;
}

/** Join only consecutive pages with a consistent view of the execution slot. */
export function appendMile201Runs(shown, next, before) {
  if (!shown?.hasMore || !before || shown.runs.at(-1)?.run !== before) throw new Error('invalid run cursor');
  const runs = [...shown.runs, ...next.runs];
  if (!consistent(next.agents, runs)) throw new Error('invalid run history');
  return {...next, runs};
}

const afterReturn = Object.freeze({
  open: 'Die Aufgabe ist wieder offen. Starte den Agenten, wenn er es noch einmal versuchen soll.',
  in_progress: 'Die Aufgabe ist wieder in Arbeit.',
  blocked: 'Die Aufgabe wartet auf dich. Behebe die Ursache und setze sie dann auf „Offen“.',
  review: 'Inzwischen gibt es ein Ergebnis. Es wartet auf deine Prüfung.',
  done: 'Die Aufgabe ist inzwischen erledigt.',
  cancelled: 'Die Aufgabe wurde abgebrochen.',
});

function nextStep(row) {
  if (row.next_attempt_at) {
    return {text: 'Der Agent versucht es von selbst noch einmal.', note: workspaceCopy('frühestens') + ' ' + when(row.next_attempt_at)};
  }
  if (row.task_status === null) return {text: 'Die Aufgabe gibt es nicht mehr.'};
  // Only the device that set the agent up can start it.
  if (row.task_status === 'open' && !row.own) return {text: 'Die Aufgabe ist wieder offen. Starten kannst du den Agenten nur auf dem Gerät, das ihn steuert.'};
  return {text: Object.hasOwn(afterReturn, row.task_status) ? afterReturn[row.task_status] : 'Öffne die Aufgabe und prüfe ihren Stand.'};
}

/** One run as a badge and lines for `fact`: the agent, the times, what went wrong and what happens next. */
export function describeMile201Run(row) {
  const rows = [{label: 'Agent', name: agentDisplayLabel(row.agent_id, row.agent_name), note: row.own ? '' : 'Wird von einem anderen Gerät gesteuert'},
    {label: 'Beginn', text: when(row.started_at), note: row.attempt > 1 ? 'Versuch ' + row.attempt : ''}];
  const cause = startCause(row);
  if (cause) {
    rows.push({label: 'Startart', text: startLabels.get(cause.kind)});
    if (cause.trigger_id) {
      rows.push({label: 'Zeitplan', name: cause.trigger_id + ' · ' + workspaceCopy('Version') + ' ' + cause.trigger_revision},
        {label: 'Geplanter Start', text: when(cause.scheduled_for)});
    }
  }
  const assignment = row.own === true && confirmedAgentReply(row) && roleAssignment(row.role_assignment);
  if (assignment) rows.push(...assignmentFacts(assignment));
  if (row.state === 'running') return {state: runningBadge(row), rows};
  rows.push({label: 'Ende', text: when(row.ended_at)});
  if (row.state === 'completed') {
    const label = row.task_status === 'review' ? 'Fertig, wartet auf Prüfung' : 'Fertig';
    return {state: {id: 'ready', label, icon: 'circle-check'}, rows};
  }
  rows.push({label: 'Was war los', text: runReason(row.reason_code)}, {label: 'Wie es weitergeht', ...nextStep(row)});
  const label = row.state === 'interrupted' ? 'Nicht fertig' : 'Gescheitert';
  return {state: {id: 'unavailable', label, icon: 'alert-circle'}, rows};
}
