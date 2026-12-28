// Life must match the paired workspace and never try a hidden legacy route.
import test from 'node:test';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const read = (path, extra = {}) => ({method: 'GET', path, available: true, ...extra});
const mine = [
  read('/api/tasks', {assigned_to_filters: ['user']}),
  ...[['POST', '/api/tasks'], ['PATCH', '/api/tasks/{id}']].map(([method, path]) =>
    ({method, path, available: true, assignee_kinds: ['agent', 'text']})),
];
const selections = [read('/api/life/overview'), read('/api/life/finance'), read('/api/agenda'), read('/api/agenda/export')];
const original = {id: 82, version: 1, title: 'Book fair', description: 'Saturday', status: 'open',
  priority: 'normal', assignee: 'user', assignee_kind: 'text'};
async function fixture(t, {endpoints = mine, width = 320, lang = 'de', reply, status = 200} = {}) {
  const page = await open(t, '/help', {host: 'mile201', width, endpoints});
  page.setDefaultTimeout(4500);
  const calls = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(lang => {
    localStorage.setItem('bach_device_token', 'fictional-a');
    localStorage.setItem('bach-lang', lang);
  }, lang);
  await page.route(origin + '/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname, method = req.method();
    if (path === '/api/gui/capabilities') return route.fulfill({status, json: status !== 200 ? {} : {
      schema: 'mile201.gui.capabilities.v1', system: {id: 'mile201'}, schema_version: 13, endpoints,
      gui: {integrity_verified: true, release_pin_verified: true, files_verified: 46},
      pages: ['/life', '/tasks'].map(path => ({path, status: 'configured'})),
    }});
    if (path.startsWith('/api/gui/')) return route.fallback();
    const body = req.postData() ? req.postDataJSON() : undefined;
    calls.push({path, method, query: Object.fromEntries(url.searchParams), body});
    if (path === '/api/calendar/events') return route.fulfill({json: {events: [], count: 0}});
    if (path === '/api/calendar/profiles') return route.fulfill({json: {profiles: []}});
    const custom = reply?.(calls.at(-1));
    if (custom) return route.fulfill(custom);
    return route.fallback();
  });
  t.after(() => assert.deepEqual(errors, []));
  return {page, calls, related: () => calls.filter(({path}) =>
    /^\/api\/(?:financial|tasks|life|agenda|personal|agents)(?:\/|$)/.test(path))};
}

