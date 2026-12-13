import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync, statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

// Migration plan 201miles (2026-12-06), stage 2: the old product names Ocean, BACH and ellmos must not appear as the
// visible product name. Technical identifiers stay (slugs, paths, schema names, package and MCP names, CLI commands,
// API fields): they are matched by the "identifier" rule below, i.e. the name is glued to - _ . / : or sits in <code>.
const root = fileURLToPath(new URL('..', import.meta.url));
const OLD_NAME = /\b(?:Open[ -]?Ocean|Ocean|BACH|ELLMOS)\b|\bellmos-ai\b/i;

function astroFiles(dir) {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? astroFiles(path) : path.endsWith('.astro') ? [path] : [];
  });
}

function visibleText(source) {
  return source
    .replace(/^---[\s\S]*?---/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<code[\s\S]*?<\/code>/g, ' ')
    .replace(/'[a-z-]+'/g, ' ') // quoted template-expression keys such as board === 'ocean'
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\w*]*[-_./:][\w-]*(?:ocean|bach|ellmos)[\w.*-]*|(?:ocean|bach|ellmos)[-_./:][\w.*-]*/gi, ' ');
}

test('no old product name is visible in page text; technical identifiers are exempt', () => {
  const hits = [];
  for (const file of astroFiles(join(root, 'src'))) {
    visibleText(readFileSync(file, 'utf8')).split('\n').forEach(line => {
      if (OLD_NAME.test(line)) hits.push(`${file.slice(root.length)}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(hits, []);
});

test('the architecture card names the open201miles ecosystem, not the private org', () => {
  const settings = readFileSync(join(root, 'src/pages/settings.astro'), 'utf8');
  assert.match(settings, /Visuelle Topologie der Kernsysteme aus <code>open201miles<\/code>/);
  assert.doesNotMatch(settings, /Kernsysteme aus <code>ellmos-ai<\/code>/);
});

test('the guard flags a visible old name (negative control)', () => {
  const sample = '<p>Willkommen bei Ocean und BACH</p><p><code>bach.db</code> ellmos-voice-io /api/ocean/x</p>';
  const flagged = visibleText(sample).split('\n').filter(line => OLD_NAME.test(line));
  assert.equal(flagged.length, 1);
  assert.match(visibleText(sample), /Ocean und BACH/);
  assert.doesNotMatch(visibleText(sample), /bach\.db|ellmos-voice-io|api\/ocean/);
});

// --- Prose in README, docs and the world language pack (same stage-2 rule, markdown flavour) ---
// Exceptions, each with a reason:
//  - code spans, fenced blocks and link targets: technical identifiers (schemas, paths, headers, package names)
//  - README lines starting with "Version ": release notes are history and are never rewritten
//  - DESKTOP-APP.md from "### Windows-Wechsel" on: it names the installed legacy apps exactly as Windows, apt and macOS list them
//  - RELEASE_GATE.md from the first "## Release evidence": per-release records are history
//  - the bridge "(formerly BACH)" that tells readers which old name mile200 replaces
function markdownProse(source) {
  return source
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/\]\([^)\n]*\)/g, '] ')
    .replace(/\(formerly BACH\)/g, ' ')
    .replace(/\b\w+=[\w-]*(?:ocean|bach|ellmos)[\w-]*/gi, ' ') // wire values such as kind=ocean
    .replace(/[\w*]*[-_./:][\w-]*(?:ocean|bach|ellmos)[\w.*-]*|(?:ocean|bach|ellmos)[-_./:][\w.*-]*/gi, ' ');
}

function cut(source, marker) {
  const at = source.search(marker);
  return at < 0 ? source : source.slice(0, at);
}

function oldNamesIn(file, source) {
  return markdownProse(source).split('\n').filter(line => OLD_NAME.test(line)).map(line => `${file}: ${line.trim().slice(0, 100)}`);
}

test('README and docs use mile200/mile201 for the product names; history and exact legacy names are exempt', () => {
  const read = path => readFileSync(join(root, path), 'utf8');
  const readme = read('README.md').split('\n').filter(line => !line.startsWith('Version ')).join('\n');
  const hits = [
    ...oldNamesIn('README.md', readme),
    ...oldNamesIn('docs/DESKTOP-APP.md', cut(read('docs/DESKTOP-APP.md'), /^### Windows-Wechsel/m)),
    ...oldNamesIn('docs/CONSUMER_CONTRACT.md', read('docs/CONSUMER_CONTRACT.md')),
    ...oldNamesIn('RELEASE_GATE.md', cut(read('RELEASE_GATE.md'), /^## Release evidence/m)),
  ];
  assert.deepEqual(hits, []);
});

test('the world language pack and visible attributes carry no old name, not even as a module slug', () => {
  const pack = JSON.parse(readFileSync(join(root, 'src/i18n/world.json'), 'utf8'));
  const hits = [];
  const walk = (node, path) => {
    if (typeof node === 'string') {
      if (/ellmos|\bocean\b|\bbach\b/i.test(node) && !/schema/i.test(path)) hits.push(`${path}: ${node}`);
    } else if (node && typeof node === 'object') {
      Object.entries(node).forEach(([key, value]) => walk(value, `${path}.${key}`));
    }
  };
  // Keys such as nav.ocean-modules are identifiers; only the values are visible text.
  walk(pack, 'world');
  for (const file of astroFiles(join(root, 'src'))) {
    const source = readFileSync(file, 'utf8').replace(/^---[\s\S]*?---/, '');
    for (const [, value] of source.matchAll(/\b(?:title|aria-label|alt|placeholder)="([^"{}]*)"/g)) {
      if (/ellmos|\bocean\b|\bbach\b/i.test(value)) hits.push(`${file.slice(root.length)}: ${value.slice(0, 80)}`);
    }
  }
  assert.deepEqual(hits, []);
});

test('the markdown guard flags a visible old name (negative control)', () => {
  const sample = 'Ocean needs an adapter; `bach.db` and [x](docs/ocean.md) stay; mile200 (formerly BACH) is fine.';
  assert.equal(oldNamesIn('s', sample).length, 1);
  assert.equal(oldNamesIn('s', 'Only `bach.db` and ellmos.gui.page-reads.v1 here.').length, 0);
});
