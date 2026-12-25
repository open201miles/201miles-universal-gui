import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {appendCopy, refreshWorkspaceCopy, taskPriorityLabel, workspaceCopy, writeCopy} from '../src/lib/workspace-copy.mjs';
import {mountAiReport} from '../src/lib/ai-report.mjs';
import {backendPillModel} from '../src/lib/header-status.mjs';
import {describeChatProvider} from '../src/lib/chat-provider.mjs';
import {mile201TaskErrorMessage, mile201TaskStatuses} from '../src/lib/mile201-tasks.mjs';
import {mile201ChatMessage} from '../src/lib/mile201-chat.mjs';
import {workspaceLinks, workspacePreset} from '../src/lib/workspace-navigation.mjs';

function fixture(t) {
  const elements = [];
  const page = {lang: 'de', dataset: {workspaceHost: 'mile201'}};
  const doc = {documentElement: page, title: 'Aufgaben | Fixture', location: {pathname: '/tasks'},
    querySelectorAll: selector => elements.filter(el => el.hasAttribute(selector.slice(1, -1)))};
  globalThis.document = doc;
  t.after(() => { delete globalThis.document; });
  function element(text = '', attrs = {}) {
    const node = {
      hasAttribute: key => Object.hasOwn(attrs, key),
      getAttribute: key => attrs[key],
      setAttribute: (key, value) => { attrs[key] = value; },
      get firstChild() { return this.childNodes[0]; },
      set textContent(value) { this.childNodes = value ? [{nodeType: 3, data: value}] : []; },
      get textContent() { return this.childNodes.map(child => child.data ?? '').join(''); },
    };
    node.textContent = text;
    elements.push(node);
    return node;
  }
  return {element, doc, switchTo(lang, host = 'mile201') {
    page.lang = lang;
    page.dataset.workspaceHost = host;
    refreshWorkspaceCopy(doc);
  }};
}

test('native navigation uses the configured destinations with English labels, including nested links', () => {
  const config = JSON.parse(readFileSync(new URL('../src/config/nav_config.json', import.meta.url)));
  const menu = workspaceLinks(workspacePreset(config, config.default_preset, 'mile201'));
  assert.deepEqual(menu.map(item => workspaceCopy(item.label, true)),
    ['Home', 'Chat', 'Tasks', 'Notes', 'Calendar & routines', 'Agents', 'History', 'Settings', 'Customize menu', 'Modules', 'Help']);
  for (const item of menu) {
    assert.equal(workspaceCopy(item.label, false), item.label);
    if (item.description) assert.notEqual(workspaceCopy(item.description, true), item.description);
  }
});

test('native page title, open mobile drawer and input hints follow host and language without replacing controls', t => {
  const {element, doc, switchTo} = fixture(t);
  const control = element(' Neue Aufgabe ', {'data-workspace-copy': '', placeholder: 'Nicht zugewiesen'});
  const icon = {nodeType: 1};
  control.childNodes.unshift(icon);
  const drawer = element('', {'data-workspace-copy': '', 'aria-label': 'Navigation öffnen', 'aria-expanded': 'true'});
  drawer.id = 'nav-toggle';
  switchTo('en', 'unknown');
  assert.equal(control.textContent, ' Neue Aufgabe ');
  switchTo('en');
  assert.equal(doc.title, 'Tasks | Fixture');
  assert.equal(drawer.getAttribute('aria-label'), 'Close navigation');
  assert.equal(control.getAttribute('placeholder'), 'Unassigned');
  assert.equal(control.textContent, ' New task ');
  assert.equal(control.firstChild, icon);
  switchTo('de');
  assert.equal(doc.title, 'Aufgaben | Fixture');
  assert.equal(drawer.getAttribute('aria-label'), 'Navigation schließen');
  assert.equal(control.getAttribute('placeholder'), 'Nicht zugewiesen');
  switchTo('en', 'shared');
  assert.equal(control.textContent, ' Neue Aufgabe ');
  switchTo('fr', 'shared');
  assert.equal(control.textContent, ' Neue Aufgabe ');
  // Page texts exist in German and English. Every other language gets the English ones.
  for (const code of ['es', 'fr', 'pt', 'zh', 'ja', 'ru', 'ar', 'hi']) {
    switchTo('de');
    assert.equal(control.textContent, ' Neue Aufgabe ');
    switchTo(code);
    assert.equal(control.textContent, ' New task ', code);
    assert.equal(doc.title, 'Tasks | Fixture', code);
    assert.equal(drawer.getAttribute('aria-label'), 'Close navigation', code);
  }
});

