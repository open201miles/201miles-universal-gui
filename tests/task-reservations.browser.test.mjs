import test from 'node:test';
import {silenceBrowser} from '../scripts/quiet-browser.mjs';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const leaseEndpoints = ['', '/renew', '/release'].map(tail => ({
  method: 'POST', path: '/api/tasks/{id}/lease' + tail, available: true, auth: 'device-bearer',
  kind: 'write', protocol: 'mile201.task-lease.v1',
}));
const tasks = [
  {method: 'GET', path: '/api/tasks', available: true, assigned_to_filters: ['user']},
  ...[['POST', '/api/tasks'], ['PATCH', '/api/tasks/{id}']].map(([method, path]) =>
    ({method, path, available: true, assignee_kinds: ['agent', 'text']})),
];
const ends = [...tasks, ...leaseEndpoints];
const free = {resource: '4', state: 'free', fence: 1};
const held = {resource: '4', state: 'active', owner: '123456789abc', mine: true, fence: 2,
  issued_at: 1950000000, server_now: 1950000000, expires_at: 1950001800};
const proof = {fence: 2, lease_id: 'a'.repeat(32)};
const key = 'mile201.task-receipts.v1';
const title = page => page.locator('[data-form] [name=title]');
const mode = (page, name) => page.locator('[data-lease][data-owner="' + name + '"]').waitFor();
const el = (page, name) => page.locator('[data-' + name + ']');

async function workspace(t, {endpoints = ends, lease = free, personal = false, callback, english = false,
  width = 320, restore, context, show = true, clock = false} = {}) {
  const page = await open(t, '/help', {host: 'mile201', endpoints, width, height: 740, context});
  const task = {id: 4, title: 'Review', status: 'open', description: '', priority: 'normal',
    assignee: personal ? 'user' : '', assignee_kind: 'text', version: 5, lease: {...lease}};
  const writes = [], requests = [], errors = [];
  if (clock) await page.clock.install();
  if (english) await page.addInitScript(() => localStorage.setItem('bach-lang', 'en'));
  if (restore) await page.addInitScript(([k, value]) => sessionStorage.setItem(k, value), [key, restore]);
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.route(origin + '/api/tasks**', async route => {
    const request = route.request(), url = new URL(request.url());
    const method = request.method(), path = url.pathname;
    requests.push(url);
    if (method !== 'GET') writes.push([method, path, request.postDataJSON()]);
    const reply = callback && await callback({task, url, method, writes});
    if (reply) return route.fulfill(reply);
    if (path === '/api/tasks') return route.fulfill({json: {ok: true, tasks: [task], total: 1}});
    if (method === 'POST' && path.endsWith('/release')) {
      task.lease = {...free, fence: held.fence};
      return route.fulfill({json: {...task.lease, state: 'released'}});
    }
    if (method === 'POST') {
      const advance = path.endsWith('/renew') ? 30 : 0;
      task.lease = {...held, expires_at: held.expires_at + advance, server_now: held.server_now + advance};
      return route.fulfill({json: {...task.lease, ...proof}});
    }
    if (method === 'PATCH') {
      const {expected_version, lease: _, ...changes} = request.postDataJSON();
      Object.assign(task, changes, {version: expected_version + 1});
      if (changes.status === 'done') task.lease = {resource: '4', state: 'ineligible', fence: 2};
    }
    return route.fulfill({json: {ok: true, task}});
  });
  await page.goto(origin + '/tasks?' + (show ? 'task=4' : '') + (personal ? '&assigned_to=user' : ''));
  if (show) await page.waitForFunction(() => document.querySelector('[data-form] [name=title]')?.value === 'Review');
  else await page.locator('[data-task-link="4"]').waitFor();
  return {page, task, writes, requests};
}

