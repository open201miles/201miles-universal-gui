import assert from 'node:assert/strict';
import test from 'node:test';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const route = '/agenten/marblerun';
const agents = [
  {id: 'planner', name: 'Planung', enabled: true, backend: 'Lokal', model: 'Planungsmodell'},
  {id: 'review', name: 'Prüfung', enabled: true, backend: 'Lokal', model: 'Prüfmodell'},
];

function catalog(extra = {}) {
  return {
    schema: 'bach.native-sequences.v1',
    service_instance: 'fixture-marblerun',
    configuration_version: 'a'.repeat(64),
    runtime_available: true,
    chains: [],
    agents,
    skills: [{id: 'proofread', name: 'Gegenlesen'}],
    runs: [],
    ...extra,
  };
}

async function fixture(page, readCatalog) {
  const requests = [];
  await page.route(origin + '/api/marblerun/**', (route) => {
    const {pathname} = new URL(route.request().url());
    const method = route.request().method();
    requests.push({pathname, method});
    if (method === 'GET' && pathname === '/api/marblerun/catalog') return readCatalog(route);
    return route.fulfill({status: 405, json: {detail: 'Schreibgeschützte Testdaten'}});
  });
  return requests;
}

test('the workshop shows existing definitions and runs alongside one toolchains entry', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/agenten/blueprints', {host: 'shared', theme: 'light'});
  const data = catalog({
    chains: [{
      id: 1, version: 2, name: 'redaktion', title: 'Redaktionsfolge',
      description: 'Entwurf und Schlussprüfung', legacy: false, mode: 'agents',
      steps: [{label: 'Planung', agent_slot: 'planner'}, {label: 'Prüfung', agent_slot: 'review'}],
    }],
    runs: [{
      run_id: 'b'.repeat(32), chain_id: 1, phase: 'complete', cursor: 2, step_count: 2,
      steps: [{task_id: 17, cursor: 0}], completed: [{output: 'Bestätigtes Ergebnis'}],
    }],
  });
  const requests = await fixture(page, (route) => route.fulfill({json: data}));
  await page.goto(origin + route);
  const studio = page.locator('.chain-studio');
  await studio.getByRole('heading', {name: 'Ketten', exact: true}).waitFor();
  assert.equal(await studio.getByRole('tablist').count(), 0);
  assert.equal(await studio.getByRole('link', {name: 'Befehlsketten öffnen'}).count(), 1);
  assert.equal(await studio.getByRole('link', {name: 'Befehlsketten öffnen'}).getAttribute('href'),
    '/daemon?tab=chains&from=agent-library');
  await studio.getByRole('heading', {name: 'Redaktionsfolge'}).waitFor();
  await studio.locator('#chain-runs').getByText('Fachliche Ergebnisse').click();
  await studio.getByText('Bestätigtes Ergebnis').waitFor();
  assert.equal(await studio.getByRole('link', {name: 'Task #17'}).getAttribute('href'), '/tasks?task=17');

  await studio.getByRole('button', {name: 'Starten', exact: true}).click();
  const start = page.getByRole('dialog', {name: '„Redaktionsfolge“ starten'});
  await start.getByText(/Planungsmodell.*Prüfmodell/).waitFor();
  assert.equal(await start.getByRole('group', {name: 'Vorgesehener Ablauf'}).locator('.flow-node').count(), 2);
  await start.getByRole('button', {name: 'Abbrechen'}).click();
  assert.ok(requests.every(({method}) => method === 'GET'));
  await page.goBack();
  await page.waitForURL(origin + '/agenten/blueprints');
});

test('the 320-pixel editor wraps the flow and keeps keyboard focus after reordering', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, route, {host: 'shared', width: 320, height: 640});
  const requests = await fixture(page, (route) => route.fulfill({json: catalog()}));
  await page.reload();
  await page.getByRole('button', {name: 'Neue Kette'}).click();
  const editor = page.getByRole('dialog', {name: 'Neue Kette'});
  await editor.getByRole('button', {name: 'Planung', exact: true}).click();
  await editor.getByRole('button', {name: 'Prüfung', exact: true}).click();
  await editor.getByRole('button', {name: 'Schritt nach unten verschieben'}).first().press('Enter');
  const steps = editor.locator('#chain-steps');
  assert.deepEqual(await steps.getByLabel('Bezeichnung').evaluateAll((fields) => fields.map((field) => field.value)),
    ['Prüfung', 'Planung']);
  assert.equal(await steps.getByText('Schritt 2', {exact: true}).evaluate((node) => node === document.activeElement), true);
  assert.equal(await editor.getByRole('group', {name: 'Geordneter Ablauf'}).evaluate((element) =>
    element.scrollWidth <= element.clientWidth), true);
  assert.equal(await editor.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return bounds.left >= 0 && bounds.right <= innerWidth && element.scrollWidth <= element.clientWidth;
  }), true);

  await editor.getByLabel('Modus').selectOption('skills');
  await editor.getByRole('combobox', {name: 'Ausführender Agent', exact: true}).selectOption('planner');
  await editor.getByRole('button', {name: 'Gegenlesen'}).waitFor();
  await editor.getByLabel('Auswahl filtern').fill('Unauffindbar');
  await editor.getByText('Keine passenden Skills gefunden.').waitFor();
  // A non-empty search field handles Escape itself. Test dismissal from the dialog.
  await editor.getByRole('button', {name: 'Schließen'}).focus();
  await page.keyboard.press('Escape');
  await editor.waitFor({state: 'hidden'});
  await page.getByRole('button', {name: 'Neue Kette'}).click();
  assert.equal(await editor.getByLabel('Auswahl filtern').inputValue(), '');
  await editor.getByRole('button', {name: 'Planung', exact: true}).waitFor();
  await editor.getByRole('button', {name: 'Schließen'}).click();
  assert.ok(requests.every(({method}) => method === 'GET'));
});

test('confirmed empty lists and an unavailable catalog have distinct states', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, route, {host: 'shared'});
  let unavailable = false;
  await fixture(page, (route) => unavailable
    ? route.fulfill({status: 503, json: {detail: 'Controller vorübergehend nicht erreichbar'}})
    : route.fulfill({json: catalog()}));
  await page.reload();
  await page.getByText('Noch keine Agentenkette gespeichert.').waitFor();
  await page.getByText('Noch keine Kettenläufe.').waitFor();
  assert.equal(await page.getByRole('button', {name: 'Neue Kette'}).isEnabled(), true);

  unavailable = true;
  await page.getByRole('button', {name: 'Aktualisieren', exact: true}).click();
  await page.getByText('Agentenketten konnten nicht geladen werden.').waitFor();
  await page.getByText('Der Verlauf der Kettenläufe ist nicht verfügbar.').waitFor();
  await page.locator('#chain-status[data-error="true"]').filter({hasText: 'HTTP 503'}).waitFor();
  assert.equal(await page.getByRole('button', {name: 'Neue Kette'}).isDisabled(), true);
});
