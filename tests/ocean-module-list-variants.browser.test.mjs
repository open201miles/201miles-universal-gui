// T-20261203-872405571 (A12): the module list beside the module card. tests/ocean-module-list.browser.test.mjs covers behaviour in
// one theme at two viewports; this file adds what the ticket asks the acceptance to show in all four variants (desktop/mobile x
// light/dark): readable status text and contrast for installed / not installed / unknown, an honest "no description" line, the
// installed-first order, friendly category names, keyboard access to the details and no overlapping or cut-off controls
// (scripts/gui-layout-probe.mjs). Headless; skipped without a Playwright browser.
import {silenceBrowser} from '../scripts/quiet-browser.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {existsSync, readFileSync} from 'node:fs';
import {extname, join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sharedDist} from './fixtures/shared-dist.mjs';
import {layoutProbe} from '../scripts/gui-layout-probe.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const fixture = JSON.parse(readFileSync(new URL('./fixtures/catalog-projection.v1.json', import.meta.url), 'utf8'));
const sourceModule = id => fixture.items.find(item => item.type === 'module' && item.id === id);
const catalogBody = () => {
  const body = structuredClone(fixture);
  const alpha = body.items.find(item => item.id === 'alpha-core');
  alpha.name = 'Alpha Memory'; alpha.category = '.MEMORY'; alpha.description = 'Gemessenes Gedächtnismodul'; alpha.measured.installed = true; alpha.description_i18n = null;
  const beta = body.items.find(item => item.id === 'beta-tool');
  beta.name = 'Beta Control'; beta.category = '.CONTROL'; beta.description = 'Steuerungsmodul'; beta.measured.installed = false;
  const add = (source, id, name, category, installed, description) => {
    const item = structuredClone(sourceModule(source));
    item.id = id; item.name = name; item.category = category; item.aliases = []; item.description = description; item.description_i18n = null;
    item.measured.installed = installed;
    body.items.push(item); body.counts.module += 1; body.count += 1;
  };
  add('alpha-core', 'connector-gamma', 'Gamma Connector', 'connectors', true, 'Verbindet lokale Dienste.');
  add('beta-tool', 'runtime-delta', 'Delta Runtime', 'runtime', null, null);
  return body;
};
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp', '.jpg': 'image/jpeg'};
const VARIANTS = [
  {name: 'desktop-light', width: 1360, theme: 'light', touch: false}, {name: 'desktop-dark', width: 1360, theme: 'dark', touch: false},
  {name: 'mobile-light', width: 390, theme: 'light', touch: true}, {name: 'mobile-dark', width: 390, theme: 'dark', touch: true}
];

const luminance = ([r, g, b]) => {
  const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const ratio = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

let browser, server, baseUrl;
test.before(async () => {
  try {
    const {chromium} = await import('playwright-core');
    browser = await chromium.launch({headless: true});
  } catch { return; }
  const dist = await sharedDist(root);
  server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    if (pathname.startsWith('/api/')) { response.writeHead(404); return response.end('No fixture for this API'); }
    const directory = resolve(dist);
    const target = resolve(directory, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (target !== directory && !target.startsWith(directory + sep)) { response.writeHead(400); return response.end('Bad path'); }
    const file = [target, target + '.html', join(target, 'index.html')].find(candidate => existsSync(candidate) && extname(candidate));
    if (!file) { response.writeHead(404); return response.end('Not found'); }
    response.writeHead(200, {'content-type': TYPES[extname(file)] || 'application/octet-stream'});
    response.end(readFileSync(file));
  }).listen(0, '127.0.0.1');
  await new Promise(done => server.once('listening', done));
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});
test.after(async () => { await browser?.close(); server?.close(); });

// Effective text color and the background composited over the ancestors of the node.
const colorsOf = node => {
  const parse = value => {
    const m = value.match(/[\d.]+(?:e-?\d+)?/g).map(Number);
    const scale = value.startsWith('color(') ? 255 : 1;
    return {rgb: m.slice(0, 3).map(v => v * scale), a: m.length > 3 ? m[3] : 1};
  };
  const layers = [];
  for (let n = node; n; n = n.parentElement) {
    const bg = parse(getComputedStyle(n).backgroundColor);
    if (bg.a > 0) layers.push(bg);
    if (bg.a === 1) break;
  }
  let base = layers.length && layers[layers.length - 1].a === 1 ? layers.pop().rgb : [255, 255, 255];
  for (const layer of layers.reverse()) base = base.map((v, i) => Math.round(layer.rgb[i] * layer.a + v * (1 - layer.a)));
  return {text: parse(getComputedStyle(node).color).rgb, background: base};
};