test('one claim, refresh, draft-safe renewal, versioned edit and release on a small screen', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const context = await browser.newContext({locale: 'de-DE', reducedMotion: 'reduce'});
  await silenceBrowser(context);
  t.after(() => context.close());
  const {page, writes} = await workspace(t, {context});
  await mode(page, 'free');
  await el(page, 'lease-take').evaluate(button => { button.click(); button.click(); });
  await mode(page, 'tab');
  assert.match(await el(page, 'lease-state').innerText(), /diesem Tab/);
  assert.equal(await el(page, 'dialog').evaluate(d => d.scrollWidth <= d.clientWidth + 1), true);
  await page.locator('[data-task-link="4"] .mile-lease-label').waitFor({state: 'attached'});
  assert.equal(writes.length, 1);
  assert.equal(await page.evaluate(token => document.body.textContent.includes(token), proof.lease_id), false);
  const snapshot = await page.evaluate(k => sessionStorage.getItem(k), key);
  assert.equal(JSON.parse(snapshot).entries.length, 1);
  const second = await workspace(t, {lease: held, context, restore: snapshot, english: true, width: 1440});
  await mode(second.page, 'device');
  assert.match(await el(second.page, 'lease-state').innerText(), /another session/);
  assert.equal(await title(second.page).isDisabled(), true);
  assert.equal(await el(second.page, 'lease-release').isHidden(), true);
  assert.equal(second.writes.length, 0);
  // Both tabs share the locale setting, even though receipts remain separate.
  await page.addInitScript(() => localStorage.setItem('bach-lang', 'de'));
  await page.reload();
  await mode(page, 'tab');
  await title(page).fill('Updated');
  assert.equal(await el(page, 'lease-release').isDisabled(), true);
  await el(page, 'lease-renew').click();
  await el(page, 'confirmation').filter({hasText: /verlängert/}).waitFor();
  assert.equal(await title(page).inputValue(), 'Updated');
  await el(page, 'save').click();
  await el(page, 'confirmation').filter({hasText: /gespeichert/}).waitFor();
  await el(page, 'lease-release').click();
  await mode(page, 'free');
  assert.equal(await title(page).inputValue(), 'Updated');
  assert.equal(await page.evaluate(k => JSON.parse(sessionStorage.getItem(k)).entries.length, key), 0);
  assert.deepEqual(writes, [
    ['POST', '/api/tasks/4/lease', {expected_version: 5, expected_fence: 1, ttl_seconds: 1800}],
    ['POST', '/api/tasks/4/lease/renew', proof],
    ['PATCH', '/api/tasks/4', {title: 'Updated', expected_version: 5, lease: proof}],
    ['POST', '/api/tasks/4/lease/release', proof],
  ]);
});

test('conflicted or unconfirmed writes require explicit readback before another change', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  for (const status of [409, 503, 200]) {
    const {page, writes} = await workspace(t, {callback({method, task}) {
      if (method !== 'POST') return;
      task.lease = {...held, mine: false, owner: '123456789bbb'};
      return {status, json: status === 200 ? {...held, ...proof} : {detail: 'busy'}};
    }});
    await el(page, 'lease-take').click();
    await el(page, 'detail-error').waitFor();
    assert.equal(await el(page, 'lease').getAttribute('data-owner'), 'unknown');
    assert.equal(await el(page, 'lease-take').isVisible(), false);
    assert.equal(await el(page, 'toggle').isDisabled(), true);
    assert.equal(await el(page, 'save').isDisabled(), true);
    await el(page, 'reload').click();
    await mode(page, 'other');
    assert.equal(await title(page).isDisabled(), true);
    assert.equal(writes.length, 1);
  }
});

test('expiry blocks offline editing and requires new server evidence', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, task, writes} = await workspace(t, {clock: true});
  await el(page, 'lease-take').click();
  await mode(page, 'tab');
  await title(page).fill('Local draft');
  await page.clock.fastForward(1801000);
  await mode(page, 'stale');
  assert.equal(await title(page).inputValue(), 'Local draft');
  assert.equal(await el(page, 'save').isDisabled(), true);
  assert.equal(await el(page, 'lease-renew').isVisible(), false);
  assert.equal(await el(page, 'lease-take').isVisible(), false);
  task.lease = {...held, server_now: held.expires_at, state: 'expired'};
  await el(page, 'reload').click();
  await mode(page, 'expired');
  assert.equal(await el(page, 'lease-take').isEnabled(), true);
  assert.equal(await title(page).inputValue(), 'Review');
  assert.equal(writes.length, 1);
});

test('closing a personal task sends proof, removes its controls and shows no ticket list', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, writes, requests} = await workspace(t, {personal: true});
  assert.equal(await el(page, 'ticket-leases').isVisible(), false);
  await el(page, 'lease-take').click();
  await mode(page, 'tab');
  await el(page, 'toggle').click();
  await el(page, 'lease').waitFor({state: 'hidden'});
  assert.deepEqual(writes.at(-1), ['PATCH', '/api/tasks/4', {status: 'done', expected_version: 5, lease: proof}]);
  assert.equal(await page.evaluate(k => JSON.parse(sessionStorage.getItem(k)).entries.length, key), 0);
  assert.equal(requests.some(url => url.searchParams.has('ticket_lease_after')), false);
});

test('a partial host stays unchanged, whereas incomplete observations on an enabled host block edits', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const off = await workspace(t, {endpoints: ends.slice(0, -1), lease: {}});
  for (const key of ['ticket-leases', 'lease']) assert.equal(await el(off.page, key).isVisible(), false);
  assert.equal(await title(off.page).isEnabled(), true);
  const on = await workspace(t, {lease: {...held, resource: '6'}});
  await mode(on.page, 'unknown');
  assert.equal(await title(on.page).isDisabled(), true);
  assert.equal(await el(on.page, 'lease-take').isVisible(), false);
  assert.equal(await el(on.page, 'reload').isVisible(), true);
  assert.equal(off.writes.length + on.writes.length, 0);
});

