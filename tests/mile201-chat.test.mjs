import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkMile201Chat, mile201ChatHasHistory, mile201ChatMessage, mile201ChatNeedsModelChoice,
  newMile201ChatId, readMile201ChatHistory, sendMile201Chat,
} from '../src/lib/mile201-chat.mjs';

const chatA = 'slot:buddha_chat:' + 'a'.repeat(32);
const chatB = 'slot:buddha_chat:' + 'b'.repeat(32);
const reply = (value, status = 200) => Response.json(value, {status});
const readiness = (chatId, available = true) => reply({
  chat_id: chatId, ok: available, load_required: false, readiness_state: available ? 'ready' : 'unavailable',
  reason_code: available ? null : 'gui_chat_model_unavailable',
});

test('the model choice is offered only when it can help', () => {
  for (const code of ['gui_chat_provider_not_configured', 'gui_chat_model_unavailable']) {
    assert.equal(mile201ChatNeedsModelChoice({ready: false, code}), true);
  }
  assert.equal(mile201ChatNeedsModelChoice({ready: false, code: 'gui_chat_library_unavailable'}), false);
  assert.equal(mile201ChatNeedsModelChoice({ready: true}), false);
});

test('native chat IDs match the host-supported slot, and unconfigured readiness never POSTs', async () => {
  const id = newMile201ChatId();
  assert.match(id, /^slot:buddha_chat:[a-f0-9]{32}$/);
  assert.notEqual(id, newMile201ChatId());
  let calls = 0;
  const outcome = await sendMile201Chat(id, 'Frage', {fetchImpl: async (path, options) => {
    calls += 1;
    assert.equal(options.method, undefined);
    const url = new URL(path, 'https://gui.test');
    assert.equal(url.pathname, '/api/chat-control/readiness');
    assert.deepEqual([...url.searchParams], [['chat_id', id]]);
    return readiness(id, false);
  }});
  assert.deepEqual(outcome, {ready: false, code: 'gui_chat_model_unavailable'});
  assert.match(mile201ChatMessage(outcome), /Modell.*nicht erreichbar/);
  assert.equal(calls, 1);
});

test('readiness must be explicit, current, and require no model loading', async () => {
  await assert.rejects(checkMile201Chat(chatA, {fetchImpl: async () => readiness(chatB)}));
  await assert.rejects(checkMile201Chat(chatA, {fetchImpl: async () => reply({
    chat_id: chatA, ok: true, readiness_state: 'ready', load_required: true,
  })}));
  await assert.rejects(checkMile201Chat(chatA, {fetchImpl: async () => reply({}, 401)}), error => {
    assert.match(mile201ChatMessage(error), /Geräteanmeldung/);
    return true;
  });
});

test('the only POST sends chat_id and the accepted composer text, with no draft in the URL', async () => {
  const prompt = 'Prüfe die Liste.\nWas gehört hinein?';
  const calls = [];
  let started = 0;
  const result = await sendMile201Chat(chatA, prompt, {
    onSending: () => { started += 1; },
    fetchImpl: async (path, options) => {
      calls.push({path, options});
      if (!options.method) return readiness(chatA);
      return reply({ok: true, chat_id: chatA, answer: 'Zuerst die offenen Punkte.'});
    },
  });
  assert.equal(calls.length, 2);
  assert.equal(started, 1);
  assert.equal(calls[1].path, '/api/chat-control/chat');
  assert.equal(calls[1].options.method, 'POST');
  assert.equal(calls[1].options.redirect, 'error');
  assert.deepEqual(JSON.parse(calls[1].options.body), {chat_id: chatA, prompt});
  assert.deepEqual(result, {ready: true, answer: 'Zuerst die offenen Punkte.'});
  await assert.rejects(sendMile201Chat(chatA, '   ', {fetchImpl: () => assert.fail('Blank draft reached the API')}));
});

test('an uncertain send is never automatically repeated', async () => {
  const results = [
    () => { throw new TypeError('Connection dropped'); },
    () => reply({ok: true, chat_id: chatB, answer: 'Another conversation'}),
    () => reply({detail: 'gui_chat_store_unavailable'}, 503),
  ];
  for (const result of results) {
    let calls = 0;
    await assert.rejects(sendMile201Chat(chatA, 'Entwurf', {fetchImpl: async () => {
      calls += 1;
      return calls === 1 ? readiness(chatA) : result();
    }}), error => error.uncertain);
    assert.equal(calls, 2);
  }
});

test('archive requires an advertised GET and reads the native response and ordered older page', async () => {
  const path = '/api/chat-control/history';
  assert.equal(mile201ChatHasHistory(null), false);
  assert.equal(mile201ChatHasHistory({endpoints: [{method: 'GET', path, available: false}]}), false);
  assert.equal(mile201ChatHasHistory({endpoints: [{method: 'POST', path, available: true}]}), false);
  assert.equal(mile201ChatHasHistory({endpoints: [{method: 'GET', path, available: true}]}), true);
  const session = {chat_id: chatA, title: 'Rückfragen', turn_count: 35, updated_at: null};
  const turn = {sequence: 1, prompt: 'Frage', answer: 'Antwort', created_at: null};
  const requests = [];
  const service = async target => {
    const url = new URL(target, 'https://gui.test');
    assert.equal(url.pathname, path);
    requests.push([...url.searchParams]);
    return url.searchParams.has('chat_id')
      ? reply({ok: true, chat_id: chatA, turns: [turn, {...turn, sequence: 2}], has_more: false})
      : reply({ok: true, sessions: [session], has_more: true});
  };
  assert.deepEqual(await readMile201ChatHistory({}, service), {sessions: [session], hasMore: true});
  const older = await readMile201ChatHistory({chatId: chatA, offset: 30}, service);
  assert.deepEqual(older.turns.map(entry => entry.sequence), [1, 2]);
  assert.deepEqual(requests, [
    [['limit', '30'], ['offset', '0']],
    [['limit', '30'], ['offset', '30'], ['chat_id', chatA]],
  ]);
  assert.equal(older.hasMore, false);
  await assert.rejects(readMile201ChatHistory({chatId: chatA}, async () =>
    reply({ok: true, chat_id: chatA, turns: [{...turn, sequence: 2}, turn], has_more: false})));
});
