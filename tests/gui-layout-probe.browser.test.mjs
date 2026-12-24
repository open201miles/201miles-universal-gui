// Agenda A12 / T-20261205-491049329: the action buttons of the agent tiles ("Starten", "Modellbindung ändern", "Chat öffnen",
// "Funkgerät öffnen") overlapped each other. The walkthrough had reported 0 overflow errors, because nothing measured overlap
// inside a button row. This file pins the probe (scripts/gui-layout-probe.mjs) and the fix. Skipped without a Playwright browser.
import {silenceBrowser} from '../scripts/quiet-browser.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {existsSync, readFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

import {backend} from './fixtures/pb5b-backend.mjs';
import {sharedDist} from './fixtures/shared-dist.mjs';
import {layoutProbe} from '../scripts/gui-layout-probe.mjs';
import {summarize} from '../scripts/gui-walkthrough.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon'};
const VARIANTS = [
  {name: 'desktop-light', width: 1440, theme: 'light'}, {name: 'desktop-dark', width: 1440, theme: 'dark'},
  {name: 'mobile-light', width: 390, theme: 'light'}, {name: 'mobile-dark', width: 390, theme: 'dark'}
];

let dist, server, baseUrl, browser;
test.before(async () => {
  try {
    const {chromium} = await import('playwright-core');
    browser = await chromium.launch();
  } catch { return; }
  dist = await sharedDist(root);
  server = createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/' || path === '') path = '/index';
    const file = [join(dist, path), join(dist, path + '.html')].find(f => existsSync(f) && extname(f));
    if (!file) { res.writeHead(404); return res.end('nicht gefunden'); }
    res.writeHead(200, {'content-type': TYPES[extname(file)] || 'application/octet-stream'});
    res.end(readFileSync(file));
  }).listen(0, '127.0.0.1');
  await new Promise(done => server.once('listening', done));
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});
test.after(async () => {
  await browser?.close();
  server?.close();
});

// The tile CSS before the fix: equal grid columns of 5.6rem with nowrap buttons that are 100 % wide, so a longer label spills into
// the neighbouring column. Used as the negative control: the probe must flag exactly this.
const LEGACY_ROW_CSS = `
  .row {display:grid;grid-template-columns:repeat(auto-fit,minmax(5.6rem,1fr));gap:.4rem;width:360px}
  .row .btn {display:inline-flex;width:100%;justify-content:center;height:30px;padding:0 .7rem;font-size:.76rem;white-space:nowrap;box-sizing:border-box;overflow:visible}`;
const ROW_HTML = ['Starten', 'Modellbindung ändern', 'Chat öffnen', 'Zuweisen'].map(label => `<button class="btn" data-action="${label}">${label}</button>`).join('');

async function probeHtml(css, html) {
  const context = await browser.newContext({locale: 'de-DE', viewport: {width: 800, height: 400}});
  await silenceBrowser(context);
  const page = await context.newPage();
  try {
    await page.setContent(`<style>body{font:16px sans-serif}${css}</style><div class="row">${html}</div>`);
    return await page.evaluate(layoutProbe);
  } finally { await context.close(); }
}

test('negative control: the legacy grid row is flagged (overlap or cut-off label)', async t => {
  if (!browser) return t.skip('kein Playwright-Browser installiert');
  const result = await probeHtml(LEGACY_ROW_CSS, ROW_HTML);
  assert.ok(result.overlaps.length + result.clipped.length > 0, JSON.stringify(result));
});

test('probe: a wrapping flex row, a tooltip-ellipsis button and nested controls are not flagged', async t => {
  if (!browser) return t.skip('kein Playwright-Browser installiert');
  const wrapping = '.row{display:flex;flex-wrap:wrap;gap:.4rem;width:360px}.row .btn{flex:1 1 auto;white-space:nowrap}';
  assert.deepEqual(await probeHtml(wrapping, ROW_HTML), {overlaps: [], clipped: []});
  const ellipsis = '.row{width:80px}.row .btn{display:block;width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}';
  const withTitle = '<button class="btn" title="Modellbindung ändern" data-action="edit">Modellbindung ändern</button>';
  assert.deepEqual(await probeHtml(ellipsis, withTitle), {overlaps: [], clipped: []});
  const without = await probeHtml(ellipsis, withTitle.replace(' title="Modellbindung ändern"', ''));
  assert.equal(without.clipped.length, 1, 'a cut-off label without tooltip is flagged');
  const nested = await probeHtml('.row{width:200px}', '<summary><button class="btn">Innen</button></summary>');
  assert.deepEqual(nested.overlaps, []);
});

test('probe: two controls drawn on top of each other are flagged, touching controls are not', async t => {
  if (!browser) return t.skip('kein Playwright-Browser installiert');
  const css = '.row{position:relative;height:60px}.row .btn{position:absolute;top:0;width:100px;height:30px}';
  const touching = '<button class="btn" style="left:0">A</button><button class="btn" style="left:100px">B</button>';
  assert.deepEqual((await probeHtml(css, touching)).overlaps, []);
  const stacked = '<button class="btn" style="left:0">A</button><button class="btn" style="left:60px">B</button>';
  assert.equal((await probeHtml(css, stacked)).overlaps.length, 1);
});