test('task states, assignment, completion and empty pages switch without changing saved values', t => {
  const {element, switchTo} = fixture(t);
  const labels = Object.values(mile201TaskStatuses).map(({label}) => {
    const node = element();
    writeCopy(node, label);
    return node;
  });
  const priority = element();
  writeCopy(priority, taskPriorityLabel('Hoch'));
  switchTo('en');
  assert.deepEqual(labels.map(node => node.textContent), ['Open', 'In progress', 'Blocked', 'In review', 'Done', 'Cancelled']);
  assert.equal(priority.textContent, 'Priority high');
  assert.equal(workspaceCopy('Aufgabe #25'), 'Task #25');
  assert.equal(workspaceCopy('Zuständigkeit'), 'Assignee');
  assert.equal(workspaceCopy('Abschließen'), 'Mark as done');
  assert.equal(workspaceCopy('Keine offenen Aufgaben vorhanden.'), 'No open tasks.');
  assert.equal(workspaceCopy('2 von 3 Aufgaben auf dieser Seite'), '2 of 3 tasks on this page');
  assert.match(workspaceCopy(mile201TaskErrorMessage({status: 409}, 'update')), /discard your draft/);
  switchTo('de');
  assert.equal(labels[4].textContent, 'Erledigt');
  assert.equal(priority.textContent, 'Priorität hoch');
  assert.equal(workspaceCopy('Zuständigkeit'), 'Zuständigkeit');
});

test('conversation titles, model names, user drafts and answers identical to UI labels stay verbatim', t => {
  const {element, switchTo} = fixture(t);
  const title = element();
  writeCopy(title, 'Worum geht es?');
  const model = element();
  const state = {selected: {backend: 'ollama', model: 'Aufgaben'}, available: true, editable: true, backends: []};
  writeCopy(model, en => describeChatProvider(state, en));
  const answer = element('Abschließen');
  const draft = element('Neue Aufgabe');
  switchTo('en');
  assert.equal(title.textContent, 'What would you like to discuss?');
  title.textContent = 'Aufgaben';
  assert.equal(model.textContent, 'Ollama · Aufgaben is ready.');
  assert.equal(workspaceCopy(mile201ChatMessage({status: 401})), 'Check your device sign-in.');
  assert.equal(workspaceCopy('Keine gespeicherten Chats gefunden.'), 'No saved chats found.');
  switchTo('de');
  assert.equal(model.textContent, 'Ollama · Aufgaben ist bereit.');
  switchTo('en');
  assert.deepEqual([title, answer, draft].map(node => node.textContent), ['Aufgaben', 'Abschließen', 'Neue Aufgabe']);
});

test('translate only trusted status labels, even when data contains label-like words', () => {
  const instance = 'Aufgaben · geprüft Modell';
  const model = backendPillModel({mode: 'local', instance_label: instance, observed_at: '12:00',
    connection_verified: true, instance_verified: true, schema_verified: true, adapter_binding_verified: true});
  assert.equal(model.englishTitle, instance + ' · checked 12:00');
  const raw = 'Unknown error detail. Dein Entwurf ist erhalten.';
  assert.equal(workspaceCopy(raw, true), raw);
  assert.equal(workspaceCopy('Das Senden konnte nicht bestätigt werden. Dein Entwurf ist erhalten.', true),
    'Delivery could not be confirmed. Your draft has been kept.');
  assert.equal(workspaceCopy(mile201ChatMessage({status: 401, detail: 'Aufgabe #25'}), true),
    'Check your device sign-in.');
});

