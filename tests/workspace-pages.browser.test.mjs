import assert from 'node:assert/strict';
import test from 'node:test';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

// Start on a local page so the following handlers apply before the first
// request from the page under test. Exercise the built UI, including dialogs.
async function nativePage(t, options = {}) {
  const calls = [], errors = [];
  const page = await open(t, '/help', {host: 'mile201', calls, ...options});
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => {
    assert.deepEqual(errors, []);
    assert.deepEqual(calls.filter(path => path.startsWith('/api/') && !path.startsWith('/api/gui/')), []);
  });
  return page;
}

async function checkPage(page, title) {
  await page.getByRole('heading', {name: title, level: 1, exact: true}).waitFor();
  assert.equal(await page.locator('main h1').count(), 1);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}

test('tasks handle edits, a version conflict and a readback at the sidebar cutoff', async (t) => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await nativePage(t, {width: 861, height: 768});
  const writes = [];
  let row;
  await page.route(origin + '/api/tasks**', async route => {
    const req = route.request();
    if (req.method() === 'GET') {
      return route.fulfill({json: new URL(req.url()).pathname === '/api/tasks'
        ? {ok: true, tasks: row ? [row] : []} : {ok: true, task: row}});
    }
    const values = req.postDataJSON();
    writes.push({method: req.method(), values});
    if (req.method() === 'POST') {
      row = {id: 918, version: 1, ...values};
    } else {
      if (values.expected_version !== row.version) return route.fulfill({status: 409, json: {}});
      const {expected_version, ...changes} = values;
      row = {...row, ...changes, version: expected_version + 1};
    }
    return route.fulfill({json: {ok: true, task: row}});
  });
  await page.goto(origin + '/tasks?new=1');
  const board = page.locator('[data-mile201-tasks]');
  const dialog = board.locator('dialog[open]');
  const title = dialog.locator('[name=title]');
  await title.fill('Rückfragen <prüfen>');
  await dialog.locator('[data-save]').click();
  await dialog.locator('[data-confirmation]').filter({hasText: 'erstellt.'}).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('task'), '918');
  await dialog.locator('[data-toggle]').click();
  await dialog.locator('[data-reopen]').waitFor();
  assert.equal(row.status, 'done');
  await dialog.locator('[data-toggle]').click();
  await dialog.locator('[data-finish]').waitFor();
  assert.equal(row.status, 'open');
  await page.keyboard.press('Escape');
  const link = board.locator('[data-task-link="918"]');
  await link.waitFor();
  assert.equal(await link.locator('strong').textContent(), 'Rückfragen <prüfen>');
  await checkPage(page, 'Aufgaben');
  assert.ok(await link.evaluate(el => el.scrollWidth <= el.clientWidth));
  await link.click();
  await title.fill('Mein Entwurf');
  row = {...row, title: 'Parallel bearbeitet', version: 4};
  await dialog.locator('[data-save]').click();
  await dialog.locator('[data-reload]').waitFor();
  assert.equal(await title.inputValue(), 'Mein Entwurf');
  assert.equal(row.title, 'Parallel bearbeitet');
  assert.equal(writes.at(-1).values.expected_version, 3);
  assert.deepEqual(writes.map(item => item.method), ['POST', 'PATCH', 'PATCH', 'PATCH']);
  await dialog.locator('[data-reload]').click();
  await page.waitForFunction(() => document.querySelector('[data-mile201-tasks] dialog [name=title]')?.value === 'Parallel bearbeitet');
  await page.keyboard.press('Escape');
  await page.setViewportSize({width: 320, height: 640});
  await checkPage(page, 'Aufgaben');
});

test('an agent links to its own tasks and can be removed when the host allows it', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201'});
  const task = (id, assignee) => ({id, version: 1, title: 'Aufgabe ' + id, description: '', status: 'open', priority: 'normal', assignee});
  await page.route(origin + '/api/tasks**', route => route.fulfill({json: {ok: true, tasks: [task(1, 'system-blueprint-3'), task(2, '')]}}));
  await page.goto(origin + '/tasks?assigned_slot=system-blueprint-3');
  const board = page.locator('[data-mile201-tasks]');
  await board.locator('[data-task-link="1"]').waitFor();
  assert.equal(await board.locator('[data-task-link="2"]').count(), 0);
  await board.locator('[data-new]').click();
  assert.equal(await board.locator('dialog[open] [name=assignee]').inputValue(), 'system-blueprint-3');

  const role = (id, instance) => ({id, instance, version: 1, kind: 'role', name: 'rolle-' + id, title: 'Rolle ' + id, description: '', persona_role: 'task_worker', contractus: {}});
  const agent = (id, changes) => ({id: 'system-blueprint-' + id, blueprint_id: id, name: 'Agent ' + id, ...changes});
  await page.route(origin + '/api/agent-studio/**', route => route.fulfill({json: {blueprints: [role(3, agent(3, {deletable: true, running: false})), role(4, agent(4, {deletable: true, running: true})), role(5, agent(5, {running: false}))], templates: [], tools: [], presets: []}}));
  await page.route(origin + '/api/agenten/teams', route => route.fulfill({json: {teams: []}}));
  await page.route(origin + '/api/capabilities/skills', route => route.fulfill({json: {skills: []}}));
  await page.route(origin + '/api/system/**', route => route.fulfill({json: {configuration_version: 'v', prompts: {}, agents: []}}));
  await page.goto(origin + '/agenten/blueprints?tab=roles');
  await page.locator('[data-instance="3"]').waitFor();
  assert.deepEqual(await page.locator('[data-delete]').evaluateAll(items => items.map(item => item.dataset.delete)), ['3']);
  const question = page.waitForEvent('dialog');
  const click = page.locator('[data-delete="3"]').click();
  const dialog = await question;
  assert.equal(dialog.message(), 'Rolle „Rolle 3“ und den eingerichteten Agenten „Agent 3“ entfernen?');
  await dialog.dismiss();
  await click;
});

test('native chat opens a stored conversation and continues it with the original id', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const history = '/api/chat-control/history';
  const page = await nativePage(t, {endpoints: [{method: 'GET', path: history, available: true}]});
  const chatId = 'slot:buddha_chat:' + 'c'.repeat(32);
  const sent = [];
  await page.route(origin + '/api/chat-control/**', route => {
    const req = route.request();
    const {pathname, searchParams} = new URL(req.url());
    const chat_id = searchParams.get('chat_id');
    if (pathname === history) {
      return route.fulfill({json: chat_id
        ? {ok: true, chat_id, has_more: false, turns: [{sequence: 1, prompt: 'Frage', answer: 'Erste Antwort'}]}
        : {ok: true, has_more: false, sessions: [{chat_id: chatId, title: 'Rückfragen', turn_count: 1, updated_at: null}]}});
    }
    if (pathname === '/api/chat-control/readiness') {
      return route.fulfill({json: {ok: true, chat_id, readiness_state: 'ready', load_required: false}});
    }
    if (pathname !== '/api/chat-control/chat' || req.method() !== 'POST') return route.abort();
    sent.push(req.postDataJSON());
    return route.fulfill({json: {ok: true, chat_id: sent.at(-1).chat_id, answer: 'Zweite Antwort'}});
  });
  await page.goto(origin + '/chat');
  await checkPage(page, 'Chat');
  const chat = page.locator('[data-mile201-chat]');
  await chat.locator('[data-sessions]').getByText('Rückfragen', {exact: true}).click();
  await chat.locator('[data-log]').getByText('Erste Antwort').waitFor();
  const input = chat.locator('[data-input]');
  await input.fill('Nächster Schritt');
  await input.press('Shift+Enter');
  assert.equal(sent.length, 0);
  assert.ok((await input.inputValue()).endsWith('\n'));
  await input.fill('Wie weiter?');
  await chat.locator('[data-send]').click();
  await chat.locator('[data-log]').getByText('Zweite Antwort').waitFor();
  assert.deepEqual(sent, [{chat_id: chatId, prompt: 'Wie weiter?'}]);
  assert.equal(await chat.locator('[data-log] [data-message]').count(), 4);
  assert.equal(await input.inputValue(), '');
  assert.equal(await page.evaluate(() =>
    [location.href, JSON.stringify(localStorage), JSON.stringify(sessionStorage)].some(value => value.includes('Wie weiter?'))), false);
});

