import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const path = '/skills/plugins';
const inventory = '/api/capabilities/plugins/inventory';
const fixture = new URL('./fixtures/plugin-inventory-handler.json', import.meta.url);

for (const width of [320, 1440]) {
  test('plugin cards reflect the last client observation, including unknown, at ' + width, async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const page = await open(t, '/help', {host: 'shared', width});
    const {response} = JSON.parse(readFileSync(fixture, 'utf8'));
    const methods = [];
    await page.route(origin + '/api/**', route => {
      const request = route.request();
      if (request.method() !== 'GET' || new URL(request.url()).pathname === inventory) {
        methods.push(request.method());
        return route.fulfill({json: response});
      }
      return route.fallback();
    });
    await page.goto(origin + path);
    const cards = page.locator('#board-items .capability-card');
    const state = name => cards.filter({hasText: name}).locator('.plug-state');
    const alpha = state('alpha-tools'), beta = state('beta-tools'), delta = state('delta-tools');
    await alpha.waitFor();
    assert.equal(await alpha.getAttribute('data-state'), 'plugged');
    assert.equal(await beta.getAttribute('data-state'), 'unplugged');
    assert.equal(await delta.getAttribute('data-state'), 'unknown');
    assert.match(await delta.locator('.plug-headline').innerText(), /unbekannt/i);
    assert.equal(await cards.locator('button, [role="switch"], [aria-pressed], input[type="checkbox"]').count(), 0);
    await alpha.locator('.plug-headline').click();
    await alpha.locator('summary').click();
    assert.equal(await alpha.locator('details[open]').count(), 1);
    assert.equal(await alpha.getAttribute('data-state'), 'plugged');
    assert.deepEqual(methods, ['GET']);
    response.items.find(item => item.name === 'alpha-tools').enabled_in_client = false;
    await page.locator('#board-refresh').click();
    await cards.filter({hasText: 'alpha-tools'}).locator('.plug-state[data-state=unplugged]').waitFor();
    assert.equal(await delta.getAttribute('data-state'), 'unknown');
    assert.deepEqual(methods, ['GET', 'GET']);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  });
}

test('the native host keeps the module link and never requests the shared plugin inventory', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const calls = [];
  const page = await open(t, path, {width: 390, host: 'mile201', calls});
  await page.getByText(/Dieser Host zeigt hier keine Plugins/).first().waitFor();
  assert.ok(await page.locator('main a[href="/modules"]:visible').count() > 0);
  assert.equal(await page.locator('#board-items button:visible').count(), 0);
  assert.ok(!calls.includes(inventory));
});
