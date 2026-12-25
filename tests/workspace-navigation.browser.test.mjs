import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {redirectTarget} from '../src/lib/user-inbox.mjs';
import world from '../src/i18n/world.json' with {type: 'json'};
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const sidebar = (page) => page.locator('#app-sidebar');
const activeNav = (page) => sidebar(page).locator('.nav-preset:not([hidden])');
const current = (page) => sidebar(page).locator('[aria-current="page"]');

// A finished-page assertion misses the expanded static tree during navigation.
// Hold the deferred scripts after a real click, without racing a fixed delay.
async function checkFirstMenu(t, options, target, setup) {
  const page = await open(t, '/', options);
  await setup?.(page);
  const link = activeNav(page).locator('[data-nav-id="' + target + '"]');
  const href = await link.getAttribute('href');
  // The parser may yield even before the last inline sidebar script.
  await page.addInitScript(() => {
    window.paintedMenu = new Set();
    function observe() {
      const menu = document.getElementById('app-sidebar');
      if (menu) {
        for (const link of menu.querySelectorAll('[data-nav-id]')) {
          if (link.getClientRects().length && getComputedStyle(link).visibility === 'visible') {
            window.paintedMenu.add(link.dataset.navId);
          }
        }
      }
      if (!document.documentElement?.dataset.workspaceHost) requestAnimationFrame(observe);
    }
    requestAnimationFrame(observe);
  });
  let resume;
  const gate = new Promise((resolve) => { resume = resolve; });
  let held = false;
  await page.route('**/_astro/*.js', async (route) => {
    held = true;
    await gate;
    await route.fallback();
  });
  const snapshot = () => sidebar(page).evaluate((menu) => {
    // Also compare the header: its calendar and contacts must not flash up and vanish.
    const visible = (el) => el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
    const links = [...menu.querySelectorAll('[data-nav-id]')].filter(visible);
    return {
      links: links.map((a) => a.dataset.navId),
      current: links.filter((a) => a.hasAttribute('aria-current')).map((a) => a.dataset.navId),
      open: [...menu.querySelectorAll('[data-workspace-children]')].filter(visible).map((ul) => ul.id),
      top: Math.round(links[0]?.getBoundingClientRect().top),
      search: Boolean(visible(menu.querySelector('[data-page-search-open]'))),
      shortcuts: [...document.querySelectorAll('[data-shared-shortcut]')].filter(visible).length,
    };
  });

  let first;
  try {
    await Promise.all([
      page.waitForURL(origin + href, {waitUntil: 'commit'}),
      link.click({noWaitAfter: true}),
    ]);
    // WebKit can defer document.fonts.ready until the scripts are released.
    await page.waitForFunction(() => document.readyState !== 'loading' && window.paintedMenu?.size > 0);
    assert.ok(held);
    assert.equal(await page.locator('html[data-workspace-host]').count(), 0);
    first = await snapshot();
  } finally {
    resume();
  }
  await page.waitForLoadState('load');
  await page.locator('html[data-workspace-host]').waitFor({state: 'attached'});
  await page.evaluate(() => document.fonts.ready);
  const settled = await snapshot();
  assert.deepEqual(settled.current, [target]);
  assert.ok(settled.search);
  assert.equal(settled.shortcuts, ['mile201', 'signed-out'].includes(options.host) ? 0 : 2);
  assert.deepEqual(first, settled);
  const painted = await page.evaluate(() => [...window.paintedMenu]);
  assert.ok(painted.length);
  assert.deepEqual(painted.filter(id => !settled.links.includes(id)), [], 'unexpected links during first paint');
}

test('clicking a root never exposes the expanded fallback or shifts the first link', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  await checkFirstMenu(t, {host: 'shared'}, 'tasks');
  await checkFirstMenu(t, {blockedStorage: true}, 'tasks');
});

test('the inbox tab keeps the correct visible selection before scripts load', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  // Link directly to the filtered tab so the script gate applies to the destination.
  for (const host of ['shared', 'mile201', 'signed-out']) {
    const target = host === 'shared' ? 'messages' : 'agent-history';
    await checkFirstMenu(t, {host}, target, (page) =>
      activeNav(page).locator('[data-nav-id="' + target + '"]').evaluate(
        (link, href) => link.setAttribute('href', href), redirectTarget('?status=unread'),
      ));
  }
});

