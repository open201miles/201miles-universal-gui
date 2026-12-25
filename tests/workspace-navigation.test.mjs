import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  activeWorkspaceLink, currentPageLabel, readShortcuts, sanitizeShortcuts, searchWorkspace, shortcutOptions,
  workspaceLinks, workspacePreset, workspacePreview, workspaceSearchEntries, writeShortcuts,
} from '../src/lib/workspace-navigation.mjs';

const config = JSON.parse(readFileSync(new URL('../src/config/nav_config.json', import.meta.url), 'utf8'));
const standard = workspacePreset(config, 'standard');
const classic = workspacePreset(config, 'classic');

test('the first paint and interactive layouts share the same link targets and shortcut policy', () => {
  const view = workspacePreview(config, standard);
  const fixed = (preset) => workspaceLinks(preset).map(({href, icon, target}) => ({href, icon, target}));
  assert.deepEqual(fixed(standard), fixed(classic));
  for (const [id, preset] of [['standard', standard], ['classic', classic]]) {
    const narrow = workspacePreset(config, id, 'mile201');
    assert.deepEqual(view.homes[id], {id: preset.home.id, label: preset.home.label});
    assert.deepEqual(view.options, shortcutOptions(preset).map(item => item.id));
    assert.deepEqual(view.narrowOptions, shortcutOptions(narrow).map(item => item.id));
    assert.deepEqual(Object.keys(view.narrow), workspaceLinks(narrow).slice(1).map(item => item.id));
    assert.equal(view.narrow['module-catalogue'].parent, 'settings');
  }
});

test('both presets expose the same consolidated destinations under the correct parents', () => {
  for (const preset of [standard, classic]) {
    assert.deepEqual(preset.nodes.map((item) => item.label), [
      'Chat', 'Aufgaben', 'Nachrichten', 'Persönlicher Assistent', 'Agenten', 'Domänen', 'Einstellungen',
    ]);
    const links = workspaceLinks(preset);
    const paths = new Set(links.map((link) => link.href));
    assert.equal(paths.size, links.length);
    assert.ok(!links.some((link) => link.label === 'Mehr'));
    const item = (href) => links.find((link) => link.href === href);
    assert.equal(item('/notizen').context, 'Persönlicher Assistent');
    assert.equal(item('/artefakte').context, 'Agenten');
    assert.equal(item('/skills').context, 'Agenten');
    assert.equal(item('/skills/software').context, 'Agenten / Skills & Software');
    assert.equal(item('/skills/ocean').context, 'Agenten / Skills & Software');
    assert.equal(item('/governance').context, 'Einstellungen');
    assert.equal(item('/governance/regeln').context, 'Einstellungen / Governance & Control');
    assert.equal(item('/system/ocean').context, 'Einstellungen');
    assert.equal(item('/modules').context, 'Einstellungen / System');
    assert.equal(item('/settings?tab=appearance').label, 'Menü anpassen');
    assert.equal(links.filter((link) => link.href.startsWith('/settings?tab=')).length, 1);
  }
  assert.equal(standard.home.label, 'Start');
  assert.equal(classic.home.label, 'Dashboard');
});

test('direct-link choices validate old data, preserve order and allow an empty selection per style', () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  assert.deepEqual(readShortcuts(storage, 'standard', standard), []);
  const legacy = ['settings', 'tasks', 'tasks', 'unknown', 'memory', 'life', 'quality', 'help', 'notes'];
  assert.deepEqual(sanitizeShortcuts(standard, legacy), ['memory', 'life', 'quality', 'help']);
  assert.ok(writeShortcuts(storage, 'standard', standard, legacy));
  assert.deepEqual(readShortcuts(storage, 'standard', standard), ['memory', 'life', 'quality', 'help']);
  assert.ok(writeShortcuts(storage, 'classic', classic, []));
  assert.deepEqual(readShortcuts(storage, 'classic', classic), []);
  storage.setItem('bach-ui-shortcuts-v1:classic', '{');
  assert.deepEqual(readShortcuts(storage, 'classic', classic), []);
  assert.equal(writeShortcuts({...storage, setItem() { throw new Error('quota'); }}, 'standard', standard, []), false);
  assert.equal(writeShortcuts({...storage, setItem() {}}, 'standard', standard, []), false);
  assert.ok(!shortcutOptions(standard).some((link) => ['living-running', 'assistant', 'overview', 'appearance'].includes(link.id)));
});