test('the ticket view loads on demand, pages in both directions and recovers after failure', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const cursors = [], first = Array.from({length: 25}, (_, i) => ({...held, resource: 'T-20260101-' + (100 + i)}));
  const tail = first.at(-1).resource;
  const {page, writes} = await workspace(t, {show: false, english: true, callback({url}) {
    const after = url.searchParams.get('ticket_lease_after');
    if (after === null) return;
    cursors.push(after);
    if (cursors.length === 4) return {status: 503, json: {}};
    const items = after ? [{...held, resource: 'T-20260101-125'}] : cursors.length === 5 ? [] : first;
    return {json: {ok: true, ticket_leases: {items, next_after: items.length === 25 ? tail : null}}};
  }});
  assert.deepEqual(cursors, []);
  await el(page, 'ticket-heading').click();
  await el(page, 'ticket-next').waitFor();
  assert.equal(await el(page, 'ticket-items').locator('li').count(), 25);
  assert.equal(await el(page, 'ticket-leases').evaluate(d => d.scrollWidth <= d.clientWidth + 1), true);
  await el(page, 'ticket-next').click();
  await el(page, 'ticket-items').getByText('T-20260101-125').waitFor();
  assert.equal(await el(page, 'ticket-next').isVisible(), false);
  await el(page, 'ticket-back').click();
  await el(page, 'ticket-next').waitFor();
  await el(page, 'ticket-refresh').click();
  await el(page, 'ticket-feedback').filter({hasText: /Could not load/}).waitFor();
  assert.equal(await el(page, 'ticket-items').locator('li').count(), 0);
  await el(page, 'ticket-refresh').click();
  await el(page, 'ticket-feedback').filter({hasText: /No active/}).waitFor();
  assert.deepEqual(cursors, ['', tail, '', '', '']);
  assert.deepEqual(writes, []);
});

test('unconfirmed readback after release clears the old status and waits for a new read', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  let lost = false;
  const {page, writes} = await workspace(t, {callback({url, method}) {
    if (url.pathname.endsWith('/release')) lost = true;
    if (lost && url.pathname === '/api/tasks/4' && method === 'GET') {
      lost = false;
      return {status: 503, json: {}};
    }
  }});
  await el(page, 'lease-take').click();
  await mode(page, 'tab');
  await el(page, 'lease-release').click();
  await el(page, 'detail-error').waitFor();
  assert.equal(await el(page, 'lease').getAttribute('data-owner'), 'unknown');
  assert.equal(await el(page, 'lease-renew').isVisible(), false);
  assert.equal(await title(page).isDisabled(), true);
  await el(page, 'reload').click();
  await mode(page, 'free');
  assert.equal(writes.length, 2);
});

test('a timed-out PATCH keeps the draft, permits closing and does not retry', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, writes} = await workspace(t);
  await el(page, 'lease-take').click();
  await mode(page, 'tab');
  await title(page).fill('Unsaved');
  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = (url, init) => {
      if (init?.method !== 'PATCH') return original(url, init);
      window.patchCount = (window.patchCount || 0) + 1;
      return new Promise((resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal.reason), {once: true});
      });
    };
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout = ms => timeout(ms === 15000 ? 50 : ms);
  });
  await el(page, 'save').click();
  await el(page, 'detail-error').waitFor({timeout: 5000});
  assert.equal(await title(page).inputValue(), 'Unsaved');
  assert.equal(await el(page, 'save').isDisabled(), true);
  assert.equal(await el(page, 'reload').isEnabled(), true);
  assert.equal(await el(page, 'close').isEnabled(), true);
  assert.equal(await page.evaluate(() => window.patchCount), 1);
  assert.equal(writes.length, 1);
  await page.keyboard.press('Escape');
  await el(page, 'dialog').waitFor({state: 'hidden'});
});

test('restoring a document requires current lease information before resuming the edit', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, writes} = await workspace(t);
  await el(page, 'lease-take').click();
  await mode(page, 'tab');
  await title(page).fill('Preserved');
  await page.evaluate(async () => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true}));
    await Promise.resolve();
    window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}));
  });
  assert.equal(await el(page, 'save').isDisabled(), true);
  assert.equal(await el(page, 'lease-release').isVisible(), false);
  assert.equal(await title(page).inputValue(), 'Preserved');
  await el(page, 'reload').click();
  await mode(page, 'tab');
  assert.equal(writes.length, 1);
});

function delayedResponse() {
  let delivered, send;
  const pending = new Promise(resolve => { delivered = resolve; });
  const resume = new Promise(resolve => { send = resolve; });
  return {
    hold() { delivered(); return resume; },
    async ready() {
      await Promise.race([pending, new Promise((_, reject) => {
        const timer = setTimeout(() => reject(new Error('no pending response')), 5000);
        pending.then(() => clearTimeout(timer));
      })]);
    },
    send,
  };
}

