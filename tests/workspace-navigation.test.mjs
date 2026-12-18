import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  activeWorkspaceLink, readShortcuts, sanitizeShortcuts, searchWorkspace, shortcutOptions,
  workspaceLinks, workspacePreset, workspaceSearchEntries, workspaceSettings, writeShortcuts,
} from '../src/lib/workspace-navigation.mjs';

const config = JSON.parse(readFileSync(new URL('../src/config/nav_config.json', import.meta.url), 'utf8'));
const settings = workspaceSettings(config);
const { standard, classic } = config.presets;

test('each compact style has four preset shortcuts, a home and shared settings', () => {
  for (const [id, preset] of Object.entries(config.presets)) {
    const choices = shortcutOptions(preset, settings);
    assert.deepEqual(sanitizeShortcuts(preset, settings, null), preset.compact_order, id);
    assert.equal(preset.compact_order.length, 4, id);
    assert.ok(preset.compact_order.every((shortcut) => choices.some((item) => item.id === shortcut)), id);
    assert.equal(workspaceLinks(preset, settings).filter((link) => link.href === '/settings').length, 1, id);
  }
  assert.equal(shortcutOptions(standard, settings).find((link) => link.id === 'living-running').compact_label, 'Deine Agenten');
});

test('direct-link choices are validated, capped, accept an empty selection and persist per style', () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  assert.deepEqual(readShortcuts(storage, 'standard', standard, settings), standard.compact_order);
  assert.ok(writeShortcuts(storage, 'standard', standard, settings, ['settings', 'tasks', 'tasks', 'unknown', 'memory', 'life', 'quality', 'help']));
  assert.deepEqual(readShortcuts(storage, 'standard', standard, settings), ['tasks', 'memory', 'life', 'quality']);
  assert.ok(writeShortcuts(storage, 'classic', classic, settings, []));
  assert.deepEqual(readShortcuts(storage, 'classic', classic, settings), []);
  assert.deepEqual(readShortcuts(storage, 'standard', standard, settings), ['tasks', 'memory', 'life', 'quality']);
  storage.setItem('bach-ui-shortcuts-v1:classic', '{');
  assert.deepEqual(readShortcuts(storage, 'classic', classic, settings), classic.compact_order);
  assert.equal(writeShortcuts({...storage, setItem() { throw new Error('quota'); }}, 'standard', standard, settings, []), false);
  assert.equal(writeShortcuts({...storage, setItem() {}}, 'standard', standard, settings, []), false);
});

test('the workspace marks the best target, including deep links, query tabs, aliases and exact pins', () => {
  const pin = {label: 'Förderplaner', href: '/domains?domain=foerderplaner'};
  for (const preset of [standard, classic]) {
    const find = (path, query) => activeWorkspaceLink(preset, config, [pin], path, query);
    assert.equal(find('/settings', '?tab=core&from=governance').id, 'models-resources');
    assert.equal(find('/settings', '?tab=appearance').id, 'settings');
    assert.equal(find('/tasks/123', '?tab=history').id, 'tasks');
    assert.equal(find('/agenten/sessions', '?tab=inbox').id, 'messages');
    assert.equal(find('/domains', '?domain=foerderplaner'), pin);
    assert.equal(find('/domains', '?domain=andere').id, 'other-domains');
    assert.equal(find('/tasks-extra', ''), null);
  }
});

test('search combines both styles, area links, fixed actions and verified pins without duplicate targets', () => {
  const entries = workspaceSearchEntries(config, 'standard', [{label: 'Förderplaner', href: '/domains?domain=foerderplaner'}]);
  assert.equal(new Set(entries.map(({href}) => href)).size, entries.length);
  assert.equal(searchWorkspace(entries, 'Forderplaner')[0].href, '/domains?domain=foerderplaner');
  assert.equal(searchWorkspace(entries, 'deine agenten')[0].href, '/agenten/running');
  assert.equal(searchWorkspace(entries, 'living & running')[0].href, '/agenten/running');
  assert.equal(searchWorkspace(entries, 'personlicher assistent')[0].href, '/persoenlich');
  assert.equal(searchWorkspace(entries, 'kalender')[0].href, '/life?tab=kalender');
  assert.equal(searchWorkspace(entries, 'darstellung')[0].href, '/settings?tab=appearance');
  assert.equal(searchWorkspace(entries, 'Menü anpassen')[0].href, '/settings?tab=appearance');
  assert.deepEqual(searchWorkspace(entries, 'unauffindbare-seite-abcd'), []);
});

test('native presets only offer destinations implemented for that host, without losing the shared selection', () => {
  for (const id of ['standard', 'classic']) {
    const hostPreset = workspacePreset(config, id, 'mile201');
    const choices = shortcutOptions(hostPreset, settings);
    const direct = hostPreset.compact_order.map(key => choices.find(item => item.id === key)?.href);
    assert.deepEqual(new Set(direct), new Set(['/chat', '/tasks', '/agenten/running', '/modules']));
    assert.equal(activeWorkspaceLink(hostPreset, config, [], '/chat', '').id, choices.find(item => item.href === '/chat').id);
    const nativeSearch = workspaceSearchEntries(config, id, [], 'mile201');
    for (const link of [...choices, ...nativeSearch]) {
      assert.ok(['/', '/chat', '/tasks', '/agenten/running', '/user-inbox', '/modules', '/help',
        '/settings', '/settings?tab=connections', '/settings?tab=appearance'].includes(link.href), link.href);
    }
    const storage = {getItem: key => storage[key] ?? null, setItem: (key, value) => {storage[key] = value;}};
    assert.ok(writeShortcuts(storage, id, config.presets[id], settings, ['notes', 'tasks']));
    assert.deepEqual(readShortcuts(storage, id, hostPreset, settings), ['tasks']);
    assert.ok(writeShortcuts(storage, id, hostPreset, settings, ['module-catalogue']));
    assert.deepEqual(readShortcuts(storage, id, config.presets[id], settings), ['notes', 'tasks']);
    assert.deepEqual(readShortcuts(storage, id, hostPreset, settings), ['module-catalogue']);
  }
  assert.ok(workspaceSearchEntries(config, 'standard', [], 'unknown').some(link => link.href === '/life'));
});
