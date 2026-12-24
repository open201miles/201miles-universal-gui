// SPDX-License-Identifier: MIT
// Runs of this device's agents that brought no result.
import {request, runReason, when} from './mile201-agents.mjs';
import {workspaceCopy} from './workspace-copy.mjs';

export function hostListsReturns(capabilities) {
  return Array.isArray(capabilities?.endpoints)
    && capabilities.endpoints.some(entry => entry?.method === 'GET' && entry.path === '/api/agent-studio/runs');
}

const isReturn = row => /^[a-f0-9]{32}$/.test(row?.generation) && typeof row.agent === 'string'
  && Number.isSafeInteger(row.task_id) && row.task_id > 0 && ['blocked', 'interrupted'].includes(row.state)
  && [row.task_title, row.task_status].every(value => value === null || typeof value === 'string')
  && !!when(row.finished_at) && (row.next_attempt_at === null || !!when(row.next_attempt_at));

/** The latest runs of this device's agents that brought no result, the newest first. */
export async function loadMile201Returns(fetchImpl = fetch) {
  const list = await request(signal => fetchImpl('/api/agent-studio/runs?limit=20', {cache: 'no-store', redirect: 'error', signal}));
  if (list?.schema !== 'mile201.agent-run-returns.v1' || !Array.isArray(list.returns) || !list.returns.every(isReturn)) {
    throw new Error('invalid list of returned runs');
  }
  return list.returns;
}

const afterReturn = Object.freeze({
  open: 'Die Aufgabe ist wieder offen. Starte den Agenten, wenn er es noch einmal versuchen soll.',
  in_progress: 'Die Aufgabe ist wieder in Arbeit.',
  blocked: 'Die Aufgabe wartet auf dich. Behebe die Ursache und setze sie dann auf „Offen“.',
  review: 'Inzwischen gibt es ein Ergebnis. Es wartet auf deine Prüfung.',
  done: 'Die Aufgabe ist inzwischen erledigt.',
  cancelled: 'Die Aufgabe wurde abgebrochen.',
});

/** One returned run as lines for `fact`: the agent, what went wrong and what happens next. */
export function describeMile201Return(row) {
  const next = row.next_attempt_at
    ? {text: 'Der Agent versucht es von selbst noch einmal.', note: workspaceCopy('frühestens') + ' ' + when(row.next_attempt_at)}
    : {text: row.task_status === null ? 'Die Aufgabe gibt es nicht mehr.'
      : Object.hasOwn(afterReturn, row.task_status) ? afterReturn[row.task_status] : 'Öffne die Aufgabe und prüfe ihren Stand.'};
  return [
    {label: 'Agent', name: row.agent},
    {label: 'Was war los', text: runReason(row.error_code), note: when(row.finished_at)},
    {label: 'Wie es weitergeht', ...next},
  ];
}
