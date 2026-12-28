import test from 'node:test';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const path = '/api/modules/skill-catalog';
const permission = {method: 'GET', path, available: true, auth: 'device-bearer'};
const roles = [
  {id: 'task-master:pingpong', source: 'module_manifest_role', role_id: 'pingpong', module_id: 'task-master'},
  {id: 'skill:pingpong:pingpong', source: 'skill_frontmatter_role', role_id: 'pingpong', module_id: 'skill:pingpong',
    skill_id: 'pingpong', component_id: 'protocol:test:pingpong', origin: 'frontmatter',
    repository: 'https://github.com/open201miles/skills', skill_sha256: 'e'.repeat(64)},
].map(item => ({...item, label: 'PingPong', source_revision: 'b'.repeat(40), prompt: 'example.md',
  prompt_text: 'Test fixture', request: 'Test', draft_available: true, providers: ['local'], modes: []}));
const controlSkill = {...roles[1], module_id: 'skill:control', id: 'skill:control:pingpong',
  skill_id: 'control', component_id: 'protocol:test:control'};
const entries = Array.from({length: 17}, (_, i) => {
  const name = i ? 'sample-' + i : 'pingpong';
  return {id: 'protocol:test:' + name, name, category: 'test', type: 'protocol', version: '1.2.3',
    status: i === 1 ? 'draft' : 'active', description: 'Sample text', translations: i === 2 ? {} : {
      de: {title: 'Büro ' + i, description: 'Entwürfe prüfen <img src=x>'},
      en: {title: 'Office ' + i, description: 'Check drafts'},
    }};
});
const response = {schema: 'mile201.public-skills.v1', authority: 'none', revision: 'b'.repeat(40),
  count: entries.length, entries};

async function pageWithSources(t, {lang = 'de', width = 320, endpoints = [permission], templates = roles,
  reply = () => ({json: response}), host = 'mile201'} = {}) {
  const calls = [], writes = [], errors = [];
  const page = await open(t, '/help', {host, width, endpoints});
  page.setDefaultTimeout(4500);
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (r.method() !== 'GET' && r.url().includes('/api/')) writes.push(r.method()); });
  t.after(() => { assert.deepEqual(errors, []); assert.deepEqual(writes, []); });
  await page.addInitScript(locale => {
    localStorage.setItem('bach-lang', locale);
    localStorage.setItem('bach_device_token', 'fictional-a');
  }, lang);
  await page.route(origin + '/api/agenten/library', r => r.fulfill({json: {templates}}));
  await page.route(origin + '/api/agent-studio/blueprints**', r => r.fulfill({json: {templates: [], blueprints: []}}));
  await page.route(origin + path + '**', async r => {
    calls.push(r.request().url());
    await r.fulfill(await reply(calls.length));
  });
  const panel = page.locator('#ocean-role-socket-panel');
  return {page, calls, panel, source: panel.locator('#ocean-role-source-select'),
    list: panel.locator('#ocean-role-socket-list'), search: panel.locator('#ocean-role-search')};
}

const library = origin + '/agenten/blueprints?tab=roles';
for (const [lang, width] of [['de', 320], ['en', 1440], ['ar', 390]]) {
  test('a skill, a module role and a public record have independent results ' + lang, async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const {page, panel, source, list, search, calls} = await pageWithSources(t, {lang, width});
    await page.goto(library);
    await list.locator('button').nth(1).waitFor();
    assert.ok(await source.isVisible());
    await search.fill('PiNgPoNg');
    await source.selectOption('module');
    assert.equal(await list.locator('button').count(), 1);
    assert.match(await list.innerText(), /task-master/);
    await source.selectOption('skill');
    assert.equal(await list.locator('button').count(), 1);
    assert.doesNotMatch(await list.innerText(), /task-master/);
    await search.fill('skill:pingpong:pingpong');
    assert.equal(await list.locator('button').count(), 1);
    assert.deepEqual(calls, []);
    await search.fill('pingpong');
    await source.selectOption('catalog');
    const cards = list.locator('[data-public-skill]');
    await cards.first().waitFor();
    assert.equal(await cards.count(), 1);
    assert.equal(await cards.first().getAttribute('data-role-match'), 'true');
    assert.equal(await list.locator('button,a,img').count(), 0);
    await search.fill('sample-2');
    assert.equal(await cards.count(), 1);
    assert.match(await cards.first().innerText(), /Sample text/);
    await search.fill('Entwürfe');
    assert.equal(await cards.count(), 12);
    if (lang === 'de') assert.match(await list.innerText(), /<img src=x>/);
    assert.equal(await list.locator('button,a,img').count(), 0);
    await search.fill('');
    await panel.locator('#ocean-role-show-more').click();
    assert.equal(await cards.count(), entries.length);
    assert.equal(await cards.nth(12).evaluate(el => el === document.activeElement), true);
    assert.equal(await panel.locator('#ocean-role-show-more').isVisible(), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1), true);
    assert.deepEqual(calls, [origin + path]);
    await source.selectOption('skill');
    assert.equal(await list.locator('button').count(), 1);
  });
}

