import assert from 'node:assert/strict';
import test from 'node:test';
import {browser, open} from './fixtures/workspace-browser.mjs';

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

test('buoy stays in the header across themes and can sink and return by keyboard', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/', {host: 'mile201', width: 320});
  const boat = page.locator('#header-paper-boat-btn');
  const restore = page.locator('#header-boat-restore-btn');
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
  await boat.focus();
  assert.equal(await boat.locator('svg').evaluate(node => getComputedStyle(node).animationName), 'none');
  for (let count = 0; count < 3; count += 1) await page.keyboard.press('Enter');
  await restore.waitFor();
  assert.equal(await restore.evaluate(node => node === document.activeElement), true);
  await page.keyboard.press('Enter');
  await boat.waitFor();
  assert.equal(await boat.evaluate(node => node === document.activeElement), true);
});
