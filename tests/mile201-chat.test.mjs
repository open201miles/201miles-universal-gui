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

const source = 'skill:pingpong:pingpong';
const direct = 'library-' + 'e'.repeat(64), moduleSlot = 'module-role-2-v1';
const revision = 'b'.repeat(40);
const receipt = {id: '26f51332-614c-4738-9498-2b55fb942407', source_ref: source, source_revision: revision,
  reason: 'explicit', backend: 'ollama', model: 'Local', controller: 'agents-heart', selector: 'clutch'};
const routed = {status: 'resolved', authority: 'none', reason: 'explicit', source_ref: source, source_revision: revision};

async function deliver({slot = moduleSlot, sources = [source], route, assignment = receipt}) {
  const id = 'slot:' + slot + ':' + 'c'.repeat(32);
  return sendMile201Chat(id, 'Check', {fetchImpl: async path => path.includes('readiness')
    ? reply({ok: true, chat_id: id, load_required: false, readiness_state: 'ready',
        role_context: {title: 'Test', sources}})
    : reply({ok: true, chat_id: id, answer: 'Confirmed text', route, role_assignment: assignment})});
}

test('direct library, copied fixed roles and composed roles have different evidence', async () => {
  for (const [options, expected] of [
    [{slot: direct}, 'explicit'],
    [{sources: [], assignment: {...receipt, reason: 'fixed_role'}}, 'fixed_role'],
    [{route: routed}, 'explicit'],
    [{route: {...routed, reason: 'intent'}, assignment: {...receipt, reason: 'intent'}}, 'intent'],
    [{route: {...routed, reason: 'fixed_role'}, assignment: {...receipt, reason: 'fixed_role'}}, 'fixed_role'],
  ]) {
    const result = await deliver(options);
    assert.equal(result.assignment.reason, expected);
    assert.equal(result.assignment.coordinated, true);
    assert.equal(result.assignment.source, source);
  }
});

for (const [label, options] of [
  ['no sources in direct slot', {slot: direct, sources: []}],
  ['intent with no binding', {slot: direct, sources: [], assignment: {...receipt, reason: 'intent'}}],
  ['fixed role in direct slot', {slot: direct, sources: [], assignment: {...receipt, reason: 'fixed_role'}}],
  ['explicit with no binding', {sources: []}],
  ['no route for a composed role', {}],
  ['incomplete route', {route: {source_ref: source}}],
  ['null route', {route: null, slot: direct}],
  ['route not resolved', {route: {...routed, status: 'missing'}}],
  ['route claims authority', {route: {...routed, authority: 'inconsistent'}}],
  ['different reasons', {route: {...routed, reason: 'intent'}}],
  ['different revisions', {route: {...routed, source_revision: 'c'.repeat(40)}}],
  ['wrong source', {route: {...routed, source_ref: 'other:other'}}],
  ['contradictory receipt', {route: routed, assignment: {...receipt, source_ref: 'other:other'}}],
  ['malformed receipt', {route: routed, assignment: {model: 'Partial'}}],
  ['route on the general chat', {slot: 'buddha_chat', route: routed}],
]) test('unconfirmed routing does not label the message for ' + label, async () => {
  assert.deepEqual(await deliver(options), {ready: true, answer: 'Confirmed text'});
});

test('history only admits recorded fields, never transient source or coordination labels', async () => {
  const view = {model: 'Unconfirmed', reason: 'explicit', coordinated: true, source, revision, backend: 'ollama'};
  const turn = {sequence: 1, prompt: 'Question', answer: 'Answer', created_at: null};
  for (const assignment of [{model: 'Partial'}, view, receipt]) {
    const history = await readMile201ChatHistory({chatId: chatA}, async () =>
      reply({ok: true, chat_id: chatA, turns: [{...turn, assignment, role_assignment: receipt, route: routed}], has_more: false}));
    assert.deepEqual(history.turns, [turn]);
  }
});

