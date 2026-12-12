import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {formatSkillOrigin} from '../src/lib/capability-board-ui.mjs';

const capabilityBoardAstro = readFileSync(new URL('../src/components/CapabilityBoard.astro', import.meta.url), 'utf8');
const skillsAstro = readFileSync(new URL('../src/pages/skills.astro', import.meta.url), 'utf8');
const helpAstro = readFileSync(new URL('../src/pages/help.astro', import.meta.url), 'utf8');
const capabilityBoardUiMjs = readFileSync(new URL('../src/lib/capability-board-ui.mjs', import.meta.url), 'utf8');

test('PB-25 Punkt (1): Skills-Bibliothek bereinigt - keine "BACH vanilla" Dummies & klare Herkunft', () => {
  // Keine veralteten BACH vanilla Platzhalter
  assert.equal(capabilityBoardAstro.includes('BACH vanilla'), false);
  assert.equal(skillsAstro.includes('BACH vanilla'), false);
  assert.equal(helpAstro.includes('BACH vanilla'), false);

  assert.match(capabilityBoardUiMjs, /Skill-Bibliothek konnte nicht geladen werden\./);
  assert.match(capabilityBoardUiMjs, /Die Skill-Bibliothek enthält keine Einträge\./);
  assert.match(capabilityBoardUiMjs, /Bestand unbekannt/);
});

test('Skills verwenden die vom Katalog gemeldete Herkunft', () => {
  assert.equal(formatSkillOrigin({source_kind: 'factory', origin: 'bach'}), 'Skill-Katalog');
  assert.equal(formatSkillOrigin({source_kind: 'local_override', source_path_relative: 'beispiel/SKILL.md'}),
    'Lokale Skill-Fassung');
  assert.equal(formatSkillOrigin({source_kind: 'ocean_workspace'}), 'mile201-Arbeitsbereich');
});

test('Exakte ältere Herkunftsangaben bleiben lesbar', () => {
  assert.equal(formatSkillOrigin({origin: 'mac-studio'}), 'Skill-Katalog');
  assert.equal(formatSkillOrigin({source: 'mac-studio/skills'}), 'Skill-Katalog');
  assert.equal(formatSkillOrigin({system: 'studio'}), 'Skill-Katalog');
  assert.equal(formatSkillOrigin({origin: 'bach'}), 'mile200');
  assert.equal(formatSkillOrigin({origin: ' ', source_system: ' BACH-CORE '}), 'mile200');
  assert.equal(formatSkillOrigin({origin: 'ocean'}), 'mile201 .SKILLS');
  assert.equal(formatSkillOrigin({path: '/example/OneDrive/.TOPICS/.AI/.SKILLS/skills/dev'}), 'mile201 .SKILLS');
  assert.equal(formatSkillOrigin({path: 'C:\\Users\\Example\\OneDrive\\.TOPICS\\.AI\\.SKILLS\\skills\\dev'}),
    'mile201 .SKILLS');
});

test('Teilwörter und beliebige Pfade gelten nicht als Herkunftsnachweis', () => {
  for (const item of [
    {},
    {origin: {name: 'private source'}},
    {source_kind: 'custom', source_path_relative: 'studio/SKILL.md'},
    {origin: 'macos'},
    {origin: 'studio-tools'},
    {source: '/some/mac-studio/skills'},
    {path: 'mac-studio/skills'},
    {path: '/example/studio/macros/SKILL.md'},
    {origin: '/example/private-host/SKILL.md'},
    {source_system: 'bachata'},
    {origin: 'oceanography'},
    {path: '/example/SomeTopics/.skills/SKILL.md'},
    {path: '/example/OneDrive/.TOPICS/.AI/.SKILLS-backup/SKILL.md'},
    {path: '/example/OneDrive/.TOPICS/.AI/.SKILLS/../archive/SKILL.md'},
  ]) {
    assert.equal(formatSkillOrigin(item), 'Herkunft unbekannt', JSON.stringify(item));
  }
});

