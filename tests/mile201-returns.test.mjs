// The task page: what the agents are doing, and which runs brought no result.
import assert from 'node:assert/strict';
import test from 'node:test';
import {describeMile201Return, hostListsReturns, loadMile201Returns} from '../src/lib/mile201-returns.mjs';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const RUN = 'a'.repeat(32);
const returned = (changes = {}) => ({
  generation: RUN, worker_id: 'system-blueprint-3', agent: 'Protokollhilfe', task_id: 8, task_title: 'Notizen ordnen',
  task_status: 'blocked', state: 'blocked', error_code: 'agent_run_timeout', reason: 'intern',
  started_at: '2026-12-20T04:00:00+00:00', finished_at: '2026-12-20T04:05:00+00:00', attempt: 1, next_attempt_at: null, ...changes,
});
const answer = (body, status = 200) => async () => new Response(JSON.stringify(body), {status});

test('returned runs come from the host and a list that breaks the contract is refused', async () => {
  const list = (returns, schema = 'mile201.agent-run-returns.v1') => answer({schema, returns});
  const urls = [];
  const rows = await loadMile201Returns(async url => {
    urls.push(url);
    return list([returned()])();
  });
  assert.deepEqual(rows, [returned()]);
  assert.deepEqual(urls, ['/api/agent-studio/runs?limit=20']);
  assert.deepEqual(await loadMile201Returns(list([])), []);
  // The task may be gone. Everything else has to be there.
  assert.equal((await loadMile201Returns(list([returned({task_title: null, task_status: null})]))).length, 1);
  for (const broken of [{state: 'completed'}, {agent: null}, {task_id: '8'}, {finished_at: 'gestern'}, {next_attempt_at: 'bald'}]) {
    await assert.rejects(loadMile201Returns(list([returned(broken)])));
  }
  await assert.rejects(loadMile201Returns(list([returned()], 'other')));
  await assert.rejects(loadMile201Returns(answer({detail: 'x'}, 401)), {status: 401});
});

test('a returned run says what went wrong and what happens next', () => {
  const rows = changes => Object.fromEntries(describeMile201Return(returned(changes)).map(row => [row.label, row]));
  assert.equal(rows({}).Agent.name, 'Protokollhilfe');
  assert.match(rows({})['Was war los'].text, /nicht rechtzeitig geantwortet/);
  assert.match(rows({error_code: 'toString'})['Was war los'].text, /internen Fehler/);
  const next = changes => rows(changes)['Wie es weitergeht'];
  assert.match(next({}).text, /Behebe die Ursache.*„Offen“/);
  const retry = next({task_status: 'open', next_attempt_at: '2026-12-20T04:06:00+00:00'});
  assert.match(retry.text, /von selbst noch einmal/);
  assert.match(retry.note, /^frühestens \S/);
  assert.match(next({task_status: 'open'}).text, /Starte den Agenten/);
  assert.match(next({task_status: 'in_progress'}).text, /wieder in Arbeit/);
  assert.match(next({task_status: 'review'}).text, /wartet auf deine Prüfung/);
  assert.match(next({task_status: 'done'}).text, /erledigt/);
  assert.match(next({task_status: 'cancelled'}).text, /abgebrochen/);
  assert.match(next({task_status: null, task_title: null}).text, /gibt es nicht mehr/);
});

test('only a host that names the list of returned runs is asked for it', () => {
  const host = path => ({endpoints: [{method: 'GET', path}]});
  assert.equal(hostListsReturns(host('/api/agent-studio/runs')), true);
  assert.equal(hostListsReturns(host('/api/agent-studio/blueprints/{id}/runs/{run}')), false);
  assert.equal(hostListsReturns(null), false);
});

const agent = changes => ({
  id: 'system-blueprint-3', blueprint_id: 3, blueprint_version: 1, name: 'Bereit', description: '', profile_version: 1,
  runtime_verified: true, status: 'running', running: true, runtime_reason_code: null, next_task: {id: 9, title: 'Ablage'}, ...changes,
  last_run: {blueprint_id: 3, generation: RUN, state: 'running', error_code: null, task_id: 8, task_title: 'Notizen ordnen',
    task_status: 'in_progress', started_at: '2026-12-20T04:00:00+00:00', finished_at: null},
});

async function taskPage(t, paths, data) {
  const page = await open(t, '/help', {host: 'mile201', endpoints: paths.map(path => ({method: 'GET', path, available: true}))});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  data.asked = 0;
  await page.route(origin + '/api/tasks**', route => route.fulfill({json: {ok: true, tasks: []}}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: []}}));
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {
    schema: 'bach.core-system-agents.v1', agents: data.agents, configuration_version: 'v'}}));
  await page.route(origin + '/api/agent-studio/runs?**', route => {
    data.asked += 1;
    return data.denied ? route.fulfill({status: 401, json: {detail: 'x'}})
      : route.fulfill({json: {schema: 'mile201.agent-run-returns.v1', returns: data.returns}});
  });
  await page.goto(origin + '/tasks');
  return {page, living: page.locator('[data-task-living]'), back: page.locator('[data-task-returns]'),
    refresh: () => page.locator('[data-mile201-tasks] [data-refresh]').click()};
}

test('the task page shows what the agents do and which runs brought no result', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const data = {agents: [agent()], returns: [returned({agent: 'Aufgaben', task_title: 'Offen'}),
    returned({generation: 'b'.repeat(32), task_title: null, task_status: null})]};
  const {page, living, back, refresh} = await taskPage(t, ['/api/system/core-agents', '/api/agent-studio/runs'], data);
  await living.getByText('Arbeitet gerade').waitFor();
  assert.equal(await living.locator('a[href="/tasks?task=8"]').textContent(), 'Notizen ordnen');
  assert.equal(await living.locator('a[href="/tasks?task=9"]').textContent(), 'Ablage');
  await back.locator('li').first().waitFor();
  assert.equal(await back.locator('li').count(), 2);
  assert.match(await back.textContent(), /nicht rechtzeitig geantwortet/);
  assert.equal(await back.locator('a[href^="/tasks?task="]').count(), 1);

  // Names stay as people wrote them, also when they equal a text of the interface.
  await page.locator('#lang-switcher').selectOption('en');
  await back.getByText('What went wrong').first().waitFor();
  assert.equal(await back.locator('h3').first().textContent(), 'Offen');
  assert.ok((await back.locator('dd').allTextContents()).includes('Aufgaben'));
  assert.deepEqual(await living.locator('h3').allTextContents(), ['Bereit']);
  await page.setViewportSize({width: 320, height: 640});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  Object.assign(data, {agents: [], returns: []});
  await refresh();
  await back.getByText('No run ended without a result.').waitFor();
  Object.assign(data, {denied: true, returns: [returned()]});
  await refresh();
  await back.locator('[role=status][data-error=true]').waitFor();
  assert.equal(await back.locator('li').count(), 0);
});

test('a host without the list of returned runs is not asked and the page says so', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const data = {agents: [], returns: []};
  const {back, living} = await taskPage(t, ['/api/system/core-agents'], data);
  await back.getByText('Dieser Host meldet noch keine Rückgaben.').waitFor();
  await living.getByText('Du hast noch keinen Agenten.').waitFor();
  assert.equal(data.asked, 0);
});