test('slot errors clear stale data and module refresh only runs on request', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await nativePage(t, {width: 390, height: 844, theme: 'light'});
  let ok = true;
  await page.route(origin + '/api/slots', route => ok
    ? route.fulfill({json: {ok, slots: {worker_background: {enabled: true, mode: 'safe', model: 'lokal'}}}})
    : route.fulfill({status: 503, json: {}}));
  await page.goto(origin + '/agenten/running');
  await checkPage(page, 'Deine Agenten');
  const slots = page.locator('[data-native-agent-slots]');
  await slots.getByText('Hintergrund-Worker').waitFor();
  assert.equal(await page.locator('[data-shared-agent-runtime]').isVisible(), false);
  ok = false;
  await slots.locator('[data-slots-retry]').click();
  await slots.getByText('Erneut laden').waitFor();
  assert.equal(await slots.locator('[data-slots-list] li').count(), 0);

  const methods = [];
  await page.route(origin + '/api/modules**', async route => {
    const req = route.request();
    methods.push([req.method(), new URL(req.url()).pathname]);
    const modules = [{id: 'usmc', status: 'available'}, {id: 'ticket-master', status: 'unavailable'}];
    return route.fulfill({json: {ok: true, modules}});
  });
  await page.goto(origin + '/modules');
  await checkPage(page, 'Module');
  await page.locator('#module-list > li').nth(1).waitFor();
  await page.locator('#module-query').fill('usmc');
  assert.equal(await page.locator('#module-list > li:visible').count(), 1);
  assert.deepEqual(methods, [['GET', '/api/modules']]);
  const refreshed = page.waitForResponse(origin + '/api/modules/refresh');
  await page.locator('#module-reload').click();
  assert.equal((await refreshed).status(), 200);
  assert.deepEqual(methods[1], ['POST', '/api/modules/refresh']);
});

test('module actions confirm once, discard previews, and wait for catalog readback after a timeout', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const endpoints = [
    {method: 'GET', path: '/api/modules/catalog', available: true},
    ...['install', 'remove'].flatMap(action => ['preview', 'apply'].map(phase => ({
      method: 'POST', path: `/api/modules/${action}/${phase}`, available: true,
    }))),
  ];
  const page = await nativePage(t, {endpoints, width: 390, height: 844});
  await page.addInitScript(() => localStorage.setItem('bach_device_token', 'browser-test-device'));
  let state = 'absent', nextApply = 200, noop = false, incomplete = false, tokenCount = 0, refreshes = 0;
  const posts = [];
  const pin = {kind: 'commit', value: 'abc123'};
  await page.route(origin + '/api/modules**', async route => {
    const request = route.request();
    const [, , , action, phase] = new URL(request.url()).pathname.split('/');
    if (action === 'catalog') {
      return route.fulfill({json: {ok: true, modules: [
        {catalog_id: 'usmc', name: 'Testmodul', pin, state, actions: [state === 'absent' ? 'install' : 'remove']},
        {catalog_id: 'other', state: 'modified', pin, actions: [], reason: 'Manuell verändert'},
      ]}});
    }
    if (!phase) {
      if (action === 'refresh') refreshes++;
      return route.fulfill({json: {ok: true, modules: state === 'installed' ? [{id: 'usmc', status: 'available'}] : []}});
    }
    const headers = await request.allHeaders();
    posts.push({action, phase, body: request.postDataJSON(), origin: headers.origin, auth: headers.authorization});
    const report = {module: {id: 'usmc'}, action, pin, target: '<modules>/usmc',
      receipt_path: '<workspace>/receipts/usmc.json', result: 'ready'};
    if (phase === 'preview') {
      return route.fulfill({json: noop ? {...report, result: 'noop'} :
        {...report, preview_token: 'preview-' + ++tokenCount}});
    }
    if (nextApply !== 200) return route.fulfill({status: nextApply, json: {}});
    if (incomplete) return route.fulfill({json: {...report, result: 'installed', receipt_path: undefined}});
    state = action === 'install' ? 'installed' : 'absent';
    return route.fulfill({json: {...report, result: action === 'install' ? 'installed' : 'removed'}});
  });
  await page.goto(origin + '/modules');
  const row = page.locator('[data-catalog-id="usmc"]');
  const install = row.getByRole('button', {name: 'Installieren', exact: true});
  const remove = row.getByRole('button', {name: 'Entfernen', exact: true});
  const dialog = page.getByRole('dialog');
  await install.waitFor();
  await page.locator('#module-query').fill('usmc');
  await install.evaluate(button => { button.click(); button.click(); });
  await dialog.getByRole('heading', {name: 'Installation prüfen'}).waitFor();
  assert.equal(await dialog.getByText('<modules>/usmc', {exact: true}).textContent(), '<modules>/usmc');
  assert.equal(await dialog.getByText(pin.value, {exact: true}).count(), 1);
  assert.equal(await dialog.getByRole('button', {name: 'Abbrechen'}).evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state: 'hidden'});
  assert.equal(await install.evaluate(el => el === document.activeElement), true);
  assert.equal(posts.length, 1);

  noop = true;
  await install.click();
  await page.getByText('Bereits installiert', {exact: true}).waitFor();
  assert.equal(await dialog.count(), 0);
  noop = false;
  nextApply = 409;
  await install.click();
  await dialog.getByRole('button', {name: 'Jetzt installieren'}).evaluate(button => { button.click(); button.click(); });
  await page.getByText(/Erstelle eine neue Vorschau/).waitFor();
  nextApply = 200;
  await install.click();
  await dialog.getByRole('button', {name: 'Jetzt installieren'}).click();
  await remove.waitFor();
  assert.equal(await page.locator('#module-query').inputValue(), 'usmc');
  assert.equal(await page.locator('[data-catalog-id="other"]').count(), 0);
  await page.locator('#module-list > li').waitFor();

  nextApply = 504;
  await remove.click();
  await dialog.getByRole('heading', {name: 'Entfernen prüfen'}).waitFor();
  await dialog.getByRole('button', {name: 'Jetzt entfernen'}).click();
  const ongoing = 'Vorgang läuft weiter. Prüfe den Modulstatus erneut.';
  await row.getByText(ongoing, {exact: true}).waitFor();
  const recheck = async () => {
    await page.getByRole('button', {name: 'Module erneut prüfen'}).click();
    await page.locator('#module-catalog-list[aria-busy="false"]').waitFor();
  };
  await recheck();
  await row.getByText(ongoing, {exact: true}).waitFor();
  assert.equal(await remove.count(), 0);
  state = 'absent';
  await recheck();
  await install.waitFor();
  assert.equal(refreshes, 2);

  // A 2xx answer without a complete receipt is never reported as success and keeps the module locked.
  nextApply = 200;
  incomplete = true;
  await install.click();
  await dialog.getByRole('button', {name: 'Jetzt installieren'}).click();
  await row.getByText('Das Ergebnis ist unklar. Prüfe den Modulstatus erneut.', {exact: true}).waitFor();
  assert.equal(await page.getByText('Modul wurde installiert.', {exact: true}).count(), 0);
  assert.equal(await install.count(), 0);
  incomplete = false;
  state = 'installed';
  await recheck();
  await remove.waitFor();
  state = 'absent';
  await recheck();
  await install.waitFor();

  await install.click();
  await dialog.getByRole('button', {name: 'Jetzt installieren'}).click();
  await remove.click();
  await dialog.getByRole('button', {name: 'Jetzt entfernen'}).click();
  await install.waitFor();
  assert.deepEqual(posts.filter(post => post.phase === 'apply').map(post => post.body.preview_token),
    ['preview-2', 'preview-3', 'preview-4', 'preview-5', 'preview-6', 'preview-7']);
  assert.ok(posts.every(post => post.origin === origin && post.auth === 'Bearer browser-test-device'));
  assert.ok(posts.every(post => post.body.catalog_id === 'usmc'));
});

