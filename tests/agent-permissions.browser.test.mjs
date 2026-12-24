import assert from 'node:assert/strict';
import test from 'node:test';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

async function checkDialog(page, focus) {
  const panel = page.locator('dialog.agent-panel[open]');
  const frame = await panel.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return {
      centered: Math.abs(rect.left * 2 + rect.width - innerWidth) <= 2 &&
        Math.abs(rect.top * 2 + rect.height - innerHeight) <= 2,
      fits: el.scrollWidth <= el.clientWidth + 1 && rect.left >= 10 && rect.top >= 10,
      backdrop: getComputedStyle(el, '::backdrop').backgroundColor,
      buttons: [...el.querySelectorAll('button')].every(b => b.getBoundingClientRect().height >= 44),
    };
  });
  assert.deepEqual(frame, {centered: true, fits: true, backdrop: 'rgba(0, 0, 0, 0.62)', buttons: true});
  assert.equal(await panel.locator(focus).evaluate(el => el === document.activeElement), true);
}

for (const width of [320, 390, 1280]) test('agent permissions, scoped notes and private result at ' + width, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width, height: 844,
    endpoints: [{method: 'GET', path: '/api/system/core-agents'}, {method: 'GET', path: '/api/agents/{id}/memory', available: true},
      {method: 'POST', path: '/api/agents/{id}/memory-mode', available: true}]});
  const english = width === 1280;
  if (english) await page.addInitScript(() => localStorage.setItem('bach-lang', 'en'));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const id = 'system-blueprint-3';
  const run = {state: 'completed', blueprint_id: 3, task_id: 8, generation: 'a'.repeat(32), error_code: null,
    started_at: '2026-12-20T04:00:00Z', finished_at: '2026-12-20T04:01:00Z', task_title: 'Planung'};
  const agent = {id, blueprint_id: 3, name: 'Forschung', next_task: null, profile_version: 2, blueprint_version: 1,
    memory_mode: 'both', allow_task_context: false, last_run: run, status: 'ready', runtime_reason_code: null,
    runtime_verified: true, running: false};
  const core = {schema: 'bach.core-system-agents.v1', agents: [agent], configuration_version: 'v2',
    memory_modes: ['none', 'private', 'shared', 'both'], memory_unavailable_reason: null, task_context_supported: true};
  const calls = [];
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: core}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  await page.route(origin + '/api/agent-studio/blueprints/3/runs/' + run.generation, route => route.fulfill({json: {
    success: true, runtime_verified: true, result: '<img src=x>', started_at: run.started_at, finished_at: run.finished_at,
    execution: {...run, schema: 'bach.worker-execution.v1', worker_id: id, service_instance: 'f'.repeat(32),
      start_request_id: 'request_123', worker_thread_started: true, terminal: true},
  }}));
  await page.route(origin + '/api/agents/' + id + '/memory?*', route => {
    const scope = new URL(route.request().url()).searchParams.get('scope');
    calls.push(scope);
    return route.fulfill({json: {schema: 'mile201.agent-memory.v1', agent_id: id, scope, memory_mode: 'both',
      entries: [{id: 1, content: 'Test ' + scope}], max_entry_chars: 1000}});
  });
  await page.route(origin + '/api/agents/' + id + '/memory-mode', route => {
    const body = route.request().postDataJSON();
    calls.push(body);
    Object.assign(agent, {profile_version: 3, memory_mode: body.memory_mode, allow_task_context: body.allow_task_context});
    core.configuration_version = 'v3';
    return route.fulfill({json: {...body, slot_id: id, configuration_version: 'v3', profile_version: 3}});
  });
  await page.goto(origin + '/agenten/running');
  await page.locator('[data-run-result]').click();
  await page.locator('[data-result-text]').waitFor();
  assert.equal(await page.locator('[data-result-text]').textContent(), '<img src=x>');
  assert.equal(await page.locator('[data-result-text] img').count(), 0);
  await checkDialog(page, '[data-result-text]');
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('[data-run-result]').evaluate(el => el === document.activeElement));
  await page.getByRole('button', {name: english ? 'Agent notes' : 'Merksätze'}).click();
  await page.getByText('Test private').waitFor();
  await page.locator('#memory-content').fill('Nicht teilen');
  await page.locator('[data-memory-scope]').selectOption('shared');
  await page.getByText('Test shared').waitFor();
  assert.equal(await page.locator('#memory-form button').textContent(), english ? 'Share agent note' : 'Merksatz teilen');
  assert.equal(await page.locator('#memory-content').inputValue(), '');
  assert.equal(await page.getByText('Test private').count(), 0);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-memory-settings]').innerText().then(s => s.trim()), english ? 'Permissions' : 'Berechtigungen');
  await page.locator('[data-memory-settings]').click();
  await checkDialog(page, '[data-memory-mode]');
  assert.equal(await page.locator('[data-memory-mode]').inputValue(), 'both');
  await page.locator('[data-memory-mode]').selectOption('none');
  await page.locator('[data-allow-task-context]').check();
  await page.locator('[data-memory-save]').click();
  await page.getByRole('button', {name: english ? 'Agent notes' : 'Merksätze'}).waitFor({state: 'detached'});
  assert.deepEqual(calls, ['private', 'shared', {configuration_version: 'v2', memory_mode: 'none', allow_task_context: true}]);
  assert.deepEqual(errors, []);
});

