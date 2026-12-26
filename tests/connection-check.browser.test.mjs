import test from 'node:test';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const path = '/api/connections/check';
const grant = {path, method: 'GET', kind: 'read', auth: 'device-bearer', available: true};
const headers = {'X-GUI-Auth-Mode': 'device', 'Cache-Control': 'no-store'};
const reasons = {calendar: 'internal_calendar_only', mail: 'mail_provider_missing',
  briefing: 'briefing_template_available', telegram: 'delivery_setup_blocked'};

for (const mode of ['de', 'en', 'absent', 'wrong auth', 'old', 'shared', 'signed-out', 'invalid', 'expired'])
test('local connection check: ' + mode, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const host = ['shared', 'signed-out'].includes(mode) ? mode : 'mile201';
  const endpoints = mode === 'old' ? [] : [mode === 'wrong auth' ? {...grant, auth: 'none'} : grant];
  const page = await open(t, '/help', {host, endpoints, width: 320});
  const requests = [], writes = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => {
    if (r.method() !== 'GET' || !r.url().startsWith(origin + '/')) writes.push(r.method());
  });
  t.after(() => {
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, []);
  });
  await page.addInitScript(mode => {
    if (mode !== 'absent') localStorage.setItem('bach_device_token', 'fictional-a');
    if (mode === 'en') localStorage.setItem('bach-lang', 'en');
  }, mode);
  await page.route(origin + path + '*', async r => {
    const service = new URL(r.request().url()).searchParams.get('service');
    requests.push([service, r.request().headers().authorization === 'Bearer fictional-a']);
    await r.fulfill({headers, status: mode === 'expired' ? 401 : 200,
      json: {scope: 'local_capabilities', service, reason: reasons[service], account_verified: mode === 'invalid'}});
  });
  await page.goto(origin + '/connectors', {waitUntil: 'networkidle'});
  const panel = page.locator('#connection-check');
  const select = panel.locator('select');
  const button = panel.locator('button');
  const status = panel.getByRole('status');
  assert.deepEqual(requests, []);
  assert.equal(await page.locator('.connectors-page').isVisible(), mode === 'shared');
  if (host !== 'signed-out') assert.equal(await page.locator('h1:visible').count(), 1);
  if (host !== 'mile201') return assert.equal(await panel.isVisible(), false);
  assert.ok(await button.isDisabled());
  if (['absent', 'old', 'wrong auth'].includes(mode)) {
    assert.ok(await select.isDisabled());
    assert.match(await status.innerText(), mode === 'absent' ? /Freigabe/ : /noch nicht/);
    return;
  }
  assert.equal(await select.inputValue(), '');
  await select.selectOption('mail');
  assert.deepEqual(requests, []);
  await button.click();
  if (mode === 'expired') return page.locator('#bach-device-login-needed').waitFor();
  await panel.getByText(mode === 'invalid' ? /fehlgeschlagen/ : /Mail-Konten|email account provider/).waitFor();
  if (mode === 'invalid') return;
  const en = mode === 'en';
  for (const [service, expected, href] of [
    ['telegram', en ? /delivery is blocked/ : /Versand ist gesperrt/, null],
    ['calendar', en ? /internal calendar/ : /Kalendermodul/, '/life'],
    ['briefing', en ? /without saving/ : /ohne Speichern/, '/routinen'],
  ]) {
    await select.selectOption(service);
    assert.equal(await status.innerText(), '');
    await button.click();
    await panel.getByText(expected).waitFor();
    assert.equal(await panel.locator('a').getAttribute('href'), href);
    assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth));
  }
  await page.locator('#lang-switcher').selectOption(en ? 'de' : 'en');
  await panel.getByText(en ? /ohne Speichern/ : /without saving/).waitFor();
  assert.deepEqual(requests, ['mail', 'telegram', 'calendar', 'briefing'].map(s => [s, true]));
});
