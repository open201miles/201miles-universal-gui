// SPDX-License-Identifier: MIT
// PB-3 B-03 (#3987): Mikrofonknopf steht in derselben Zeile wie sein Feld (<= 44 px), auch in Spalten-<label>.
// Echter DOM-Test gegen `astro dev` mit dem lokalen Edge/Chromium. Ohne Browser wird der Test übersprungen.
import {silenceBrowser} from '../scripts/quiet-browser.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {dev} from 'astro';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright-core';

const candidates = [process.env.EDGE_PATH, process.env.CHROMIUM_EXECUTABLE, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium', '/usr/bin/google-chrome', chromium.executablePath()].filter(Boolean);
const executablePath = candidates.find(p => existsSync(p));
const cases = [['/tasks', '#tasks-search'], ['/notizen', '#notes-search-input']];

test('Mikrofonknopf teilt die Zeile mit dem Feld (1440 und 390 px)', {skip: !executablePath && 'kein Chromium/Edge gefunden', timeout: 240000}, async () => {
  // Bind an ephemeral loopback port per worktree. Never probe another runner's server.
  const server = await dev({server: {host: '127.0.0.1', port: 0, open: false}, logLevel: 'error'});
  const base = `http://127.0.0.1:${server.address.port}`;
  let browser;
  try {
    browser = await chromium.launch({executablePath, headless: true});
    for (const width of [1440, 390]) {
      const page = await browser.newPage({locale: 'de-DE', viewport: {width, height: 900}});
      await silenceBrowser(page.context());
      for (const [path, selector] of cases) {
        await page.goto(base + path, {waitUntil: 'load'});
        await page.waitForSelector(`${selector}[data-ellmos-voice-enhanced="1"]`, {timeout: 20000});
        const m = await page.evaluate(sel => {
          const field = document.querySelector(sel);
          const btn = field.parentElement.querySelector('.ellmos-voice-mic-btn');
          const f = field.getBoundingClientRect(), b = btn.getBoundingClientRect();
          return {fTop: f.top, fBottom: f.bottom, bCenter: b.top + b.height / 2, bWidth: b.width, fWidth: f.width};
        }, selector);
        const where = `${path} ${selector} @${width}`;
        assert.ok(m.bCenter >= m.fTop - 4 && m.bCenter <= m.fBottom + 4, `${where}: Knopf nicht in der Feldzeile ${JSON.stringify(m)}`);
        assert.ok(m.bWidth <= 44, `${where}: Knopf ${m.bWidth}px breit`);
        assert.ok(m.fWidth >= 100, `${where}: Feld nur ${m.fWidth}px breit`);
      }
      await page.close();
    }
  } finally {
    try { await browser?.close(); } finally { await server.stop(); }
  }
});
