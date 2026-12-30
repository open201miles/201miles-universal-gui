import assert from 'node:assert/strict';
import test from 'node:test';
import {agentAssigneeId, agentAssigneeLabel, loadMile201AgentNames} from '../src/lib/mile201-agents.mjs';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';
import {
  createMile201Task, getMile201Task, listMile201Tasks, mile201TaskChanges, mile201TaskErrorMessage,
  mile201TaskNeedsReadback, mile201TaskPageSearch, readMile201TaskLink, updateMile201Task,
} from '../src/lib/mile201-tasks.mjs';

const defaultDraft = {
  title: 'Prüfung vorbereiten',
  description: 'Bestand prüfen',
  status: 'open',
  priority: 'normal',
  assignee: 'Lena',
};
const fixtureTask = (id, fields = {}) => ({id, version: 1, ...defaultDraft, ...fields});
const ok = (payload, status = 200) => Response.json({ok: true, ...payload}, {status});

test('URL handles a native detail or create link and falls back on invalid filters', () => {
  assert.deepEqual(readMile201TaskLink('?task=32&status=in_progress&page=2'), {
    create: false, id: 32, invalidId: false, status: 'in_progress', page: 2, assignee: '',
  });
  assert.equal(readMile201TaskLink('?new=1').create, true);
  assert.equal(readMile201TaskLink('?create=1').create, true);
  assert.equal(readMile201TaskLink('?id=8').id, 8);
  assert.deepEqual(readMile201TaskLink('?task=32oops&status=__proto__&page=-2'), {
    create: false, id: null, invalidId: true, status: '', page: 1, assignee: '',
  });
});

test('the list uses backend status and offset, and a look-ahead instead of the returned page count', async () => {
  const calls = [];
  const remaining = Array.from({length: 50}, (_, index) => fixtureTask(50 - index, {status: 'blocked'}));
  const service = async (path, options) => {
    const url = new URL(path, 'https://gui.test');
    calls.push(url);
    assert.equal(url.pathname, '/api/tasks');
    assert.equal(url.searchParams.get('status'), 'blocked');
    assert.equal(options.cache, 'no-store');
    const start = Number(url.searchParams.get('offset'));
    const tasks = remaining.slice(start, start + Number(url.searchParams.get('limit')));
    return ok({tasks, total: tasks.length});
  };

  const first = await listMile201Tasks({status: 'blocked'}, service);
  const second = await listMile201Tasks({status: 'blocked', page: 2}, service);
  assert.equal(calls[0].searchParams.get('limit'), '26');
  assert.equal(first.hasMore, true);
  assert.equal(first.tasks.length, 25);
  assert.equal(first.tasks.at(-1).id, 26);
  assert.equal(calls[1].searchParams.get('offset'), '25');
  assert.equal(second.tasks[0].id, 25);
  assert.equal(second.tasks.at(-1).id, 1);
  assert.equal(second.hasMore, false);
});

test('search combines terms across fields without claiming a backend result count', () => {
  const tasks = [fixtureTask(45), fixtureTask(5, {title: 'Papier ablegen'}), fixtureTask(54, {assignee: 'Nina'})];
  assert.deepEqual(mile201TaskPageSearch(tasks, 'pRÜfung #45 lena').map(task => task.id), [45]);
  assert.deepEqual(mile201TaskPageSearch(tasks, 'bestand nina').map(task => task.id), [54]);
  assert.equal(mile201TaskPageSearch(tasks, 'unbekannt').length, 0);
  const agents = ['system-blueprint-31', 'system-blueprint-3'].map((assignee, index) => ({id: index + 1, title: '', description: '', assignee}));
  assert.deepEqual(mile201TaskPageSearch(agents, 'system-blueprint-3').map(task => task.id), [2]);
  assert.equal(mile201TaskPageSearch(agents, 'blueprint').length, 2);
});

