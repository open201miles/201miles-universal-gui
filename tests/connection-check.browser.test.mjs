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
  const button = panel.locator('button').first();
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
    ['telegram', en ? /No one-time notice/ : /keine Einzelmeldung/, null],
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
const remotePath = '/api/connections/read-status';
const readAccount = {...grant, path: remotePath, method: 'POST', kind: 'action'};
const binding = 'b'.repeat(64);

async function accountView(t, {service = 'mail', lang = 'de', width = 320, permissions = [readAccount],
  change = {}, response = null, wait = null, localWait = null} = {}) {
  const page = await open(t, '/help', {host: 'mile201', endpoints: [grant, ...permissions], width});
  const requests = [], writes = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => {
    if (r.method() !== 'GET' || !r.url().startsWith(origin + '/')) writes.push([r.method(), r.url()]);
  });
  t.after(() => assert.deepEqual(errors, []));
  await page.addInitScript(lang => {
    localStorage.setItem('bach_device_token', 'fictional-a');
    localStorage.setItem('bach-lang', lang);
  }, lang);
  await page.route(origin + path + '*', async route => {
    const picked = new URL(route.request().url()).searchParams.get('service');
    if (localWait) await localWait;
    await route.fulfill({headers, json: {scope: 'local_capabilities', service: picked,
      reason: 'account_check_available', account_verified: false, binding, ...change}});
  });
  await page.route(origin + remotePath, async route => {
    const r = route.request();
    requests.push({auth: r.headers().authorization, type: r.headers()['content-type'], json: r.postDataJSON()});
    if (wait) await wait;
    await route.fulfill(response || {headers, json: {service, scope: 'remote_status', account_verified: true,
      ...(service === 'mail' ? {messages: 11, unseen: 3} : {})}});
  });
  await page.goto(origin + '/connectors', {waitUntil: 'load'});
  const panel = page.locator('#connection-check');
  const select = panel.locator('select');
  const local = panel.locator('button').first();
  const status = panel.getByRole('status');
  const confirm = panel.getByRole('checkbox');
  const remote = panel.locator('#check-account');
  await select.selectOption(service);
  assert.deepEqual(writes, []);
  await local.click();
  await page.waitForFunction(() => {
    const s = document.getElementById('service-choice');
    return s && !s.disabled;
  }, null, {timeout: 5000});
  assert.deepEqual(writes, []);
  return {page, panel, select, local, status, confirm, remote, requests, writes};
}

for (const [service, lang, width] of [['mail', 'de', 320], ['calendar', 'en', 1440],
  ['calendar', 'de', 390], ['mail', 'ar', 320], ['mail', 'en', 390]])
test('confirm one status request ' + [service, lang, width].join('/'), async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {panel, select, local, status, confirm, remote, requests, writes} = await accountView(t, {service, lang, width});
  assert.ok(await confirm.isVisible());
  assert.equal(await confirm.isChecked(), false);
  assert.ok(await remote.isDisabled());
  assert.ok(await panel.evaluate(n => n.scrollWidth <= n.clientWidth));
  assert.doesNotMatch(await panel.innerText(), /b{64}/);
  const mail = service === 'mail';
  await confirm.check();
  assert.ok(await remote.isEnabled());
  assert.deepEqual(writes, []);
  await remote.evaluate(node => { node.click(); node.click(); });
  await panel.getByText(mail ? /11.*3/s : /Leserechte bestätigt|Calendar read access confirmed/).waitFor({timeout: 5500});
  assert.deepEqual(writes, [['POST', origin + remotePath]]);
  assert.deepEqual(requests, [{auth: 'Bearer fictional-a', type: 'application/json',
    json: {service, binding, confirm: true}}]);
  assert.equal(await confirm.isVisible(), false);
  assert.equal(await remote.isVisible(), false);
  assert.ok(await local.isEnabled());
  assert.ok(await panel.evaluate(n => n.scrollWidth <= n.clientWidth));
  await select.selectOption(mail ? 'calendar' : 'mail');
  assert.equal(await status.innerText(), '');
  assert.equal(await confirm.isVisible(), false);
});

for (const [label, opts] of [
  ['no action', {permissions: []}], ['duplicate action', {permissions: [readAccount, readAccount]}],
  ['wrong verb', {permissions: [{...readAccount, method: 'GET'}]}],
  ['not an action', {permissions: [{...readAccount, kind: 'read'}]}],
  ['not available', {permissions: [{...readAccount, available: false}]}],
  ['no device auth', {permissions: [{...readAccount, auth: 'none'}]}],
  ['wrong binding', {change: {binding: 'invalid'}}],
  ['extra field', {change: {user: 'never-display'}}],
  ['local false positive', {change: {account_verified: true}}],
  ['wrong service', {change: {service: 'calendar'}}],
  ['not an account', {service: 'telegram'}],
]) test('no remote check on ' + label, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {panel, confirm, remote, writes} = await accountView(t, opts);
  assert.equal(await confirm.isVisible(), false);
  assert.equal(await remote.isVisible(), false);
  assert.doesNotMatch(await panel.innerText(), /never-display/);
  assert.deepEqual(writes, []);
});

