import assert from 'node:assert/strict';
import test from 'node:test';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const sidebar = (page) => page.locator('#app-sidebar');
const activeNav = (page) => sidebar(page).locator('.nav-preset:not([hidden])');
const current = (page) => sidebar(page).locator('[aria-current="page"]');

test('both compact presets limit the sidebar to five direct links plus More and fixed Settings', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  for (const [preset, expected] of [
    ['standard', ['Start', 'Chat', 'Aufgaben', 'Nachrichten', 'Deine Agenten']],
    ['classic', ['Dashboard', 'Persönlicher Assistent', 'Aufgaben', 'Nachrichten', 'Living & Running']],
  ]) {
    const page = await open(t, '/settings?tab=core&from=governance', {preset});
    const nav = activeNav(page);
    const more = nav.locator('[data-workspace-more]');
    assert.deepEqual(await nav.locator('.sidebar-home .nav-label, [data-workspace-direct] .nav-label').allTextContents(), expected);
    assert.equal(await more.getAttribute('open'), null);
    assert.equal(await more.locator('[data-workspace-current]').textContent(), 'Modelle & Ressourcen');
    assert.equal(await current(page).count(), 1);
    assert.equal(await current(page).getAttribute('href'), '/settings?tab=core');
    await more.locator(':scope > summary').click();
    await current(page).waitFor();
    assert.equal(await current(page).isVisible(), true);
    assert.equal(await sidebar(page).getByRole('link', {name: 'Einstellungen', exact: true}).isVisible(), true);
    await sidebar(page).getByRole('link', {name: 'Aufgaben', exact: true}).click();
    await page.waitForURL(origin + '/tasks');
    await page.goBack();
    await page.waitForURL(origin + '/settings?tab=core&from=governance');
    await current(page).filter({hasText: 'Modelle & Ressourcen'}).waitFor({state: 'attached'});
    assert.equal(await current(page).count(), 1);
  }
});

test('All restores every configured link, and an exact domain pin is the sole current link', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/domains?domain=foerderplaner', {scope: 'all', theme: 'warm'});
  const nav = activeNav(page);
  assert.equal(await nav.locator('[data-workspace-more] > summary').isVisible(), false);
  assert.equal(await nav.locator('[data-nav-group]:not([open])').count(), 0);
  assert.ok(await nav.locator('[data-nav-id]:visible').count() >= 30);
  await current(page).filter({hasText: 'Förderplaner'}).waitFor();
  assert.equal(await current(page).count(), 1);
  assert.equal(await page.locator('.quick-nav-actions a[aria-label="Kalender"]').isVisible(), true);
  assert.equal(await page.locator('.quick-nav-actions a[aria-label="Kontakte"]').isVisible(), true);
  assert.equal(await page.locator('#theme-switcher button').count(), 4);
});

test('search supports keyboard navigation, empty results, editable controls and focus restoration', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/');
  const trigger = sidebar(page).getByRole('button', {name: 'Seite suchen'});
  await trigger.focus();
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', {name: 'Seite suchen'});
  const input = dialog.getByRole('combobox');
  await input.waitFor();
  assert.equal(await input.evaluate((element) => element === document.activeElement), true);
  await input.fill('keine-seite-abcd');
  await dialog.getByText('Keine passenden Seiten.').waitFor();
  assert.equal(await input.getAttribute('aria-activedescendant'), null);
  await input.press('Escape');
  await dialog.waitFor({state: 'hidden'});
  await page.waitForFunction(() => document.activeElement?.hasAttribute('data-page-search-open'));

  await page.locator('body').evaluate((body) => {
    const text = document.createElement('textarea');
    text.id = 'workspace-test-editable';
    body.prepend(text);
    text.focus();
  });
  await page.keyboard.press('Control+k');
  assert.equal(await dialog.isVisible(), false);
  assert.equal(await page.locator('#workspace-test-editable').evaluate((element) => document.activeElement === element), true);

  await trigger.click();
  await input.fill('governance');
  const first = await input.getAttribute('aria-activedescendant');
  await input.press('ArrowDown');
  const next = await input.getAttribute('aria-activedescendant');
  assert.notEqual(next, first);
  await input.press('ArrowUp');
  assert.equal(await input.getAttribute('aria-activedescendant'), first);
  await input.fill('ketten');
  assert.equal(await dialog.getByRole('option', {name: /Ketten/}).first().getAttribute('href'), '/agenten/marblerun');
  await input.press('Enter');
  await page.waitForURL(origin + '/agenten/marblerun');
});

