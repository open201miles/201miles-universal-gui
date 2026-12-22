import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addAgentMemory, agentMemoryErrorMessage, hostKeepsAgentMemory, memoryUnavailableReason, loadAgentMemory, removeAgentMemory,
} from '../src/lib/agent-memory.mjs';

const agent = 'system-blueprint-7';
const state = {schema: 'mile201.agent-memory.v1', agent_id: agent, entries: [{id: 3, content: 'Kurz.'}], max_entry_chars: 1000};
const answer = (payload, status = 200) => async (url, options) => {
  answer.last = {url, ...options};
  return new Response(JSON.stringify(payload), {status});
};

test('the notes of one agent are read, added and deleted by its own address', async () => {
  assert.deepEqual((await loadAgentMemory(agent, answer(state))).entries, state.entries);
  assert.equal(answer.last.url, '/api/agents/system-blueprint-7/memory');
  await addAgentMemory(agent, 'Kurz.', answer(state, 201));
  assert.deepEqual([answer.last.method, answer.last.body], ['POST', '{"content":"Kurz."}']);
  await removeAgentMemory(agent, 3, answer(state));
  assert.deepEqual([answer.last.method, answer.last.url], ['DELETE', '/api/agents/system-blueprint-7/memory/3']);
  for (const other of [{...state, agent_id: 'system-blueprint-8'}, {...state, entries: [{id: 3}]}, {}, null])
    await assert.rejects(loadAgentMemory(agent, answer(other)));
});

test('a refusal names what to do', async () => {
  const error = await addAgentMemory(agent, 'x', answer({detail: 'agent_memory_full'}, 409)).catch(caught => caught);
  assert.match(agentMemoryErrorMessage(error), /voll/);
  assert.match(agentMemoryErrorMessage({status: 401}), /Geräteanmeldung/);
  assert.match(agentMemoryErrorMessage({code: 'constructor'}), /nicht geladen/);
});

test('only a host that names the memory offers it', () => {
  const entry = {method: 'GET', path: '/api/agents/{id}/memory'};
  assert.equal(hostKeepsAgentMemory({endpoints: [entry]}), true);
  for (const other of [null, {}, {endpoints: [{...entry, method: 'POST'}]}]) assert.equal(hostKeepsAgentMemory(other), false);
});

test('the host can explicitly withdraw the read capability even while writes are listed', () => {
  const entry = {method: 'GET', path: '/api/agents/{id}/memory', available: true};
  const missing = {...entry, available: false, reason_code: 'agent_memory_module_unavailable'};
  assert.equal(hostKeepsAgentMemory({endpoints: [entry]}), true);
  assert.equal(memoryUnavailableReason({endpoints: [entry]}), null);
  assert.equal(memoryUnavailableReason({endpoints: []}), null);
  for (const endpoints of [[missing], [entry, missing], [missing, {...entry, method: 'POST'}]]) {
    assert.equal(hostKeepsAgentMemory({endpoints}), false);
    assert.equal(memoryUnavailableReason({endpoints}), 'moduleMissing');
  }
  assert.equal(memoryUnavailableReason({endpoints: [{...entry, available: false}]}), 'unavailable');
});
