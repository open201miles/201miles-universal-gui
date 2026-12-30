// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import test from 'node:test';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';
import {silenceBrowser} from '../scripts/quiet-browser.mjs';

const api = '/api/agent-triggers';
const endpoints = [
  ['/api/system/core-agents'], ['/api/agent-studio/blueprints'], ['/api/scheduler/status'],
  [api], [api, 'POST'], [api + '/{id}'], [api + '/{id}', 'PUT'], [api + '/{id}', 'DELETE'],
].map(([path, method = 'GET']) => ({method, path, available: true, auth: 'device-bearer', kind: method === 'GET' ? 'read' : 'write'}));

function server() {
  const state = {writes: [], reads: [], invalid: [], saved: null, records: new Map(), drop: '', config: 'v'};
  state.install = async page => {
    const headers = {'X-GUI-Auth-Mode': 'device'};
    const reply = (route, json, status = 200) => route.fulfill({headers, json, status});
    const envelope = (route, extra) => reply(route, {
      schema: 'bach.agent-triggers.v1', provider: 'ellmos-scheduler', source: 'external_scheduler', state: 'available', ...extra});
    await page.route(origin + '/api/agent-studio/blueprints', r => reply(r, {blueprints: [], templates: [], tools: [], presets: []}));
    await page.route(origin + '/api/system/core-agents', r => reply(r, {
      configuration_version: state.config, agents: [3, 9].map(n => ({
        id: 'system-blueprint-' + n, blueprint_id: n, name: 'Sina', runtime_reason_code: null, last_run: null, next_task: null,
      })),
    }));
    await page.route(origin + '/api/scheduler/status', r => {
      state.reads.push('status');
      return reply(r, {execution_enabled: true, execution_reason_code: null, supported_executors: ['agent'], appointments: state.saved ? {
        [state.saved.id]: {next_due_at: '2040-10-28T07:00:00+00:00', last: null},
      } : {}});
    });
    await page.route(origin + api + '**', async route => {
      const req = route.request(), method = req.method();
      const id = decodeURIComponent(new URL(req.url()).pathname.split('/')[3] ?? '');
      if (req.headers().authorization !== 'Bearer paired-test') state.invalid.push(method);
      if (method === 'GET') {
        state.reads.push(id || 'list');
        if (id && state.drop === 'get') { state.drop = ''; return route.abort(); }
        return envelope(route, id ? {trigger: state.records.get(id)} : {triggers: [...state.records.values()]});
      }
      const body = req.postDataJSON(), prior = state.records.get(id || body.id);
      state.writes.push([method, id || body.id, body.expected_version]);
      if (method === 'POST' && state.drop === 'before') { state.drop = ''; return route.abort(); }
      if ((prior?.version ?? 0) !== body.expected_version || (prior && prior.id !== id)) return reply(route, {}, 409);
      const version = body.expected_version + 1;
      state.saved = {...(prior ?? body), ...body.changes, version, revision: version,
        ...(method === 'DELETE' ? {enabled: false, deleted: true} : {deleted: false})};
      state.records.set(state.saved.id, state.saved);
      if (method === 'POST' && state.drop === 'post') { state.drop = ''; return route.abort(); }
      return envelope(route, {trigger: state.saved, ack: {configuration_saved: true, readback_verified: true, worker_started: false}});
    });
  };
  return state;
}

async function setup(t, config = endpoints) {
  const context = await browser.newContext({locale: 'de-DE', reducedMotion: 'reduce'});
  await silenceBrowser(context);
  t.after(() => context.close());
  await context.addInitScript(() => {
    if (!localStorage.getItem('bach_device_token')) localStorage.setItem('bach_device_token', 'paired-test');
  });
  const state = server(), errors = [];
  const page = async (path, width) => {
    const p = await open(t, '/help', {host: 'mile201', endpoints: config, context, width});
    p.on('pageerror', e => errors.push(e.message));
    await state.install(p);
    await p.goto(origin + path);
    p.setDefaultTimeout(7500);
    const view = p.locator('[data-mile201-schedules]');
    return {p, view, toggle: p.locator('[data-agent-schedules-toggle]'), form: view.locator('form[data-schedules-form]')};
  };
  return {state, errors, page};
}

