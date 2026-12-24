import {silenceBrowser} from '../scripts/quiet-browser.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {existsSync, readFileSync} from 'node:fs';
import {extname, join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sharedDist} from './fixtures/shared-dist.mjs';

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
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon'};

let browser, server, baseUrl;
test.before(async () => {
  try {
    const {chromium} = await import('playwright-core');
    browser = await chromium.launch({headless: true, ...(process.env.A12_BROWSER_EXECUTABLE ? {executablePath: process.env.A12_BROWSER_EXECUTABLE} : {})});
  } catch { return; }
  const dist = await sharedDist(root);
  server = createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
    if (pathname.startsWith('/api/')) { response.writeHead(404); return response.end('No fixture for this API'); }
    const directory = resolve(dist);
    const relative = pathname === '/' ? '/index.html' : pathname;
    const target = resolve(directory, '.' + relative);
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

async function open(path, options = {}) {
  const context = await browser.newContext({locale: 'de-DE', viewport: options.viewport || {width: 1360, height: 900}, hasTouch: options.hasTouch || false, isMobile: options.hasTouch || false});
  await silenceBrowser(context);
  await context.route('**/api/capabilities/catalog', route => route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(catalogBody())}));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(baseUrl + path);
  await page.locator('#ocean-system [data-installation-group="installed"]').waitFor();
  return {page, context, errors};
}

