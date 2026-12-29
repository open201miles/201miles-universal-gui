import {agentAssigneeLabel} from './mile201-agents.mjs';

export const MILE201_PAGE_SIZE = 25;

export const mile201TaskStatuses = Object.freeze({
  open: {label: 'Offen', icon: 'circle-dashed'},
  in_progress: {label: 'In Arbeit', icon: 'clock'},
  blocked: {label: 'Blockiert', icon: 'alert-circle'},
  review: {label: 'In Prüfung', icon: 'clipboard-check'},
  done: {label: 'Erledigt', icon: 'circle-check'},
  cancelled: {label: 'Abgebrochen', icon: 'x'},
});

export const mile201TaskPriorities = Object.freeze({
  low: 'Niedrig',
  normal: 'Normal',
  high: 'Hoch',
  critical: 'Kritisch',
});

const taskFields = ['title', 'description', 'status', 'priority', 'assignee'];

export function readMile201TaskLink(search) {
  const params = new URLSearchParams(search);
  const target = params.get('task') ?? params.get('id') ?? '';
  const id = Number(target);
  const validId = /^\d+$/.test(target) && Number.isSafeInteger(id) && id > 0;
  const page = Number(params.get('page'));
  const status = params.get('status');
  const agent = params.get('assigned_slot') ?? '';
  return {
    create: params.get('new') === '1' || params.get('create') === '1',
    id: validId ? id : null,
    assignee: /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(agent) ? agent : '',
    invalidId: !validId && (params.has('task') || params.has('id')),
    status: Object.hasOwn(mile201TaskStatuses, status) ? status : '',
    page: Number.isSafeInteger(page) && page > 0 && page <= Math.floor(Number.MAX_SAFE_INTEGER / MILE201_PAGE_SIZE) ? page : 1,
  };
}

/** 'run': an agent's run explains the state. 'imported': the state came from mile200 and no agent here worked on it. */
export function mile201TaskOrigin(task) {
  if (task.has_agent_run === true) return ['blocked', 'review'].includes(task.status) ? 'run' : '';
  // Older hosts leave the field out. That means unknown, not "no run".
  return task.has_agent_run === false && task.metadata?.mile200 ? 'imported' : '';
}

export function mile201TaskPageSearch(tasks, input, agentNames = new Map()) {
  const terms = input.trim().toLocaleLowerCase('de-DE').split(/\s+/).filter(Boolean);
  return tasks.filter(task => {
    const text = [task.title, task.description, task.assignee, agentAssigneeLabel(agentNames, task.assignee, task.assignee_kind), String(task.id), '#' + task.id]
      .join(' ').toLocaleLowerCase('de-DE');
    // "system-blueprint-3" is a complete id and must not also find "system-blueprint-31".
    return terms.every(term => /-[0-9]+$/.test(term)
      ? text.split(term).slice(1).some(rest => !/^[0-9]/.test(rest))
      : text.includes(term));
  });
}

export function mile201TaskChanges(previous, draft) {
  const cleaned = {...draft, title: draft.title.trim(), assignee: draft.assignee.trim()};
  const changes = Object.fromEntries(taskFields.filter(field => !previous || previous[field] !== cleaned[field])
    .map(field => [field, cleaned[field]]));
  if (['agent', 'text'].includes(draft.assignee_kind)
    && (previous?.assignee_kind !== draft.assignee_kind || Object.hasOwn(changes, 'assignee'))) {
    changes.assignee = cleaned.assignee;
    changes.assignee_kind = draft.assignee_kind;
  }
  return changes;
}

class Mile201TaskError extends Error {
  constructor(status, uncertain = false) {
    super('mile201 task request failed');
    this.status = status;
    this.uncertain = uncertain;
  }
}

async function taskResponse(response, {write = false} = {}) {
  if (!response.ok) throw new Mile201TaskError(response.status, write && response.status >= 500);
  try {
    const payload = await response.json();
    if (payload?.ok === true) return payload;
  } catch {
    // A write may have reached the server even when its response was lost.
  }
  throw new Mile201TaskError(response.status, write);
}

function isMile201Task(task) {
  return Number.isSafeInteger(task?.id) && task.id > 0
    && Number.isSafeInteger(task.version) && task.version > 0
    && taskFields.every(key => typeof task[key] === 'string')
    && Object.hasOwn(mile201TaskStatuses, task.status)
    && Object.hasOwn(mile201TaskPriorities, task.priority);
}

