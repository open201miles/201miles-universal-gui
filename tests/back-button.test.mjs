import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {decideBackAction} from '../src/components/back-button-logic.mjs';
import {canUseBrowserBack} from '../src/lib/history-navigation.mjs';

const origin = 'http://localhost:4321';
const legacy = {
  referrer: origin + '/chat',
  href: origin + '/talk',
  historyLength: 2,
  navigationType: 'navigate',
  internalTransition: true,
};

test('the Navigation API makes the actual previous entry decisive', () => {
  assert.equal(canUseBrowserBack({nativeCanGoBack: true, href: origin + '/talk#anker'}), true);
  assert.equal(canUseBrowserBack({...legacy, nativeCanGoBack: false}), false);
  assert.equal(canUseBrowserBack({...legacy, nativeCanGoBack: true, referrer: 'https://external.test'}), true);
});

test('legacy history requires a same-origin referrer, an ordinary navigation and a previous entry in this tab', () => {
  assert.equal(canUseBrowserBack(legacy), true);
  for (const change of [
    {historyLength: 1}, {internalTransition: false}, {hasOpener: true}, {referrer: ''}, {referrer: 'https://external.test'},
    {navigationType: 'reload'}, {navigationType: 'back_forward'}, {restored: true}, {href: 'about:blank'},
  ]) {
    assert.equal(canUseBrowserBack({...legacy, ...change}), false, JSON.stringify(change));
  }
});

test('a newly added same-document fragment can establish a legacy back action', () => {
  assert.equal(canUseBrowserBack({
    href: origin + '/talk#anker', historyLength: 2, addedLocalFragment: true,
  }), true);
  assert.equal(canUseBrowserBack({
    href: origin + '/talk#anker', historyLength: 2, addedLocalFragment: false,
  }), false);
});

test('companion close and labeled fallback are distinct from a back action', () => {
  assert.deepEqual(decideBackAction({companion: true, canGoBack: true}), {mode: 'close', label: 'Fenster schließen'});
  assert.deepEqual(decideBackAction({canGoBack: true}), {mode: 'back', label: 'Zurück'});
  assert.deepEqual(decideBackAction({fallbackLabel: 'Chat öffnen'}), {mode: 'fallback', label: 'Chat öffnen'});
});

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('back is a button with no target URL; destinations are named links', () => {
  const component = read('src/components/BackButton.astro');
  assert.match(component, /<a href=\{fallback\}[^>]*data-back-fallback>\{fallbackLabel\}/);
  assert.match(component, /<button[^>]+data-back-button hidden>/);
  assert.match(component, /if \(mode === "back"\) return history\.back\(\)/);
  assert.match(component, /window\.close\(\)/);
  const talk = read('src/pages/talk.astro');
  assert.match(talk, /<BackButton fallback="\/chat" fallbackLabel="Chat öffnen" companion/);
  assert.doesNotMatch(talk, /Zurück zum Chat/);
  assert.match(read('src/pages/sensation.astro'), /<BackButton fallback="\/" \/>/);
  assert.match(read('src/pages/financial.astro'), /<BackButton fallback="\/life\?tab=finanzen"/);
  assert.match(read('src/pages/gesundheit.astro'), /<BackButton fallback="\/life\?tab=gesundheit"/);
});

test('read-only task close uses history while ordinary task details still close in place', () => {
  const tasks = read('src/pages/tasks.astro');
  assert.match(tasks, /runningTaskReadOnly \? observeBrowserBack/);
  assert.match(tasks, /if \(runningBack\(\)\) history\.back\(\);\s*else location\.assign\('\/agenten\/running'\)/);
  assert.match(tasks, /selectedTask = null; document\.getElementById\('task-detail'\)\.hidden = true/);
  assert.doesNotMatch(tasks, /Zurück zu Running/);
});
