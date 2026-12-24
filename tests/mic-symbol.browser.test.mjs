// T-20261203-838311401 / A12: Lukas chose microphone variant B ("Schlichte Kapsel", variant-b-minimal-capsule.svg from
// T-20261121-379890712) on 2026-12-03. It is the one symbol of the shared UI icon block (src/lib/ui-icons.mjs). This file pins it
// at every voice entry in the four viewport/theme variants: no OS emoji, variant-B geometry, the recording state keeps the symbol,
// keyboard activation works without a real recording, and the controls do not overlap anything (scripts/gui-layout-probe.mjs).
// Skipped without a Playwright browser.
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

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon'};
const VARIANTS = [
  {name: 'desktop-light', width: 1440, theme: 'light'}, {name: 'desktop-dark', width: 1440, theme: 'dark'},
  {name: 'mobile-light', width: 390, theme: 'light'}, {name: 'mobile-dark', width: 390, theme: 'dark'}
];
// route -> the voice control that must carry the approved symbol
const ENTRIES = [
  {route: '/chat', selector: '#voice-dictate-btn'},
  {route: '/talk', selector: '#micBtn'}
];
const MIC_EMOJI = /\u{1F3A4}|\u{1F399}/u; // microphone, studio microphone

const iconSource = readFileSync(join(root, 'src', 'lib', 'ui-icons.mjs'), 'utf8');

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

test('source: the shared icon block carries variant B exactly (rect + path) and records its origin', () => {
  assert.match(iconSource, /own \(approved ticket variant B from T-20261121-379890712\)/);
  assert.ok(iconSource.includes('<rect x=\\"9\\" y=\\"3\\" width=\\"6\\" height=\\"10.5\\" rx=\\"3\\"/>'), 'variant B capsule');
  assert.ok(iconSource.includes('<path d=\\"M6 10.5v1a6 6 0 0 0 12 0v-1M12 17.5v3.5M9.5 21h5\\"/>'), 'variant B holder');
});

for (const variant of VARIANTS) {
  for (const entry of ENTRIES) {
    test(`${entry.route} ${entry.selector}: approved symbol, no emoji, recording state, keyboard (${variant.name})`, async t => {
      if (!browser) return t.skip('kein Playwright-Browser installiert');
      const context = await browser.newContext({locale: 'de-DE', viewport: {width: variant.width, height: 900}});
      await silenceBrowser(context);
      await context.addInitScript(theme => {
        localStorage.setItem('bach-theme', theme);
        // no real recording, no permission prompt: the microphone request is refused immediately
        Object.defineProperty(navigator, 'mediaDevices', {configurable: true, value: {getUserMedia: () => Promise.reject(new DOMException('refused for the test', 'NotAllowedError'))}});
      }, variant.theme);
      await context.route('**/api/**', backend([], {}));
      const page = await context.newPage();
      try {
        await page.goto(baseUrl + entry.route);
        const control = page.locator(entry.selector).first();
        await control.waitFor();
        const symbol = () => control.evaluate(node => ({
          capsule: node.querySelectorAll('svg rect[x="9"][y="3"][width="6"][height="10.5"]').length,
          holder: node.querySelectorAll('svg path[d^="M6 10.5v1a6 6 0 0 0 12 0v-1"]').length,
          text: node.textContent || ''
        }));
        const before = await symbol();
        assert.ok(before.capsule >= 1, 'capsule of variant B (line and emoji icon style both draw it)');
        assert.ok(before.holder >= 1, 'holder of variant B');
        assert.doesNotMatch(before.text, MIC_EMOJI, 'no OS microphone emoji');
        assert.ok(await control.getAttribute('aria-label') || (await control.innerText()).trim(), 'accessible name');

        // visible recording state keeps the approved symbol
        await control.evaluate(node => { node.dataset.recording = '1'; node.setAttribute('aria-pressed', 'true'); });
        const recording = await symbol();
        assert.equal(recording.capsule + recording.holder, before.capsule + before.holder, 'symbol survives the recording state');
        await control.evaluate(node => { delete node.dataset.recording; node.setAttribute('aria-pressed', 'false'); });

        // keyboard: reachable and activated by Enter/Space, without a recording
        await control.evaluate(node => { node.__clicks = 0; node.addEventListener('click', () => { node.__clicks += 1; }, true); });
        await control.focus();
        assert.equal(await control.evaluate(node => document.activeElement === node), true, 'focusable');
        await page.keyboard.press('Enter');
        await page.keyboard.press('Space');
        assert.ok(await control.evaluate(node => node.__clicks) >= 1, 'keyboard activation reaches the click handler');

        // nothing overlaps the voice control
        const {overlaps} = await page.evaluate(layoutProbe);
        const id = entry.selector.replace('#', '');
        assert.deepEqual(overlaps.filter(o => `${o.a} ${o.b}`.includes(id)), [], 'voice control overlaps another control');
      } finally { await context.close(); }
    });
  }
}

for (const variant of VARIANTS) {
  test(`dictation buttons injected into text fields use the approved symbol (${variant.name})`, async t => {
    if (!browser) return t.skip('kein Playwright-Browser installiert');
    const context = await browser.newContext({locale: 'de-DE', viewport: {width: variant.width, height: 900}});
    await silenceBrowser(context);
    await context.addInitScript(theme => { localStorage.setItem('bach-theme', theme); }, variant.theme);
    await context.route('**/api/**', backend([], {}));
    const page = await context.newPage();
    try {
      await page.goto(baseUrl + '/chat');
      await page.locator('#voice-dictate-btn').waitFor();
      const injected = await page.locator('.ellmos-voice-mic-btn').evaluateAll(nodes => nodes.map(node => ({
        holder: node.querySelectorAll('svg path[d^="M6 10.5v1"]').length, text: node.textContent || ''
      })));
      for (const button of injected) {
        assert.ok(button.holder >= 1);
        assert.doesNotMatch(button.text, MIC_EMOJI);
      }
    } finally { await context.close(); }
  });
}