test('module discovery links to one read-only skill catalog and needs no installed role', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {page, source, list, search, calls} = await pageWithSources(t, {templates: []});
  await page.route(origin + '/api/modules', r => r.fulfill({json: {ok: true, modules: []}}));
  await page.goto(origin + '/modules');
  await page.locator('#module-skill-link').click();
  await list.locator('[data-public-skill]').first().waitFor();
  assert.equal(await source.inputValue(), 'catalog');
  assert.equal(new URL(page.url()).searchParams.get('tab'), 'roles');
  await search.fill('pingpong');
  assert.equal(await list.locator('[data-role-match=true]').count(), 0);
  assert.deepEqual(calls, [origin + path]);
  await source.selectOption('skill');
  assert.equal(await list.locator('button').count(), 0);
});

for (const mode of ['unavailable', 'wrong-verb', 'ambiguous', 'legacy']) {
  test('no registry lookup without an explicit native capability ' + mode, async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const deny = {...permission, available: false};
    const endpoints = mode === 'wrong-verb' ? [{...permission, method: 'POST'}]
      : mode === 'ambiguous' ? [permission, deny] : mode === 'legacy' ? [permission] : [deny];
    const {page, list, calls} = await pageWithSources(t, {host: mode === 'legacy' ? 'shared' : 'mile201', endpoints});
    await page.goto(library + '&source=catalog');
    await page.waitForLoadState('networkidle');
    assert.equal(await list.locator('[data-public-skill]').count(), 0);
    assert.deepEqual(calls, []);
  });
}

for (const [mode, payload] of [
  ...[
    ['overlong title', 'x'.repeat(181), 'ok'], ['overlong text', 'ok', 'x'.repeat(1601)],
    ['unpaired surrogate', 'ok', '\ud800'],
  ].map(([label, title, description]) => [label, {...response, entries: [
    {...entries[0], translations: {de: {title, description}}}, ...entries.slice(1),
  ]}]),
  ['negative', {...response, success: false}], ['wrong count', {...response, count: 1}],
  ['duplicate', {...response, entries: [entries[0], ...entries.slice(0, -1)]}],
  ['authority', {...response, authority: 'run'}], ['wrong id', {...response, entries: [{...entries[0], id: 'foreign'}, ...entries.slice(1)]}],
]) {
  test('a malformed catalog cannot create actions or replace installed roles ' + mode, async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const {page, list, panel, source} = await pageWithSources(t, {reply: () => ({json: payload})});
    await page.goto(library + '&source=catalog');
    await panel.locator('[data-catalog-status=unavailable]').waitFor();
    assert.equal(await list.locator('button,[data-public-skill]').count(), 0);
    await source.selectOption('skill');
    await list.locator('button').waitFor();
    assert.equal(await list.locator('button').count(), 1);
  });
}

test('the legacy skills entry leads to the available native filter on an older host', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {page, source, list, calls} = await pageWithSources(t, {endpoints: []});
  await page.goto(origin + '/skills');
  await page.locator('[data-unconnected="/skills"] a').click();
  await list.locator('button').first().waitFor();
  assert.equal(await source.inputValue(), 'skill');
  assert.equal(await list.locator('button').count(), 1);
  assert.deepEqual(calls, []);
});

test('filter changes on a direct link survive refresh and do not reload the registry', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {page, source, list, calls} = await pageWithSources(t);
  await page.goto(library + '&source=catalog');
  await list.locator('[data-public-skill]').first().waitFor();
  await source.selectOption('module');
  await page.reload();
  await list.locator(':scope > *').first().waitFor();
  assert.equal(await source.inputValue(), 'module');
  assert.equal(await list.locator('button').count(), 1);
  assert.equal(calls.length, 1);
});

test('the public list survives missing installed templates and an outdated role gets no badge', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {page, list} = await pageWithSources(t, {templates: [{...roles[1], source_revision: 'c'.repeat(40)}]});
  await page.goto(library + '&source=catalog');
  await list.locator('[data-public-skill]').first().waitFor();
  assert.equal(await list.locator('[data-role-match=true]').count(), 0);
  await page.route(origin + '/api/agenten/library', r => r.fulfill({status: 503, json: {}}));
  await page.reload();
  await list.locator('[data-public-skill]').first().waitFor();
  assert.equal(await list.locator('button').count(), 0);
});