test('chat tasks require an unambiguous device route and one verified execution result', async () => {
  const {handoffsAvailable, handoffReceipt, readHandoff, postHandoff} = await import('../src/lib/chat-handoffs.mjs');
  const endpoints = [['GET', '/api/chat-control/history'], ['POST', '/api/chat-control/handoffs'],
    ['GET', '/api/system/core-agents'], ['GET', '/api/agent-studio/blueprints/{id}/runs/{run}'],
    ['GET', '/api/agent-studio/runs']].map(([method, path]) => ({method, path, kind: method === 'POST' ? 'action' : 'read',
      auth: 'device-bearer', available: true, reason_code: null}));
  assert.equal(handoffsAvailable({endpoints}), true);
  for (const row of endpoints) {
    for (const change of [{available: false}, {auth: 'none'}, {available: 1}, {method: 'X'}, {kind: 'unknown'},
      {reason_code: 'unavailable'}, {ok: false}, {success: false}]) {
      assert.equal(handoffsAvailable({endpoints: endpoints.map(r => r === row ? {...row, ...change} : r)}), false);
    }
    assert.equal(handoffsAvailable({endpoints: endpoints.concat(row)}), false);
  }
  const task_id = 29, agent_id = 'system-blueprint-9', run = '2'.repeat(32);
  const proof = {agent_id, task_id, run, state: 'completed', reason_code: null};
  const execution = {schema: 'bach.worker-execution.v1', worker_id: agent_id, task_id, generation: run,
    state: 'completed', terminal: true, error_code: null, worker_thread_started: true,
    service_instance: '4'.repeat(32), start_request_id: '9'.repeat(32)};
  const answer = {success: true, runtime_verified: true, execution, result: 'Nur dieses Ergebnis',
    started_at: '2026-12-30T06:00:00+00:00', finished_at: '2026-12-30T06:00:02+00:00'};
  const get = json => readHandoff(proof, async () => Response.json(json));
  assert.equal((await get(answer)).result, answer.result);
  for (const delta of [{ok: false}, {success: false}, {state: 'running'}, {task_id: 28}, {worker_id: 'system-blueprint-5'},
    {generation: '3'.repeat(32)}, {terminal: false}, {error_code: 'agent_run_timeout'}]) {
    await assert.rejects(get({...answer, execution: {...execution, ...delta}}));
  }
  for (const delta of [{ok: false}, {runtime_verified: false}, {finished_at: null}, {result: 123}]) {
    await assert.rejects(get({...answer, ...delta}));
  }
  for (const bad of [{agent_id: [agent_id]}, {ok: false}, {run: [run]}, {reason_code: 'conflict'}, {task_id: -1}]) {
    assert.equal(handoffReceipt({...proof, ...bad}), null);
  }
  const chat_id = 'slot:buddha_chat:' + 'b'.repeat(32);
  const body = {chat_id, sequence: 3, blueprint_id: 9, blueprint_version: 1, title: 'Freigabe',
    description: '', confirm_shared_task: true, configuration_version: 'a'.repeat(64)};
  const confirmed = {ok: true, chat_id, sequence: 3, handoff: proof};
  for (const changed of [{sequence: 4}, {ok: false}, {success: false}, {chat_id: 'another'},
    {handoff: {...proof, agent_id: 'system-blueprint-4'}}]) {
    let count = 0;
    await assert.rejects(postHandoff(body, async () => {
      count++;
      return Response.json({...confirmed, ...changed});
    }));
    assert.equal(count, 1);
  }
  let sent = false;
  await assert.rejects(postHandoff({...body, confirm_shared_task: false}, async () => { sent = true; }));
  assert.equal(sent, false);
});

test('chat recipients cannot invent routing choices from an inconsistent profile', async () => {
  const {chatTaskRecipients} = await import('../src/lib/mile201-agents.mjs');
  const role = {id: 'task:reader', source_revision: 'c'.repeat(40), style: 'brief'};
  const agent = {
    id: 'system-blueprint-9', blueprint_id: 9, name: 'Elif', next_task: null, profile_version: 2,
    blueprint_version: 1, status: 'ready', enabled: true, mode: 'safe', running: false,
    runtime_verified: true, runtime_reason_code: null, last_run: null,
  };
  const load = (fields, extra = {}) => chatTaskRecipients(async () => Response.json({
    schema: 'bach.core-system-agents.v1', agents: [{...agent, ...fields}], configuration_version: 'a'.repeat(64),
    runtime_verified: true, runtime_reason_code: null, run_slot: 'free', ...extra,
  }));
  assert.equal((await load({role_bindings: [role]})).agents.length, 1);
  assert.equal((await load({})).agents.length, 1);
  for (const role_bindings of [null, {}, [], [role, role], [null], [{...role, source_revision: 'invalid'}],
    [{...role, id: 'role without source'}], [{...role, style: 'tools'}]]) {
    await assert.rejects(load({role_bindings}));
  }
  for (const extra of [{run_slot: 'running'}, {runtime_verified: false}, {configuration_version: 'old'},
    {agents: [agent, agent]}, {ok: false}]) await assert.rejects(load({}, extra));
});