for (const variant of VARIANTS) {
  test(`module list: status, contrast, honest description, order and controls (${variant.name})`, async t => {
    if (!browser) return t.skip('Kein Playwright-Browser verfügbar.');
    const context = await browser.newContext({locale: 'de-DE', viewport: {width: variant.width, height: 900}, hasTouch: variant.touch, isMobile: variant.touch});
    await silenceBrowser(context);
    await context.addInitScript(theme => { localStorage.setItem('bach-theme', theme); }, variant.theme);
    await context.route('**/api/capabilities/catalog', route => route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(catalogBody())}));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.goto(baseUrl + '/system/ocean?tab=ocean&view=modulliste');
      await page.locator('#ocean-system [data-installation-group="installed"]').waitFor();

      // installed first, then not installed, then unknown, alphabetical inside each group
      assert.deepEqual(await page.locator('.os-module-group').evaluateAll(nodes => nodes.map(n => n.dataset.installationGroup)), ['installed', 'not-installed', 'unknown']);
      assert.deepEqual(await page.locator('[data-installation-group="installed"] .os-module-name').allTextContents(), ['Alpha Memory', 'Gamma Connector']);

      // a visible text status per state (not colour alone) and enough contrast for it
      const states = {installed: 'Installiert', 'not-installed': 'Nicht installiert', unknown: 'Installationsstatus unbekannt'};
      for (const [group, label] of Object.entries(states)) {
        const badge = page.locator(`[data-installation-group="${group}"] .os-module-row`).first().locator('.os-install-installed, .os-install-not-installed, .os-install-unknown').first();
        assert.equal(await badge.innerText(), label, group);
        const {text, background} = await badge.evaluate(colorsOf);
        const value = ratio(text, background);
        assert.ok(value >= 4.5, `${group} badge contrast ${value.toFixed(2)} < 4.5 (${variant.name})`);
      }
      // the three states differ in colour (installed blue, not installed gray, unknown neither)
      const fills = await page.locator('.os-install-installed, .os-install-not-installed, .os-install-unknown').evaluateAll(nodes =>
        Object.fromEntries(nodes.map(n => [n.className.match(/os-install-(installed|not-installed|unknown)/)[1], getComputedStyle(n).backgroundColor])));
      assert.equal(new Set(Object.values(fills)).size, 3, JSON.stringify(fills));

      // missing description is said honestly, never filled in
      const unknownRow = page.locator('[data-installation-group="unknown"] .os-module-row').first();
      const details = unknownRow.locator('.os-module-details');
      await details.locator('summary').focus();
      await page.keyboard.press('Enter');
      assert.equal(await details.getAttribute('open'), '');
      assert.match(await details.innerText(), /Keine Kurzbeschreibung im Katalog/);

      // category choice: plain names, no raw .CONTROL / .MEMORY labels
      const options = await page.locator('select[aria-label="Funktionsgruppe filtern"] option').allTextContents();
      assert.ok(options.every(value => !/^\.|\.CONTROL|\.MEMORY/.test(value)), options.join(' | '));

      // nothing overlaps or is cut off in the list region (the existing diagram and navigation stay out of scope)
      const probe = await page.evaluate(layoutProbe);
      const inList = text => /os-module|os-install|Funktionsgruppe/.test(text);
      assert.deepEqual(probe.overlaps.filter(o => inList(o.a) || inList(o.b)), [], 'overlapping controls in the list');
      assert.deepEqual(probe.clipped.filter(c => inList(c.el)), [], 'cut-off text in the list');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

for (const language of ['de', 'en']) {
  test(`module list shows the description_i18n text in the UI language (${language}) and falls back to description`, async t => {
    if (!browser) return t.skip('Kein Playwright-Browser verfügbar.');
    const context = await browser.newContext({locale: 'de-DE', viewport: {width: 1360, height: 900}});
    await silenceBrowser(context);
    await context.addInitScript(code => { localStorage.setItem('bach-lang', code); }, language);
    let reads = 0;
    await context.route('**/api/capabilities/catalog', route => {
      reads++;
      const body = catalogBody();
      body.items.find(item => item.id === 'alpha-core').description_i18n = {de: 'Deutscher Kurztext', en: 'English short text'};
      return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(body)});
    });
    const page = await context.newPage();
    try {
      await page.goto(baseUrl + '/system/ocean?tab=ocean&view=modulliste');
      await page.locator('#ocean-system [data-installation-group="installed"]').waitFor();
      const alpha = page.locator('.os-module-row', {hasText: 'Alpha Memory'});
      await alpha.locator('summary').focus();
      await page.keyboard.press('Enter');
      assert.equal(await alpha.locator('.os-module-description').innerText(), language === 'en' ? 'English short text' : 'Deutscher Kurztext');
      assert.equal(await alpha.locator('summary').getAttribute('title'), language === 'en' ? 'English short text' : 'Deutscher Kurztext');
      // a module without description_i18n keeps its single default description
      const gamma = page.locator('.os-module-row', {hasText: 'Gamma Connector'});
      await gamma.locator('summary').focus();
      await page.keyboard.press('Enter');
      assert.equal(await gamma.locator('.os-module-description').innerText(), 'Verbindet lokale Dienste.');
      // Both previously opened rows, including the fallback, must stay in place.
      const switchTo = async code => {
        await page.locator('#lang-switcher').selectOption(code);
        await page.waitForFunction(value => document.documentElement.lang === value, code);
        const expected = code === 'en' ? 'English short text' : 'Deutscher Kurztext';
        assert.equal(await alpha.locator('details[open]').count(), 1);
        assert.equal(await alpha.locator('.os-module-description').innerText(), expected);
        assert.equal(await alpha.locator('summary').getAttribute('title'), expected);
      };
      const other = language === 'en' ? 'de' : 'en';
      await switchTo(other);
      assert.equal(await gamma.locator('details[open]').count(), 1);
      assert.equal(await gamma.locator('.os-module-description').innerText(), 'Verbindet lokale Dienste.');
      assert.equal(await gamma.locator('summary').getAttribute('title'), 'Verbindet lokale Dienste.');
      const filter = page.locator('select[aria-label="Funktionsgruppe filtern"]');
      await filter.selectOption('memory');
      const search = page.locator('.os-module-list-toolbar input[type=search]');
      await search.fill('Alpha');
      await alpha.locator('summary').focus();
      await page.keyboard.press('Enter');
      await switchTo(language);
      assert.equal(await filter.inputValue(), 'memory');
      assert.equal(await search.inputValue(), 'Alpha');
      assert.equal(await page.locator('.os-module-row').count(), 1);
      assert.equal(reads, 1);
    } finally { await context.close(); }
  });
}
