// A language joins 201miles with one data file, src/i18n/pages/<code>.json. What it lacks appears in English.
import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import test from 'node:test';
import {packErrors, pageCopy, pairs} from '../scripts/page-copy.mjs';
import {patterns} from '../src/lib/workspace-copy-pages.mjs';
import {pageDate, pageLanguage, pair, plain, usePageCopy, workspaceCopy} from '../src/lib/workspace-copy.mjs';

function speak(t, lang, host = 'mile201') {
  const page = {lang, dir: lang === 'ar' ? 'rtl' : 'ltr', dataset: {workspaceHost: host}};
  globalThis.document = {documentElement: page};
  t.after(() => { delete globalThis.document; usePageCopy('', {}); });
  return page;
}

// One example for each pattern, in the same order.
const EXAMPLES = [
  ['3 Termine', '3 events'], ['4 Nachrichten', '4 messages'], ['Nächste Fälligkeit: 2026-12-24', 'Next due: 2026-12-24'], ['Kalender-Export (PDF) erstellt.', 'Calendar export (PDF) created.'],
  ['Kalender-Export fehlgeschlagen (HTTP 503).', 'The calendar export failed (HTTP 503).'], ['Termine konnten nicht geladen werden (HTTP 503).', 'Could not load events (HTTP 503).'],
  ['Termin konnte nicht gespeichert werden (HTTP 422).', 'Could not save the event (HTTP 422).'], ['Termin konnte nicht gelöscht werden (HTTP 404).', 'Could not delete the event (HTTP 404).'],
  ['Status konnte nicht geändert werden (HTTP 404).', 'Could not update the status (HTTP 404).'],
  ['Das hat nicht geklappt (HTTP 422).', 'That did not work (HTTP 422).'],
  ['Seite 2', 'Page 2'], ['Aufgabe #7', 'Task #7'], ['Läufe zu Aufgabe 7', 'Runs for task 7'], ['Versuch 2', 'Attempt 2'],
  ['3 Antworten', '3 replies'], ['5 Aufgaben geladen.', '5 tasks loaded.'], ['2 von 5 Aufgaben auf dieser Seite', '2 of 5 tasks on this page'],
  ['5 Aufgaben auf dieser Seite', '5 tasks on this page'], ['4 Systemplätze', '4 system slots'], ['3 Zeitpläne', '3 schedules'], ['3 Module', '3 modules'],
  ['1 von 1 Modul', '1 of 1 module'], ['3 von 12 Module', '3 of 12 modules'], ['1–18 von 70', '1–18 of 70'],
  ['1 Einträge', '1 entry'], ['4 Einträge', '4 entries'], ['1 Einträge · 2 archiviert', '1 entry · 2 archived'], ['4 Einträge · 2 archiviert', '4 entries · 2 archived'],
  ['Notizen werden übernommen – noch im Denkarium. Neue Einträge werden mit übernommen.', 'Your earlier notes are being moved. New entries are moved as well.'],
  ['Notizen werden übernommen – noch im Denkarium (8 Einträge). Neue Einträge werden mit übernommen.', 'Your earlier notes are being moved (8 entries). New entries are moved as well.'],
  ['8 Einträge liegen noch im Denkarium und werden mit dem nächsten Migrationslauf übernommen.', '8 earlier entries will be moved with the next run.'],
  ['Notizen nicht verfügbar (HTTP 503: ohne Begründung).', 'Notes are not available (HTTP 503: no reason given).'],
  ['Notizen nicht verfügbar (HTTP 503: down).', 'Notes are not available (HTTP 503: down).'],
  ['Täglich um 07:30 Uhr (Asia/Tokyo)', 'Daily at 07:30 (Asia/Tokyo)'], ['Mo, Fr um 08:00 Uhr', 'Mon, Fri at 08:00'],
  ['Alle 1,5 Stunden', 'Every 1.5 hours'], ['Alle 1.440 Minuten', 'Every 1,440 minutes'],
  ['Einmalig am 24.12.2026, 18:00 Uhr', 'Once on 24 Dec 2026, 18:00'], ['24.12.2026, 18:00 Uhr', '24 Dec 2026, 18:00'],
  ['Version 3', 'Version 3'], ['Zeitzone: Asia/Tokyo', 'Time zone: Asia/Tokyo'], ['3 von 12 Rollen angezeigt', 'Showing 3 of 12 roles'],
  ['Rollenkatalog nicht bestätigt (HTTP 503).', 'Role catalog not confirmed (HTTP 503).'], ['Versionsdaten nicht verfügbar (HTTP 503).', 'Version data not available (HTTP 503).'],
  ['Aktuelle Vorlage: Version 3. Wiederherstellen erstellt eine neue Version und lässt bestehende Agenten unverändert.',
    'Current role: version 3. Restoring creates a new version and leaves existing agents unchanged.'],
  ['Vorlage als neue Version 4 wiederhergestellt. Bestehende Agenten bleiben unverändert.', 'Role restored as new version 4. Existing agents stay unchanged.'],
  ['Rolle gespeichert · Version 2', 'Role saved · version 2'], ['Antwort nicht lesbar (HTTP 502)', 'The answer could not be read (HTTP 502).'],
];