async function restoreHistory(page) {
  await page.evaluate(async () => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true}));
    await Promise.resolve();
    window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}));
  });
}

for (const action of ['open', 'take', 'renew', 'release', 'personal-renew', 'save']) {
  test('a late ' + action + ' response from before history restoration cannot unlock the editor', async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    let waiting = false;
    const delay = delayedResponse();
    const target = action === 'save' ? 'PATCH' : 'GET';
    const {page, task, writes, requests} = await workspace(t, {
      show: action !== 'open', personal: action === 'personal-renew',
      callback: async ({task, method, url}) => {
        if (!waiting || method !== target || url.pathname !== '/api/tasks/4') return;
        waiting = false;
        const old = structuredClone(task);
        if (method === 'PATCH') { old.version++; old.title = 'Draft'; }
        await delay.hold();
        return {json: {ok: true, task: old}};
      },
    });
    if (!['open', 'take'].includes(action)) {
      await el(page, 'lease-take').click();
      await mode(page, 'tab');
    }
    const dirty = ['save', 'renew', 'personal-renew'].includes(action);
    if (dirty) await title(page).fill('Draft');
    waiting = true;
    if (action === 'open') await page.locator('[data-task-link="4"]').click();
    else await el(page, action === 'save' ? 'save' : 'lease-' + action.replace('personal-', '')).click();
    await delay.ready();
    const before = writes.length, reads = () => requests.filter(url => url.pathname === '/api/tasks/4').length;
    const count = reads();
    task.lease = {...held, owner: 'abcd1234abcd', fence: 3, mine: false};
    await restoreHistory(page);
    const received = page.waitForResponse(r => r.url() === origin + '/api/tasks/4' && r.request().method() === target);
    delay.send();
    await (await received).finished();
    await page.waitForFunction(() => document.querySelector('[data-form] [name=title]').matches(':enabled')
      || (!document.querySelector('[data-dialog] [data-close]').disabled && !document.querySelector('[data-reload]').hidden),
      null, {timeout: 3000});
    assert.equal(await title(page).isDisabled(), true);
    assert.equal(await el(page, 'save').isDisabled(), true);
    assert.equal(await el(page, 'toggle').isEnabled(), false);
    if (dirty) assert.equal(await title(page).inputValue(), 'Draft');
    assert.equal(reads(), count);
    await el(page, 'reload').click({timeout: 3000});
    await mode(page, 'other');
    assert.equal(await title(page).isDisabled(), true);
    assert.equal(reads(), count + 1);
    assert.equal(writes.length, before);
  });
}

test('an earlier error cannot interrupt a new draft after history restoration and explicit reload', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const delay = delayedResponse();
  const {page, task, writes} = await workspace(t, {callback: async ({method}) => {
    if (method !== 'PATCH') return;
    await delay.hold();
    return {status: 409, json: {}};
  }});
  await title(page).fill('Before');
  await el(page, 'save').click();
  await delay.ready();
  task.version++;
  task.title = 'New';
  await restoreHistory(page);
  try {
    await el(page, 'reload').click({timeout: 3000});
    await mode(page, 'free');
    assert.equal(await title(page).inputValue(), 'New');
    await title(page).fill('After');
  } catch (error) {
    delay.send();
    throw error;
  }
  const received = page.waitForResponse(r => r.request().method() === 'PATCH', {timeout: 6000});
  delay.send();
  await (await received).finished();
  assert.equal(await title(page).inputValue(), 'After');
  assert.equal(await el(page, 'save').isEnabled(), true);
  assert.equal(await el(page, 'detail-error').isHidden(), true);
  assert.equal(writes.length, 1);
});

test('older ticket pages cannot replace the refreshed list after history restoration', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const delay = delayedResponse();
  let calls = 0;
  const {page, writes} = await workspace(t, {show: false, callback: async ({url}) => {
    if (!url.searchParams.has('ticket_lease_after')) return;
    const resource = 'T-20260101-' + (++calls);
    if (calls === 1) await delay.hold();
    return {json: {ok: true, ticket_leases: {items: [{...held, resource}], next_after: null}}};
  }});
  await el(page, 'ticket-heading').click();
  await delay.ready();
  await restoreHistory(page);
  const items = el(page, 'ticket-items');
  try {
    await items.getByText('T-20260101-2').waitFor({timeout: 3000});
  } catch (error) {
    delay.send();
    throw error;
  }
  const received = page.waitForResponse(r => r.url().includes('ticket_lease_after='), {timeout: 6000});
  delay.send();
  await (await received).finished();
  assert.equal(calls, 2);
  assert.match(await items.innerText(), /T-20260101-2/);
  assert.deepEqual(writes, []);
});