test('page headings are readable immediately with ordinary motion settings', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/', {host: 'mile201'});
  await page.emulateMedia({reducedMotion: 'no-preference'});
  for (const route of ['/', '/tasks', '/agenten/running']) {
    await page.goto(origin + route);
    const heading = page.locator('#main-content h1').first();
    await heading.waitFor();
    // Inspect the start of the actual animations even on a slow test runner.
    const opacity = await heading.evaluate((element) => {
      let value = 1;
      for (let node = element; node && node.id !== 'main-content'; node = node.parentElement) {
        for (const animation of node.getAnimations()) {
          animation.pause();
          animation.currentTime = 0;
        }
        value *= Number(getComputedStyle(node).opacity);
      }
      return value;
    });
    assert.equal(opacity, 1, route + ' should not fade in from a blank page');
  }
});

test('forced colors keep the current page and keyboard search selection visible', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/tasks', {host: 'mile201'});
  await page.emulateMedia({forcedColors: 'active'});
  assert.equal(await page.evaluate(() => matchMedia('(forced-colors: active)').matches), true);
  await page.keyboard.press('Control+k');
  const input = page.getByRole('combobox', {name: 'Seitenname eingeben'});
  await input.waitFor();
  const markedOptions = () => page.getByRole('option').evaluateAll((items) => items.filter((item) => {
    const style = getComputedStyle(item);
    return style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 2 && style.outlineColor === style.color;
  }).map((item) => item.id));
  const first = await input.getAttribute('aria-activedescendant');
  assert.ok(first);
  assert.deepEqual(await markedOptions(), [first]);
  await input.press('ArrowDown');
  const next = await input.getAttribute('aria-activedescendant');
  assert.ok(next && next !== first);
  assert.deepEqual(await markedOptions(), [next]);
  await input.press('Escape');
  const currentLabel = current(page).locator('.nav-label');
  await currentLabel.waitFor();
  assert.equal(await currentLabel.evaluate((el) => getComputedStyle(el).textDecorationLine), 'underline');
});

test('mobile drawer and search share focus correctly at a narrow viewport', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/settings?tab=core', {width: 320, height: 640, theme: 'light'});
  const toggle = page.getByRole('button', {name: 'Navigation öffnen'});
  await toggle.click();
  const trigger = sidebar(page).getByRole('button', {name: 'Seite suchen'});
  await trigger.click();
  const dialog = page.getByRole('dialog', {name: 'Seite suchen'});
  const input = dialog.getByRole('combobox');
  await input.fill('nachrichten');
  assert.ok(await dialog.getByRole('option', {name: /Nachrichten/}).count() > 0);
  const bounds = await dialog.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 320);
  await input.press('Escape');
  await dialog.waitFor({state: 'hidden'});
  await page.waitForFunction(() => document.activeElement?.hasAttribute('data-page-search-open'));
  assert.equal(await sidebar(page).getAttribute('aria-modal'), 'true');
  await page.keyboard.press('Escape');
  await toggle.waitFor();
  assert.equal(await toggle.evaluate((element) => element === document.activeElement), true);
});

test('a pointer opening search without focusing the button still returns to that button', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/', {width: 390, height: 844});
  await page.locator('#nav-toggle').click();
  await page.locator('#sidebar-close:focus').waitFor();
  // WebKit can dispatch a click without moving focus to its button.
  const button = sidebar(page).locator('[data-page-search-open]');
  await button.evaluate((element) => element.click());
  const input = page.locator('#page-search-input');
  await input.press('Escape');
  await page.locator('#page-search').waitFor({state: 'hidden'});
  assert.equal(await button.evaluate((element) => document.activeElement === element), true);
  assert.equal(await sidebar(page).getAttribute('aria-modal'), 'true');
});

