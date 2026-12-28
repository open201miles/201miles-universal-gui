import test from 'node:test';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const path = '/api/agent-studio/route-preview';
const sources = [
  {id: 'task-master:pingpong', source: 'module_manifest_role', role_id: 'pingpong', module_id: 'task-master', label: 'PingPong'},
  {id: 'skill:pingpong:pingpong', source: 'skill_frontmatter_role', role_id: 'pingpong', module_id: 'skill:pingpong',
    skill_id: 'pingpong', component_id: 'protocol:test:pingpong', origin: 'frontmatter',
    repository: 'https://github.com/open201miles/skills', skill_sha256: 'e'.repeat(64), label: 'PingPong'},
  {id: 'task-master:review', source: 'module_manifest_role', role_id: 'review', module_id: 'task-master', label: 'Review'},
].map((s, i) => ({...s, source_revision: 'abc'[i].repeat(40), prompt: 'test.md',
  prompt_text: 'Fixture <img src=x>', request: 'Check the fixture', draft_available: true, providers: ['local'], modes: []}));

async function studio(t, lang, width = 1280) {
  const page = await open(t, '/help', {width, host: 'mile201', endpoints: [{path, method: 'POST', available: true}]});
  const requests = [], writes = [], errors = [], drafts = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  page.setDefaultTimeout(5000);
  await page.addInitScript(locale => {
    localStorage.setItem('bach-lang', locale);
    localStorage.setItem('bach_device_token', 'fixture-session');
  }, lang);
  await page.route(origin + '/api/agenten/library', route => route.fulfill({json: {templates: sources}}));
  await page.route(origin + '/api/agent-studio/blueprints**', route => {
    if (route.request().method() === 'GET') {
      const row = route.request().url().endsWith('/17');
      return route.fulfill({json: row ? drafts[0] : {templates: [], blueprints: drafts}});
    }
    const data = route.request().postDataJSON();
    writes.push(data);
    const saved = {...data, id: 17, version: data.expected_version + 1,
      chat_slot_id: 'module-role-17-v' + (data.expected_version + 1), content_sha256: 'a'.repeat(64)};
    drafts.splice(0, drafts.length, saved);
    return route.fulfill({json: {success: true, id: 17, version: saved.version, status: 'saved', snapshot_sha256: saved.content_sha256}});
  });
  await page.route(origin + path, route => {
    const data = route.request().postDataJSON();
    requests.push(data);
    const item = data.role_bindings.find(row => row.id === data.selected) || data.role_bindings[0];
    return route.fulfill({json: {schema: 'mile201.route-preview.v1', authority: 'none', status: 'resolved',
      parts: [{status: 'resolved', authority: 'none', source_ref: item.id, source_revision: item.source_revision,
        style: item.style, reason: data.selected ? 'explicit' : 'intent', skill_id: 'pingpong', skill_state: 'installed', chat_slot_id: 'library-' + 'e'.repeat(64)}]}});
  });
  await page.goto(origin + '/agenten/blueprints?tab=roles');
  return {page, requests, writes, drafts};
}