test('summarize counts overlaps and clipped text and fails the run', () => {
  const variant = name => ({variant: name, status: 200, consoleErrors: [], pageErrors: [], backendErrors: [], horizontalOverflow: false, screenshot: name + '.png'});
  const pages = [{path: '/x', status: 200, internalLinks: [], variants: VARIANTS.map(v => ({
    ...variant(v.name), layout: v.name === 'desktop-dark' ? {overlaps: [{a: 'button "Starten"', b: 'button "Modellbindung ändern"'}], clipped: [{el: 'button "X"', scrollWidth: 90, clientWidth: 80}]} : {overlaps: [], clipped: []}}))}];
  const summary = summarize(pages, [], 'http://127.0.0.1:4321');
  assert.equal(summary.layoutOverlaps.length, 1);
  assert.equal(summary.clippedText.length, 1);
  assert.equal(summary.ok, false);
  assert.equal(summarize(pages.map(p => ({...p, variants: p.variants.map(v => ({...v, layout: {overlaps: [], clipped: []}}))})), [], 'http://127.0.0.1:4321').ok, true);
});

for (const variant of VARIANTS) {
  test(`running: agent tile actions neither overlap nor cut off a label (${variant.name})`, async t => {
    if (!browser) return t.skip('kein Playwright-Browser installiert');
    const context = await browser.newContext({locale: 'de-DE', viewport: {width: variant.width, height: 900}});
    await silenceBrowser(context);
    await context.addInitScript(theme => { localStorage.setItem('bach-theme', theme); }, variant.theme);
    await context.route('**/api/**', backend([], {}));
    const page = await context.newPage();
    try {
      await page.goto(baseUrl + '/agenten/running');
      await page.locator('#core-agent-cards [data-core-agent-id="buddha_chat"]').waitFor();
      await page.locator('#optional-interface-slot-cards .agent-tile').first().waitFor({state: 'attached'});
      const {overlaps, clipped} = await page.evaluate(layoutProbe);
      const tileOnly = list => list.filter(entry => [entry.a, entry.b, entry.el].filter(Boolean).some(text => text.includes('[data-action=')));
      assert.deepEqual(tileOnly(overlaps), [], 'overlapping tile actions');
      assert.deepEqual(tileOnly(clipped), [], 'cut-off tile action labels');
      // the full label survives: nothing is shortened to "Modellbindung ände"
      const labels = await page.locator('.agent-tile [data-action="edit"]').allInnerTexts();
      assert.ok(labels.includes('Modellbindung ändern'), JSON.stringify(labels));
    } finally { await context.close(); }
  });
}

// L1 (A12): the first walkthrough over the p9 preview reported 38 overlaps. Measured at scroll 0 most were not defects: content
// that scrolls under the sticky header, links that wrap over several lines, and the header's decorative waterline.
async function probePage(body, {viewport = {width: 390, height: 600}, scroll = 0} = {}) {
  const context = await browser.newContext({locale: 'de-DE', viewport});
  await silenceBrowser(context);
  const page = await context.newPage();
  try {
    await page.setContent(`<style>body{margin:0;font:16px sans-serif}${body.css || ''}</style>${body.html}`);
    if (scroll) await page.evaluate(y => window.scrollTo(0, y), scroll);
    return await page.evaluate(layoutProbe);
  } finally { await context.close(); }
}
const STICKY_PAGE = {
  css: 'header{position:sticky;top:0;height:60px;background:#ddd}.pad{height:900px}main button{display:block;margin:0 0 20px}',
  html: '<header><button>Menü</button></header><main><div style="height:40px"></div><button>Erster</button><button>Zweiter</button><div class="pad"></div></main>'
};

test('probe: content scrolled under a sticky header is not an overlap, two controls inside the same bar still are', async t => {
  if (!browser) return t.skip('kein Playwright-Browser installiert');
  assert.deepEqual((await probePage(STICKY_PAGE, {scroll: 100})).overlaps, [], 'scrolled under the sticky bar');
  const twoInTheBar = {css: STICKY_PAGE.css + 'header button{position:absolute;top:0}',
    html: '<header><button style="left:0">A</button><button style="left:20px">B</button></header>'};
  assert.equal((await probePage(twoInTheBar)).overlaps.length, 1, 'two controls on top of each other inside the bar');
  const inFlow = {css: 'main{position:relative;height:100px}main button{position:absolute;top:0;width:90px}',
    html: '<main><button style="left:0">A</button><button style="left:40px">B</button></main>'};
  assert.equal((await probePage(inFlow)).overlaps.length, 1, 'two page-flow controls on top of each other');
});