test('the first menu keeps the active path, saved choices and explicit All view', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  await checkFirstMenu(t, {preset: 'classic'}, 'skill-keeper', async (page) => {
    await activeNav(page).locator('[data-workspace-toggle="agents"]').click();
  });
  await checkFirstMenu(t, {scope: 'custom'}, 'settings', (page) => page.evaluate(() => {
    localStorage.setItem('bach-ui-nav-open-groups', '["agents"]');
    localStorage.setItem('bach-ui-shortcuts-v1:standard', '["notes","agent-library","notes","not-a-link"]');
  }));
  await checkFirstMenu(t, {scope: 'all', preset: 'classic'}, 'settings');
});

test('restricted menus keep the short list across clicks while the host is rechecked', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  await checkFirstMenu(t, {host: 'mile201'}, 'tasks');
  await checkFirstMenu(t, {host: 'signed-out'}, 'tasks');
});

test('all nested links remain usable without JavaScript and inactive controls stay hidden', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/tasks', {javaScriptEnabled: false});
  assert.equal(await sidebar(page).locator('.nav-preset').count(), 1);
  assert.equal(await activeNav(page).locator('[data-workspace-children]').filter({visible: false}).count(), 0);
  assert.ok(await activeNav(page).locator('a[href="/skills"]').isVisible());
  assert.ok(await activeNav(page).locator('a[href="/governance/regeln"]').isVisible());
  assert.equal(await sidebar(page).locator('button:disabled:visible').count(), 0);
});

test('one rendered tree switches home labels with both locale and preset', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/');
  const home = activeNav(page).locator('[data-workspace-home] .nav-label');
  await page.evaluate(() => window.bachI18n.setLocale('en'));
  assert.equal(await home.innerText(), 'Home');
  await page.evaluate(() => window.bachUiPreset.set('classic'));
  assert.equal(await home.innerText(), 'Dashboard');
  await page.evaluate(() => window.bachUiPreset.set('standard'));
  assert.equal(await home.innerText(), 'Home');
  await page.evaluate(() => window.bachI18n.setLocale('de'));
  assert.equal(await home.innerText(), 'Start');
});

test('both compact presets show the consolidated roots and keep exactly one active destination', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  for (const [preset, home] of [['standard', 'Start'], ['classic', 'Dashboard']]) {
    const page = await open(t, '/settings?tab=core&from=governance', {preset});
    const nav = activeNav(page);
    const roots = nav.locator('[data-workspace-home] .nav-label, [data-workspace-root] > li > .workspace-nav-row .nav-label, [data-workspace-settings-tree] > li > .workspace-nav-row .nav-label');
    assert.deepEqual(await roots.allTextContents(), [
      home, 'Chat', 'Aufgaben', 'Nachrichten', 'Persönlicher Assistent', 'Agenten', 'Domänen', 'Einstellungen',
    ]);
    assert.equal(await nav.getByText('Mehr', {exact: true}).count(), 0);
    assert.equal(await current(page).count(), 1);
    assert.equal(await current(page).getAttribute('href'), '/settings');
    const settings = nav.getByRole('button', {name: 'Unterseiten von Einstellungen'});
    await settings.press('Enter');
    const governance = nav.getByRole('button', {name: 'Unterseiten von Governance & Control'});
    await governance.press('Space');
    await nav.getByRole('link', {name: 'Regeln & Entscheidungen'}).click();
    await page.waitForURL(origin + '/governance/regeln');
    await current(page).filter({hasText: 'Regeln & Entscheidungen'}).waitFor();
    assert.equal(await current(page).count(), 1);
    assert.equal(await settings.getAttribute('aria-expanded'), 'true');
    assert.equal(await governance.getAttribute('aria-expanded'), 'true');
    await page.goBack();
    await page.waitForURL(origin + '/settings?tab=core&from=governance');
    await current(page).filter({hasText: 'Einstellungen'}).waitFor();
    assert.equal(await current(page).count(), 1);
  }
});

