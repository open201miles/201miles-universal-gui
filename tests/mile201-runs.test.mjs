// Living shows every agent and run of the host. The task page links to them and names imported tasks.
import assert from 'node:assert/strict';
import test from 'node:test';
import {describeMile201Run, hostListsRuns, loadMile201Runs, mergeMile201Runs} from '../src/lib/mile201-runs.mjs';
import {mile201TaskOrigin} from '../src/lib/mile201-tasks.mjs';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const id = number => number.toString(16).padStart(32, '0');
const run = (number, changes = {}) => ({
  run: id(number), agent_id: 'system-blueprint-3', agent_name: 'Protokollhilfe', own: false, task_id: 8, task_title: 'Notizen ordnen',
  task_status: 'blocked', state: 'blocked', reason_code: 'agent_run_timeout', started_at: '2026-12-20T04:00:00.120000+00:00',
  ended_at: '2026-12-20T04:05:00+00:00', attempt: 1, next_attempt_at: null, ...changes,
});
const agent = (changes = {}) => ({agent_id: 'system-blueprint-3', agent_name: 'Protokollhilfe', status: 'ready', reason_code: null,
  auto_work: false, own: false, ...changes});
const body = (runs, changes = {}) => ({schema: 'mile201.agent-runs.v1', agents: [agent()], runs, has_more: false, ...changes});
const answer = (value, status = 200) => async () => new Response(JSON.stringify(value), {status});

test('a list of runs that breaks the contract is refused', async () => {
  const load = (runs, changes) => loadMile201Runs({}, answer(body(runs, changes)));
  assert.deepEqual(await load([run(1)]), {agents: [agent()], runs: [run(1)], hasMore: false});
  assert.equal((await load([run(1, {task_title: null, task_status: null})])).runs.length, 1);
  assert.equal((await load([run(1, {state: 'running', ended_at: null, reason_code: null})], {agents: [agent({status: 'running'})]})).runs.length, 1);
  for (const broken of [{state: 'lost'}, {agent_name: null}, {own: 'yes'}, {task_id: '8'}, {ended_at: null}, {next_attempt_at: 'bald'}]) {
    await assert.rejects(load([run(1, broken)]), JSON.stringify(broken));
  }
  await assert.rejects(load([], {schema: 'mile201.agent-run-returns.v1'}));
  await assert.rejects(load([], {agents: [agent({status: 'gone'})]}));
  await assert.rejects(loadMile201Runs({}, answer({detail: 'x'}, 401)), {status: 401});
});

test('one task uses a server cursor even behind 501 unrelated runs', async () => {
  const urls = [];
  const rows = [...Array.from({length: 501}, (_, i) => run(503-i, {task_id: 1})), run(2), run(1)];
  const host = async url => {
    urls.push(url);
    const query = new URL(url, origin).searchParams;
    const start = rows.findIndex(row => row.run === query.get('before')) + 1;
    const matches = rows.slice(start).filter(row => row.task_id === Number(query.get('task_id')));
    return answer(body(matches.slice(0, 1), {has_more: matches.length > 1}))();
  };
  const first = await loadMile201Runs({taskId: 8, limit: 1}, host);
  assert.deepEqual(first.runs, [run(2)]);
  assert.equal(first.hasMore, true);
  const last = await loadMile201Runs({taskId: 8, limit: 1, before: first.runs[0].run}, host);
  assert.deepEqual(last.runs, [run(1)]);
  assert.equal(last.hasMore, false);
  assert.equal(urls.length, 2);
  await assert.rejects(loadMile201Runs({taskId: 8}, answer(body([run(2), run(1, {task_id: 1})]))));
  await assert.rejects(loadMile201Runs({taskId: 8, before: id(2)}, answer(body([run(2)]))));
  await assert.rejects(loadMile201Runs({taskId: 8}, answer(body([], {has_more: true}))));
});

test('a refresh keeps older runs only if they follow the fresh page without a gap', () => {
  const list = (numbers, hasMore) => ({agents: [], runs: numbers.map(number => run(number)), hasMore});
  const numbers = merged => merged.runs.map(row => Number.parseInt(row.run, 16));
  const shown = list([5, 4, 3, 2], false);
  assert.deepEqual(numbers(mergeMile201Runs(shown, list([6, 5], true))), [6, 5, 4, 3, 2]);
  assert.equal(mergeMile201Runs(shown, list([6, 5], true)).hasMore, false);
  assert.deepEqual(numbers(mergeMile201Runs(shown, list([9, 8], true))), [9, 8]);
  assert.deepEqual(numbers(mergeMile201Runs(null, list([1], false))), [1]);
  assert.deepEqual(numbers(mergeMile201Runs(shown, list([], false))), []);
});

