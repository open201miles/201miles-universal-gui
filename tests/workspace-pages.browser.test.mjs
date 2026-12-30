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
  assert.equal(await chat.locator('.chat-order, [data-handoff-dialog]').count(), 0);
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

test('model handoff leaves the draft visible and makes no claim about inference while waiting', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await nativePage(t, {width: 390, height: 760});
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  let attempts = 0;
  await page.route(origin + '/api/chat-control/**', async route => {
    const req = route.request();
    const {pathname, searchParams} = new URL(req.url());
    if (pathname === '/api/chat-control/readiness') return route.fulfill({json: {
      ok: true, chat_id: searchParams.get('chat_id'), readiness_state: 'ready', load_required: false,
    }});
    if (pathname !== '/api/chat-control/chat' || req.method() !== 'POST') return route.abort();
    attempts++;
    await wait;
    return route.fulfill({status: 502, json: {detail: 'gui_chat_model_failed'}});
  });
  await page.goto(origin + '/chat');
  const chat = page.locator('[data-mile201-chat]');
  const input = chat.locator('[data-input]');
  const send = chat.locator('[data-send]');
  await input.fill('Same task');
  try {
    await Promise.all([page.waitForRequest(origin + '/api/chat-control/chat'), send.click()]);
    const status = chat.locator('[data-status-text]');
    assert.match(await status.innerText(), /Warte auf die Antwort/);
    assert.ok(await send.isDisabled());
    await page.locator('#lang-switcher').selectOption('en');
    await status.filter({hasText: 'Waiting for the local model'}).waitFor();
    assert.equal(attempts, 1);
  } finally { release(); }
  await page.waitForFunction(() => !document.querySelector('[data-mile201-chat] [data-input]').disabled);
  assert.equal(await input.inputValue(), 'Same task');
  assert.equal(attempts, 1);
});

async function chatTaskPage(t, {lost = false, many = false} = {}) {
  const chatId = 'slot:buddha_chat:' + 'b'.repeat(32);
  const routes = [
    ['GET', '/api/chat-control/history'], ['POST', '/api/chat-control/handoffs'],
    ['GET', '/api/system/core-agents'], ['GET', '/api/agent-studio/blueprints/{id}/runs/{run}'],
    ['GET', '/api/agent-studio/runs'],
  ];
  const endpoints = routes.map(([method, path]) => ({method, path, kind: method === 'POST' ? 'action' : 'read',
      auth: 'device-bearer', available: true, reason_code: null}));
  const page = await nativePage(t, {endpoints, width: 320});
  const agent = n => ({
    ...(many && n === 7 ? {role_bindings: ['writer', 'reader'].map(name =>
      ({id: 'task:' + name, source_revision: 'c'.repeat(40), style: 'brief'}))} : {}),
    id: 'system-blueprint-' + n, blueprint_id: n, blueprint_version: 1, profile_version: 2,
    name: 'Elif', next_task: null, status: 'ready', enabled: true, running: false, last_run: null,
    runtime_verified: true, runtime_reason_code: null, mode: 'safe',
  });
  const calls = [], reads = [];
  const generation = 'e'.repeat(32), config = 'c'.repeat(64), task_id = 17;
  const receipt = {task_id, run: generation, agent_id: agent(7).id, state: 'completed', reason_code: null};
  const turn = {sequence: 11, prompt: 'Private Frage', answer: 'Privater Entwurf'};
  const url = '/api/agent-studio/blueprints/7/runs/' + generation;
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {
    schema: 'bach.core-system-agents.v1', agents: [agent(5), agent(7)], configuration_version: config,
    run_slot: 'free', runtime_verified: true, runtime_reason_code: null,
  }}));
  await page.route(origin + url, route => {
    reads.push(route.request().method());
    return route.fulfill({json: {
      success: true, runtime_verified: true, execution: {schema: 'bach.worker-execution.v1', state: 'completed',
        terminal: true, error_code: null, generation, task_id, worker_id: receipt.agent_id,
        worker_thread_started: true, service_instance: 'f'.repeat(32), start_request_id: 'a'.repeat(32)},
      started_at: '2026-12-30T06:00:00+00:00', finished_at: '2026-12-30T06:00:02+00:00',
      result: 'Abgenommen <em>als Text</em>',
    }});
  });
  await page.route(origin + '/api/chat-control/**', route => {
    const req = route.request(), {pathname, searchParams} = new URL(req.url());
    const chat_id = searchParams.get('chat_id');
    if (pathname === routes[0][1]) {
      return route.fulfill({json: chat_id ? {ok: true, chat_id, has_more: false, turns: [turn]}
        : {ok: true, has_more: false, sessions: [{chat_id: chatId, title: 'Rückfragen', turn_count: 1}]}});
    }
    if (pathname === '/api/chat-control/readiness') {
      return route.fulfill({json: {ok: true, chat_id, readiness_state: 'ready', load_required: false}});
    }
    if (pathname !== routes[1][1] || req.method() !== 'POST') return route.abort();
    calls.push(req.postDataJSON());
    turn.handoff = receipt;
    if (lost) return route.abort();
    return route.fulfill({json: {ok: true, chat_id: chatId, sequence: 11, handoff: receipt}});
  });
  const chat = page.locator('[data-mile201-chat]');
  async function visit() {
    await page.goto(origin + '/chat');
    const historyPanel = chat.locator('[data-history]');
    if (!await historyPanel.evaluate(el => el.open)) await historyPanel.locator('summary').click();
    await chat.locator('[data-sessions]').getByText('Rückfragen', {exact: true}).click();
    await chat.getByText('Privater Entwurf', {exact: true}).waitFor();
  }
  await visit();
  const openTask = chat.getByRole('button', {name: 'Agenten beauftragen', exact: true});
  return {page, chat, openTask, calls, reads, visit, chatId, config, url, turn, receipt};
}