test('an AI answer can be reported without anything leaving the app', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const chatId = 'slot:buddha_chat:' + 'd'.repeat(32);
  const page = await nativePage(t, {endpoints: [{method: 'GET', path: '/api/chat-control/history', available: true}]});
  const requests = [];
  await page.route(origin + '/api/chat-control/**', route => {
    const {pathname, searchParams} = new URL(route.request().url());
    const chat_id = searchParams.get('chat_id');
    if (pathname === '/api/chat-control/readiness') {
      return route.fulfill({json: {ok: true, chat_id, readiness_state: 'ready', load_required: false}});
    }
    return route.fulfill({json: chat_id
      ? {ok: true, chat_id, has_more: false, turns: [{sequence: 1, prompt: 'Meine Frage', answer: '**Schlimme** Antwort'}]}
      : {ok: true, has_more: false, sessions: [{chat_id: chatId, title: 'Verlauf', turn_count: 1, updated_at: null}]}});
  });
  await page.goto(origin + '/chat');
  const chat = page.locator('[data-mile201-chat]');
  await chat.locator('[data-sessions]').getByText('Verlauf', {exact: true}).click();
  await page.evaluate(() => {
    window.copied = [];
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
      writeText: async text => { if (window.copied.length) throw new Error('blocked'); window.copied.push(text); },
    }});
  });
  page.on('request', request => requests.push(request.url()));

  const report = chat.getByRole('button', {name: 'Antwort melden', exact: true});
  await report.click(); // strict: there is one for the answer and none for the question
  const dialog = page.getByRole('dialog', {name: 'Antwort melden'});
  const text = dialog.getByRole('textbox', {name: 'Meldung'});
  await page.keyboard.type('Beleidigend');
  assert.equal(await text.inputValue(),
    'Meldung zu einer KI-Antwort in mile201\n\nWas ist daran unpassend?\nBeleidigend\n\nAntwort des Modells:\n**Schlimme** Antwort');
  const copy = dialog.getByRole('button', {name: 'Text kopieren'});
  await copy.click();
  await dialog.getByText('Kopiert.', {exact: true}).waitFor();
  assert.deepEqual(await page.evaluate(() => window.copied), [await text.inputValue()]);
  await copy.click();
  await dialog.getByText('Der Text ist markiert. Kopiere ihn mit Strg+C.').waitFor();
  await dialog.getByRole('button', {name: 'Dialog schließen'}).click();
  await dialog.waitFor({state: 'hidden'});
  assert.deepEqual(requests, []);
});

test('an agent answer in a task can be reported, without the text of the user', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await nativePage(t);
  const answer = '--- Koch · 2026-12-20 14:05 UTC ---\nSchlimme Antwort';
  const row = {id: 1, version: 1, title: 'Mit Antwort', description: 'Mein Auftrag\n\n' + answer,
    status: 'review', priority: 'normal', assignee: ''};
  const tasks = [row, {...row, id: 2, title: 'Ohne Antwort', description: 'Mein Auftrag'}];
  await page.route(origin + '/api/tasks**', route => {
    const id = Number(new URL(route.request().url()).pathname.split('/')[3]);
    return route.fulfill({json: id ? {ok: true, task: tasks.find(task => task.id === id)} : {ok: true, tasks}});
  });
  await page.goto(origin + '/tasks?task=2');
  const task = page.getByRole('dialog', {name: 'Aufgabe #2'});
  await page.waitForFunction(() => document.querySelector('[data-mile201-tasks] [name=title]').value === 'Ohne Antwort');
  const report = page.getByRole('button', {name: 'Antwort des Agenten melden'});
  assert.equal(await report.count(), 0);
  await task.getByRole('button', {name: 'Dialog schließen'}).click();

  await page.getByRole('link', {name: /Mit Antwort/}).click();
  await report.click();
  const dialog = page.getByRole('dialog', {name: 'Antwort melden'});
  const text = await dialog.getByRole('textbox', {name: 'Meldung'}).inputValue();
  assert.ok(text.endsWith('Antwort des Modells:\n' + answer));
  assert.ok(!text.includes('Mein Auftrag'));
  await page.keyboard.press('Escape');
  await dialog.waitFor({state: 'hidden'});
  await page.getByRole('dialog', {name: 'Aufgabe #1'}).waitFor(); // only the report closes
});