test('a run says who controls the agent, what went wrong and what happens next', () => {
  const rows = changes => Object.fromEntries(describeMile201Run(run(1, changes)).rows.map(row => [row.label, row]));
  assert.match(rows({}).Agent.note, /anderen Gerät/);
  assert.equal(rows({own: true}).Agent.note, '');
  assert.match(rows({})['Was war los'].text, /nicht rechtzeitig geantwortet/);
  assert.match(rows({reason_code: 'toString'})['Was war los'].text, /internen Fehler/);
  const next = changes => rows(changes)['Wie es weitergeht'];
  assert.match(next({}).text, /Behebe die Ursache.*„Offen“/);
  assert.match(next({task_status: 'open', next_attempt_at: '2026-12-20T04:06:00+00:00'}).note, /^frühestens \S/);
  assert.match(next({task_status: 'open', own: true}).text, /Starte den Agenten/);
  assert.match(next({task_status: 'open'}).text, /nur auf dem Gerät/);
  assert.match(next({task_status: null, task_title: null}).text, /gibt es nicht mehr/);
  const label = changes => describeMile201Run(run(1, changes)).state.label;
  assert.equal(label({state: 'completed', task_status: 'review'}), 'Fertig, wartet auf Prüfung');
  assert.equal(label({state: 'completed', task_status: 'done'}), 'Fertig');
  assert.equal(label({state: 'interrupted'}), 'Nicht fertig');
  assert.equal(next({state: 'running', ended_at: null}), undefined);
});

test('a task names its run or its import, and an older host leaves it open', () => {
  const imported = {mile200: {id: 4}};
  assert.equal(mile201TaskOrigin({status: 'review', has_agent_run: true, metadata: imported}), 'run');
  assert.equal(mile201TaskOrigin({status: 'open', has_agent_run: true}), '');
  assert.equal(mile201TaskOrigin({status: 'blocked', has_agent_run: false, metadata: imported}), 'imported');
  assert.equal(mile201TaskOrigin({status: 'blocked', has_agent_run: false, metadata: {}}), '');
  assert.equal(mile201TaskOrigin({status: 'blocked', metadata: imported}), '');
});

test('only a host that names the list of runs is asked for it', () => {
  const host = path => ({endpoints: [{method: 'GET', path}]});
  assert.equal(hostListsRuns(host('/api/agent-studio/runs')), true);
  assert.equal(hostListsRuns(host('/api/agent-studio/blueprints/{id}/runs/{run}')), false);
  assert.equal(hostListsRuns(null), false);
});

async function visit(t, path, data, paths = ['/api/system/core-agents', '/api/agent-studio/runs']) {
  const page = await open(t, '/help', {host: 'mile201', endpoints: paths.map(path => ({method: 'GET', path, available: true}))});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  data.asked = [];
  await page.route(origin + '/api/tasks**', route => route.fulfill({json: {ok: true, tasks: data.tasks ?? []}}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: []}}));
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {
    schema: 'bach.core-system-agents.v1', agents: [], configuration_version: 'v'}}));
  await page.route(origin + '/api/agent-studio/runs?**', route => {
    const before = new URL(route.request().url()).searchParams.get('before');
    data.asked.push(before);
    return data.denied ? route.fulfill({status: 401, json: {detail: 'x'}}) : route.fulfill({json: before ? data.older : data.latest});
  });
  await page.goto(origin + path);
  return {page, runs: page.locator('[data-host-runs]')};
}