test('All opens every available branch and an exact pin is current within Domänen', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/domains?domain=foerderplaner', {scope: 'all', theme: 'warm', host: 'shared'});
  const nav = activeNav(page);
  assert.equal(await nav.locator('[data-workspace-toggle]:visible[aria-expanded="false"]').count(), 0);
  assert.ok(await nav.locator('[data-nav-id]:visible').count() >= 30);
  const domain = nav.locator('[data-workspace-branch="other-domains"]');
  await domain.locator('#domain-pins-menu').getByRole('link', {name: /Förderplaner/}).waitFor();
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

test('a narrow drawer navigates nested destinations with separate keyboard disclosures', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/', {width: 320, height: 640});
  const toggle = page.getByRole('button', {name: 'Navigation öffnen'});
  await toggle.click();
  const nav = activeNav(page);
  const agents = nav.getByRole('button', {name: 'Unterseiten von Agenten', exact: true});
  await agents.press('Enter');
  assert.equal(await agents.getAttribute('aria-expanded'), 'true');
  assert.equal(await page.url(), origin + '/');
  const skills = nav.getByRole('button', {name: 'Unterseiten von Skills & Software', exact: true});
  await skills.press('Space');
  const software = nav.getByRole('link', {name: 'Software', exact: true});
  await software.press('Enter');
  await page.waitForURL(origin + '/skills/software');
  await toggle.click();
  await current(page).filter({hasText: 'Software'}).waitFor();
  assert.equal(await skills.getAttribute('aria-expanded'), 'true');
  assert.equal(await current(page).count(), 1);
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
    // The Settings disclosure follows its link and is the last focusable control.
    await frame();
    const back = new KeyboardEvent('keydown', {key: 'Tab', shiftKey: true, bubbles: true, cancelable: true});
    document.activeElement.dispatchEvent(back);
    const target = document.activeElement;
    await frame();
    await frame();
    return {handled: back.defaultPrevented, label: target.getAttribute('aria-label'), retained: document.activeElement === target};
  });
  assert.deepEqual(result, {handled: true, label: 'Unterseiten von Einstellungen', retained: true});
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

test('custom shortcuts move to direct access without duplicates and persist separately per preset', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/');
  const nav = activeNav(page);
  const direct = nav.locator('[data-workspace-direct]');
  await nav.getByRole('button', {name: 'Unterseiten von Einstellungen'}).press('Enter');
  await nav.getByRole('link', {name: 'Menü anpassen'}).press('Enter');
  await page.waitForURL(origin + '/settings?tab=appearance');
  const editor = page.locator('[data-workspace-preferences]');
  await page.locator('#ui-nav-scope-select').selectOption('custom');
  await editor.locator('summary').click();
  await editor.getByRole('checkbox', {name: 'Notizen', exact: true}).check();
  await direct.getByRole('link', {name: 'Notizen'}).waitFor();
  assert.equal(await nav.locator('a[href="/notizen"]').count(), 1);
  await page.reload();
  await direct.getByRole('link', {name: 'Notizen'}).waitFor();
  await page.locator('#ui-preset-select').selectOption('classic');
  await nav.getByRole('link', {name: 'Dashboard', exact: true}).waitFor();
  assert.equal(await direct.isVisible(), false);
  await page.locator('#ui-preset-select').selectOption('standard');
  await direct.getByRole('link', {name: 'Notizen'}).waitFor();
  await editor.locator('summary').click();
  await editor.getByRole('button', {name: 'Auswahl zurücksetzen'}).click();
  assert.equal(await direct.isVisible(), false);
  await nav.getByRole('button', {name: 'Unterseiten von Persönlicher Assistent'}).click();
  await nav.getByRole('link', {name: 'Notizen', exact: true}).waitFor();
});