for (const width of [320, 390, 1280]) test('role revisions start without grants at ' + width, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width, height: width === 320 ? 640 : 844});
  if (width === 1280) await page.addInitScript(() => localStorage.setItem('bach-lang', 'en'));
  const elevated = {memory_mode: 'both', allow_task_context: true};
  const instance = {id: 'system-blueprint-3', blueprint_id: 3, profile_version: 1, blueprint_version: 1, auto_work: true, ...elevated};
  const role = {id: 3, name: 'verein', title: 'Verein', version: 2, kind: 'role', persona_role: 'task_worker',
    instance, contractus: {execution: elevated}, ...elevated};
  const core = {schema: 'bach.core-system-agents.v1', agents: [instance], configuration_version: 'a',
    memory_modes: ['none', 'private', 'shared', 'both'], memory_unavailable_reason: null, task_context_supported: true};
  await page.route(origin + '/api/agent-studio/blueprints', r => r.fulfill({json: {templates: [], blueprints: [role]}}));
  await page.route(origin + '/api/agenten/library', r => r.fulfill({json: {templates: []}}));
  await page.route(origin + '/api/system/core-agents', r => r.fulfill({json: core}));
  await page.route(origin + '/api/chat-provider', r => r.fulfill({json: {
    schema: 'mile201.chat-provider.v1', editable: true, available: true, reason_code: null,
    selected: {backend: 'lmstudio', model: 'test'}, backends: [],
  }}));
  let sent;
  await page.route(origin + '/api/agent-studio/blueprints/3/materialize', r => {
    sent = r.request().postDataJSON();
    core.configuration_version = 'b';
    Object.assign(instance, {auto_work: sent.execution.auto_work, profile_version: 2, blueprint_version: 2, memory_mode: 'none', allow_task_context: false});
    return r.fulfill({json: {...instance, slot_id: instance.id, worker_started: false, configuration_version: 'b'}});
  });
  await page.goto(origin + '/agenten/blueprints');
  await page.locator('[data-instance="3"]').click();
  await checkDialog(page, '[data-memory-mode]');
  await page.keyboard.press('Escape');
  const opener = page.locator('[data-instance="3"]');
  assert.ok(await opener.evaluate(el => el === document.activeElement));
  await opener.click();
  assert.equal(await page.locator('[data-memory-mode]').inputValue(), 'none');
  assert.equal(await page.locator('[data-allow-task-context]').isChecked(), false);
  assert.equal(sent, undefined);
  const panel = page.locator('dialog.agent-panel');
  assert.match(await panel.innerText(), width === 1280 ? /turns off automatic work/ : /Automatik ausgeschaltet/);
  assert.match(await panel.innerText(), width === 1280 ? /schedules separately/ : /Zeitpläne separat/);
  const target = origin + '/api/agent-studio/blueprints/3/materialize';
  for (const [status, detail, guidance] of [
    [409, 'agent_schedule_active', width === 1280 ? 'Pause active schedules' : 'Pausiere aktive Zeitpläne'],
    [503, 'agent_schedule_check_unavailable', width === 1280 ? 'Schedules could not' : 'Zeitpläne konnten nicht'],
  ]) {
    await page.route(target, route => route.fulfill({status, json: {detail}}), {times: 1});
    await page.locator('[data-memory-save]').click();
    await page.locator('dialog.agent-panel').getByText(guidance, {exact: false}).waitFor();
    assert.equal(await page.locator('[data-memory-save]').count(), 0);
    await page.keyboard.press('Escape');
    await opener.click();
  }
  await page.locator('[data-memory-save]').click();
  await page.waitForURL(origin + '/agenten/running');
  assert.deepEqual(sent, {expected_version: 2, configuration_version: 'a', memory_mode: 'none',
    allow_task_context: false, execution: {backend: 'lmstudio', model: 'test', mode: 'safe', auto_work: false}});
});