test('Living shows agents of other devices without controls, and all runs', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const data = {
    latest: body([run(9, {agent_name: 'Fertig', task_title: 'Offen'}), run(8, {own: true, agent_id: 'system-blueprint-4', agent_name: 'Eigener'})],
      {has_more: true, agents: [agent({agent_name: 'Fertig'}), agent({agent_id: 'system-blueprint-4', agent_name: 'Eigener', own: true})]}),
    older: body([run(7, {task_title: null, task_status: null})]),
  };
  const {page, runs} = await visit(t, '/agenten/running', data);
  await runs.locator('[data-runs-list] li').first().waitFor();
  assert.deepEqual(await runs.locator('[data-runs-agents] h3').allTextContents(), ['Fertig']);
  assert.equal(await runs.locator('[data-runs-agents]').getByRole('button').count(), 0);
  assert.equal(await runs.locator('[data-runs-list] li').count(), 2);
  assert.equal(await runs.getByText('Wird von einem anderen Gerät gesteuert').count(), 1);

  await runs.getByRole('button', {name: 'Ältere Läufe laden'}).click();
  await runs.getByRole('heading', {name: 'Aufgabe 8'}).waitFor();
  assert.equal(await runs.locator('[data-runs-list] li').count(), 3);
  assert.equal(data.asked.at(-1), id(8));
  assert.equal(await runs.locator('[data-runs-more]').isVisible(), false);

  // Names stay as people wrote them, also when they equal a text of the interface.
  await page.locator('#lang-switcher').selectOption('en');
  await runs.getByText('What went wrong').first().waitFor();
  assert.equal(await runs.locator('[data-runs-list] h3').first().textContent(), 'Offen');
  assert.deepEqual(await runs.locator('[data-runs-agents] h3').allTextContents(), ['Fertig']);
  await page.setViewportSize({width: 320, height: 640});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  data.denied = true;
  await page.locator('[data-agents-refresh]').click();
  await runs.locator('[data-runs-list] li').first().waitFor({state: 'detached'});
  assert.equal(await runs.locator('[data-runs-agents] li').count(), 0);
  assert.notEqual(await runs.locator('[data-runs-status]').textContent(), '');
});

test('a host without the list of runs is not asked and the page says so', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const data = {};
  const {runs} = await visit(t, '/agenten/running', data, ['/api/system/core-agents']);
  await runs.getByText('Dieser Host zeigt nur die Läufe deiner eigenen Agenten.').waitFor();
  assert.deepEqual(data.asked, []);
});

test('an invalid task link never falls back to the unfiltered list', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const data = {};
  const {runs} = await visit(t, '/agenten/running?task=0', data);
  await runs.getByText('Ungültiger Aufgabenlink.').waitFor();
  assert.deepEqual(data.asked, []);
});

test('a returned task leads to its run, and an imported one says where it came from', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const task = (number, changes) => ({id: number, version: 1, title: 'Titel ' + number, description: '', status: 'blocked',
    priority: 'normal', assignee: '', metadata: {}, ...changes});
  const data = {latest: activeList([waitingRun(8)], {has_more: true}),
    older: activeList([run(7, {task_title: 'Früher'})]), tasks: [
    task(8, {has_agent_run: true}), task(7, {has_agent_run: false, metadata: {mile200: {id: 7}}}), task(6, {})]};
  const {page, runs} = await visit(t, '/tasks', data);
  await page.locator('[data-list] .mile-task-origin').first().waitFor();
  assert.deepEqual(await page.locator('[data-list] .mile-task-origin').allTextContents(),
    ['Lauf des Agenten ansehen', 'Aus dem alten System übernommen']);
  await page.clock.install();
  await page.getByRole('link', {name: 'Lauf des Agenten ansehen'}).click();
  await runs.getByRole('heading', {name: 'Läufe zu Aufgabe 8'}).waitFor();
  await runs.locator('[data-runs-list] li').first().waitFor();
  assert.deepEqual(await runs.locator('[data-runs-list] h3').allTextContents(), ['Notizen ordnen']);
  await page.waitForFunction(() => document.activeElement?.id === 'mile201-runs-title');
  await runs.getByRole('button', {name: 'Ältere Läufe laden'}).click();
  await runs.getByRole('heading', {name: 'Früher'}).waitFor();
  assert.equal(data.asked.at(-1), id(8));
  data.latest = body([run(9, {task_title: 'Heute'}), run(8)], {has_more: true});
  await page.clock.fastForward(10_001);
  await runs.getByRole('heading', {name: 'Heute'}).waitFor();
  assert.deepEqual(await runs.locator('[data-runs-list] h3').allTextContents(), ['Heute', 'Notizen ordnen', 'Früher']);
  assert.equal(await runs.locator('[data-runs-more]').isVisible(), false);
  data.latest = body([run(10, {task_id: 1})]);
  await page.evaluate(() => window.dispatchEvent(new Event('mile201-agents-changed')));
  await runs.locator('[data-runs-list] li').first().waitFor({state: 'detached'});
  assert.ok(await runs.locator('[data-runs-status]').isVisible());
});

const assignment = {
  source_ref: 'skill:pingpong:pingpong', source_revision: 'c'.repeat(40), reason: 'intent',
  backend: 'lmstudio', model: 'review-local', controller: 'agents-heart', selector: 'clutch',
  id: '9250f5a1-d4b6-4593-b531-dc39c28259e8',
};

