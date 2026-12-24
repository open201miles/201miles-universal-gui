// Locks and rules of mile201 are simple lists in the chosen language. An unreadable list never reads as "nothing is locked".
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import test from 'node:test';
import {pairs} from '../scripts/page-copy.mjs';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const at = '2026-12-24T18:00:00Z';
const locks = rows => ({availability: 'available', source: 'lock-master', error: null, checked_at: at, scanned_at: at, count: rows.length, locks: rows});
const rule = {id: 'r1', kind: 'rule', title: 'Keine Mails ohne Freigabe'};
const registry = entries => ({availability: 'available', entries});

async function visit(t, path, answers, host = 'mile201') {
  const page = await open(t, '/help', {host});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(origin + '/api/gui/capabilities', route => host !== 'mile201' ? route.fallback() : route.fulfill({json: {
    schema: 'mile201.gui.capabilities.v1', system: {id: 'mile201'}, schema_version: 11, endpoints: [],
    gui: {integrity_verified: true, release_pin_verified: true, files_verified: 46},
    pages: ['/governance/sperren', '/governance/regeln'].map(path => ({path, status: 'configured'}))}}));
  for (const [name, answer] of Object.entries(answers)) {
    await page.route(origin + '/api/governance/' + name + '**', route => route.fulfill(answer));
  }
  await page.goto(origin + path);
  return {page, errors};
}

test('the locks page is a simple list in every language', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, errors} = await visit(t, '/governance/sperren', {locks: {json: locks([{name: 'LOCK.api.txt', scope: 'Projekt/api', type: 'scoped', status: 'active'}])}});
  const box = page.locator('[data-plain-governance]');
  await box.getByText('Projekt/api').waitFor();
  assert.equal(await box.getByRole('heading', {level: 1}).innerText(), 'Sperren');
  assert.equal(await page.locator('#gov-meta').isVisible(), false);
  await page.locator('[data-plain-technical] > summary').click();
  await page.locator('#gov-rows table').waitFor();
  await page.setViewportSize({width: 320, height: 640});
  for (const [code, title] of [['en', 'Locks'], ['fr', 'Verrous'], ['ar', 'الأقفال'], ['de', 'Sperren']]) {
    await page.locator('#lang-switcher').selectOption(code);
    await box.getByRole('heading', {name: title, exact: true}).waitFor();
    assert.ok((await page.title()).startsWith(title), await page.title());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), code);
  }
  assert.deepEqual(errors, []);
});

test('the overview shows both lists, and says when one is unknown', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page} = await visit(t, '/governance', {locks: {status: 503, json: {detail: 'x'}}, 'policy-registry': {json: registry([rule])}});
  const box = page.locator('[data-plain-governance]');
  await box.getByText('Die Sperren konnten nicht geladen werden.', {exact: false}).waitFor();
  await box.getByText('Keine Mails ohne Freigabe').waitFor();
  assert.equal(await box.getByText('Zurzeit ist nichts gesperrt.').count(), 0);
  await page.route(origin + '/api/governance/locks', route => route.fulfill({json: {...locks([]), availability: 'stale'}}));
  await box.getByRole('button', {name: 'Aktualisieren'}).click();
  await box.getByText('Keine Mails ohne Freigabe').waitFor();
  assert.equal(await box.getByText('Zurzeit ist nichts gesperrt.').count(), 0);
  await page.route(origin + '/api/governance/locks', route => route.fulfill({json: locks([])}));
  await box.getByRole('button', {name: 'Aktualisieren'}).click();
  await box.getByText('Zurzeit ist nichts gesperrt.').waitFor();
});

test('a missing lock folder keeps the warning and the locks that were found', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const found = locks([{name: 'LOCK.api.txt', scope: 'Projekt/api', type: 'scoped', status: 'active'}]);
  const {page} = await visit(t, '/governance/sperren', {locks: {json: {...found, availability: 'partial'}}});
  const box = page.locator('[data-plain-governance]');
  await box.getByText('Projekt/api').waitFor();
  assert.ok(await box.getByText('Es kann trotzdem etwas gesperrt sein.', {exact: false}).isVisible());
});

test('an address with a tab opens the technical part, and a shared host keeps its page', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const own = await visit(t, '/governance/regeln?tab=registry', {'policy-registry': {json: registry([])}});
  await own.page.getByText('Es sind noch keine Regeln eingetragen.').waitFor();
  assert.ok(await own.page.locator('#gov-tablist').isVisible());
  const shared = await visit(t, '/governance/sperren', {locks: {json: locks([])}}, 'shared');
  await shared.page.locator('html[data-workspace-host="shared"]').waitFor();
  assert.equal(await shared.page.locator('[data-plain-governance]').isVisible(), false);
  assert.ok(await shared.page.locator('#gov-count-badge, #locks-count-badge').first().isVisible());
});

test('every language has all texts of the lists', () => {
  const {texts} = pairs(readFileSync(new URL('../src/scripts/plain-governance.mjs', import.meta.url), 'utf8'));
  const folder = new URL('../src/i18n/pages/', import.meta.url);
  assert.ok(texts.length > 10);
  for (const name of readdirSync(folder)) {
    const pack = JSON.parse(readFileSync(new URL(name, folder), 'utf8'));
    for (const [german] of texts) assert.ok(pack.texts[german], name + ': ' + german);
  }
});
