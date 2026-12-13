// Control icons: Tabler line glyphs (plus the approved microphone) come as line/emoji pairs.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {ICON_NAMES, iconSvgMarkup, iconEmoji, createIconGlyph} from '../src/lib/ui-icons.mjs';
import {ICON_PATHS} from '../src/lib/icons.mjs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('every control icon is outline-only SVG made of plain shapes and has an emoji twin', () => {
  assert.ok(ICON_NAMES.length >= 20);
  for (const name of ICON_NAMES) {
    const svg = iconSvgMarkup(name);
    assert.match(svg, /^<svg (class="ui-icon" )?viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1\.75"/, name);
    const tags = new Set([...svg.matchAll(/<([a-z]+)/g)].map(m => m[1]));
    for (const tag of tags) assert.ok(['svg', 'path', 'circle', 'rect', 'polyline', 'polygon', 'line'].includes(tag), `${name}: <${tag}>`);
    assert.doesNotMatch(svg, /script|on\w+=|href|style=|fill="(?!none)/i, name);
    assert.ok(iconEmoji(name), name + ' has no emoji twin');
  }
  assert.equal(iconSvgMarkup('does-not-exist'), '');
  assert.equal(iconSvgMarkup('toString'), '');
  assert.equal(iconEmoji('constructor'), '');
});

test('the glyph pair holds the line icon and the emoji, the shell CSS shows one of them', () => {
  const document = {createElement: tag => ({tag, children: [], attributes: {}, className: '', textContent: '', innerHTML: '',
    append(...c) { this.children.push(...c); }, setAttribute(k, v) { this.attributes[k] = v; }})};
  const pair = createIconGlyph(document, 'refresh');
  assert.equal(pair.attributes['aria-hidden'], 'true');
  assert.deepEqual(pair.children.map(c => c.className), ['icon-glyph icon-glyph-line', 'icon-glyph icon-glyph-emoji']);
  assert.match(pair.children[0].innerHTML, /<svg/);
  assert.equal(pair.children[1].textContent, '🔄');
  assert.equal(createIconGlyph(document, 'nope'), null);
});

test('all control icons except the approved microphone are Tabler icons registered in icons.mjs', () => {
  const source = read('src/lib/ui-icons.mjs');
  const table = /const TABLER_NAME = Object\.freeze\(\{([\s\S]*?)\}\);/.exec(source)[1];
  const tabler = [...table.matchAll(/"([a-z-]+)": "([a-z0-9-]+)"/g)];
  assert.ok(tabler.length >= 25);
  for (const [, , icon] of tabler) assert.ok(Object.hasOwn(ICON_PATHS, icon), `${icon} is not in icons.mjs`);
  assert.deepEqual([...ICON_NAMES].sort(), [...tabler.map(m => m[1]), 'mic'].sort());
});

test('every icon name used by the domain pins and the badge scripts exists in icons.mjs', () => {
  const table = /const DOMAIN_ICONS=\{([^}]*)\}/.exec(read('src/lib/domain-pins.mjs'))[1];
  const names = [...table.matchAll(/:'([a-z0-9-]+)'/g)].map(m => m[1]);
  assert.equal(names.length, 16);
  // icon names the scripts pass to prependIcon()/iconNode(), written as quoted literals
  const used = /^(plug|plug-connected|world|star|alert-triangle|alert-circle|pin|pinned-off|file-text|circle-dashed|circle-check|bolt|player-pause|lock|message-circle|notebook|notes|archive|arrow-back-up|package)$/;
  for (const file of ['src/scripts/domain-studio.mjs', 'src/scripts/notizen-page.mjs', 'src/lib/capability-board-ui.mjs', 'src/lib/task-returns.mjs']) {
    names.push(...[...read(file).matchAll(/'([a-z]+(?:-[a-z]+)*)'/g)].map(m => m[1]).filter(n => used.test(n)));
  }
  assert.ok(names.length > 20);
  for (const name of names) assert.ok(Object.hasOwn(ICON_PATHS, name), `${name} is not in icons.mjs`);
});

test('no Feather/Lucide/agy icon code is left: the dead header icon table and the shell icon registry are gone', () => {
  assert.equal(existsSync(new URL('../src/lib/shell-icon-sources.mjs', import.meta.url)), false);
  assert.doesNotMatch(read('src/components/Header.astro'), /LINE_ICON_SVGS|lineIconSvg|<svg viewBox="0 0 24 24" width="1[46]"/);
  assert.doesNotMatch(read('src/lib/domain-pins.mjs'), /DOMAIN_SVG_PATHS/);
  assert.doesNotMatch(read('THIRD_PARTY_LICENSES.md'), /### (Feather|Lucide)|SHELL_ICON_SOURCES|ICON_SOURCES/);
});

test('page header glyphs map to the icon that matches their meaning, anonymisation is not an image mask', async () => {
  const {PAGE_GLYPH_ICONS, domainIconName} = await import('../src/lib/domain-pins.mjs');
  const expected = {'👤': 'users', '📅': 'calendar', '💰': 'coins', '🏥': 'heart', '👥': 'users', '🧠': 'brain', '🌐': 'world',
    '🌱': 'heart', '📋': 'clipboard', '🔒': 'lock', '📜': 'file-text', '📦': 'package'};
  assert.deepEqual(PAGE_GLYPH_ICONS.map(([emoji]) => emoji).sort(), Object.keys(expected).sort());
  for (const [emoji, key] of PAGE_GLYPH_ICONS) {
    const icon = domainIconName(key);
    assert.equal(icon, expected[emoji], `${emoji} -> ${icon}`);
    assert.ok(Object.hasOwn(ICON_PATHS, icon), `${icon} is not in icons.mjs`);
  }
  assert.equal(domainIconName('anonymizer'), 'spy');
  assert.equal(domainIconName('privacy'), 'spy');
  assert.ok(!Object.hasOwn(ICON_PATHS, 'mask'), 'the Tabler layer-mask (photo mask) must not stay in the set');
});
