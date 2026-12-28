import test from 'node:test';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const template = {
  source_revision: 'a'.repeat(40),
  source: 'module_manifest_role', module_id: 'task-master', role_id: 'TASKSOLVER', label: 'TASKSOLVER',
  prompt: 'roles/TASKSOLVER.md', prompt_text: 'Synthetische Aufgabe', socket_id: 'domain_specialist',
};
const base = 'modul-task-master-tasksolver';

async function workshop(t, width, drafts, writes, role = template, height = 900, lang = 'de') {
  const page = await open(t, '/help', {host: 'mile201', width, height});
  await page.addInitScript(locale => localStorage.setItem('bach-lang', locale), lang);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.route(origin + '/api/agenten/library', route => route.fulfill({json: {templates: [role]}}));
  await page.route(origin + '/api/agent-studio/blueprints', route => {
    if (route.request().method() === 'GET') return route.fulfill({json: {templates: [], blueprints: drafts}});
    const data = route.request().postDataJSON();
    writes.push(data);
    if (data.module_role_origin && data.module_role_origin.source_revision !== role.source_revision) {
      return route.fulfill({status: 404, json: {detail: 'module_role_not_bound'}});
    }
    if (drafts.some(bp => bp.name === data.name)) {
      return route.fulfill({status: 409, json: {detail: 'blueprint_name_conflict'}});
    }
    const id = 100 + drafts.length;
    drafts.push({...data, id, version: 1, content_sha256: 'a'.repeat(64)});
    return route.fulfill({json: {success: true, id, version: 1, status: 'saved', snapshot_sha256: 'a'.repeat(64)}});
  });
  await page.goto(origin + '/agenten/blueprints');
  await page.getByRole('button', {name: /Neue Rolle|New role/}).waitFor();
  return page;
}

async function choose(page, title) {
  await page.getByRole('button', {name: /Als Entwurf verwenden|Use as a draft/}).click();
  assert.equal(await page.locator('#bp-name').isVisible(), false);
  await page.locator('#bp-title').fill(title);
  await page.locator('#bp-persona').fill('Entwurf ' + title);
}
async function save(page) {
  await page.locator('#bp-save').click();
  await page.locator('#blueprint-editor').waitFor({state: 'hidden'});
}

test('two module drafts have independent ids, no agent settings and the same verified origin', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const drafts = [], writes = [];
  const page = await workshop(t, 390, drafts, writes);
  for (const title of ['Testrolle Linde', 'Testrolle Kiefer']) {
    await choose(page, title);
    await save(page);
    await page.getByRole('heading', {name: title}).waitFor();
  }
  assert.deepEqual(drafts.map(bp => [bp.name, bp.title, bp.id, bp.version]),
    [[base, 'Testrolle Linde', 100, 1], [base + '-2', 'Testrolle Kiefer', 101, 1]]);
  assert.equal(writes.length, 2);
  for (const payload of writes) {
    assert.equal(payload.expected_version, 0);
    assert.deepEqual(payload.module_role_origin, {schema: 'bach.module-role-origin.v1', source: template.source,
      module_id: template.module_id, role_id: template.role_id, source_revision: template.source_revision});
    for (const field of ['derived_from', 'instance', 'memory_mode', 'allow_task_context', 'auto_work']) {
      assert.equal(Object.hasOwn(payload, field), false);
      assert.equal(Object.hasOwn(payload.contractus.execution, field), false);
    }
  }
});

for (const lang of ['de', 'en'])
test(`a changed module revision requires a new selection and keeps edits visible (${lang})`, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const drafts = [], writes = [], role = {...template};
  const page = await workshop(t, 390, drafts, writes, role, 884, lang);
  await choose(page, 'Linde');
  role.source_revision = 'b'.repeat(40);
  await page.locator('#bp-save').click();
  await page.locator('#editor-status').filter({hasText: /wähle die Rolle erneut|select the role again/}).waitFor();
  assert.equal(await page.locator('#bp-persona').inputValue(), 'Entwurf Linde');
  assert.ok(await page.locator('#bp-save').isDisabled());
  assert.equal(drafts.length, 0);
  assert.deepEqual(writes.map(item => item.module_role_origin.source_revision), [template.source_revision]);
  await page.reload();
  await choose(page, 'Linde');
  await save(page);
  assert.equal(drafts[0].module_role_origin.source_revision, role.source_revision);
});

