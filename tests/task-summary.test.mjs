import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TASK_SUMMARY_URL, parseTaskSummary, loadTaskSummary, taskPresentation, taskDetailsHref, MILE201_OPEN_TASKS_URL, MILE201_ACTIVE_TASKS_URL,
} from "../src/lib/task-summary.js";

test("requests a filtered page and displays the total, not its length", async () => {
  const tasks = Array.from({ length: 5 }, (_, id) => ({ id, status: "pending" }));
  const result = await loadTaskSummary(async url => {
    assert.equal(url, TASK_SUMMARY_URL);
    assert.match(url, /status=pending,in_progress&limit=5/);
    return { ok: true, json: async () => ({ success: true, tasks, count: 5, total: 143 }) };
  });
  assert.equal(result.total, 143);
  assert.equal(result.tasks.length, 5);
});

test("terminal and blocked states cannot appear as open tasks", () => {
  const states = ["pending", "open", "in_progress", "progress", "completed", "done",
    "closed", "cancelled", "canceled", "duplicate", "blocked"];
  const result = parseTaskSummary({ tasks: states.map(status => ({ status })), total: 11 });
  assert.deepEqual(result.tasks.map(t => t.status), states.slice(0, 4));
  assert.equal(result.total, null);
});

test("an empty response and an unknown legacy total are distinct", () => {
  assert.deepEqual(parseTaskSummary({ tasks: [], total: 0 }), { tasks: [], total: 0 });
  assert.equal(parseTaskSummary({ tasks: [{ status: "pending" }], count: 1 }).total, null);
  for (const total of [-1, "100", NaN, 0.5]) {
    assert.equal(parseTaskSummary({ tasks: [], total }).total, null);
  }
});

test("HTTP, application, malformed and transport errors reject", async () => {
  await assert.rejects(loadTaskSummary(async () => ({ ok: false, status: 503 })));
  for (const payload of [{ success: false, error: "offline" }, {}, { tasks: {} }, null]) {
    await assert.rejects(loadTaskSummary(async () => ({ ok: true, json: async () => payload })));
  }
  await assert.rejects(loadTaskSummary(async () => { throw new Error("offline"); }));
});

test("canonical assignment wins and delegated/unassigned tasks have fallbacks", () => {
  assert.equal(taskPresentation({ assigned_to: "CODEX", delegated_to: "BACH" }).assignee, "CODEX");
  assert.equal(taskPresentation({ delegated_to: "BACH" }).assignee, "BACH");
  assert.equal(taskPresentation({}).assignee, "Unzugewiesen");
});

test("priority labels and native assignment reflect their API fields", () => {
  for (const priority of ["P1", "1", "high", "hoch", "kritisch", "critical"]) {
    assert.equal(taskPresentation({ priority }).highPriority, true);
  }
  assert.equal(taskPresentation({ priority: "P2" }).priority, "Wichtig");
  assert.equal(taskPresentation({ priority: "P2" }).highPriority, false);
  assert.equal(taskPresentation({}).priority, "Unbekannt");
  assert.equal(taskPresentation({ assignee: "Team A" }).assignee, "Team A");
  assert.equal(taskPresentation({ status: "progress" }).status, "In Arbeit");
});

test("task identifiers stay in one URL parameter when linking to the selected task", () => {
  assert.equal(taskDetailsHref(12), "/tasks?task=12");
  assert.equal(taskDetailsHref("7&new=1#"), "/tasks?task=7%26new%3D1%23");
  assert.equal(taskDetailsHref(null), null);
});

function mile201Responses(status) {
  const routes = new Map([
    [MILE201_OPEN_TASKS_URL, { ok: true, total: 3, tasks: [
      { id: 8, status: "open", updated_at: "2026-12-01T04:30:00Z" },
      { id: 6, status: "open", updated_at: "2026-12-01T01:00:00Z" },
      { id: 5, status: "open", updated_at: "2026-12-01T03:00:00Z" },
    ] }],
    [MILE201_ACTIVE_TASKS_URL, { ok: true, total: 4, tasks: [
      { id: 11, status: "in_progress", updated_at: "2026-12-01T00:00:00Z" },
      { id: 10, status: "in_progress", updated_at: "2026-12-01T02:00:00Z" },
      { id: 9, status: "in_progress", updated_at: "2026-12-01T04:00:00Z" },
      { id: 8, status: "in_progress", updated_at: "2026-12-01T05:00:00Z" },
    ] }],
    ["/api/status", status],
  ]);
  return async url => {
    assert.ok(routes.has(url), "Unexpected native route " + url);
    const payload = routes.get(url);
    return payload ? { ok: true, json: async () => payload } : { ok: false, status: 503 };
  };
}

test("mile201 merges both native pages by update time, avoids duplicates and caps the preview", async () => {
  const status = { ok: true, service: "mile201", counts: { tasks_open: 50 } };
  const result = await loadTaskSummary(mile201Responses(status), "mile201");
  assert.deepEqual(result.tasks.map(task => task.id), [8, 9, 5, 10, 6]);
  assert.equal(result.tasks[0].status, "in_progress");
  assert.equal(result.total, 50);
});

test("mile201 ignores page totals when the optional status is absent or disagrees with the list", async () => {
  const staleStatus = { ok: true, service: "mile201", counts: { tasks_open: 0 } };
  for (const status of [null, staleStatus]) {
    const result = await loadTaskSummary(mile201Responses(status), "mile201");
    assert.equal(result.tasks.length, 5);
    assert.equal(result.total, null);
  }
});

test("mile201 rejects an unavailable or unfiltered status page", async () => {
  const respond = mile201Responses(null);
  await assert.rejects(loadTaskSummary(async url => url === MILE201_OPEN_TASKS_URL
    ? { ok: false, status: 503 } : respond(url), "mile201"));
  await assert.rejects(loadTaskSummary(async url => url === MILE201_OPEN_TASKS_URL
    ? { ok: true, json: async () => ({ ok: true, tasks: [{ id: 1, status: "closed" }] }) }
    : respond(url), "mile201"));
});

test('dashboard cancellation is bound to the exact summary requests on both hosts', async () => {
  for (const host of ['mile201', 'shared']) {
    const {signal} = new AbortController();
    const seen = new Map();
    const read = async (url, opts) => {
      seen.set(url, opts?.signal);
      return Response.json({ok: true, success: true, tasks: []});
    };
    await loadTaskSummary(read, host, signal);
    const paths = host === 'shared' ? [TASK_SUMMARY_URL] : [MILE201_OPEN_TASKS_URL, MILE201_ACTIVE_TASKS_URL, '/api/status'];
    assert.deepEqual([...seen.keys()], paths);
    assert.ok([...seen.values()].every(item => item === signal));
  }
});
