import assert from 'node:assert/strict';
import test from 'node:test';
import {permissionPolicy, permissionFields, readRunResult, readTaskResult, taskResultLink, savePermissions} from '../src/lib/agent-permissions.mjs';
import {loadAgentMemory, addAgentMemory, removeAgentMemory} from '../src/lib/agent-memory.mjs';

const id = 'system-blueprint-3';
const run = {state: 'completed', blueprint_id: 3, task_id: 8, generation: 'a'.repeat(32), error_code: null,
  started_at: '2026-12-20T04:00:00Z', finished_at: '2026-12-20T04:01:00Z'};
const agent = {id, blueprint_id: 3, profile_version: 2, blueprint_version: 1, memory_mode: 'both',
  allow_task_context: false, last_run: run};
const core = {schema: 'bach.core-system-agents.v1', agents: [agent], configuration_version: 'v2',
  memory_modes: ['none', 'private', 'shared', 'both'], memory_unavailable_reason: null, task_context_supported: true};
const policy = permissionPolicy(core);
const receipt = {slot_id: id, profile_version: 2, configuration_version: 'v2', memory_mode: 'both',
  allow_task_context: false, worker_started: false};
const request = {id: 3, version: 'v1', blueprintVersion: 1, policy, permissions: permissionFields(policy, 'both', false)};
const reply = value => new Response(JSON.stringify(value));

test('access and schedule rights are independently restricted to supported host settings', () => {
  assert.equal(permissionPolicy({agents: []}), null);
  assert.equal(permissionPolicy({...core, memory_modes: ['private']}).invalid, true);
  const old = permissionPolicy({...core, memory_modes: ['none'], task_context_supported: false});
  assert.deepEqual(permissionFields(old, 'none', false), {memory_mode: 'none'});
  assert.throws(() => permissionFields(old, 'both', false));
  assert.throws(() => permissionFields(old, 'none', true));
  assert.deepEqual(permissionFields(policy, 'none', true), {memory_mode: 'none', allow_task_context: true});
});

test('setup and edits require matching receipts and a single matching device readback', async () => {
  for (const execution of [undefined, {backend: 'mlx', model: 'test', memory_mode: 'shared', allow_task_context: true}]) {
    const input = {...request, execution, profile: execution ? {...agent, profile_version: 1} : {...agent, profile_version: 1, memory_mode: 'none', allow_task_context: true}};
    const calls = [];
    await savePermissions(input, async (path, options) => {
      calls.push(path);
      if (!options.body) return reply(core);
      assert.deepEqual(JSON.parse(options.body), {memory_mode: 'both', allow_task_context: false, configuration_version: 'v1',
        ...(execution ? {expected_version: 1, execution: {backend: 'mlx', model: 'test', mode: 'safe'}} : {})});
      return reply(receipt);
    });
    assert.deepEqual(calls, [execution ? '/api/agent-studio/blueprints/3/materialize' : '/api/agents/' + id + '/memory-mode',
      '/api/system/core-agents']);
    for (const change of [{slot_id: 'other'}, {memory_mode: 'private'}, {profile_version: 1}, {allow_task_context: true}]) {
      await assert.rejects(savePermissions(input, async (_, options) => reply(options.body ? {...receipt, ...change} : core)));
    }
    for (const change of [{agents: []}, {agents: [agent, agent]}, {configuration_version: 'stale'},
      {agents: [{...agent, blueprint_version: 2}]}, {agents: [{...agent, memory_mode: 'none'}]}]) {
      await assert.rejects(savePermissions(input, async (_, options) => reply(options.body ? receipt : {...core, ...change})));
    }
    await assert.rejects(savePermissions(input, async () => new Response('', {status: 409})), {status: 409});
  }
});

test('forbidden scopes never issue a request and scoped replies cannot switch scope or mode', async () => {
  let count = 0;
  const state = {schema: 'mile201.agent-memory.v1', agent_id: id, scope: 'shared', memory_mode: 'both', entries: [], max_entry_chars: 1000};
  const fetchImpl = async path => {
    count++;
    assert.ok(path.endsWith('?scope=shared'));
    return reply(state);
  };
  for (const read of [loadAgentMemory, (id, f, a) => addAgentMemory(id, 'A', f, a), (id, f, a) => removeAgentMemory(id, 1, f, a)]) {
    const before = count;
    for (const mode of ['none', 'private', 'other']) await assert.rejects(read(id, fetchImpl, {mode, scope: 'shared'}));
    assert.equal(count, before);
    await read(id, fetchImpl, {mode: 'both', scope: 'shared'});
    await assert.rejects(read(id, fetchImpl, {mode: 'shared', scope: 'shared'}));
    await assert.rejects(read(id, async () => reply(state), {mode: 'both', scope: 'private'}));
  }
});