test('an uncertain chat stays blocked across a switch and a failed readback, retaining the draft', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const history = '/api/chat-control/history';
  const page = await nativePage(t, {endpoints: [{method: 'GET', path: history, available: true}]});
  let sent = 0, reads = 0;
  let id;
  await page.route(origin + '/api/chat-control/**', route => {
    const req = route.request();
    const {pathname, searchParams} = new URL(req.url());
    const chat_id = searchParams.get('chat_id');
    if (pathname === history) {
      if (!chat_id) return route.fulfill({json: {ok: true, has_more: false, sessions: []}});
      assert.equal(chat_id, id);
      reads++;
      if (reads === 1) return route.fulfill({status: 503, json: {detail: 'gui_chat_store_unavailable'}});
      return route.fulfill({json: {ok: true, chat_id, has_more: false,
        turns: [{sequence: 1, prompt: 'Mein Entwurf', answer: 'Gespeicherte Antwort'}]}});
    }
    if (pathname === '/api/chat-control/readiness') {
      return route.fulfill({json: {ok: true, chat_id, readiness_state: 'ready', load_required: false}});
    }
    if (pathname !== '/api/chat-control/chat' || req.method() !== 'POST') return route.abort();
    id = req.postDataJSON().chat_id;
    sent++;
    return route.fulfill({status: 503, json: {detail: 'gui_chat_store_unavailable'}});
  });
  await page.goto(origin + '/chat');
  const chat = page.locator('[data-mile201-chat]');
  const input = chat.locator('[data-input]');
  const send = chat.locator('[data-send]');
  const retry = chat.locator('[data-retry]');
  await input.fill('Mein Entwurf');
  await send.click();
  await retry.waitFor();
  assert.equal(sent, 1);
  await chat.locator('[data-new]').click();
  await chat.locator('[data-session="' + id + '"]').click();
  await chat.locator('[data-ready-state]').waitFor();
  assert.equal(await send.isDisabled(), true);
  assert.equal(await input.inputValue(), 'Mein Entwurf');
  await retry.click();
  await chat.locator('[data-transcript-status]').filter({hasText: 'nicht geladen'}).waitFor();
  assert.equal(await send.isDisabled(), true);
  await input.press('Enter');
  await retry.click();
  await chat.locator('[data-log]').getByText('Gespeicherte Antwort').waitFor();
  await chat.locator('[data-status-text]').filter({hasText: 'Entwurf'}).waitFor();
  assert.equal(await input.inputValue(), 'Mein Entwurf');
  assert.equal(sent, 1);
  assert.equal(reads, 2);
});

test('the mobile composer uses the full width and title filtering stays on the device', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const history = '/api/chat-control/history';
  const page = await nativePage(t, {width: 390, height: 844, endpoints: [{method: 'GET', path: history, available: true}]});
  const requests = [];
  await page.route(origin + '/api/chat-control/**', route => {
    const {pathname, searchParams} = new URL(route.request().url());
    requests.push(route.request().url());
    if (pathname === history) {
      const sessions = Array.from({length: 9}, (_, i) => ({
        chat_id: 'slot:buddha_chat:' + String(i).repeat(32),
        title: i === 6 ? 'Rückfragen zur Übergabe' : 'Gespräch ' + i,
        turn_count: 1,
      }));
      return route.fulfill({json: {ok: true, sessions, has_more: false}});
    }
    return route.fulfill({json: {ok: true, chat_id: searchParams.get('chat_id'), readiness_state: 'ready', load_required: false}});
  });
  await page.goto(origin + '/chat');
  await checkPage(page, 'Chat');
  const chat = page.locator('[data-mile201-chat]');
  const width = await chat.locator('[data-input]').evaluate(n => n.getBoundingClientRect().width);
  assert.ok(width >= 310, 'text input width ' + width);
  await chat.locator('[data-history] summary').click();
  const search = chat.getByRole('searchbox', {name: 'Geladene Verläufe filtern'});
  await search.fill('ruckfragen');
  assert.deepEqual(await chat.locator('[data-session-title]:visible').allTextContents(), ['Rückfragen zur Übergabe']);
  assert.ok(requests.every(url => !url.includes('ruckfragen')));
  await search.fill('kein Treffer');
  await chat.getByText('Kein Treffer in den geladenen Verläufen.').waitFor();
  await search.fill('');
  assert.equal(await chat.locator('[data-session-title]:visible').count(), 9);
});

test('module refresh clears protected rows on an auth error and keeps a last good response during an outage', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await nativePage(t);
  let status = 200;
  await page.route(origin + '/api/modules**', route => route.fulfill({
    status, json: status === 200 ? {ok: true, modules: [{id: 'usmc', status: 'available'}]} : {},
  }));
  const rows = page.locator('#module-list > li');
  const refresh = page.locator('#module-reload');
  for (const denied of [401, 403]) {
    status = 200;
    await page.goto(origin + '/modules');
    await rows.first().waitFor();
    status = 503;
    await refresh.click();
    await page.getByText(/Die letzte Übersicht bleibt sichtbar/).waitFor();
    assert.equal(await rows.count(), 1);
    status = denied;
    await refresh.click();
    await page.getByText('Für diesen Zugriff ist eine Anmeldung erforderlich.').waitFor();
    assert.equal(await rows.count(), 0);
    assert.equal(await page.locator('#module-query').isVisible(), false);
    assert.match(await refresh.innerText(), /Erneut laden/);
  }
});

test('changing the paired device in another tab removes the prior chat and cannot send an old draft', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const history = '/api/chat-control/history';
  const page = await nativePage(t, {endpoints: [{method: 'GET', path: history, available: true}]});
  await page.context().route(origin + '/session-change', route =>
    route.fulfill({contentType: 'text/html', body: '<!doctype html>'}));
  const [peer] = await Promise.all([
    page.waitForEvent('popup'),
    page.evaluate(() => { window.open('/session-change', '_blank'); }),
  ]);
  await peer.waitForLoadState();
  await page.addInitScript(() => localStorage.setItem('bach_device_token', 'synthetic-first'));
  const chatId = 'slot:buddha_chat:' + 'e'.repeat(32);
  let posts = 0;
  await page.route(origin + '/api/chat-control/**', route => {
    const {pathname, searchParams} = new URL(route.request().url());
    const chat_id = searchParams.get('chat_id');
    if (pathname === history) return route.fulfill({json: chat_id
      ? {ok: true, chat_id, has_more: false, turns: [{sequence: 1, prompt: 'Frage', answer: 'Bisherige Antwort'}]}
      : {ok: true, has_more: false, sessions: [{chat_id: chatId, title: 'Mein Gespräch', turn_count: 1, updated_at: null}]}});
    if (route.request().method() === 'POST') posts++;
    return route.fulfill({json: {ok: true, chat_id, readiness_state: 'ready', load_required: false}});
  });
  await page.goto(origin + '/chat');
  const chat = page.locator('[data-mile201-chat]');
  await chat.locator('[data-sessions]').getByText('Mein Gespräch', {exact: true}).click();
  await chat.locator('[data-log]').getByText('Bisherige Antwort').waitFor();
  await chat.locator('[data-input]').fill('Persönlicher Entwurf');
  await page.evaluate(() => window.addEventListener('storage', event => {
    if (event.key === 'bach_device_token') document.documentElement.dataset.switchObserved = 'yes';
  }));
  await peer.evaluate(() => localStorage.setItem('bach_device_token', 'synthetic-second'));
  await page.waitForFunction(() => document.documentElement.dataset.switchObserved === 'yes');
  assert.equal(await chat.count(), 0);
  assert.equal(await page.getByText('Bisherige Antwort').count(), 0);
  const restart = page.getByRole('link', {name: 'Zur Startseite'});
  await restart.waitFor();
  assert.equal(await restart.evaluate(link => document.activeElement === link), true);
  assert.equal(await page.evaluate(async () => {
    try {
      await fetch('/api/chat-control/chat', {method: 'POST', body: '{}'});
      return false;
    } catch (error) {
      return error.message === 'device_session_changed';
    }
  }), true);
  assert.equal(posts, 0);
  assert.doesNotMatch(await page.locator('body').innerText(), /synthetic-|Persönlicher Entwurf/);
});