test('an explicit chat task targets one same-named agent and restores its own receipt after reload', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, chat, openTask, calls, reads, visit, chatId, config} = await chatTaskPage(t);
  await openTask.click({timeout: 3000});
  const dialog = chat.locator('[data-handoff-dialog]');
  const pick = dialog.locator('select[data-recipient]');
  await pick.getByText('Elif (Agent 7)', {exact: true}).waitFor({state: 'attached'});
  assert.equal(await pick.inputValue(), '');
  await pick.selectOption('system-blueprint-7');
  assert.equal(await dialog.locator('[data-order-title]').inputValue(), '');
  await dialog.locator('[data-order-title]').fill('Gliederung prüfen');
  await dialog.locator('[data-order-details]').fill('Nur die Überschriften.');
  const send = dialog.locator('[data-confirm-order]');
  assert.equal(await send.isEnabled(), false);
  assert.deepEqual(calls, []);
  await dialog.getByRole('checkbox').check();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await send.click();
  const result = chat.locator('[data-handoff-result]');
  await result.getByText('Abgenommen <em>als Text</em>', {exact: true}).waitFor();
  assert.equal(await result.locator('em').count(), 0);
  assert.deepEqual(calls, [{chat_id: chatId, sequence: 11, blueprint_id: 7, blueprint_version: 1,
    configuration_version: config, title: 'Gliederung prüfen', description: 'Nur die Überschriften.',
    confirm_shared_task: true}]);
  assert.equal(await chat.locator('a[href="/agenten/running?task=17"]').count(), 1);
  assert.equal(await openTask.count(), 0);
  await visit();
  await result.getByText('Abgenommen <em>als Text</em>', {exact: true}).waitFor();
  assert.equal(await openTask.count(), 0);
  assert.equal(calls.length, 1);
  assert.deepEqual(reads, ['GET', 'GET']);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test('a lost chat handoff response requires a readback, not a second order', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {chat, openTask, calls, reads} = await chatTaskPage(t, {lost: true, many: true});
  await openTask.click();
  const dialog = chat.locator('[data-handoff-dialog]');
  const check = dialog.getByRole('checkbox');
  const send = dialog.locator('[data-confirm-order]');
  await dialog.locator('[data-recipient]').selectOption('system-blueprint-7');
  await dialog.locator('[data-order-title]').fill('Gliederung');
  await check.check();
  assert.equal(await send.isEnabled(), false);
  await dialog.locator('[data-order-role]').selectOption('task:reader');
  assert.equal(await check.isChecked(), false);
  await check.check();
  await dialog.locator('[data-order-title]').fill('Prüfen');
  assert.equal(await check.isChecked(), false);
  await check.check();
  await send.click();
  const result = chat.locator('[data-handoff-result]');
  const reload = result.getByRole('button', {name: 'Gespräch neu laden'});
  await reload.waitFor();
  assert.equal(await openTask.count(), 0);
  assert.equal(await result.locator('a').count(), 0);
  assert.deepEqual(reads, []);
  assert.equal(calls[0].title, '@task:reader Prüfen');
  await reload.click();
  await result.getByText('Abgenommen <em>als Text</em>', {exact: true}).waitFor();
  assert.equal(await openTask.count(), 0);
  assert.equal(calls.length, 1);
  assert.deepEqual(reads, ['GET']);
});