test('writes send only native task fields and expected_version, and survive a new detail read', async () => {
  const calls = [];
  let stored;
  const service = async (path, options) => {
    const method = options.method ?? 'GET';
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({path, method, body});
    if (method === 'POST') {
      stored = {id: 1, version: 1, ...body};
      return ok({task: stored}, 201);
    }
    if (method === 'PATCH') {
      const {expected_version, ...changes} = body;
      if (expected_version !== stored.version) return Response.json({detail: 'version mismatch'}, {status: 409});
      stored = {...stored, ...changes, version: stored.version + 1};
    }
    return ok({task: stored});
  };

  const created = await createMile201Task({...defaultDraft, title: '  Rückmeldung hinzufügen  '}, service);
  const changes = mile201TaskChanges(created, {...created, assignee: '', priority: 'high', status: 'in_progress'});
  const edited = await updateMile201Task(created, changes, service);
  const closed = await updateMile201Task(edited, {status: 'done'}, service);
  const reopened = await updateMile201Task(closed, {status: 'open'}, service);
  assert.deepEqual(await getMile201Task(1, service), reopened);
  assert.deepEqual(calls, [
    {path: '/api/tasks', method: 'POST', body: {...defaultDraft, title: 'Rückmeldung hinzufügen'}},
    {path: '/api/tasks/1', method: 'PATCH', body: {assignee: '', priority: 'high', status: 'in_progress', expected_version: 1}},
    {path: '/api/tasks/1', method: 'PATCH', body: {status: 'done', expected_version: 2}},
    {path: '/api/tasks/1', method: 'PATCH', body: {status: 'open', expected_version: 3}},
    {path: '/api/tasks/1', method: 'GET', body: null},
  ]);
});

test('a concurrent update requires readback and does not retry the write', async () => {
  let requests = 0;
  const staleTask = fixtureTask(42, {version: 2});
  await assert.rejects(updateMile201Task(staleTask, {priority: 'critical'}, async () => {
    requests += 1;
    return Response.json({detail: 'version mismatch'}, {status: 409});
  }), error => {
    assert.equal(mile201TaskNeedsReadback(error), true);
    assert.match(mile201TaskErrorMessage(error, 'update'), /inzwischen geändert/);
    return true;
  });
  assert.equal(requests, 1);
  await assert.rejects(updateMile201Task({...staleTask, version: undefined}, {status: 'done'}, () => assert.fail('No unversioned write')));
});

test('a lost or malformed POST response requires confirmation before another create', async () => {
  const responses = [
    () => { throw new TypeError('Network error'); },
    () => new Response('cut off', {status: 201}),
    () => Response.json({detail: 'unavailable'}, {status: 503}),
  ];
  for (const respond of responses) {
    let calls = 0;
    await assert.rejects(createMile201Task(defaultDraft, async () => {
      calls += 1;
      return respond();
    }), error => {
      assert.equal(mile201TaskNeedsReadback(error), true);
      assert.match(mile201TaskErrorMessage(error, 'create'), /Aufgabenliste/);
      return true;
    });
    assert.equal(calls, 1);
  }
  await assert.rejects(createMile201Task(defaultDraft, async () => Response.json({detail: []}, {status: 422})), error => {
    assert.equal(mile201TaskNeedsReadback(error), false);
    return true;
  });
});

test('a successful HTTP status with a mismatched task or unchanged version cannot confirm persistence', async () => {
  await assert.rejects(getMile201Task(8, async () => ok({task: fixtureTask(9)})));
  await assert.rejects(updateMile201Task(fixtureTask(8), {status: 'done'}, async () => ok({
    task: fixtureTask(8, {status: 'done'}),
  })), error => mile201TaskNeedsReadback(error));
});

test('a link from an agent carries its id into the task page', () => {
  assert.equal(readMile201TaskLink('?assigned_slot=system-blueprint-3').assignee, 'system-blueprint-3');
  assert.equal(readMile201TaskLink('').assignee, '');
  assert.equal(readMile201TaskLink('?assigned_slot=%3Cb%3E').assignee, '');
});