const verified = {service: 'mail', account_verified: true, scope: 'remote_status', messages: 11, unseen: 3};
for (const [label, response] of [
  ['source', {headers, json: {...verified, scope: 'local_capabilities'}}],
  ['changed', {headers, json: {...verified, service: 'calendar'}}],
  ['unknown', {headers, json: {...verified, secret: 'never-display'}}],
  ['unverified', {headers, json: {...verified, account_verified: 'true'}}],
  ['fraction', {headers, json: {...verified, unseen: 0.5}}],
  ['overflow', {headers, json: {...verified, messages: 2 ** 32}}],
  ['inconsistent', {headers, json: {...verified, unseen: 12}}],
  ['missing proof', {json: verified}], ['status', {headers, status: 201, json: verified}],
  ['busy', {headers, status: 409, json: verified}], ['missing', {headers, status: 404, json: verified}],
  ['provider unavailable', {headers, status: 503, json: verified}],
]) test('unconfirmed account result ' + label, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {panel, confirm, remote, local, writes, status} = await accountView(t, {response});
  assert.ok(await confirm.isVisible());
  await confirm.check();
  await remote.click();
  await status.filter({hasText: /nicht bestätigt/}).waitFor({timeout: 5000});
  assert.doesNotMatch(await panel.innerText(), /never-display|11.*3/s);
  assert.ok(await local.isEnabled());
  assert.equal(await confirm.isVisible(), false);
  assert.deepEqual(writes, [['POST', origin + remotePath]]);
});

for (const mode of ['device', 'service', 'logout', 'leave'])
test('forget confirmations and late status on ' + mode, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  let done;
  const wait = new Promise(resolve => { done = resolve; });
  t.after(() => done());
  const {page, panel, confirm, select, remote, writes, local} = await accountView(t, {wait});
  assert.ok(await confirm.isVisible());
  await confirm.check();
  await select.selectOption('calendar');
  assert.equal(await remote.isVisible(), false);
  await select.selectOption('mail');
  await local.click();
  await confirm.waitFor({timeout: 4000});
  assert.equal(await confirm.isChecked(), false);
  await confirm.check();
  if (mode === 'device') {
    await page.evaluate(() => localStorage.setItem('bach_device_token', 'fictional-b'));
    await remote.click();
    assert.ok(await select.isDisabled());
    assert.deepEqual(writes, []);
    return;
  }
  await page.evaluate(path => {
    const read = window.fetch;
    window.fetch = async (...args) => {
      try {
        return await read(...args);
      } finally {
        if (args[0] === path) window.statusSettled = true;
      }
    };
  }, remotePath);
  const pending = page.waitForRequest(origin + remotePath);
  await remote.click();
  await pending;
  assert.ok(await local.isDisabled());
  assert.ok(await select.isDisabled());
  await page.evaluate(mode => {
    if (mode === 'service') {
      const current = document.querySelector('#service-choice');
      current.value = 'calendar';
      current.dispatchEvent(new Event('change'));
    } else if (mode === 'logout') {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage', {key: null}));
    } else window.dispatchEvent(new Event('pagehide'));
  }, mode);
  const completed = page.waitForResponse(origin + remotePath);
  done();
  assert.equal((await completed).status(), 200);
  await page.waitForFunction(() => window.statusSettled, null, {timeout: 5000});
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  if (mode === 'logout') {
    assert.equal(await panel.count(), 0);
    assert.ok(await page.locator('#bach-device-login-needed').isVisible());
  }
  assert.doesNotMatch(await page.locator('body').innerText(), /11.*3/s);
  assert.equal(await confirm.isVisible(), false);
  assert.equal(await remote.isVisible(), false);
  assert.deepEqual(writes, [['POST', origin + remotePath]]);
});

const noticeRead = {...grant, path: '/api/routines/notice'};
const noticeAction = {...noticeRead, method: 'POST', kind: 'action'};
const scheduleRead = {...grant, path: '/api/scheduler/status'};
for (const [mode, extra, linked] of [
  ['de', [noticeRead, noticeAction, scheduleRead], true],
  ['en', [noticeRead, noticeAction, scheduleRead], true],
  ['missing module', [noticeRead, noticeAction, scheduleRead], false],
  ['no schedule page', [noticeRead, noticeAction], false],
  ['read only', [noticeRead, scheduleRead], false],
  ['wrong auth', [noticeRead, {...noticeAction, auth: 'none'}, scheduleRead], false],
  ['ambiguous', [noticeRead, noticeAction, noticeAction, scheduleRead], false],
]) test('Telegram local check distinguishes a scheduled notice: ' + mode, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', endpoints: [grant, ...extra], width: 320});
  await page.addInitScript(lang => {
    localStorage.setItem('bach_device_token', 'fictional-a');
    localStorage.setItem('bach-lang', lang);
  }, mode === 'en' ? 'en' : 'de');
  const reached = [];
  page.on('request', request => {
    if (request.method() !== 'GET' || !request.url().startsWith(origin + '/') ||
        request.url().startsWith(origin + noticeRead.path)) reached.push(request.method());
  });
  const reason = mode === 'missing module' ? 'messaging_module_missing' : reasons.telegram;
  await page.route(origin + path + '*', r => r.fulfill({headers,
    json: {scope: 'local_capabilities', service: 'telegram', reason, account_verified: false}}));
  await page.goto(origin + '/connectors', {waitUntil: 'networkidle'});
  const panel = page.locator('#connection-check');
  await panel.locator('select').selectOption('telegram');
  await panel.locator('button').first().click();
  const status = panel.getByRole('status');
  const link = panel.locator('a');
  if (mode === 'missing module') {
    await panel.getByText(/Nachrichtenmodul fehlt/).waitFor();
    assert.equal(await link.getAttribute('href'), '/modules');
  } else {
    await panel.getByText(mode === 'en' ? /Access has not been checked/ : /nicht geprüft/).waitFor();
    assert.match(await status.innerText(), linked ? /ausdrücklich freigeben|explicitly allow/ : /keine Einzelmeldung/);
    assert.equal(await link.getAttribute('href'), linked ? '/routinen' : null);
    assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth));
  }
  await panel.locator('select').selectOption('mail');
  assert.equal(await link.getAttribute('href'), null);
  assert.deepEqual(reached, []);
});