test('agents and routines edit the same schedule with a single ID and version across both tabs', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {state, errors, page} = await setup(t);
  const a = await page('/agenten/running', 320);
  await a.p.locator('[data-mile201-agents]').waitFor();
  assert.equal(await a.toggle.isVisible(), true, 'the agent page has an inline schedule control');
  assert.deepEqual(state.reads, []);
  await a.toggle.click();
  await a.view.locator('[data-schedules-briefing]').waitFor();
  assert.equal(new URL(a.p.url()).pathname, '/agenten/running');
  assert.equal(await a.p.locator('h1:visible').count(), 1);
  assert.equal(await a.p.locator('[data-mile201-schedules]').count(), 1);
  assert.equal(await a.p.locator('[data-mile201-agents] [data-mile201-schedules]').count(), 0);
  assert.ok(await a.view.evaluate(e => e.getBoundingClientRect().top < innerHeight));
  assert.equal(await a.toggle.getAttribute('aria-expanded'), 'true');
  assert.deepEqual([...state.reads].sort(), ['list', 'status']);
  const b = await page('/routinen', 1440);
  await b.view.locator('[data-schedules-add]').waitFor();
  await a.view.locator('[data-schedules-briefing]').click();
  assert.equal(await a.form.locator('[name=agent] option').count(), 2);
  await a.form.locator('[name=agent]').selectOption('system-blueprint-9');
  await a.form.locator('[name=title]').fill('Kleine Runde');
  await a.form.locator('[type=submit]').click();
  await b.view.getByText('Kleine Runde', {exact: true}).first().waitFor();
  const id = state.saved.id;
  assert.equal(state.saved.agent_id, 'system-blueprint-9');
  assert.match(await b.view.innerText(), /Sina \(Agent 9\)/);
  await b.view.locator('[data-key="edit' + id + '"]').click();
  await b.form.locator('[name=title]').fill('Zweite Runde');
  await b.form.locator('[type=submit]').click();
  await a.view.getByText('Zweite Runde', {exact: true}).first().waitFor();
  const pause = view => view.locator('[data-key="pause' + id + '"]');
  await pause(a.view).click();
  await b.view.getByRole('button', {name: 'Fortsetzen'}).waitFor();
  assert.equal(state.saved.enabled, false);
  await pause(b.view).click();
  await a.view.getByRole('button', {name: 'Pausieren'}).waitFor();
  assert.equal(state.saved.enabled, true);
  assert.equal(await a.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await a.view.locator('[data-schedules-return]').click();
  assert.equal(await a.view.isVisible(), false);
  assert.equal(await a.toggle.evaluate(e => document.activeElement === e), true);
  await a.toggle.click();
  await a.view.getByText('Zweite Runde', {exact: true}).first().waitFor();
  a.p.once('dialog', d => d.accept());
  await a.view.locator('[data-key="remove' + id + '"]').click();
  await b.view.getByText('Du hast noch keinen Zeitplan.').waitFor();
  assert.equal(state.saved.deleted, true);
  assert.deepEqual(state.writes, ['POST', 'PUT', 'PUT', 'PUT', 'DELETE'].map((m, n) => [m, id, n]));
  assert.deepEqual(state.invalid, []);
  assert.deepEqual(errors, []);
});

