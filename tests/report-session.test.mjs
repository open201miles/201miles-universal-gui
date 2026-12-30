import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import {
  PRIVACY_REASONS, buildPrompt, createProfile, generateReport, importFolder, loadReadiness, profileBody, promptBody,
  reasonView, reportWarnings, startSession,
} from '../src/lib/report-session.mjs';
import {DOMAIN_WORKBENCH_ROUTES, domainWorkbenchRoute} from '../src/lib/domain-routes.mjs';

const root = process.cwd();
const read = path => readFileSync(join(root, path), 'utf8');

test('file notices group the two kinds of feedback without rewriting a file name or reason', () => {
  const skipped = 'Nicht berücksichtigt: Schule (2).eml (E-Mail mit Anhang)';
  const review = 'Aus Post.eml wurde 1 eingebettetes Bild entfernt.';
  const mixed = reportWarnings([skipped, 'Bitte prüfen: ' + review, 'Datei Bitte prüfen: Blatt.pdf (leer)']);
  assert.deepEqual(mixed, {complete: true, skipped: [skipped, 'Datei Bitte prüfen: Blatt.pdf (leer)'], review: [review]});
  assert.deepEqual(reportWarnings([]), {complete: true, skipped: [], review: []});
  for (const missing of [undefined, null, {}, 'Text', [''], ['Bitte prüfen: '], [false]])
    assert.deepEqual(reportWarnings(missing), {complete: false, skipped: [], review: []});
  assert.deepEqual(reportWarnings([null, '  ' + skipped, {}, ' Bitte prüfen:  ' + review]),
    {complete: false, skipped: [skipped], review: [review]});
});

function stubFetch(handler) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    calls.push({url: String(url), method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null});
    return handler(String(url), options);
  };
  return {calls, restore: () => { globalThis.fetch = original; }};
}
const json = (status, data) => ({ok: status < 400, status, json: async () => data});

// Antworten wie BACH /api/report/session/... (T-20261107-347299705): Meldung und Code ohne Werte des Falls.
const BLOCKS = {
  ner_unavailable: 'Cloud-Modus verweigert: Namenserkennung unvollstaendig (spaCy ist nicht installiert). spaCy mit de_core_news_lg und en_core_web_lg installieren oder Modus \'lokal\' nutzen. Es wurde nichts gesendet.',
  document_scan_missing: 'Datenschutz-Sperre: Die Akte wurde nicht auf Namen Dritter, Telefonnummern, Mail-Adressen und Adressen gescannt. Profil nach dem Import der Akte anlegen. Es wurde nichts gesendet.',
  profile_missing: 'Datenschutz-Sperre: Fuer diesen Fall gibt es kein Pseudonymisierungsprofil. Zuerst das Profil anlegen. Es wurde nichts gesendet.',
  identity_terms_in_prompt: 'Datenschutz-Sperre: 2 Kennung(en) des Falls stuenden noch im Cloud-Prompt (z. B. andere Schreibweise oder unerkannte Mail-Adresse). Es wurde nichts gesendet. Begriffsliste ergaenzen oder Modus \'lokal\' nutzen.',
  birth_date_invalid: 'Datenschutz-Sperre: Das Geburtsdatum fehlt oder ist nicht lesbar (z. B. TT.MM.JJJJ). Ohne es bliebe das echte Datum der Akte im Cloud-Prompt stehen. Geburtsdatum angeben oder Modus \'lokal\' nutzen. Es wurde nichts gesendet.',
};
const block = code => ({success: false, privacy_block: true, error_code: code, error: BLOCKS[code]});

test('every backend block code has a plain-language reason, a next step and says nothing was sent', () => {
  for (const code of Object.keys(BLOCKS)) {
    const view = reasonView(block(code));
    assert.equal(view.blocked, true, code);
    assert.equal(view.code, code);
    assert.equal(view.title, PRIVACY_REASONS[code].title);
    assert.ok(view.text.length > 20 && view.next.length > 10, code);
    assert.match(view.text + ' ' + view.next, /nichts gesendet|nicht gesendet/i, code);
  }
  assert.match(reasonView(block('ner_unavailable')).next, /spaCy/);
  assert.match(reasonView(block('ner_unavailable')).next, /Falls du einen Förderplaner für die lokale Erstellung eingerichtet hast/);
  assert.match(reasonView(block('identity_terms_in_prompt')).next, /Begriffsliste/);
  assert.match(reasonView(block('identity_terms_in_prompt')).next, /eingerichteten Förderplaner voraus/);
});

test('an unknown block code still shows as a privacy block with the server message and the code', () => {
  const view = reasonView({success: false, privacy_block: true, error_code: 'future_code', error: 'Datenschutz-Sperre: neu.'});
  assert.equal(view.blocked, true);
  assert.equal(view.code, 'future_code');
  assert.match(view.text, /Datenschutz-Sperre: neu\./);
});

