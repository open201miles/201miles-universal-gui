import assert from 'node:assert/strict';
import test from 'node:test';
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
