import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {scan} from '../scripts/page-reads-scan.mjs';
import {BINDINGS} from '../scripts/page-reads-bindings.mjs';

// Every API call the pages make must exist in the backend route snapshot (tests/fixtures/backend-routes.v1.json, written by
// BACH tools/export_gui_route_snapshot.py). B-02: /chat posted to /api/chat/send, a route the backend never had.
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const snapshot = JSON.parse(readFileSync(resolve(root, 'tests/fixtures/backend-routes.v1.json'), 'utf8'));
const routes = new Set(snapshot.routes);
const native = JSON.parse(readFileSync(resolve(root, 'tests/fixtures/mile201-routes.v1.json'), 'utf8'));
const nativeRoutes = new Set([...native.routes, ...native.local_contract_additions]);
// A native handler never satisfies a missing call in a shared-only page.
const nativeCallers = new Map([
  ['src/lib/chat-handoffs.mjs', new Set(['POST /api/chat-control/handoffs', 'GET /api/agent-studio/blueprints/{}/runs/{}'])],
  ['src/scripts/blueprint-studio.mjs', new Set(['POST /api/agent-studio/route-preview'])],
  ['src/pages/life.astro', new Set(['POST /api/calendar/events/{}/complete', 'POST /api/calendar/events/{}/reopen',
    'GET /api/agenda', 'GET /api/agenda/export'])],
  ['src/lib/life-native.mjs', new Set(['GET /api/life/finance', 'GET /api/life/overview'])],
  ['src/scripts/kontakte-page.mjs', new Set(['GET /api/personal/contacts'])],
  ['src/scripts/financial-page.mjs', new Set(['GET /api/personal/finance', 'GET /api/personal/subscriptions'])],
  ['src/scripts/steuer-page.mjs', new Set(['GET /api/personal/tax'])],
  ['src/lib/public-skills.mjs', new Set(['GET /api/modules/skill-catalog'])],
  ['src/lib/routine-export.mjs', new Set(['GET /api/routines/export'])],
  ['src/lib/routine-notice.mjs', new Set(['GET /api/routines/notice', 'POST /api/routines/notice'])],
  ['src/lib/connection-check.mjs', new Set(['GET /api/connections/check', 'POST /api/connections/read-status'])],
  ['src/lib/personal-counts.mjs', new Set(['GET /api/personal/counts'])],
  ['src/components/NativeAgentSlots.astro', new Set(['GET /api/slots'])],
  ['src/lib/mile201-schedules.mjs', new Set(['GET /api/scheduler/status'])],
  ['src/components/WorkspaceModules.astro', new Set(['GET /api/modules', 'POST /api/modules/refresh',
    'GET /api/modules/catalog', 'POST /api/modules/install/preview', 'POST /api/modules/install/apply',
    'POST /api/modules/remove/preview', 'POST /api/modules/remove/apply'])],
  ['src/lib/agent-permissions.mjs', new Set(['POST /api/agents/{}/memory-mode', 'GET /api/agent-studio/blueprints/{}/runs/{}'])],
  ['src/lib/agent-memory.mjs', new Set(['GET /api/agents/{}/memory',
    'POST /api/agents/{}/memory', 'DELETE /api/agents/{}/memory/{}'])],
  ['src/lib/mile201-agents.mjs', new Set(['POST /api/agent-studio/blueprints/{}/runs/{}/stop'])],
  ['src/lib/mile201-runs.mjs', new Set(['GET /api/agent-studio/runs'])],
  ['src/lib/agent-profile.mjs', new Set(['POST /api/agents/{}/display-name',
    'GET /api/agents/{}/skill-actions', 'POST /api/agents/{}/skill-actions', 'POST /api/agents/{}/skill-actions/offer'])],
  ['src/lib/chat-provider.mjs', new Set(['GET /api/chat-provider', 'PUT /api/chat-provider', 'DELETE /api/chat-provider'])],
  ['src/lib/mile201-task-leases.mjs', new Set(['GET /api/tasks', 'POST /api/tasks/{}/lease', 'POST /api/tasks/{}/lease/renew', 'POST /api/tasks/{}/lease/release'])],
  ['src/lib/mile201-tasks.mjs', new Set(['GET /api/tasks', 'POST /api/tasks', 'GET /api/tasks/{}', 'PATCH /api/tasks/{}'])],
]);
function hasNativeRoute(key, file) {
  return nativeCallers.get(file)?.has(key) === true && nativeRoutes.has(key);
}
// Optional task-scoped Ocean consumer route for reading confirmed BACH lease acquisitions.
// Direct BACH uses the snapshot's /api/agent-history/tasks/{}/lease-events route.
const OCEAN_ROUTES = new Set(['GET /api/tasks/{}/lease-events']);