for (const drop of ['post', 'get', 'before']) {
  test('uncertain creation keeps one draft and one ID after lost ' + drop, async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {state, errors, page} = await setup(t);
    const a = await page(drop === 'get' ? '/routinen' : '/agenten/running', 390);
    if (drop !== 'get') await a.toggle.click();
    await a.view.locator('[data-schedules-briefing]').click();
    await a.form.locator('[name=agent]').selectOption('system-blueprint-9');
    await a.form.locator('[name=title]').fill('Einmal anlegen');
    const save = a.form.locator('[type=submit]');
    const alert = a.form.locator('[data-schedules-form-error]');
    state.drop = drop;
    await save.click();
    await alert.waitFor();
    assert.equal(state.records.size, drop === 'before' ? 0 : 1);
    const id = state.writes[0][1];
    await save.click();
    if (drop === 'before') {
      await a.form.waitFor({state: 'hidden'});
      assert.deepEqual(state.writes, [['POST', id, 0], ['POST', id, 0]]);
    } else {
      await a.p.waitForFunction(() => document.querySelector('[data-schedules-dialog]').open === false ||
        !document.querySelector('[data-schedules-form-error]').hidden);
      assert.equal(state.records.size, 1, 'a lost response must not create another schedule');
      assert.deepEqual(state.writes, [['POST', id, 0]]);
      assert.equal(await save.isDisabled(), true);
      assert.equal(await a.form.locator('[name=title]').inputValue(), 'Einmal anlegen');
      await a.view.locator('[data-schedules-close]').click();
    }
    await a.view.getByText('Einmal anlegen', {exact: true}).first().waitFor();
    assert.deepEqual([...state.records.keys()], [id]);
    assert.equal(state.saved.agent_id, 'system-blueprint-9');
    assert.deepEqual(state.invalid, []);
    assert.deepEqual(errors, []);
  });
}

for (const changed of [false, true]) {
  test('refresh failure blocks the draft until its agent is rechecked, changed=' + changed, async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {state, errors, page} = await setup(t);
    const a = await page('/agenten/running', 320);
    await a.toggle.click();
    const briefing = a.view.locator('[data-schedules-briefing]');
    await briefing.waitFor();
    let entered, release;
    const started = new Promise(resolve => { entered = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    await a.p.route(origin + '/api/scheduler/status', async r => {
      entered();
      await gate;
      await r.fulfill({status: 503, json: {}});
    }, {times: 1});
    await a.view.locator('[data-schedules-refresh]').click();
    await started;
    const save = a.form.locator('[type=submit]');
    let held;
    try {
      await briefing.click();
      await a.form.locator('[name=agent]').selectOption('system-blueprint-9');
      await a.form.locator('[name=title]').fill('Entwurf behalten');
      held = await save.isDisabled();
    } finally { release(); }
    await a.view.locator('[data-schedules-error]').filter({hasText: /konnten nicht geladen/}).waitFor();
    assert.equal(await save.isDisabled(), true, 'the old agent list is unavailable');
    assert.equal(held, true, 'pending refresh must not accept writes');
    await a.form.evaluate(f => f.requestSubmit());
    assert.deepEqual(state.writes, []);
    if (changed) state.config = 'other';
    await a.form.locator('[data-schedules-recheck]').click();
    await a.view.locator('[data-schedules-error]').filter({hasText: /konnten nicht geladen/}).waitFor({state: 'hidden'});
    assert.equal(await a.form.locator('[name=title]').inputValue(), 'Entwurf behalten');
    assert.equal(await a.form.locator('[name=agent]').inputValue(), 'system-blueprint-9');
    assert.equal(await save.isDisabled(), changed);
    if (!changed) {
      await save.click();
      await a.form.waitFor({state: 'hidden'});
      assert.equal(state.saved.agent_id, 'system-blueprint-9');
    } else await a.form.evaluate(f => f.requestSubmit());
    assert.equal(state.writes.length, changed ? 0 : 1);
    assert.deepEqual(state.invalid, []);
    assert.deepEqual(errors, []);
  });
}

for (const stage of ['POST', 'readback', 'list']) {
  test('an unresponsive ' + stage + ' releases the modal without losing its draft ID', async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {state, errors, page} = await setup(t);
    const a = await page('/agenten/running', 390);
    await a.toggle.click();
    await a.view.locator('[data-schedules-briefing]').click();
    const save = a.form.locator('[type=submit]');
    const alert = a.form.locator('[data-schedules-form-error]');
    const close = a.view.locator('[data-schedules-close]');
    await a.form.locator('[name=title]').fill('Nicht vergessen');
    if (stage === 'list') {
      state.drop = 'before';
      await save.click();
      await alert.waitFor();
    }
    let release, enter, attempted;
    const pending = new Promise(resolve => { release = resolve; });
    const waiting = new Promise(resolve => { enter = resolve; });
    const target = origin + api + (stage === 'readback' ? '/*' : '');
    await a.p.route(target, async r => {
      attempted = stage === 'POST' ? r.request().postDataJSON().id : state.writes[0][1];
      enter();
      await pending;
      await r.abort().catch(() => {});
    }, {times: 1});
    try {
      await save.click();
      await waiting;
      await a.p.keyboard.press('Escape');
      assert.equal(await a.form.isVisible(), true);
      assert.equal(await close.isDisabled(), true);
      await alert.waitFor({timeout: 12500});
      assert.equal(await save.isEnabled(), true);
      assert.equal(await close.isEnabled(), true);
      assert.equal(await a.form.locator('[name=title]').inputValue(), 'Nicht vergessen');
      assert.equal(state.writes.length, stage === 'POST' ? 0 : 1);
    } finally { release(); }
    await save.click();
    if (stage === 'readback') {
      await alert.waitFor();
      await a.p.keyboard.press('Escape');
    }
    await a.form.waitFor({state: 'hidden'});
    await a.view.getByText('Nicht vergessen', {exact: true}).first().waitFor();
    assert.deepEqual([...state.records.keys()], [attempted]);
    assert.deepEqual(state.writes.map(row => row[1]), stage === 'list' ? [attempted, attempted] : [attempted]);
    assert.deepEqual(state.invalid, []);
    assert.deepEqual(errors, []);
  });
}

