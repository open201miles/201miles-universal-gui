// Every text a page of 201miles shows must exist in English. A new German text without a translation fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {workspaceCopy} from '../src/lib/workspace-copy.mjs';
import {german, pageTexts} from './fixtures/page-text.mjs';
import {sharedDist} from './fixtures/shared-dist.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const world = Object.values(JSON.parse(readFileSync(join(root, 'src/i18n/world.json'))).translations.de);
const translated = text => !german(text) || workspaceCopy(text, true) !== text || world.includes(text);

// The parts of a page that 201miles never shows. Everything else counts as visible.
// The menu is built from the 201miles preset, see workspace-copy.test.mjs. The settings page shows its shared parts by script.
const SHELL = ['header-talk-radio-wrap', 'data-ui-preset'];
const PAGES = {
  index: ['workspace-agent-section'], chat: [], tasks: [], help: ['shared-help'], modules: ['module-shared-links', 'module-transfer-section'],
  notizen: [], 'user-inbox': [], 'agenten/running': [], routinen: ['data-routines', 'data-agent-triggers'],
  'agenten/blueprints': ['studio-prompt-agents', 'studio-teams', 'studio-library-panel', 'instance-editor', 'prompt-editor', 'team-editor'],
};
const outside = hidden => (tag, attributes) => [...SHELL, ...hidden].some(name => attributes.id === name || name in attributes)
  || 'data-i18n' in attributes || Object.keys(attributes).some(key => /^data-shared-/.test(key));

test('every German text on the pages of 201miles has an English translation', async () => {
  const dist = await sharedDist(root);
  const missing = {};
  for (const [page, hidden] of Object.entries(PAGES)) {
    const texts = pageTexts(readFileSync(join(dist, page + '.html'), 'utf8'), outside(hidden));
    assert.ok(texts.length > 5, page);
    const left = texts.filter(text => !translated(text));
    if (left.length) missing[page] = left;
  }
  assert.deepEqual(missing, {});
});

const SCRIPTS = ['components/Mile201Agents.astro', 'components/Mile201Schedules.astro', 'components/NativeAgentSlots.astro',
  'components/WorkspaceModules.astro', 'components/Mile201Tasks.astro', 'components/Mile201Runs.astro', 'lib/mile201-agents.mjs', 'lib/mile201-runs.mjs', 'lib/unconnected-pages.mjs', 'lib/mile201-schedules.mjs',
  'lib/mile201-tasks.mjs', 'lib/mile201-chat.mjs', 'lib/workspace-modules.mjs', 'lib/agent-triggers.mjs',
  'lib/blueprint-revisions.mjs', 'lib/role-socket-preview.mjs', 'scripts/notizen-page.mjs', 'lib/notes-client.mjs'];

// Texts these scripts hold for other hosts, or next to their own English version.
const ELSEWHERE = ['Keine Transferverträge gemeldet.', 'Keine Transferverträge passen zur Suche.', 'Transferverträge werden geladen …',
  'Dieser Host stellt keine Transferverträge bereit.', 'Transferverträge konnten nicht geladen werden.', 'Name, Modul-ID oder Paket',
  'Unbekannte Transferverträge', 'Transfervertrag ohne Modul oder Aufgaben-ID', 'Prüfabweichung', 'Ungültige Katalog-ID',
  'Ungültige Modulantwort', 'Ungültige Modulvorschau',
  'Übernehmen legt sie in den Notizen an; das ursprüngliche Datum wird nicht übernommen. Danach werden sie aus dem Browser entfernt.'];
const BILINGUAL = /\blocal\(|\ben\b|(?:workspace|page)English\(\)|\benglish\b/;

// ponytail: reads line by line, so pieces of a sentence are not checked. Those need a pattern and their own test.
function germanLiterals(source) {
  const script = source.includes('<script') ? [...source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(match => match[1]).join('\n') : source;
  return script.replace(/\/\*[\s\S]*?\*\//g, '').split('\n')
    .filter((line, at, all) => !/^\s*\/\//.test(line) && !BILINGUAL.test(line)
      && !(/^\s*[?:]/.test(line) && all.slice(Math.max(0, at - 2), at).some(before => BILINGUAL.test(before))))
    .flatMap(line => [...line.replace(/\s\/\/ .*$/, '').matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`/g)])
    .map(match => match[1] ?? match[2] ?? match[3])
    .filter(text => /^[A-ZÄÖÜ].*[^ (#]$/.test(text) && german(text) && !/[<>]|\$\{/.test(text));
}

test('every German text the scripts of these pages write has an English translation', () => {
  const missing = {};
  for (const file of SCRIPTS) {
    const left = germanLiterals(readFileSync(join(root, 'src', file), 'utf8'))
      .filter(text => !translated(text) && !ELSEWHERE.includes(text));
    if (left.length) missing[file] = left;
  }
  assert.deepEqual(missing, {});
});

test('the check reports a German text without a translation', () => {
  assert.equal(translated('Diese Aufgabe kennt noch niemand.'), false);
  assert.deepEqual(germanLiterals("status.textContent = 'Diese Aufgabe kennt noch niemand.';"), ['Diese Aufgabe kennt noch niemand.']);
  assert.deepEqual(pageTexts('<body><p title="Neue Aufgabe">Noch <b>nicht</b></p><p hidden data-x>Weg</p></body>', (tag, a) => 'data-x' in a),
    ['Neue Aufgabe', 'Noch', 'nicht']);
});