test('only the confirmed automatic retry can supply the result for a saved chat turn', async () => {
  const {handoffReceipt, readHandoff} = await import('../src/lib/chat-handoffs.mjs');
  const first = {run: '4'.repeat(32), agent_id: 'system-blueprint-8', task_id: 17,
    state: 'interrupted', reason_code: 'agent_run_interrupted'};
  const follow = {...first, run: '5'.repeat(32), state: 'completed', reason_code: null};
  const linked = {...first, follow_up: follow};
  const reply = (record, extra) => Response.json({
    success: true, runtime_verified: true, execution: {
      schema: 'bach.worker-execution.v1', worker_id: record.agent_id, task_id: record.task_id,
      generation: record.run, state: record.state, error_code: record.reason_code, terminal: true,
      worker_thread_started: true, service_instance: 'f'.repeat(32), start_request_id: 'a'.repeat(32),
    }, started_at: '2026-12-30T06:00:00+00:00', finished_at: '2026-12-30T06:00:05+00:00',
    result: record === first ? 'Interruption' : 'Correct retry', ...extra,
  });
  const calls = [];
  const read = (proof, origin, extra = {}) => readHandoff(proof, async path => {
    calls.push(path);
    return path.endsWith(first.run)
      ? reply(first, {follow_up: follow}) : reply(follow, {handoff_origin: origin, ...extra});
  });
  assert.deepEqual(handoffReceipt(linked), linked);
  const resumed = await read(first, first.run);
  assert.deepEqual(resumed, {receipt: linked, result: 'Correct retry'});
  assert.deepEqual(calls, [first, follow].map(row => '/api/agent-studio/blueprints/8/runs/' + row.run));
  for (const origin of [undefined, null, follow.run, '8'.repeat(32)]) await assert.rejects(read(linked, origin));
  await assert.rejects(read(linked, first.run, {follow_up: follow}));
  await assert.rejects(read(linked, first.run, {retry_pending: true}));
  await assert.rejects(readHandoff(linked, async () => reply(first, {})));
  for (const delta of [{ok: false}, {task_id: 9}, {agent_id: 'system-blueprint-5'}, {run: first.run},
    {follow_up: follow}, {retry_pending: true}, {state: 'blocked'}]) {
    assert.equal(handoffReceipt({...first, follow_up: {...follow, ...delta}}), null);
  }
  for (const delta of [{state: 'completed', reason_code: null}, {reason_code: 'agent_run_stopped'}, {retry_pending: true}]) {
    assert.equal(handoffReceipt({...linked, ...delta}), null);
  }
  const pending = await readHandoff(first, async () => reply(first, {retry_pending: true}));
  assert.deepEqual(pending, {receipt: {...first, retry_pending: true}, result: null});
  for (const reason_code of ['agent_run_stopped', 'agent_run_retry_expired']) {
    const current = {...first, state: reason_code === 'agent_run_stopped' ? 'interrupted' : 'blocked', reason_code};
    assert.deepEqual(await readHandoff(pending.receipt, async () => reply(current, {})), {receipt: current, result: null});
  }

  // A retry can fail after reading its parent. Read the parent once more
  // before reporting a terminal result or losing an upcoming retry.
  const second = {...follow, state: 'blocked', reason_code: 'agent_run_model_failed'};
  const third = {...follow, run: '6'.repeat(32)};
  const race = async (after, last) => {
    const queue = [
      [first, {follow_up: {...follow, state: 'running'}}],
      [second, {handoff_origin: first.run}],
      [first, after],
      [last, {handoff_origin: first.run}],
    ];
    const result = await readHandoff(first, async path => {
      const [row, extra] = queue.shift();
      assert.equal(path, '/api/agent-studio/blueprints/8/runs/' + row.run);
      return reply(row, extra);
    });
    assert.equal(queue.length, 0);
    return result;
  };
  const again = {follow_up: second, retry_pending: true};
  assert.deepEqual(await race(again, second), {receipt: {...first, ...again}, result: null});
  assert.deepEqual(await race({follow_up: third}, third), {receipt: {...first, follow_up: third}, result: 'Correct retry'});
  await assert.rejects(race({follow_up: {...third, state: 'running'}},
    {...third, state: 'blocked', reason_code: 'agent_run_timeout'}), /retry changed/);
  // A final result cannot be silently replaced by a later attempt.
  await assert.rejects(readHandoff(linked, async () => reply(first, {follow_up: third})), /inconsistent retry/);
});
