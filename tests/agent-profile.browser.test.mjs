import assert from 'node:assert/strict';
import test from 'node:test';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const id = 'system-blueprint-3';
const endpoint = (method, tail) => ({method, available: true, path: '/api/agents/{id}/' + tail});
const names = endpoint('POST', 'display-name');
const show = endpoint('GET', 'skill-actions');
const perform = endpoint('POST', 'skill-actions');
const offer = {
  source_ref: 'skill:demo:review', revision: 'a'.repeat(40), mode: 'Read', provider: 'local',
  label: '<b>Fixture</b>', profile_version: 2, blueprint_version: 1, approval_id: 'a'.repeat(32),
};

async function setup(t, endpoints, en = false) {
  const page = await open(t, '/help', {host: 'mile201', width: en ? 1280 : 320, height: 814, endpoints: [
    {method: 'GET', path: '/api/system/core-agents', available: true}, ...endpoints,
  ]});
  if (en) await page.addInitScript(() => localStorage.setItem('bach-lang', 'en'));
  const errors = [], writes = [];
  page.on('pageerror', error => errors.push(error.message));
  const agent = {id, blueprint_id: 3, name: 'Nora', display_name: null, next_task: null,
    profile_version: 2, blueprint_version: 1, memory_mode: 'none', allow_task_context: true,
    last_run: null, status: 'ready', runtime_reason_code: null, runtime_verified: true, running: false};
  const core = {schema: 'bach.core-system-agents.v1', agents: [agent], configuration_version: 'v2'};
  const state = {pending: [offer], recent: []};
  await page.route(origin + '/api/system/core-agents', r => r.fulfill({json: core}));
  await page.route(origin + '/api/agent-studio/blueprints', r => r.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  await page.route(origin + '/api/agents/' + id + '/display-name', r => {
    const body = r.request().postDataJSON();
    writes.push(body);
    core.configuration_version = 'v3';
    Object.assign(agent, {profile_version: 3, name: body.display_name || 'Nora', display_name: body.display_name});
    return r.fulfill({json: {slot_id: id, profile_version: 3, name: agent.name,
      display_name: agent.display_name, configuration_version: 'v3'}});
  });
  const actions = origin + '/api/agents/' + id + '/skill-actions';
  await page.route(actions, async r => {
    if (r.request().method() === 'GET') return r.fulfill({json: state});
    writes.push(r.request().postDataJSON());
    const item = {...offer, assignment_id: 'c'.repeat(32), status: 'completed', outcome: 'idle'};
    delete item.approval_id;
    Object.assign(state, {pending: [], recent: [item]});
    await new Promise(resolve => setTimeout(resolve, 70));
    await r.fulfill({json: item});
  });
  await page.goto(origin + '/agenten/running');
  const row = page.locator('[data-agents-list] li').filter({hasText: 'Nora'}).first();
  await row.waitFor({timeout: 5000});
  const button = row.locator('[data-agent-profile]');
  const panel = page.locator('dialog[data-profile-panel][open]');
  return {page, row, button, panel, actions, state, agent, core, errors, writes};
}

for (const en of [false, true]) test('owner edits the name and confirms one read on ' + (en ? 'EN' : 'DE'), async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, button, panel, writes, errors} = await setup(t, [names, show, perform], en);
  await button.click({timeout: 3000});
  await panel.getByText('<b>Fixture</b>', {exact: true}).waitFor();
  assert.equal(await panel.locator('b').count(), 0);
  assert.match(await panel.innerText(), en ? /Display name/ : /Anzeigename/);
  assert.match(await page.locator('[data-agents-list]').innerText(), /Nora[\s\S]*Agent 3\b/);
  assert.match(await panel.innerText(), /Nora \(Agent 3\)/);
  assert.match(await panel.innerText(), /skill:demo:review/);
  assert.equal(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
  assert.ok(await panel.evaluate(el => [...el.querySelectorAll('button')].every(b => b.getBoundingClientRect().height >= 44)));
  const once = panel.locator('[data-confirm-read]');
  assert.deepEqual(writes, []);
  await once.evaluate(b => { b.click(); b.click(); });
  await panel.locator('[data-read-receipt]').waitFor();
  assert.deepEqual(writes, [{approval_id: 'a'.repeat(32), confirm: true}]);
  assert.match(await panel.innerText(), en ? /Idle/ : /Keine offenen Aufrufe/);
  assert.equal(await once.count(), 0);
  const input = panel.locator('[data-display-name]');
  await input.fill('system-blueprint-77');
  assert.equal(await panel.locator('[data-name-save]').isDisabled(), true);
  await input.fill('Elif');
  await panel.locator('[data-name-save]').click();
  await page.locator('[data-agents-list] h3').filter({hasText: 'Elif'}).waitFor();
  assert.match(await page.locator('[data-agents-list]').innerText(), /Elif[\s\S]*Agent 3\b/);
  assert.deepEqual(writes[1], {configuration_version: 'v2', display_name: 'Elif'});
  assert.equal(await panel.count(), 0);
  assert.deepEqual(errors, []);
});

