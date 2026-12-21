import assert from 'node:assert/strict';
import test from 'node:test';
import {
  autoWorkHint, describeMile201Agent, hostRunsAgents, loadMile201Agents, mile201AgentMessage, setMile201AutoWork, startMile201Agent,
  stopMile201Agent,
} from '../src/lib/mile201-agents.mjs';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const RUN = 'a'.repeat(32);
const agent = (changes = {}) => ({
  id: 'system-blueprint-3', blueprint_id: 3, blueprint_version: 1, name: 'Protokollhilfe', description: '',
  runtime_reason_code: null, last_run: null, next_task: null, ...changes,
});
const run = (state, changes = {}) => ({
  generation: RUN, state, error_code: null, task_id: 8, task_title: 'Notizen ordnen', task_status: 'review',
  started_at: '2026-12-20T04:00:00+00:00', finished_at: '2026-12-20T04:05:00+00:00', ...changes,
});
const answer = (body, status = 200) => async (url, options) => {
  answer.calls.push({url, ...options});
  const value = typeof body === 'function' ? body(url, options) : body;
  return new Response(JSON.stringify(value), {status});
};
answer.calls = [];

test('an agent offers the one step that makes sense now', () => {
  const action = changes => describeMile201Agent(agent(changes)).action;
  assert.equal(action({}), 'assign');
  assert.equal(action({next_task: {id: 1, title: 'x'}}), 'start');
  assert.equal(action({next_task: {id: 1, title: 'x'}, last_run: run('running')}), 'stop');
  assert.equal(action({runtime_reason_code: 'gui_chat_provider_not_configured'}), 'model');
  assert.equal(action({runtime_reason_code: 'agent_run_role_not_permitted'}), 'role');
  assert.equal(action({runtime_reason_code: 'gui_chat_library_unavailable'}), 'none');
  // A run that goes on can be stopped even when the model has been taken away.
  assert.equal(action({runtime_reason_code: 'gui_chat_provider_not_configured', last_run: run('running')}), 'stop');
});

test('the last run says what came out of it', () => {
  const last = changes => describeMile201Agent(agent({last_run: run(...changes)})).rows[0];
  assert.equal(last(['completed']).text, 'Fertig, wartet auf deine Prüfung:');
  assert.equal(last(['completed', {task_status: 'done'}]).text, 'Fertig:');
  assert.match(last(['blocked', {error_code: 'agent_run_timeout'}]).note, /nicht rechtzeitig geantwortet/);
  assert.match(last(['blocked', {error_code: 'toString'}]).note, /internen Fehler/);
  assert.match(last(['interrupted', {error_code: 'agent_run_stopped'}]).note, /angehalten/);
  assert.equal(last(['completed', {task_title: null}]).task.title, 'Aufgabe 8');
  assert.equal(last(['running']).label, 'Jetzt');
});

test('an agent on an older version of its role says so', () => {
  const labels = version => describeMile201Agent(agent({role: {id: 3, version}})).rows.map(row => row.label);
  assert.ok(labels(2).includes('Rolle'));
  assert.ok(!labels(1).includes('Rolle'));
});

test('agents come with their roles and a list that breaks the contract is refused', async () => {
  const list = agents => answer(url => url.endsWith('core-agents')
    ? {agents, configuration_version: 'v'} : {blueprints: [{id: 3, version: 4}]});
  const state = await loadMile201Agents(list([agent()]));
  assert.equal(state.agents[0].role.version, 4);
  for (const broken of [{id: 'system-blueprint-4'}, {name: null}, {last_run: run('running', {generation: '../x'})}, {next_task: {id: '1'}}]) {
    await assert.rejects(loadMile201Agents(list([agent(broken)])));
  }
});