test('an explicit failure from the role library cannot mark an entry as installed', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {page, list} = await pageWithSources(t);
  await page.route(origin + '/api/agenten/library', r => r.fulfill({json: {ok: false, templates: roles}}));
  await page.goto(library + '&source=catalog');
  await list.locator('[data-public-skill]').first().waitFor();
  await page.waitForLoadState('networkidle');
  assert.equal(await list.locator('[data-role-match=true]').count(), 0);
});

for (const [problem, change] of [
  ['role id', {role_id: null}], ['identity', {id: 'skill:other:pingpong'}], ['missing id', {id: undefined}],
  ['duplicate', {}], ['empty prompt', {prompt_text: '  '}], ['reference', {prompt: ''}],
  ['disabled', {draft_available: false}], ['revision type', {source_revision: [response.revision]}],
  ['embedded NUL', {prompt_text: 'Before\u0000After'}], ['NUL only', {prompt_text: '\u0000'}],
  ['wrong extension', {prompt: 'skills/general/pingpong/README.bin'}],
  ['missing stem', {prompt: 'prompts/.txt'}], ['unprintable', {label: 'Name\u00a0here'}],
  ['foreign repository', {repository: 'https://example.invalid'}], ['missing repository', {repository: undefined}],
  ['digest', {skill_sha256: 'unverified'}], ['component', {component_id: 'protocol:test:other'}],
  ['invalid role', {role_id: '@', id: 'skill:pingpong:@'}], ['label', {label: null}], ['origin', {origin: 'other'}],
]) {
  test('unconfirmed installed source has no badge, draft or composer option: ' + problem, async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const templates = [roles[0], {...roles[1], ...change}];
    if (problem === 'duplicate') templates.push(roles[1]);
    const {page, source, list} = await pageWithSources(t, {templates, endpoints: [permission,
      {method: 'POST', path: '/api/agent-studio/route-preview', available: true, auth: 'device-bearer'}]});
    await page.goto(library + '&source=catalog');
    await list.locator('[data-public-skill]').first().waitFor();
    await page.waitForLoadState('networkidle');
    const badges = await list.locator('[data-role-match=true]').count();
    await source.selectOption('skill');
    const drafts = await list.locator('button').count();
    const scope = page.locator('#agent-library');
    await scope.locator('summary').click();
    await scope.locator('[data-role-choice]').first().waitFor();
    const choices = await scope.locator('[data-role-choice]').count();
    assert.deepEqual({badges, drafts, choices}, {badges: 0, drafts: 0, choices: 1});
  });
}

test('only an active registry entry can identify an installed role at the same revision', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const payload = {...response, entries: [{...entries[0], status: 'draft'}, ...entries.slice(1)]};
  const {page, list} = await pageWithSources(t, {reply: () => ({json: payload})});
  await page.goto(library + '&source=catalog');
  await list.locator('[data-public-skill]').first().waitFor();
  await page.waitForLoadState('networkidle');
  assert.equal(await list.locator('[data-role-match=true]').count(), 0);
});

test('public text limits count Unicode code points and allow a complete supplementary character', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const localized = {title: '🎯'.repeat(180), description: '🎯'.repeat(1600)};
  const payload = {...response, entries: [{...entries[0], translations: {de: localized}}, ...entries.slice(1)]};
  const {page, list} = await pageWithSources(t, {reply: () => ({json: payload})});
  await page.goto(library + '&source=catalog');
  await list.locator('[data-public-skill]').first().waitFor();
  assert.equal(await list.locator('strong').first().textContent(), localized.title);
});

for (const kind of ['skill', 'module']) {
  test('two valid ' + kind + ' roles with the same label have distinct visible and accessible IDs', async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const first = roles[kind === 'module' ? 0 : 1];
    const second = {...first, id: first.module_id + ':second', role_id: 'second'};
    const {page, list} = await pageWithSources(t, {templates: [first, second]});
    await page.goto(library + '&source=' + kind);
    const buttons = list.locator('button');
    await buttons.nth(1).waitFor();
    assert.equal(await buttons.count(), 2);
    for (const [i, role] of [first, second].entries()) {
      assert.ok((await list.innerText()).includes(role.id));
      assert.ok((await buttons.nth(i).getAttribute('aria-label'))?.includes(role.id));
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
  });
}