test('PB-25 Punkt (4): Persona-Routing ersetzt veraltete statische Zuordnung', () => {
  // Tab und Panel für Persona-Routing vorhanden
  assert.match(capabilityBoardAstro, /data-skills-tab="persona-routing"/);
  assert.match(capabilityBoardAstro, /data-tab="persona-routing"/);
  assert.match(capabilityBoardAstro, /id="persona-routing-panel"/);

  // Verlinkung zur Agenten-Bibliothek
  assert.match(capabilityBoardAstro, /href="\/agenten\/blueprints"/);
  assert.match(capabilityBoardAstro, /Agenten-Bibliothek/);

  // Dynamisches Persona-Routing erklärt
  assert.match(capabilityBoardAstro, /Dynamisches Persona-Routing/);
  assert.match(capabilityBoardAstro, /dynamisch über <strong>Agenten-Profile und Personas<\/strong> geroutet/);

  // Altes Zuordnungs-Tab existiert nicht mehr
  assert.equal(capabilityBoardAstro.includes('data-skills-tab="zuordnung"'), false);
  assert.equal(capabilityBoardAstro.includes('id="tab-zuordnung"'), false);
});

test('PB-25 Punkt (10): Doku zum kognitiven System mit 5 Memory-Punkten & Memory-Karte', () => {
  assert.match(helpAstro, /id="kognitives-system-memory"/);
  assert.match(helpAstro, /data-help-cognitive-memory="true"/);
  assert.match(helpAstro, /data-section-role="documentation"/);

  // 5 Gedächtnisschichten
  assert.match(helpAstro, /Arbeitsgedächtnis/);
  assert.match(helpAstro, /Working Memory/);
  assert.match(helpAstro, /Episodisches Gedächtnis/);
  assert.match(helpAstro, /Session Snapshots/);
  assert.match(helpAstro, /Semantisches Gedächtnis/);
  assert.match(helpAstro, /Memory Facts/);
  assert.match(helpAstro, /Notiz- &amp; Ideenspeicher/);
  assert.match(helpAstro, /llm-note/);
  assert.match(helpAstro, /Konsolidierung/);
  assert.match(helpAstro, /Sleep \/ Gardener/);
  assert.match(helpAstro, /memoryhooker/);

  // Memory-Karte (Topologie)
  assert.match(helpAstro, /class="memory-map-table"/);
  assert.match(helpAstro, /data-memory-map="topology"/);
  assert.match(helpAstro, /Memory-Karte \(Gedächtnis-Topologie/);
});

test('PB-25 Punkt (11): Saubere Trennung zwischen Dokumentation und Interaktion', () => {
  // Interaktions-Leiste klar abgegrenzt
  assert.match(helpAstro, /data-section-role="interaction-links"/);
  assert.match(helpAstro, /class="help-interaction-bar card"/);
  assert.match(helpAstro, /Direkte System-Interaktion \(Operative Ansichten\)/);

  // Links zu den operativen Ansichten
  assert.match(helpAstro, /href="\/memory"/);
  assert.match(helpAstro, /href="\/skills#skill-keeper"/);
  assert.match(helpAstro, /href="\/skills"/);
  assert.match(helpAstro, /href="\/notizen"/);
  assert.match(helpAstro, /href="\/routinen"/);

  // Dokumentationsabschnitte tragen data-section-role="documentation"
  assert.match(helpAstro, /data-section-role="documentation"/);
});

test('PB-25 Punkt (12): Dokusystem und Hilfetexte sichtbar angebunden', () => {
  assert.match(helpAstro, /id="ocean-doc-system"/);
  assert.match(helpAstro, /data-help-ocean-docs="true"/);
  assert.match(helpAstro, /data-doc-keeper="true"/);
  assert.match(helpAstro, /data-help-projection="true"/);

  // Fachliche Beschreibung und veröffentlichter /api/help-Vertrag
  assert.match(helpAstro, /ellmos-doc-keeper/);
  assert.match(helpAstro, /Aufbereitung der Hilfetexte/);
  assert.doesNotMatch(helpAstro, /bach\.db|bach-composition-matrix\.v1\.json|sessions\.astro|help_projection|system\/docs\/help\/\*\.txt/);
  assert.match(helpAstro, /\/api\/help/);

  // Themen-Katalog
  assert.match(helpAstro, /class="doc-topic-catalog"/);
  assert.match(helpAstro, /<code>core<\/code>/);
  assert.match(helpAstro, /<code>modules<\/code>/);
  assert.match(helpAstro, /<code>skills<\/code>/);
  assert.match(helpAstro, /<code>mcp<\/code>/);
  assert.match(helpAstro, /<code>api<\/code>/);
  assert.match(helpAstro, /<code>operations<\/code>/);

  // 6-Sprachen-Parität
  assert.match(helpAstro, /class="doc-language-parity"/);
  for (const lang of ['de', 'en', 'es', 'ja', 'ru', 'zh']) {
    assert.match(helpAstro, new RegExp(`<code>${lang}</code>`));
  }
});
