import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const src = fileURLToPath(new URL('../src/', import.meta.url));

// A control that moves on hover slides out from under a pointer at its edge, drops back and moves again.
// The endless flicker swallows clicks.
test('controls do not move while the pointer is over them', () => {
  const moving = [];
  for (const name of readdirSync(src, {recursive: true})) {
    if (!/\.(css|astro)$/.test(name)) continue;
    for (const [rule] of readFileSync(join(src, name), 'utf8').matchAll(/[^{}]*:hover[^{}]*\{[^{}]*\}/g)) {
      if (/translate/.test(rule.slice(rule.indexOf('{')))) moving.push(name + ': ' + rule.trim().split('\n')[0]);
    }
  }
  assert.deepEqual(moving, []);
});