for (const path of ['/routinen', '/agenten/running']) {
  test('a second paired device can pause a shared schedule without restarting it on ' + path, async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {state, errors, page} = await setup(t);
    const id = 'other-device';
    state.saved = {id, agent_id: 'system-blueprint-5', executor: 'agent', version: 3, revision: 3,
      enabled: true, deleted: false, authorities: [], schedule: {kind: 'daily', time: '07:00', timezone: 'UTC'},
      payload: {title: 'Gemeinsamer Zeitplan', text: 'Erster Entwurf', include_tasks: false}};
    state.records.set(id, state.saved);
    const a = await page(path, 320);
    if (path !== '/routinen') await a.toggle.click();
    const row = a.view.locator('[data-schedules-list] li').filter({hasText: 'Gemeinsamer Zeitplan'}).first();
    await row.waitFor();
    assert.equal(await row.getByRole('button', {name: 'Bearbeiten'}).count(), 0);
    const pause = row.getByRole('button', {name: 'Pausieren'});
    assert.equal(await pause.count(), 1, 'a shared running schedule needs a reversible action');
    assert.doesNotMatch(await row.innerText(), /nur löschen/);
    await pause.click();
    await pause.waitFor({state: 'detached'});
    assert.equal(state.saved.enabled, false);
    assert.deepEqual(state.writes, [['PUT', id, 3]]);
    assert.equal(await row.getByRole('button', {name: 'Fortsetzen'}).count(), 0);
    assert.equal(await row.getByRole('button', {name: 'Bearbeiten'}).count(), 0);
    assert.equal(await row.getByRole('button', {name: 'Löschen'}).count(), 1);
    assert.equal(await a.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(state.invalid, []);
    assert.deepEqual(errors, []);
  });
}