test('a closed search cannot run a stale result or swallow Escape from the drawer', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/', {width: 320, height: 640});
  const toggle = page.locator('#nav-toggle');
  await toggle.click();
  const button = sidebar(page).locator('[data-page-search-open]');
  await button.click();
  const input = page.locator('#page-search-input');
  await input.fill('Aufgaben');
  await page.locator('#page-search-results a').first().waitFor();
  // Model the short interval before WebKit blurs the hidden input.
  const result = await input.evaluate((field) => {
    let choices = 0;
    document.getElementById('page-search-results').addEventListener('click', (event) => {
      event.preventDefault();
      choices++;
    }, {capture: true});
    const key = (key) => field.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
    key('Escape');
    const closed = !document.getElementById('page-search').open;
    const drawerOpen = document.getElementById('app-sidebar').getAttribute('aria-modal');
    key('Enter');
    key('Escape');
    return {closed, drawerOpen, choices, expanded: document.getElementById('nav-toggle').getAttribute('aria-expanded')};
  });
  assert.deepEqual(result, {closed: true, drawerOpen: 'true', choices: 0, expanded: 'false'});
  assert.equal(await toggle.evaluate((element) => document.activeElement === element), true);
});

test('drawer follows the rendered toggle when a scrollbar separates CSS and matchMedia', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/', {width: 860, height: 780});
  await page.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query) => original(query === '(max-width: 860px)' ? 'not all' : query);
  });
  await page.reload();
  const toggle = page.locator('#nav-toggle');
  const main = page.locator('#main-content');
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await sidebar(page).getAttribute('aria-modal'), 'true');
  assert.equal(await main.evaluate((element) => element.inert), true);
  await page.setViewportSize({width: 980, height: 780});
  await page.waitForFunction(() => !document.getElementById('main-content').inert);
  assert.equal(await sidebar(page).getAttribute('aria-modal'), null);
  assert.equal(await sidebar(page).isVisible(), true);
  await page.setViewportSize({width: 860, height: 780});
  await page.waitForFunction(() => document.getElementById('app-sidebar').inert);
  await toggle.click();
  await page.locator('#sidebar-close').click();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(await main.evaluate((element) => element.inert), false);
});

test('opening a drawer preserves an early Shift+Tab destination', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/', {width: 390, height: 844});
  const result = await page.evaluate(async () => {
    const toggle = document.getElementById('nav-toggle');
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    toggle.focus();
    toggle.click();
    // Tab can reach the last link before the drawer finishes setting initial focus.
    await frame();
    const back = new KeyboardEvent('keydown', {key: 'Tab', shiftKey: true, bubbles: true, cancelable: true});
    document.activeElement.dispatchEvent(back);
    const target = document.activeElement;
    await frame();
    await frame();
    return {handled: back.defaultPrevented, href: target.getAttribute('href'), retained: document.activeElement === target};
  });
  assert.deepEqual(result, {handled: true, href: '/settings', retained: true});
  await page.keyboard.press('Escape');
  await page.locator('#nav-toggle:focus').waitFor();
});

test('closing a drawer retries lost focus once without overriding a new keyboard target', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/', {width: 390, height: 844});
  const toggle = page.locator('#nav-toggle');
  for (const moveFocus of [false, true]) {
    await toggle.click();
    await page.locator('#sidebar-close:focus').waitFor();
    const [target, attempts] = await page.evaluate(async (move) => {
      const button = document.getElementById('nav-toggle');
      const focus = button.focus.bind(button);
      let calls = 0;
      // The toggle may be re-laid out while the drawer releases background controls.
      button.focus = (options) => { if (++calls > 1) focus(options); };
      document.getElementById('sidebar-close').click();
      if (move) document.getElementById('main-content').focus();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      delete button.focus;
      return [document.activeElement?.id, calls];
    }, moveFocus);
    assert.equal(target, moveFocus ? 'main-content' : 'nav-toggle');
    assert.equal(attempts, moveFocus ? 1 : 2);
  }
});