for (const lang of ['de', 'en']) test('combine two roles and choose one exact installed carrier in ' + lang, async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {page, requests, writes} = await studio(t, lang, lang === 'de' ? 380 : 1280);
  const scope = page.locator('#agent-library');
  await scope.locator('summary').click();
  await scope.locator('[data-role-choice]').first().waitFor();
  assert.equal(await scope.locator('[data-role-choice]').count(), 3);
  assert.equal(await scope.locator('img').count(), 0);
  await scope.locator('[data-role-choice]').nth(1).check();
  await scope.locator('[data-role-style]').nth(1).selectOption('brief');
  await scope.locator('[data-role-choice]').nth(2).check();
  await scope.locator('[data-role-task]').fill('PingPong');
  await scope.locator('[data-role-preview]').click();
  const link = scope.locator('[data-role-chat]');
  await link.waitFor();
  assert.equal(await link.getAttribute('href'), '/chat?role=' + 'library-' + 'e'.repeat(64));
  assert.equal(requests.length, 1);
  assert.equal(writes.length, 0);
  assert.deepEqual(requests[0].role_bindings.map(x => x.id), sources.slice(1).map(x => x.id));
  assert.match(await scope.innerText(), lang === 'de' ? /Werkzeugrechte/ : /tool permissions/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
  await scope.locator('[data-role-task]').fill('Different');
  assert.equal(await link.count(), 0);
  await scope.locator('[data-role-title]').fill('River');
  await scope.locator('[data-role-save]').click();
  await page.locator('[data-compose="17"]').waitFor();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].title, 'River');
  assert.equal(writes[0].role_bindings[0].style, 'brief');
  assert.ok(!JSON.stringify(writes[0]).includes('Fixture'));
  assert.ok(!('auto_work' in writes[0]) && !('permissions' in writes[0]));
  await page.locator('[data-compose="17"]').click();
  await scope.locator('[data-role-choice]').last().waitFor();
  assert.equal(await scope.locator('[data-role-choice]:checked').count(), 2);
  assert.equal(await scope.locator('[data-role-style]').nth(1).inputValue(), 'brief');
  await scope.locator('[data-role-choice]').nth(1).uncheck();
  await scope.locator('[data-confirm-role-change]').check();
  await scope.locator('[data-role-save]').click();
  await page.locator('a[href="/chat?role=module-role-17-v2"]').waitFor();
  assert.equal(writes[1].confirm_role_change, 'a'.repeat(64));
  assert.equal(writes[1].name, writes[0].name);
});

test('changing the device cancels an unsubmitted choice and never sends it to the next owner', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {page, writes, requests} = await studio(t, 'de');
  const scope = page.locator('#agent-library');
  await scope.locator('summary').click();
  await scope.locator('[data-role-choice]').first().check();
  await scope.locator('[data-role-title]').fill('Only mine');
  await page.evaluate(() => localStorage.setItem('bach_device_token', 'different'));
  await scope.locator('[data-role-save]').click();
  await page.waitForFunction(() => !document.querySelector('[data-role-title]')?.value);
  assert.equal(requests.length + writes.length, 0);
});

test('role links and chat history stay on one source and never fall back to general chat', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const slot = 'library-' + 'e'.repeat(64);
  const calls = [], sent = [], keys = [];
  const page = await open(t, '/help', {host: 'mile201', width: 380, endpoints: [
    {path, method: 'POST', available: true}, {path: '/api/chat-control/history', method: 'GET', available: true},
  ]});
  page.setDefaultTimeout(5000);
  await page.route(origin + '/api/chat-control/readiness?**', r => {
    const id = new URL(r.request().url()).searchParams.get('chat_id');
    calls.push(id);
    return r.fulfill({json: {ok: true, chat_id: id, load_required: false, readiness_state: 'ready',
      role_context: {title: 'PingPong', sources: ['skill:pingpong:pingpong']}}});
  });
  await page.route(origin + '/api/chat-control/history?**', r => {
    keys.push(new URL(r.request().url()).searchParams.get('slot_id'));
    return r.fulfill({json: {ok: true, sessions: [], has_more: false}});
  });
  await page.route(origin + '/api/chat-control/chat', r => {
    const body = r.request().postDataJSON();
    sent.push(body);
    return r.fulfill({json: {ok: true, chat_id: body.chat_id, answer: 'Synthetic answer'}});
  });
  await page.goto(origin + '/chat?role=' + slot);
  const view = page.locator('[data-mile201-chat]');
  await view.locator('[data-role-context]').filter({hasText: 'PingPong'}).waitFor();
  await view.locator('[data-input]').fill('A request');
  await view.locator('[data-send]').click();
  await view.getByText('Synthetic answer', {exact: true}).first().waitFor();
  await view.locator('[data-new]').click();
  await page.waitForFunction(() => !!document.querySelector('[data-mile201-chat] [data-input]'));
  assert.ok(calls.length >= 2 && calls.every(id => id.startsWith('slot:' + slot + ':')));
  assert.ok(keys.length && keys.every(id => id === slot));
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], {chat_id: calls[0], prompt: 'A request'});
  await page.goto(origin + '/chat?role=' + slot + '&role=other');
  await view.locator('[data-role-error]').waitFor();
  assert.ok(calls.every(id => id.startsWith('slot:' + slot + ':')));
});