{
  for (const [lang, width] of [['de', 320], ['en', 1440], ['ar', 390]]) {
    test('personal editor lists, creates and reopens only text assignments ' + lang, async t => {
      if (!browser) return t.skip('Playwright Chromium is unavailable');
      const records = [{...original}];
      const {page, related} = await fixture(t, {lang, width, reply({path, method, body}) {
        if (path === '/api/tasks' && method === 'GET') return {json: {ok: true, tasks: records}};
        if (path === '/api/tasks' && method === 'POST') {
          records.unshift({...body, version: 1, id: 83});
          return {status: 201, json: {ok: true, task: records[0]}};
        }
        if (path === '/api/tasks/83') {
          if (method === 'PATCH') records[0] = {...records[0], ...body, version: 2};
          return {json: {ok: true, task: records[0]}};
        }
      }});
      await page.goto(origin + '/life?tab=aufgaben');
      const root = page.locator('#pane-aufgaben [data-mile201-tasks]');
      await root.getByText('Book fair', {exact: true}).waitFor();
      assert.equal(await page.locator('[data-tab="aufgaben"].active').isVisible(), true);
      assert.equal(await page.locator('#filter-user-tasks-status').isVisible(), false);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      await root.locator('[data-new]').click();
      assert.equal(await root.locator('[data-assignment]').isVisible(), false);
      assert.equal(await root.locator('[name=assignee]').isVisible(), false);
      await root.locator('[name=title]').fill('Kräuter säen');
      await root.locator('[data-save]').click();
      await root.locator('[data-toggle]:visible').waitFor();
      await root.locator('[data-close]').click();
      await root.getByText('Kräuter säen', {exact: true}).click();
      await root.locator('[name=description]:enabled').fill('Heute');
      await root.locator('[data-save]').click();
      await root.locator('[data-toggle]:enabled').waitFor();
      await root.locator('[data-close]').click();
      const writes = related().filter(x => x.method !== 'GET');
      assert.deepEqual(writes.map(r => r.method), ['POST', 'PATCH']);
      assert.equal(writes[0].body.assignee, 'user');
      assert.equal(writes[0].body.assignee_kind, 'text');
      assert.deepEqual(writes[1].body, {description: 'Heute', expected_version: 1});
      assert.ok(related().filter(x => x.method === 'GET' && x.path === '/api/tasks').length >= 3);
      assert.ok(related().every(x => x.path === '/api/tasks/83' ||
        (x.path === '/api/tasks' && (x.method === 'POST' || x.query.assigned_to === 'user'))));
    });
  }

  test('unknown, hidden and malformed tab links cannot issue requests on the native host', async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {page, related} = await fixture(t, {endpoints: [mine[0], {...selections[0], available: false}]});
    for (const name of ['aufgaben', 'finanzen', 'gesundheit', 'balance', 'not-here', '"]']) {
      await page.goto(origin + '/life?tab=' + encodeURIComponent(name));
      await page.locator('#life-tab-notice').waitFor();
      assert.equal(await page.locator('[data-tab="kalender"].active').isVisible(), true);
      assert.equal(await page.locator('#pane-kalender').isVisible(), true);
      assert.deepEqual(related(), []);
    }
  });

  test('an unresolved host never activates shared task buttons', async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {page, related} = await fixture(t, {status: 503});
    await page.goto(origin + '/life?tab=aufgaben');
    await page.locator('#life-tab-notice').waitFor();
    await page.locator('[data-tab="aufgaben"]').evaluate(button => button.click());
    assert.deepEqual(related(), []);
  });

  test('personal work is lazy, rejects a mixed response and never edits a reassigned task', async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const other = {...original, assignee_kind: 'agent', title: 'Not mine'};
    const {page, related} = await fixture(t, {reply: ({path}) => {
      if (path === '/api/tasks') return {json: {ok: true, tasks: [original, other]}};
      if (path === '/api/tasks/82') return {json: {ok: true, task: other}};
    }});
    await page.goto(origin + '/life?tab=selbstmanagement');
    await page.locator('#pane-selbstmanagement').waitFor();
    assert.deepEqual(related(), []);
    await page.locator('[data-tab="aufgaben"]').click();
    await page.locator('[data-mile201-tasks] [data-list-error-icon]:not([hidden])').waitFor({state: 'attached'});
    assert.equal(await page.locator('.mile-task-row').count(), 0);
    await page.goto(origin + '/tasks?assigned_to=user&task=82');
    const root = page.locator('[data-mile201-tasks]');
    await root.locator('[data-detail-error]:visible').waitFor();
    assert.equal(await root.locator('[data-save]').isDisabled(), true);
    assert.equal(await root.locator('[name=title]').inputValue(), '');
    assert.ok(related().every(r => r.method === 'GET' && (r.query.assigned_to === 'user' || r.path === '/api/tasks/82')));
  });


  for (const action of ['return', 'conflict', 'open']) {
    test('personal list drops a reassignment on ' + action, async t => {
      if (!browser) return t.skip('Playwright Chromium is unavailable');
      let mineNow = true;
      const {page, related} = await fixture(t, {reply: ({path, method}) => {
        if (path === '/api/tasks') return {json: {ok: true, tasks: mineNow ? [original] : []}};
        if (path === '/api/tasks/82' && method === 'PATCH') return {status: 409, json: {ok: false}};
        if (path === '/api/tasks/82') return {json: {ok: true, task: mineNow ? original
          : {...original, version: 2, assignee: 'other', title: 'Reassigned outside this view'}}};
      }});
      await page.goto(origin + '/life?tab=aufgaben');
      const root = page.locator('[data-mile201-tasks]');
      const item = root.locator('[data-task-link="82"]');
      await item.waitFor();
      if (action === 'return') {
        await page.locator('[data-tab=selbstmanagement]').click();
        mineNow = false;
        await page.locator('[data-tab=aufgaben]').click();
      } else {
        mineNow = action === 'conflict';
        await item.click();
        if (mineNow) {
          await root.locator('[name=title]').fill('Local draft');
          mineNow = false;
          await root.locator('[data-save]').click();
          await root.locator('[data-reload]').click();
        }
        await root.locator('[data-detail-error]:visible').waitFor();
        assert.equal(await root.locator('[data-save]').isDisabled(), true);
        assert.equal(await root.locator('[name=title]').inputValue(), '');
        await root.locator('[data-close]').click();
      }
      await root.locator('[data-list][aria-busy=false]:not(:has([data-task-link]))').waitFor({state: 'attached'});
      assert.ok(related().filter(r => r.path === '/api/tasks' && r.query.assigned_to === 'user').length >= 2);
      assert.equal(related().filter(r => r.method === 'PATCH').length, action === 'conflict' ? 1 : 0);
      assert.doesNotMatch(await root.innerText(), /Reassigned outside/);
    });
  }

  test('unresolved capabilities leave no active agenda controls or loading prompt', async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {page, related} = await fixture(t, {status: 403});
    await page.goto(origin + '/life');
    await page.locator('#life-tab-notice').waitFor();
    assert.equal(await page.locator('[data-agenda-horizon]:enabled,[data-agenda-export]:enabled').count(), 0);
    assert.doesNotMatch(await page.locator('#life-agenda-status').textContent(), /Lade Agenda/);
    assert.deepEqual(related(), []);
  });

  const finance = {
    accounts: {state: 'measured', total: 122, with_balance: 121},
    credits: {state: 'measured', total: 2, active: 1, unknown: 1},
    subscriptions: {state: 'measured', total: 3, active: 2, confirmed: 1, unconfirmed: 1, unverified: 0, unknown: 0},
    mail: {state: 'not_granted'}, household: {state: 'missing'}, wishlist: {state: 'unavailable'},
  };
  const health = {local_only: true, zero_pii: true, data_source: 'measured', spoon_budget: 7,
    active_entries_count: 0, upcoming_exams_30d: null, last_recorded_at: '2026-03-19'};
  const agenda = {available: true, source: 'agenda_json', count: 1, updated_at: null, horizons: ['short', 'mid', 'long'],
    items: [{id: 'A1', title: 'Bücher/Ideen', priority: 'P1', weight: 96, horizon: 'short',
      status: 'pending', progress: 10, category: 'Plan', deadline: null}]};
  for (const [lang, width] of [['de', 320], ['en', 1440], ['ar', 390]]) {
    test('separate and filter granted Life sources ' + lang, async t => {
      if (!browser) return t.skip('Playwright Chromium is unavailable');
      const {page, related} = await fixture(t, {endpoints: selections, lang, width, reply({path, query}) {
        if (path === '/api/life/finance') return {json: finance};
        if (path === '/api/life/overview') return {json: {health_energy: health}};
        if (path === '/api/agenda') return {json: query.horizon === 'long' ? {...agenda, items: [], count: 0} : agenda};
        if (path === '/api/agenda/export') return {status: 422, json: {detail: 'private-value'}};
      }});
      await page.goto(origin + '/life?tab=finanzen');
      const area = page.locator('#life-finance-counts[data-source="measured"]');
      await area.waitFor();
      assert.match(await area.innerText(), /122/);
      assert.equal(await area.locator('[data-state=not_granted]').count(), 1);
      assert.equal(await area.locator('[data-state=missing]').count(), 1);
      assert.equal(await area.locator('[data-state=unavailable]').count(), 1);
      assert.equal(await page.locator('#finance-wishlist-card').isVisible(), false);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      await page.locator('[data-tab="gesundheit"]').click();
      const energy = page.locator('#health-energy-summary[data-source=measured]');
      await energy.waitFor();
      assert.match(await energy.innerText(), /7\s*\/\s*10/);
      assert.match(await energy.innerText(), /2026-03-19/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
      await page.locator('#life-agenda-panel').getByText('Bücher/Ideen', {exact: true}).waitFor();
      await page.locator('[data-agenda-horizon=long]').click();
      await page.locator('#life-agenda-list:not(:has(.agenda-row))').waitFor();
      await page.locator('[data-agenda-export=pdf]').click();
      await page.locator('#life-agenda-status').getByText(/HTML/).waitFor();
      assert.ok(!(await page.locator('#main-content').innerText()).includes('private-value'));
      const exports = related().filter(c => c.path.endsWith('/export'));
      assert.deepEqual(exports.map(c => c.query), [{format: 'pdf', horizon: 'long', language: lang === 'de' ? 'de' : 'en'}]);
      assert.ok(related().every(c => c.method === 'GET' && selections.some(e => e.path === c.path)));
    });
  }

  test('incomplete or contradictory data never turns into a measurement', async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {page, related} = await fixture(t, {endpoints: selections.slice(0, 3), reply({path}) {
      if (path === '/api/life/finance') return {json: {...finance, accounts: {state: 'measured', total: 0, with_balance: 1}}};
      if (path === '/api/life/overview') return {json: {health_energy: {...health, spoon_budget: 'private-value'}}};
      if (path === '/api/agenda') return {json: {...agenda, count: 0}};
    }});
    await page.goto(origin + '/life?tab=gesundheit');
    await page.locator('#health-energy-summary[data-source=unavailable]').waitFor({state: 'attached'});
    await page.locator('[data-tab=finanzen]').click();
    await page.locator('#life-finance-counts[data-source=unavailable]').waitFor({state: 'attached'});
    assert.equal(await page.locator('#life-agenda-list .agenda-row').count(), 0);
    assert.equal(await page.locator('[data-agenda-export]:visible').count(), 0);
    await page.locator('[data-agenda-export=pdf]').evaluate(button => button.click());
    assert.equal(related().filter(r => r.path.endsWith('/export')).length, 0);
    assert.ok(!(await page.locator('#main-content').textContent()).includes('private-value'));
  });

  test('empty approved sources are distinct from unavailable sources', async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {page} = await fixture(t, {endpoints: selections.slice(0, 2), reply({path}) {
      if (path === '/api/life/finance') return {json: {...finance, accounts: {state: 'measured', total: 0, with_balance: 0}}};
      if (path === '/api/life/overview') return {json: {health_energy: {local_only: true, zero_pii: true,
        data_source: 'empty_configured', reason_code: 'health_store_not_created_yet'}}};
    }});
    await page.goto(origin + '/life?tab=gesundheit');
    await page.locator('#health-energy-summary[data-source=empty_configured]').waitFor({state: 'attached'});
    assert.doesNotMatch(await page.locator('#health-provider-status').innerText(), /CLI|medizin-daten/);
    await page.locator('[data-tab=finanzen]').click();
    await page.locator('#life-finance-counts[data-source=measured]').waitFor();
    assert.match(await page.locator('#life-finance-counts [data-section=accounts]').innerText(), /0/);
  });

  for (const flags of [{ok: false}, {success: null}, {ok: true, success: 0}, {ok: false, success: true}]) {
    test('an invalid success marker blocks measured Life results ' + JSON.stringify(flags), async t => {
      if (!browser) return t.skip('Playwright Chromium is unavailable');
      const {page} = await fixture(t, {endpoints: selections, reply({path}) {
        if (path === '/api/life/overview') return {json: {...flags, health_energy: health}};
        if (path === '/api/agenda') return {json: {...agenda, ...flags}};
      }});
      await page.goto(origin + '/life?tab=gesundheit');
      await page.locator('#health-energy-summary:is([data-source=measured],[data-source=unavailable])')
        .waitFor({state: 'attached'});
      assert.equal(await page.locator('#health-energy-summary').getAttribute('data-source'), 'unavailable');
      await page.locator('#life-agenda-status').getByText(/nicht|unavailable/i).waitFor();
      assert.equal(await page.locator('[data-agenda-export]:enabled').count(), 0);
      assert.equal(await page.locator('#life-agenda-list .agenda-row').count(), 0);
    });
  }

  test('a previous export failure cannot overwrite the result of a new filter', async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {page} = await fixture(t, {endpoints: selections, reply({path}) {
      if (path === '/api/agenda') return {json: {...agenda, ok: true, success: true}};
    }});
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    await page.route(origin + '/api/agenda/export?*', async route => {
      await pending;
      await route.abort('failed');
    });
    try {
      await page.goto(origin + '/life?tab=selbstmanagement');
      const requested = page.waitForRequest(r => r.url().includes('/api/agenda/export?'));
      await page.locator('[data-agenda-export=md]').click();
      await requested;
      const response = page.waitForResponse(r => r.url().includes('/api/agenda?horizon=short'));
      await page.locator('[data-agenda-horizon=short]').click();
      await response;
      await page.locator('[data-agenda-export=md]:enabled').waitFor();
      const status = page.locator('#life-agenda-status');
      const latest = await status.innerText();
      const failed = page.waitForEvent('requestfailed', r => r.url().includes('/api/agenda/export?'));
      release();
      await failed;
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await status.innerText(), latest);
    } finally { release(); }
  });

  test('revoked export access requires a fresh agenda read before retrying', async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {page, related} = await fixture(t, {endpoints: selections, reply({path}) {
      if (path === '/api/agenda') return {json: agenda};
      if (path === '/api/agenda/export') return {status: 403, json: {ok: false}};
    }});
    await page.goto(origin + '/life?tab=selbstmanagement');
    await page.locator('[data-agenda-export=html]').click();
    await page.locator('#life-agenda-status').getByText(/403/).waitFor();
    assert.equal(await page.locator('[data-agenda-export]:enabled').count(), 0);
    await page.locator('[data-agenda-horizon=short]').click();
    await page.locator('[data-agenda-export=md]:enabled').waitFor();
    assert.equal(related().filter(r => r.path === '/api/agenda/export').length, 1);
  });
}