test('custom shortcuts survive a reload and preserve a separate selection for each preset', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help');
  const more = activeNav(page).locator('[data-workspace-more]');
  await more.locator(':scope > summary').press('Enter');
  await more.getByRole('link', {name: 'Menü anpassen'}).press('Enter');
  await page.waitForURL(origin + '/settings?tab=appearance');
  await page.locator('#pane-appearance').waitFor();
  const editor = page.locator('[data-workspace-preferences]');
  const choices = page.locator('#ui-nav-scope-select');
  await choices.selectOption('custom');
  await editor.locator('summary').click();
  const initial = editor.getByRole('checkbox', {name: 'Chat', exact: true});
  await initial.uncheck();
  await editor.getByRole('checkbox', {name: 'Notizen', exact: true}).check();
  assert.equal(await editor.getByRole('checkbox', {name: 'Chat', exact: true}).isDisabled(), true);
  await page.reload();
  await activeNav(page).locator('[data-workspace-direct]').getByRole('link', {name: 'Notizen'}).waitFor();
  await page.locator('#ui-preset-select').selectOption('classic');
  await activeNav(page).locator('[data-workspace-direct]').getByRole('link', {name: 'Persönlicher Assistent'}).waitFor();
  await page.locator('#ui-preset-select').selectOption('standard');
  await activeNav(page).locator('[data-workspace-direct]').getByRole('link', {name: 'Notizen'}).waitFor();
  await editor.locator('summary').click();
  await editor.getByRole('button', {name: 'Standard-Direktziele laden'}).click();
  await activeNav(page).locator('[data-workspace-direct]').getByRole('link', {name: 'Chat', exact: true}).waitFor();
});

const triedLegacyService = (paths) => paths.some((path) =>
  path === '/api/system/cluster-cockpit' || path === '/api/domains/pins' || /^\/api\/(talk|voice)\//.test(path));

test('native navigation promotes Modules and suppresses unavailable legacy controls', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/domains', {host: 'mile201', calls});
  const nav = activeNav(page);
  assert.deepEqual(await nav.locator('.sidebar-home .nav-label, [data-workspace-direct] .nav-label').allTextContents(),
    ['Start', 'Chat', 'Aufgaben', 'Deine Agenten', 'Module']);
  assert.equal(await nav.locator('[data-workspace-more] a[href="/user-inbox"]').count(), 1);
  await page.locator('.domain-card[data-domain-id="foerderplaner"]').waitFor();
  await page.locator('footer [data-gui-brand-label]').filter({hasText: 'mile201'}).waitFor({state: 'attached'});
  assert.equal(await page.locator('footer [data-gui-brand-detail]').isVisible(), false);
  assert.equal(await page.locator('#gui-brand-image').getAttribute('src'), '/favicon.png');
  assert.equal(await page.locator('[data-pin-id]').count(), 0);
  assert.equal(await page.locator('#stat-count-pins').isVisible(), false);
  assert.equal(await page.locator('#domain-pins-menu').isVisible(), false);
  assert.equal(await page.locator('#header-ram-claim-btn').isVisible(), false);
  assert.equal(await page.locator('#header-talk-radio-wrap').isVisible(), false);
  assert.equal(await page.locator('.ellmos-voice-mic-btn').count(), 0);
  assert.ok(calls.includes('/api/gui/capabilities'));
  assert.equal(triedLegacyService(calls), false);
  await nav.getByRole('link', {name: 'Module', exact: true}).click();
  await page.waitForURL(origin + '/modules');
  await current(page).filter({hasText: 'Module'}).waitFor();
  assert.equal(await current(page).count(), 1);
});