test('navigation and schedule actions stay disabled until a pause has been read back', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {state, errors, page} = await setup(t);
  const a = await page('/agenten/running', 320);
  await a.toggle.click();
  await a.view.locator('[data-schedules-briefing]').click();
  await a.form.locator('[name=title]').fill('Kleine Runde');
  await a.form.locator('[type=submit]').click();
  const pause = a.view.getByRole('button', {name: 'Pausieren'});
  const back = a.view.locator('[data-schedules-return]');
  const controls = [a.toggle, back, a.view.locator('[data-schedules-refresh]'), a.view.locator('[data-schedules-add]'),
    a.view.locator('[data-schedules-briefing]'), a.view.getByRole('button', {name: 'Bearbeiten'})];
  await pause.waitFor();
  let entered, release;
  const gate = new Promise(resolve => { release = resolve; });
  const blocked = new Promise(resolve => { entered = resolve; });
  await a.p.route(origin + '/api/scheduler/status', async r => {
    entered();
    await gate;
    await r.fallback();
  }, {times: 1});
  await pause.focus();
  try {
    await pause.press('Enter');
    await blocked;
    assert.equal(state.saved.enabled, false);
    assert.equal(await back.isDisabled(), true, 'the return control cannot yet close the panel');
    for (const control of [...controls, pause]) assert.equal(await control.isDisabled(), true);
  } finally { release(); }
  const resume = a.view.getByRole('button', {name: 'Fortsetzen'});
  await resume.waitFor();
  for (const control of [...controls, resume]) assert.equal(await control.isDisabled(), false);
  assert.equal(await resume.evaluate(e => e === document.activeElement), true);
  await back.click();
  assert.equal(await a.toggle.evaluate(e => e === document.activeElement), true);
  assert.deepEqual(state.writes.map(row => row[0]), ['POST', 'PUT']);
  assert.deepEqual(errors, []);
});

test('an edit in the other tab cannot replace an open draft or overwrite a newer revision', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {state, errors, page} = await setup(t);
  const a = await page('/agenten/running', 390);
  await a.toggle.click();
  await a.view.locator('[data-schedules-briefing]').click();
  await a.form.locator('[name=agent]').selectOption('system-blueprint-3');
  await a.form.locator('[name=title]').fill('Eine Fassung');
  await a.form.locator('[type=submit]').click();
  await a.view.getByText('Eine Fassung', {exact: true}).first().waitFor();
  const b = await page('/routinen', 1440);
  await a.view.getByRole('button', {name: 'Bearbeiten'}).click();
  await a.form.locator('[name=title]').fill('Mein Entwurf');
  await b.view.getByRole('button', {name: 'Pausieren'}).click();
  await b.view.getByRole('button', {name: 'Fortsetzen'}).waitFor();
  assert.equal(await a.form.locator('[name=title]').inputValue(), 'Mein Entwurf');
  await a.form.locator('[type=submit]').click();
  await a.view.locator('[data-schedules-form-error]:visible').waitFor();
  assert.equal(state.saved.enabled, false);
  assert.equal(state.saved.version, 2);
  assert.equal(state.saved.payload.title, 'Eine Fassung');
  assert.equal(await a.form.locator('[name=title]').inputValue(), 'Mein Entwurf');
  await a.view.locator('[data-schedules-close]').click();
  await a.view.getByRole('button', {name: 'Fortsetzen'}).waitFor();
  assert.deepEqual(errors, []);
});

test('changing the device closes the inline schedule and discards a pending edit', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {state, page} = await setup(t);
  const a = await page('/agenten/running', 320);
  await a.toggle.click();
  await a.view.locator('[data-schedules-briefing]').click();
  await a.form.locator('[name=title]').fill('Lokaler Entwurf');
  const input = await a.form.locator('[name=title]').elementHandle();
  const peer = await page('/help', 1440);
  await peer.p.evaluate(() => localStorage.setItem('bach_device_token', 'paired-next'));
  await a.toggle.waitFor({state: 'hidden'});
  await a.view.waitFor({state: 'hidden'});
  assert.equal(await a.p.locator('[data-schedules-dialog][open]').count(), 0);
  await a.p.locator('#bach-device-login-needed').waitFor();
  assert.equal(await input.evaluate(node => node.value), '');
  assert.deepEqual(state.writes, []);
});

test('an incomplete or ambiguous device offer does not advertise an inline editor', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  for (const offer of [endpoints.slice(0, -1), [...endpoints, endpoints[2]],
    endpoints.map((e, i) => i === 3 ? {...e, auth: 'none'} : e),
    endpoints.map((e, i) => i === 4 ? {...e, available: false} : e)]) {
    const {state, page} = await setup(t, offer);
    const a = await page('/agenten/running', 390);
    await a.p.locator('[data-mile201-agents]').waitFor();
    assert.equal(await a.toggle.isVisible(), false);
    assert.deepEqual(state.reads, []);
    assert.deepEqual(state.writes, []);
  }
});