function taskReply({path, method}) {
  if (method !== 'GET') return;
  const rows = [original, {...original, id: 83, title: 'Bike check'}];
  if (path === '/api/tasks') return {json: {ok: true, tasks: rows}};
  const task = rows.find(row => path === '/api/tasks/' + row.id);
  if (task) return {json: {ok: true, task}};
}

for (const [url, width] of [
  ['/tasks?assigned_to=user&status=open&task=82', 320],
  ['/tasks?status=open&id=82', 1440],
  ['/life?tab=aufgaben&status=open&task=82', 390],
]) {
  for (const action of ['button', 'escape']) {
    test('closing a task clears the current URL before an immediate reload: ' + action + ' ' + url, async t => {
      if (!browser) return t.skip('Playwright Chromium is unavailable');
      const {page, calls} = await fixture(t, {width, reply: taskReply});
      await page.goto(origin + url);
      const root = page.locator('[data-mile201-tasks]');
      await root.locator('[data-task-link="82"]').waitFor({state: 'attached'});
      await root.locator('dialog[open] [name=title]:enabled').waitFor();
      const observed = await root.evaluate((el, action) => {
        const dialog = el.querySelector('dialog[open]');
        if (action === 'button') el.querySelector('[data-close]').click();
        else dialog.requestClose();
        return [dialog.open, location.search];
      }, action);
      assert.equal(observed[0], false);
      const expected = new URL(origin + url);
      expected.searchParams.delete('task');
      expected.searchParams.delete('id');
      assert.equal(observed[1], expected.search);
      await page.reload();
      await root.locator('[data-task-link="82"]').waitFor();
      assert.equal(await root.locator('dialog[open]').count(), 0);
      assert.equal(calls.filter(({path}) => path === '/api/tasks/82').length, 1);
      assert.equal(calls.filter(({method}) => method !== 'GET').length, 0);
    });
  }
}