test('desktop module list filters categories, sorts measured installation status, and preserves the diagram', async t => {
  if (!browser) return t.skip('Kein Playwright-Browser verfügbar.');
  const {page, context, errors} = await open('/system/ocean?tab=ocean&view=modulliste');
  try {
    assert.equal(await page.locator('.os-tab.active').innerText(), 'Modulliste');
    assert.equal(await page.getByRole('heading', {level: 1}).innerText(), 'mile201-Modulliste');
    assert.equal(await page.locator('#ocean-system .os-head .os-eyebrow').isVisible(), false);
    assert.equal(await page.locator('#ocean-system .os-head > div > .os-muted').isVisible(), false);
    assert.equal(await page.locator('#ocean-host-overview').isVisible(), false, 'direct module-list link hides unrelated host cards');
    assert.equal(await page.locator('#ocean-module-surfaces-section').isVisible(), false, 'direct module-list link hides the unrelated PB-7 raster');
    assert.match(await page.locator('.os-module-scope-note').innerText(), /Installationsstatus für TEST-HOST/);
    const groups = await page.locator('.os-module-group').evaluateAll(nodes => nodes.map(node => node.dataset.installationGroup));
    assert.deepEqual(groups, ['installed', 'not-installed', 'unknown']);
    assert.deepEqual(await page.locator('[data-installation-group="installed"] .os-module-name').allTextContents(), ['Alpha Memory', 'Gamma Connector']);
    assert.equal(await page.locator('[data-installation-group="installed"] .os-install-installed').first().innerText(), 'Installiert');
    assert.equal(await page.locator('[data-installation-group="not-installed"] .os-install-not-installed').innerText(), 'Nicht installiert');
    assert.equal(await page.locator('[data-installation-group="unknown"] .os-install-unknown').innerText(), 'Installationsstatus unbekannt');
    const installedColors = await page.locator('[data-installation-group="installed"] .os-install-installed').first().evaluate(node => ({background: getComputedStyle(node).backgroundColor, color: getComputedStyle(node).color}));
    assert.deepEqual(installedColors, {background: 'rgb(29, 78, 216)', color: 'rgb(255, 255, 255)'});
    const uninstalledBackground = await page.locator('[data-installation-group="not-installed"] .os-install-not-installed').evaluate(node => getComputedStyle(node).backgroundColor);
    assert.notEqual(uninstalledBackground, installedColors.background, 'not installed stays visually neutral gray');
    const options = await page.locator('select[aria-label="Funktionsgruppe filtern"] option').allTextContents();
    assert.ok(options.some(value => value.startsWith('Gedächtnis')));
    assert.ok(options.some(value => value.startsWith('Koordination und Steuerung')));
    assert.ok(options.some(value => value.startsWith('Konnektoren')));
    assert.ok(options.some(value => value.startsWith('Laufzeit')));
    assert.ok(options.every(value => !value.includes('.MEMORY') && !value.includes('.CONTROL')));

    const memoryFilter = page.locator('select[aria-label="Funktionsgruppe filtern"]');
    await memoryFilter.selectOption('memory');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Funktionsgruppe filtern');
    assert.equal(await page.locator('.os-module-row').count(), 1);
    const details = page.locator('.os-module-details').first();
    const summary = details.locator('summary');
    await summary.focus();
    await page.keyboard.press('Enter');
    assert.equal(await details.getAttribute('open'), '');
    assert.equal(await details.locator('.os-module-description').innerText(), 'Gemessenes Gedächtnismodul');
    assert.equal(await summary.getAttribute('title'), 'Gemessenes Gedächtnismodul', 'the native tooltip reuses the visible short description');
    await summary.click();
    assert.equal(await details.getAttribute('open'), null, 'mouse closes the details');

    const diagramTab = page.getByRole('link', {name: 'Schaltplan', exact: true});
    await diagramTab.focus();
    await page.keyboard.press('Enter');
    assert.equal(new URL(page.url()).searchParams.get('view'), 'schaltplan');
    assert.equal(await page.locator('#ocean-host-overview').isVisible(), true, 'the existing diagram view restores host cards');
    assert.equal(await page.locator('#ocean-module-surfaces-section').isVisible(), true, 'the existing diagram view restores PB-7');
    const moduleCard = page.locator('.os-mod[data-key="module:alpha-core"]');
    await moduleCard.click();
    assert.match(await page.locator('.os-panel').innerText(), /Alpha Memory|Beta Control/);

    const moduleListTab = page.getByRole('link', {name: 'Modulliste', exact: true});
    await moduleListTab.focus();
    await page.keyboard.press('Enter');
    assert.equal(new URL(page.url()).searchParams.get('view'), 'modulliste');
    assert.equal(await page.locator('#ocean-host-overview').isVisible(), false);
    assert.equal(await page.locator('#ocean-module-surfaces-section').isVisible(), false);
    await page.goBack();
    assert.equal(new URL(page.url()).searchParams.get('view'), 'schaltplan');
    assert.equal(await page.getByRole('heading', {level: 1}).innerText(), 'mile201: Architektur und Betrieb');
    assert.equal(await page.locator('#ocean-host-overview').isVisible(), true);
    await page.goForward();
    assert.equal(new URL(page.url()).searchParams.get('view'), 'modulliste');
    assert.equal(await page.locator('#ocean-host-overview').isVisible(), false);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('narrow touch layout exposes descriptions without horizontal scrolling', async t => {
  if (!browser) return t.skip('Kein Playwright-Browser verfügbar.');
  const {page, context, errors} = await open('/system/ocean?tab=ocean&view=modulliste', {viewport: {width: 390, height: 844}, hasTouch: true});
  try {
    const widths = await page.evaluate(() => ({client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth}));
    const layout = await page.evaluate(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const labels = [...document.querySelectorAll('#ocean-system .os-module-list-toolbar > label')];
      const controls = [...document.querySelectorAll('#ocean-system .os-module-list-toolbar input, #ocean-system .os-module-list-toolbar select')];
      return {
        headerHeight: rect('#ocean-system .os-head').height,
        titleRight: rect('#ocean-system .os-title-module-list').right,
        refreshLeft: rect('#ocean-system [data-part=refresh]').left,
        filterTopDelta: Math.abs(labels[0].getBoundingClientRect().top - labels[1].getBoundingClientRect().top),
        filterWidths: labels.map(label => label.getBoundingClientRect().width),
        controlHeights: controls.map(control => control.getBoundingClientRect().height),
        tabsHeight: rect('#ocean-system [data-part=tabs]').height,
        firstRowTop: rect('.os-module-row').top
      };
    });
    assert.ok(layout.headerHeight <= 60, `module-list header wrapped to ${layout.headerHeight}px`);
    assert.ok(layout.refreshLeft >= layout.titleRight - 1, 'refresh remains beside the short title');
    assert.ok(layout.filterTopDelta <= 1, 'search and category filters share one row');
    assert.ok(layout.filterWidths[0] < layout.filterWidths[1], 'category control gets the wider column');
    assert.ok(layout.controlHeights.every(height => height >= 44), 'mobile filters retain 44px tap targets');
    assert.ok(layout.tabsHeight >= 90, 'the existing two-row Ocean navigation remains available');
    assert.ok(layout.firstRowTop <= 760, `first module row starts too low at ${layout.firstRowTop}px`);
    assert.ok(widths.scroll <= widths.client, `horizontal overflow ${widths.scroll} > ${widths.client}`);
    const details = page.locator('.os-module-details').first();
    await details.locator('summary').tap();
    assert.equal(await details.getAttribute('open'), '');
    assert.equal(await details.locator('.os-module-description').innerText(), 'Gemessenes Gedächtnismodul');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