const triedLegacyService = (paths) => paths.some((path) =>
  path === '/api/system/cluster-cockpit' || path === '/api/domains/pins' || /^\/api\/(talk|voice)\//.test(path));

test('native navigation keeps Agenten and puts Modules under Settings without legacy controls', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/domains', {host: 'mile201', calls});
  const nav = activeNav(page);
  assert.deepEqual(await nav.locator('[data-workspace-home] .nav-label, [data-workspace-root] > li:not([hidden]) > .workspace-nav-row .nav-label').allTextContents(),
    ['Start', 'Chat', 'Aufgaben', 'Notizen', 'Kalender & Routinen', 'Agenten', 'Verlauf']);
  assert.equal(await nav.getByRole('link', {name: 'Nachrichten', exact: true}).count(), 0);
  assert.equal(await nav.getByRole('link', {name: 'Domänen', exact: true}).count(), 0);
  await nav.getByRole('button', {name: 'Unterseiten von Einstellungen'}).click();
  await page.getByRole('heading', {name: 'Diese Seite ist noch nicht angebunden'}).waitFor();
  await page.locator('footer [data-gui-brand-label]').filter({hasText: 'mile201'}).waitFor({state: 'attached'});
  assert.equal(await page.locator('footer [data-gui-brand-detail]').isVisible(), false);
  assert.equal(await page.locator('#gui-brand-image').getAttribute('src'), '/favicon.png');
  assert.equal(await page.locator('[data-pin-id]').count(), 0);
  assert.equal(await page.locator('#stat-count-pins').isVisible(), false);
  assert.equal(await page.locator('#domain-pins-menu').isVisible(), false);
  assert.equal(await page.locator('#header-ram-claim-btn').isVisible(), true);
  await page.locator('#header-ram-claim-label').filter({hasText: 'RAM-Status nicht verfügbar'}).waitFor({state: 'attached'});
  assert.equal(await page.locator('#header-resource-status-action').getAttribute('href'), '/agenten/running');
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
  await page.locator('#header-backend-summary').filter({hasText: 'Anmeldung erforderlich'}).waitFor({state: 'attached'});
  assert.equal(await badge.getAttribute('data-verified'), 'false');
  assert.equal(await page.locator('#header-ram-claim-btn').isVisible(), true);
  await page.locator('#header-ram-claim-label').filter({hasText: 'Anmeldung erforderlich'}).waitFor({state: 'attached'});
  assert.equal(await page.locator('#header-resource-status-action').getAttribute('href'), '/settings?tab=connections');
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
  const nav = activeNav(page);
  const agents = nav.getByRole('button', {name: 'Unterseiten von Agenten', exact: true});
  const skills = nav.getByRole('button', {name: 'Unterseiten von Skills & Software', exact: true});
  await page.evaluate(() => localStorage.setItem('bach-ui-nav-open-groups', '["library", "other-preset"]'));
  await page.reload();
  assert.equal(await agents.getAttribute('aria-expanded'), 'true');
  assert.equal(await skills.getAttribute('aria-expanded'), 'true');
  await skills.click();
  await page.waitForFunction(() => localStorage.getItem('bach-ui-nav-open-groups') === '["other-preset"]');
  await page.reload();
  assert.equal(await agents.getAttribute('aria-expanded'), 'false');
  await agents.press('Enter');
  assert.equal(await skills.getAttribute('aria-expanded'), 'false');
  await skills.press('Space');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('bach-ui-nav-open-groups')).includes('skills'));
  await page.reload();
  assert.equal(await skills.getAttribute('aria-expanded'), 'true');
});