async function reopenModelReply(t, turns, viewport = {}) {
  const history = '/api/chat-control/history';
  const page = await nativePage(t, {...viewport, endpoints: [{method: 'GET', path: history, available: true}]});
  const id = 'slot:buddha_chat:' + 'e'.repeat(32);
  await page.route(origin + '/api/chat-control/**', route => {
    const {pathname, searchParams} = new URL(route.request().url());
    const chat_id = searchParams.get('chat_id');
    if (pathname === history) {
      return route.fulfill({json: chat_id
        ? {ok: true, chat_id, has_more: false, turns}
        : {ok: true, has_more: false, sessions: [{chat_id: id, title: turns[0].prompt, turn_count: turns.length}]}});
    }
    if (pathname !== '/api/chat-control/readiness') return route.abort();
    return route.fulfill({json: {ok: true, chat_id, readiness_state: 'ready', load_required: false}});
  });
  await page.goto(origin + '/chat');
  const chat = page.locator('[data-mile201-chat]');
  await chat.locator('[data-ready-state]').waitFor();
  if (!await chat.locator('[data-history]').evaluate(e => e.open)) await chat.locator('[data-history] summary').click();
  await chat.locator('[data-sessions] button').first().click();
  await chat.locator('[data-message]').nth(turns.length * 2 - 1).waitFor();
  await page.evaluate(() => document.fonts.ready);
  return {page, chat};
}

test('model emphasis stays inert and user text, code and unfinished markers stay literal', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const prompt = '**Wortlaut** <b>mit Zeichen</b>';
  const answer = 'Es ist **Dienstag**. **<img src=x>** sowie 2**3**4 und `**Wortlaut**`.\n```md\n**Beispiel**\n```\n**unvollständig';
  const {chat} = await reopenModelReply(t, [{sequence: 1, prompt, answer}]);
  const user = chat.locator('[data-role=user] [data-message]');
  const reply = chat.locator('[data-role=assistant] [data-message]');
  assert.equal(await user.textContent(), prompt);
  assert.equal(await user.locator('*').count(), 0);
  assert.deepEqual(await reply.locator('strong').allTextContents(), ['Dienstag', '<img src=x>']);
  assert.equal(await reply.locator('img, a, script').count(), 0);
  assert.equal(await reply.locator('code').textContent(), '**Wortlaut**');
  assert.equal(await reply.textContent(), 'Es ist Dienstag. <img src=x> sowie 2**3**4 und **Wortlaut**.\n```md\n**Beispiel**\n```\n**unvollständig');
});

test('headings and dividers of a reply lose their marks, code and long titles stay readable', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const prompt = 'Schreibe mir einen Wochenplan mit drei Terminen und einer kurzen Begründung für jeden einzelnen Tag';
  const answer = '# Woche **51** #\nText\n\n---\n\n### Montag\n#1 bleibt, 3 - 2 auch\n```sh\n# Kommentar\n---\n```\n- Punkt';
  const {chat} = await reopenModelReply(t, [{sequence: 1, prompt, answer}]);
  const reply = chat.locator('[data-role=assistant] [data-message]');
  assert.deepEqual(await reply.locator('strong').allTextContents(), ['Woche 51', 'Montag']);
  assert.equal(await reply.locator('hr').count(), 1);
  assert.equal(await reply.textContent(), 'Woche 51\nText\n\n\nMontag\n#1 bleibt, 3 - 2 auch\n```sh\n# Kommentar\n---\n```\n- Punkt');
  const title = prompt.slice(0, 79) + '…';
  assert.equal(await chat.locator('[data-current]').textContent(), title);
  assert.equal(await chat.locator('[data-session-title]').first().textContent(), title);
});

test('an overlong heading line does not block the page', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const answer = '# a' + ' '.repeat(60000) + 'b\n# Kurz';
  const {chat} = await reopenModelReply(t, [{sequence: 1, prompt: 'Frage', answer}]);
  const reply = chat.locator('[data-role=assistant] [data-message]');
  assert.deepEqual(await reply.locator('strong').allTextContents(), ['Kurz']);
});

test('a resumed conversation keeps Send and the latest answer in view on a phone', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const turns = [
    {sequence: 1, prompt: 'Was folgt auf Montag? Nur den Wochentag.', answer: 'Die Antwort ist **Dienstag**.'},
    {sequence: 2, prompt: 'Und danach? Nur den Wochentag.', answer: 'Die Antwort ist **Mittwoch**.'},
  ];
  const {page, chat} = await reopenModelReply(t, turns, {width: 390, height: 844});
  const input = chat.locator('[data-input]');
  const send = chat.getByRole('button', {name: 'Senden', exact: true});
  for (const [width, height] of [[390,844], [320,640], [1440,900]]) {
    await page.setViewportSize({width, height});
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => {
      const area = document.querySelector('[data-mile201-chat] [data-scroll]');
      return area.scrollTop + area.clientHeight >= area.scrollHeight - 2;
    });
    const box = await send.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44);
    assert.ok(await send.locator('svg').isVisible());
    assert.ok(box.y >= 0 && box.y + box.height <= height, 'Send outside ' + width + 'px at ' + (box.y + box.height));
    assert.ok(await input.evaluate(n => n.clientWidth - parseFloat(getComputedStyle(n).paddingRight) >= 160));
    await checkPage(page, 'Chat');
  }
});

test('a reflow before the scroll event is not taken for the reader moving up', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const turns = [1, 2, 3, 4].map(sequence => ({sequence, prompt: 'Frage ' + sequence, answer: 'Ein Satz, der auf schmalen Seiten umbricht. '.repeat(6)}));
  const {page} = await reopenModelReply(t, turns, {width: 900, height: 844});
  // Runs one step, then lets the scroll event and the resize observer of the next frames run.
  const after = step => page.evaluate(async step => {
    const area = document.querySelector('[data-mile201-chat] [data-scroll]');
    let seen = null;
    area.addEventListener('scroll', () => { seen = area.scrollHeight - area.clientHeight - area.scrollTop; }, {once: true, capture: true});
    if (step.nudge) { area.scrollTop -= 1; area.scrollTop += 1; }  // Leaves a scroll event waiting.
    if (step.up) area.scrollTop -= step.up;
    for (const width of step.widths ?? []) {
      area.style.width = width;
      void area.scrollHeight;  // Lays out now, which can cut scrollTop.
    }
    const top = area.scrollTop;
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
    return {seen, moved: area.scrollTop - top, gap: area.scrollHeight - area.clientHeight - area.scrollTop};
  }, step);
  for (const step of [{nudge: true, widths: ['300px']}, {widths: ['850px', '280px']}]) {
    const {seen, gap} = await after(step);
    assert.ok(seen > 2, 'the event has to see the new layout');
    assert.ok(gap <= 2, JSON.stringify(step));
  }
  assert.ok((await after({up: 60})).gap > 2);
  const {moved, gap} = await after({widths: ['260px']});  // A reader who moved up stays there.
  assert.equal(moved, 0);
  assert.ok(gap > 2);
  assert.ok((await after({widths: ['300px'], up: -9999})).gap <= 2);  // Back at the end during a reflow.
  assert.ok((await after({widths: ['240px']})).gap <= 2);
});