test('a chat order never renders an unverified result or an abandoned draft', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, chat, openTask, calls, url} = await chatTaskPage(t);
  const dialog = chat.locator('[data-handoff-dialog]');
  const title = dialog.locator('[data-order-title]');
  await openTask.click();
  await title.fill('Entwurf allein');
  await dialog.getByRole('button', {name: 'Abbrechen'}).click();
  await dialog.waitFor({state: 'detached'});
  assert.equal(calls.length, 0);
  await openTask.click();
  assert.equal(await title.inputValue(), '');
  await dialog.locator('[data-recipient]').selectOption('system-blueprint-5');
  await title.fill('Antrag');
  await dialog.getByRole('checkbox').check();
  await dialog.locator('[data-recipient]').selectOption('system-blueprint-7');
  assert.equal(await dialog.getByRole('checkbox').isChecked(), false);
  await dialog.getByRole('checkbox').check();
  await page.route(origin + url, route => route.fulfill({json: {
    success: false, runtime_verified: true, result: 'Fremder Text',
  }}), {times: 1});
  await dialog.locator('[data-confirm-order]').click();
  const result = chat.locator('[data-handoff-result]');
  await result.getByText('Das Ergebnis konnte nicht bestätigt werden.').waitFor();
  assert.equal((await chat.textContent()).includes('Fremder Text'), false);
  await result.getByRole('button', {name: 'Lauf prüfen'}).click();
  await result.getByText('Abgenommen <em>als Text</em>', {exact: true}).waitFor();
  assert.equal(calls.length, 1);
});

test('an automatic retry shows its own result beside the failed first attempt in chat', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, chat, visit, turn, receipt, calls, url} = await chatTaskPage(t);
  const follow = {...receipt, run: '7'.repeat(32)};
  turn.handoff = {...receipt, state: 'interrupted', reason_code: 'agent_run_interrupted', follow_up: follow};
  const serve = row => route => route.fulfill({json: {
    success: true, runtime_verified: true, execution: {
      schema: 'bach.worker-execution.v1', worker_id: row.agent_id, task_id: row.task_id, generation: row.run,
      state: row.state, error_code: row.reason_code, terminal: true, worker_thread_started: true,
      service_instance: 'b'.repeat(32), start_request_id: 'd'.repeat(32),
    }, started_at: '2026-12-30T06:00:00+00:00', finished_at: '2026-12-30T06:00:03+00:00',
    ...(row === follow ? {handoff_origin: receipt.run, result: 'Neues Ergebnis'} : {follow_up: follow, result: 'Abbruch'}),
  }});
  await page.route(origin + url, serve(turn.handoff));
  await page.route(origin + url.replace(receipt.run, follow.run), serve(follow));
  await visit();
  const panel = chat.locator('[data-handoff-result]');
  await panel.getByText('Neues Ergebnis', {exact: true}).waitFor({timeout: 3500});
  assert.equal(await panel.locator('[data-first-attempt]').count(), 1);
  assert.match(await panel.locator('[data-first-attempt]').innerText(), /Erster Versuch/);
  assert.equal(await panel.locator('a[href="/agenten/running?task=17"]').count(), 1);
  assert.deepEqual(calls, []);
});