test('direct skill draft retains source type and exact pin', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {page, writes} = await studio(t, 'de');
  await page.locator('#ocean-role-socket-list button').nth(1).click();
  await page.locator('#blueprint-editor').waitFor();
  await page.locator('#blueprint-editor button[type="submit"]').first().click();
  await page.waitForFunction(() => !document.querySelector('#blueprint-editor[open]'));
  assert.equal(writes.length, 1);
  assert.equal(writes[0].module_role_origin.source, 'skill_frontmatter_role');
  assert.equal(writes[0].module_role_origin.source_revision, 'b'.repeat(40));
});

for (const [lang, action, invalid] of [
  ['de', 'preview', false], ['en', 'preview', true], ['de', 'save', false], ['en', 'save', false],
]) test('discard the previous chat while checking a ' + action + ' in ' + lang, async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {page} = await studio(t, lang);
  const scope = page.locator('#agent-library');
  await scope.locator('summary').click();
  await scope.locator('[data-role-choice]').nth(0).check();
  await scope.locator('[data-role-choice]').nth(1).check();
  await scope.locator('[data-role-title]').fill('River');
  await scope.locator('[data-role-task]').fill('PingPong');
  await scope.locator('[data-role-selection]').selectOption(sources[1].id);
  await scope.locator('[data-role-preview]').click();
  const link = scope.locator('[data-role-chat]');
  await link.waitFor();
  const target = origin + (action === 'save' ? '/api/agent-studio/blueprints' : path);
  const gate = Promise.withResolvers();
  await page.route(target, async route => {
    await gate.promise;
    if (!invalid) return route.fulfill({status: 409, json: {detail: 'agent_role_source_changed'}});
    return route.fulfill({json: {schema: 'mile201.route-preview.v1', authority: 'none', status: 'resolved',
      parts: [{status: 'resolved', authority: 'none', source_ref: sources[1].id, source_revision: 'f'.repeat(40),
        style: 'neutral', reason: 'explicit', skill_id: 'pingpong', skill_state: 'installed',
        chat_slot_id: 'library-' + 'e'.repeat(64)}]}});
  });
  const requested = page.waitForRequest(target);
  await scope.locator('[data-role-' + action + ']').click();
  await requested;
  const pending = await link.count();
  gate.resolve();
  await scope.locator('[data-role-notice]').waitFor();
  assert.ok((await scope.locator('[data-role-notice]').innerText()).trim());
  assert.equal(await link.count(), 0, 'a stale source must not open another chat');
  assert.equal(pending, 0, 'hide the previous decision before contacting the host');
});

for (const entry of ['activate', 'card']) test('require a permission dialog for a library role via ' + entry, async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {page} = await studio(t, entry === 'card' ? 'en' : 'de');
  const core = {schema: 'bach.core-system-agents.v1', agents: [], configuration_version: 'a'};
  let attempts = 0;
  await page.route(origin + '/api/system/core-agents', r => r.fulfill({json: core}));
  await page.route(origin + '/api/chat-provider', r => r.fulfill({json: {
    schema: 'mile201.chat-provider.v1', editable: true, available: true, reason_code: null,
    selected: {backend: 'lmstudio', model: 'test'}, backends: [],
  }}));
  await page.route(origin + '/api/agent-studio/blueprints/17/materialize', r => {
    attempts++;
    return r.fulfill({status: 409, json: {detail: 'unexpected_materialization'}});
  });
  const scope = page.locator('#agent-library');
  await scope.locator('summary').click();
  await scope.locator('[data-role-choice]').nth(0).check();
  await scope.locator('[data-role-choice]').nth(1).check();
  await scope.locator('[data-role-title]').fill('River');
  await scope.locator('[data-role-save]').click();
  await scope.locator('[data-role-activate]').waitFor();
  const card = page.locator('[data-instance="17"]');
  if (entry === 'activate') {
    await scope.locator('[data-role-activate]').click();
    await scope.locator('[data-role-notice]').waitFor();
  } else {
    await card.click();
    await page.locator('#studio-status[data-error="true"]').waitFor();
  }
  assert.equal(attempts, 0, 'a host with no permission choices must receive no setup request');
  Object.assign(core, {memory_modes: ['none', 'private'], memory_unavailable_reason: null, task_context_supported: true});
  await card.click();
  await page.locator('dialog.agent-panel[open]').waitFor();
  assert.equal(await page.locator('[data-memory-mode]').inputValue(), 'none');
  assert.equal(await page.locator('[data-allow-task-context]').isChecked(), false);
  assert.equal(attempts, 0);
});

