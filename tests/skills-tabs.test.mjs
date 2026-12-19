import assert from 'node:assert/strict';
import test from 'node:test';
import {skillsTabForHash} from '../src/lib/skills-tabs.mjs';

test('canonical and legacy links select the same functional skill tabs', () => {
  for (const hash of ['', '#anleitungen', '#skill-library', '#skill-inventory', '#unbekannt']) {
    assert.equal(skillsTabForHash(hash), 'anleitungen');
  }
  for (const hash of ['#persona-routing', '#persona-routing-panel', '#zuordnung']) {
    assert.equal(skillsTabForHash(hash), 'persona-routing');
  }
  for (const hash of ['#skill-gardener', '#skill-keeper', '#skill-keeper-title']) {
    assert.equal(skillsTabForHash(hash), 'skill-gardener');
  }
});
