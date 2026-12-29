import {silenceBrowser} from '../../scripts/quiet-browser.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { sharedDist } from './shared-dist.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const origin = 'http://localhost:41311';
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg',
};

export let browser;
let dist;
test.before(async () => {
  const { chromium } = await import('playwright-core');
  const channel = process.env.PLAYWRIGHT_CHANNEL;
  try {
    browser = await chromium.launch(channel ? {channel} : {});
  } catch (error) {
    if (channel || process.env.CI) throw error;
    return;
  }
  dist = process.env.GUI_DIST || await sharedDist(root);
});
test.after(async () => { await browser?.close(); });

export async function open(t, route = '/', {width = 1440, height = 900, preset = 'standard', scope = 'compact', theme = 'dark', host, calls = [], endpoints = [], blockedStorage = false, javaScriptEnabled = true, context} = {}) {
  const page = context ? await context.newPage() : await browser.newPage({locale: 'de-DE', javaScriptEnabled, viewport: {width, height}, reducedMotion: 'reduce'});
  if (context) await page.setViewportSize({width, height});
  else await silenceBrowser(page.context());
  page.setDefaultTimeout(30_000);
  t.after(() => page.close());
  await page.addInitScript(({preset, scope, theme, blockedStorage}) => {
    if (blockedStorage) {
      Object.defineProperty(window, 'localStorage', {
        get() { throw new DOMException('Storage blocked', 'SecurityError'); },
      });
      return;
    }
    if (!localStorage.getItem('bach-ui-preset')) localStorage.setItem('bach-ui-preset', preset);
    if (!localStorage.getItem('bach-ui-nav-scope')) localStorage.setItem('bach-ui-nav-scope', scope);
    if (!localStorage.getItem('bach-theme')) localStorage.setItem('bach-theme', theme);
  }, {preset, scope, theme, blockedStorage});
  await page.route(origin + '/**', async (request) => {
    const { pathname } = new URL(request.request().url());
    calls.push(pathname);
    if (pathname === '/api/gui/capabilities') {
      if (host === 'signed-out') return request.fulfill({status: 401, json: {}});
      if (host === 'mile201') return request.fulfill({json: {
        schema: 'mile201.gui.capabilities.v1', system: {id: 'mile201'}, schema_version: 11, endpoints,
        gui: {integrity_verified: true, release_pin_verified: true, files_verified: 46},
        pages: [{path: '/modules', status: 'configured'}],
      }});
      if (host === 'shared') return request.fulfill({json: {schema: 'ellmos.gui.capabilities.v1'}});
    }
    if (pathname === '/api/gui/backend-origin' && host === 'signed-out') {
      return request.fulfill({status: 401, json: {}});
    }
    if (pathname === '/api/gui/backend-origin' && host === 'mile201') {
      return request.fulfill({json: {
        declared_mode: 'local', mode: 'local', instance_label: 'mile201', observed_at: '2026-12-18T10:00:00Z',
        connection_verified: true, schema_verified: true, instance_verified: true, adapter_binding_verified: true,
      }});
    }
    if (pathname === '/api/gui/brand' && host === 'mile201') {
      return request.fulfill({json: {
        schema: 'mile201.gui.brand.v1', label: 'mile201', product: 'mile201',
        logo_text: '201', logo_path: null, theme: 'ocean',
      }});
    }
    if (pathname === '/api/domains/installed') {
      return request.fulfill({json: {
        source_available: true, domains: [{id: 'foerderplaner', name: 'Förderplaner'}],
      }});
    }
    if (pathname === '/api/domains/pins') {
      return request.fulfill({json: {
        schema: 'bach.domain-pins.v1', version: 'a'.repeat(64), persisted: true, total: 1,
        pins: [{id: 'foerderplaner', name: 'Förderplaner', icon: 'notes'}],
      }});
    }
    const asset = pathname === '/' ? 'index.html' : extname(pathname) ? pathname : pathname.replace(/\/$/, '') + '.html';
    const file = join(dist, asset);
    if (!existsSync(file)) return request.fulfill({status: 404, json: {}});
    return request.fulfill({
      contentType: MIME[extname(file)] || 'application/octet-stream',
      body: readFileSync(file),
    });
  });
  await page.goto(origin + route);
  if (!javaScriptEnabled) return page;
  await page.locator('#app-sidebar [data-workspace-scope]:not([hidden])').waitFor({state: 'attached'});
  await page.locator('html[data-workspace-host]').waitFor({state: 'attached'});
  return page;
}
