import {silenceBrowser} from '../scripts/quiet-browser.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const origin = 'https://gui.test';
const chatA = 'slot:buddha_chat:' + 'a'.repeat(32);
const chatB = 'slot:buddha_chat:' + 'b'.repeat(32);
const prompt = 'Dies ist eine Testnachricht.';
const answer = 'Dies ist die bestätigte Testantwort.';
const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const markup = source('src/pages/chat.astro').split('---')[2]
  .replace(/<\/?BachLayout[^>]*>/g, '')
  .replace(/<UiIcon[^>]*\/>/g, '')
  .replace('<style is:global>', '<style>')
  .replace('data-shared-chat hidden', 'data-shared-chat')
  .replace(/<script>[\s\S]*?<\/script>/g, '<script type="module" src="/src/scripts/chat-page.mjs"></script>');
const scripts = new Map([
  'src/scripts/chat-page.mjs', 'src/lib/chat-client.mjs',
  'src/lib/transcript-history.mjs', 'src/lib/prompt-library.mjs',
].map(path => ['/' + path, source(path)]));

let browser;
test.before(async () => {
  const {chromium} = await import('playwright-core');
  const channel = process.env.PLAYWRIGHT_CHANNEL;
  try { browser = await chromium.launch(channel ? {channel} : {}); }
  catch (error) { if (channel) throw error; }
});
test.after(() => browser?.close());

async function openChat(t, {holdReopen = false, reject = false, failReadback = false} = {}) {
  const context = await browser.newContext({locale: 'de-DE'});
  await silenceBrowser(context);
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const sendStarted = Promise.withResolvers();
  const sendGate = Promise.withResolvers();
  const reopenStarted = Promise.withResolvers();
  const reopenGate = Promise.withResolvers();
  t.after(async () => {
    sendGate.resolve();
    reopenGate.resolve();
    await context.close();
    assert.deepEqual(errors, []);
  });
  const sessions = [
    {id: 17, chat_id: chatA, name: 'Test A', source: 'user', archived: false},
    {id: 18, chat_id: chatB, name: 'Test B', source: 'user', archived: false},
  ];
  const persisted = new Map(sessions.map(session => [session.chat_id, []]));
  const posts = [];
  let aReads = 0;
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const path = url.pathname;
    const json = (body, status = 200) => route.fulfill({status, json: body});
    if (path === '/chat') {
      return route.fulfill({contentType: 'text/html; charset=utf-8', body: '<!doctype html>' + markup});
    }
    if (scripts.has(path)) {
      return route.fulfill({contentType: 'text/javascript; charset=utf-8', body: scripts.get(path)});
    }
    if (path === '/api/agent-history/sessions') {
      const {searchParams} = url;
      return json({schema: 'bach.chat-sessions.v1', source: 'session_snapshots', snapshot_type: 'chat-transcript.v1',
        agent_id: null, context: 'global', archive: searchParams.get('archive'), source_filter: 'user',
        offset: Number(searchParams.get('offset')), limit: Number(searchParams.get('limit')),
        total: sessions.length, has_more: false, save_limits: {max_messages: 1000, max_content_chars: 100000},
        sessions: sessions.map(row => ({...row, stored_message_count: persisted.get(row.chat_id).length}))});
    }
    if (path.startsWith('/api/agent-history/sessions/')) {
      const row = sessions.find(session => session.id === Number(path.split('/').at(-1)));
      const messages = [...persisted.get(row.chat_id)];
      if (row.id === 17 && ++aReads === 2 && holdReopen) {
        reopenStarted.resolve();
        await reopenGate.promise;
      }
      if (row.id === 17 && aReads === 3 && failReadback) return json({error: 'Testverlauf temporär nicht verfügbar'}, 503);
      return json({...row, schema: 'bach.chat-session.v1', source: 'session_snapshots', snapshot_id: row.id,
        agent_id: null, context: 'global', available_excerpt: true, system_messages_included: false,
        reasoning_included: false, messages, chat_source: 'user', stored_message_count: messages.length});
    }
    if (path === '/api/prompt-library') return json({prompts: [], categories: []});
    if (path === '/api/chat-control/readiness') return json({chat_id: url.searchParams.get('chat_id'), ready: true});
    if (path === '/api/chat-control/chat') {
      const body = route.request().postDataJSON();
      posts.push(body);
      if (posts.length === 1) {
        sendStarted.resolve();
        await sendGate.promise;
        if (reject) return json({error: 'Test-Backend vorübergehend nicht verfügbar'}, 503);
      }
      if (!persisted.has(body.chat_id)) persisted.set(body.chat_id, []);
      const messages = persisted.get(body.chat_id);
      messages.push({index: messages.length, role: 'user', content: body.prompt},
        {index: messages.length + 1, role: 'assistant', content: answer, answer_status: 'success'});
      return json({ok: true, answer});
    }
    return route.fulfill({status: 404});
  });

  const status = page.locator('#chat-status');
  const input = page.locator('#chat-input');
  const send = page.locator('#chat-send-btn');
  const displayed = () => page.locator('#chat-messages .chat-bubble-text').allTextContents();
  const loaded = () => status.filter({hasText: 'Verlauf geladen:'}).waitFor();
  const select = id => page.locator(`[data-snapshot-id="${id}"]`).click();
  const reply = () => page.waitForResponse(response => response.url().endsWith('/api/chat-control/chat'));
  const readBack = async id => (await page.evaluate(async snapshot =>
    (await fetch('/api/agent-history/sessions/' + snapshot)).json(), id)).messages.map(message => message.content);
  await page.goto(origin + '/chat?resume_session=17');
  await loaded();
  await input.fill(prompt);
  await send.click();
  await sendStarted.promise;
  assert.deepEqual(posts, [{chat_id: chatA, prompt}]);
  return {
    page, input, send, status, loaded, select, readBack, displayed, posts, reply,
    reopenStarted: reopenStarted.promise, releaseReopen: reopenGate.resolve,
    async finish() {
      const response = reply();
      sendGate.resolve();
      assert.equal((await response).status(), reject ? 503 : 200);
    },
  };
}

