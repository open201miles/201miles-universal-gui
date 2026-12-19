import assert from 'node:assert/strict';
import test from 'node:test';
import {readdirSync, readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {installSilentAudio} from '../scripts/quiet-browser.mjs';

test('automated speech, cancellation and playback never reach native services', async () => {
  const nativeCall = () => assert.fail('native audio was invoked');
  class Media { play() { nativeCall(); } }
  const window = {
    speechSynthesis: {speak: nativeCall, cancel: nativeCall},
    SpeechSynthesisUtterance: nativeCall,
    HTMLMediaElement: Media,
  };
  runInNewContext('(' + installSilentAudio.toString() + ')()', {...window, window});
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(new window.SpeechSynthesisUtterance('Test'));
  await new Media().play();
  assert.deepEqual({...window.__testAudio()}, {silent: true, speech: 1, media: 1});
});

test('each Playwright context in browser suites and walkthroughs installs the audio guard first', () => {
  const files = ['scripts/gui-walkthrough.mjs', 'tests/fixtures/workspace-browser.mjs',
    ...readdirSync(new URL('./', import.meta.url)).filter(file => file.endsWith('.test.mjs')).map(file => 'tests/' + file)];
  let contexts = 0;
  for (const file of files) {
    const lines = readFileSync(new URL('../' + file, import.meta.url), 'utf8').split('\n');
    for (const [index, line] of lines.entries()) {
      const match = line.match(/const (\w+)\s*=\s*await browser\.new(Context|Page)\(/);
      if (!match) continue;
      const target = match[1] + (match[2] === 'Page' ? '.context()' : '');
      assert.equal(lines[index + 1].trim(), 'await silenceBrowser(' + target + ');', file + ' line ' + (index + 1));
      contexts++;
    }
  }
  assert.ok(contexts > 0);
});