test('reports localize only the instructions and a fresh template, keeping edits and responses verbatim', async t => {
  const {element, switchTo} = fixture(t);
  const oldNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const copied = [];
  Object.defineProperty(globalThis, 'navigator', {configurable: true, value: {
    clipboard: {writeText(value) { copied.push(value); }},
  }});
  t.after(() => {
    if (oldNavigator) Object.defineProperty(globalThis, 'navigator', oldNavigator);
    else delete globalThis.navigator;
  });
  const status = element();
  const text = {setSelectionRange(start) { this.position = start; }, select() { this.selected = true; }};
  const copy = {addEventListener(_, handler) { this.click = handler; }};
  const controls = {'[data-report-text]': text, '[data-report-status]': status, '[data-report-copy]': copy};
  const open = mountAiReport({querySelector: key => controls[key], showModal() {}});
  const answer = 'Aufgaben\nKopiert.';
  switchTo('en');
  open(answer);
  assert.equal(text.value, 'Report an AI response in mile201\n\nWhat was inappropriate?\n\n\nModel response:\n' + answer);
  assert.equal(text.position, text.value.indexOf('\n\nModel response:'));
  text.value = 'Edited draft\n' + answer;
  switchTo('de');
  assert.equal(text.value, 'Edited draft\n' + answer);
  assert.deepEqual(copied, []);
  await copy.click();
  assert.deepEqual(copied, [text.value]);
  assert.equal(status.textContent, 'Kopiert.');
  switchTo('en');
  assert.equal(status.textContent, 'Copied.');
  navigator.clipboard.writeText = () => { throw Error('unavailable'); };
  await copy.click();
  assert.ok(text.selected);
  assert.equal(status.textContent, 'The text is selected. Press Ctrl+C to copy it.');
  switchTo('en', 'shared');
  open(answer);
  assert.equal(text.value, 'Meldung zu einer KI-Antwort in mile201\n\nWas ist daran unpassend?\n\n\nAntwort des Modells:\n' + answer);
});

test('shipped text needs no marks, and what a person wrote later is never translated', t => {
  const {element, switchTo} = fixture(t);
  const shipped = element(' Neue\n Rolle '), name = element('Module'), input = element('', {placeholder: 'Rolle oder Modul suchen'});
  globalThis.pageCopy = [[shipped.firstChild, ' Neue\n Rolle '], [name.firstChild, 'Module'], [input, 'Rolle oder Modul suchen', 'placeholder']];
  t.after(() => { delete globalThis.pageCopy; });
  name.textContent = 'Rolle';  // Somebody called a role "Rolle".
  switchTo('en');
  assert.equal(shipped.textContent, ' New role ');
  assert.equal(name.textContent, 'Rolle');
  assert.equal(input.getAttribute('placeholder'), 'Search roles or modules');
  switchTo('de');
  assert.equal(shipped.textContent, ' Neue\n Rolle ');
  assert.equal(input.getAttribute('placeholder'), 'Rolle oder Modul suchen');
});

test('sentences with a time, a number or a name follow the language', t => {
  const {element, switchTo} = fixture(t);
  const button = element(), status = element();
  button.append = text => { button.childNodes = [...button.childNodes, {nodeType: 3, data: text}]; };
  Object.defineProperty(button, 'lastChild', {get: () => button.childNodes.at(-1)});
  appendCopy(button, 'Starten', ' ');
  writeCopy(status, en => 'Bereit' + (en ? ' is working right now.' : ' arbeitet gerade.'));
  switchTo('en');
  assert.equal(button.textContent, ' Start');
  assert.equal(status.textContent, 'Bereit is working right now.');
  for (const [de, en] of [['Täglich um 07:30 Uhr', 'Daily at 07:30'], ['Mo, Fr um 08:00 Uhr', 'Mon, Fri at 08:00'],
    ['Alle 1.440 Minuten', 'Every 1,440 minutes'], ['Einmalig am 24.12.2026, 18:00 Uhr', 'Once on 24 Dec 2026, 18:00'],
    ['1 Einträge · 2 archiviert', '1 entry · 2 archived'], ['3 von 12 Module', '3 of 12 modules'], ['1 von 1 Modul', '1 of 1 module'],
    ['Aufgabe 7', 'Task 7'], ['Notizen nicht verfügbar (HTTP 503: ohne Begründung).', 'Notes are not available (HTTP 503: no reason given).']]) {
    assert.equal(workspaceCopy(de, true), en);
    assert.equal(workspaceCopy(de, false), de);
  }
});

test('the language pack covers the whole menu and holds no unknown or empty text', () => {
  const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
  const {translations} = read('../src/i18n/world.json'), config = read('../src/config/nav_config.json');
  for (const {id} of workspaceLinks(workspacePreset(config, config.default_preset, 'mile201'))) {
    for (const code of Object.keys(translations)) assert.ok(translations[code]['nav.' + id], code + ' ' + id);
  }
  for (const [code, texts] of Object.entries(translations)) for (const [key, text] of Object.entries(texts)) {
    assert.ok(Object.hasOwn(translations.en, key) && text.trim(), code + ' ' + key);
  }
});