for (const holdReopen of [false, true]) {
  test(`reopening the same saved chat reconciles one confirmed turn (delayed GET: ${holdReopen})`, async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const chat = await openChat(t, {holdReopen});
    await chat.select(17);
    if (holdReopen) await chat.reopenStarted;
    else await chat.loaded();
    await chat.finish();
    chat.releaseReopen();
    await chat.page.locator('.chat-bubble-assistant').filter({hasText: answer}).waitFor();
    assert.deepEqual(await chat.displayed(), [prompt, answer]);
    assert.equal(await chat.input.inputValue(), '');
    assert.deepEqual(await chat.readBack(17), [prompt, answer]);
    assert.equal(chat.posts.length, 1);

    // A deliberate later submission of the same words is a distinct turn.
    await chat.input.fill(prompt);
    const reply = chat.reply();
    await chat.send.click();
    await reply;
    await chat.page.waitForFunction(() => document.querySelectorAll('.chat-bubble-assistant').length === 2);
    assert.deepEqual(await chat.readBack(17), [prompt, answer, prompt, answer]);
    assert.deepEqual(chat.posts, [{chat_id: chatA, prompt}, {chat_id: chatA, prompt}]);
  });
}

test('a fresh edit of the same text survives a saved chat confirmation', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const chat = await openChat(t);
  await chat.select(17);
  await chat.loaded();
  await chat.input.fill('Ein neuer Entwurf');
  await chat.input.fill(prompt);
  await chat.finish();
  await chat.page.locator('.chat-bubble-assistant').filter({hasText: answer}).waitFor();
  assert.equal(await chat.input.inputValue(), prompt);
  assert.deepEqual(await chat.readBack(17), [prompt, answer]);
  assert.equal(chat.posts.length, 1);
});