test('workspace filters keep their text, arrow and focus visible across themes', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  for (const [host, path, selector] of [
    ['shared', '/tasks', '#tasks-status-filter'],
    ['shared', '/agenten/running', '#agent-overview-access'],
    ['mile201', '/tasks', '.mile-tasks-filters select'],
  ]) {
    const page = await open(t, path, {host});
    const control = page.locator(selector);
    await control.waitFor();
    for (const theme of ['dark', 'light', 'ocean', 'warm']) {
      const expected = theme === 'light' || theme === 'warm' ? 'light' : 'dark';
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      await page.keyboard.press('Tab');
      await control.focus();
      const info = await control.evaluate(el => {
        const s = getComputedStyle(el);
        return {
          appearance: s.appearance, scheme: s.colorScheme,
          arrow: s.backgroundImage !== 'none',
          ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2,
          painted: s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.color !== s.backgroundColor,
        };
      });
      assert.deepEqual(info, {
        appearance: 'none', scheme: expected, arrow: true, ring: true, painted: true,
      }, selector + ' in ' + theme);
      assert.equal(await page.locator('#lang-switcher').evaluate(el => getComputedStyle(el).appearance), 'auto');
    }
    if (browser.browserType().name() === 'chromium') {
      await page.emulateMedia({forcedColors: 'active'});
      assert.deepEqual(await control.evaluate(el => {
        const s = getComputedStyle(el);
        return [s.appearance, s.backgroundImage];
      }), ['auto', 'none']);
    }
  }
});

test('completed shared tasks retain readable actions and expose the full reason on demand', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'shared'});
  await page.route(origin + '/api/tasks?**', route => {
    const q = new URL(route.request().url()).searchParams;
    const status = q.get('status');
    const tasks = status === 'done'
      ? [{id: 918, status: 'done', priority: 'P1', title: 'Rückfragen <prüfen>'}]
      : [];
    return route.fulfill({json: {
      success: true, tasks, total: tasks.length, has_more: false,
      applied_filters: {status, assignment_group: 'all', sort: q.get('sort') || 'priority'},
    }});
  });
  await page.goto(origin + '/tasks');
  await page.locator('#tasks-status-filter').selectOption('done');
  const row = page.locator('#tasks-table-container tr').filter({hasText: 'Rückfragen <prüfen>'});
  await row.waitFor();
  assert.equal(await row.evaluate(el => getComputedStyle(el).opacity), '1');
  assert.equal(await row.locator('[data-task-status].badge').textContent(), 'Erledigt');
  assert.ok(await row.getByRole('button', {name: 'Aufgabe #918 öffnen'}).isEnabled());
  const summary = row.locator('details > summary');
  assert.match(await summary.innerText(), /Abgeschlossen/);
  assert.match(await summary.innerText(), /Angaben fehlen/);
  assert.doesNotMatch(await row.innerText(), /require_user_review/);
  await summary.focus();
  await page.keyboard.press('Enter');
  assert.match(await row.innerText(), /Backend liefert require_user_review nicht/);
  await page.keyboard.press('Enter');
  assert.doesNotMatch(await row.innerText(), /require_user_review/);
});


test('typed task assignment preserves free text and binds two equal names by stable id', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const capabilities = [
    {method: 'GET', path: '/api/system/core-agents', available: true},
    {method: 'POST', path: '/api/tasks', available: true, assignee_kinds: ['agent', 'text']},
    {method: 'PATCH', path: '/api/tasks/{id}', available: true, assignee_kinds: ['agent', 'text']},
  ];
  const page = await nativePage(t, {endpoints: capabilities, width: 390, height: 840});
  const records = [];
  let row;
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {
    agents: [4, 8].map(n => ({name: 'Elif', id: 'system-blueprint-' + n, blueprint_id: n, next_task: null})),
  }}));
  await page.route(origin + '/api/tasks**', route => {
    const req = route.request();
    if (req.method() === 'GET') return route.fulfill({json: {ok: true, tasks: row ? [row] : [], task: row}});
    const {expected_version, ...changes} = req.postDataJSON();
    if (row) assert.equal(expected_version, row.version);
    records.push(changes);
    row = {id: 214, ...row, ...changes, version: records.length};
    return route.fulfill({json: {ok: true, task: row}});
  });
  await page.goto(origin + '/tasks?new=1');
  const board = page.locator('[data-mile201-tasks]');
  const dialog = board.locator('dialog[open]');
  const select = dialog.locator('[data-assignee-choice]');
  const field = dialog.locator('[name=assignee]');
  const save = dialog.locator('[data-save]');
  await dialog.locator('[name=title]').fill('Korrektur');
  await field.fill('Elif (Agent 8)');
  await select.locator('option[value="system-blueprint-8"]').waitFor({state: 'attached', timeout: 3500});
  assert.equal(await select.inputValue(), 'text');
  await save.click();
  await dialog.locator('[data-confirmation]').filter({hasText: 'erstellt.'}).waitFor();
  assert.equal(records[0].assignee, 'Elif (Agent 8)');
  assert.equal(records[0].assignee_kind, 'text');
  await select.selectOption('system-blueprint-8');
  assert.equal(await field.isVisible(), false);
  await save.click();
  await dialog.locator('[data-confirmation]').filter({hasText: 'gespeichert.'}).waitFor();
  assert.deepEqual(records[1], {assignee: 'system-blueprint-8', assignee_kind: 'agent'});
  assert.equal(await select.inputValue(), 'system-blueprint-8');
  await select.selectOption('system-blueprint-4');
  await save.click();
  await page.waitForFunction(() => document.querySelector('[data-mile201-tasks] [data-save]').disabled);
  await dialog.locator('[data-confirmation]').filter({hasText: 'gespeichert.'}).waitFor();
  assert.deepEqual(records[2], {assignee: 'system-blueprint-4', assignee_kind: 'agent'});
  assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  await page.keyboard.press('Escape');
  await page.goto(origin + '/tasks?new=1&assigned_slot=system-blueprint-8');
  await select.locator('option[value="system-blueprint-4"]').waitFor({state: 'attached'});
  assert.equal(await select.inputValue(), 'system-blueprint-8');
  assert.equal(await field.isVisible(), false);
});