test('native search, classic shortcuts and settings agree on supported pages', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/settings?tab=appearance', {host: 'mile201', preset: 'classic'});
  const nav = activeNav(page);
  await nav.locator('[data-workspace-root] a[href="/chat"]').waitFor();
  assert.equal(await page.locator('.quick-action-btn[href="/kontakte"]').isVisible(), false);
  assert.equal(await page.locator('.quick-action-btn[href="/life?tab=kalender"]').isVisible(), false);
  assert.equal(await nav.locator('a[href="/notizen"]').isVisible(), true);
  assert.equal(await nav.locator('a[href="/user-inbox"]').isVisible(), false);
  await page.locator('#ui-nav-scope-select').selectOption('custom');
  const editor = page.locator('[data-workspace-preferences]');
  await editor.locator('summary').click();
  assert.equal(await editor.getByRole('checkbox', {name: 'Notizen'}).count(), 0);
  await editor.getByRole('checkbox', {name: 'Module', exact: true}).check();
  await nav.locator('[data-workspace-direct]').getByRole('link', {name: 'Module', exact: true}).waitFor();
  assert.equal(await nav.locator('a[href="/modules"]').count(), 1);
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
      const elements = [...header.querySelectorAll('.quick-action-btn, .theme-btn, #lang-switcher, #backend-origin-badge, #header-ram-claim-btn')];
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
  assert.equal(await resources.getAttribute('aria-expanded'), 'true');
  await page.locator('#header-resource-status-action').click();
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
  const module = preferences.getByRole('checkbox', {name: 'Module', exact: true});
  await module.click();
  assert.equal(await module.isChecked(), false);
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

test('Enter cannot follow a hidden anonymizer pin on an unknown host', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/domains', {host: 'unknown'});
  let requests = 0;
  await page.route(origin + '/api/domains/pins', route => {
    requests++;
    return route.fulfill({json: {
      schema: 'bach.domain-pins.v1', version: 'a'.repeat(64), persisted: true, total: 1,
      pins: [{id: 'anon', name: 'Testanonymisierung', icon: 'notes', workbench_url: '/anonymizer'}],
    }});
  });
  await page.reload();
  await page.locator('html[data-workspace-host="unknown"]').waitFor({state: 'attached'});
  await page.locator('.domain-card[data-domain-id="foerderplaner"]').waitFor();
  assert.equal(await page.locator('[data-pin-id]').count(), 0);
  assert.equal(await page.locator('#stat-count-pins').isVisible(), false);
  assert.doesNotMatch(await page.locator('#domains-pin-status').textContent(), /geprüft/);
  assert.equal(await sidebar(page).locator('.sidebar-domain-pins').isVisible(), false);
  await sidebar(page).getByRole('button', {name: 'Seite suchen'}).click();
  const dialog = page.getByRole('dialog', {name: 'Seite suchen'});
  const input = dialog.getByRole('combobox');
  await input.fill('Testanonymisierung');
  assert.equal(await dialog.locator('a[href^="/anonymizer"]').count(), 0);
  await input.press('Enter');
  assert.equal(page.url(), origin + '/domains');
  assert.equal(requests, 0);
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

test('direct pages return keyboard focus to the content without replacing the deep link', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  for (const width of [1280, 390]) {
    const page = await open(t, '/skills/mcp?from=help#keep', {width, host:'mile201'});
    if (width === 390) await page.locator('#nav-toggle').click();
    const item = current(page);
    await item.waitFor({state:'visible'});
    assert.equal(await item.count(), 1);
    assert.match(await item.innerText(), /MCP-Connections/);
    const original = page.url();
    await item.focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'main-content');
    assert.equal(page.url(), original);
    if (width === 390) assert.equal(await page.locator('#nav-toggle').getAttribute('aria-expanded'), 'false');
  }
});

test('inbox settings links only point at real shared tabs', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  for (const host of ['mile201', 'shared']) {
    const page = await open(t, '/inbox', {host});
    const links = page.locator('main a[data-shared-settings]:visible');
    assert.equal(await links.count(), host === 'shared' ? 2 : 0);
    assert.equal(await page.locator('[data-settings-notice]:visible').count(), host === 'shared' ? 0 : 2);
    if (host === 'shared') {
      assert.deepEqual(await links.evaluateAll(items => items.map(item => item.getAttribute('href'))),
        ['/settings?tab=core#inbox-rules', '/settings?tab=connections#cloud-mounts']);
    }
  }
});

test('every language translates the menu and the page texts, German only when chosen', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const page = await open(t, '/tasks', {host: 'mile201'});
  const texts = async () => [await page.locator('#page-search-title').textContent(),
    await activeNav(page).locator('[data-nav-id="tasks"] .nav-label').textContent(), (await page.title()).split(' | ')[0]];
  const own = code => JSON.parse(readFileSync(new URL(`../src/i18n/pages/${code}.json`, import.meta.url), 'utf8')).texts;
  const fixed = {de: ['Seite suchen', 'Aufgaben'], en: ['Find a page', 'Tasks']};
  for (const code of ['fr', 'ja', 'ar', 'en', 'de']) {
    const [search, tasks] = fixed[code] ?? ['Seite suchen', 'Aufgaben'].map(text => own(code)[text]);
    await page.locator('#lang-switcher').selectOption(code);
    await page.waitForFunction(title => document.title.startsWith(title), tasks);  // A language file is loaded when chosen.
    assert.deepEqual(await texts(), [search, world.translations[code]['nav.tasks'], tasks], code);
  }
});

test('the buoy stays inside its place in both writing directions', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const page = await open(t, '/help', {host: 'mile201'});
  for (const code of ['de', 'ar']) {
    await page.locator('#lang-switcher').selectOption(code);
    const [place, buoy] = await page.locator('#header-ocean-waterline, .header-paper-boat-hull')
      .evaluateAll(items => items.map(item => item.getBoundingClientRect().toJSON()));
    assert.ok(buoy.left >= place.left && buoy.right <= place.right, code + JSON.stringify([place, buoy]));
  }
});