test('start and stop count only when the host confirms this very run', async () => {
  const own = {...agent({last_run: run('running')}), role: {id: 3, version: 4}};
  const confirm = (_url, {body}) => ({execution: {worker_id: own.id, start_request_id: JSON.parse(body).start_request_id}});
  await startMile201Agent(own, 'v', answer(confirm));
  const sent = answer.calls.at(-1);
  assert.equal(sent.url, '/api/agent-studio/blueprints/3/start');
  assert.deepEqual({...JSON.parse(sent.body), start_request_id: ''}, {expected_version: 4, configuration_version: 'v', start_request_id: ''});
  await assert.rejects(startMile201Agent(own, 'v', answer({execution: {worker_id: own.id, start_request_id: 'other'}})));

  await stopMile201Agent(own, answer({execution: {generation: RUN, terminal: true}}));
  assert.equal(answer.calls.at(-1).url, `/api/agent-studio/blueprints/3/runs/${RUN}/stop`);
  await assert.rejects(stopMile201Agent(own, answer({execution: {generation: RUN, terminal: false}})));
});

test('working by itself counts only when the host confirms it', async () => {
  const own = {...agent({backend: 'ollama', model: 'm', auto_work: false}), role: {id: 3, version: 4}};
  await setMile201AutoWork(own, 'v', true, answer({slot_id: own.id, auto_work: true}));
  const sent = answer.calls.at(-1);
  assert.equal(sent.url, '/api/agent-studio/blueprints/3/materialize');
  assert.deepEqual(JSON.parse(sent.body), {expected_version: 4, configuration_version: 'v',
    execution: {backend: 'ollama', model: 'm', mode: 'safe', auto_work: true}});
  await assert.rejects(setMile201AutoWork(own, 'v', false, answer({slot_id: own.id, auto_work: true})));
  await assert.rejects(setMile201AutoWork(own, 'v', true, answer({slot_id: own.id})));
});

test('the box says what it leaves alone and when it also changes the role', () => {
  assert.match(autoWorkHint(agent({role: {id: 3, version: 1}})), /Aufgaben aus Zeitplänen beginnen zu ihrer Zeit.*startest du selbst\.$/);
  assert.match(autoWorkHint(agent({role: {id: 3, version: 2}})), /übernimmt der Agent auch die neue Fassung der Rolle/);
});

test('errors are explained without showing a code', async () => {
  const failed = await loadMile201Agents(answer({detail: 'agent_run_already_active: Auf diesem Host …'}, 409)).catch(error => error);
  assert.match(mile201AgentMessage(failed), /Gerade arbeitet schon ein Agent/);
  assert.match(mile201AgentMessage({status: 409, code: 'gui_chat_model_unavailable'}), /Modell/);
  assert.match(mile201AgentMessage({status: 401}), /Geräteanmeldung/);
  assert.match(mile201AgentMessage(new Error('x')), /nicht erreicht oder geprüft/);
});

test('only a host that lists agents shows them', () => {
  assert.equal(hostRunsAgents({endpoints: [{method: 'GET', path: '/api/system/core-agents'}]}), true);
  assert.equal(hostRunsAgents({endpoints: [{method: 'POST', path: '/api/system/core-agents'}]}), false);
  assert.equal(hostRunsAgents(null), false);
});

