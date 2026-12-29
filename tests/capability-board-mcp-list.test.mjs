import test from 'node:test';
import world from '../src/i18n/world.json' with {type: 'json'};
import assert from 'node:assert/strict';
import {filterMcpStandardItems, isLegacyBachMcp} from '../src/lib/capability-board-ui.mjs';

const legacyIds = [
  'bach-codecommander',
  'bach-filecommander',
  'bach-servercommander',
  'bach-homebase',
];

const inventory = [
  ...legacyIds.map(id => ({id, name: id})),
  {id: 'ellmos-codecommander-mcp', name: 'CodeCommander'},
  {id: 'ellmos-filecommander-mcp', name: 'FileCommander'},
  {id: 'ellmos-homebase-mcp', name: 'Homebase'},
  {id: 'ellmos-servercommander-mcp', name: 'ServerCommander'},
  {id: 'bach-codecommander-next', name: 'CodeCommander Next'},
];

test('only exact historical BACH MCP aliases are classified as legacy', () => {
  for (const id of legacyIds) assert.equal(isLegacyBachMcp({id}), true, id);
  for (const id of [
    'ellmos-codecommander-mcp',
    'ellmos-filecommander-mcp',
    'ellmos-homebase-mcp',
    'ellmos-servercommander-mcp',
    'bach-codecommander-next',
  ]) assert.equal(isLegacyBachMcp({id}), false, id);
});

test('the MCP standard list hides legacy aliases but preserves an exact direct-link target', () => {
  assert.deepEqual(
    filterMcpStandardItems(inventory).map(item => item.id),
    ['ellmos-codecommander-mcp', 'ellmos-filecommander-mcp', 'ellmos-homebase-mcp', 'ellmos-servercommander-mcp', 'bach-codecommander-next'],
  );

  for (const id of legacyIds) {
    const visible = filterMcpStandardItems(inventory, id).map(item => item.id);
    assert.ok(visible.includes(id), `${id} direct link remains visible`);
    assert.equal(visible.filter(itemId => legacyIds.includes(itemId)).length, 1);
  }
});

test('MCP inventory IDs may include the client and scope while the name is the actual alias', () => {
  const legacy = {id: 'Codex:bach-homebase:acdb1234', name: ' BACH-Homebase '};
  const second = {id: 'Claude:bach-homebase:1234acdb', name: 'bach-homebase'};
  const current = {id: 'Gemini:bach-homebase-next:acdb', name: 'bach-homebase-next'};
  const list = [legacy, second, current];
  assert.deepEqual(filterMcpStandardItems(list), [current]);
  assert.deepEqual(filterMcpStandardItems(list, legacy.id), [legacy, current]);
  assert.deepEqual(filterMcpStandardItems(list, legacy.name), [current]);
  for (const name of ['constructor', '__proto__', 'toString', 'bach-codecommander.next']) {
    assert.equal(isLegacyBachMcp({name}), false);
  }
});

test('MCP configuration labels are present for each supported locale', () => {
  for (const {code} of world.supported_locales) {
    for (const key of ['aliases', 'aliasHint', 'legacy', 'enabled', 'disabled', 'unspecified', 'configured']) {
      assert.ok(world.translations[code]['mcp.' + key]?.trim(), code + ' ' + key);
    }
  }
});
