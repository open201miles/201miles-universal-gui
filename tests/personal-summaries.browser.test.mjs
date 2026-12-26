import test from 'node:test';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const grant = kind => ({path: '/api/personal/' + kind, method: 'GET', kind: 'read', auth: 'device-bearer', available: true});
const headers = {'X-GUI-Auth-Mode': 'device', 'Cache-Control': 'no-store'};
const common = {total: 2, limit: 25, offset: 0, next_offset: null};
const pages = {
  finance: {...common, accounts: true, credits: true, items: [
    {kind: 'account', balance: -32.5, as_of: '2026-03-02'},
    {kind: 'credit', monthly_payment: 0, active: false},
  ]},
  tax: {...common, documents: true, entries: false, items: [
    {year: 2026, documents: 3, entries: null},
    {year: 2024, documents: 1, entries: null},
  ]},
  subscriptions: {...common, total: 0, items: []},
};

async function visit(t, lang, endpoints, respond = kind => ({headers, json: pages[kind]})) {
  const calls = [], requests = [];
  const page = await open(t, '/help', {host: 'mile201', endpoints, width: 320, calls});
  await page.addInitScript(lang => {
    localStorage.setItem('bach_device_token', 'fictional-a');
    localStorage.setItem('bach-lang', lang);
  }, lang);
  await page.route(origin + '/api/personal/**', r => {
    const url = new URL(r.request().url());
    const kind = url.pathname.split('/').pop();
    requests.push([kind, url.search, r.request().headers().authorization === 'Bearer fictional-a']);
    return r.fulfill(respond(kind));
  });
  t.after(() => assert.deepEqual(calls.filter(p => /^\/api\/(financial|steuer|personal)\b/.test(p)), []));
  return {page, requests, panel: page.locator('[data-unconnected]')};
}

for (const lang of ['de', 'en']) test('explicit profile summaries alongside subscriptions ' + lang, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const en = lang === 'en';
  const {page, panel, requests} = await visit(t, lang, ['finance', 'tax', 'subscriptions'].map(grant));
  await page.goto(origin + '/');
  const links = page.locator('#personal-links');
  await links.waitFor();
  assert.deepEqual(requests, []);
  await links.getByRole('link', {name: en ? 'Accounts and credit' : 'Konten und Kredite'}).click();
  await panel.getByText(en ? 'Balance: -32.5' : 'Kontostand: -32.5').waitFor();
  assert.match(await panel.innerText(), en ? /Monthly payment: 0/ : /Monatsrate: 0/);
  assert.match(await panel.innerText(), en ? /Currency unknown/ : /Währung unbekannt/);
  assert.doesNotMatch(await panel.innerText(), /€|\$|\bEUR\b/);
  assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth));
  assert.deepEqual(requests, [['finance', '?limit=25&offset=0', true]]);
  await panel.getByRole('link', {name: en ? 'Subscriptions' : 'Abos'}).click();
  await panel.getByText(en ? 'No entries on this page.' : 'Keine Einträge auf dieser Seite.').waitFor();
  await page.goto(origin + '/');
  await links.getByRole('link', {name: en ? 'Tax years' : 'Steuerjahre'}).click();
  await panel.getByText(en ? 'Documents: 3' : 'Belege: 3').waitFor();
  assert.match(await panel.innerText(), en ? /Entries: Unavailable/ : /Posten: Nicht verfügbar/);
  assert.deepEqual(requests, ['finance', 'subscriptions', 'tax'].map(kind => [kind, '?limit=25&offset=0', true]));
  await page.evaluate(() => localStorage.removeItem('bach_device_token'));
  await panel.locator('li').first().waitFor({state: 'detached'});
  assert.doesNotMatch(await panel.innerText(), /2026/);
});

test('missing authorization cannot activate the legacy readers or the wrong list', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, panel, requests} = await visit(t, 'en', [
    grant('subscriptions'), {...grant('finance'), available: false}, {...grant('tax'), auth: 'bearer-token'},
  ]);
  for (const path of ['/financial?view=finance', '/steuer']) {
    await page.goto(origin + path);
    await panel.waitFor();
    assert.deepEqual(requests, []);
  }
});

test('malformed summaries, missing snapshot and revoked device never expose response text', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const replies = [
    {json: {...pages.finance, items: [{kind: 'account', balance: 'private-value', as_of: null}, pages.finance.items[1]]}, headers},
    {status: 503, json: {detail: 'private-value'}, headers},
    {status: 404, json: {detail: 'private-value'}, headers},
  ];
  const {page, panel} = await visit(t, 'en', [grant('finance')], () => replies.shift());
  await page.goto(origin + '/financial');
  await panel.getByText('Could not load the list.').waitFor();
  await panel.getByText('Try again').click();
  await panel.getByText('The local snapshot is unavailable.').waitFor();
  await panel.getByText('Try again').click();
  await panel.getByText('Check sign-in and permission for this device.').waitFor();
  assert.doesNotMatch(await panel.innerText(), /private-value/);
  assert.deepEqual(replies, []);
});


test('an older SQLite build explains the missing check without reading account data', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, panel, requests} = await visit(t, 'en', [
    {...grant('finance'), available: false, reason_code: 'finance_snapshot_check_unavailable'},
  ]);
  await page.goto(origin + '/');
  const links = page.locator('#personal-links');
  await links.getByText(/SQLite serialization/).waitFor();
  assert.equal(await links.locator('a').count(), 0);
  await page.goto(origin + '/financial');
  await panel.getByText(/Python 3.11/).waitFor();
  assert.deepEqual(requests, []);
});


test('subscriptions keep the unavailable finance notice after loading', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, panel, requests} = await visit(t, 'de', [
    grant('subscriptions'), {...grant('finance'), available: false, reason_code: 'finance_snapshot_check_unavailable'},
  ]);
  await page.goto(origin + '/financial');
  await panel.getByText('Keine Einträge auf dieser Seite.').waitFor();
  assert.match(await panel.innerText(), /SQLite-Serialisierung/);
  assert.deepEqual(requests, [['subscriptions', '?limit=25&offset=0', true]]);
});