for (const lang of ['de', 'en']) test('verified module help in ' + lang + ' opens only after a click', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await nativePage(t, {width: 350, height: 720});
  await page.addInitScript(locale => localStorage.setItem('bach-lang', locale), lang);
  const revision = 'f'.repeat(40);
  const external = [];
  await page.context().route('https://github.com/**', route => {
    external.push([route.request().url(), route.request().headers().referer]);
    return route.fulfill({contentType: 'text/plain', body: 'Synthetic guide'});
  });
  const base = {profile: 'marker', status: 'available', available: true, version: '1.2.3', source_commit: revision,
    installation_kind: 'git', readme_languages: ['de', 'en']};
  await page.route(origin + '/api/modules', route => route.fulfill({json: {ok: true, modules: [
    {...base, id: 'USMC', detail: {repo_url: 'https://other.invalid/private'}},
    {...base, id: 'mile201', installation_kind: null},
    {...base, id: 'ellmos-system-gui', module_kind: 'web_bundle', installation_kind: 'gui_archive'},
    {...base, id: 'connectors', readme_languages: []},
  ]}}));
  await page.goto(origin + '/help');
  await page.locator('#workspace-help').getByText(lang === 'en' ? /Expand a module/ : /Öffne in der Modulübersicht/).waitFor();
  await page.locator('#workspace-help a[href="/modules"]').click();
  const rows = page.locator('#module-list > li');
  await rows.nth(3).waitFor();
  for (const row of await rows.all()) await row.locator('summary').click();
  assert.match(await rows.first().innerText(), /1\.2\.3/);
  assert.ok((await rows.first().innerText()).includes(revision));
  assert.ok((await rows.first().innerText()).includes(lang === 'en' ? 'Installed Git revision' : 'Installierter Git-Stand'));
  assert.ok(!(await rows.nth(1).innerText()).includes(revision));
  assert.ok((await rows.nth(2).innerText()).includes(lang === 'en' ? 'Archive verified' : 'Archiv geprüft'));
  assert.ok((await rows.nth(3).innerText()).includes(lang === 'en' ? 'No guide' : 'keine Hilfe'));
  assert.equal(await rows.locator('a').count(), 2);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(external, []);
  const link = rows.first().locator('a[hreflang="' + lang + '"]');
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
  const popup = page.context().waitForEvent('page');
  await link.click();
  const guide = await popup;
  await guide.waitForLoadState();
  assert.deepEqual(external, [['https://github.com/open201miles/usmc/blob/' + revision +
    (lang === 'de' ? '/README_de.md' : '/README.md'), undefined]]);
  assert.equal(await guide.evaluate(() => window.opener), null);
  await guide.close();
});

const chatRead = {method: 'GET', path: '/api/chat-provider', available: true, kind: 'read', auth: 'device-bearer'};
const chatWrite = {...chatRead, method: 'PUT', kind: 'write'};
const deviceHeaders = {'X-GUI-Auth-Mode': 'device', 'Cache-Control': 'no-store'};
const chatAnswer = {
  schema: 'mile201.chat-provider.v1', available: true, reason_code: null, editable: false,
  selected: {backend: 'ollama', model: 'live/team:4'},
  backends: [{id: 'ollama', reachable: true, models: ['live/team:4']}],
};

async function slotPage(t, endpoints, handler, width = 320) {
  const page = await nativePage(t, {endpoints, width, height: 760});
  await page.addInitScript(() => localStorage.setItem('bach_device_token', 'fictional-a'));
  const requests = [];
  let denied = false;
  await page.route(origin + '/api/slots', route => {
    requests.push(route.request().method() + ' slots');
    return denied ? route.fulfill({status: 401, headers: deviceHeaders, json: {}}) : route.fulfill({
      headers: deviceHeaders, json: {ok: true, slots: {
        buddha_chat: {enabled: false, model: 'saved-only'},
        buddha_connector: {enabled: true}, voice_relay: {},
      }},
    });
  });
  await page.route(origin + '/api/chat-provider', route => {
    requests.push(route.request().method() + ' chat');
    assert.equal(route.request().headers().authorization, 'Bearer fictional-a');
    return handler(route);
  });
  await page.goto(origin + '/agenten/running');
  const panel = page.locator('[data-native-agent-slots]');
  const refresh = panel.locator('[data-slots-retry]');
  const settled = () => panel.locator('[data-slots-list][aria-busy=false]').waitFor({state: 'attached'});
  await settled();
  return {page, panel, requests, source: panel.locator('[data-slots-source]'), deny: () => { denied = true; },
    reload: async () => { await refresh.click(); await settled(); }};
}

test('system slots separate saved settings and the fixed chat model across languages', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, panel, source, requests, reload} = await slotPage(t, [chatRead, chatWrite],
    route => route.fulfill({headers: deviceHeaders, json: chatAnswer}));
  const rows = panel.locator('[data-slots-list]');
  assert.match(await rows.innerText(), /Als ausgeschaltet gespeichert/);
  assert.match(await rows.innerText(), /Als eingeschaltet gespeichert/);
  assert.match(await rows.innerText(), /saved-only/);
  assert.match(await source.innerText(), /live\/team:4/);
  assert.match(await source.innerText(), /verfügbar/);
  assert.match(await source.innerText(), /Startbefehl/);
  assert.equal(await source.locator('a:visible').count(), 0);
  await page.locator('#lang-switcher').selectOption('en');
  await source.getByText(/startup command/).waitFor();
  assert.match(await rows.innerText(), /Saved as off/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(requests, ['GET slots', 'GET chat']);
  await reload();
  assert.deepEqual(requests, ['GET slots', 'GET chat', 'GET slots', 'GET chat']);
});

test('system slots only link editable chat settings and discard stale results', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  let reply = {headers: deviceHeaders, json: {...chatAnswer, editable: true}};
  const {page, source, requests, panel, reload, deny} = await slotPage(t, [chatRead, chatWrite],
    route => route.fulfill(reply), 390);
  assert.equal(await source.locator('a:visible').getAttribute('href'), '/settings?tab=connections#chat-model');
  for (const next of [
    {headers: deviceHeaders, status: 503, json: {}}, {headers: {}, json: chatAnswer},
    {headers: deviceHeaders, json: {...chatAnswer, backends: []}},
  ]) {
    reply = next;
    await reload();
    assert.match(await source.innerText(), /nicht bestätigt/);
    assert.equal(await source.locator('a:visible').count(), 0);
    assert.doesNotMatch(await source.innerText(), /live\/team/);
    assert.equal(await panel.locator('li').count(), 3);
  }
  reply = {headers: deviceHeaders, json: chatAnswer};
  await reload();
  assert.match(await source.innerText(), /live\/team:4/);
  deny();
  await panel.locator('[data-slots-retry]').click();
  await page.locator('#bach-device-login-needed').filter({hasText: /abgelaufen/}).waitFor();
  assert.equal(await panel.count(), 0);
  assert.doesNotMatch(await page.locator('body').innerText(), /live\/team|saved-only/);
  assert.equal(requests.at(-1), 'GET slots');
  assert.equal(requests.length, 11);
});

test('system slots do not trust a missing or ambiguous provider offer', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  for (const endpoints of [[], [chatRead, chatRead], [{...chatRead, auth: 'none'}], [{...chatRead, available: false}]]) {
    const {source, requests, panel} = await slotPage(t, endpoints, route => route.abort());
    assert.match(await panel.innerText(), /Als eingeschaltet gespeichert/);
    assert.deepEqual(requests, ['GET slots']);
    assert.equal(await source.isVisible(), false);
  }
});

test('system slots drop an outstanding model response on a device change', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  let resume;
  const delayed = new Promise(resolve => { resume = resolve; });
  let count = 0;
  const {page, panel, source, requests} = await slotPage(t, [chatRead], async route => {
    if (++count === 2) await delayed;
    await route.fulfill({headers: deviceHeaders, json: {...chatAnswer, editable: true}});
  });
  assert.equal(await source.locator('a:visible').count(), 0);
  const started = page.waitForRequest(origin + '/api/chat-provider');
  await panel.locator('[data-slots-retry]').click();
  await started;
  assert.doesNotMatch(await source.innerText(), /live\/team/);
  await page.evaluate(() => {
    localStorage.setItem('bach_device_token', 'fictional-b');
    window.dispatchEvent(new StorageEvent('storage', {key: 'bach_device_token'}));
  });
  resume();
  await page.locator('#bach-device-login-needed').filter({hasText: /geändert/}).waitFor();
  assert.equal(await panel.count(), 0);
  assert.doesNotMatch(await page.locator('body').innerText(), /live\/team|saved-only/);
  assert.deepEqual(requests, ['GET slots', 'GET chat', 'GET slots', 'GET chat']);
});

