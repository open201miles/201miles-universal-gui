import assert from 'node:assert/strict';
import test from 'node:test';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

test('header details follow hover, tab focus, keyboard dismissal and an outside pointer', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/', {host: 'mile201'});
  const backend = page.getByRole('button', {name: 'Backendstatus'});
  const details = page.locator('#header-backend-panel');
  await details.waitFor({state: 'hidden'});
  await backend.hover();
  await details.getByText('Backend lokal', {exact: true}).waitFor();
  await page.keyboard.press('Escape');
  await details.waitFor({state: 'hidden'});
  await backend.focus();
  await details.waitFor();
  await page.keyboard.press('Tab');
  const action = details.getByRole('link', {name: 'Verbindung ansehen'});
  assert.equal(await action.evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Escape');
  await details.waitFor({state: 'hidden'});
  assert.equal(await backend.evaluate(node => node === document.activeElement), true);
  await backend.click();
  await details.waitFor();
  await page.locator('#main-header').click({position: {x: 2, y: 2}});
  await details.waitFor({state: 'hidden'});
});

test('switching from keyboard to mouse preserves the status action through pointer down', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/', {host: 'shared'});
  const backend = page.getByRole('button', {name: 'Backendstatus'});
  const model = page.getByRole('button', {name: 'Modell- und RAM-Status'});
  await backend.focus();
  await page.keyboard.press('Tab');
  const link = page.getByRole('link', {name: 'Verbindung ansehen'});
  assert.equal(await link.evaluate(n => n === document.activeElement), true);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await backend.evaluate(n => n === document.activeElement), true);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.equal(await model.evaluate(n => n === document.activeElement), true);
  await model.press('Enter');
  const action = page.locator('#header-resource-status-action');
  await action.waitFor();
  const box = await action.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  assert.equal(await action.isVisible(), true);
  await page.mouse.up();
  await page.waitForURL(origin + '/settings?tab=core');
});

test('native RAM status shows missing evidence and links to the read-only agent slots', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/', {host: 'mile201', calls, width: 320});
  const ram = page.getByRole('button', {name: 'Modell- und RAM-Status'});
  await ram.click();
  const panel = page.locator('#header-resource-panel');
  await panel.getByText('RAM-Status nicht verfügbar').waitFor();
  assert.equal(await panel.locator('#header-resource-status-action').getAttribute('href'), '/agenten/running');
  assert.equal(await ram.getAttribute('data-tone'), 'unknown');
  assert.equal(calls.includes('/api/system/cluster-cockpit'), false);
  assert.equal(calls.includes('/api/fackel'), false);
});

test('the non-interactive buoy stays beside the logo, respects motion settings and can be switched off', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/', {host: 'mile201', width: 320});
  const boat = page.locator('.header-paper-boat-hull');
  assert.equal(await page.locator('#header-ocean-waterline :is(button, a, [tabindex])').count(), 0);
  await page.waitForFunction(() => document.getElementById('gui-brand-image').dataset.buoyMark === 'true');
  await page.locator('#gui-brand-image').waitFor({state: 'hidden'});
  for (const theme of ['dark', 'light', 'warm', 'ocean']) {
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    for (const width of [320, 420, 768, 861, 1440]) {
      await page.setViewportSize({width, height: 860});
      const fits = await boat.evaluate(node => {
        const rect = node.getBoundingClientRect();
        const header = node.closest('header').getBoundingClientRect();
        const left = node.closest('.header-left');
        const preceding = left.querySelector('.logo').getBoundingClientRect();
        const following = left.querySelector('.header-status-controls').getBoundingClientRect();
        return rect.width >= 40 && rect.bottom <= header.bottom &&
          preceding.right <= rect.left && rect.right <= following.left;
      });
      assert.equal(fits, true, theme + ' ' + width);
    }
  }
  assert.equal(await boat.locator('svg').evaluate(node => getComputedStyle(node).animationName), 'none');
  await page.evaluate(() => sessionStorage.setItem('bach-boat-sunk-session', '1'));
  await page.goto(origin + '/settings?tab=appearance');
  await page.emulateMedia({reducedMotion: 'no-preference'});
  const preference = page.locator('#boat-mode-select');
  await preference.selectOption('logo');
  assert.equal(await boat.locator('svg').evaluate(node => getComputedStyle(node).animationName), 'none');
  await preference.selectOption('off');
  await boat.waitFor({state:'hidden'});
  await page.reload();
  await page.waitForFunction(() => window.bachBoatMode?.get() === 'off');
  assert.equal(await boat.isVisible(), false);
  assert.equal(await page.locator('#gui-brand-image').isVisible(), false);
  assert.equal(await page.locator('#gui-brand-label').isVisible(), true);
  await preference.selectOption('on');
  await boat.waitFor();
  assert.match(await boat.locator('svg').evaluate(node => getComputedStyle(node).animationName), /paperBoatBobbing/);
  assert.equal(await page.locator('#header-boat-restore-btn').count(), 0);
});