export function supportsPersonalTasks(endpoints) {
  if (!Array.isArray(endpoints)) return false;
  const one = (method, path) => {
    const found = endpoints.filter(entry => entry?.method === method && entry.path === path);
    return found.length === 1 && found[0].available === true ? found[0] : null;
  };
  const filter = one('GET', '/api/tasks')?.assigned_to_filters;
  const kinds = [one('POST', '/api/tasks'), one('PATCH', '/api/tasks/{id}')];
  return Array.isArray(filter) && filter.includes('user') && kinds.every(row =>
    Array.isArray(row?.assignee_kinds) && ['agent', 'text'].every(kind => row.assignee_kinds.includes(kind)));
}

function personalTask(task) {
  return task?.assignee === 'user' && task.assignee_kind === 'text';
}

export function requirePersonalTask(task, afterWrite = false) {
  if (!personalTask(task)) throw new Mile201TaskError(afterWrite ? 409 : 404, afterWrite);
  return task;
}

export async function listMile201Tasks({status = '', page = 1, signal, personal = false} = {}, fetchImpl = fetch) {
  // The host's total counts only rows in this response. Request one look-ahead row.
  const query = new URLSearchParams({
    limit: String(MILE201_PAGE_SIZE + 1),
    offset: String((page - 1) * MILE201_PAGE_SIZE),
  });
  if (status) query.set('status', status);
  if (personal) query.set('assigned_to', 'user');
  const response = await fetchImpl('/api/tasks?' + query, {cache: 'no-store', redirect: 'error', signal});
  const payload = await taskResponse(response);
  if (!Array.isArray(payload.tasks) || !payload.tasks.every(isMile201Task)) throw new Mile201TaskError(response.status);
  if (personal && !payload.tasks.every(personalTask)) throw new Mile201TaskError(response.status);
  return {tasks: payload.tasks.slice(0, MILE201_PAGE_SIZE), hasMore: payload.tasks.length > MILE201_PAGE_SIZE};
}

export async function getMile201Task(id, fetchImpl = fetch, signal) {
  const response = await fetchImpl('/api/tasks/' + encodeURIComponent(id), {cache: 'no-store', redirect: 'error', signal});
  const {task} = await taskResponse(response);
  if (!isMile201Task(task) || task.id !== id) throw new Mile201TaskError(response.status);
  return task;
}

async function savedTask(response, changes, previous) {
  const {task} = await taskResponse(response, {write: true});
  if (!isMile201Task(task) || (previous && (task.id !== previous.id || task.version <= previous.version))
      || Object.entries(changes).some(([field, value]) => task[field] !== value)) {
    throw new Mile201TaskError(response.status, true);
  }
  return task;
}

export async function createMile201Task(draft, fetchImpl = fetch) {
  const fields = mile201TaskChanges(null, draft);
  const response = await fetchImpl('/api/tasks', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(fields),
    redirect: 'error',
  });
  return savedTask(response, fields);
}

export async function updateMile201Task(task, changes, fetchImpl = fetch, lease) {
  if (!Number.isSafeInteger(task?.version) || task.version < 1) throw new Mile201TaskError(409);
  const response = await fetchImpl('/api/tasks/' + encodeURIComponent(task.id), {
    method: 'PATCH', signal: AbortSignal.timeout(15000),
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({...changes, expected_version: task.version, ...(lease ? {lease} : {})}),
    redirect: 'error',
  });
  return savedTask(response, changes, task);
}

export function mile201TaskErrorMessage(error, action) {
  if (error?.status === 401 || error?.status === 403) return 'Prüfe deine Geräteanmeldung und versuche es erneut.';
  if (error?.status === 404) return 'Diese Aufgabe ist nicht mehr verfügbar.';
  if (error?.status === 409) return 'Die Aufgabe wurde inzwischen geändert. Lade den aktuellen Stand. Dabei wird dein Entwurf verworfen.';
  if (error?.status === 422) return 'Prüfe den Titel und die übrigen Eingaben.';
  if (action === 'create' && (!(error instanceof Mile201TaskError) || error.uncertain)) {
    return 'Die Anlage konnte nicht bestätigt werden. Prüfe die Aufgabenliste vor einer erneuten Anlage.';
  }
  if (action === 'update' && (!(error instanceof Mile201TaskError) || error.uncertain)) {
    return 'Das Speichern konnte nicht bestätigt werden. Lade den aktuellen Stand. Dabei wird dein Entwurf verworfen.';
  }
  return action === 'read' ? 'Die Aufgaben konnten nicht geladen werden.' : 'Die Aufgabe konnte nicht gespeichert werden.';
}

export function mile201TaskNeedsReadback(error) {
  return !(error instanceof Mile201TaskError) || error.uncertain || error.status === 409;
}