test('an agent is started and stopped on the page and keeps the focus on its button', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 390, height: 844,
    endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let current = agent({next_task: {id: 8, title: 'Notizen <b>ordnen</b>'}}), busy = true, quick = false;
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {agents: [current], configuration_version: 'v'}}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  await page.route(origin + '/api/agent-studio/blueprints/3/**', route => {
    const url = route.request().url();
    if (url.endsWith('/stop')) {
      current = agent({last_run: run('interrupted', {error_code: 'agent_run_stopped'}), next_task: {id: 8, title: 'Notizen'}});
      return route.fulfill({json: {execution: {generation: RUN, terminal: true}}});
    }
    if (busy) return route.fulfill({status: 409, json: {detail: 'agent_run_already_active: …'}});
    current = agent({last_run: run(quick ? 'completed' : 'running')});
    return route.fulfill({json: {execution: {worker_id: 'system-blueprint-3',
      start_request_id: route.request().postDataJSON().start_request_id}}});
  });
  await page.goto(origin + '/agenten/running');
  const view = page.locator('[data-mile201-agents]');
  const start = view.getByRole('button', {name: 'Starten'});
  await view.getByRole('link', {name: 'Notizen <b>ordnen</b>'}).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await view.locator('[data-native-agent-slots]').getAttribute('open'), null);

  await start.click();
  await view.getByRole('alert').getByText('Gerade arbeitet schon ein Agent').waitFor();
  busy = false;
  await start.focus();
  await page.keyboard.press('Enter');
  const stop = view.getByRole('button', {name: 'Anhalten'});
  await stop.waitFor();
  assert.equal(await stop.evaluate(button => button === document.activeElement), true);
  assert.equal(await view.locator('[data-agents-error]').textContent(), '');
  await stop.click();
  await view.getByText('Die Aufgabe ist wieder offen').waitFor();
  quick = true;  // The button goes away, the focus stays with the agent.
  await start.focus();
  await page.keyboard.press('Enter');
  await view.getByText('Fertig, wartet auf deine Prüfung:').waitFor();
  assert.equal(await view.locator('[data-agents-list] > li').evaluate(row => row.contains(document.activeElement)), true);
  assert.deepEqual(errors, []);
});

test('an agent is told to work by itself and the box shows only what the host confirmed', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 390, height: 844,
    endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  const own = {backend: 'ollama', model: 'm', auto_work: false};
  let agents = [agent(own), agent({id: 'system-blueprint-4', blueprint_id: 4, name: 'Alter Host'})], refuse = true;
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {agents, configuration_version: 'v'}}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: [{id: 3, version: 1}, {id: 4, version: 1}]}}));
  await page.route(origin + '/api/agent-studio/blueprints/3/materialize', route => {
    if (refuse) return route.fulfill({status: 409, json: {detail: 'agent_profile_configuration_conflict'}});
    own.auto_work = route.request().postDataJSON().execution.auto_work;
    agents = [agent(own), agents[1]];
    return route.fulfill({json: {slot_id: 'system-blueprint-3', auto_work: own.auto_work}});
  });
  await page.goto(origin + '/agenten/running');
  const view = page.locator('[data-mile201-agents]'), box = view.getByRole('checkbox', {name: 'Arbeitet zugewiesene Aufgaben selbst ab'});
  await box.waitFor();
  assert.equal(await box.count(), 1);  // The other host says nothing about it.
  await box.click();
  await view.getByRole('alert').getByText('Der Agent wurde inzwischen geändert').waitFor();
  assert.equal(await box.isChecked(), false);
  refuse = false;
  await box.focus();
  await page.keyboard.press('Space');
  await view.getByText('darf zugewiesene Aufgaben jetzt selbst beginnen').waitFor();
  assert.equal(await box.isChecked(), true);
  assert.equal(await box.evaluate(input => input === document.activeElement), true);
  agents = [agent({...own, last_run: run('running')}), agents[1]];  // The worker starts, nobody clicks.
  await view.getByRole('button', {name: 'Anhalten'}).waitFor({timeout: 15000});
  await box.click();
  await view.getByText('nimmt sich keine Aufgaben mehr selbst').waitFor();
  assert.equal(await box.isChecked(), false);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test('a late answer and a short outage leave the agents as they are', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  await page.clock.install();
  const own = {backend: 'ollama', model: 'm', auto_work: true};
  let hold = false, down = false, release;
  await page.route(origin + '/api/system/core-agents', async route => {
    if (down) return route.fulfill({status: 500, json: {}});
    const json = {agents: [agent(own)], configuration_version: 'v'};
    if (hold) { hold = false; await new Promise(done => { release = done; }); }
    return route.fulfill({json});
  });
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  await page.route(origin + '/api/agent-studio/blueprints/3/materialize', route => {
    own.auto_work = route.request().postDataJSON().execution.auto_work;
    return route.fulfill({json: {slot_id: 'system-blueprint-3', auto_work: own.auto_work}});
  });
  await page.goto(origin + '/agenten/running');
  const view = page.locator('[data-mile201-agents]'), box = view.getByRole('checkbox');
  await box.waitFor();
  down = true;
  await page.clock.runFor(10000);
  await view.getByRole('alert').getByText('nicht erreicht').waitFor();
  assert.equal(await box.count(), 1);
  down = false;
  await page.clock.runFor(10000);
  await page.waitForFunction(() => document.querySelector('[data-agents-error]').textContent === '');
  hold = true;  // This read still says that the agent works by itself.
  await view.getByRole('button', {name: 'Aktualisieren'}).click();
  await box.click();
  await view.getByText('nimmt sich keine Aufgaben mehr selbst').waitFor();
  const late = page.waitForResponse(origin + '/api/system/core-agents');
  release();
  await (await late).finished();
  await page.clock.runFor(1000);
  assert.equal(await box.isChecked(), false);
  down = true;  // The host saves the wish, then the list cannot be read.
  await box.click();
  await view.getByRole('alert').getByText('nicht erreicht').waitFor();
  assert.equal(await box.isChecked(), true);
  down = false;
  await page.clock.runFor(10000);
  await page.waitForFunction(() => document.querySelector('[data-mile201-agents] input[type=checkbox]').checked);
});

