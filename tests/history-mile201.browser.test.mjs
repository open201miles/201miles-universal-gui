// /agenten/sessions on mile201: only the tabs and controls backed by this host, in plain words.
import test from 'node:test';
import assert from 'node:assert/strict';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const caps = {
  schema: 'mile201.gui.capabilities.v1', system: {id: 'mile201'}, schema_version: 11,
  endpoints: [
    {method: 'GET', path: '/api/agent-history/sessions', available: true},
    {method: 'GET', path: '/api/agent-history/sessions/{id}', available: true},
    {method: 'GET', path: '/api/agent-history/tasks', available: true},
  ],
  gui: {integrity_verified: true, release_pin_verified: true, files_verified: 46},
  pages: [{path: '/agenten/sessions', status: 'configured'}],
};

const sessionList = {
  schema: 'bach.chat-sessions.v1', source: 'session_snapshots', snapshot_type: 'chat-transcript.v1',
  context: 'global', agent_id: null, archive: 'all', total: 2, offset: 0, limit: 25, has_more: false,
  save_limits: {max_messages: 40, max_content_chars: 24000},
  sessions: [
    {id: 1, name: 'Alltagsfrage', chat_id: 'chat-1', context_class: null, agent_id: null, archived: false,
      stored_message_count: 2, created_at: null, updated_at: null, source: 'user', failed_count: 0},
    {id: 2, name: 'Lauf ohne Text', chat_id: 'run-2', context_class: null, agent_id: null, archived: false,
      stored_message_count: 2, created_at: '2026-12-20T10:15:00Z', updated_at: '2026-12-20T10:16:00Z', source: 'worker', failed_count: 0},
  ],
};

const sessionDetail = {
  schema: 'bach.chat-session.v1', source: 'session_snapshots', snapshot_id: 2, context: 'global', agent_id: null,
  available_excerpt: true, system_messages_included: false, reasoning_included: false,
  stored_message_count: 2, created_at: '2026-12-20T10:15:00Z', updated_at: '2026-12-20T10:16:00Z',
  archived: false, messages: [{index: 0, role: 'user', content: 'Water the plants'}, {index: 1, role: 'assistant', content: ''}],
};

test('history on mile201 shows only backed tabs, omits missing timestamps and avoids missing endpoints', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 390});
  const calls = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('bach_device_token', 'fictional-a'));
  await page.route(origin + '/api/**', async request => {
    const {pathname} = new URL(request.request().url());
    calls.push(pathname);
    if (pathname === '/api/gui/capabilities') return request.fulfill({json: caps});
    if (pathname === '/api/agent-history/sessions') return request.fulfill({json: sessionList});
    if (pathname === '/api/agent-history/sessions/2') return request.fulfill({json: sessionDetail});
    if (pathname === '/api/agent-history/tasks') return request.fulfill({json: {
      schema: 'bach.task-history.v1', source: 'task_history', total: 0, offset: 0, limit: 25, has_more: false,
      actors_included: false, content_changes_included: false, events: []}});
    return request.fulfill({status: 404, json: {detail: 'missing'}});
  });

  await page.goto(origin + '/agenten/sessions?tab=inbox');
  await page.locator('[data-snapshot-id="1"]').waitFor();

  assert.equal(await page.locator('[data-history-tab]:visible').count(), 2);
  assert.equal(await page.locator('[data-history-tab="sessions"]').getAttribute('aria-pressed'), 'true');
  for (const tab of ['inbox', 'returns', 'notes', 'lessons', 'funk']) {
    assert.equal(await page.locator(`[data-history-tab="${tab}"]`).isVisible(), false, tab);
  }
  const heading = await page.locator('#native-history h1').innerText();
  assert.match(heading, /Verlauf/);
  const visibleText = await page.locator('#native-history').innerText();
  assert.doesNotMatch(visibleText, /Lease|Taskereignisse|Diagnose|Transkript|Snapshot|Dialogkontext|Zeit nicht erfasst/);
  assert.equal(await page.locator('#history-profile').isVisible(), false);
  assert.equal(await page.locator('#history-archive').isVisible(), false);
  assert.equal(await page.locator('#history-source').inputValue(), 'all');
  assert.deepEqual(await page.locator('#history-source option').allTextContents(), ['Alles', 'Meine Chats', 'Agenten']);
  assert.equal(await page.locator('#history-problems').isVisible(), true);

  const entry = page.locator('#app-sidebar [data-nav-id="messages"]').first();
  assert.equal(await entry.getAttribute('href'), '/agenten/sessions');
  assert.equal(await entry.locator('.nav-label').textContent(), 'Verlauf');
  assert.equal(await entry.getAttribute('aria-current'), 'page');

  // Open the finished run without text in the dialog.
  await page.locator('[data-snapshot-id="2"]').click();
  const dialog = page.locator('#history-dialog');
  await dialog.getByText('Dieser Lauf ist abgeschlossen, hat aber keinen Text hinterlassen.').waitFor();
  assert.equal(await page.locator('#history-resume-link').isVisible(), false);
  assert.equal(await page.locator('#history-include-tools').isVisible(), false);
  await dialog.getByRole('button', {name: 'Schließen'}).click();

  assert.deepEqual(calls.filter(p => /\/api\/(agents$|memory\/sessions|task-returns|user-inbox)/.test(p)), []);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling at 390px');
  assert.deepEqual(errors, []);
});

