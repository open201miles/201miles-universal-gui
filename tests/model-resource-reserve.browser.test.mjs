import {silenceBrowser} from '../scripts/quiet-browser.mjs';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {extname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {sharedDist} from './fixtures/shared-dist.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const origin = 'http://localhost:41389';
const model = 'qwen3:8b-local';

const snapshot = (revision, overrides = {}) => ({
  ok: true, model, revision, digest: 'sha256:local-model', weight_floor_bytes: 104857601,
  num_ctx: 8192, budget_num_ctx: 8192, enabled: false,
  memory_reserve_bytes: null, disk_reserve_bytes: null, wait_seconds: null, poll_seconds: null,
  weight_budget_bytes: null, kv_headroom_bytes: null, overhead_bytes: null,
  ...overrides,
});

let browser;
let dist;
test.before(async () => {
  try {
    const {chromium} = await import('playwright-core');
    browser = await chromium.launch(process.env.PLAYWRIGHT_CHANNEL ? {channel: process.env.PLAYWRIGHT_CHANNEL} : {});
  } catch { return; }
  dist = await sharedDist(root);
});
test.after(async () => { await browser?.close(); });

test('conflict reload failure preserves the installed-model draft until explicit retry', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  let resourceReads = 0;
  let resourceWrites = 0;
  let lastPayload = null;
  const page = await browser.newPage({locale: 'de-DE'});
  await silenceBrowser(page.context());
  t.after(() => page.close());
  await page.route(`${origin}/**`, async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/system/models/tuning') {
      return route.fulfill({json: {ok: true, host_ram_gib: 32, models: [
        {model, installed: true, supported_on_host: true, num_ctx: 8192, num_ctx_safe: 8192, num_ctx_max: 32768},
        {model: 'cloud-only-model', installed: false, supported_on_host: true, num_ctx: 8192, num_ctx_safe: 8192, num_ctx_max: 32768},
      ]}});
    }
    if (url.pathname === '/api/system/models/resource-reserve' && route.request().method() === 'GET') {
      resourceReads += 1;
      if (resourceReads === 1) return route.fulfill({json: snapshot(null)});
      if (resourceReads === 2) return route.fulfill({status: 503, json: {detail: 'fixture unavailable'}});
      return route.fulfill({json: snapshot('r2', {
        memory_reserve_bytes: 1048576, disk_reserve_bytes: 2097152, wait_seconds: 10, poll_seconds: 2,
        weight_budget_bytes: 314572800, kv_headroom_bytes: 4194304, overhead_bytes: 5242880,
      })});
    }
    if (url.pathname === '/api/system/models/resource-reserve' && route.request().method() === 'PUT') {
      resourceWrites += 1;
      lastPayload = route.request().postDataJSON();
      if (resourceWrites === 1) return route.fulfill({status: 409, json: {detail: 'version conflict'}});
      return route.fulfill({json: snapshot('r3', {...lastPayload, revision: 'r3', budget_num_ctx: 8192})});
    }
    const file = join(dist, url.pathname === '/settings' ? 'settings.html' : url.pathname);
    if (!existsSync(file) || !extname(file)) return route.fulfill({status: 404, json: {}});
    const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css'};
    return route.fulfill({contentType: types[extname(file)] || 'application/octet-stream', body: readFileSync(file)});
  });
  await page.goto(`${origin}/settings?tab=core`);
  const details = page.locator('#resource-reserve-details');
  await details.locator('summary').click();
  await page.locator('#resource-reserve-model option').first().waitFor({state: 'attached'});
  await page.locator('#resource-reserve-status').filter({hasText: 'Werte sind noch nicht festgelegt'}).waitFor();
  assert.equal(await page.locator('#resource-reserve-model option').count(), 1);
  assert.equal(await page.locator('#resource-reserve-model option').first().textContent(), model);

  await page.locator('#resource-reserve-enabled').check();
  const values = {
    memory_reserve_bytes: '1', disk_reserve_bytes: '2', wait_seconds: '8', poll_seconds: '3',
    weight_budget_bytes: '300', kv_headroom_bytes: '4', overhead_bytes: '5',
  };
  for (const [key, value] of Object.entries(values)) await page.locator(`#resource-reserve-${key}`).fill(value);
  await page.locator('#resource-reserve-save').click();
  await page.locator('#resource-reserve-status').filter({hasText: 'aktualisiere erneut oder verwirf ihn'}).waitFor();
  assert.equal(resourceWrites, 1, 'a 409 must not trigger another PUT');
  for (const [key, value] of Object.entries(values)) assert.equal(await page.locator(`#resource-reserve-${key}`).inputValue(), value);

  await page.locator('#resource-reserve-refresh').click();
  await page.locator('#resource-reserve-status').filter({hasText: 'Die neue Serverrevision ist geladen'}).waitFor();
  assert.equal(await page.locator('#resource-reserve-memory_reserve_bytes').inputValue(), '1');
  assert.equal(await page.locator('#resource-reserve-model').inputValue(), model);
  assert.equal(await page.locator('#resource-reserve-budget-num-ctx').textContent(), '8.192 Token');
  await page.locator('#resource-reserve-save').click();
  await page.locator('#resource-reserve-status').filter({hasText: 'gespeichert und vom Adapter bestätigt'}).waitFor();
  assert.equal(resourceWrites, 2, 'the second PUT requires an explicit user click');
  assert.equal(lastPayload.expected_revision, 'r2');
  assert.equal(lastPayload.memory_reserve_bytes, 1048576);
  assert.equal(lastPayload.weight_budget_bytes, 314572800);
  assert.equal('num_ctx' in lastPayload, false);
});
