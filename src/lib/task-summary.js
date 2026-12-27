const TASK_LIMIT = 5;
export const TASK_SUMMARY_URL = "/api/tasks?status=pending,in_progress&limit=5";
export const MILE201_OPEN_TASKS_URL = "/api/tasks?status=open&limit=5";
export const MILE201_ACTIVE_TASKS_URL = "/api/tasks?status=in_progress&limit=5";

const OPEN_STATUSES = new Set(["pending", "open", "in_progress", "progress"]);
const PRIORITY_LABELS = new Map([
  ["P1", "Kritisch"], ["1", "Kritisch"], ["CRITICAL", "Kritisch"], ["KRITISCH", "Kritisch"],
  ["HIGH", "Hoch"], ["HOCH", "Hoch"],
  ["P2", "Wichtig"], ["2", "Wichtig"],
  ["P3", "Normal"], ["3", "Normal"], ["NORMAL", "Normal"],
  ["P4", "Niedrig"], ["4", "Niedrig"], ["LOW", "Niedrig"], ["NIEDRIG", "Niedrig"],
]);

export function parseTaskSummary(payload) {
  if (!payload || payload.success === false || !Array.isArray(payload.tasks)) {
    throw new Error("Invalid task summary response");
  }
  const tasks = payload.tasks.filter(task => task && OPEN_STATUSES.has(
    String(task.status).toLowerCase(),
  ));
  // Older APIs lack total. A partial page or an unfiltered response cannot supply it.
  const total = tasks.length === payload.tasks.length &&
    Number.isSafeInteger(payload.total) && payload.total >= tasks.length
      ? payload.total : null;
  return { tasks: tasks.slice(0, TASK_LIMIT), total };
}

async function taskPayload(response) {
  if (!response.ok) throw new Error("Tasks HTTP " + response.status);
  return response.json();
}

function mile201TaskPage(payload, status) {
  if (payload?.ok !== true || !Array.isArray(payload.tasks) ||
      !payload.tasks.every(task => task?.status === status && Number.isSafeInteger(task.id) && task.id > 0)) {
    throw new Error("Invalid mile201 task page");
  }
  return payload.tasks;
}

function taskUpdateTime(task) {
  const updateTime = Date.parse(task.updated_at);
  return Number.isFinite(updateTime) ? updateTime : -Infinity;
}

async function loadMile201TaskTotal(fetchImpl, signal) {
  try {
    const status = await taskPayload(await fetchImpl("/api/status", {signal}));
    const total = status?.counts?.tasks_open;
    return status?.ok === true && status.service === "mile201" &&
      Number.isSafeInteger(total) && total >= 0 ? total : null;
  } catch {
    return null;
  }
}

export async function loadTaskSummary(fetchImpl = fetch, host = "shared", signal = undefined) {
  if (host !== "mile201") return parseTaskSummary(await taskPayload(await fetchImpl(TASK_SUMMARY_URL, {signal})));

  const [open, inProgress, total] = await Promise.all([
    fetchImpl(MILE201_OPEN_TASKS_URL, {signal}).then(taskPayload),
    fetchImpl(MILE201_ACTIVE_TASKS_URL, {signal}).then(taskPayload),
    loadMile201TaskTotal(fetchImpl, signal),
  ]);
  const ordered = [
    ...mile201TaskPage(open, "open"),
    ...mile201TaskPage(inProgress, "in_progress"),
  ].sort((a, b) => taskUpdateTime(b) - taskUpdateTime(a) || b.id - a.id);
  // A task moving between statuses during the requests can appear on both pages.
  const ids = new Set();
  const tasks = ordered.filter(task => {
    if (ids.has(task.id)) return false;
    ids.add(task.id);
    return true;
  }).slice(0, TASK_LIMIT);
  return { tasks, total: total !== null && total >= tasks.length ? total : null };
}

export function taskPresentation(task) {
  const priority = PRIORITY_LABELS.get(String(task.priority).trim().toUpperCase()) || "Unbekannt";
  const status = String(task.status).toLowerCase();
  return {
    assignee: task.assigned_to || task.assignee || task.delegated_to || "Unzugewiesen",
    highPriority: priority === "Kritisch" || priority === "Hoch",
    priority,
    status: status === "in_progress" || status === "progress" ? "In Arbeit" : "Offen",
  };
}

export function taskDetailsHref(id) {
  const value = typeof id === "number" || typeof id === "string" ? String(id).trim() : "";
  return value ? "/tasks?task=" + encodeURIComponent(value) : null;
}