test('each sentence pattern has its example, and none hides another', () => {
  assert.equal(EXAMPLES.length, patterns.length);
  EXAMPLES.forEach(([german, english], at) => {
    assert.equal(patterns.findIndex(([known]) => known.test(german)), at, german);
    assert.equal(workspaceCopy(german, true), english);
  });
});

test('a language file gives its own texts, and single gaps appear in English', t => {
  const page = speak(t, 'fr');
  const de = 'Einmalig am 24.12.2026, 18:00 Uhr', source = text => patterns.find(([known]) => known.test(text))[0].source;
  assert.equal(workspaceCopy('Neue Aufgabe'), 'New task');
  assert.equal(pageDate(new Date('2026-12-24T18:00:00Z'), 'UTC'), '24 Dec 2026, 18:00');
  const before = pageLanguage();
  usePageCopy('fr', {texts: {'Neue Aufgabe': 'Nouvelle tâche', Mo: 'lun.', 'Dein Entwurf ist erhalten.': 'Votre brouillon est conservé.', '{0} ist pausiert.': '{0} est en pause.'},
    patterns: {[source(de)]: 'Une fois, le $<date>', [source('Mo, Fr um 08:00 Uhr')]: '$<days> à $2$3', [source('Alle 1.440 Minuten')]: 'Toutes les $<amount> minutes'}});
  assert.notEqual(pageLanguage(), before);
  assert.equal(workspaceCopy('Neue Aufgabe'), 'Nouvelle tâche');
  assert.equal(workspaceCopy('Notizen'), 'Notes');
  assert.equal(workspaceCopy('Seite 2'), 'Page 2');
  assert.equal(workspaceCopy(de), 'Une fois, le ' + new Date(Date.UTC(2026, 11, 24, 18)).toLocaleString('fr', {dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC'}));
  assert.equal(workspaceCopy('Mo, Fr um 08:00 Uhr'), 'lun., Fri à 08:00');
  assert.equal(workspaceCopy('Alle 1.440 Minuten'), 'Toutes les ' + (1440).toLocaleString('fr') + ' minutes');
  assert.equal(pair('{0} ist pausiert.', '{0} is paused.', undefined, 'Plan {0}'), 'Plan {0} est en pause.');
  assert.equal(pair('{0} läuft wieder.', '{0} is running again.', undefined, 'Plan'), 'Plan is running again.');
  // Another language never sees these texts, and shared hosts keep their wording.
  page.lang = 'es';
  assert.equal(workspaceCopy('Neue Aufgabe'), 'New task');
  Object.assign(page, {lang: 'fr', dataset: {workspaceHost: 'shared'}});
  assert.equal(workspaceCopy('Neue Aufgabe'), 'Neue Aufgabe');
});

test('English inside a right-to-left page keeps its own direction', t => {
  speak(t, 'ar');
  usePageCopy('ar', {texts: {Notizen: 'ملاحظات'}});
  assert.equal(workspaceCopy('5 Aufgaben auf dieser Seite'), '\u20665 tasks on this page\u2069');
  assert.equal(workspaceCopy('Notizen'), 'ملاحظات');
  assert.equal(pair('{0} läuft wieder.', '{0} is running again.', undefined, 'خطة'), '\u2066خطة is running again.\u2069');
  assert.equal(plain(workspaceCopy('Neue Aufgabe')), 'New task');
});

test('the list for translators holds every text, and each language file fits it', () => {
  const all = pageCopy();
  assert.deepEqual(all.unread, [], 'pair() needs two plain strings');
  assert.ok(all.texts['{0} arbeitet gerade.'] && all.texts['Neue Aufgabe']);
  assert.equal(pairs("local(name, 'x')").texts.length, 0);
  assert.deepEqual(pairs("pair('a' +\n  'b', \"c\", en)"), {calls: 1, texts: [['ab', 'c']]});
  const [sentence] = Object.keys(all.patterns);
  assert.deepEqual(packErrors({texts: {'Neue Aufgabe': 'x', '{0} arbeitet gerade.': '{0}'}, patterns: {[sentence]: '$1'}}, all), []);
  assert.equal(packErrors({text: {}, texts: {Unbekanntes: 'x', 'Neue Aufgabe': ' ', '{0} arbeitet gerade.': 'x'}, patterns: {[sentence]: 'x'}}, all).length, 5);
  for (const text of ['<img src=x>', 'a" onfocus=x']) {
    assert.deepEqual(packErrors({texts: {'Neue Aufgabe': text}}, all), ['markup: Neue Aufgabe']);
  }
  const dated = Object.keys(all.patterns).find(key => all.patterns[key].includes('$<date>'));
  assert.deepEqual(packErrors({patterns: {[dated]: all.patterns[dated]}}, all), []);
  const folder = new URL('../src/i18n/pages/', import.meta.url);
  const codes = JSON.parse(readFileSync(new URL('../src/i18n/world.json', import.meta.url))).supported_locales.map(({code}) => code);
  for (const name of existsSync(folder) ? readdirSync(folder) : []) {
    assert.ok(codes.includes(name.replace(/\.json$/, '')), name);
    assert.deepEqual(packErrors(JSON.parse(readFileSync(new URL(name, folder), 'utf8')), all), [], name);
  }
});
