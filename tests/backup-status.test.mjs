// SPDX-License-Identifier: MIT
import test from 'node:test';
import assert from 'node:assert/strict';
import {refreshMaintenanceStatus} from '../src/scripts/maintenance-page.mjs';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const fresh = {
  schema: 'mile201.wartung-status.v1', availability: 'available', error: null, observed_at: '2026-12-26T10:00:00+00:00',
  backup: {source: 'snapshot_heartbeat', backup_count: 4, oldest_backup: '2026-12-26T02:25:05+00:00',
    last_backup: '2026-12-26T02:25:09+00:00'},
};
const empty = {schema: 'mile201.cognitive-state.v1', availability: 'unavailable', source: 'usmc',
  error: 'memory_store_not_initialized', langzeit_gedaechtnis: null};
const fake = status => async url => new Response(JSON.stringify({
  '/api/wartung/status': status, '/api/memory/cognitive-state': empty,
  '/api/governance/locks': {count: null, availability: 'unavailable'},
  '/api/daemon/status': {running: true},
}[url]));
function doc() {
  const ui = {};
  return {getElementById: id => ui[id] ??= {dataset: {}}};
}

test('show complete backup receipts separately from empty memory and unverified zeroes', async () => {
  const d = doc(), get = id => d.getElementById('maint-' + id).textContent;
  assert.equal((await refreshMaintenanceStatus(d, fake(fresh))).okCount, 2);
  assert.match(get('kpi-backup'), /4 Quellen/);
  assert.match(get('backup-detail'), /Ältester Beleg/);
  assert.match(get('db-detail'), /noch nicht initialisiert/);
  assert.equal(d.getElementById('maint-db-badge').dataset.tone, 'warn');
  for (const invalid of [{last_backup: 'secret'}, {backup_count: 0}, {backup_count: '4'}, {source: 'unrelated'},
    {oldest_backup: '2026-12-26T08:01:00+00:00'}, {last_backup: '2026-12-27T02:25:05+00:00'},
    {oldest_backup: '2026-12-13T02:25:09+00:00'}]) {
    const result = await refreshMaintenanceStatus(d, fake({...fresh, backup: {...fresh.backup, ...invalid}}));
    assert.equal(result.okCount, 1);
    assert.doesNotMatch(get('backup-detail'), /secret|4 Quellen/);
    assert.match(get('kpi-backup'), /Unbestätigt/);
  }
  for (const [error, message] of [
    ['backup_receipt_stale', /48 Stunden/], ['backup_receipt_missing', /fehlt/],
    ['backup_receipt_invalid', /nicht zusammen/], ['backup_provider_not_configured', /nicht eingerichtet/],
    ['backup_configuration_invalid', /Konfiguration/],
  ]) {
    const result = await refreshMaintenanceStatus(d, fake({...fresh, availability: 'unavailable', error}));
    assert.equal(result.okCount, 1);
    assert.match(get('backup-detail'), message);
    assert.doesNotMatch(get('kpi-backup'), /4 Quellen/);
  }
});

test('a late successful maintenance refresh cannot replace a newer failure', async () => {
  const d = doc();
  let unblock;
  const wait = new Promise(resolve => { unblock = resolve; });
  const slow = refreshMaintenanceStatus(d, async url => { await wait; return fake(fresh)(url); });
  await refreshMaintenanceStatus(d, async () => new Response('{}', {status: 401}));
  unblock();
  await slow;
  assert.doesNotMatch(d.getElementById('maint-kpi-backup').textContent, /4 /);
  assert.match(d.getElementById('maint-kpi-sources').textContent, /^0/);
});

for (const en of [false, true]) test('maintenance backup proof and refresh on ' + (en ? 'EN' : 'DE'), async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 360, endpoints: [
    '/api/wartung/status', '/api/daemon/status', '/api/memory/cognitive-state', '/api/governance/locks',
  ].map(path => ({method: 'GET', path, available: true}))});
  if (en) await page.addInitScript(() => localStorage.setItem('bach-lang', 'en'));
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.route(origin + '/api/gui/capabilities', r => r.fulfill({json: {
    schema: 'mile201.gui.capabilities.v1', system: {id: 'mile201'}, schema_version: 11,
    pages: [{path: '/maintenance', status: 'configured'}],
    endpoints: ['/api/wartung/status', '/api/daemon/status', '/api/memory/cognitive-state', '/api/governance/locks']
      .map(path => ({method: 'GET', path, available: true})),
  }}));
  let backup = fresh;
  await page.route(origin + '/api/wartung/status', route => route.fulfill({json: backup}));
  await page.route(origin + '/api/memory/cognitive-state', route => route.fulfill({json: empty}));
  await page.route(origin + '/api/daemon/status', route => route.fulfill({json: {running: true}}));
  await page.route(origin + '/api/governance/locks', route => route.fulfill({json: {availability: 'available', count: 0}}));
  await page.goto(origin + '/maintenance');
  const kpi = page.locator('#maint-kpi-backup');
  await kpi.filter({hasText: en ? '4 sources' : '4 Quellen'}).waitFor({timeout: 5000});
  assert.match(await page.locator('#maint-refresh-btn').innerText(), en ? /Refresh status/ : /Status aktualisieren/);
  assert.match(await page.locator('#maint-db-detail').innerText(), en ? /not been initialized/ : /noch nicht initialisiert/);
  backup = {...fresh, availability: 'unavailable', error: 'backup_receipt_stale', backup: null};
  await page.locator('#maint-refresh-btn').click();
  await page.locator('#maint-backup-detail').filter({hasText: en ? '48 hours' : '48 Stunden'}).waitFor({timeout: 5000});
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  assert.deepEqual(errors, []);
});