const agentList = agents => ({schema: 'bach.core-system-agents.v1', configuration_version: 'v',
  agents: agents.map(([number, name]) => ({id: 'system-blueprint-' + number, blueprint_id: number, blueprint_version: 1, name,
    description: '', profile_version: 1, runtime_verified: true, status: 'ready', running: false, runtime_reason_code: null,
    last_run: null, next_task: null}))});

test('an agent is chosen by name and stored by id', async () => {
  const names = await loadMile201AgentNames(async () => Response.json(agentList([[3, 'Lena'], [31, 'Lena']])));
  assert.deepEqual([...names.keys()].map(id => agentAssigneeLabel(names, id)), ['Lena (Agent 3)', 'Lena (Agent 31)']);
  assert.equal(agentAssigneeId(names, ' Lena (Agent 31) '), 'system-blueprint-31');
  const spaced = await loadMile201AgentNames(async () => Response.json(agentList([[5, ' Lena']])));
  assert.equal(agentAssigneeId(spaced, agentAssigneeLabel(spaced, 'system-blueprint-5')), 'system-blueprint-5');
  // A person can have the name of an agent.
  assert.equal(agentAssigneeId(names, 'Lena'), 'Lena');
  assert.equal(agentAssigneeLabel(names, 'system-blueprint-4'), 'system-blueprint-4');
  assert.equal(mile201TaskPageSearch([{id: 1, title: '', description: '', assignee: 'system-blueprint-3'}], 'lena', names).length, 1);
  for (const failed of [async () => new Response('', {status: 503}), async () => Response.json({}), async () => { throw new TypeError(); }]) {
    assert.equal((await loadMile201AgentNames(failed)).size, 0);
  }
});

test('the task page shows and saves an agent by name', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', endpoints: [{method: 'GET', path: '/api/system/core-agents', available: true}]});
  let task = fixtureTask(8, {assignee: 'system-blueprint-3'});
  let saved;
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: agentList([[3, 'Schreiber'], [4, 'Prüfer']])}));
  await page.route(origin + '/api/tasks**', route => route.fulfill({json: {ok: true, tasks: [task], total: 1}}));
  await page.route(origin + '/api/tasks/8', route => {
    if (route.request().method() === 'PATCH') {
      const {expected_version, ...changes} = route.request().postDataJSON();
      saved = changes;
      task = {...task, ...changes, version: expected_version + 1};
    }
    return route.fulfill({json: {ok: true, task}});
  });
  await page.goto(origin + '/tasks?task=8');
  const input = page.locator('[data-form] [name=assignee]');
  await page.waitForFunction(() => document.querySelector('[data-form] [name=assignee]').value === 'Schreiber (Agent 3)');
  await page.locator('[data-list] [data-assignee]').getByText('Schreiber (Agent 3)', {exact: true}).waitFor({state: 'attached'});
  // Showing the name is not a change of the task.
  assert.equal(await page.locator('[data-save]').isDisabled(), true);
  assert.deepEqual(await page.locator('#mile-task-agents option').evaluateAll(all => all.map(option => option.value)),
    ['Schreiber (Agent 3)', 'Prüfer (Agent 4)']);
  await input.fill('Prüfer (Agent 4)');
  await page.locator('[data-save]').click();
  await page.locator('[data-list] [data-assignee]').getByText('Prüfer (Agent 4)', {exact: true}).waitFor({state: 'attached'});
  assert.deepEqual(saved, {assignee: 'system-blueprint-4'});
  assert.equal(await input.inputValue(), 'Prüfer (Agent 4)');
});