for (const [width, height] of [[320, 568], [390, 884]]) for (const lang of ['de', 'en'])
test(`two windows preserve the losing input with a visible retry at ${width} ${lang}`, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const drafts = [], writes = [];
  const first = await workshop(t, 1280, drafts, writes);
  const second = await workshop(t, width, drafts, writes, template, height, lang);
  await choose(first, 'Testrolle Linde');
  await choose(second, 'Testrolle Kiefer');
  await save(first);
  await second.locator('#bp-save').click();
  await second.locator('#editor-status').filter({hasText: lang === 'de' ? 'Speichere erneut' : 'Save again'}).waitFor();
  const geometry = await second.evaluate(() => {
    const status = document.querySelector('#editor-status');
    const range = document.createRange();
    range.selectNodeContents(status);
    const lines = [...range.getClientRects()];
    const body = status.closest('.studio-dialog-body').getBoundingClientRect();
    const box = status.getBoundingClientRect();
    const footer = document.querySelector('#blueprint-editor footer');
    const bounds = footer.getBoundingClientRect();
    const inside = r => r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight;
    const hit = r => document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      lines: lines.map(r => [r.top, r.bottom]), footerTop: bounds.top, focus: document.activeElement?.id,
      visible: lines.length > 0 && lines.every(r => inside(r) && hit(r) === status &&
        r.top >= Math.max(body.top, box.top) && r.bottom <= Math.min(body.bottom, box.bottom, bounds.top)),
      controls: inside(bounds) && [...footer.querySelectorAll('button')].every(button => {
        const rect = button.getBoundingClientRect();
        return inside(rect) && button.contains(hit(rect));
      }),
    };
  });
  t.diagnostic(JSON.stringify(geometry));
  assert.ok(geometry.visible && geometry.controls);
  assert.equal(geometry.focus, 'bp-save');
  assert.equal(await second.locator('#bp-title').inputValue(), 'Testrolle Kiefer');
  assert.equal(await second.locator('#bp-persona').inputValue(), 'Entwurf Testrolle Kiefer');
  assert.equal(await second.locator('#bp-name').inputValue(), base + '-2');
  assert.equal(writes.length, 2);
  await save(second);
  assert.deepEqual(writes.map(bp => [bp.name, bp.expected_version]), [[base, 0], [base, 0], [base + '-2', 0]]);
  assert.deepEqual(drafts.map(bp => bp.title), ['Testrolle Linde', 'Testrolle Kiefer']);
});

test('long module names skip used suffixes and leave older revisions and lineage untouched', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const role = {...template, module_id: 'x'.repeat(60)};
  const stem = ('modul-' + role.module_id).slice(0, 64);
  const drafts = ['', '-2', '-3', '-5'].map((suffix, index) => ({
    name: stem + suffix, title: 'Bestand ' + index, kind: 'role', id: index + 1, version: 4,
    persona_role: 'task_worker', persona_prompt: 'Vorhanden', derived_from: {blueprint_id: 91, version: 2, sha256: 'a'.repeat(64)},
    instance: {memory_mode: 'both', allow_task_context: true, auto_work: true},
  }));
  const before = structuredClone(drafts), writes = [];
  const page = await workshop(t, 1280, drafts, writes, role);
  await page.getByRole('heading', {name: 'Bestand 0'}).waitFor();
  await choose(page, 'Neue Fassung');
  await save(page);
  assert.deepEqual(drafts.slice(0, before.length), before);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].name, stem + '-4');
  assert.match(writes[0].name, /^[a-z0-9._-]{1,80}$/);
  assert.equal(writes[0].expected_version, 0);
  assert.equal(writes[0].derived_from, undefined);
  assert.equal(writes[0].instance, undefined);
});

const endpoint = origin + '/api/agent-studio/blueprints';
const receipt = {id: 100, version: 1, success: true, status: 'saved', snapshot_sha256: 'a'.repeat(64)};

