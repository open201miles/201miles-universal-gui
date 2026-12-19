import test from 'node:test';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

function historyButton(page) {
  return page.getByRole('button', {name: 'Zurück', exact: true});
}

async function follow(page, href) {
  await page.evaluate(target => {
    const link = document.createElement('a');
    link.href = target;
    link.textContent = 'Testnavigation öffnen';
    document.querySelector('#main-content').prepend(link);
  }, href);
  await page.getByRole('link', {name: 'Testnavigation öffnen'}).click();
  await page.waitForURL(new URL(href, origin).href);
}

test('Talk returns to each actual internal origin, even with a conflicting from parameter', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  for (const source of ['/help', '/sensation']) {
    const page = await open(t, source, {host: 'shared'});
    await follow(page, '/talk?from=governance');
    await historyButton(page).waitFor();
    assert.equal(await historyButton(page).count(), 1);
    assert.equal(await page.locator('[data-breadcrumb]').isVisible(), false);
    await historyButton(page).click();
    await page.waitForURL(origin + source);
  }
});

test('direct and external entries offer the same explicit internal fallback', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const direct = await open(t, '/talk?from=governance', {host: 'shared'});
  const directLink = direct.getByRole('link', {name: 'Chat öffnen', exact: true});
  await directLink.waitFor();
  assert.equal(await directLink.getAttribute('href'), '/chat');
  assert.equal(await historyButton(direct).count(), 0);

  const incoming = await open(t, '/help', {host: 'shared'});
  const external = 'https://external.test/incoming';
  await incoming.route(external, route => route.fulfill({
    contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><meta charset="utf-8"><a href="' + origin + '/talk">Talk öffnen</a>',
  }));
  await incoming.goto(external);
  await incoming.getByRole('link', {name: 'Talk öffnen'}).click();
  await incoming.waitForURL(origin + '/talk');
  assert.equal(await historyButton(incoming).count(), 0);
  const fallback = incoming.getByRole('link', {name: 'Chat öffnen', exact: true});
  assert.equal(await fallback.getAttribute('href'), '/chat');
  await fallback.click();
  await incoming.waitForURL(origin + '/chat');
});

test('browser back steps through fragment entries and restores the named fallback at direct entry', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/talk', {host: 'shared'});
  await follow(page, '/talk#talk-main-model');
  await historyButton(page).click();
  await page.waitForURL(origin + '/talk');
  await page.getByRole('link', {name: 'Chat öffnen', exact: true}).waitFor();
  assert.equal(await historyButton(page).count(), 0);
  const companion = await open(t, '/talk?companion=1', {host: 'shared'});
  await companion.getByRole('button', {name: 'Fenster schließen', exact: true}).waitFor();
  assert.equal(await historyButton(companion).count(), 0);
});

async function legacyPage(t, route) {
  const page = await open(t, '/', {host: 'shared'});
  await page.addInitScript(() => Object.defineProperty(window, 'navigation', {value: undefined}));
  await page.goto(origin + route);
  return page;
}

test('older engines retain both fragment steps and stop at direct entry', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await legacyPage(t, '/talk');
  await follow(page, '/talk#talk-main-model');
  await historyButton(page).waitFor();
  await page.evaluate(() => { location.hash = 'zweiter-anker'; });
  await page.waitForURL(origin + '/talk#zweiter-anker');
  await historyButton(page).click();
  await page.waitForURL(origin + '/talk#talk-main-model');
  await historyButton(page).click();
  await page.waitForURL(origin + '/talk');
  await page.getByRole('link', {name: 'Chat öffnen', exact: true}).waitFor();
  assert.equal(await historyButton(page).count(), 0);
});

test('older engines distinguish an internal click from an alias replacing the current entry', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await legacyPage(t, '/help?source=example');
  await follow(page, '/talk?from=governance');
  await historyButton(page).click();
  await page.waitForURL(origin + '/help?source=example');
  await page.evaluate(() => location.replace('/talk?from=governance'));
  await page.waitForURL(origin + '/talk?from=governance');
  await page.getByRole('link', {name: 'Chat öffnen', exact: true}).waitFor();
  assert.equal(await historyButton(page).count(), 0);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('bach-back-transition')), null);
});