test('a run shows only complete role assignments belonging to this device', () => {
  const view = (overrides = {}, own = true) => describeMile201Run(run(9, {own, role_assignment: {...assignment, ...overrides}}));
  const rendered = JSON.stringify(view());
  for (const word of ['skill:pingpong:pingpong', 'cccccccccccc', 'review-local', 'LM Studio', 'agents-heart', 'clutch']) {
    assert.ok(rendered.includes(word), word);
  }
  assert.ok(!rendered.includes(assignment.id));
  const local = JSON.stringify(view({controller: 'host', selector: 'host', backend: 'ollama', reason: 'fixed_role'}));
  assert.match(local, /Ollama/);
  assert.doesNotMatch(local, /agents-heart|clutch/);
  assert.doesNotMatch(JSON.stringify(view({}, false)), /pingpong|review-local|clutch/);
  for (const broken of [{model: null}, {model: 'wrong\nmodel'}, {model: ' '}, {id: 5}, {source_ref: '../data'},
    {source_revision: 'a'}, {backend: 'other'}, {selector: 'host'}, {reason: 'toString'}, {more: 'private'}]) {
    assert.doesNotMatch(JSON.stringify(view(broken)), /pingpong|review-local|clutch/);
  }
});

test('the runs page displays a verified role as text without exposing the other device', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const data = {latest: body([
    run(9, {own: true, role_assignment: {...assignment, model: '<b>local</b>', source_ref: 'q'.repeat(230)}}),
    run(8, {role_assignment: {...assignment, model: 'foreign-model'}}),
  ])};
  const {page, runs} = await visit(t, '/agenten/running', data);
  await page.setViewportSize({width: 360, height: 800});
  const list = runs.locator('[data-runs-list]');
  await list.locator('li').first().waitFor();
  assert.match(await list.innerText(), /<b>local<\/b>/);
  assert.equal(await list.locator('b').count(), 0);
  assert.doesNotMatch(await list.innerText(), /foreign-model/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
});

test('equal names keep the stable number in the host list and in the history after removal', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const same = {agent_name: 'Elif', own: false};
  const fresh = {...same, agent_id: 'system-blueprint-41'};
  const data = {latest: body([run(5, fresh), run(4, same)], {agents: [agent(fresh)]})};
  const {runs} = await visit(t, '/agenten/running', data);
  const items = runs.locator('[data-runs-list] li');
  await items.first().waitFor();
  assert.equal(await items.count(), 2);
  assert.match(await runs.locator('[data-runs-agents]').innerText(), /Elif[\s\S]*Agent 41\b/);
  assert.match(await items.nth(0).innerText(), /Elif[\s\S]*Agent 41\b/);
  assert.match(await items.nth(1).innerText(), /Elif[\s\S]*Agent 3\b/);
  assert.doesNotMatch(await items.nth(1).innerText(), /Agent 41\b/);
  assert.equal(await items.getByRole('button').count(), 0);
});

test('same name and minute cannot collapse two agent identities', () => {
  const who = n => describeMile201Run(run(n, {agent_id: 'system-blueprint-' + n, agent_name: 'Elif'})).rows[0];
  assert.equal(who(3).name, 'Elif (Agent 3)');
  assert.equal(who(41).name, 'Elif (Agent 41)');
});

test('model handoff updates the same run in history and ignores stale or unrecognized phases', async () => {
  const active = phase => run(1, {state: 'running', ended_at: null, reason_code: null, model_phase: phase});
  const first = await loadMile201Runs({}, answer(activeList([active('waiting')])));
  assert.equal(describeMile201Run(first.runs[0]).state.label, 'Wartet auf Modell');
  const after = mergeMile201Runs(first, await loadMile201Runs({}, answer(activeList([active('resumed')]))));
  assert.equal(after.runs.length, 1);
  assert.equal(after.runs[0].run, first.runs[0].run);
  assert.equal(describeMile201Run(after.runs[0]).state.label, 'Wieder aufgenommen');
  assert.equal(describeMile201Run(active('unrecognized')).state.label, 'Arbeitet gerade');
  assert.equal(describeMile201Run(run(1, {model_phase: 'resumed'})).state.label, 'Gescheitert');
});

const waitingRun = (n, changes) => run(n, {state: 'running', task_status: 'in_progress', reason_code: null,
  ended_at: null, model_phase: 'waiting', ...changes});
const activeList = (runs, fields) => body(runs, {agents: [agent({status: 'running'})], ...fields});

