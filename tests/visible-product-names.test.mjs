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
