import test from 'node:test';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const grant = kind => ({path: '/api/personal/' + kind, method: 'GET', kind: 'read', auth: 'device-bearer', available: true});
const headers = {'X-GUI-Auth-Mode': 'device', 'Cache-Control': 'no-store'};
const contact = {name: '<b>Test</b>', organization: 'Example', email: 'fiction@example.invalid', phone: '0'.repeat(50)};
const subscription = {name: 'Sample', provider: 'Test', amount: 12, currency: null, interval: 'yearly', status: 'unconfirmed'};
function data(total, offset = 0, row = contact) {
  const items = Array.from({length: Math.min(25, total - offset)}, (_, i) => ({...row, id: offset + i + 1}));
  return {total, limit: 25, offset, next_offset: total > offset + 25 ? offset + 25 : null, items};
}

async function setup(t, endpoints, lang = 'de', token = 'fictional-a') {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [], errors = [];
  const page = await open(t, '/help', {host: 'mile201', endpoints, width: 320, calls});
  page.on('pageerror', e => errors.push(e.message));
  t.after(() => {
    assert.deepEqual(errors, []);
    assert.deepEqual(calls.filter(path => /^\/api\/(financial|contacts|personal)\b/.test(path)), []);
  });
  await page.addInitScript(({token, lang}) => {
    if (token) localStorage.setItem('bach_device_token', token);
    localStorage.setItem('bach-lang', lang);
  }, {token, lang});
  return page;
}

for (const lang of ['de', 'en']) test('device lists and pagination ' + lang, async t => {
  const page = await setup(t, [grant('contacts'), grant('subscriptions')], lang);
  if (!page) return;
  const requests = [];
  await page.route(origin + '/api/personal/**', async r => {
    const url = new URL(r.request().url());
    requests.push([url.pathname, url.search, r.request().headers().authorization === 'Bearer fictional-a']);
    const json = url.pathname.endsWith('contacts') ? data(26, Number(url.searchParams.get('offset'))) : data(1, 0, subscription);
    await r.fulfill({headers, json});
  });
  await page.goto(origin + '/');
  const en = lang === 'en';
  const links = page.locator('#personal-links');
  await links.waitFor();
  assert.deepEqual(requests, []);
  assert.deepEqual(await links.locator('a').allTextContents(), en ? ['Active contacts', 'Subscriptions'] : ['Aktive Kontakte', 'Abos']);
  await links.locator('a[href="/kontakte"]').click();
  const panel = page.locator('[data-unconnected]');
  await panel.getByText('1–25 ' + (en ? 'of' : 'von') + ' 26').waitFor();
  assert.equal(await panel.locator('li').count(), 25);
  assert.equal(await panel.locator('b').count(), 0);
  assert.match(await panel.innerText(), /<b>Test<\/b>/);
  assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth));
  await panel.getByRole('button', {name: en ? 'Next' : 'Weiter'}).click();
  await panel.getByText('26–26 ' + (en ? 'of' : 'von') + ' 26').waitFor();
  assert.equal(await panel.locator('li').count(), 1);
  await panel.getByRole('button', {name: en ? 'Previous' : 'Zurück'}).click();
  await panel.locator('li').nth(24).waitFor();
  assert.deepEqual(requests, [0, 25, 0].map(offset => ['/api/personal/contacts', '?limit=25&offset=' + offset, true]));
  await page.goto(origin + '/financial');
  await panel.locator('li').waitFor();
  assert.match(await panel.innerText(), en ? /Monthly amount: 12 · Unknown currency/ : /Monatsbetrag: 12 · Währung unbekannt/);
  assert.doesNotMatch(await panel.innerText(), /[€$]/);
  await page.locator('#lang-switcher').selectOption(en ? 'de' : 'en');
  await panel.getByText(en ? 'Unbestätigt' : 'Unconfirmed', {exact: true}).waitFor();
  assert.equal(requests.length, 4);
  assert.deepEqual(requests.at(-1), ['/api/personal/subscriptions', '?limit=25&offset=0', true]);
  await page.evaluate(() => {
    localStorage.removeItem('bach_device_token');
    window.dispatchEvent(new Event('focus'));
  });
  await panel.locator('li').waitFor({state: 'detached'});
  assert.doesNotMatch(await panel.textContent(), /Sample/);
});

