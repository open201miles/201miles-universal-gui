import test from 'node:test';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const keys = ['connections', 'appearance', 'worker-policy', 'ocean-map', 'installer', 'learning', 'core'];

async function assertActive(page, key) {
  const tabs = page.locator('#settings-tabs');
  const current = tabs.locator('[aria-selected="true"]');
  await page.locator('#settings-tab-' + key + '[aria-selected="true"]').waitFor();
  assert.equal(await current.count(), 1);
  assert.equal(await tabs.locator('[tabindex="0"]').count(), 1);
  assert.equal(await current.getAttribute('aria-controls'), 'pane-' + key);
  assert.equal(await page.locator('.settings-container > [role="tabpanel"]:visible').getAttribute('id'), 'pane-' + key);
  await page.waitForFunction(() => {
    const strip = document.getElementById('settings-tabs').getBoundingClientRect();
    const tab = document.querySelector('#settings-tabs [aria-selected=true]').getBoundingClientRect();
    return tab.left >= strip.left - 1 && tab.right <= strip.right + 1;
  });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false, key);
}

test('settings has one tab row in each preset, selects the requested tab and reveals keyboard focus', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  for (const preset of ['standard', 'classic']) {
    const page = await open(t, '/settings?tab=core&keep=1', {host: 'shared', preset, width: 320, height: 800});
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator('[data-area-nav]').count(), 0);
    assert.equal(await page.getByRole('tablist').count(), 1);
    const tabs = page.getByRole('tablist', {name:'Einstellungsbereiche'});
    assert.deepEqual(await tabs.getByRole('tab').evaluateAll(nodes => nodes.map(n => n.dataset.tab)), keys);
    await assertActive(page, 'core');
    await tabs.locator('[aria-selected="true"]').press('ArrowRight');
    for (const key of keys) {
      await assertActive(page, key);
      const selected = tabs.locator('[aria-selected="true"]');
      assert.equal(await selected.evaluate(el => document.activeElement === el), true);
      assert.equal(new URL(page.url()).searchParams.get('keep'), '1');
      if (key !== 'core') await selected.press('ArrowRight');
    }
    await page.goBack();
    await assertActive(page, 'learning');
    assert.equal(await page.locator('#pane-learning a[href="/skills#skill-gardener"]').count(), 1);
    assert.equal(await page.locator('#skill-keeper').count(), 0);
    await page.goForward();
    await assertActive(page, 'core');
    for (const width of [390, 860, 861, 1440]) {
      await page.setViewportSize({width, height: 800});
      await assertActive(page, 'core');
      assert.equal(await tabs.evaluate(el => new Set([...el.children].map(c => c.offsetTop)).size), 1);
    }
    await page.locator('[data-pan="1"]').waitFor({state: 'hidden'});
    assert.equal(await page.locator('[data-pan]:visible').count(), 0);
  }
});

test('panning the tab strip is independent of panel selection, tab history and first use of backend services', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/settings?tab=connections#cloud-mounts', {host: 'shared', width: 375, calls});
  await assertActive(page, 'connections');
  assert.equal(await page.locator('#cloud-mounts').evaluate(element => element.open), true);
  const inactive = ['/api/setup/ocean-map', '/api/learning/nemofold/stats', '/api/learning/nemofold/candidates',
    '/api/system/external-artifacts', '/api/system/openrouter/status', '/api/system/models/tuning',
    '/api/system/abort-notice-settings'];
  assert.deepEqual(calls.filter(path => inactive.includes(path)), []);
  const initialUrl = page.url();
  const next = page.locator('[data-pan="1"]');
  await next.click();
  await page.waitForFunction(() => document.getElementById('settings-tabs').scrollLeft > 0);
  assert.equal(page.url(), initialUrl);
  assert.equal(await page.locator('#pane-connections').isVisible(), true);
  await page.locator('#settings-tab-worker-policy').click();
  await assertActive(page, 'worker-policy');
  assert.equal(new URL(page.url()).hash, '');
  await page.locator('#settings-tab-learning').click();
  await assertActive(page, 'learning');
  await page.locator('#settings-tab-learning').press('Home');
  await page.goBack();
  await assertActive(page, 'learning');
  assert.equal(calls.filter(path => path === '/api/learning/nemofold/stats').length, 1);
  assert.equal(calls.filter(path => path === '/api/learning/nemofold/candidates').length, 1);
  assert.equal(calls.some(path => path.startsWith('/api/learning/hermes/')), false);
});

