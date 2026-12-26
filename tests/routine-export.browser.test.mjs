import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const endpoint = {method: 'GET', path: '/api/routines/export', kind: 'read', auth: 'device-bearer', available: true};
const headers = {'X-GUI-Auth-Mode': 'device', 'Cache-Control': 'no-store'};
const bundle = {
  schema: 'routinika-bundle-v1', exported_at: '2027-01-02T18:30:00+00:00',
  source: {app: 'mile201', platform: 'host'},
  items: [{id: 'a'.repeat(32), title: 'Water the plants', description: null, has_time: 0, has_recurrence: 1,
    interval_type: 'wöchentlich', interval_value: 2, occurrences_per_interval: 1, is_active: 1, is_template: 0}],
  steps: [], today: [], history: [], step_completions: [], settings: {}, assets: [],
};

async function visit(t, lang, endpoints = [endpoint], signedIn = true) {
  const page = await open(t, '/help', {host: 'mile201', width: 360});
  const requests = [], downloads = [];
  page.on('download', file => downloads.push(file));
  await page.addInitScript(({lang, signedIn}) => {
    localStorage.setItem('bach-lang', lang);
    if (signedIn) localStorage.setItem('bach_device_token', 'fictional-a');
    else localStorage.removeItem('bach_device_token');
  }, {lang, signedIn});
  await page.route(origin + '/api/gui/capabilities', r => r.fulfill({json: {
    schema: 'mile201.gui.capabilities.v1', system: {id: 'mile201'}, endpoints,
    pages: [{path: '/life', status: 'configured'}],
  }}));
  await page.route(origin + '/api/calendar/events**', r => r.fulfill({json: {events: [], count: 0}}));
  await page.route(origin + '/api/calendar/profiles', r => r.fulfill({json: {profiles: []}}));
  await page.route(origin + '/api/routines', r => r.fulfill({json: {success: true, routines: [], stats: {}}}));
  await page.route(origin + endpoint.path, r => {
    requests.push([r.request().method(), r.request().headers().authorization]);
    return r.fulfill({json: bundle, headers});
  });
  await page.goto(origin + '/life');
  await page.locator('[data-tab=routinen]').click();
  const panel = page.locator('#routine-export');
  await panel.waitFor({state: 'visible'});
  assert.equal(requests.length, 0);
  return {page, requests, downloads, button: panel.locator('button'), status: panel.locator('[role=status]')};
}

for (const lang of ['de', 'en']) test('explicit Routinika bundle download in ' + lang, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, button, requests, status} = await visit(t, lang);
  assert.equal(await button.innerText(), lang === 'de' ? 'Routinika-Paket herunterladen' : 'Download Routinika bundle');
  const box = await button.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= page.viewportSize().width);
  assert.match(await page.locator('#routine-export-note').innerText(), lang === 'de' ? /ihre Schritte/ : /their steps/);
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  assert.deepEqual(requests, [['GET', 'Bearer fictional-a']]);
  assert.equal(file.suggestedFilename(), 'routinika-bundle-v1.json');
  assert.deepEqual(JSON.parse(readFileSync(await file.path(), 'utf8')), bundle);
  assert.match(await status.innerText(), lang === 'de' ? /angefordert/ : /requested/);
});

test('older or unavailable export, different authorization and absent device cannot start a download', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  for (const [routes, signedIn] of [[[], true], [[{...endpoint, available: false}], true],
    [[{...endpoint, auth: 'bearer-token'}], true], [[endpoint, {...endpoint, available: false}], true], [[endpoint], false]]) {
    const {button, requests, status} = await visit(t, 'en', routes, signedIn);
    assert.ok(await button.isHidden());
    assert.match(await status.innerText(), signedIn ? /does not offer/ : /Sign in/);
    assert.deepEqual(requests, []);
  }
});

test('preparation, schedule errors, wrong response and device changes do not produce files', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, button, downloads, status} = await visit(t, 'de');
  for (const [reply, expected] of [
    [{status: 409}, /Kennungen/], [{status: 422}, /Intervalle/],
    [{json: bundle}, /gültiges/],
    [{json: {...bundle, history: [{private: true}]}, headers}, /gültiges/],
    [{json: {...bundle, items: [...bundle.items, ...bundle.items]}, headers}, /gültiges/],
  ]) {
    await page.route(origin + endpoint.path, r => r.fulfill(reply), {times: 1});
    await button.click();
    await status.filter({hasText: expected}).waitFor();
  }
  await page.route(origin + endpoint.path, async r => {
    await page.evaluate(() => localStorage.setItem('bach_device_token', 'fictional-b'));
    await r.fulfill({json: bundle, headers});
  });
  await button.click();
  await page.locator('#bach-device-login-needed').filter({hasText: /geändert/}).waitFor();
  assert.ok(await button.isHidden());
  assert.deepEqual(downloads, []);
});

test('expired device authorization prompts for sign-in and never saves the response', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, button, downloads} = await visit(t, 'en');
  await page.route(origin + endpoint.path, r => r.fulfill({status: 401, headers, json: bundle}));
  await button.click();
  await page.locator('#bach-device-login-needed').filter({hasText: /expired/}).waitFor();
  assert.ok(await button.isHidden());
  assert.deepEqual(downloads, []);
});

test('shared hosts retain their routine interface without the mile201 export', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/life', {host: 'shared', calls});
  await page.locator('[data-tab=routinen]').click();
  assert.ok(await page.locator('#routine-export').isHidden());
  assert.ok(await page.locator('#btn-routinika').isDisabled());
  assert.ok(!calls.includes(endpoint.path));
});
