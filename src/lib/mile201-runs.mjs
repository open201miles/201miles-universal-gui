// SPDX-License-Identifier: MIT
// All agents and runs of this host, also those another paired device controls. Reading only.
import {assignmentFacts, roleAssignment} from './role-assignment.mjs';
import {agentDisplayLabel, request, runReason, when} from './mile201-agents.mjs';
import {workspaceCopy} from './workspace-copy.mjs';

export function hostListsRuns(capabilities) {
  return Array.isArray(capabilities?.endpoints)
    && capabilities.endpoints.some(entry => entry?.method === 'GET' && entry.path === '/api/agent-studio/runs');
}

const isOwned = row => /^system-blueprint-[1-9]\d*$/.test(row?.agent_id) && typeof row.agent_name === 'string'
  && typeof row.own === 'boolean';
const isAgent = row => isOwned(row) && ['running', 'ready', 'configured'].includes(row.status);
const isRun = row => isOwned(row) && /^[a-f0-9]{32}$/.test(row.run) && Number.isSafeInteger(row.task_id) && row.task_id > 0
  && ['running', 'completed', 'blocked', 'interrupted'].includes(row.state)
  && [row.task_title, row.task_status].every(value => value === null || typeof value === 'string')
  && !!when(row.started_at) && (row.state === 'running' ? row.ended_at === null : !!when(row.ended_at))
  && (row.next_attempt_at === null || !!when(row.next_attempt_at));

/** One page of runs, the newest first. `before` is the last run already read. */
export async function loadMile201Runs({before = '', limit = 20, taskId} = {}, fetchImpl = fetch) {
  const query = new URLSearchParams({limit: String(limit), ...(before && {before})});
  if (taskId !== undefined) {
    if (!Number.isSafeInteger(taskId) || taskId < 1) throw new Error('invalid task id');
    query.set('task_id', String(taskId));
  }
  const list = await request(signal => fetchImpl('/api/agent-studio/runs?' + query, {cache: 'no-store', redirect: 'error', signal}));
  if (list?.schema !== 'mile201.agent-runs.v1' || !Array.isArray(list.agents) || !list.agents.every(isAgent)
    || !Array.isArray(list.runs) || !list.runs.every(isRun) || typeof list.has_more !== 'boolean') {
    throw new Error('invalid list of runs');
  }
  // An older host may silently ignore a filter or cursor. Never show another task's runs.
  if (list.runs.some(row => row.run === before || (taskId !== undefined && row.task_id !== taskId))
      || (list.has_more && !list.runs.length)) throw new Error('invalid run page');
  return {agents: list.agents, runs: list.runs, hasMore: list.has_more};
}

/** Put a fresh first page before the older runs already shown. */
export function mergeMile201Runs(shown, fresh) {
  const last = fresh.runs.at(-1)?.run;
  const at = shown?.runs.findIndex(row => row.run === last) ?? -1;
  if (at < 0 || at === shown.runs.length - 1) return fresh;
  return {...fresh, runs: [...fresh.runs, ...shown.runs.slice(at + 1)], hasMore: shown.hasMore};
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
  const assignment = row.own === true && roleAssignment(row.role_assignment);
  if (assignment) rows.push(...assignmentFacts(assignment));
  if (row.state === 'running') return {state: {id: 'running', label: 'Arbeitet gerade', icon: 'activity'}, rows};
  rows.push({label: 'Ende', text: when(row.ended_at)});
  if (row.state === 'completed') {
    const label = row.task_status === 'review' ? 'Fertig, wartet auf Prüfung' : 'Fertig';
    return {state: {id: 'ready', label, icon: 'circle-check'}, rows};
  }
  rows.push({label: 'Was war los', text: runReason(row.reason_code)}, {label: 'Wie es weitergeht', ...nextStep(row)});
  const label = row.state === 'interrupted' ? 'Nicht fertig' : 'Gescheitert';
  return {state: {id: 'unavailable', label, icon: 'alert-circle'}, rows};
}