test('phase evidence needs a confirmed response and one consistent active run', async () => {
  const wait = waitingRun(8), resume = waitingRun(7, {model_phase: 'resumed'});
  const load = list => loadMile201Runs({}, answer(list));
  for (const fields of [{ok: false}, {success: false}, {success: 'true'}]) {
    await assert.rejects(load(activeList([wait], fields)));
    await assert.rejects(load(activeList([{...wait, ...fields}])));
  }
  for (const invalid of [[wait, resume], [resume, wait], [wait, wait], [run(8), run(8)]]) {
    await assert.rejects(load(activeList(invalid)));
  }
  for (const fields of [{reason_code: 'agent_run_timeout'}, {terminal: true}, {error_code: 'agent_run_stopped'},
    {finished_at: wait.started_at}, {next_attempt_at: wait.started_at}]) {
    await assert.rejects(load(activeList([{...wait, ...fields}])));
  }
  await assert.rejects(load(activeList([wait], {agents: [agent({status: 'running', own: true})]})));
  await assert.rejects(load(activeList([wait], {agents: [agent(), agent({status: 'running'})]})));
  const valid = await load(activeList([resume]));
  assert.equal(describeMile201Run(valid.runs[0]).state.label, 'Wieder aufgenommen');
});

test('a complete refresh removes the old tail, its phase and its pagination cursor', () => {
  const latest = {agents: [agent()], runs: [run(8)], hasMore: false};
  const shown = {agents: [agent({status: 'running'})], runs: [run(8), waitingRun(7)], hasMore: true};
  assert.deepEqual(mergeMile201Runs(shown, latest), latest);
  // A partial page cannot confirm the state of an active run in the old tail.
  const partial = {...latest, hasMore: true};
  assert.deepEqual(mergeMile201Runs(shown, partial), partial);
  const completed = {...shown, runs: [run(8), run(7)]};
  assert.deepEqual(mergeMile201Runs(completed, latest), latest);
});

test('history refresh clears a withdrawn waiting row and refuses conflicting phases in either order', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const wait = waitingRun(7, {task_title: 'Wartender Auftrag'}), resume = waitingRun(6, {model_phase: 'resumed'});
  const data = {latest: activeList([run(8), wait], {has_more: true})};
  const {page, runs} = await visit(t, '/agenten/running', data);
  const list = runs.locator('[data-runs-list]'), more = runs.locator('[data-runs-more]');
  const refresh = async latest => {
    data.latest = latest;
    await Promise.all([page.waitForResponse(r => r.url().includes('/api/agent-studio/runs?')),
      page.locator('[data-agents-refresh]').click()]);
  };
  await list.getByText('Wartet auf Modell', {exact: true}).first().waitFor();
  assert(await more.isVisible());
  await refresh(body([run(8, {task_title: 'Aktuell'})]));
  await list.getByRole('heading', {name: 'Aktuell'}).waitFor();
  assert.equal(await list.locator('li').count(), 1);
  assert.equal(await more.isVisible(), false);
  for (const pair of [[wait, resume], [resume, wait]]) {
    await refresh(activeList(pair));
    await runs.locator('[data-runs-status]').waitFor();
    assert.equal(await list.locator('li').count(), 0);
    assert.equal(await runs.locator('[data-runs-agents] li').count(), 0);
    assert.equal(await more.isVisible(), false);
    await refresh(activeList([wait]));
    await list.getByText('Wartet auf Modell', {exact: true}).first().waitFor();
  }
  assert.equal(await runs.getByRole('button', {name: 'Anhalten'}).count(), 0);
});

test('older pages cannot reintroduce a run or contradict a retained active run', async () => {
  const {appendMile201Runs} = await import('../src/lib/mile201-runs.mjs');
  const load = list => loadMile201Runs({}, answer(list));
  const first = await load(activeList([waitingRun(8), run(7)], {has_more: true}));
  const until = first.runs.at(-1).run;
  assert.throws(() => appendMile201Runs(first, first, until));
  const second = await load(activeList([run(6)]));
  assert.throws(() => appendMile201Runs(first, second, id(8)));
  assert.throws(() => appendMile201Runs(first, {...second, agents: [agent()]}, until));
  assert.throws(() => appendMile201Runs(first, {...second, runs: [waitingRun(6)]}, until));
  const both = appendMile201Runs(first, second, until);
  assert.deepEqual(both.runs.map(r => r.run), [id(8), id(7), id(6)]);
  assert.equal(both.hasMore, false);
  assert.throws(() => appendMile201Runs(both, second, id(6)));
  await assert.rejects(load(activeList([waitingRun(1, {run: [id(1)]})])));
  await assert.rejects(load(activeList([waitingRun(1, {agent_id: ['system-blueprint-3']})])));
  await assert.rejects(load(activeList([waitingRun(1)], {agents: [agent()]})));
  await assert.rejects(load(activeList([waitingRun(1)], {agents: [agent({status: 'running', success: false})]})));
  assert.equal((await load(body([run(3)], {agents: []}))).runs.length, 1);
});