test('only the exact finished run and current profile can reveal a result', async () => {
  const execution = {...run, schema: 'bach.worker-execution.v1', worker_id: id, service_instance: 'f'.repeat(32),
    start_request_id: 'request_123', worker_thread_started: true, terminal: true};
  const answer = {success: true, runtime_verified: true, execution, result: '<img src=x>', started_at: run.started_at, finished_at: run.finished_at};
  const read = (changes, source = core) => readRunResult(agent, 'v2', async path =>
    reply(path.endsWith('core-agents') ? source : {...answer, ...changes}));
  const note = {state: 'completed', worker_id: id, run: run.generation, result_available: true, result_private: true};
  const task = {id: 8, metadata: {agent_run: note}};
  for (const change of [{worker_id: '../tasks'}, {run: null}, {state: 'running'}, {result_available: false}, {result_private: false}]) {
    assert.equal(taskResultLink({...task, metadata: {agent_run: {...note, ...change}}}), null);
  }
  let reads = 0;
  assert.equal(await readTaskResult(task, async () => { reads++; return task; }, async () => reply(answer)), answer.result);
  assert.equal(reads, 2);
  let fetched = false;
  await assert.rejects(readTaskResult(task, async () => ({...task, id: 9}), async () => { fetched = true; }));
  assert.equal(fetched, false);
  await assert.rejects(readTaskResult(task, async () => task, async () => reply({...answer, execution: {...execution, task_id: 9}})));
  await assert.rejects(readTaskResult(task, async () => ++reads === 3 ? task : null, async () => reply(answer)));
  assert.equal(await read({}), answer.result);
  for (const altered of [{task_id: 4}, {worker_id: 'other'}, {generation: 'c'.repeat(32)}, {state: 'blocked'}, {terminal: false}]) {
    await assert.rejects(read({execution: {...execution, ...altered}}));
  }
  await assert.rejects(read({runtime_verified: false}));
  await assert.rejects(read({}, {...core, agents: [{...agent, last_run: {...run, generation: 'b'.repeat(32)}}]}));
});

test('retained grants survive a partial CAS update on a host without shared notes', async () => {
  const limited = {...core, memory_modes: ['none', 'private'], memory_unavailable_reason: 'agent_memory_context_unavailable'};
  const policy = permissionPolicy(limited);
  const permissions = permissionFields(policy, 'both', true, agent);
  const input = {...request, policy, permissions, profile: {...agent, profile_version: 1}};
  const calls = [];
  await savePermissions(input, async (_, options) => {
    if (options.body) {
      calls.push(JSON.parse(options.body));
      return reply({...receipt, allow_task_context: true});
    }
    return reply({...limited, agents: [{...agent, allow_task_context: true}]});
  });
  assert.deepEqual(calls, [{configuration_version: 'v1', allow_task_context: true}]);
  await assert.rejects(savePermissions(input, async () => new Response('', {status: 409})), {status: 409});
  await assert.rejects(savePermissions(input, async () => reply({...receipt, allow_task_context: true, memory_mode: 'none'})));
  await assert.rejects(savePermissions(input, async (_, options) => options.body
    ? reply({...receipt, allow_task_context: true})
    : reply({...limited, agents: [{...agent, memory_mode: 'none', allow_task_context: true}]})));
  assert.throws(() => permissionFields(policy, 'shared', true, agent));
  await savePermissions({...input, permissions: permissionFields(policy, 'none', false, agent)}, async (_, options) => {
    if (options.body) {
      assert.deepEqual(JSON.parse(options.body), {memory_mode: 'none', configuration_version: 'v1'});
      return reply({...receipt, memory_mode: 'none'});
    }
    return reply({...limited, agents: [{...agent, memory_mode: 'none'}]});
  });
});

test('matching stale receipts and readbacks cannot confirm a profile update', async () => {
  for (const [profile_version, configuration_version] of [[2, 'v2'], [1, 'v1'], [3, 'v2'], [4, 'v4']]) {
    const input = {...request, version: 'v2', profile: {...agent, memory_mode: 'none'}};
    await assert.rejects(savePermissions(input, async (_, options) => reply(options.body
      ? {...receipt, profile_version, configuration_version}
      : {...core, configuration_version, agents: [{...agent, profile_version}]})));
  }
});

test('only an explicit role change resets existing automatic work and needs both confirmations', async () => {
  for (const [revision, auto] of [[1, true], [2, false], [2, true]]) {
    const input = {...request, execution: {backend: 'mlx', model: 'test'}, blueprintVersion: revision,
      profile: {...agent, profile_version: 1, auto_work: auto}};
    const reset = revision === 2 && auto;
    const write = (ack, read) => savePermissions(input, async (_, options) => {
      if (!options.body) return reply({...core, agents: [{...agent, blueprint_version: revision, auto_work: read}]});
      const sent = JSON.parse(options.body).execution;
      assert.equal(Object.hasOwn(sent, 'auto_work'), reset);
      if (reset) assert.equal(sent.auto_work, false);
      return reply({...receipt, auto_work: ack});
    });
    await write(reset ? false : auto, reset ? false : auto);
    if (reset) {
      await assert.rejects(write(true, false));
      await assert.rejects(write(false, true));
    }
  }
});

test('device reply flags cannot confirm an otherwise matching permission update', async () => {
  const input = {...request, profile: {...agent, profile_version: 1, memory_mode: 'none', allow_task_context: true}};
  for (const conflict of [{ok: false}, {success: false}, {ok: 'yes'}]) {
    assert.equal(permissionPolicy({...core, ...conflict}).invalid, true);
    await assert.rejects(savePermissions(input, async (_, options) => reply(options.body ? {...receipt, ...conflict} : core)));
    await assert.rejects(savePermissions(input, async (_, options) => reply(options.body ? receipt : {...core, ...conflict})));
  }
});