test('installation → skills → routing → browser back twice restores the exact source, not the area homepage', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const source = '/system/installation-updates?keep=source';
  const page = await open(t, source, {host: 'shared'});
  await page.locator('a[href="/skills?from=betrieb"]').click();
  await page.waitForURL(origin + '/skills?from=betrieb');
  const back = page.getByRole('button', {name: 'Zurück', exact: true});
  await back.waitFor();
  assert.equal(await back.count(), 1);
  assert.equal(await page.locator('.board-tabs').count(), 0);
  await page.getByRole('tab', {name: 'Persona-Routing'}).click();
  await page.waitForURL(/#persona-routing$/);
  await back.click();
  await page.waitForURL(origin + '/skills?from=betrieb');
  assert.equal(await page.getByRole('tab', {name:'Anleitungen'}).getAttribute('aria-selected'), 'true');
  await back.click();
  await page.waitForURL(origin + source);
});

test('the gardener deep link leaves the heading and active tab visible on a new document', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  for (const width of [320, 1360]) {
    const calls = [];
    const page = await open(t, '/skills#skill-gardener', {width, host: 'shared', calls});
    await page.locator('#skill-keeper').waitFor();
    assert.equal(await page.locator('#capability-board [role="tabpanel"]:visible').count(), 1);
    const tab = page.getByRole('tab', {name:'Skill-Gärtner'});
    assert.equal(await tab.getAttribute('aria-selected'), 'true');
    const header = await page.locator('#main-header').boundingBox();
    assert.ok((await tab.boundingBox()).y >= header.y + header.height);
    assert.equal(calls.includes('/api/capabilities/catalog'), false);
    assert.equal(await page.locator('#persona-routing-panel').isVisible(), false);
    assert.equal(await page.locator('#skill-library').isVisible(), false);
  }
});

test('only the advertised setup preview reads a profile and missing services cannot claim success', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const route = '/system/installation-updates';
  const page = await open(t, route, {host: 'shared', width: 375});
  const extent = page.locator('#onboarding-extent');
  assert.equal(await page.locator('[data-area-nav], [data-scale-mode], #onboarding-scale-badge').count(), 0);
  assert.equal(await extent.isDisabled(), true);
  await page.waitForFunction(() => document.getElementById('onb-stage3-status').textContent === 'Nicht geprüft');
  const states = page.locator('.onboarding-stage-card [id$="-status"]');
  assert.deepEqual(await states.allTextContents(), Array(3).fill('Nicht geprüft'));
  const api = '/api/installer/onboarding/preview';
  const requests = [];
  await page.route(origin + '/api/**', request => {
    const {pathname, searchParams} = new URL(request.request().url());
    requests.push([request.request().method(), pathname]);
    const reply = json => request.fulfill({json});
    if (pathname === '/api/gui/capabilities') return reply({
      schema: 'ellmos.gui.capabilities.v1', endpoints: [{method: 'GET', path: api, available: true}],
    });
    if (pathname === '/api/system/core-agents') return reply({agents: [{model:'test',backend:'local'},{}]});
    if (pathname === '/api/permissions') return reply({permissions: {camera:false, microphone:true}});
    if (pathname === '/api/talk/config') return reply({config: {operating_mode:'ptt'}});
    if (pathname === api) return reply({
      schema:'ellmos.installer.onboarding.v1', branding:{edition:searchParams.get('edition')},
      stages:[{stage_id:'extensions_plugins_mcps_skills', title_de:'Erweiterungen', selected_for_run:true,
        extent_profile:searchParams.get('extent'), authorization_tier:searchParams.get('tier')}],
    });
    return request.fallback();
  });
  await page.reload();
  await page.locator('#onboarding-preview fieldset:enabled').waitFor();
  await page.getByRole('link', {name:'Zur Einrichtungsvorschau'}).click();
  await page.waitForURL(/#onboarding-preview$/);
  await page.locator('#onboarding-step').selectOption('4');
  await extent.selectOption('meer');
  assert.deepEqual(await states.allTextContents(), ['1/2 gebunden', '1 Recht aktiv', 'Talk · PTT']);
  assert.equal(requests.some(([, path]) => path === api), false);
  await page.getByRole('button', {name:'Einrichtungsplan laden'}).click();
  await page.locator('#onboarding-preview-stages li').waitFor();
  assert.match(await page.locator('#onboarding-preview-stages').innerText(), /Umfang: meer/);
  assert.deepEqual(requests.filter(([, path]) => path === api), [['GET', api]]);
  assert.deepEqual(requests.filter(([method]) => method !== 'GET'), []);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
});