test('typed assignments distinguish people, agents and unresolved legacy matches', async () => {
  const prior = fixtureTask(5, {assignee: 'system-blueprint-3', assignee_kind: 'text'});
  const names = new Map([['system-blueprint-3', 'Elif']]);
  assert.deepEqual(mile201TaskPageSearch([prior], 'Elif', names), []);
  const next = {...prior, assignee_kind: 'agent'};
  assert.deepEqual(mile201TaskChanges(prior, next), {assignee: 'system-blueprint-3', assignee_kind: 'agent'});
  assert.deepEqual(mile201TaskChanges(next, prior), {assignee: 'system-blueprint-3', assignee_kind: 'text'});
  assert.equal(mile201TaskChanges(null, prior).assignee_kind, 'text');
  assert.deepEqual(mile201TaskChanges(prior, {...prior, status: 'done'}), {status: 'done'});
  const unknown = {...prior, assignee: 'Elif', assignee_kind: 'ambiguous'};
  assert.deepEqual(mile201TaskChanges(unknown, {...unknown, status: 'review'}), {status: 'review'});
  assert.deepEqual(mile201TaskChanges(unknown, {...unknown, assignee_kind: 'text'}), {assignee: 'Elif', assignee_kind: 'text'});
});

async function detailFixture(t, {life = false, callback} = {}) {
  const endpoints = [{method: 'GET', path: '/api/tasks', available: true, assigned_to_filters: ['user']},
    ...[['POST', '/api/tasks'], ['PATCH', '/api/tasks/{id}']].map(([method, path]) =>
      ({method, path, available: true, assignee_kinds: ['agent', 'text']}))];
  const page = await open(t, '/help', {host: 'mile201', endpoints, width: 320, height: 730});
  const board = page.locator('[data-mile201-tasks]'), dialog = board.locator('[data-dialog]');
  const fields = dialog.locator('[data-fields]'), status = fields.locator('[name="status"]');
  const records = [fixtureTask(41, {title: 'Prüfauftrag', status: 'review', assignee: 'user', assignee_kind: 'text'}),
    fixtureTask(42, {title: 'Rückfrage', status: 'blocked', assignee: 'user', assignee_kind: 'text'})];
  const writes = [], errors = [];
  const reads = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.route(origin + '/api/tasks**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (path === '/api/tasks' && req.method() === 'GET') return route.fulfill({json: {ok: true, tasks: records, total: 2}});
    const task = records.find(row => path === '/api/tasks/' + row.id);
    if (req.method() !== 'GET') writes.push([req.method(), path]);
    else reads.push(task?.id);
    const reply = callback && await callback({method: req.method(), task, reads});
    return route.fulfill(reply ?? {json: {ok: true, task}});
  });
  if (life) {
    await page.route(origin + '/api/gui/capabilities', route => route.fulfill({json: {
      schema: 'mile201.gui.capabilities.v1', system: {id: 'mile201'}, schema_version: 11, endpoints,
      gui: {integrity_verified: true, release_pin_verified: true, files_verified: 46},
      pages: [{path: '/life', status: 'configured'}],
    }}));
    await page.route(origin + '/api/calendar/**', route => route.fulfill({json: {profiles: [], events: []}}));
  }
  await page.goto(origin + (life ? '/life' : '/tasks'));
  if (life) await page.locator('[data-tab="aufgaben"]').click();
  const pick = id => board.locator('[data-task-link="' + id + '"]').click();
  await board.locator('[data-task-link="41"]').waitFor();
  return {page, dialog, fields, status, board, pick, writes, reads};
}