for (const scenario of ['post', 'get', 'failure', 'typing', 'device', 'receipt', 'readback'])
test('a late role save is bound to the same draft and receipt: ' + scenario, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const drafts = [], writes = [];
  const page = await workshop(t, 390, drafts, writes);
  let release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const held = new Promise(resolve => { started = resolve; });
  await page.route(endpoint, async route => {
    const post = route.request().method() === 'POST';
    if (post) {
      const payload = route.request().postDataJSON();
      writes.push(payload);
      drafts.push({...payload, id: 100, version: 1, content_sha256: receipt.snapshot_sha256,
        ...(scenario === 'readback' ? {kind: 'workflow'} : {})});
    }
    if (post === (scenario !== 'get')) { started(); await gate; }
    if (!post) return route.fulfill({json: {blueprints: drafts}});
    if (scenario === 'failure') return route.fulfill({status: 500, json: {detail: 'old error'}});
    return route.fulfill({json: scenario === 'receipt' ? {...receipt, success: false, version: 9, status: 'error'} : receipt});
  });
  await page.locator('#studio-new').click();
  await page.locator('#bp-title').fill('Testrolle Linde');
  await page.locator('#bp-persona').fill('Alter Text');
  await page.locator('#bp-save').click();
  await held;
  const replacing = ['post', 'get', 'failure'].includes(scenario);
  if (replacing) {
    await page.keyboard.press('Escape');
    await choose(page, 'Testrolle Kiefer');
  } else if (scenario === 'typing') {
    await page.locator('#bp-persona').fill('Neuer Text');
  } else if (scenario === 'device') {
    await page.evaluate(() => {
      localStorage.setItem('bach_device_token', 'fictional-other');
      window.dispatchEvent(new StorageEvent('storage', {key: 'bach_device_token'}));
    });
    await page.locator('#bach-device-login-needed').waitFor();
  }
  const status = page.locator('#editor-status');
  const previous = replacing && await status.textContent();
  const done = page.waitForResponse(response => response.url() === endpoint);
  release();
  await (await done).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  if (replacing) {
    assert.equal(await status.textContent(), previous);
    assert.equal(await page.locator('#bp-title').inputValue(), 'Testrolle Kiefer');
    assert.ok(await page.locator('#bp-save').isEnabled());
  } else if (scenario === 'typing') {
    await status.filter({hasText: 'noch nicht gespeichert'}).waitFor();
    assert.equal(await page.locator('#bp-persona').inputValue(), 'Neuer Text');
  } else if (scenario !== 'device') {
    await status.filter({hasText: 'unbestätigt'}).waitFor();
    assert.ok(await page.locator('#bp-save').isDisabled());
  }
  if (scenario !== 'device') assert.ok(await page.locator('#blueprint-editor').isVisible());
  assert.equal(writes.length, 1);
});

test('a delayed initial edit link cannot turn a module draft into a revision', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const drafts = [{id: 7, name: 'other', version: 4, title: 'Andere Rolle', kind: 'role'}], writes = [];
  const page = await workshop(t, 390, drafts, writes);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(endpoint, async route => { await gate; await route.fallback(); }, {times: 1});
  await page.goto(origin + '/agenten/blueprints?tab=roles&edit=7', {waitUntil: 'domcontentloaded'});
  await choose(page, 'Testrolle Kiefer');
  release();
  await page.getByRole('heading', {name: 'Andere Rolle'}).waitFor();
  await save(page);
  assert.deepEqual(writes.map(bp => [bp.name, bp.expected_version]), [[base, 0]]);
});