for (const otherSavedChat of [true, false]) {
  test(`a different ${otherSavedChat ? 'saved chat' : 'new chat'} keeps its view and draft`, async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const chat = await openChat(t);
    if (otherSavedChat) {
      await chat.select(18);
      await chat.loaded();
    } else {
      await chat.page.locator('#chat-new').click();
    }
    const initial = await chat.displayed();
    await chat.input.fill('Ein unabhängiger Entwurf');
    await chat.finish();
    assert.deepEqual(await chat.readBack(17), [prompt, answer]);
    assert.deepEqual(await chat.readBack(18), []);
    assert.deepEqual(await chat.displayed(), initial);
    assert.equal(await chat.input.inputValue(), 'Ein unabhängiger Entwurf');
    assert.equal(chat.posts.length, 1);
  });
}

test('a failed send after reopening keeps the input and offers a retry in the same chat', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const chat = await openChat(t, {reject: true});
  await chat.select(17);
  await chat.loaded();
  await chat.finish();
  const retry = chat.page.getByRole('button', {name: 'Erneut senden'});
  await retry.waitFor();
  assert.equal(await chat.input.inputValue(), prompt);
  assert.match((await chat.displayed()).at(-1), /HTTP 503/);
  assert.deepEqual(await chat.readBack(17), []);

  const reply = chat.reply();
  await retry.click();
  await reply;
  await chat.page.locator('.chat-bubble-assistant').filter({hasText: answer}).waitFor();
  assert.equal(await chat.input.inputValue(), '');
  assert.deepEqual(await chat.displayed(), [prompt, answer]);
  assert.deepEqual(await chat.readBack(17), [prompt, answer]);
  assert.deepEqual(chat.posts, [{chat_id: chatA, prompt}, {chat_id: chatA, prompt}]);
});

test('a failed readback after confirmed sending does not offer a resend', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const chat = await openChat(t, {failReadback: true});
  await chat.select(17);
  await chat.loaded();
  await chat.finish();
  await chat.status.filter({hasText: 'Antwort empfangen. Verlauf konnte nicht aktualisiert werden:'}).waitFor();
  assert.equal(await chat.input.inputValue(), '');
  assert.equal(await chat.page.getByRole('button', {name: 'Erneut senden'}).count(), 0);
  assert.deepEqual(await chat.readBack(17), [prompt, answer]);
  assert.equal(chat.posts.length, 1);
});

test('a new unsaved chat can send independently while the saved chat is pending', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const chat = await openChat(t);
  await chat.page.locator('#chat-new').click();
  const newPrompt = 'Erste Nachricht im neuen Testchat';
  await chat.input.fill(newPrompt);
  const reply = chat.reply();
  await chat.send.click();
  assert.equal((await reply).status(), 200);
  await chat.page.locator('.chat-bubble-assistant').filter({hasText: answer}).waitFor();
  assert.equal(await chat.input.inputValue(), '');
  const newChatId = chat.posts[1].chat_id;
  assert.match(newChatId, /^slot:buddha_chat:[a-f0-9]{32}$/);
  assert.notEqual(newChatId, chatA);
  assert.notEqual(newChatId, chatB);
  await chat.input.fill('Nächster Entwurf');
  await chat.finish();
  assert.deepEqual(await chat.displayed(), ['Neuer Chat. Schreib unten eine Nachricht oder wähle links einen früheren Verlauf.',
    newPrompt, answer]);
  assert.equal(await chat.input.inputValue(), 'Nächster Entwurf');
  assert.deepEqual(await chat.readBack(17), [prompt, answer]);
  assert.deepEqual(chat.posts, [{chat_id: chatA, prompt}, {chat_id: newChatId, prompt: newPrompt}]);
});
