import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chatProviderErrorMessage, clearChatProvider, describeChatProvider, loadChatProvider, readChatProvider, saveChatProvider,
} from '../src/lib/chat-provider.mjs';

const state = (changes = {}) => ({
  schema: 'mile201.chat-provider.v1', editable: true, selected: null, available: false,
  reason_code: 'gui_chat_provider_not_configured',
  backends: [{id: 'ollama', reachable: true, models: ['small', 'large']}, {id: 'lmstudio', reachable: false, models: []}],
  ...changes,
});
const none = [{id: 'ollama', reachable: false, models: []}, {id: 'lmstudio', reachable: false, models: []}];

test('only an answer that follows the contract is shown, unknown providers are left out', () => {
  assert.equal(readChatProvider(state()).backends.length, 2);
  assert.deepEqual(readChatProvider(state({backends: [{id: 'later', reachable: true, models: ['m']}]})).backends, []);
  for (const broken of [null, {}, state({schema: 'x'}), state({editable: 'yes'}), state({selected: {backend: 'ollama'}}),
    state({selected: {backend: 'toString', model: 'm'}}), state({backends: [{id: 'ollama', reachable: true, models: [5]}]})]) {
    assert.equal(readChatProvider(broken), null);
  }
});

test('the status names the next step for each situation', () => {
  const selected = {backend: 'ollama', model: 'small'};
  assert.match(describeChatProvider(state()), /^Noch kein Modell ausgewählt/);
  assert.match(describeChatProvider(state({backends: none})), /^Weder Ollama noch LM Studio antwortet/);
  assert.match(describeChatProvider(state({backends: [{id: 'ollama', reachable: true, models: []}]})), /noch kein Modell geladen/);
  assert.equal(describeChatProvider(state({selected, available: true, reason_code: null})), 'Ollama · small ist bereit.');
  assert.match(describeChatProvider(state({selected, reason_code: 'gui_chat_model_unavailable'})), /gerade nicht erreichbar\. Starte Ollama/);
  assert.match(describeChatProvider(state({selected, reason_code: 'gui_chat_library_unavailable'})), /Chat-Komponente fehlt/);
  assert.match(describeChatProvider(state({selected, available: true, editable: false})), /bereit\. Es ist im Startbefehl/);
});

test('requests follow the contract and a refusal keeps its reason', async () => {
  const calls = [];
  const host = (status, body) => async (path, options = {}) => {
    calls.push([options.method ?? 'GET', path, options.body]);
    return new Response(JSON.stringify(body), {status});
  };
  await loadChatProvider(host(200, state()));
  await saveChatProvider({backend: 'ollama', model: 'small', extra: 1}, host(200, state()));
  await clearChatProvider(host(200, state()));
  assert.deepEqual(calls, [
    ['GET', '/api/chat-provider', undefined],
    ['PUT', '/api/chat-provider', '{"backend":"ollama","model":"small"}'],
    ['DELETE', '/api/chat-provider', undefined],
  ]);
  const refused = await saveChatProvider({backend: 'ollama', model: 'gone'}, host(422, {detail: 'chat_provider_model_unknown'}))
    .catch(error => error);
  assert.equal(refused.status, 422);
  assert.match(chatProviderErrorMessage(refused), /nicht mehr angeboten/);
  await assert.rejects(loadChatProvider(host(200, {ok: true})), /invalid/);
  assert.match(chatProviderErrorMessage({code: 'constructor'}), /konnte nicht geladen/);
});