test('the signed-out shell distinguishes login from offline and keeps page search reachable', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/help', {host: 'signed-out', calls});
  assert.equal(await page.locator('html').getAttribute('data-workspace-host'), 'signed-out');
  const badge = page.locator('#backend-origin-badge');
  await badge.filter({hasText: 'Anmeldung erforderlich'}).waitFor();
  assert.equal(await badge.getAttribute('data-verified'), 'false');
  assert.equal(await page.locator('#header-ram-claim-btn').isVisible(), false);
  assert.equal(await page.locator('#header-talk-radio-wrap').isVisible(), false);
  await sidebar(page).getByRole('button', {name: 'Seite suchen'}).click();
  await page.getByRole('combobox', {name: 'Seitenname eingeben'}).waitFor();
  assert.equal(triedLegacyService(calls), false);
});

test('native Settings verifies the backend, falls back from unavailable tabs and stores appearance locally', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/settings?tab=core&from=governance', {host: 'mile201', width: 390, height: 800, calls});
  await page.locator('#backend-origin-status').filter({hasText: 'Backend bestätigt · Lokal'}).waitFor();
  assert.equal(await page.locator('#backend-instance-status').textContent(), 'Bestätigte Instanz: mile201');
  assert.match(await page.locator('#backend-observed-status').textContent(), /^Geprüft am .+2026.+ Uhr$/);
  assert.equal(await page.locator('#backend-observed-status').getAttribute('title'), '2026-12-18T10:00:00Z');
  assert.equal(await page.locator('.area-nav:visible').count(), 0);
  const tabs = page.getByRole('tablist', {name: 'Einstellungsbereiche'});
  assert.equal(await tabs.getByRole('tab').count(), 2);
  assert.equal(await tabs.getByRole('tab', {name: 'Verbindungen & Gerät'}).getAttribute('aria-selected'), 'true');
  await page.locator('#settings-tab-fallback').filter({hasText: 'nicht verfügbar'}).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('tab'), 'connections');
  assert.equal(new URL(page.url()).searchParams.get('from'), 'governance');
  assert.equal(await page.getByRole('link', {name: 'Geräteanmeldung verwalten'}).getAttribute('href'), '/token-dashboard');
  await page.getByText('Nachweis dieser Oberfläche').click();
  assert.equal(await page.getByRole('link', {name: 'Module öffnen'}).getAttribute('href'), '/modules');

  await tabs.getByRole('tab', {name: 'Verbindungen & Gerät'}).press('End');
  const appearance = tabs.getByRole('tab', {name: 'Darstellung'});
  assert.equal(await appearance.evaluate((element) => document.activeElement === element), true);
  await page.locator('#theme-select').selectOption('warm');
  await page.locator('#theme-status').filter({hasText: 'in diesem Browser gespeichert'}).waitFor();
  await page.locator('#ui-density-select').selectOption('spacious');
  await page.locator('#boat-mode-select').selectOption('logo');
  assert.equal(await page.getByRole('button', {name: 'Theme speichern'}).count(), 0);
  assert.equal(await page.getByRole('button', {name: 'Darstellung speichern'}).count(), 0);
  await page.reload();
  await appearance.waitFor();
  assert.equal(await page.locator('#theme-select').inputValue(), 'warm');
  assert.equal(await page.locator('#ui-density-select').inputValue(), 'spacious');
  assert.equal(await page.locator('#boat-mode-select').inputValue(), 'logo');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);

  const missing = new Set([
    '/api/system/worker-policy', '/api/system/abort-notice-settings', '/api/setup/ocean-map', '/api/settings/theme',
    '/api/learning/nemofold/stats', '/api/system/external-artifacts', '/api/learning/nemofold/candidates',
    '/api/system/cluster-cockpit', '/api/system/openrouter/status', '/api/system/openrouter/models',
    '/api/settings/ui', '/api/system/models/tuning',
  ]);
  assert.deepEqual(calls.filter((path) => missing.has(path)), []);
});