test('history on mile201 is in English when English is chosen, and says what happened to a task', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 390});
  await page.addInitScript(() => {
    localStorage.setItem('bach_device_token', 'fictional-a');
    localStorage.setItem('bach-lang', 'en');
  });
  const named = {...sessionList, sessions: sessionList.sessions.map((row, at) => ({...row, name: at ? 'Run' : '', failed_count: at}))};
  const failedAnswer = {...sessionDetail, stored_message_count: 3, messages: [...sessionDetail.messages, {index: 2, role: 'assistant', content: 'No connection', answer_status: 'failed'}]};
  const event = {id: 5, task_id: 9, title: 'Water the plants', action: 'lease_release', field: 'status',
    changed_at: '2026-12-20T10:16:00Z', old_status: 'in_progress', new_status: 'done', current_task_status: 'done'};
  await page.route(origin + '/api/**', async request => {
    const {pathname} = new URL(request.request().url());
    if (pathname === '/api/gui/capabilities') return request.fulfill({json: caps});
    if (pathname === '/api/agent-history/sessions') return request.fulfill({json: named});
    if (pathname === '/api/agent-history/sessions/2') return request.fulfill({json: failedAnswer});
    if (pathname === '/api/agent-history/tasks') return request.fulfill({json: {
      schema: 'bach.task-history.v1', source: 'task_history', total: 1, offset: 0, limit: 25, has_more: false,
      actors_included: false, content_changes_included: false, events: [event]}});
    return request.fulfill({status: 404, json: {detail: 'missing'}});
  });
  const german = /[äöüß]|Nachricht|Aufgabe|Verlauf|Uhr|Alle|Quelle|Lauf|Jetzt|Agenten|Fehl/;
  await page.goto(origin + '/agenten/sessions');
  await page.locator('[data-snapshot-id="2"]').waitFor();
  assert.equal(await page.locator('#native-history .history-error[data-session-problem="failed"]').innerText(), 'Failed');
  assert.doesNotMatch(await page.locator('#native-history').innerText(), german);
  await page.locator('[data-snapshot-id="2"]').click();
  const dialog = page.locator('#history-dialog');
  await dialog.getByText('No connection').waitFor();
  await dialog.getByText('This run finished, but left no text.').waitFor();
  assert.match(await dialog.innerText(), /· Failed/);
  assert.doesNotMatch(await dialog.innerText(), german);
  await dialog.getByRole('button', {name: 'Close'}).click();
  await page.locator('[data-history-tab="tasks"]').click();
  await page.getByRole('heading', {name: 'Water the plants'}).waitFor();
  const text = await page.locator('#native-history').innerText();
  assert.match(text, /Task returned or completed/);
  assert.match(text, /In progress → Done/);
  assert.match(text, /Now: Done/);
  assert.doesNotMatch(text, german);
});

test('the menu of mile201 uses its own names in the other languages too', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201'});
  await page.addInitScript(() => localStorage.setItem('bach-lang', 'fr'));
  await page.goto(origin + '/help');
  const name = id => page.locator(`#app-sidebar [data-nav-id="${id}"] .nav-label`).first();
  await name('messages').filter({hasText: /^Historique$/}).waitFor();
  assert.equal(await name('life').textContent(), 'Calendrier & Routines');
});