for (const life of [false, true]) {
  test('existing task never shows the new task default while loading or on a failed read: ' + (life ? 'Life' : 'Tasks'), async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    let release, started;
    const delayed = new Promise(resolve => { release = resolve; });
    const first = new Promise(resolve => { started = resolve; });
    const {page, dialog, fields, status, board, pick, reads, writes} = await detailFixture(t, {life, callback: async ({reads}) => {
      if (reads.length === 1) {
        started();
        await delayed;
        return {status: 503, json: {detail: 'unavailable'}};
      }
      if (reads.length === 2) return {json: {ok: true, task: fixtureTask(72, {title: 'Wrong record'})}};
    }});
    await pick(41);
    await first;
    try {
      await dialog.locator('[data-confirmation]').waitFor();
      assert.equal(await status.isVisible(), false);
      assert.equal(await dialog.locator('[data-save]').isVisible(), false);
      assert.equal(await dialog.locator('[data-close]').isEnabled(), true);
    } finally { release(); }
    const error = dialog.locator('[data-detail-error]'), retry = dialog.locator('[data-reload]');
    for (let i = 1; i <= 2; i++) {
      await error.waitFor();
      assert.equal(reads.length, i);
      assert.equal(await fields.isVisible(), false);
      assert.equal(await dialog.locator('[data-save]').isVisible(), false);
      assert.equal(await retry.isEnabled(), true);
      assert.equal(await fields.locator('[name="title"]').inputValue(), '');
      await retry.click();
    }
    await fields.waitFor();
    assert.equal(await status.inputValue(), 'review');
    assert.equal(await fields.locator('[name="title"]').inputValue(), 'Prüfauftrag');
    assert.equal(await error.isVisible(), false);
    assert.equal(await retry.isVisible(), false);
    assert.deepEqual(reads, [41, 41, 41]);
    await dialog.locator('[data-close]').click();
    await board.locator('[data-new]').click();
    assert.equal(await status.inputValue(), 'open');
    assert.equal(await status.isEnabled(), true);
    assert.equal(await status.isVisible(), true);
    assert.equal(await dialog.locator('[data-save]').isVisible(), true);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    assert.deepEqual(writes, []);
  });
}

test('existing task can be closed and replaced before its delayed detail arrives', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  let release, started;
  const delayed = new Promise(resolve => { release = resolve; });
  const first = new Promise(resolve => { started = resolve; });
  const {page, dialog, fields, status, pick, writes} = await detailFixture(t, {callback: async ({task}) => {
    if (task.id === 41) { started(); await delayed; }
  }});
  await pick(41);
  await first;
  const response = page.waitForResponse(origin + '/api/tasks/41');
  try {
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    await pick(42);
    await page.waitForFunction(() => document.querySelector('[data-fields] [name="status"]')?.value === 'blocked');
  } finally { release(); }
  await (await response).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await status.inputValue(), 'blocked');
  assert.equal(await fields.locator('[name="title"]').inputValue(), 'Rückfrage');
  assert.equal(await fields.isVisible(), true);
  assert.deepEqual(writes, []);
});

test('existing task times out once and leaves an explicit reload instead of unconfirmed fields', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, dialog, fields, status, pick, writes} = await detailFixture(t);
  await page.evaluate(() => {
    const original = window.fetch, timeout = AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout = ms => timeout(ms === 15000 ? 45 : ms);
    window.detailCalls = 0;
    window.fetch = (url, init) => {
      if (String(url) !== '/api/tasks/41' || window.detailCalls++) return original(url, init);
      return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal.reason), {once: true}));
    };
  });
  await pick(41);
  await dialog.locator('[data-detail-error]').waitFor({timeout: 2600});
  assert.equal(await fields.isVisible(), false);
  assert.equal(await page.evaluate(() => window.detailCalls), 1);
  await dialog.locator('[data-reload]').click();
  await fields.waitFor();
  assert.equal(await status.inputValue(), 'review');
  assert.equal(await page.evaluate(() => window.detailCalls), 2);
  assert.deepEqual(writes, []);
});

test('existing task keeps the edited draft after a conflict and a failed reload', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {dialog, fields, pick, writes} = await detailFixture(t, {callback: ({method, reads}) => {
    if (method === 'PATCH') return {status: 409, json: {detail: 'version conflict'}};
    if (reads.length === 2) return {status: 503, json: {detail: 'unavailable'}};
  }});
  await pick(41);
  const title = fields.locator('[name="title"]');
  await title.fill('Entwurf behalten');
  await dialog.locator('[data-save]').click();
  const retry = dialog.locator('[data-reload]');
  await retry.click();
  await dialog.locator('[data-detail-error]').waitFor();
  assert.equal(await title.isVisible(), true);
  assert.equal(await title.inputValue(), 'Entwurf behalten');
  assert.equal(await title.isDisabled(), true);
  assert.equal(await retry.isEnabled(), true);
  assert.deepEqual(writes, [['PATCH', '/api/tasks/41']]);
});