test('custom mode restores legacy expanded groups and saves only manual changes', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/', {scope: 'custom'});
  const more = activeNav(page).locator('[data-workspace-more]');
  const group = more.locator('[data-nav-group="library"]');
  await page.evaluate(() => localStorage.setItem('bach-ui-nav-open-groups', '["library", "other-preset"]'));
  await page.reload();
  await more.locator(':scope > summary').click();
  assert.equal(await group.evaluate((node) => node.open), true);
  await group.locator('summary').click();
  await page.waitForFunction(() => localStorage.getItem('bach-ui-nav-open-groups') === '["other-preset"]');
  await page.reload();
  await more.locator(':scope > summary').click();
  assert.equal(await group.evaluate((node) => node.open), false);
  await group.locator('summary').press('Enter');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('bach-ui-nav-open-groups')).includes('library'));
  await page.reload();
  await more.locator(':scope > summary').click();
  assert.equal(await group.evaluate((node) => node.open), true);
});

test('native search, classic shortcuts and settings agree on supported pages', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/settings?tab=appearance', {host: 'mile201', preset: 'classic'});
  const nav = activeNav(page);
  await nav.locator('[data-workspace-direct] a[href="/chat"]').waitFor();
  assert.equal(await page.locator('.quick-action-btn[href="/kontakte"]').isVisible(), false);
  assert.equal(await page.locator('.quick-action-btn[href="/life?tab=kalender"]').isVisible(), false);
  await nav.locator('[data-workspace-more] > summary').click();
  assert.equal(await nav.locator('a[href="/notizen"]').isVisible(), false);
  await nav.locator('a[href="/user-inbox"]').waitFor();
  await page.locator('#ui-nav-scope-select').selectOption('custom');
  const editor = page.locator('[data-workspace-preferences]');
  await editor.locator('summary').click();
  assert.equal(await editor.getByRole('checkbox', {name: 'Notizen'}).count(), 0);
  assert.equal(await editor.getByRole('checkbox', {name: 'Chat', exact: true}).isChecked(), true);
  await sidebar(page).getByRole('button', {name: 'Seite suchen'}).click();
  const search = page.locator('#page-search');
  assert.equal(await search.locator('[href="/kontakte"]').count(), 0);
  await search.getByRole('combobox').fill('chat');
  await search.getByRole('combobox').press('Enter');
  await page.waitForURL(origin + '/chat');
  await current(page).filter({hasText: 'Chat'}).waitFor();
  assert.equal(await current(page).count(), 1);
});

test('shared header fits narrow viewports with all quick actions and opens resource settings safely', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/', {host: 'shared', width: 390, height: 844, calls});
  const resources = page.locator('#header-ram-claim-btn');
  await resources.waitFor();
  await page.locator('#header-talk-radio-btn').waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 365, 375, 390, 410, 421, 768, 861, 1024, 1440]) {
    await page.setViewportSize({width, height: 844});
    const layout = await page.evaluate(() => {
      const header = document.querySelector('#main-header');
      const elements = [...header.querySelectorAll('.quick-action-btn, .theme-btn, #lang-switcher, #header-ram-claim-btn')];
      const rects = elements.map(element => element.getBoundingClientRect());
      const buoy = header.querySelector('.header-paper-boat-hull').getBoundingClientRect();
      // innerWidth can include the scrollbar. Only excess content needs horizontal scrolling.
      const available = document.documentElement.clientWidth;
      return {
        scroll: Math.max(0, document.documentElement.scrollWidth - available),
        clipped: rects.some(r => !r.width || r.right > available + 1 || r.left < -1),
        overlap: buoy.width > 0 && rects.some(r => r.left < buoy.right && r.right > buoy.left &&
          r.top < buoy.bottom && r.bottom > buoy.top),
      };
    });
    assert.deepEqual(layout, {scroll: 0, clipped: false, overlap: false}, String(width));
  }
  await resources.press('Enter');
  await page.waitForURL(origin + '/settings?tab=core');
  assert.equal(calls.includes('/api/fackel'), false);
  assert.equal(calls.includes('/api/slots'), false);
});