for (const scenario of ['no token', 'wrong auth', 'disabled', 'counts only', 'other list'])
test('personal grant required: ' + scenario, async t => {
  let endpoint = grant('contacts');
  if (scenario === 'wrong auth') endpoint.auth = 'none';
  if (scenario === 'disabled') endpoint.available = false;
  if (scenario === 'counts only') endpoint = grant('counts');
  if (scenario === 'other list') endpoint = grant('subscriptions');
  const page = await setup(t, [endpoint], 'de', scenario === 'no token' ? null : 'fictional-a');
  if (!page) return;
  await page.route(origin + '/api/personal/counts', r => r.fulfill({headers, json: {contacts: 1, subscriptions: 0, tax_documents: 0}}));
  await page.goto(origin + '/', {waitUntil: 'networkidle'});
  assert.deepEqual(await page.locator('#personal-links a').allTextContents(), scenario === 'other list' ? ['Abos'] : []);
  await page.goto(origin + '/kontakte', {waitUntil: 'networkidle'});
  assert.equal(await page.locator('[data-unconnected] li').count(), 0);
});

for (const scenario of [401, 404, 503, 'malformed', 'stale', 'missing headers', 'empty'])
test('private response handling: ' + scenario, async t => {
  const page = await setup(t, [grant('contacts')]);
  if (!page) return;
  let count = 0;
  await page.route(origin + '/api/personal/contacts*', async r => {
    count++;
    if (scenario === 'stale') await page.evaluate(() => localStorage.setItem('bach_device_token', 'fictional-b'));
    const json = scenario === 'malformed' ? {...data(1), next_offset: 0} : data(scenario === 'empty' ? 0 : 1);
    await r.fulfill({status: Number.isInteger(scenario) ? scenario : 200, headers: scenario === 'missing headers' ? {} : headers, json});
  });
  await page.goto(origin + '/kontakte', {waitUntil: 'networkidle'});
  assert.equal(count, 1);
  const panel = page.locator('[data-unconnected]');
  assert.doesNotMatch(await page.locator('body').textContent(), /fiction@/);
  if (scenario === 'empty') assert.match(await panel.innerText(), /Keine Einträge/);
  else if (scenario === 401 || scenario === 'stale') {
    assert.equal(await panel.count(), 0);
    const notice = page.locator('#bach-device-login-needed');
    assert.ok(await notice.isVisible());
    assert.match(await notice.innerText(), scenario === 401 ? /abgelaufen/ : /geändert/);
  } else {
    const alert = await panel.getByRole('alert').innerText();
    assert.match(alert, scenario === 503 ? /nicht verfügbar/ : scenario === 404 ? /Freigabe/ : /nicht geladen/);
  }
});

test('discard loaded contacts on pagehide, including a persisted navigation', async t => {
  const page = await setup(t, [grant('contacts')]);
  if (!page) return;
  await page.route(origin + '/api/personal/contacts*', r => r.fulfill({headers, json: data(1)}));
  await page.goto(origin + '/kontakte');
  const panel = page.locator('[data-unconnected]');
  await panel.locator('li').waitFor();
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted: true}));
    window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}));
  });
  assert.doesNotMatch(await page.locator('body').textContent(), /fiction@/);
});

test('same-tab logout clears the list even without a focus or storage event', async t => {
  const page = await setup(t, [grant('contacts')]);
  if (!page) return;
  await page.clock.install();
  await page.route(origin + '/api/personal/contacts*', r => r.fulfill({headers, json: data(1)}));
  await page.goto(origin + '/kontakte');
  await page.locator('[data-unconnected] li').waitFor();
  await page.evaluate(() => localStorage.removeItem('bach_device_token'));
  await page.clock.fastForward(1100);
  assert.doesNotMatch(await page.locator('body').textContent(), /fiction@/);
});

for (const host of ['shared', 'legacy', 'signed-out'])
test('personal lists leave the existing host readers alone: ' + host, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/help', {host, calls});
  await page.addInitScript(() => localStorage.setItem('bach_device_token', 'fictional-a'));
  for (const [slug, api] of [['kontakte', '/api/contacts'], ['financial', '/api/financial/status']]) {
    calls.length = 0;
    await page.goto(origin + '/' + slug, {waitUntil: 'networkidle'});
    assert.equal(calls.includes(api), host !== 'signed-out');
    assert.equal(calls.some(path => path.startsWith('/api/personal/')), false);
  }
});
