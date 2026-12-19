import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const path = '/api/capabilities';
const catalogue = () => {
  const data = JSON.parse(readFileSync(new URL('./fixtures/catalog-projection.v1.json', import.meta.url), 'utf8'));
  const sample = data.items.find(item => item.id === 'skill:assist:note');
  for (let index = 1; index <= 153; index++) {
    data.items.push({
      ...sample,
      id: 'skill:assist:werkzeug-' + index,
      name: 'Werkzeug ' + index,
      path_label: 'skills/assist/werkzeug-' + index + '/SKILL.md',
    });
  }
  data.counts.skill += 153;
  data.count = data.items.length;
  return data;
};

async function skillsPage(t, options = {}) {
  const page = await open(t, '/help', {host: 'shared', ...options});
  const requests = [];
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => requests.push(new URL(request.url()).pathname));
  t.after(() => assert.deepEqual(errors, []));
  await page.route(origin + path + '/catalog', route => route.fulfill({json: catalogue()}));
  await page.route(origin + path + '/skills/library', route => route.fulfill({json: {
    schema: 'bach.skill-library.v1', skills: [{id: 'werkzeug-153', name: 'Werkzeug 153', description: 'Bereits installiert'}],
  }}));
  await page.route(origin + path + '/skills/werkzeug-153/source', route => route.fulfill({json: {
    id: 'werkzeug-153', source_version: 'a'.repeat(64), content: '# Anleitung für Werkzeug 153',
  }}));
  await page.route(origin + '/api/learning/hermes/stats', route => route.fulfill({json: {total_runs: 2, pending_candidates: 0}}));
  await page.route(origin + '/api/learning/hermes/candidates**', route => route.fulfill({json: {candidates: []}}));
  return {page, requests};
}

test('library has a bounded first page and lazy text even for a skill on a late page', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, requests} = await skillsPage(t, {width: 390, height: 844});
  await page.goto(origin + '/skills#skill-library');
  const library = page.locator('#skill-library');
  const items = library.getByRole('list', {name: 'Skills'}).locator(':scope > li');
  await library.getByText('1–12 von 155 Skills', {exact: true}).waitFor();
  assert.equal(await items.count(), 12);
  await library.getByRole('button', {name: 'Weiter'}).click();
  await library.getByText('13–24 von 155 Skills', {exact: true}).waitFor();
  assert.equal(requests.filter(url => url.includes('/skills/library') || url.endsWith('/source')).length, 0);
  await library.getByRole('searchbox', {name: 'Skills suchen'}).fill('Werkzeug 153');
  assert.equal(await items.count(), 1);
  await library.locator('summary').filter({hasText: 'Werkzeug 153'}).click();
  await library.getByText('# Anleitung für Werkzeug 153', {exact: true}).waitFor();
  assert.equal(requests.filter(url => url === path + '/skills/werkzeug-153/source').length, 1);
  await library.getByText('Katalogquellen und Fehler', {exact: true}).click();
  await library.getByText(/JSONDecodeError/).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await library.getByRole('link', {name: 'Anleitungen bearbeiten'}).click();
  await page.locator('#board-items [data-id="werkzeug-153"]').waitFor();
});

