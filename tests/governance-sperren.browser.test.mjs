// T-20261203-409977992: Lock-Master pilot view on /governance/sperren.
// Real browser (Playwright), real built Astro page, injected /api/governance/locks answers.
import {silenceBrowser} from '../scripts/quiet-browser.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {existsSync, readFileSync} from 'node:fs';
import {extname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

import {sharedDist} from './fixtures/shared-dist.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const LOCKS_RESPONSE = {
  availability: 'available',
  source: 'lock_scan_cache',
  checked_at: '2026-12-06T03:00:00+00:00',
  scanned_at: '2026-12-06T02:59:00+00:00',
  count: 1,
  error: null,
  locks: [{name: 'LOCK.user.demo', scope: 'demo', type: 'user', status: 'active'}],
};

let dist, server, baseUrl, browser;
test.before(async () => {
  try {
    const {chromium} = await import('playwright-core');
    const executablePath = [
      process.env.EDGE_PATH,
      process.env.A12_BROWSER_EXECUTABLE,
      chromium.executablePath(),
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ].find(path => path && existsSync(path));
    if (!executablePath) return;
    browser = await chromium.launch({executablePath});
  } catch {
    return;
  }
  dist = await sharedDist(root);
  server = createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path === '/' || path === '') path = '/index';
    const file = [join(dist, path), join(dist, path + '.html'), join(dist, path, 'index.html')]
      .find(f => existsSync(f) && extname(f));
    if (!file) {
      res.writeHead(404);
      return res.end('nicht gefunden');
    }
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

function serveStaticAndLocks(context, locks = {status: 200, body: LOCKS_RESPONSE}) {
  return context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if ((url.origin === baseUrl || url.origin === 'http://remote.example') && url.pathname === '/api/governance/locks') {
      assert.equal(route.request().method(), 'GET');
      return route.fulfill({
        status: locks.status,
        contentType: 'application/json',
        body: JSON.stringify(locks.body),
      });
    }
    if (url.hostname === 'remote.example') {
      let path = decodeURIComponent(url.pathname);
      if (path === '/' || path === '') path = '/index';
      const file = [join(dist, path), join(dist, path + '.html'), join(dist, path, 'index.html')]
        .find(f => existsSync(f) && extname(f));
      if (!file) return route.fulfill({status: 404, body: 'nicht gefunden'});
      return route.fulfill({
        status: 200,
        contentType: TYPES[extname(file)] || 'application/octet-stream',
        body: readFileSync(file),
      });
    }
    if (url.origin === baseUrl) return route.continue();
    return route.abort();
  });
}

for (const [label, address, width] of [
  ['Loopback, Desktop', () => baseUrl, 1440],
  ['Loopback, schmal', () => baseUrl, 390],
  ['Entfernter Origin, schmal', () => 'http://remote.example', 390],
]) {
  test('sperren: integrierter Lesepfad und Tastatur auf ' + label, async t => {
    if (!browser) return t.skip('kein Playwright-Browser installiert');
    const context = await browser.newContext({locale: 'de-DE', viewport: {width, height: 900}});
    await silenceBrowser(context);
    await serveStaticAndLocks(context);
    const page = await context.newPage();
    const errors = [];
    const watcherRequests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (new URL(request.url()).port === '8095') watcherRequests.push(request.method());
    });
    try {
      await page.goto(address() + '/governance/sperren');
      await page.locator('#gov-rows table').waitFor();
      assert.equal(await page.locator('a[href*=":8095"], #lock-master-card, #lock-master-local-view').count(), 0);
      assert.match(await page.locator('#gov-rows').textContent(), /LOCK\.user\.demo/);
      assert.ok(await page.locator('a[href="/governance"]').count());
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      const response = page.locator('#gov-response');
      await response.locator('summary').focus();
      await page.keyboard.press('Enter');
      await response.locator('pre').waitFor();
      assert.equal(await response.evaluate(node => node.open), true);
      await page.keyboard.press('Enter');
      assert.equal(await response.evaluate(node => node.open), false);
      assert.deepEqual(errors, []);
      assert.deepEqual(watcherRequests, []);
    } finally {
      await context.close();
    }
  });
}

for (const [label, status, body, text] of [
  ['empty', 200, {...LOCKS_RESPONSE, count: 0, locks: []}, /Quelle verfügbar, aber leer/],
  ['auth', 401, {detail: 'device_auth_required'}, /Geräteanmeldung fehlt/],
  ['unavailable', 503, {detail: 'lock_cache_unavailable'}, /Quelle nicht verfügbar \(HTTP 503\)/],
  ['unavailable', 200, {...LOCKS_RESPONSE, availability: 'unavailable', count: 0, locks: []}, /Zustand unbekannt/],
]) {
  test('sperren: vorhandener Zustand ' + label + ' bei HTTP ' + status, async t => {
    if (!browser) return t.skip('kein Playwright-Browser installiert');
    const context = await browser.newContext({locale: 'de-DE', viewport: {width: 390, height: 844}});
    await silenceBrowser(context);
    await serveStaticAndLocks(context, {status, body});
    try {
      const page = await context.newPage();
      await page.goto(baseUrl + '/governance/sperren');
      const state = page.locator('#gov-state[data-state="' + label + '"]');
      await state.waitFor();
      assert.match(await state.textContent(), text);
      assert.equal(await page.locator('#gov-rows tbody tr').count(), 0);
      assert.equal(await page.locator('a[href*=":8095"]').count(), 0);
    } finally {
      await context.close();
    }
  });
}