test('older hosts receive no profile actions or extra reads', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const ui = await setup(t, [perform, {...names, available: false}]);
  assert.equal(await ui.button.count(), 0);
  assert.deepEqual(ui.writes, []);
});

test('a late read cannot repaint a closed panel and device denial removes the list', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, panel, button, actions, writes, errors} = await setup(t, [show, perform]);
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let first = true;
  await page.route(actions, async r => {
    if (first) {
      first = false;
      await held;
      return r.fulfill({json: {pending: [offer], recent: []}}).catch(() => {});
    }
    await r.fulfill({status: 401, json: {}});
  });
  const hit = page.waitForRequest(actions);
  await button.click({timeout: 3000});
  await hit;
  await page.keyboard.press('Escape');
  await panel.waitFor({state: 'detached'});
  release();
  await button.click();
  await page.locator('[data-agents-list] li').first().waitFor({state: 'detached'});
  assert.equal(await panel.count(), 0);
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
});

test('a revoked offer never sends a second confirmation or shows invented success', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, panel, button, actions, writes} = await setup(t, [show, perform]);
  await page.route(actions, async r => {
    if (r.request().method() === 'GET') return r.fallback();
    writes.push(r.request().postDataJSON());
    return r.fulfill({status: 409, json: {detail: 'agent_role_source_removed'}});
  });
  await button.click({timeout: 3000});
  await panel.locator('[data-confirm-read]').click();
  await panel.getByText(/nicht bestätigt/).waitFor();
  assert.equal(await panel.locator('[data-confirm-read]:enabled').count(), 0);
  assert.equal(await panel.locator('[data-read-receipt]').count(), 0);
  assert.equal(writes.length, 1);
});

test('only unique complete native offers have a confirmation button', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {panel, button, state, errors, writes} = await setup(t, [show, perform]);
  const invalid = [{approval_id: [offer.approval_id]}, {revision: [offer.revision]}, {label: ''},
    {mode: ''}, {provider: ' '}, {source_ref: 'skill:'}, {profile_version: '2'}, {mode: 'A/B'}];
  state.pending = [offer, {...offer, label: 'Duplicate'}, ...invalid.map((fields, i) => ({
    ...offer, approval_id: (i + 1).toString(16).repeat(32), ...fields,
  })), {...offer, approval_id: 'b'.repeat(32), label: 'Valid'}];
  await button.click();
  await panel.getByRole('button', {name: /Valid/}).waitFor();
  assert.equal(await panel.locator('[data-confirm-read]').count(), 1);
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
});

