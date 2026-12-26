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
  for (const count of [2, 1, 0]) {
    backup = {backup: {backup_count: count, last_backup: count ? '2026-11-26T20:14:23' : null}};
    const next = page.waitForResponse(origin + '/api/wartung/status');
    await page.locator('#maint-refresh-btn').click();
    await next;
    const label = count === 0 ? (en ? 'No backups counted' : 'Kein Backup gezählt')
      : count === 1 ? (en ? '1 backup' : '1 Backup') : (en ? '2 backups' : '2 Backups');
    await kpi.filter({hasText: label}).waitFor({timeout: 3000});
    assert.match(await page.locator('#maint-backup-detail').innerText(), en ? /directory/i : /Verzeichnis/i);
  }
  backup = {backup: {backup_count: 3, source: 'snapshot_heartbeat'}};
  await page.locator('#maint-refresh-btn').click();
  await kpi.filter({hasText: en ? 'Unknown' : 'Unbekannt'}).waitFor({timeout: 3000});
  assert.match(await page.locator('#maint-backup-detail').innerText(), en ? /could not be confirmed/ : /nicht bestätigt/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  assert.deepEqual(errors, []);
});

const march = {
  ...fresh, observed_at: '2026-03-02T09:00:00.000001Z',
  backup: {...fresh.backup, backup_count: 2, oldest_backup: '2026-02-28T09:00:00.000001+00:00',
    last_backup: '2026-03-02T02:25:00Z'},
};

for (const [label, invalid] of [
  ['not a leap year', {oldest_backup: '2026-02-29T04:05:06Z'}],
  ['midnight rollover', {oldest_backup: '2026-02-28T24:00:00Z'}],
  ['February overflow', {last_backup: '2026-02-30T01:00:00Z'}],
  ['single source, two times', {backup_count: 1}],
  ['single source, different microseconds', {backup_count: 1, oldest_backup: '2026-03-02T02:25:00.000002Z'}],
  ['older by one microsecond', {oldest_backup: '2026-02-28T09:00:00.000000Z'}],
  ['newer than observation', {last_backup: '2026-03-02T09:00:00.000002Z'}],
  ['beyond host precision', {last_backup: '2026-03-02T02:25:00.0000001Z'}],
]) test('unconfirmed backup receipt for ' + label, async () => {
  const d = doc();
  const status = {...march, backup: {...march.backup, ...invalid}};
  assert.equal((await refreshMaintenanceStatus(d, fake(status))).okCount, 1);
  assert.match(d.getElementById('maint-kpi-backup').textContent, /Unbestätigt/);
});

for (const schema of ['mile201.wartung-status.v2', null, undefined]) {
  test('unrecognized source schema ' + schema + ' is never a directory count', async () => {
    const d = doc();
    for (const backup of [march.backup, {...march.backup, oldest_backup: '2026-01-03T08:00:00Z'},
      {source: null, backup_count: 2}, {oldest_backup: march.backup.oldest_backup, backup_count: 2}]) {
      assert.equal((await refreshMaintenanceStatus(d, fake({schema, backup}))).okCount, 1);
      assert.doesNotMatch(d.getElementById('maint-kpi-backup').textContent, /\d/);
    }
    if (schema !== undefined) {
      assert.equal((await refreshMaintenanceStatus(d, fake({schema, backup: {backup_count: 2}}))).okCount, 1);
    }
  });
}

test('receipt dates support UTC offsets, leap day and the exact 48 hour boundary', async () => {
  const d = doc();
  assert.equal((await refreshMaintenanceStatus(d, fake(march))).okCount, 2);
  const day = '2024-02-29T00:00:00';
  const one = {...march, observed_at: day + '.1Z', backup: {...march.backup, backup_count: 1,
    last_backup: day + '.10000+00:00', oldest_backup: day + '.100000Z'}};
  assert.equal((await refreshMaintenanceStatus(d, fake(one))).okCount, 2);
  assert.equal(d.getElementById('maint-kpi-backup').textContent, '1 Quelle');
  assert.equal((await refreshMaintenanceStatus(d, fake({...one, observed_at: '2024-02-29T24:00:00Z'}))).okCount, 1);
});