for (const [problem, change] of [
  ['source kind', {...roles[1], source: 'module_manifest_role'}],
  ['binding', {component_id: 'module:other'}], ['repository', {repository: 'https://example.invalid'}],
  ['name', {id: 'task-master:other'}], ['revision', {source_revision: [roles[0].source_revision]}],
  ['disabled', {draft_available: false}],
  ['missing revision', {source_revision: undefined}],
  ['missing coordinates', {source_revision: undefined, draft_available: undefined, id: undefined}],
  ['missing revision with wrong ID', {source_revision: undefined, id: 'other:pingpong'}],
  ['missing revision with wrong repository', {source_revision: undefined, repository: 'https://example.invalid'}],
  ['missing revision with wrong component', {source_revision: undefined, component_id: 'module:other'}],
  ['origin', {origin: 'frontmatter'}], ['skill proof', {skill_sha256: 'a'.repeat(64)}],
  ['embedded NUL', {prompt_text: 'Before\u0000After'}], ['NUL only', {prompt_text: '\u0000'}],
  ['wrong extension', {prompt: 'prompts/review.bin'}], ['empty path segment', {prompt: 'prompts//file.md'}],
  ['path segment', {prompt: 'x'.repeat(121) + '.md'}], ['long path', {prompt: 'role/'.repeat(102) + 'x.md'}],
  ['relative parent', {prompt: 'prompts/../review.txt'}], ['missing stem', {prompt: '.md'}],
  ['bad provider', {providers: ['x', 'x']}], ['provider limit', {providers: Array.from({length: 17}, (_, i) => 'p' + i)}],
  ['bad mode', {modes: [1]}], ['bad request', {request: {}}], ['unprintable', {label: 'Name\u3000here'}],
]) {
  test('a conflicting module ' + problem + ' is never offered as a role', async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const templates = [{...roles[0], ...change}];
    const {page, list} = await pageWithSources(t, {templates: [...templates, controlSkill], endpoints: [permission,
      {method: 'POST', path: '/api/agent-studio/route-preview', available: true, auth: 'device-bearer'}]});
    await page.goto(library + '&source=module');
    await page.waitForLoadState('networkidle');
    const scope = page.locator('#agent-library');
    await scope.locator('summary').click();
    await scope.locator('[data-role-choice]').first().waitFor();
    assert.equal(await list.locator('button').count(), 0);
    assert.equal(await scope.locator('[data-role-choice]').count(), 1);
  });
}
for (const locale of ['de', 'en', 'ar']) {
  test('search the coordinates of versioned single-editor roles in ' + locale, async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const templates = ['reader', 'writer'].map(role_id => ({
      ...roles[0], role_id, id: undefined, draft_available: undefined, prompt: 'roles/Review.TxT',
    }));
    const {page, list} = await pageWithSources(t, {templates});
    await page.addInitScript(locale => localStorage.setItem('bach-lang', locale), locale);
    await page.setViewportSize({width: 320, height: 780});
    await page.goto(library + '&source=module');
    const buttons = list.locator('button');
    await buttons.nth(1).waitFor({timeout: 5000});
    for (const [i, role] of templates.entries()) {
      const expected = role.module_id + ':' + role.role_id;
      assert.ok((await list.innerText()).includes(expected));
      assert.ok((await buttons.nth(i).getAttribute('aria-label'))?.includes(expected));
    }
    await page.locator('#ocean-role-search').fill('task-master:writer');
    assert.equal(await buttons.count(), 1);
    assert.ok((await buttons.first().getAttribute('aria-label')).includes('task-master:writer'));
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
  });
}

for (const [label, templates, expected] of [
  ['one space in the optional request', [{...roles[0], request: ' '}], 1],
  ['4096 spaces in the optional request', [{...roles[0], request: ' '.repeat(4096)}], 1],
  ['4097 spaces in the optional request', [{...roles[0], request: ' '.repeat(4097)}], 0],
  ['a tab in the optional request', [{...roles[0], request: '\t'}], 0],
  ...[false, true].flatMap(first => [false, true].map(changed => {
    const {id, draft_available, ...legacy} = roles[0];
    if (changed) Object.assign(legacy, {source_revision: 'c'.repeat(40), prompt_text: 'Another role'});
    return ['a repeated legacy binding first=' + first + ', changed=' + changed,
      first ? [legacy, roles[0]] : [roles[0], legacy], 0];
  })),
]) {
  test('single and combined module choices agree for ' + label, async t => {
    if (!browser) return t.skip('Chromium unavailable');
    const {page, list} = await pageWithSources(t, {templates: [...templates, controlSkill], endpoints: [permission,
      {method: 'POST', path: '/api/agent-studio/route-preview', available: true, auth: 'device-bearer'}]});
    await page.goto(library + '&source=module');
    await page.waitForLoadState('networkidle');
    const scope = page.locator('#agent-library');
    await scope.locator('summary').click();
    await scope.locator('[data-role-choice]').first().waitFor();
    assert.deepEqual([await list.locator('button').count(), await scope.locator('[data-role-choice]').count()],
      [expected, expected + 1]);
  });
}