test('one completed read needs consistent offer, response and exactly one matching receipt', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, panel, actions, button, errors, writes} = await setup(t, [show, perform]);
  const start = {...offer, assignment_id: '300504f6-39d3-473d-a193-eaf7bc329dcd', status: 'completed', outcome: 'idle'};
  delete start.approval_id;
  let next, response;
  await page.route(actions, async r => {
    if (r.request().method() === 'GET') return r.fulfill({json: next || {pending: [offer], recent: []}});
    writes.push(r.request().postDataJSON());
    next = {pending: [], recent: response.recent};
    return r.fulfill({json: response.result});
  });
  const changed = [{profile_version: 3}, {blueprint_version: 2}, {provider: 'other'}, {mode: 'write'},
    {revision: 'b'.repeat(40)}, {source_ref: 'skill:demo:other'}, {label: 'Other'}];
  const scenarios = [
    ...changed.map(delta => [start, [{...start, ...delta}]]),
    ...[{label: 'Other'}, {outcome: null}, {outcome: 'other'}, {outcome: undefined},
      {assignment_id: 7}, {assignment_id: [start.assignment_id]}].map(delta =>
      [{...start, ...delta}, [{...start, ...delta}]]),
    [start, [start, {...start, outcome: 'ok'}]],
    [start, [start, start]], [start, [{...start, outcome: 'pending'}]],
    ...[{ok: false}, {success: false}, {slot_id: 'other'}, {approval_id: 'e'.repeat(32)}].flatMap(delta => [
      [start, [{...start, ...delta}]], [{...start, ...delta}, [start]],
    ]),
    [start, [{...start, started_at: '2026-03-04T10:01:02Z'}]],
    [{...start, ended_at: '2026-03-04T10:01:02Z'}, [start]],
    [start, [start], true],
  ];
  const bad = [];
  for (const [result, recent, ok = false] of scenarios) {
    response = {result, recent};
    next = null;
    await button.click();
    await panel.locator('[data-confirm-read]').click();
    await panel.getByText(/^Leseaktion (nicht )?bestätigt/).waitFor({timeout: 3000});
    const message = await panel.locator('[role=status]').innerText();
    if (message.startsWith('Leseaktion bestätigt.') !== ok) bad.push({result, recent, message});
    await page.keyboard.press('Escape');
    await panel.waitFor({state: 'hidden'});
  }
  assert.equal(writes.length, scenarios.length);
  assert.deepEqual(errors, []);
  assert.equal(bad.length, 0, 'incorrect confirmations: ' + bad.length);
});

const propose = endpoint('POST', 'skill-actions/offer');
const reader = {
  source_ref: 'skill:pingpong:pingpong', revision: 'd'.repeat(40),
  profile_version: 2, blueprint_version: 1, label: 'PingPong', mode: 'ListenSync', provider: 'codex',
};

for (const en of [false, true]) test('prepare a status check and separately confirm its receipt ' + (en ? 'EN' : 'DE'), async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, button, panel, actions, state, writes, errors} = await setup(t, [show, perform, propose, names], en);
  Object.assign(state, {pending: [], available_read: reader});
  const prepared = {...reader, approval_id: 'a'.repeat(32)};
  await page.route(actions + '/offer', async route => {
    writes.push(route.request().postDataJSON());
    state.pending = [prepared];
    await new Promise(resolve => setTimeout(resolve, 70));
    await route.fulfill({json: prepared});
  });
  await page.route(actions, async route => {
    if (route.request().method() === 'GET') return route.fulfill({json: state});
    writes.push(route.request().postDataJSON());
    const item = {...reader, assignment_id: 'e'.repeat(32), status: 'completed', outcome: 'pending',
      started_at: '2026-03-04T10:01:02.103500+00:00', ended_at: '2026-03-04T10:01:03.070060+00:00'};
    Object.assign(state, {pending: [], recent: [item]});
    await route.fulfill({json: item});
  });
  await button.click();
  const prepare = panel.locator('[data-prepare-read]');
  const confirm = panel.locator('[data-confirm-read]');
  await prepare.waitFor({timeout: 3000});
  assert.equal(await confirm.count(), 0);
  assert.deepEqual(writes, []);
  await prepare.evaluate(button => {button.click(); button.click();});
  await confirm.waitFor({timeout: 3000});
  assert.equal(await prepare.count(), 0);
  assert.deepEqual(writes, [{source_ref: reader.source_ref, revision: reader.revision, profile_version: 2, blueprint_version: 1}]);
  assert.match(await panel.innerText(), en ? /Check for incoming calls/ : /Eingehende Aufrufe prüfen/);
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 2));
  await confirm.evaluate(button => {button.click(); button.click();});
  await panel.locator('[data-read-receipt]').waitFor({timeout: 3000});
  assert.equal(writes.length, 2);
  assert.deepEqual(writes.at(-1), {approval_id: prepared.approval_id, confirm: true});
  assert.match(await panel.innerText(), en ? /Pending/ : /Ausstehend/);
  assert.equal(await confirm.count(), 0);
  assert.deepEqual(errors, []);
});