test('a queued close event cannot clear the next task or its edit state', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, calls} = await fixture(t, {reply: taskReply});
  await page.goto(origin + '/tasks?assigned_to=user&task=82');
  const root = page.locator('[data-mile201-tasks]');
  await root.locator('[data-task-link="83"]').waitFor({state: 'attached'});
  await root.locator('dialog[open] [name=title]:enabled').waitFor();
  await root.evaluate(el => new Promise(resolve => {
    el.querySelector('dialog[open]').addEventListener('close', () => resolve(), {once: true});
    el.querySelector('[data-close]').click();
    el.querySelector('[data-task-link="83"]').click();
  }));
  assert.equal(new URL(page.url()).searchParams.get('task'), '83');
  const title = root.locator('dialog[open] [name=title]:enabled');
  await title.waitFor();
  assert.equal(await title.inputValue(), 'Bike check');
  assert.equal(await root.locator('dialog[open] [data-save]').isDisabled(), true);
  await title.fill('Bike check tomorrow');
  assert.equal(await root.locator('dialog[open] [data-save]').isEnabled(), true);
  await page.keyboard.press('Escape');
  await root.locator('dialog').first().waitFor({state: 'hidden'});
  assert.equal(new URL(page.url()).searchParams.has('task'), false);
  assert.equal(calls.filter(({method}) => method !== 'GET').length, 0);
});