for (const language of ['de', 'en']) test('a fresh role chat explains its assignment without changing history or the prompt in ' + language, async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 360, endpoints: [{path, method: 'POST', available: true}]});
  if (language === 'en') await page.addInitScript(() => localStorage.setItem('bach-lang', 'en'));
  const slot = 'library-' + 'e'.repeat(64), source = 'skill:pingpong:pingpong', sent = [];
  let wrong = false;
  await page.route(origin + '/api/chat-control/readiness?**', r => r.fulfill({json: {
    ok: true, chat_id: new URL(r.request().url()).searchParams.get('chat_id'), load_required: false, readiness_state: 'ready',
    role_context: {title: 'PingPong', sources: [source]},
  }}));
  await page.route(origin + '/api/chat-control/chat', r => {
    const body = r.request().postDataJSON();
    sent.push(body);
    if (sent.length === 3) return r.fulfill({status: 503, json: {detail: 'agent_role_dispatch_unavailable'}});
    return r.fulfill({json: {ok: true, chat_id: body.chat_id, answer: 'Reply ' + sent.length,
      route: {source_ref: source, source_revision: 'b'.repeat(40), status: 'resolved', reason: 'explicit', authority: 'none'},
      role_assignment: {source_ref: wrong ? 'skill:other:other' : source, source_revision: 'b'.repeat(40), reason: 'explicit',
        backend: 'ollama', model: '<em>demo</em>', controller: 'agents-heart', selector: 'clutch',
        id: '26f51332-614c-4738-9498-2b55fb942407'}}});
  });
  await page.goto(origin + '/chat?role=' + slot);
  const view = page.locator('[data-mile201-chat]'), detail = view.locator('[data-role-assignment]');
  await view.locator('[data-role-context]').filter({hasText: 'PingPong'}).waitFor();
  for (let i = 1; i <= 3; i++) {
    await view.locator('[data-input]').fill('Question ' + i);
    await view.locator('[data-send]').click();
    if (i === 3) break;
    await view.getByText('Reply ' + i, {exact: true}).first().waitFor();
    assert.equal(await detail.count(), 1);
    await detail.first().locator('summary').click();
    assert.match(await detail.innerText(), language === 'de' ? /Fachrolle/ : /Role/);
    assert.match(await detail.innerText(), /<em>demo<\/em>/);
    assert.match(await detail.innerText(), /agents-heart/);
    assert.match(await detail.innerText(), /clutch/);
    assert.equal(await detail.locator('em').count(), 0);
    assert.doesNotMatch(await view.innerText(), /skill:other:other/);
    wrong = true;
  }
  await view.locator('[data-status][data-error="true"]').waitFor({timeout: 5000});
  assert.match(await view.locator('[data-status]').innerText(), language === 'de' ? /Rollensteuerung/ : /role controller/i);
  assert.equal(await view.locator('[data-input]').inputValue(), 'Question 3');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  assert.equal(sent.length, 3);
  assert.ok(sent.every((row, i) => row.prompt === 'Question ' + (i + 1) && Object.keys(row).length === 2));
  await view.locator('[data-new]').click();
  assert.equal(await detail.count(), 0);
});