test('unavailable, stale or mismatched status checks never grant a confirmation', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, button, panel, actions, state, writes, errors} = await setup(t, [show, perform, propose]);
  const prepare = panel.locator('[data-prepare-read]');
  const confirm = panel.locator('[data-confirm-read]');
  state.pending = [];
  for (const change of [{profile_version: 1}, {mode: 'WriteSync'}, {provider: 'other'}, {revision: ''},
    {source_ref: 'skill:other:pingpong'}, {label: 'Unknown'}, {approval_id: 'a'.repeat(32)}]) {
    state.available_read = {...reader, ...change};
    await button.click();
    await panel.getByText('Keine Leseaktion freigegeben.').waitFor({timeout: 3000});
    assert.equal(await prepare.count() + await confirm.count(), 0);
    await page.keyboard.press('Escape');
  }
  assert.deepEqual(writes, []);
  state.available_read = reader;
  const item = {...reader, approval_id: 'f'.repeat(32)};
  for (const changes of [{ok: false}, {mode: 'Other'}, {approval_id: 'x'}, {blueprint_version: 2},
    {success: false}, {label: 'Different'}, {absent: true}, {duplicate: true}]) {
    state.pending = [];
    await page.route(actions + '/offer', async r => {
      writes.push(r.request().postDataJSON());
      state.pending = changes.absent ? [] : changes.duplicate ? [item, item] : [item];
      await r.fulfill({json: {...item, ...changes}});
    }, {times: 1});
    await button.click();
    await prepare.click({timeout: 3000});
    await panel.getByText(/Vorbereitung nicht bestätigt/).waitFor({timeout: 3000});
    assert.equal(await confirm.count() + await prepare.count(), 0);
    await page.keyboard.press('Escape');
  }
  assert.equal(writes.length, 8);
  assert.ok(writes.every(row => !('confirm' in row)));
  assert.deepEqual(errors, []);
});

test('older host with an unknown extension cannot prepare a check', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {button, panel, state, writes} = await setup(t, [show, perform]);
  Object.assign(state, {pending: [], available_read: reader});
  await button.click();
  await panel.getByText('Keine Leseaktion freigegeben.').waitFor({timeout: 3000});
  assert.equal(await panel.locator('[data-prepare-read], [data-confirm-read]').count(), 0);
  assert.deepEqual(writes, []);
});

test('reopening a profile cannot turn ambiguous or stale status offers into confirmations', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, panel, actions, button, state, errors, writes} = await setup(t, [show, perform, propose]);
  const item = {...reader, approval_id: 'f'.repeat(32)};
  const bad = [];
  const cases = [
    [[{...item, approval_id: 'e'.repeat(32)}, item], reader],
    [[item], undefined], [[item], {...reader, revision: 'b'.repeat(40)}],
    ...[{ok: false}, {success: false}, {status: 'interrupted'}, {slot_id: 'other'}, {label: 'Other'},
      {provider: 'other'}, {mode: 'WriteSync'}, {revision: 'a'.repeat(40)}].map(delta => [[{...item, ...delta}], reader]),
  ];
  for (const [i, [pending, available]] of cases.entries()) {
    Object.assign(state, {pending: [], available_read: reader});
    await page.route(actions + '/offer', async r => {
      Object.assign(state, {pending, available_read: available});
      await r.fulfill({json: item});
    }, {times: 1});
    await button.click();
    await panel.locator('[data-prepare-read]').click({timeout: 3000});
    const confirm = panel.locator('[data-confirm-read]');
    const rejected = panel.getByText(/Vorbereitung nicht bestätigt/);
    await confirm.or(rejected).first().waitFor({timeout: 3000});
    if (await confirm.count()) bad.push([i, 'prepared']);
    await page.keyboard.press('Escape');
    await button.click();
    await confirm.or(panel.getByText('Keine Leseaktion freigegeben.')).first().waitFor({timeout: 3000});
    if (await confirm.count()) bad.push([i, 'reopened']);
    await page.keyboard.press('Escape');
  }
  assert.deepEqual(bad, []);
  // The host can still issue separate, non-PingPong approvals.
  state.pending = [item, offer];
  state.available_read = reader;
  await button.click();
  await panel.locator('[data-confirm-read]').nth(1).waitFor({timeout: 3000});
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
});