test('the workspace marks a single best destination for deep links, aliases and exact pins', () => {
  const pin = {label: 'Förderplaner', href: '/domains?domain=foerderplaner'};
  for (const preset of [standard, classic]) {
    const find = (path, query) => activeWorkspaceLink(preset, config, [pin], path, query);
    assert.equal(find('/settings', '?tab=core&from=governance').id, 'settings');
    assert.equal(find('/settings', '?tab=appearance&from=governance').id, 'appearance');
    assert.equal(find('/tasks/123', '?tab=history').id, 'tasks');
    assert.equal(find('/agenten/sessions', '?tab=inbox').id, 'messages');
    assert.equal(find('/agenten/sessions', '?tab=history').id, 'living-running');
    assert.equal(find('/agenten/bibliothek', '?from=governance').id, 'agent-library');
    assert.equal(find('/governance/regeln', '?from=betrieb').id, 'rules-decisions');
    assert.equal(find('/domains', '?domain=foerderplaner'), pin);
    assert.equal(find('/domains', '?domain=andere').id, 'other-domains');
    assert.equal(find('/tasks-extra', ''), null);
  }
});

test('search combines the consolidated tree, documented aliases and verified pins without duplicate targets', () => {
  const entries = workspaceSearchEntries(config, 'standard', [{label: 'Förderplaner', href: '/domains?domain=foerderplaner'}], 'shared');
  assert.equal(new Set(entries.map(({href}) => href)).size, entries.length);
  assert.equal(searchWorkspace(entries, 'Forderplaner')[0].href, '/domains?domain=foerderplaner');
  assert.equal(searchWorkspace(entries, 'deine agenten')[0].href, '/agenten/running');
  assert.equal(searchWorkspace(entries, 'living & running')[0].href, '/agenten/running');
  assert.equal(searchWorkspace(entries, 'personlicher assistent')[0].href, '/persoenlich');
  assert.equal(searchWorkspace(entries, 'kalender')[0].href, '/life?tab=kalender');
  assert.equal(searchWorkspace(entries, 'darstellung')[0].href, '/settings?tab=appearance');
  assert.equal(searchWorkspace(entries, 'modelle ressourcen')[0].href, '/settings?tab=core');
  assert.deepEqual(searchWorkspace(entries, 'unauffindbare-seite-abcd'), []);
});

test('a pinned route cannot establish host availability', () => {
  const pins = [{label: 'Pinned', href: '/anonymizer?source=pin'}];
  const offered = (host, available) => workspaceSearchEntries(config, 'standard', pins, host, available)
    .some(entry => entry.href === pins[0].href);
  for (const host of ['unknown', 'signed-out', 'mile201', undefined]) assert.equal(offered(host), false);
  assert.equal(offered('shared', false), false);
  assert.equal(offered('shared'), true);
});

test('native presets only offer implemented destinations and preserve the separate shared selection', () => {
  const expected = new Set(['/', '/chat', '/tasks', '/notizen', '/life', '/agenten/running', '/agenten/sessions', '/settings', '/settings?tab=appearance', '/modules', '/help']);
  for (const id of ['standard', 'classic']) {
    const preset = workspacePreset(config, id, 'mile201');
    for (const query of ['', '?tab=inbox', '?task=9']) {
      assert.equal(activeWorkspaceLink(preset, config, [], '/agenten/sessions', query).id, 'messages');
    }
    assert.deepEqual(new Set(workspaceLinks(preset).map((link) => link.href)), expected);
    const search = workspaceSearchEntries(config, id, [], 'mile201');
    assert.deepEqual(new Set(search.map((link) => link.href)), new Set([...expected, '/token-dashboard']));
    assert.deepEqual(shortcutOptions(preset).map((link) => link.id), ['module-catalogue', 'help']);
  }
  const native = workspacePreset(config, 'standard', 'mile201');
  const stored = new Map([['bach-ui-shortcuts-v1:standard', '["memory","module-catalogue"]']]);
  const storage = {
    getItem: (key) => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value),
  };
  assert.deepEqual(readShortcuts(storage, 'standard', native), ['module-catalogue']);
  assert.ok(writeShortcuts(storage, 'standard', native, ['help']));
  assert.deepEqual(readShortcuts(storage, 'standard', native), ['help']);
  assert.deepEqual(readShortcuts(storage, 'standard', standard), ['memory', 'module-catalogue']);
});

test('only exact native pages missing from the current tree get a return-to-content control', () => {
  for (const id of ['classic', 'standard']) {
    const native = workspacePreset(config, id, 'mile201');
    for (const path of ['/agenten/blueprints', '/memory', '/skills', '/skills/mcp', '/artefakte', '/inbox', '/domains']) {
      const active = activeWorkspaceLink(native, config, [], path, '?from=help');
      assert.ok(currentPageLabel('mile201', active, path, path));
      for (const host of ['unknown', 'shared', 'signed-out']) assert.equal(currentPageLabel(host, null, path, path), null);
      assert.equal(currentPageLabel('mile201', {id:'pin'}, path, path), null);
      assert.equal(currentPageLabel('mile201', null, path, '/other'), null);
    }
    for (const path of ['/skills/foreign', '/skills-extra', '/unregistered', '/agenten/sessions']) {
      assert.equal(currentPageLabel('mile201', null, path, path), null);
    }
  }
});