test('older private results are read on demand only for the device with task access', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 390, endpoints: [
    {method: 'GET', path: '/api/agent-studio/blueprints/{id}/runs/{run}', available: true},
  ]});
  const note = {result_private: true, worker_id: 'system-blueprint-3', run: 'd'.repeat(32), state: 'completed'};
  const task = {id: 8, version: 1, title: 'Verein', description: '', status: 'open', priority: 'normal',
    assignee: 'system-blueprint-3', metadata: {agent_run: note}};
  let reads = 0;
  await page.route(origin + '/api/tasks?**', r => r.fulfill({json: {ok: true, tasks: [task]}}));
  await page.route(origin + '/api/tasks/8', r => r.fulfill({json: {ok: true, task}}));
  await page.route(origin + '/api/agent-studio/blueprints/3/runs/' + note.run, r => {
    reads++;
    return r.fulfill({json: {success: true, runtime_verified: true, result: 'Privater Text',
      started_at: '2026-12-20T04:00:00Z', finished_at: '2026-12-20T04:01:00Z',
      execution: {schema: 'bach.worker-execution.v1', worker_id: note.worker_id, state: 'completed', generation: note.run,
        service_instance: 'f'.repeat(32), start_request_id: 'request_123', worker_thread_started: true,
        terminal: true, error_code: null, task_id: 8}}});
  });
  await page.goto(origin + '/tasks?task=8');
  await page.locator('[data-form] input[name=title]:enabled').waitFor();
  assert.equal(await page.locator('[data-task-result]').isVisible(), false);
  note.result_available = true;
  await page.reload();
  await page.locator('[data-task-result]').waitFor();
  assert.equal(reads, 0);
  await page.locator('[data-task-result]').click();
  await page.locator('[data-result-text]').waitFor();
  assert.equal(await page.locator('[data-result-text]').textContent(), 'Privater Text');
  assert.equal(reads, 1);
});