test('ordinary failures are not shown as privacy blocks and success has no reason', () => {
  assert.equal(reasonView({success: true, prompt: 'x'}), null);
  const view = reasonView({success: false, error: 'Session nicht gefunden'});
  assert.equal(view.blocked, false);
  assert.match(view.text, /Session nicht gefunden/);
  assert.equal(reasonView({success: false}).blocked, false);
  assert.match(reasonView({success: false}).text, /keinen Grund/);
});

test('profileBody reads one entry per line, never splits names at commas, and needs a name', () => {
  assert.deepEqual(profileBody({
    clientName: ' Leonhardt, Jonas ', geburtsdatum: ' 14.05.2017 ', parents: 'Sabine Leonhardt\n\n Markus Leonhardt ',
    address: ' Musterstraße 1, 12345 Musterstadt ', terms: 'Musterstraße\r\nFrau Dr. Muster',
  }), {
    client_name: 'Leonhardt, Jonas', geburtsdatum: '14.05.2017', parent_names: ['Sabine Leonhardt', 'Markus Leonhardt'],
    client_address: 'Musterstraße 1, 12345 Musterstadt', additional_terms: ['Musterstraße', 'Frau Dr. Muster'],
  });
  assert.throws(() => profileBody({clientName: '  ', geburtsdatum: '14.05.2017'}), /Name/);
  const minimal = profileBody({clientName: 'Max Probe', geburtsdatum: '3.7.2014'});
  assert.equal(minimal.geburtsdatum, '3.7.2014');
  assert.deepEqual(minimal.additional_terms, []);
});

// bach#683 R7-F1: ohne Geburtsdatum nahm BACH früher 01.01.2010, das echte Datum blieb im Cloud-Prompt.
test('profileBody needs a real birth date as TT.MM.JJJJ and never sends a default', () => {
  for (const geburtsdatum of [undefined, '', '   ', 'unbekannt', '2014-07-03', '3.7.14', '31.02.2014', '00.07.2014', '03.13.2014'])
    assert.throws(() => profileBody({clientName: 'Max Probe', geburtsdatum}), /Geburtsdatum/, String(geburtsdatum));
  assert.equal(profileBody({clientName: 'Max Probe', geburtsdatum: ' 29.02.2016 '}).geburtsdatum, '29.02.2016');
  assert.throws(() => profileBody({clientName: 'Max Probe', geburtsdatum: '29.02.2015'}), /Geburtsdatum/);
});

test('a missing birth date sends no profile request', async () => {
  const stub = stubFetch(() => json(200, {success: true}));
  try { await assert.rejects(createProfile('WF_1', {clientName: 'Max Probe'}), /Geburtsdatum/); } finally { stub.restore(); }
  assert.deepEqual(stub.calls, []);
});

test('birth_date_invalid is explained with its next step', () => {
  const view = reasonView(block('birth_date_invalid'));
  assert.match(view.title, /Geburtsdatum/);
  assert.match(view.next, /TT\.MM\.JJJJ/);
});

test('document_scan_missing also names a later import as cause', () => {
  assert.match(reasonView(block('document_scan_missing')).text, /später|danach/);
});

test('promptBody keeps period, knowledge-base switch and instructions', () => {
  assert.deepEqual(promptBody({period: ' 01.01.2025 - 31.12.2025 ', knowledgeBase: false, instructions: ' kurz '}),
    {berichtszeitraum: '01.01.2025 - 31.12.2025', include_wissensdatenbank: false, custom_instructions: 'kurz'});
  assert.equal(promptBody({}).include_wissensdatenbank, true);
});

test('the client posts each step to the session routes and returns the block instead of throwing', async () => {
  const stub = stubFetch(url => json(200, url.endsWith('/prompt') ? block('profile_missing') : {success: true, session_id: 'WF_1'}));
  try {
    assert.equal((await startSession()).session_id, 'WF_1');
    await importFolder('WF 1', 'user/akte');
    await createProfile('WF 1', {clientName: 'Max Probe', geburtsdatum: '03.07.2014'});
    const blocked = await buildPrompt('WF 1', {});
    assert.equal(reasonView(blocked).code, 'profile_missing');
    await generateReport('WF 1', '{"stammdaten":{}}');
  } finally { stub.restore(); }
  assert.deepEqual(stub.calls.map(c => [c.method, c.url]), [
    ['POST', '/api/report/session/start'],
    ['POST', '/api/report/session/WF%201/import'],
    ['POST', '/api/report/session/WF%201/profile'],
    ['POST', '/api/report/session/WF%201/prompt'],
    ['POST', '/api/report/session/WF%201/generate'],
  ]);
  assert.deepEqual(stub.calls[1].body, {folder: 'user/akte'});
  assert.deepEqual(stub.calls[4].body, {llm_response: '{"stammdaten":{}}', auto_deanonymize: true});
});

test('network and HTTP errors are reported honestly', async () => {
  const down = stubFetch(() => { throw new TypeError('network'); });
  try { await assert.rejects(startSession(), /nicht erreichbar/); } finally { down.restore(); }
  const bad = stubFetch(() => json(401, {detail: 'Unauthorized'}));
  try { await assert.rejects(startSession(), /401.*Unauthorized/); } finally { bad.restore(); }
});

