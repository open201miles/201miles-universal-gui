import test from 'node:test';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const path = '/api/personal/counts';
const route = {path, method: 'GET', auth: 'device-bearer', kind: 'read', available: true};
const headers = {'X-GUI-Auth-Mode': 'device', 'Cache-Control': 'no-store'};
const values = {contacts: 27, subscriptions: 0, tax_documents: 13};

const invalid = ['initial newline', 'initial space'];
const changes = ['newline', 'space'];
const pending = ['delayed', 'pending newline', 'pending space'];
for (const scenario of [...invalid, ...changes, ...pending, 'de', 'en', 'absent', 'disabled', 'wrong auth', 'logout', 'changed', 401, 403, 404, 503])
test('snapshot visibility: ' + scenario, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const endpoints = scenario === 'disabled' ? [] : [scenario === 'wrong auth' ? {...route, auth: 'none'} : route];
  const page = await open(t, '/help', {host: 'mile201', endpoints, width: scenario === 'en' ? 1280 : 320});
  const requests = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.addInitScript(mode => {
    if (mode !== 'absent') {
      const suffix = mode === 'initial newline' ? '\ninvalid' : mode === 'initial space' ? ' ' : '';
      localStorage.setItem('bach_device_token', 'fictional-a' + suffix);
    }
    if (mode === 'en') localStorage.setItem('bach-lang', 'en');
  }, scenario);
  let release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const held = new Promise(resolve => { started = resolve; });
  await page.route(origin + path, async request => {
    requests.push(request.request().headers().authorization === 'Bearer fictional-a');
    started();
    if (pending.includes(scenario)) await gate;
    const status = typeof scenario === 'number' ? scenario : 200;
    await request.fulfill({headers, status, json: status === 200 ? values : {}});
  });
  await page.goto(origin + '/');
  const panel = page.locator('#personal-counts');
  if (pending.includes(scenario)) {
    await held;
    await page.evaluate(mode => {
      if (mode === 'delayed') window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true}));
      else localStorage.setItem('bach_device_token', 'fictional-a' + (mode.endsWith('space') ? ' ' : '\ninvalid'));
    }, scenario);
    release();
  }
  await page.waitForLoadState('networkidle');
  if ([...invalid, 'absent', 'disabled', 'wrong auth'].includes(scenario)) {
    assert.deepEqual(requests, []);
  } else {
    assert.deepEqual(requests, [true]);
    if (scenario === 503) {
      assert.match(await panel.innerText(), /nicht verfügbar/);
      assert.doesNotMatch(await panel.innerText(), /[0-9]/);
      return;
    }
    if (typeof scenario === 'string' && !pending.includes(scenario)) {
      const summary = page.getByRole('region', {name: /Contacts|Kontakte/}).getByRole('status');
      await summary.waitFor();
      assert.match(await summary.innerText(), scenario === 'en' ? /Contacts: 27 · Subscriptions: 0 · Tax documents: 13/ :
        /Kontakte: 27 · Abos: 0 · Steuerbelege: 13/);
      assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth));
      if (scenario === 'de') {
        await page.locator('#lang-switcher').selectOption('en');
        await summary.filter({hasText: 'Contacts: 27'}).waitFor();
      }
      await page.evaluate(mode => {
        if (mode === 'logout') localStorage.removeItem('bach_device_token');
        else if (mode === 'space' || mode === 'newline') {
          localStorage.setItem('bach_device_token', 'fictional-a' + (mode === 'space' ? ' ' : '\ninvalid'));
        } else if (mode === 'changed') {
          localStorage.setItem('bach_device_token', 'fictional-b');
          window.dispatchEvent(new StorageEvent('storage', {key: 'bach_device_token'}));
        } else window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}));
      }, scenario);
    }
  }
  await panel.waitFor({state: 'hidden'});
  assert.equal(await panel.count() ? (await panel.textContent()).trim() : '', '');
});