test('real hash entries, aliases and keyboard switching keep work confined to the active panel', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, requests} = await skillsPage(t);
  await page.goto(origin + '/skills');
  const tab = name => page.getByRole('tab', {name, exact: true});
  const readsForGardener = () => requests.filter(url => url.startsWith('/api/learning/hermes/'));
  const stats = page.locator('#hermes-status-badge');
  await page.locator('#skill-library').getByText('1–12 von 155 Skills', {exact: true}).waitFor();
  assert.equal(readsForGardener().length, 0);
  await tab('Anleitungen').focus();
  await page.keyboard.press('ArrowRight');
  await page.waitForURL(/#persona-routing$/);
  assert.equal(await tab('Persona-Routing').getAttribute('aria-selected'), 'true');
  assert.equal(await stats.isVisible(), false);
  assert.equal(readsForGardener().length, 0);
  await page.keyboard.press('End');
  await page.waitForURL(/#skill-gardener$/);
  await page.getByText('Skill-Gärtner: 2 Läufe · 0 offen', {exact: true}).waitFor();
  assert.equal(await tab('Skill-Gärtner').getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('#skill-library').isVisible(), false);
  assert.equal(await page.locator('#skill-create').isVisible(), false);
  await page.goBack();
  await page.waitForURL(/#persona-routing$/);
  assert.equal(await tab('Persona-Routing').getAttribute('aria-selected'), 'true');
  await page.goForward();
  await page.waitForURL(/#skill-gardener$/);
  assert.equal(await tab('Skill-Gärtner').getAttribute('aria-selected'), 'true');
  const before = requests.length;
  await page.goto(origin + '/skills#skill-keeper');
  await page.reload();
  await page.getByText('Skill-Gärtner: 2 Läufe · 0 offen', {exact: true}).waitFor();
  assert.equal(await tab('Skill-Gärtner').getAttribute('aria-selected'), 'true');
  assert.equal(requests.slice(before).includes(path + '/catalog'), false);
  assert.equal(requests.slice(before).includes(path + '/skills/library'), false);
});

test('authorization loss clears displayed catalog contents, while a network error retains a marked snapshot', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page} = await skillsPage(t);
  let mode = 'online';
  let source = 'Geladener Volltext';
  await page.route(origin + path + '/catalog', route => {
    if (mode === 'offline') return route.abort();
    if (mode === 'online') return route.fulfill({json: catalogue()});
    return route.fulfill({status: mode, json: {detail: 'Zugriff verweigert'}});
  });
  await page.route(origin + path + '/skills/werkzeug-153/source', route => route.fulfill({json: {
    id: 'werkzeug-153', source_version: 'a'.repeat(64), content: source,
  }}));
  await page.goto(origin + '/skills');
  const library = page.locator('#skill-library');
  const search = library.getByRole('searchbox');
  const refresh = library.getByRole('button', {name: 'Katalog neu laden'});
  await library.getByText('1–12 von 155 Skills', {exact: true}).waitFor();
  await search.fill('Werkzeug 153');
  await library.locator('summary').filter({hasText: 'Werkzeug 153'}).click();
  await library.getByText('Geladener Volltext').waitFor();
  mode = 'offline';
  await refresh.click();
  await library.getByText(/Der letzte geladene Stand bleibt sichtbar/).waitFor();
  assert.equal(await library.getByText('Geladener Volltext').isVisible(), true);

  for (const status of [401, 403]) {
    mode = status;
    await refresh.click();
    await library.getByText(/Kein Zugriff auf die Skill-Bibliothek/).waitFor();
    assert.equal(await library.locator('[data-library-part="rows"] > li').count(), 0);
    assert.equal(await library.locator('.skill-library-fulltext').count(), 0);
    assert.equal(await library.getByText(/JSONDecodeError/).count(), 0);
    assert.equal(await search.isDisabled(), true);
    assert.equal(await search.inputValue(), '');

    mode = 'online';
    source = 'Volltext nach erneuter Anmeldung ' + status;
    await refresh.click();
    await library.getByText('1–12 von 155 Skills', {exact: true}).waitFor();
    await search.fill('Werkzeug 153');
    await library.locator('summary').filter({hasText: 'Werkzeug 153'}).click();
    await library.getByText(source, {exact: true}).waitFor();
  }

  await page.route(origin + path + '/skills/werkzeug-153/source', route => route.fulfill({status: 403, json: {}}));
  await refresh.click();
  await library.getByText(/^Katalogstand/).waitFor();
  await library.locator('summary').filter({hasText: 'Werkzeug 153'}).click();
  await library.getByText(/Kein Zugriff auf die Skill-Bibliothek/).waitFor();
  assert.equal(await library.locator('.skill-library-fulltext').count(), 0);
});

test('a suspended draft survives refusing replacement and is removed when editor access is denied', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, requests} = await skillsPage(t);
  const items = ['entwurf-a', 'vorlage-b'];
  const source = id => path + '/skills/' + id + '/source';
  let authorized = true;
  await page.route(origin + path + '/skills/library', route => route.fulfill({json: {
    schema: 'bach.skill-library.v1', skills: items.map(id => ({id, name: id})),
  }}));
  for (const id of items) {
    await page.route(origin + source(id), route => authorized
      ? route.fulfill({json: {id, source_version: 'a'.repeat(64), content: id + ' vom Host'}})
      : route.fulfill({status: 403, json: {detail: 'Zugriff verweigert'}}));
    await page.route(origin + path + '/skills/' + id + '/history', route => route.fulfill({json: {versions: []}}));
  }

  await page.goto(origin + '/skills');
  await page.getByRole('tab', {name: 'Persona-Routing'}).click();
  await page.getByRole('tab', {name: 'Anleitungen'}).click();
  await page.locator('#skill-inventory > summary').click();
  const editor = page.locator('#skill-editor');
  const content = page.locator('#skill-content');
  const edit = id => page.locator('#board-items [data-id="' + id + '"]').getByRole('button', {name: 'Anleitung bearbeiten'});
  await edit(items[0]).click();
  await content.fill('Ungespeicherter Entwurf A');
  await page.goBack();
  await page.waitForURL(/#persona-routing$/);
  await editor.waitFor({state: 'hidden'});
  await page.goForward();
  await page.waitForURL(/#anleitungen$/);
  let question;
  page.once('dialog', async dialog => { question = dialog.message(); await dialog.dismiss(); });
  await edit(items[1]).click();
  assert.match(question, /Entwurf verwerfen/);
  assert.equal(requests.includes(source(items[1])), false);
  await page.getByRole('button', {name: 'Bearbeitung fortsetzen'}).click();
  assert.equal(await content.inputValue(), 'Ungespeicherter Entwurf A');
  assert.equal(await page.locator('#skill-id').inputValue(), items[0]);

  authorized = false;
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', {name: 'Aktuelle Fassung laden'}).click();
  await page.getByText(/Kein Zugriff auf die Anleitungen/).waitFor();
  assert.equal(await editor.isVisible(), false);
  assert.equal(await content.inputValue(), '');
  assert.equal(await page.locator('#skill-id').inputValue(), '');
  assert.equal(await page.getByRole('button', {name: 'Bearbeitung fortsetzen'}).isVisible(), false);
  assert.equal(await page.locator('#skill-library [data-library-part="rows"] > li').count(), 0);
});