const inboxWrite = {method: 'POST', path: '/api/slots', auth: 'device-bearer', kind: 'write', available: true};

async function inboxPage(t, options = {}) {
  const endpoints = options.endpoints || [inboxWrite];
  const page = await nativePage(t, {endpoints, width: 320, height: 760});
  await page.addInitScript(() => localStorage.setItem('bach_device_token', 'fictional-a'));
  const choices = [1, 2].map(n => ({
    name: 'Robin', agent_id: 'system-blueprint-' + n, chat_slot_id: 'module-role-' + n + '-v2',
    role_version: 2, profile_version: 3, fingerprint: String(n).repeat(64),
  }));
  let view = {
    schema: 'mile201.telegram-assignment.v1', state: 'unassigned', generation: '0'.repeat(32),
    reason: null, choices, selected: null, source: {module_id: 'connectors', version: '1.2.2', commit: 'a'.repeat(40)},
    ...options.view,
  };
  const writes = [], reads = [];
  await page.route(origin + '/api/slots', async route => {
    const req = route.request();
    assert.equal(req.headers().authorization, 'Bearer fictional-a');
    if (req.method() === 'GET') {
      reads.push('slots');
      return route.fulfill({headers: options.headers || deviceHeaders,
        json: {ok: true, slots: {}, ...(!options.legacy && {telegram: view})}});
    }
    const body = req.postDataJSON();
    writes.push(body);
    if (options.write) return options.write(route, body, view);
    const selected = body.updates.choice || null;
    view = {...view, generation: String(writes.length).repeat(32), state: selected ? 'assigned' : 'unassigned', selected};
    return route.fulfill({headers: deviceHeaders, json: {ok: true, slot_id: 'telegram_inbox', telegram: view}});
  });
  await page.goto(origin + '/agenten/running');
  const panel = page.locator('[data-native-agent-slots]');
  await panel.locator('[data-slots-list][aria-busy=false]').waitFor({state: 'attached'});
  const area = panel.locator('[data-telegram-assignment]');
  return {page, panel, area, choices, reads, writes, confirm: area.locator('input[type=checkbox]'),
    save: area.locator('button'), radios: area.locator('input[type=radio]')};
}

test('private inbox requires a specific revision and confirmation before assignment or release', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, area, choices, reads, writes, confirm, save, radios} = await inboxPage(t);
  assert.equal(await area.isVisible(), true);
  assert.equal(await radios.count(), 2);
  assert.match(await area.innerText(), /Robin.*#2/);
  assert.match(await area.innerText(), /1\.2\.2/);
  assert.equal(await save.isDisabled(), true);
  await radios.nth(0).check();
  await confirm.check();
  await radios.nth(1).check();
  assert.equal(await confirm.isChecked(), false);
  assert.equal(await save.isDisabled(), true);
  await confirm.check();
  assert.equal(await save.isEnabled(), true);
  await page.locator('#lang-switcher').selectOption('en');
  await area.getByText('Private Telegram inbox', {exact: true}).waitFor();
  assert.deepEqual(reads, ['slots']);
  assert.deepEqual(writes, []);
  assert.equal(await radios.nth(1).isChecked(), true);
  await save.click();
  await area.locator('[data-inbox-state=assigned]').waitFor();
  assert.deepEqual(writes, [{slot_id: 'telegram_inbox', updates: {
    action: 'assign', confirmed: true, choice: choices[1].fingerprint, expected_generation: '0'.repeat(32),
  }}]);
  assert.match(await area.innerText(), /Robin.*#2/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal(await confirm.isChecked(), false);
  await area.locator('input[value=clear]').check();
  await confirm.check();
  await save.click();
  await area.locator('[data-inbox-state=unassigned]').waitFor();
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[1].updates, {action: 'clear', confirmed: true, expected_generation: '1'.repeat(32)});
  assert.equal(reads.length, 3);
});

test('private inbox stays absent on older hosts and unsigned reads', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  for (const options of [{legacy:true}, {headers:{}}, {view:{schema:'unknown'}}]) {
    const {area, writes} = await inboxPage(t, options);
    assert.equal(await area.isVisible(), false);
    assert.equal(writes.length, 0);
  }
});

test('private inbox preserves a paused choice without an automatic replacement', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {area, save, radios, writes} = await inboxPage(t, {
    view:{state:'paused', reason:'source', choices:[], source:null},
  });
  assert.match(await area.innerText(), /pausiert/);
  assert.equal(await radios.count(), 1);
  assert.equal(await radios.first().getAttribute('value'), 'clear');
  assert.equal(await save.isDisabled(), true);
  assert.deepEqual(writes, []);
  const locked = await inboxPage(t, {endpoints:[inboxWrite,inboxWrite]});
  assert.equal(await locked.area.locator('button, input').count(), 0);
  assert.equal(await locked.area.isVisible(), true);
});

test('private inbox rejects a stale or unconfirmed write without retry', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  for (const status of [409, 200]) {
    const {area, writes, confirm, save, radios} = await inboxPage(t, {
      write: (route, body, telegram) => route.fulfill({status, headers: deviceHeaders, json: {
        ok:true, slot_id:body.slot_id, telegram,
      }}),
    });
    await radios.nth(0).check();
    await confirm.check();
    await save.click();
    await area.locator('[data-inbox-error]').waitFor();
    assert.equal(await area.locator('input, button').count(), 0);
    assert.equal(writes.length, 1);
  }
});

test('private inbox cannot reuse a confirmation after a device change', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, writes, confirm, save, radios} = await inboxPage(t);
  await radios.nth(0).check();
  await confirm.check();
  await page.evaluate(() => localStorage.setItem('bach_device_token', 'fictional-b'));
  await save.click();
  assert.equal(writes.length, 0);
});

test('private inbox keeps release available beside long role titles', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const choices = ['Robin', 'w'.repeat(480), '👩'.repeat(160), 'خط\n\u202eTest\u2068'].map((name, index) => ({
    name, agent_id: 'system-blueprint-' + (index + 1), chat_slot_id: 'module-role-' + (index + 1) + '-v2',
    role_version: 2, profile_version: 3, fingerprint: String(index + 1).repeat(64),
  }));
  const {area, page, confirm, save, writes} = await inboxPage(t, {
    view: {choices, selected: choices[0].fingerprint, state: 'assigned'},
  });
  assert.equal(await area.isVisible(), true);
  assert.match(await area.innerText(), /Robin.*#1/);
  const title = await area.locator('label bdi').allTextContents();
  assert.equal(title.length, 3);
  assert.match(title[0], /#2$/);
  assert.match(title[1], /#3$/);
  assert.match(title[2], /#4$/);
  assert.doesNotMatch(title.join(''), /[\n\u202e\u2068]/u);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await area.locator('input[value=clear]').check();
  await confirm.check();
  await save.click();
  await area.locator('[data-inbox-state=unassigned]').waitFor();
  assert.deepEqual(writes.map(item => item.updates), [
    {action: 'clear', confirmed: true, expected_generation: '0'.repeat(32)},
  ]);
});
