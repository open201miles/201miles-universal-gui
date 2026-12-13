import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { ICON_LIBRARY, ICON_NAMES, ICON_PATHS, renderIconSvg } from '../src/lib/icons.mjs';

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');

test('Tabler icon system renders safe outline SVGs with currentColor and accessible attributes', () => {
  assert.equal(ICON_LIBRARY.package, '@tabler/icons');
  assert.equal(ICON_LIBRARY.license, 'MIT');
  assert.ok(ICON_NAMES.length > 0);
  for (const name of ICON_NAMES) {
    const decorative = renderIconSvg(name);
    assert.match(
      decorative,
      /^<svg class="ui-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1\.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">/,
      name,
    );
    assert.doesNotMatch(decorative, /<script|on\w+=|href=|style=/i, name);
    const labeled = renderIconSvg(name, { size: 20, label: 'Status' });
    assert.match(labeled, /role="img" aria-label="Status"/, name);
    assert.doesNotMatch(labeled, /aria-hidden="true"/, name);
  }
  assert.equal(renderIconSvg('unknown-icon-name'), '');
});

test('renderIconSvg ignores inherited object keys and non-finite sizes', () => {
  for (const name of ['toString', 'constructor', '__proto__', 'hasOwnProperty', undefined, null, 42]) {
    assert.equal(renderIconSvg(name), '', String(name));
  }
  const svg = renderIconSvg('x', { size: Infinity, strokeWidth: NaN });
  assert.match(svg, /width="16" height="16"/);
  assert.match(svg, /stroke-width="1\.75"/);
  assert.doesNotMatch(renderIconSvg('x', { size: -Infinity }), /Infinity/);
});

test('nav_config.json uses only registered Tabler icon names and zero emoji icons', () => {
  const nav = JSON.parse(read('src/config/nav_config.json'));
  const emojiRe = /[\p{Extended_Pictographic}\u2600-\u27BF\u2300-\u23FF]/u;
  const check = (item) => {
    assert.ok(item.icon && ICON_PATHS[item.icon], `nav item "${item.id}" has unknown icon "${item.icon}"`);
    assert.doesNotMatch(item.icon, emojiRe, `nav item "${item.id}" still uses an emoji`);
    if (item.children) item.children.forEach(check);
  };
  for (const preset of Object.values(nav.presets)) {
    check(preset.home);
    preset.sections.forEach((section) => section.items.forEach(check));
  }
  nav.area_navs.forEach((area) => area.entries.forEach(check));
});

test('every bundled Tabler icon is attributed in THIRD_PARTY_LICENSES.md and no Google Fonts CDN remains', () => {
  const licenses = read('THIRD_PARTY_LICENSES.md');
  assert.match(licenses, /### Tabler Icons \(MIT\)/);
  assert.match(licenses, /@tabler\/icons` 3\.58\.0/);
  assert.match(licenses, /Copyright \(c\) 2020-2026 Paweł Kuna/);
  assert.match(licenses, /### IBM Plex Sans & IBM Plex Mono \(SIL OFL 1\.1\)/);
  const start = licenses.indexOf('### Tabler Icons (MIT)');
  const next = licenses.indexOf('\n## ', start + 1);
  const tablerSection = licenses.slice(start, next < 0 ? undefined : next);
  const line = /^UI icons \([^)]*\): (.*)\.$/m.exec(tablerSection)?.[1];
  assert.ok(line, 'UI icons attribution line missing under Tabler Icons');
  const listed = line.split(/,\s*/);
  assert.deepEqual(listed.sort(), [...ICON_NAMES].sort());

  const srcDir = new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
  const cdnHits = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        if (entry !== 'assets') walk(full);
        continue;
      }
      if (!/\.(astro|css|mjs|js|ts|json)$/.test(entry)) continue;
      const content = readFileSync(full, 'utf8');
      if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(content)) cdnHits.push(full);
    }
  };
  walk(srcDir);
  assert.deepEqual(cdnHits, [], 'no runtime Google Fonts CDN references in src/');
});

// Stage 2: pictographs are not used as icons. Arrows and similar typography are not counted here.
// Each file below keeps pictographs on purpose; a new file with one fails this test.
const PICTOGRAPH = /(?![\u2190-\u21FF\u00A9\u00AE])[\p{Extended_Pictographic}\u2600-\u27BF]/u;
const PICTOGRAPHS_ALLOWED = {
  'src/components/BackButton.astro': 'close glyph of the back button (typography)',
  'src/lib/plugin-plug-ui.mjs': 'cross drawn as text inside the plug graphic',
  'src/lib/ui-icons.mjs': 'emoji twins, shown only when the user opts in to the emoji symbol set',
  'src/lib/domain-pins.mjs': 'emoji twins and the leading-emoji detection for the opt-in emoji symbol set',
  'src/scripts/domain-studio.mjs': 'fallback for a domain whose own emoji is missing (data, opt-in emoji set)',
  'src/lib/voice-and-talk-contract.mjs': 'default emoji of the talk emotion overlay (contract data)',
  'src/pages/talk.astro': 'emotion presets of the talk overlay: the emoji is the content',
  'src/pages/agenten/running.astro': 'talk overlay emoji and the avatar fallback of a core slot (data)',
};
test('no pictograph is used as an icon outside the documented exceptions', () => {
  const hits = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) { if (entry !== 'assets') walk(full); continue; }
      if (!/\.(astro|css|mjs|js|ts)$/.test(entry)) continue;
      const rel = 'src' + full.split('\\').join('/').split('/src').pop();
      if (!(rel in PICTOGRAPHS_ALLOWED) && PICTOGRAPH.test(readFileSync(full, 'utf8'))) hits.push(rel);
    }
  };
  walk(fileURLToPath(new URL('../src', import.meta.url)));
  assert.deepEqual(hits, []);
});