for (const reason of ['agent_memory_context_unavailable', 'agent_memory_module_unavailable', 'gui_chat_provider_not_configured']) {
  test('offline history and independent permission changes: ' + reason, async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const page = await open(t, '/help', {host: 'mile201', width: 320, height: 640, endpoints: [
      {method: 'GET', path: '/api/system/core-agents'}, {method: 'GET', path: '/api/agents/{id}/memory', available: false},
      {method: 'GET', path: '/api/agent-studio/blueprints/{id}/runs/{run}', available: true},
    ]});
    const id = 'system-blueprint-3';
    const run = {state: 'completed', blueprint_id: 3, task_id: 8, generation: 'a'.repeat(32), error_code: null,
      started_at: '2026-12-20T04:00:00Z', finished_at: '2026-12-20T04:01:00Z', task_title: 'Planung'};
    const agent = {id, blueprint_id: 3, name: 'Forschung', next_task: null, profile_version: 2, blueprint_version: 1,
      memory_mode: 'both', allow_task_context: false, last_run: run, status: 'configured', runtime_reason_code: reason,
      runtime_verified: false, running: null, enabled: false};
    const core = {schema: 'bach.core-system-agents.v1', agents: [agent], configuration_version: 'v2',
      memory_modes: reason === 'agent_memory_module_unavailable' ? ['none'] : ['none', 'private'],
      memory_unavailable_reason: 'agent_memory_context_unavailable', task_context_supported: true};
    const writes = [];
    await page.route(origin + '/api/system/core-agents', r => r.fulfill({json: core}));
    await page.route(origin + '/api/agent-studio/blueprints', r => r.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
    await page.route(origin + '/api/agent-studio/blueprints/3/runs/' + run.generation, r => r.fulfill({json: {
      success: true, runtime_verified: true, result: 'Archiv', started_at: run.started_at, finished_at: run.finished_at,
      execution: {...run, schema: 'bach.worker-execution.v1', worker_id: id, service_instance: 'f'.repeat(32),
        start_request_id: 'request_123', worker_thread_started: true, terminal: true},
    }}));
    await page.route(origin + '/api/agents/' + id + '/memory-mode', r => {
      const body = r.request().postDataJSON();
      writes.push(body);
      agent.profile_version++;
      core.configuration_version = 'v' + agent.profile_version;
      Object.assign(agent, body);
      return r.fulfill({json: {...agent, slot_id: id, configuration_version: core.configuration_version}});
    });
    await page.goto(origin + '/agenten/running');
    await page.locator('[data-run-result]').click();
    await page.getByText('Archiv', {exact: true}).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('button', {name: 'Starten', exact: true}).count(), 0);
    await page.locator('[data-memory-settings]').click();
    const mode = page.locator('[data-memory-mode]');
    assert.equal(await mode.inputValue(), 'both');
    await page.getByText('Diese gespeicherte Freigabe', {exact: false}).waitFor();
    await page.locator('[data-allow-task-context]').check();
    await page.locator('[data-memory-save]').click();
    await page.locator('dialog.agent-panel').waitFor({state: 'detached'});
    await page.locator('[data-memory-settings]').click();
    assert.equal(await mode.inputValue(), 'both');
    assert.ok(await page.locator('[data-allow-task-context]').isChecked());
    await mode.selectOption('none');
    await page.locator('[data-memory-save]').click();
    await page.locator('dialog.agent-panel').waitFor({state: 'detached'});
    assert.deepEqual(writes, [{configuration_version: 'v2', allow_task_context: true}, {configuration_version: 'v3', memory_mode: 'none'}]);
  });
}

