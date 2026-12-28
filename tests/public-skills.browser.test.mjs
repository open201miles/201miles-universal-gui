import test from 'node:test';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const path = '/api/modules/skill-catalog';
const permission = {method: 'GET', path, available: true, auth: 'device-bearer'};
const roles = [
  {id: 'task-master:pingpong', source: 'module_manifest_role', role_id: 'pingpong', module_id: 'task-master'},
  {id: 'skill:pingpong:pingpong', source: 'skill_frontmatter_role', role_id: 'pingpong', module_id: 'skill:pingpong',
    skill_id: 'pingpong', component_id: 'protocol:test:pingpong'},
].map(item => ({...item, label: 'PingPong', source_revision: 'b'.repeat(40), prompt: 'example.md',
  prompt_text: 'Test fixture', request: 'Test', draft_available: true, providers: ['local'], modes: []}));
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
