import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {agentAnswers} from '../src/lib/ai-report.mjs';

const run = (name, text, time = '2026-12-20 14:05') => '\n\n--- ' + name + ' · ' + time + ' UTC ---\n' + text;

test('a report holds the agent answers of a task, not what the user wrote above them', () => {
  assert.equal(agentAnswers('Mein Auftrag\n--- wichtig ---\nText'), '');
  assert.equal(agentAnswers(''), '');
  const first = run('Mein Agent · Text', 'Erste Antwort\n--- Trenner ---\nmehr');
  assert.equal(agentAnswers('Mein Auftrag' + first), first.trim());
  assert.equal(agentAnswers(first), first.trim());
  assert.equal(agentAnswers(('Mein Auftrag' + first).replaceAll('\n', '\r\n')), first.trim().replaceAll('\n', '\r\n'));
});

test('an answer that starts like a blocked run can be reported', () => {
  const answer = run('Agent', 'Blockiert: so nennt das Modell sein Ergebnis.');
  assert.equal(agentAnswers('Auftrag' + answer), answer.trim());
});

test('the report dialog names the support address', async () => {
  const dialog = await readFile(new URL('../src/components/AiReportDialog.astro', import.meta.url), 'utf8');
  assert.match(dialog, /mile201@um-bruch\.org/);
});
