import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const header = readFileSync(new URL('../src/components/Header.astro', import.meta.url), 'utf8');
const navigation = readFileSync(new URL('../src/components/WorkspaceNavigation.astro', import.meta.url), 'utf8');
const workspace = readFileSync(new URL('../src/lib/workspace-navigation.mjs', import.meta.url), 'utf8');
const layout = readFileSync(new URL('../src/layouts/BachLayout.astro', import.meta.url), 'utf8');
const settings = readFileSync(new URL('../src/pages/settings.astro', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../src/pages/index.astro', import.meta.url), 'utf8');
const navConfig = JSON.parse(readFileSync(new URL('../src/config/nav_config.json', import.meta.url), 'utf8'));
import { matchesExact, resolveActiveItem } from '../src/lib/area-nav.mjs';

const sidebarSyncSource = header.match(/function syncSidebarMode\(\) \{[\s\S]*?\n  \}/);
assert.ok(sidebarSyncSource, 'the sidebar mode synchronizer is present');
const sidebarTabTrapSource = header.match(/function trapMobileNavigationTab\(event\) \{[\s\S]*?\n  \}/);
assert.ok(sidebarTabTrapSource, 'the mobile navigation Tab trap is present');
const brandRefreshSource = header.match(/async function refreshGuiBrand\(\) \{[\s\S]*?\n  \}/);
assert.ok(brandRefreshSource, 'the runtime brand refresh is present');
const routeCases = [
  ['/agenten/running', '/agenten/running', '', true],
  ['/agenten/running', '/agentenschaft', '', false],
  ['/settings', '/settings-extra', '', false],
  ['/routinen?tab=bach', '/routinen', '?tab=bach', true],
  ['/routinen?tab=ocean', '/routinen', '?tab=bach', false],
  ['/routinen', '/routinen', '?tab=bach', false],
  ['/tasks', '/tasks', '?assigned_to=user', false],
  ['/tasks?assigned_to=user', '/tasks', '?assigned_to=user', true],
  ['/governance?tab=locks', '/governance/', '?tab=locks', true],
  ['/', '/governance/funk', '', false],
];

test('the shared matcher keeps exact path and exact query selections for pinned links', () => {
  for (const [href, pathname, search, expected] of routeCases) {
    assert.equal(matchesExact(href, pathname, search), expected, `${href} at ${pathname}${search}`);
  }
});

test('the sidebar shares its active-link model between static rendering and browser navigation', () => {
  assert.match(navigation, /activeWorkspaceLink\(/);
  assert.match(workspace, /workspacePreset\(config, presetId, document\.documentElement\.dataset\.workspaceHost\)/);
  assert.match(workspace, /activeWorkspaceLink\(preset, config, pins, location\.pathname, location\.search\)/);
  assert.match(workspace, /window\.addEventListener\('popstate', refreshActiveNavigation\)/);
  assert.match(workspace, /document\.addEventListener\('bach:nav-refresh', refreshActiveNavigation\)/);
  const items = [{id: 'tasks', href: '/tasks'}, {id: 'assigned', href: '/tasks?assigned_to=user'}];
  assert.equal(resolveActiveItem(items, '/tasks', '?assigned_to=user'), 'assigned');
  assert.equal(resolveActiveItem(items, '/tasks', '?create=1'), 'tasks');
});

function flattenLinks(items) {
  return items.flatMap((item) => item.href ? [item.href] : flattenLinks(item.children || []));
}

test('both approved navigation presets expose their complete templates', () => {
  assert.equal(navConfig.schema, 'ellmos.gui.navigation.v2');
  assert.equal(navConfig.default_preset, 'standard');
  assert.deepEqual(Object.keys(navConfig.presets), ['standard', 'classic']);
  assert.equal(navConfig.presets.standard.label, 'Standard bewährt');
  assert.equal(navConfig.presets.classic.label, 'mile201-Klassik');
  assert.deepEqual(navConfig.presets.standard.sections.map((section) => section.label), ['ARBEIT', 'BETRIEB', 'DOMÄNEN', 'EINSTELLUNGEN']);
  assert.deepEqual(navConfig.presets.classic.sections.map((section) => section.label), ['ARBEIT', 'LEBEN', 'SYSTEM']);
  const configuredLinks = Object.values(navConfig.presets).flatMap((preset) => [
    preset.home.href,
    ...preset.sections.flatMap((section) => flattenLinks(section.items)),
  ]);
  assert.ok(configuredLinks.length >= 50);
  assert.match(navigation, /item\.children\.map\(\(child\)/);
  assert.doesNotMatch(navigation, /children\.filter\(/);
  assert.match(navigation, /data-nav-link/);
  assert.match(navigation, /id="domain-pins-menu"/);
  assert.match(header, /initializeDomainMenu\(\)/);
  assert.match(header, /window\.bachUiPreset/);
  assert.match(header, /localStorage\.getItem\(uiPresetKey\)/);
  assert.match(layout, /localStorage\.getItem\("bach-ui-preset"\)/);
  assert.match(settings, /id="ui-preset-select"/);
  assert.match(settings, /mile201-Klassik/);
  assert.doesNotMatch(dashboard, /Schnellstart &amp; Arbeitsbereiche/);
});

test('mobile navigation exposes keyboard controls and returns focus when dismissed', () => {
  assert.match(header, /aria-controls="app-sidebar"/);
  assert.match(header, /aria-expanded="false"/);
  assert.match(header, /sidebar\.inert = !mobileNavigationOpen/);
  assert.match(header, /sidebar\.setAttribute\('aria-modal', 'true'\)/);
  assert.match(header, /event\.key === 'Escape'/);
  assert.match(header, /setMobileNavigationOpen\(false, true\)/);
  assert.match(header, /trapMobileNavigationTab\(event\)/);
  assert.match(header, /id="sidebar-close"/);
  assert.match(header, /sidebar-backdrop/);
  assert.match(navigation, /<summary class="sidebar-group-title">/);
  assert.match(navigation, /aria-current=\{presetId === defaultPreset && activeId === child\.id \? "page" : undefined\}/);
});

test('mobile drawer makes background controls inert and restores them on close', () => {
  function makeElement() {
    const attributes = new Map();
    const classes = new Set();
    return {
      attributes,
      classList: {
        remove(name) { classes.delete(name); },
        toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
      },
      inert: false,
      hidden: false,
      removeAttribute(name) { attributes.delete(name); },
      setAttribute(name, value) { attributes.set(name, value); },
    };
  }
  function synchronize(open, mobile) {
    const navToggle = makeElement();
    const sidebar = makeElement();
    const sidebarClose = makeElement();
    const backdrop = makeElement();
    const backgroundShell = Array.from({ length: 4 }, makeElement);
    const document = {
      body: makeElement(),
      querySelector(selector) {return backgroundShell[selector === '.skip-link' ? 0 : 3];},
      getElementById(id) {return backgroundShell[id === 'main-header' ? 1 : 2];},
    };
    const sync = new Function(
      'navToggle', 'sidebar', 'sidebarClose', 'backdrop', 'mobileNavigation', 'mobileNavigationOpen', 'document', 'backgroundShell',
      `${sidebarSyncSource[0]}\nsyncSidebarMode();`,
    );
    sync(navToggle, sidebar, sidebarClose, backdrop, { matches: mobile }, open, document, backgroundShell);
    return { navToggle, sidebar, sidebarClose, backdrop, backgroundShell };
  }

  const opened = synchronize(true, true);
  assert.equal(opened.sidebar.inert, false);
  assert.equal(opened.backdrop.hidden, false);
  assert.equal(opened.sidebar.attributes.get('role'), 'dialog');
  assert.equal(opened.sidebar.attributes.get('aria-modal'), 'true');
  assert.deepEqual(opened.backgroundShell.map((element) => element.inert), [true, true, true, true]);

  const closed = synchronize(false, true);
  assert.equal(closed.sidebar.inert, true);
  assert.equal(closed.backdrop.hidden, true);
  assert.equal(closed.sidebar.attributes.has('aria-modal'), false);
  assert.deepEqual(closed.backgroundShell.map((element) => element.inert), [false, false, false, false]);

  const desktop = synchronize(true, false);
  assert.equal(desktop.sidebar.inert, false);
  assert.deepEqual(desktop.backgroundShell.map((element) => element.inert), [false, false, false, false]);
  assert.doesNotMatch(header, /class="logo" aria-label=/);
  assert.match(header, /id="gui-brand-label"/);
});

test('mobile drawer traps Tab and Shift+Tab and keeps its close control reachable', () => {
  const document = { activeElement: null };
  const makeFocusElement = () => ({
    closest() { return null; },
    focus() { document.activeElement = this; },
    matches() { return false; },
    getClientRects() { return [{}]; },
  });
  const sidebarClose = makeFocusElement();
  const firstLink = makeFocusElement();
  const lastLink = makeFocusElement();
  const inside = new Set([sidebarClose, firstLink, lastLink]);
  const sidebar = {
    contains(element) { return inside.has(element); },
    querySelectorAll() { return [sidebarClose, firstLink, lastLink]; },
  };
  const trap = new Function(
    'mobileNavigationOpen', 'sidebar', 'sidebarClose', 'document',
    `${sidebarTabTrapSource[0]}\nreturn trapMobileNavigationTab;`,
  )(true, sidebar, sidebarClose, document);
  const makeEvent = (shiftKey = false) => ({
    key: 'Tab',
    shiftKey,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
  });

  document.activeElement = lastLink;
  const forwardFromLast = makeEvent();
  trap(forwardFromLast);
  assert.equal(forwardFromLast.defaultPrevented, true);
  assert.equal(document.activeElement, sidebarClose);

  const backwardFromFirst = makeEvent(true);
  trap(backwardFromFirst);
  assert.equal(backwardFromFirst.defaultPrevented, true);
  assert.equal(document.activeElement, lastLink);

  document.activeElement = {};
  const forwardFromOutside = makeEvent();
  trap(forwardFromOutside);
  assert.equal(forwardFromOutside.defaultPrevented, true);
  assert.equal(document.activeElement, sidebarClose);
});

test('runtime brand updates the logo text without a stale accessible-name override', async () => {
  const label = { textContent: 'mile201' };
  const product = { textContent: 'mile201' };
  const icon = { textContent: '◆' };
  const image = { hidden: true, onerror: null, src: '' };
  const document = {
    title: 'Dashboard | mile201',
    getElementById(id) {
      return {
        'gui-brand-label': label,
        'gui-brand-icon': icon,
        'gui-brand-image': image,
      }[id] ?? null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-gui-brand-label]') return [label];
      if (selector === '[data-gui-brand-product]') return [product];
      return [];
    },
  };
  let brand = { label: 'Ozean GUI', product: 'Ozean' };
  const fetch = async (path, options) => {
    assert.equal(path, '/api/gui/brand');
    assert.equal(options.cache, 'no-store');
    return {
      ok: true,
      async json() {
        return {
          schema: 'ellmos-system-gui.brand.v1',
          ...brand,
          logo_text: '🌊',
        };
      },
    };
  };
  const localStorage = { getItem: () => 'light' };
  const applyTheme = () => assert.fail('a saved theme must be preserved');
  const refreshGuiBrand = new Function(
    'fetch', 'document', 'localStorage', 'applyTheme',
    `${brandRefreshSource[0]}\nreturn refreshGuiBrand;`,
  )(fetch, document, localStorage, applyTheme);

  await refreshGuiBrand();

  const logoOpeningTag = header.match(/<a href="\/" class="logo"[^>]*>/)?.[0];
  assert.ok(logoOpeningTag);
  assert.doesNotMatch(logoOpeningTag, /aria-label=/);
  assert.equal(label.textContent, 'Ozean GUI');
  assert.equal(product.textContent, 'Ozean');
  assert.equal(icon.textContent, '🌊');
  assert.equal(document.title, 'Dashboard | Ozean');
  for (const oldName of ['OpenOcean', 'Open Ocean', 'ELLMOS System GUI', 'ELLMOS', 'System GUI']) {
    brand = { label: oldName, product: oldName };
    document.title = 'Dashboard | mile201';
    await refreshGuiBrand();
    assert.equal(label.textContent, 'mile201');
    assert.equal(product.textContent, 'mile201');
    assert.equal(document.title, 'Dashboard | mile201');
  }
  assert.match(header, /<a href="\/" class="logo">/);
  assert.match(header, /id="gui-brand-label">mile201<\/span>/);
  assert.match(layout, /\$\{title\} \| mile201/);
});

test('shell redesign keeps device auth, saved themes, branding and backend-origin checks', () => {
  assert.match(layout, /src="\/device-fetch\.js"/);
  assert.match(layout, /currentSearch=\{Astro\.url\.search\}/);
  assert.match(layout, /id="main-content" tabindex="-1"/);
  assert.match(header, /localStorage\.getItem\('bach-theme'\)/);
  assert.match(header, /localStorage\.setItem\('bach-theme', theme\)/);
  assert.match(header, /fetch\('\/api\/gui\/brand'/);
  assert.match(header, /fetch\('\/api\/gui\/backend-origin'/);
  assert.match(header, /Backend unbekannt/);
});

test('the inactive navigation preset stays hidden despite its display rule', () => {
  const css = readFileSync(new URL('../src/styles/main.css', import.meta.url), 'utf8');
  assert.match(css, /\.nav-preset\[hidden\]\s*\{\s*display:\s*none;\s*\}/);
});

test('pages leave the single main landmark to BachLayout', () => {
  assert.equal((layout.match(/<main\b/g) || []).length, 1);
  const pages = readdirSync(new URL('../src/pages/', import.meta.url), { recursive: true }).filter((path) => path.endsWith('.astro'));
  assert.ok(pages.length > 0);
  for (const path of pages)
    assert.doesNotMatch(readFileSync(new URL('../src/pages/' + path.replaceAll('\\', '/'), import.meta.url), 'utf8'), /<main\b/, path);
});

test('classic monochrome line symbols are default with optional emoji switcher and top-right quick actions (#2467)', () => {
  const css = readFileSync(new URL('../src/styles/main.css', import.meta.url), 'utf8');
  assert.match(layout, /localStorage\.getItem\("bach-ui-icon-style"\)/);
  assert.match(layout, /localStorage\.getItem\("bach-ui-nav-scope"\)/);
  assert.match(layout, /localStorage\.getItem\("bach-ui-density"\)/);
  assert.match(header, /window\.bachUiIconStyle/);
  assert.match(header, /window\.bachUiNavScope/);
  assert.match(header, /window\.bachUiDensity/);
  assert.match(header, /localStorage\.getItem\(uiIconStyleKey\)/);
  assert.match(header, /localStorage\.getItem\(uiNavScopeKey\)/);
  assert.match(header, /localStorage\.getItem\(uiDensityKey\)/);
  // the quick actions and theme buttons are line/emoji pairs drawn by UiIcon (Tabler line icon, emoji only on opt-in)
  const uiIcon = readFileSync(new URL('../src/components/UiIcon.astro', import.meta.url), 'utf8');
  assert.match(uiIcon, /icon-glyph-line/);
  assert.match(uiIcon, /icon-glyph-emoji/);
  for (const name of ['calendar', 'contacts', 'help', 'theme-dark', 'theme-light', 'theme-ocean', 'theme-warm']) {
    assert.match(header, new RegExp(`<UiIcon name="${name}"`), name);
  }
  assert.match(header, /href="\/help"\s+class="quick-action-btn"/);
  assert.match(settings, /id="ui-preset-select"/);
  assert.match(settings, /id="ui-nav-scope-select"/);
  assert.match(settings, /id="ui-icon-style-select"/);
  assert.match(settings, /id="ui-density-select"/);
  assert.match(settings, /id="ui-save"/);
  assert.match(settings, /id="ui-reset"/);
  assert.match(settings, /id="ui-settings-status"/);
  assert.match(settings, /fetch\('\/api\/settings\/ui', \{ cache: 'no-store' \}\)/);
  assert.match(settings, /method: 'PUT', cache: 'no-store'/);
  assert.match(settings, /Klassische Strichsymbole \(Standard\)/);
  assert.match(settings, /Bisherige Emoji-Symbole \(Farbig\)/);
  assert.match(css, /html\[data-ui-icon-style="emoji"\]\s+\.icon-glyph-line\s*\{\s*display:\s*none;\s*\}/);
  assert.match(css, /html\[data-ui-density="compact"\]/);
  assert.match(css, /html\[data-ui-density="spacious"\]/);
});