for (const status of [200, 500]) test('a superseded initial role list cannot replace a saved role: ' + status, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const drafts = [], writes = [];
  const page = await workshop(t, 390, drafts, writes);
  let release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const held = new Promise(resolve => { started = resolve; });
  await page.route(endpoint, async route => {
    started();
    await gate;
    await route.fulfill({status, json: {blueprints: [], detail: 'superseded'}});
  }, {times: 1});
  await page.goto(origin + '/agenten/blueprints?tab=roles&new', {waitUntil: 'domcontentloaded'});
  await held;
  await choose(page, 'Testrolle Linde');
  await save(page);
  const title = page.getByRole('heading', {name: 'Testrolle Linde'});
  await title.waitFor();
  const notice = await page.locator('#studio-status').textContent();
  const done = page.waitForResponse(endpoint);
  release();
  await (await done).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  assert.equal(await page.locator('#studio-status').textContent(), notice);
  assert.ok(await title.isVisible());
  assert.ok(await page.locator('#blueprint-editor').isHidden());
  await choose(page, 'Testrolle Kiefer');
  assert.equal(await page.locator('#bp-name').inputValue(), base + '-2');
  assert.equal(writes.length, 1);
});

test('a module choice waits for the host before enabling the editor and checking receipts', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const drafts = [], writes = [];
  const page = await workshop(t, 390, drafts, writes);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(origin + '/api/gui/capabilities', async route => { await gate; await route.fallback(); });
  await page.goto(origin + '/agenten/blueprints?tab=roles', {waitUntil: 'domcontentloaded'});
  await page.getByRole('button', {name: /Als Entwurf verwenden|Use as a draft/}).click();
  assert.ok(await page.locator('#blueprint-editor').isHidden());
  assert.equal(writes.length, 0);
  release();
  await page.locator('#blueprint-editor').waitFor();
  await page.route(endpoint, async route => {
    if (route.request().method() === 'GET') return route.fallback();
    const payload = route.request().postDataJSON();
    writes.push(payload);
    drafts.push({...payload, id: 100, version: 1, content_sha256: receipt.snapshot_sha256});
    return route.fulfill({json: {...receipt, success: false, status: 'error', version: 222}});
  });
  await page.locator('#bp-save').click();
  await page.locator('#editor-status').filter({hasText: 'unbestätigt'}).waitFor();
  assert.equal(writes.length, 1);
  assert.ok(await page.locator('#bp-save').isDisabled());
});

const corePrompts = {configuration_version: 'fixture', prompts: {role_task_worker: {effective: 'Test'}}};
for (const scenario of ['no prompts', 'missing list', 'invalid prompts', 'legacy', 'legacy rename'])
test('404 requires a working shared host before editing: ' + scenario, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const drafts = [], writes = [];
  const page = await workshop(t, 390, drafts, writes);
  await page.route(origin + '/api/gui/capabilities', route => route.fulfill({status: 404, json: {}}));
  await page.route(origin + '/api/system/core-prompts', route => route.fulfill({
    status: scenario === 'no prompts' ? 404 : 200,
    json: scenario === 'invalid prompts' ? {configuration_version: 'bad', prompts: {}} : corePrompts,
  }));
  let release, started;
  const held = new Promise(resolve => { started = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(endpoint, async route => {
    if (route.request().method() === 'GET') return route.fulfill({
      status: scenario === 'missing list' ? 503 : 200, json: {blueprints: drafts, templates: []},
    });
    writes.push(route.request().postDataJSON());
    drafts.push({...writes[0], id: 100, version: 1});
    started();
    await gate;
    return route.fulfill({json: {id: 100, version: 1}});
  });
  await page.goto(origin + '/agenten/blueprints?tab=roles');
  await page.getByRole('button', {name: /Als Entwurf verwenden|Use as a draft/}).click();
  if (!scenario.startsWith('legacy')) {
    await page.locator('#studio-status').filter({hasText: 'Host nicht bestätigt'}).waitFor();
    assert.ok(await page.locator('#blueprint-editor').isHidden());
    assert.equal(writes.length, 0);
    return;
  }
  await page.locator('#bp-save').click();
  await held;
  await page.locator('#bp-persona').fill('Neuer Text');
  if (scenario === 'legacy rename') await page.locator('#bp-name').fill('new-draft');
  release();
  await page.locator('#editor-status').filter({hasText: 'noch nicht gespeichert'}).waitFor();
  if (scenario === 'legacy rename') assert.equal(await page.locator('#bp-name').inputValue(), 'new-draft');
  assert.equal(await page.locator('#bp-persona').inputValue(), 'Neuer Text');
  assert.equal(writes.length, 1);
});

test('a silent device change during final JSON parsing invalidates the role readback', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const drafts = [], writes = [];
  const page = await workshop(t, 390, drafts, writes);
  await choose(page, 'Testrolle Linde');
  await page.evaluate(() => {
    const json = Response.prototype.json;
    Response.prototype.json = async function() {
      const data = await json.call(this);
      if (this.url.endsWith('/api/agent-studio/blueprints') && data.blueprints?.length) {
        localStorage.setItem('bach_device_token', 'fictional-other');
      }
      return data;
    };
  });
  await page.locator('#bp-save').click();
  await page.locator('#editor-status').filter({hasText: 'unbestätigt'}).waitFor();
  assert.ok(await page.locator('#bp-save').isDisabled());
  for (const [locale, text] of [['en', /^Save unconfirmed/], ['de', /^Speichern unbestätigt/]]) {
    await page.evaluate(value => window.bachI18n.setLocale(value), locale);
    await page.locator('#editor-status').filter({hasText: text}).waitFor();
  }
  assert.equal(await page.getByRole('heading', {name: 'Testrolle Linde'}).count(), 0);
  assert.equal(writes.length, 1);
});