test('polls revoke loaded and pending notes, results and settings without replaying writes', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', endpoints: [
    {method: 'GET', path: '/api/system/core-agents'}, {method: 'GET', path: '/api/agents/{id}/memory', available: true},
  ]});
  await page.clock.install();
  const id = 'system-blueprint-3', errors = [], writes = [];
  const run = {state: 'completed', blueprint_id: 3, task_id: 8, generation: 'a'.repeat(32), error_code: null,
    started_at: '2026-12-20T04:00:00Z', finished_at: '2026-12-20T04:01:00Z', task_title: 'Planung'};
  const agent = {id, blueprint_id: 3, name: 'Forschung', next_task: null, profile_version: 2, blueprint_version: 1,
    memory_mode: 'both', allow_task_context: false, last_run: run, status: 'ready', runtime_reason_code: null,
    runtime_verified: true, running: false};
  const worker = {...agent, id: 'system-blueprint-4', blueprint_id: 4, name: 'Aktiv', status: 'running', running: true,
    last_run: {...run, blueprint_id: 4, state: 'running', finished_at: null}};
  const core = {schema: 'bach.core-system-agents.v1', agents: [agent, worker], configuration_version: 'v2',
    memory_modes: ['none', 'private', 'shared', 'both'], memory_unavailable_reason: null, task_context_supported: true};
  let failure, delayed;
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (r.method() !== 'GET') writes.push(r.url()); });
  const url = origin + '/api/system/core-agents';
  await page.route(url, route => route.fulfill(failure === 'deny'
    ? {status: 403, headers: {'X-GUI-Auth-Mode': 'device'}, json: {}} : {json: core}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill(failure === 'roles'
    ? {status: 401, headers: {'X-GUI-Auth-Mode': 'session'}, json: {}} : {json: {blueprints: [{id: 3, version: 1}]}}));
  await page.route(origin + '/api/agents/' + id + '/memory?*', async route => {
    if (delayed) await delayed;
    await route.fulfill({json: {schema: 'mile201.agent-memory.v1', agent_id: id, scope: 'private', memory_mode: 'both',
      entries: [{id: 1, content: 'Synthetic private'}], max_entry_chars: 1000}});
  });
  await page.route(origin + '/api/agent-studio/blueprints/3/runs/' + run.generation, route => route.fulfill({json: {
    success: true, runtime_verified: true, result: 'Synthetic private', started_at: run.started_at, finished_at: run.finished_at,
    execution: {...run, schema: 'bach.worker-execution.v1', worker_id: id, service_instance: 'f'.repeat(32),
      start_request_id: 'request_123', worker_thread_started: true, terminal: true},
  }}));
  for (const [mode, reason] of [['notes', 'revoke'], ['pending', 'deny'], ['settings', 'roles'], ['result', 'revoke']]) {
    failure = null;
    core.agents = mode === 'notes' ? [agent] : [agent, worker];
    Object.assign(agent, {profile_version: 2, memory_mode: 'both'});
    core.configuration_version = 'v2';
    let release;
    delayed = mode === 'pending' && new Promise(done => { release = done; });
    await page.goto(origin + '/agenten/running');
    if (mode === 'settings') {
      await page.locator('[data-memory-settings]').first().click();
      await page.locator('[data-memory-mode]').selectOption('none');
      await page.evaluate(() => { window.staleSave = document.querySelector('[data-memory-save]'); });
    } else if (mode === 'result') {
      await page.locator('[data-run-result]').click();
      await page.locator('[data-result-text]').waitFor();
    } else {
      await page.getByRole('button', {name: 'Merksätze'}).first().click();
      if (!delayed) await page.getByText('Synthetic private').waitFor();
    }
    const poll = async () => {
      const received = page.waitForResponse(url);
      await page.clock.fastForward(4100);
      await received;
      await page.clock.runFor(100);
    };
    if (mode === 'notes') await page.locator('#memory-content').fill('Entwurf');
    await poll();
    if (mode === 'notes') assert.equal(await page.locator('#memory-content').inputValue(), 'Entwurf');
    assert.equal(await page.locator('dialog[open]').count(), 1);
    failure = reason;
    if (reason === 'revoke') {
      Object.assign(agent, {profile_version: 3, memory_mode: 'none'});
      core.configuration_version = 'v3';
    }
    await poll();
    await page.locator('dialog[open]').waitFor({state: 'detached'});
    release?.();
    await page.evaluate(() => {
      window.staleSave?.click();
      document.querySelector('#memory-content').value = 'synthetic';
      document.querySelector('#memory-form').dispatchEvent(new Event('submit', {cancelable: true}));
    });
    await page.clock.runFor(100);
    assert.equal(await page.getByText('Synthetic private').count(), 0);
    assert.equal(await page.locator('[aria-label*="Synthetic private"]').count(), 0);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
  }
});