test('blocked storage keeps navigation and current-page choices usable without claiming persistence', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/settings?tab=appearance', {host: 'mile201', blockedStorage: true});
  const status = page.locator('#ui-settings-status');
  await status.filter({hasText: 'nur auf dieser Seite'}).waitFor();
  await page.locator('#ui-nav-scope-select').selectOption('custom');
  const preferences = page.locator('[data-workspace-preferences]');
  await preferences.locator('summary').click();
  const chat = preferences.getByRole('checkbox', {name: 'Chat', exact: true});
  await chat.click();
  assert.equal(await chat.isChecked(), true);
  assert.match(await preferences.locator('[data-shortcut-status]').textContent(), /nicht gespeichert/);
  await page.locator('#ui-preset-select').selectOption('classic');
  await activeNav(page).getByRole('link', {name: 'Dashboard', exact: true}).waitFor();
  await page.locator('#theme-select').selectOption('light');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  assert.match(await page.locator('#theme-status').textContent(), /nicht gespeichert/);
  await page.locator('#ui-reset').click();
  assert.match(await status.textContent(), /nur auf dieser Seite/);
  await sidebar(page).getByRole('button', {name: 'Seite suchen'}).click();
  await page.locator('#page-search').getByRole('combobox').waitFor();
});

test('voice enhancement keeps the active field, selection and keyboard focus intact', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/');
  for (const fallback of [false, true]) {
    const field = await page.evaluate((fallback) => {
      const field = document.createElement('textarea');
      field.value = 'Entwurf zur Prüfung';
      document.body.prepend(field);
      field.focus();
      field.setSelectionRange(2, 6, 'backward');
      let lostFocus = false;
      field.addEventListener('blur', () => { lostFocus = true; });
      const moveBefore = Element.prototype.moveBefore;
      if (fallback) Element.prototype.moveBefore = undefined;
      try {
        window.bachEnhanceVoiceMicInputs(document);
      } finally {
        if (fallback) Element.prototype.moveBefore = moveBefore;
      }
      return [document.activeElement === field, lostFocus, field.selectionStart, field.selectionEnd, field.selectionDirection];
    }, fallback);
    assert.deepEqual(field, [true, false, 2, 6, 'backward']);
    await page.keyboard.press('Control+k');
    assert.equal(await page.getByRole('dialog', {name: 'Seite suchen'}).isVisible(), false);
    await page.evaluate(() => document.activeElement.blur());
    await page.waitForFunction((count) => document.querySelectorAll('body > .ellmos-voice-field > textarea').length === count, fallback ? 2 : 1);
  }
});

test('voice controls wait through immediate refocus and wrap an idle editor only once', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/', {host: 'shared'});
  const state = await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const main = document.getElementById('main-content');
    const field = document.createElement('textarea');
    main.prepend(field);
    field.focus();
    window.bachEnhanceVoiceMicInputs(document);
    const untouched = field.parentElement === main;
    field.blur();
    field.focus();
    await frame();
    const editing = field.parentElement === main && document.activeElement === field;
    field.blur();
    await frame();
    window.bachEnhanceVoiceMicInputs(document);
    const wrapper = field.closest('.ellmos-voice-field');
    return {untouched, editing, atHome: wrapper?.parentElement === main,
      microphones: wrapper?.querySelectorAll('[data-voice-mic-btn]').length};
  });
  assert.deepEqual(state, {untouched: true, editing: true, atHome: true, microphones: 1});
});

test('late updates to the menu keep the selected search destination', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/');
  await sidebar(page).getByRole('button', {name: 'Seite suchen'}).click();
  const dialog = page.getByRole('dialog', {name: 'Seite suchen'});
  const input = dialog.getByRole('combobox');
  await input.fill('governance');
  await input.press('ArrowDown');
  const selected = dialog.locator('[aria-selected="true"]');
  const href = await selected.getAttribute('href');
  await sidebar(page).locator('#domain-pins-menu').evaluate((menu) => menu.append(document.createComment('late pin refresh')));
  assert.equal(await selected.getAttribute('href'), href);
  await page.evaluate(() => document.dispatchEvent(new Event('bach:workspace-host-ready')));
  assert.equal(await selected.getAttribute('href'), href);
});