async function sharedWorkshop(t, legacy) {
  const drafts = [], writes = [];
  const page = await workshop(t, 390, drafts, writes);
  await page.route(origin + '/api/gui/capabilities', route => route.fulfill({
    status: legacy ? 404 : 200, json: legacy ? {} : {schema: 'ellmos.gui.capabilities.v1'},
  }));
  await page.route(origin + '/api/system/core-prompts', route => route.fulfill({json: corePrompts}));
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {agents: []}}));
  return {page, drafts, writes};
}

for (const legacy of [false, true]) for (const stage of ['initial', 'save']) for (const extra of ['core-agents', 'core-prompts'])
test(`shared roles check the device after ${extra} during ${stage}, legacy=${legacy}`, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, drafts, writes} = await sharedWorkshop(t, legacy);
  const title = 'Testrolle Linde';
  if (stage === 'initial') drafts.push({id: 7, name: 'sample', kind: 'role', version: 1, title});
  await page.addInitScript(({stage, extra}) => {
    const json = Response.prototype.json;
    let reads = 0;
    Response.prototype.json = async function() {
      const body = await json.call(this);
      if (this.url.endsWith('/api/system/' + extra) && ++reads === (stage === 'save' ? 2 : 1)) {
        await new Promise(resolve => { window.releaseExtra = resolve; });
        localStorage.setItem('bach_device_token', 'fictional-other');
      }
      return body;
    };
  }, {stage, extra});
  await page.goto(origin + '/agenten/blueprints?tab=roles');
  if (stage === 'save') {
    await page.locator('#studio-status').filter({hasText: /Bibliothek geladen|Blueprints/}).waitFor();
    await page.getByRole('button', {name: /Als Entwurf verwenden|Use as a draft/}).click();
    await page.locator('#bp-title').fill(title);
    await page.locator('#bp-save').click();
  }
  await page.waitForFunction(() => !!window.releaseExtra);
  const grid = page.locator('#studio-role-grid');
  assert.ok(!(await grid.textContent()).includes(title));
  await page.evaluate(() => window.releaseExtra());
  await page.waitForLoadState('networkidle');
  assert.ok(!(await grid.textContent()).includes(title));
  assert.doesNotMatch(await page.locator('#studio-status').textContent(), /Blueprint gespeichert/);
  if (stage === 'save') {
    assert.ok(await page.locator('#blueprint-editor').isVisible());
    assert.ok(await page.locator('#bp-save').isDisabled());
  }
  assert.equal(writes.length, stage === 'save' ? 1 : 0);
});