test('a chat reopened from history ignores transient assignment fields and retains both replies', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const chat = 'slot:buddha_chat:' + '7'.repeat(32);
  const page = await open(t, '/help', {host: 'mile201', width: 380, endpoints: [
    {path: '/api/chat-control/history', method: 'GET', available: true},
  ]});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.route(origin + '/api/chat-control/readiness?**', r => r.fulfill({json: {
    ok: true, chat_id: new URL(r.request().url()).searchParams.get('chat_id'), load_required: false, readiness_state: 'ready',
  }}));
  await page.route(origin + '/api/chat-control/history?**', r => {
    const id = new URL(r.request().url()).searchParams.get('chat_id');
    const data = id ? {chat_id: chat, turns: [
      {sequence: 1, prompt: 'First question', answer: 'First reply', created_at: null, assignment: {model: 'Partial'}},
      {sequence: 2, prompt: 'Second question', answer: 'Second reply', created_at: null, assignment: {
        source: 'Unconfirmed', revision: 'a'.repeat(40), model: 'Unconfirmed', coordinated: true,
        reason: 'explicit', backend: 'ollama',
      }},
    ]} : {sessions: [{chat_id: chat, title: 'Archived chat', turn_count: 2, updated_at: null}]};
    return r.fulfill({json: {ok: true, has_more: false, ...data}});
  });
  await page.goto(origin + '/chat');
  const view = page.locator('[data-mile201-chat]');
  const history = view.locator('details[data-history]');
  if (!await history.evaluate(el => el.open)) await history.locator('summary').click();
  await history.getByText('Archived chat', {exact: true}).click();
  for (const text of ['First reply', 'Second reply']) await view.getByText(text, {exact: true}).first().waitFor();
  assert.equal(await view.locator('[data-role-assignment]').count(), 0);
  assert.doesNotMatch(await view.innerText(), /Unconfirmed|Partial|agents-heart|clutch/);
  assert.deepEqual(errors, []);
});

for (const lang of ['de', 'en']) test('show a gap, suggestions and a verified skill separately for ' + lang, async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {page, writes} = await studio(t, lang, lang === 'de' ? 320 : 1280);
  const scope = page.locator('#agent-library');
  await scope.locator('summary').click();
  for (const index of [0, 1]) await scope.locator('[data-role-choice]').nth(index).check();
  await scope.locator('[data-role-task]').fill('ListenSync prüfen und $pingpong');
  const parts = sources.slice(0, 2).map((s, i) => ({
    status: 'resolved', authority: 'none', source_ref: s.id, source_revision: s.source_revision, style: 'neutral',
    reason: i ? 'explicit' : 'intent', skill_id: s.skill_id ?? null, skill_state: i ? 'installed' : 'no_endpoint',
    skill_review: {state: i ? 'verified' : 'no_endpoint', candidates: i ? [] : ['pingpong'], authority: 'none'},
    chat_slot_id: 'library-' + 'ef'[i].repeat(64),
  }));
  await page.route(origin + path, r => r.fulfill({json: {
    schema: 'mile201.route-preview.v1', authority: 'none', status: 'split', parts,
  }}));
  await scope.locator('[data-role-preview]').click();
  await scope.locator('[data-role-chat]').first().waitFor();
  const review = scope.locator('[data-skill-review]');
  assert.equal(await review.count(), 2);
  assert.match(await review.first().innerText(), lang === 'de' ? /Kein direkter Skill/ : /No direct skill/);
  assert.match(await review.first().innerText(), /\$pingpong/);
  assert.match(await review.last().innerText(), lang === 'de' ? /ControlCenter bestätigt/ : /ControlCenter confirms/);
  assert.equal(await review.locator('a,button').count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), true);
  assert.equal(writes.length, 0);
});

