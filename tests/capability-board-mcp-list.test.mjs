import test from 'node:test';
import {mcpMigration, mcpPackages} from '../src/lib/mcp-aliases.mjs';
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
    for (const key of ['aliases', 'aliasHint', 'legacy', 'conflict', 'enabled', 'disabled', 'unspecified', 'configured']) {
      assert.ok(world.translations[code]['mcp.' + key]?.trim(), code + ' ' + key);
    }
  }
});

test('legacy detection checks the complete server field in BACH inventory IDs', () => {
  for (const id of legacyIds) {
    for (const client of ['Codex', 'Claude', 'Gemini', 'Host-Konfiguration']) {
      const row = {id: client + ':' + id.toUpperCase() + ':1a2b3c4d5e6f'};
      assert.ok(isLegacyBachMcp(row), row.id);
      assert.deepEqual(filterMcpStandardItems([row]), []);
      assert.deepEqual(filterMcpStandardItems([row], row.id), [row]);
    }
    for (const part of [id + '-next', 'custom:' + id, id + ':other']) {
      assert.equal(isLegacyBachMcp({id: 'Codex:' + part + ':1a2b3c4d5e6f'}), false);
    }
    for (const part of ['Codex:' + id, 'Codex:' + id + ':short', id + ':other:1a2b3c4d5e6f']) {
      assert.equal(isLegacyBachMcp({id: part}), false);
    }
  }
});

test('disagreement between recognized servers never recommends another package', () => {
  let conflicts = 0;
  for (const alias of legacyIds) {
    for (const other of legacyIds.filter(id => id !== alias)) {
      for (const [server, name] of [[alias, other], [alias, mcpPackages[other]], [mcpPackages[other], alias]]) {
        for (const id of [server, 'Claude:' + server + ':0a1b2c3d4e5f']) {
          const row = {id, name};
          assert.equal(mcpMigration(row).packageName, null, id + ' / ' + name);
          assert.deepEqual(filterMcpStandardItems([row]), []);
          assert.deepEqual(filterMcpStandardItems([row], id), [row]);
          conflicts++;
        }
      }
    }
    for (const id of [alias, 'client-17', 'Codex:' + alias + ':1a2b3c4d5e6f']) {
      assert.equal(mcpMigration({id, name: alias}).packageName, mcpPackages[alias]);
    }
  }
  assert.equal(conflicts, 72);
});