for (const status of [200, 500]) test('shared catalogue ignores late initial HTTP ' + status, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, writes} = await sharedWorkshop(t, false);
  let release, started;
  const gate = new Promise(resolve => { release = resolve; });
  const held = new Promise(resolve => { started = resolve; });
  await page.route(endpoint, async route => {
    started();
    await gate;
    await route.fulfill({status, json: {blueprints: [], templates: [], detail: 'superseded'}});
  }, {times: 1});
  await page.goto(origin + '/agenten/blueprints?tab=roles', {waitUntil: 'domcontentloaded'});
  await held;
  await page.getByRole('button', {name: /Als Entwurf verwenden|Use as a draft/}).click();
  await page.locator('#bp-title').fill('Testrolle Kiefer');
  await save(page);
  const grid = page.locator('#studio-role-grid');
  assert.match(await grid.textContent(), /Testrolle Kiefer/);
  release();
  await page.waitForLoadState('networkidle');
  assert.match(await grid.textContent(), /Testrolle Kiefer/);
  assert.match(await page.locator('#studio-status').textContent(), /Blueprint gespeichert/);
  assert.equal(writes.length, 1);
});

for (const legacy of [false, true]) for (const [label, prompt_text, allowed] of [
  ['embedded NUL', 'Part\u0000Part', false], ['only NUL', '\u0000', false],
  ['unpaired surrogate', '\ud800', false], ['over limit', 'x'.repeat(65537), false],
  ['inline UTF-16 limit', 'Ä'.repeat(65536), true], ['supplementary characters', '🐚'.repeat(32768), true],
]) {
  test('shared inline prompt with ' + label + ' legacy=' + legacy, async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {page, writes} = await sharedWorkshop(t, legacy);
    const {source_revision, ...inline} = template;
    const role = {...inline, prompt_text};
    await page.route(origin + '/api/agenten/library', route => route.fulfill({json: {templates: [role]}}));
    await page.goto(origin + '/agenten/blueprints?tab=roles');
    await page.waitForLoadState('networkidle');
    const choose = page.getByRole('button', {name: /Als Entwurf verwenden|Use as a draft/});
    assert.equal(await choose.count(), allowed ? 1 : 0);
    if (allowed) {
      await choose.press('Enter');
      await page.locator('#bp-persona').waitFor({timeout: 3000});
      assert.ok(await page.locator('#bp-persona').inputValue() === prompt_text);
    } else {
      await page.evaluate(detail => document.dispatchEvent(
        new CustomEvent('ocean-module-role-select', {detail})), role);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await page.locator('#blueprint-editor').isVisible(), false);
    }
    assert.deepEqual(writes, []);
  });
}

for (const query of ['create=team', 'restore=prompts']) {
  for (const [width, lang] of [[320, 'de'], [1440, 'en']]) {
    test('native role library explains an old bookmark without a shared action ' + query + ' at ' + width, async t => {
      if (!browser) return t.skip('Playwright Chromium is unavailable');
      const writes = [], requests = [];
      const page = await workshop(t, width, [], writes, template, 900, lang);
      page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (path.startsWith('/api/system/core-prompts') || path.startsWith('/api/agenten/teams')) requests.push(path);
      });
      await page.goto(origin + '/agenten/blueprints?' + query);
      await page.waitForLoadState('networkidle');
      assert.deepEqual(requests, []);
      assert.equal(await page.locator('#team-editor[open], #prompt-editor[open]').count(), 0);
      assert.equal(await page.locator('#tab-roles').getAttribute('aria-selected'), 'true');
      const status = page.locator('#studio-status');
      assert.ok(await status.isVisible());
      assert.match(await status.textContent(), lang === 'de' ? /auf diesem Host.*Rollen/ : /on this host.*roles/);
      assert.ok(await page.getByRole('button', {name: /Neue Rolle|New role/}).isEnabled());
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 3), false);
      assert.deepEqual(writes, []);
    });
  }
  test('shared role library still opens the original bookmark ' + query, async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const page = await open(t, '/help', {host: 'shared', width: 390});
    await page.route(endpoint, route => route.fulfill({json: {templates: [], blueprints: []}}));
    await page.route(origin + '/api/agenten/teams', route => route.fulfill({json: {teams: []}}));
    await page.route(origin + '/api/system/core-prompts', route => route.fulfill({json: corePrompts}));
    await page.goto(origin + '/agenten/blueprints?' + query);
    const dialog = query === 'create=team' ? '#team-editor' : '#prompt-editor';
    await page.locator(dialog + '[open]').waitFor();
    assert.ok(await page.locator(dialog).isVisible());
  });
}