// Findings that predate PB-2: calls without a backend route (or composed paths the scanner cannot resolve).
// Each one is a bug or an optional feature of its own; the list may only shrink (a fixed entry must be removed).
const KNOWN_MISSING = new Map([
  ['POST /api/fackel', 'Legacy actions on running, missing shared adapter'],
  ['POST /api/slots', 'Legacy actions on running, missing shared adapter'],
  ['GET /api/agent-triggers', 'agent-triggers.mjs: Backend-Pfad fehlt (Befund)'],
  ['POST /api/system/workers/{}/{}', 'running.astro: Aktionspfad zusammengesetzt, vom Scanner nicht aufgelöst'],
  ['GET {}', 'zusammengesetzter Pfad ohne /api/-Kopf (blueprint-studio, daemon-chains): Scanner löst ihn nicht auf'],
  ['PUT {}', 'daemon-chains: wie oben'], ['PUT {}/toggle', 'daemon-chains: wie oben'], ['DELETE {}', 'daemon-chains: wie oben'],
  ['POST {}/run', 'daemon-chains: wie oben'], ['GET {}/runs', 'daemon-chains: wie oben'],
  ['null /api/agent-triggers', 'agent-triggers.mjs: Methode vom Scanner nicht bestimmt'], ['null {}', 'agent-triggers.mjs: wie oben'],
]);

function calls() {
  const found = scan(root);
  return [...found.calls.layout, ...Object.values(found.calls.pages).flat()]
    // A native consumer's computed path stands for exactly the alternatives bound in page-reads-bindings.mjs.
    // The binding must fit the detected method; page-reads-check.mjs guards stale and unused bindings.
    .flatMap(c => (nativeCallers.has(c.file) && BINDINGS[c.id]?.every(key => key.startsWith(`${c.method} `))
      ? BINDINGS[c.id] : [`${c.method} ${c.pattern}`])
      .map(key => ({key, file: c.file, line: c.line})));
}

test('every API call in the pages exists in the relevant backend route snapshot', () => {
  const missing = calls().filter(({key, file}) => !routes.has(key) && !OCEAN_ROUTES.has(key)
    && !hasNativeRoute(key, file) && !KNOWN_MISSING.has(key))
    .map(({key, file, line}) => `${key} (${file}:${line})`);
  assert.deepEqual([...new Set(missing)], []);
});

test('native endpoints are bound to their consumers and do not mask shared route errors', () => {
  for (const [file, keys] of nativeCallers) {
    for (const key of keys) assert.equal(hasNativeRoute(key, file), true, key);
  }
  assert.equal(hasNativeRoute('PATCH /api/tasks/{}', 'src/pages/tasks.astro'), false);
  assert.equal(hasNativeRoute('DELETE /api/tasks/{}', 'src/lib/mile201-tasks.mjs'), false);
  assert.equal(hasNativeRoute('GET /api/life/finance', 'src/pages/life.astro'), false);
  assert.equal(hasNativeRoute('POST /api/life/finance', 'src/lib/life-native.mjs'), false);
  assert.equal(hasNativeRoute('GET /api/modules/skill-catalog', 'src/lib/public-skills.mjs'), true);
  assert.equal(hasNativeRoute('GET /api/connections/read-status', 'src/lib/connection-check.mjs'), false);
  assert.equal(hasNativeRoute('GET /api/routines/notice', 'src/lib/routines.mjs'), false);
  assert.equal(hasNativeRoute('DELETE /api/routines/notice', 'src/lib/routine-notice.mjs'), false);
  assert.equal(hasNativeRoute('POST /api/connections/read-status', 'src/lib/connection-check.mjs'), true);
  assert.equal(hasNativeRoute('POST /api/modules/skill-catalog', 'src/lib/public-skills.mjs'), false);
  assert.equal(hasNativeRoute('GET /api/modules/skill-catalog', 'src/components/WorkspaceModules.astro'), false);
  assert.equal(hasNativeRoute('POST /api/chat-control/handoffs', 'src/lib/chat-handoffs.mjs'), true);
  assert.equal(hasNativeRoute('GET /api/chat-control/handoffs', 'src/lib/chat-handoffs.mjs'), false);
  assert.equal(hasNativeRoute('POST /api/chat-control/handoffs', 'src/scripts/chat-page.mjs'), false);
  assert.equal(nativeRoutes.has('GET /api/chat-control/history'), true);
  assert.equal(nativeRoutes.has('POST /api/chat/send'), false);
});

test('the known-missing list holds no entry that is fixed or no longer called', () => {
  const seen = new Set(calls().map(({key}) => key));
  const stale = [...KNOWN_MISSING.keys()].filter(key => !seen.has(key) || routes.has(key));
  assert.deepEqual(stale, []);
});

test('negative control: the invented chat route is not in the snapshot, the real one is', () => {
  assert.equal(routes.has('POST /api/chat/send'), false);
  assert.equal(routes.has('POST /api/chat-control/chat'), true);
});