test('probe: links that wrap over several lines are checked per line box, a link laid over another one is flagged', async t => {
  if (!browser) return t.skip('kein Playwright-Browser installiert');
  // the first link breaks after "&amp;": its union box spans both lines and covers the second link that sits on line two
  const prose = {css: 'p{width:190px;margin:0}',
    html: '<p><a href="#a">Governance › Hooks &amp; Guards öffnen</a> · <a href="#b">Keeper</a></p>'};
  assert.deepEqual((await probePage(prose)).overlaps, []);
  const laidOver = {css: 'a{position:absolute;left:0;top:0;width:120px;height:30px}',
    html: '<a href="#a">Eins</a><a href="#b" style="left:40px">Zwei</a>'};
  assert.equal((await probePage(laidOver)).overlaps.length, 1);
});

test('probe: decoration marked data-layout-probe="ignore" is skipped, the same overlap without the mark is flagged', async t => {
  if (!browser) return t.skip('kein Playwright-Browser installiert');
  const css = 'button{position:absolute;top:0;width:90px;height:30px}';
  const html = mark => `<button style="left:0">RAM</button><div ${mark}><button style="left:40px">Boot</button></div>`;
  assert.deepEqual((await probePage({css, html: html('data-layout-probe="ignore"')})).overlaps, []);
  assert.equal((await probePage({css, html: html('')})).overlaps.length, 1);
});

test('running (390 px): the team and relay cards stay inside their section', async t => {
  if (!browser) return t.skip('kein Playwright-Browser installiert');
  const context = await browser.newContext({locale: 'de-DE', viewport: {width: 390, height: 900}});
  await silenceBrowser(context);
  await context.route('**/api/**', backend([], {}));
  const page = await context.newPage();
  try {
    await page.goto(baseUrl + '/agenten/running');
    await page.locator('#teams').waitFor({state: 'attached'});
    const edges = await page.evaluate(() => {
      const section = document.querySelector('#teams').closest('details');
      const limit = section.getBoundingClientRect().right;
      return ['#teams', '#staffeln'].map(selector => ({selector, over: Math.round(document.querySelector(selector).getBoundingClientRect().right - limit)}));
    });
    for (const edge of edges) assert.ok(edge.over <= 0, `${edge.selector} reaches ${edge.over}px beyond the section`);
  } finally { await context.close(); }
});

// Review of #205 (multi-bot): the bar exception must not hide real defects. At scroll 0 nothing is under a bar because of scrolling.
test('probe at scroll 0: a floating button over a page button, a header covering the first control and two overlapping bars are flagged', async t => {
  if (!browser) return t.skip('kein Playwright-Browser installiert');
  const floating = {css: 'main{padding:20px}.fab{position:fixed;right:10px;bottom:10px;width:90px;height:40px}main button{width:90px;height:40px;position:absolute;right:10px;bottom:10px}',
    html: '<main><button>Seite</button></main><button class="fab">Hilfe</button>'};
  assert.equal((await probePage(floating)).overlaps.length, 1, 'fixed floating button on a page button');
  const covering = {css: 'header{position:sticky;top:0;height:60px}main{margin-top:-50px}',
    html: '<header><button>Menü</button></header><main><button>Erster</button></main>'};
  assert.equal((await probePage(covering)).overlaps.length, 1, 'sticky header covers the first control (missing top spacing)');
  const twoBars = {css: 'header{position:sticky;top:0;height:60px}nav{position:fixed;top:0;left:0;height:40px}',
    html: '<header><button>Menü</button></header><nav><button>Werkzeuge</button></nav><main style="height:900px"></main>'};
  assert.equal((await probePage(twoBars)).overlaps.length, 1, 'a fixed toolbar and a sticky header on top of each other');
});

test('probe: content scrolled inside a scroll container under that container\'s sticky bar is not an overlap, unscrolled it is', async t => {
  if (!browser) return t.skip('kein Playwright-Browser installiert');
  const context = await browser.newContext({locale: 'de-DE', viewport: {width: 390, height: 600}});
  await silenceBrowser(context);
  const page = await context.newPage();
  try {
    await page.setContent('<style>body{margin:0;font:16px sans-serif}.box{height:200px;overflow:auto}.bar{position:sticky;top:0;height:50px;background:#ddd}.pad{height:600px}</style>'
      + '<div class="box"><div class="bar"><button>Leiste</button></div><button style="margin-top:-45px;display:block">Nah</button>'
      + '<div style="height:200px"></div><button style="display:block">Inhalt</button><div class="pad"></div></div>');
    assert.equal((await page.evaluate(layoutProbe)).overlaps.length, 1, 'unscrolled: the bar covers the control right below it');
    await page.evaluate(() => { document.querySelector('.box').scrollTop = 215; });
    assert.deepEqual((await page.evaluate(layoutProbe)).overlaps, [], 'scrolled: content that passes under the container bar');
  } finally { await context.close(); }
});
