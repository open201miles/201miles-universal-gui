import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BOAT_MODE_KEY, normalizeBoatMode} from '../src/lib/header-boat.mjs';

test('unknown or invalid mode values fall back to "on"', () => {
  assert.equal(BOAT_MODE_KEY, 'bach-boat-mode');
  for (const unknown of [undefined, null, '', '   ', 'auto', 'sunk', 'true', 0, 1, {}, [], NaN])
    assert.equal(normalizeBoatMode(unknown), 'on', String(unknown));
  assert.equal(normalizeBoatMode('off'), 'off');
  assert.equal(normalizeBoatMode(' LOGO '), 'logo');
});

test('the decorative buoy has no actions or recovery prompt and follows appearance settings', () => {
  const header = readFileSync(new URL('../src/components/Header.astro', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles/workspace-header.css', import.meta.url), 'utf8');
  const settings = readFileSync(new URL('../src/pages/settings.astro', import.meta.url), 'utf8');
  assert.match(header, /initializeHeaderBoat\(\)/);
  assert.match(header, /id="header-ocean-waterline"[^>]+aria-hidden="true"/);
  assert.doesNotMatch(header, /header-paper-boat-btn|header-boat-restore-btn|Versenken|zurückholen/);
  assert.doesNotMatch(css, /paperBoatSink|data-boat-sunk|data-boat-sinking/);
  assert.match(css, /prefers-reduced-motion/);
  assert.match(css, /\.header-ocean-waterline\s*\{[^}]*overflow: hidden/);
  assert.ok(header.indexOf('id="gui-brand-label"') < header.indexOf('id="header-ocean-waterline"'));
  assert.ok(header.indexOf('id="header-ocean-waterline"') < header.indexOf('id="backend-origin-badge"'));
  assert.match(settings, /id="boat-mode-select"/);
  for (const value of ['on', 'off', 'logo']) assert.match(settings, new RegExp(`<option value="${value}"`));
});
