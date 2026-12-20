import assert from 'node:assert/strict';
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

test('a blocked run has no answer to report, and later answers stay', () => {
  const blocked = run('Agent', 'Blockiert: Das lokale Modell hat nicht geantwortet.');
  assert.equal(agentAnswers('Auftrag' + blocked), '');
  assert.equal(agentAnswers('Auftrag' + blocked + run('Agent', 'Antwort')), run('Agent', 'Antwort').trim());
});