test('unverified sources, mixed parts and invented endpoint rights fail closed', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {page, writes} = await studio(t, 'en');
  const scope = page.locator('#agent-library');
  await scope.locator('summary').click();
  await scope.locator('[data-role-choice]').first().check();
  await scope.locator('[data-role-task]').fill('ListenSync');
  const common = {status: 'resolved', authority: 'none', source_ref: sources[0].id,
    source_revision: sources[0].source_revision, style: 'neutral', skill_id: null, skill_state: 'no_endpoint',
    reason: 'intent', chat_slot_id: 'library-' + 'e'.repeat(64)};
  const normal = {state: 'no_inventory', candidates: [], authority: 'none'};
  for (const change of [{state: 'verified'}, {authority: 'write'}, {candidates: ['pingpong']},
    {state: 'no_endpoint', candidates: ['hidden']}, {state: 'unknown'}]) {
    const parts = [{...common, skill_review: normal}, {...common, skill_review: {...normal, ...change}}];
    await page.route(origin + path, r => r.fulfill({json: {
      schema: 'mile201.route-preview.v1', authority: 'none', status: 'split', parts,
    }}), {times: 1});
    await scope.locator('[data-role-task]').fill('Test ' + JSON.stringify(change));
    await scope.locator('[data-role-preview]').click();
    await scope.getByText(/selection could not be verified/).waitFor();
    assert.equal(await scope.locator('[data-role-chat], [data-skill-review]').count(), 0);
  }
  assert.ok(!writes.length);
});

test('role previews require one stable chat per binding and respect explicit selection', async t => {
  if (!browser) return t.skip('Chromium unavailable');
  const {page, writes} = await studio(t, 'en');
  const scope = page.locator('#agent-library');
  await scope.locator('summary').click();
  for (const index of [0, 1]) await scope.locator('[data-role-choice]').nth(index).check();
  const [a, b] = sources.slice(0, 2).map((s, i) => ({
    status: 'resolved', authority: 'none', source_ref: s.id, source_revision: s.source_revision, style: 'neutral',
    reason: 'explicit', skill_id: s.skill_id ?? null, skill_state: i ? 'installed' : 'no_endpoint',
    skill_review: {state: i ? 'verified' : 'no_endpoint', candidates: [], authority: 'none'},
    chat_slot_id: 'library-' + 'ef'[i].repeat(64),
  }));
  const cases = [
    [[a, {...b, chat_slot_id: a.chat_slot_id}]], [[b, {...b, chat_slot_id: a.chat_slot_id}]],
    [[{...b, chat_slot_id: [b.chat_slot_id]}]], [[b], {ok: false}], [[b], {success: false}],
    [[{...b, success: 1}]], [[{...b, skill_review: {...b.skill_review, ok: false}}]],
    [[b], {status: 'missing'}], [[a, b], {status: 'resolved'}],
    [[{...b, skill_state: 'no_endpoint', skill_review: undefined}]],
    [[{...b, status: 'clarify', skill_review: undefined}]],
    [[b], {}, a.source_ref], [[a, b], {}, b.source_ref],
  ];
  let json;
  await page.route(origin + path, r => r.fulfill({json}));
  const failed = [];
  for (const [i, [parts, extra, selected]] of cases.entries()) {
    json = {schema: 'mile201.route-preview.v1', authority: 'none',
      status: parts.length > 1 ? 'split' : parts[0].status, parts, ...extra};
    await scope.locator('[data-role-selection]').selectOption(selected ?? '');
    await scope.locator('[data-role-task]').fill('Case ' + i);
    await scope.locator('[data-role-preview]').click();
    await scope.locator('[data-role-chat], [data-role-result] li').or(
      scope.getByText(/selection could not be verified/)).first().waitFor({timeout: 3000});
    if (await scope.locator('[data-role-chat], [data-skill-review]').count()
        || !await scope.getByText(/selection could not be verified/).count()) failed.push(i);
  }
  assert.deepEqual(failed, []);
  assert.equal(writes.length, 0);
  // A repeated request for the same binding can share the same history.
  json = {schema: 'mile201.route-preview.v1', authority: 'none', status: 'split', parts: [b, b]};
  await scope.locator('[data-role-selection]').selectOption('');
  await scope.locator('[data-role-task]').fill('$pingpong and $pingpong');
  await scope.locator('[data-role-preview]').click();
  await scope.locator('[data-role-chat]').nth(1).waitFor({timeout: 3000});
});
