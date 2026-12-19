import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../src/pages/memory.astro', import.meta.url), 'utf8');
const help = readFileSync(new URL('../src/pages/help.astro', import.meta.url), 'utf8');

test('Memory zeigt nur Langzeitgedächtnis und führt seine Dokumentation zu Help', () => {
  assert.match(source, /<h1 id="memory-title">Langzeitgedächtnis<\/h1>/);
  assert.match(source, /href="\/help\?tab=architecture#kognitives-system-memory"/);
  assert.match(source, /id="dbtab-facts"/);
  assert.match(source, /id="dbtab-lessons"/);
  assert.doesNotMatch(source, /id="panel-(?:ctx|ze|sensors|guards|auth|start|learn)"/);
  assert.doesNotMatch(source, /\/api\/memory\/(?:working|sessions)/);
  assert.doesNotMatch(source, /\/api\/learning\/hermes/);
  assert.match(source, /tab === 'learn'[\s\S]*?\/skills#skill-gardener/);
  assert.match(help, /id="kognitives-system-memory"/);
  assert.match(help, /Prozessdetails aus der früheren Memory-Ansicht/);
  assert.match(help, /href="\/skills#skill-gardener"/);
  assert.match(help, /MemoryModelDiagram/);
  assert.doesNotMatch(source, /<main\b/);
});

test('Skill Keeper bleibt unter Skills bedienbar und nutzt seine bisherigen Live-Endpunkte', () => {
  const skills = readFileSync(new URL('../src/pages/skills.astro', import.meta.url), 'utf8');
  const component = readFileSync(new URL('../src/components/SkillKeeper.astro', import.meta.url), 'utf8');
  assert.match(skills, /import SkillKeeper from '..\/components\/SkillKeeper.astro'/);
  assert.match(skills, /<SkillKeeper \/>/);
  assert.match(component, /id="skill-keeper"/);
  assert.match(component, /\/api\/learning\/hermes\/candidates/);
  assert.match(component, /function approveCandidate/);
  assert.match(component, /function rejectCandidate/);
  assert.match(component, /id="hermes-input-text"/);
});