test('the Förderplaner page shows the reason as text, keeps the prompt hidden on a block and is linked from /inbox', () => {
  const page = read('src/pages/foerderplaner.astro');
  const script = read('src/scripts/foerderplaner-page.mjs');
  assert.match(page, /import '\.\.\/scripts\/foerderplaner-page\.mjs'/);
  for (const id of ['report-reason', 'report-reason-title', 'report-reason-text', 'report-reason-next', 'report-prompt'])
    assert.match(page, new RegExp(`id="${id}"`), id);
  assert.match(page, /role="alert"/);
  assert.match(script, /reasonView\(/);
  assert.doesNotMatch(script, /innerHTML/);
  assert.match(script, /textContent = view\.title/);
  assert.match(script, /hidePrompt\(\)/);
  assert.match(read('src/pages/inbox.astro'), /href="\/foerderplaner"/);
});

test('readiness: cloud only when BACH says ready, otherwise the reason; an unreadable answer counts as not ready', async () => {
  const blocked = stubFetch(() => json(200, {success: true, cloud_ready: false, error_code: 'ner_unavailable', error: BLOCKS.ner_unavailable}));
  try {
    const state = await loadReadiness();
    assert.equal(state.cloudReady, false);
    assert.equal(state.reason.code, 'ner_unavailable');
    assert.equal(state.reason.title, PRIVACY_REASONS.ner_unavailable.title);
    assert.deepEqual(blocked.calls.map(c => [c.method, c.url]), [['GET', '/api/report/readiness']]);
  } finally { blocked.restore(); }
  const ready = stubFetch(() => json(200, {success: true, cloud_ready: true, error_code: null, error: null}));
  try { assert.deepEqual(await loadReadiness(), {cloudReady: true, reason: null}); } finally { ready.restore(); }
  for (const answer of [() => json(404, {detail: 'Not Found'}), () => { throw new TypeError('network'); }, () => json(200, {success: false})]) {
    const stub = stubFetch(answer);
    try {
      const state = await loadReadiness();
      assert.equal(state.cloudReady, false);
      assert.equal(state.reason.blocked, true);
      assert.equal(state.reason.code, 'readiness_unknown');
      assert.match(state.reason.next, /brauchst du einen dafür eingerichteten Förderplaner/);
      assert.deepEqual(stub.calls.map(c => [c.method, c.url]), [['GET', '/api/report/readiness']]);
    } finally { stub.restore(); }
  }
});

test('the page shows both modes and keeps the cloud steps disabled until readiness allows them', () => {
  const page = read('src/pages/foerderplaner.astro');
  const script = read('src/scripts/foerderplaner-page.mjs');
  for (const id of ['report-mode-cloud', 'report-mode-cloud-state', 'report-mode-local'])
    assert.match(page, new RegExp(`id="${id}"`), id);
  assert.match(page, /Modus lokal/);
  assert.match(page, /Modus Cloud/);
  const legacyHelp = page.match(/<details id="report-local-legacy-help"([^>]*)>([\s\S]*?)<\/details>/);
  assert.ok(legacyHelp);
  assert.doesNotMatch(legacyHelp[1], /\bopen\b/);
  assert.match(legacyHelp[2], /mile200-Installation mit eingerichteter Förderbericht-Pipeline und lokalem Modell/);
  assert.match(legacyHelp[2], /<code>bach bericht pipeline --modus lokal<\/code>/);
  assert.doesNotMatch(page.replace(legacyHelp[0], ''), /bach bericht pipeline/);
  assert.match(page, /Wenn dein Förderplaner für die lokale Erstellung eingerichtet ist/);
  assert.match(script, /loadReadiness\(\{signal: reportCase\.controller\.signal\}\)/);
  assert.match(script, /reportCase\.ready = state\.cloudReady/);
  assert.match(script, /disabled = !activeCase\.ready \|\| activeCase\.busy/);
  assert.match(page, /<fieldset id="report-cloud-steps" disabled/);
  assert.doesNotMatch(page + script, /#[0-9a-f]{3,6}\b|rgba?\(/i, 'nur Farb-Tokens (Kontrast in allen Themes)');
});

test('the Förderplaner domain card and its sidebar pin open the page', () => {
  assert.ok(DOMAIN_WORKBENCH_ROUTES.includes('/foerderplaner'));
  assert.equal(domainWorkbenchRoute('/foerderplaner'), '/foerderplaner');
  assert.doesNotMatch(read('src/lib/domain-routes.mjs'), /foerderplaner currently falls back/);
});

test('privacy blocks take precedence over success, session readiness and malformed flags', async () => {
  for (const flag of [true, 'true', 'false', 0, null]) {
    const data = {...block('identity_terms_in_prompt'), success: true, cloud_ready: true, privacy_block: flag};
    assert.equal(reasonView(data)?.blocked, true);
    const stub = stubFetch(() => json(200, data));
    try {
      const result = await loadReadiness();
      assert.equal(result.cloudReady, false);
      assert.equal(result.reason.blocked, true);
    } finally { stub.restore(); }
  }
  assert.equal(reasonView({success: true, privacy_block: false}), null);
  assert.equal(reasonView({success: true}), null);
});