test('unconfirmed saves stay dismissible and cannot repeat', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  await page.clock.install();
  const id = 'system-blueprint-3';
  const agent = {id, blueprint_id: 3, name: 'Test', next_task: null, profile_version: 2, blueprint_version: 1,
    memory_mode: 'both', allow_task_context: false, last_run: null, status: 'ready', runtime_reason_code: null,
    runtime_verified: true, running: false};
  const core = {schema: 'bach.core-system-agents.v1', agents: [agent], configuration_version: 'v2',
    memory_modes: ['none', 'both'], task_context_supported: true};
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: core}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  for (const phase of ['headers', 'body', 'readback', 'escape', '500', 'stale']) {
    await page.goto(origin + '/agenten/running');
    await page.locator('[data-memory-settings]').click();
    await page.locator('[data-memory-mode]').selectOption('none');
    await page.evaluate(phase => {
      const real = window.fetch;
      window.writes = 0;
      const wait = new Promise(() => {});
      window.fetch = async (path, options) => {
        if (path.endsWith('/memory-mode')) {
          window.writes++;
          if (phase === 'headers' || phase === 'escape') return wait;
          if (phase === 'body') return {ok: true, json: () => wait};
          if (phase === '500') return Response.json({}, {status: 500});
          return Response.json({slot_id: 'system-blueprint-3', configuration_version: 'v3',
            profile_version: phase === 'stale' ? 2 : 3, memory_mode: 'none', allow_task_context: false});
        }
        if (phase === 'readback' && path.endsWith('core-agents')) return wait;
        return real(path, options);
      };
    }, phase);
    await page.locator('[data-memory-save]').click();
    if (phase === 'escape') await page.keyboard.press('Escape');
    await page.clock.fastForward(8100);
    await page.getByText('Speicherung nicht bestätigt.', {exact: false}).first().waitFor({state: 'attached'});
    if (phase !== 'escape') await page.getByRole('button', {name: 'Schließen'}).click();
    await page.locator('[data-agents-error]').filter({hasText: 'Speicherung nicht bestätigt.'}).waitFor();
    assert.equal(await page.locator('[data-memory-settings]').count(), 0);
    assert.equal(await page.evaluate(() => window.writes), 1);
  }
});

test('a stale list after a verified revocation cannot restore old notes or another missing agent', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', endpoints: [
    {method: 'GET', path: '/api/system/core-agents'}, {method: 'GET', path: '/api/agents/{id}/memory', available: true},
  ]});
  const id = 'system-blueprint-3';
  const base = {id, blueprint_id: 3, name: 'Forschung', next_task: null, blueprint_version: 1,
    allow_task_context: false, last_run: null, status: 'ready', runtime_reason_code: null,
    runtime_verified: true, running: false};
  let posts = 0, reads = 0;
  await page.route(origin + '/api/system/core-agents', route => {
    const v = [2, 3, 2, 4][reads++] ?? 4;
    const agents = [{...base, profile_version: v, memory_mode: v === 2 ? 'both' : 'none'}];
    if (reads === 1) agents.push({...agents[0], id: 'system-blueprint-4', blueprint_id: 4, name: 'Archiv'});
    return route.fulfill({json: {schema: 'bach.core-system-agents.v1', agents, configuration_version: 'v' + v,
      memory_modes: ['none', 'both'], task_context_supported: true}});
  });
  await page.route(origin + '/api/agent-studio/blueprints', r => r.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  await page.route(origin + '/api/agents/' + id + '/memory-mode', r => {
    posts++;
    return r.fulfill({json: {slot_id: id, profile_version: 3, memory_mode: 'none', allow_task_context: false, configuration_version: 'v3'}});
  });
  await page.goto(origin + '/agenten/running');
  await page.locator('[data-memory-settings]').first().click();
  await page.locator('[data-memory-mode]').selectOption('none');
  await page.locator('[data-memory-save]').click();
  await page.getByText('Ein veraltetes Profil', {exact: false}).waitFor();
  assert.equal(await page.locator('[data-agents-list] > li').count(), 0);
  await page.locator('[data-agents-refresh]').click();
  await page.locator('[data-memory-settings]').waitFor();
  assert.equal(await page.locator('[data-agents-list] > li').count(), 1);
  assert.equal(await page.getByRole('button', {name: 'Merksätze'}).count(), 0);
  assert.equal(posts, 1);
});