test('the role page shows only what mile201 can do and sets up an agent in one step', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/help', {host: 'mile201', calls});
  let roles = [], setUp;
  await page.route(origin + '/api/agent-studio/blueprints', route => {
    if (route.request().method() === 'GET') return route.fulfill({json: {templates: [], blueprints: roles}});
    const sent = route.request().postDataJSON();
    roles = [{...sent, id: 3, version: 1, module_role_origin: null}];
    return route.fulfill({json: roles[0]});
  });
  await page.route(origin + '/api/agenten/library', route => route.fulfill({json: {templates: []}}));
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {agents: [], configuration_version: 'v'}}));
  await page.route(origin + '/api/chat-provider', route => route.fulfill({json: {
    schema: 'mile201.chat-provider.v1', editable: true, available: true, reason_code: null,
    selected: {backend: 'lmstudio', model: 'test'}, backends: [],
  }}));
  await page.route(origin + '/api/agent-studio/blueprints/3/materialize', route => {
    setUp = route.request().postDataJSON();
    return route.fulfill({json: {slot_id: 'system-blueprint-3'}});
  });
  await page.goto(origin + '/agenten/blueprints');
  await page.getByText('Du hast noch keine Rolle').waitFor();
  await page.getByRole('heading', {name: 'Rollen', level: 1, exact: true}).waitFor();
  assert.equal(await page.locator('[data-shared-only]:visible').count(), 0);

  await page.getByRole('button', {name: 'Neue Rolle'}).click();
  await page.locator('#bp-title').fill('Prüferin für Öle');
  await page.locator('#bp-persona').fill('Prüfe genau.');
  await page.locator('#bp-save').click();
  await page.getByRole('heading', {name: 'Prüferin für Öle'}).waitFor();
  assert.deepEqual([roles[0].name, roles[0].kind, roles[0].persona_role], ['prueferin-fuer-oele', 'role', 'task_worker']);

  await page.getByRole('button', {name: 'Als Agent einrichten'}).click();
  await page.waitForURL(origin + '/agenten/running');
  assert.deepEqual(setUp, {expected_version: 1, configuration_version: 'v', execution: {backend: 'lmstudio', model: 'test', mode: 'safe'}});
  // Nothing was asked for that this host does not have.
  assert.deepEqual([...new Set(calls)].filter(path => /skills|teams|prompts|presets|workers/.test(path)), []);
});
