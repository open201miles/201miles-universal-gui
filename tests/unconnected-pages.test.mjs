// Pages without a data source on 201miles say so and name another way, instead of showing failed requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {pageIsUnconnected, unconnectedPage, unconnectedPages} from '../src/lib/unconnected-pages.mjs';
import {workspaceCopy} from '../src/lib/workspace-copy.mjs';
import {sharedDist} from './fixtures/shared-dist.mjs';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

test('only 201miles shows the notice, and only until its host declares the page', () => {
  const declared = status => ({pages: [{path: '/life', status}]});
  assert.equal(pageIsUnconnected('/life', 'mile201', {pages: []}), true);
  assert.equal(pageIsUnconnected('/life', 'mile201', null), true);
  assert.equal(pageIsUnconnected('/life', 'mile201', declared('unavailable')), true);
  assert.equal(pageIsUnconnected('/life', 'mile201', declared('configured')), false);
  assert.equal(pageIsUnconnected('/tasks', 'mile201', {pages: []}), false);
  // The overview of rules and locks is connected as soon as one of its two lists is.
  const lists = (rules, locks) => ({pages: [{path: '/governance/regeln', status: rules}, {path: '/governance/sperren', status: locks}]});
  assert.equal(pageIsUnconnected('/governance', 'mile201', lists('unavailable', 'unavailable')), true);
  assert.equal(pageIsUnconnected('/governance', 'mile201', lists('unavailable', 'configured')), false);
  assert.equal(pageIsUnconnected('/governance', 'mile201', lists('configured', 'unavailable')), false);
  for (const host of ['shared', 'unknown', 'signed-out']) assert.equal(pageIsUnconnected('/life', host, null), false);
  assert.equal(unconnectedPage('constructor'), null);
});

test('every notice is on its own page, leads to a connected page and exists in English', async () => {
  const dist = await sharedDist(root);
  const found = readdirSync(dist, {recursive: true}).filter(file => file.endsWith('.html'))
    .flatMap(file => [...readFileSync(join(dist, file), 'utf8').matchAll(/data-unconnected="([^"]+)"/g)]
      .map(match => [file.replaceAll('\\', '/'), match[1]]));
  assert.deepEqual(found.map(([, path]) => path).sort(), [...unconnectedPages].sort());
  for (const [file, path] of found) assert.equal('/' + file.replace(/(\/index)?\.html$/, ''), path);
  for (const path of unconnectedPages) {
    const {missing, href, label} = unconnectedPage(path);
    const target = href.split('?')[0];
    assert.ok(!unconnectedPages.includes(target) && existsSync(join(dist, target + '.html')), href);
    for (const text of [missing, label]) assert.notEqual(workspaceCopy(text, true), text);
  }
});

test('the notice replaces the page, follows the language and leads on', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/talk', {host: 'mile201'});
  const main = page.locator('#main-content');
  await main.getByRole('heading', {name: 'Diese Seite ist noch nicht angebunden'}).waitFor();
  assert.equal(await main.getByRole('heading').count(), 1);
  await page.locator('#lang-switcher').selectOption('en');
  await main.getByRole('heading', {name: 'This page is not connected yet'}).waitFor();
  await page.setViewportSize({width: 320, height: 640});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await main.getByRole('link', {name: 'Open chat'}).click();
  await page.waitForURL(origin + '/chat');
});

test('a shared host keeps its page', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/talk', {host: 'shared'});
  await page.locator('html[data-workspace-host="shared"]').waitFor();
  assert.equal(await page.locator('[data-unconnected]').isVisible(), false);
  assert.ok(await page.locator('#main-content').getByRole('heading').first().isVisible());
});
