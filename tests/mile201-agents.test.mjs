import assert from 'node:assert/strict';
import test from 'node:test';
import {
  autoWorkHint, describeMile201Agent, hostRunsAgents, loadMile201Agents, mile201AgentMessage, setMile201AutoWork, startMile201Agent,
  stopMile201Agent,
} from '../src/lib/mile201-agents.mjs';
import {browser, open, origin} from './fixtures/workspace-browser.mjs';

const RUN = 'a'.repeat(32);
const agent = (changes = {}) => ({
  id: 'system-blueprint-3', blueprint_id: 3, blueprint_version: 1, name: 'Protokollhilfe', description: '',
  profile_version: 1, runtime_verified: true, status: changes.last_run?.state === 'running' ? 'running' : 'ready',
  running: changes.last_run?.state === 'running', runtime_reason_code: null, last_run: null, next_task: null, ...changes,
});
const run = (state, changes = {}) => ({
  blueprint_id: 3, generation: RUN, state, error_code: null, task_id: 8, task_title: 'Notizen ordnen', task_status: 'review',
  started_at: '2026-12-20T04:00:00+00:00', finished_at: state === 'running' ? null : '2026-12-20T04:05:00+00:00', ...changes,
});
const answer = (body, status = 200) => async (url, options) => {
  answer.calls.push({url, ...options});
  const value = typeof body === 'function' ? body(url, options) : body;
  return new Response(JSON.stringify(value), {status});
};
answer.calls = [];

test('an agent offers the one step that makes sense now', () => {
  const action = changes => describeMile201Agent(agent(changes.runtime_reason_code
    ? {status: changes.last_run?.state === 'running' ? 'running' : 'configured', running: null, runtime_verified: false, ...changes}
    : changes)).action;
  assert.equal(action({}), 'assign');
  assert.equal(action({next_task: {id: 1, version: 7, title: 'x'}}), 'start');
  assert.equal(action({next_task: {id: 1, version: 7, title: 'x'}, last_run: run('running')}), 'stop');
  assert.equal(action({runtime_reason_code: 'gui_chat_provider_not_configured'}), 'model');
  assert.equal(action({runtime_reason_code: 'agent_run_role_not_permitted'}), 'role');
  assert.equal(action({runtime_reason_code: 'gui_chat_library_unavailable'}), 'none');
  // A run that goes on can be stopped even when the model has been taken away.
  assert.equal(action({running: null, runtime_verified: false,
    runtime_reason_code: 'gui_chat_provider_not_configured', last_run: run('running')}), 'stop');
});

test('the last run says what came out of it', () => {
  const last = changes => describeMile201Agent(agent({last_run: run(...changes)})).rows[0];
  assert.equal(last(['completed']).text, 'Fertig, wartet auf deine Prüfung:');
  assert.equal(last(['completed', {task_status: 'done'}]).text, 'Fertig:');
  assert.match(last(['blocked', {error_code: 'agent_run_timeout'}]).note, /nicht rechtzeitig geantwortet/);
  assert.match(last(['blocked', {error_code: 'toString'}]).note, /internen Fehler/);
  assert.match(last(['interrupted', {error_code: 'agent_run_stopped'}]).note, /angehalten/);
  assert.match(last(['blocked', {error_code: 'agent_run_retry_expired'}]).note, /mehr als 24 Stunden/);
  assert.equal(last(['completed', {task_title: null}]).task.title, 'Aufgabe 8');
  assert.equal(last(['running']).label, 'Jetzt');
});

test('an agent on an older version of its role says so', () => {
  const labels = version => describeMile201Agent(agent({role: {id: 3, version}})).rows.map(row => row.label);
  assert.ok(labels(2).includes('Rolle'));
  assert.ok(!labels(1).includes('Rolle'));
});

test('agents come with their roles and a list that breaks the contract is refused', async () => {
  const list = agents => answer(url => url.endsWith('core-agents')
    ? {agents, configuration_version: 'v'} : {blueprints: [{id: 3, version: 4}]});
  await assert.rejects(loadMile201Agents(list([agent(), agent()])));
  const state = await loadMile201Agents(list([agent()]));
  assert.equal(state.agents[0].role.version, 4);
  for (const broken of [{id: 'system-blueprint-4'}, {name: null}, {next_task: {id: '1'}}]) {
    await assert.rejects(loadMile201Agents(list([agent(broken)])));
  }
});

test('only versioned device profiles identify their source and setup time independently of runs', async () => {
  const configured = '2026-12-19T13:07:33.123456+00:00';
  const profile = async (changes, schema = 'bach.core-system-agents.v1') => {
    const state = await loadMile201Agents(answer(url => url.endsWith('core-agents')
      ? {schema, agents: [agent({profile_version: 2, configured_at: configured, ...changes})], configuration_version: 'v'}
      : {blueprints: []}));
    return describeMile201Agent(state.agents[0]);
  };
  const expected = new Date(configured).toLocaleString('de-DE', {dateStyle: 'short', timeStyle: 'short'});
  const own = await profile({status: 'configured', running: null, runtime_verified: false,
    runtime_reason_code: 'gui_chat_library_unavailable'});
  assert.equal(own.state.id, 'unavailable');
  assert.deepEqual(own.rows.map(row => [row.label, row.text]), [
    ['Profilquelle', 'Geräteprofil in mile201'], ['Zuletzt konfiguriert', expected],
  ]);
  for (const configured_at of [undefined, null, 0, '0000-01-01T00:00:00Z', '2026-02-31T12:00:00Z', '2026-12-20', 'invalid']) {
    const result = await profile({configured_at, last_run: run('completed')});
    assert.equal(result.rows.at(-1).text, 'Zeitpunkt unbekannt');
    assert.equal(result.rows[0].label, 'Zuletzt');
  }
  for (const result of [await profile({profile_version: 0}), await profile({deviceProfile: true}, 'unknown')]) {
    assert.ok(!result.rows.some(row => ['Profilquelle', 'Zuletzt konfiguriert'].includes(row.label)));
  }
});

// AgentRuns.stop returns the execution read back by the host, even if the run has already ended.
const stopped = {schema: 'bach.worker-execution.v1', worker_id: 'system-blueprint-3', task_id: 8,
  start_request_id: 'c'.repeat(32), service_instance: 'd'.repeat(32), worker_thread_started: true,
  generation: RUN, terminal: true, state: 'interrupted', error_code: 'agent_run_stopped'};
const confirmation = {success: true, runtime_verified: true, execution: stopped,
  started_at: '2026-12-20T04:00:00+00:00', finished_at: '2026-12-20T04:05:00+00:00', result: 'Der Lauf wurde angehalten.'};
const source = (current, schema = 'bach.core-system-agents.v1', receipt = confirmation) => answer(url =>
  url.endsWith('core-agents') ? {schema, agents: [current], configuration_version: 'v'}
    : url.endsWith('blueprints') ? {blueprints: [{id: current.blueprint_id, version: 1}]} : receipt);

test('only the host blueprint path range can identify a worker', async () => {
  for (const blueprint_id of [-1, 0, 1, 2147483647, 2147483648]) {
    const active = agent({id: 'system-blueprint-' + blueprint_id, blueprint_id, last_run: run('running', {blueprint_id})});
    const fetchImpl = source(active, undefined, {...confirmation, execution: {...stopped, worker_id: active.id}});
    const before = answer.calls.length;
    if (blueprint_id === 1 || blueprint_id === 2147483647) {
      const {agents: [item]} = await loadMile201Agents(fetchImpl);
      assert.equal(describeMile201Agent(item).action, 'stop');
      await stopMile201Agent(item, fetchImpl);
      assert.equal(answer.calls.at(-1).url, `/api/agent-studio/blueprints/${blueprint_id}/runs/${RUN}/stop`);
    } else {
      await assert.rejects(loadMile201Agents(fetchImpl), /invalid agent list/);
      await assert.rejects(stopMile201Agent(active, fetchImpl));
      assert.ok(!answer.calls.slice(before).some(call => call.method === 'POST'));
    }
  }
});

test('an idle or finished agent only offers start with consistent readiness', async () => {
  const unavailable = {status: 'configured', running: null, runtime_verified: false};
  for (const last_run of [null, run('completed')]) {
    const current = agent({last_run, next_task: {id: 9, version: 7, title: 'Folgeauftrag'}});
    const load = async changes => (await loadMile201Agents(source({...current, ...changes}))).agents[0];
    assert.equal(describeMile201Agent(await load({})).action, 'start');
    const offline = await load({...unavailable, runtime_reason_code: 'gui_chat_provider_not_configured'});
    assert.equal(describeMile201Agent(offline).action, 'model');
    assert.deepEqual(offline.last_run, last_run);
    for (const fields of [
      unavailable, {...unavailable, runtime_reason_code: 'unknown'},
      {status: 'configured'}, {running: null}, {runtime_verified: false},
      {runtime_reason_code: 'gui_chat_provider_not_configured'},
      {status: undefined, running: undefined, runtime_verified: undefined, runtime_reason_code: undefined},
    ]) {
      const item = await load(fields);
      const view = describeMile201Agent(item);
      assert.equal(view.action, 'none');
      assert.equal(view.state.label, 'Laufstatus unbestätigt');
      const before = answer.calls.length;
      await assert.rejects(startMile201Agent(item, 'v', answer({})));
      assert.equal(answer.calls.length, before);
    }
  }
});

test('a provider outage does not prevent stopping a run that the host still identifies', async () => {
  const active = agent({last_run: run('running')});
  const outages = ['gui_chat_provider_not_configured', 'gui_chat_local_auth_not_configured',
    'gui_chat_library_unavailable', 'agent_runtime_unavailable'];
  for (const reason of [...outages, 'agent_run_role_not_permitted', 'blueprint_role_prompt_exceeds_chat_context']) {
    const current = {...active, running: null, runtime_verified: false, runtime_reason_code: reason};
    // The host can still be available when an individual role cannot run.
    const core = {schema: 'bach.core-system-agents.v1', agents: [current], configuration_version: 'v',
      runtime_verified: !outages.includes(reason), runtime_reason_code: outages.includes(reason) ? reason : null};
    const fetchImpl = answer(url => url.endsWith('core-agents') ? core :
      url.endsWith('blueprints') ? {blueprints: []} : confirmation);
    const {agents: [item]} = await loadMile201Agents(fetchImpl);
    assert.equal(describeMile201Agent(item).action, 'stop');
    await stopMile201Agent(active, fetchImpl);
    assert.equal(answer.calls.at(-1).method, 'POST');
  }
});

test('contradictory runtime fields prevent both offering and posting a stop', async () => {
  const active = agent({last_run: run('running')});
  const outage = {running: null, runtime_verified: false};
  for (const fields of [
    {runtime_reason_code: 'gui_chat_provider_not_configured'}, {runtime_reason_code: false},
    {runtime_reason_code: undefined}, {running: null}, {runtime_verified: false},
    ...[null, undefined, {}, [], true, 1, '', ' ', 'unknown', 'agent_run_stopped']
      .map(runtime_reason_code => ({...outage, runtime_reason_code})),
  ]) {
    const fetchImpl = source({...active, ...fields});
    const {agents: [item]} = await loadMile201Agents(fetchImpl);
    assert.equal(item.last_run, null);
    assert.equal(describeMile201Agent(item).action, 'none');
    const before = answer.calls.length;
    await assert.rejects(stopMile201Agent(active, fetchImpl), /agent run changed/);
    assert.ok(!answer.calls.slice(before).some(call => call.method === 'POST'));
  }
});

test('missing or contradictory run evidence never offers a stop or a verified result', async () => {
  for (const [changes, schema] of [
    [{}, null], [{}, 'unknown'], [{runtime_verified: false}], [{profile_version: 0}], [{last_run: run('running', {generation: '../x'})}],
    [{last_run: run('running', {blueprint_id: 4})}], [{last_run: run('running', {started_at: null})}],
    [{last_run: run('running', {finished_at: '2026-12-20T04:05:00Z'})}], [{running: false}],
    [{last_run: run('completed')}, null], [{last_run: run('completed', {finished_at: null})}],
    [{last_run: null, status: 'running'}], [{last_run: run('invented')}],
  ]) {
    const current = agent({last_run: run('running'), ...changes});
    const {agents: [item]} = await loadMile201Agents(source(current, schema));
    assert.equal(item.last_run, null);
    const view = describeMile201Agent(item);
    assert.equal(view.action, 'none');
    assert.equal(view.state.label, 'Laufstatus unbestätigt');
    assert.ok(!view.rows.some(row => row.task));
  }
});

test('run evidence preserves microseconds and requires matching error codes', async () => {
  const started_at = '2026-12-20T04:00:00.321500+00:00';
  for (const [last_run, valid] of [
    [run('running', {error_code: 'agent_run_stopped'}), false],
    [run('completed', {error_code: 'agent_run_failed'}), false],
    [run('interrupted', {error_code: 'agent_run_model_failed'}), false],
    [run('interrupted', {error_code: 'agent_run_interrupted'}), true],
    [run('blocked', {error_code: 'agent_run_stopped'}), false],
    [run('blocked', {error_code: 'agent_run_legacy_task_list_ambiguous'}), true],
    [run('running', {error_code: 'agent_run_legacy_task_list_ambiguous'}), false],
    [run('completed', {error_code: 'agent_run_legacy_task_list_ambiguous'}), false],
    [run('blocked'), false], [run('blocked', {error_code: 'agent_run_not_started'}), true],
    [run('completed', {started_at, finished_at: '2026-12-20T04:00:00.321100Z'}), false],
    [run('completed', {started_at, finished_at: '2026-12-20T04:00:00.3215Z'}), true],
    [run('completed', {started_at, finished_at: '2026-12-20T04:00:00.321501Z'}), true],
  ]) {
    const {agents: [item]} = await loadMile201Agents(source(agent({last_run})));
    assert.deepEqual(item.last_run, valid ? last_run : null);
    assert.equal(item.unverified, !valid);
  }
});

test('authorization failures from either list cannot become a partial agent snapshot', async () => {
  for (const status of [401, 403]) {
    for (const denied of ['core-agents', 'blueprints']) {
      const read = (url, options) => (url.endsWith(denied) ? answer({}, status) : source(agent()))(url, options);
      await assert.rejects(loadMile201Agents(read), error => error.status === status);
    }
  }
});

test('denied headers take priority without waiting for the body or a stalled peer', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  for (const status of [401, 403]) {
    for (const denied of ['core-agents', 'blueprints']) {
      let bodyReads = 0, received;
      const never = new Promise(() => {});
      const read = async url => url.endsWith(denied)
        ? {ok: false, status, json() { bodyReads++; return never; }}
        : never;
      const done = loadMile201Agents(read).catch(error => { received = error.status; });
      await new Promise(setImmediate);
      assert.equal(received, status);
      assert.equal(bodyReads, 0);
      t.mock.timers.tick(4000);
      await done;
    }
  }
});

test('a later role denial wins over an earlier core failure within the role deadline', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  for (const status of [401, 403, 503]) {
    let finish, received;
    const pending = new Promise(resolve => { finish = resolve; });
    const read = async url => url.endsWith('blueprints') ? pending : Response.json({}, {status: 500});
    const done = loadMile201Agents(read).catch(error => { received = error.status; });
    await new Promise(setImmediate);
    t.mock.timers.tick(1999);
    assert.equal(received, undefined);
    finish(Response.json({}, {status}));
    await done;
    assert.equal(received, status === 503 ? 500 : status);
  }
});

test('stop checks only core agents when the role catalog is unavailable', async () => {
  const active = agent({last_run: run('running')});
  const withoutRoles = current => (url, options) =>
    (url.endsWith('blueprints') ? answer({}, 503) : source(current))(url, options);
  const {agents: [item]} = await loadMile201Agents(withoutRoles(active));
  assert.equal(describeMile201Agent(item).action, 'stop');
  const idle = agent({next_task: {id: 9, version: 7, title: 'Folgeauftrag'}});
  const {agents: [pending]} = await loadMile201Agents(withoutRoles(idle));
  assert.equal(describeMile201Agent(pending).action, 'none');
  assert.match(describeMile201Agent(pending).reason, /Rolle/);
  await assert.rejects(loadMile201Agents(answer({}, 503)));
  const before = answer.calls.length;
  await stopMile201Agent(item, withoutRoles(active));
  assert.deepEqual(answer.calls.slice(before).map(call => call.url), [
    '/api/system/core-agents', `/api/agent-studio/blueprints/3/runs/${RUN}/stop`,
  ]);
});

test('a stalled role request is aborted through body parsing and late roles cannot enable a start', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  for (const phase of ['headers', 'body']) {
    const active = phase === 'headers';
    const current = agent({last_run: active ? run('running') : null, next_task: {id: 9, version: 7, title: 'Folgeauftrag'}});
    let signal, finish, reading = false;
    // This adapter deliberately ignores abort and delivers a valid role too late.
    const pending = new Promise(resolve => { finish = resolve; });
    const loading = loadMile201Agents((url, options) => {
      if (!url.endsWith('blueprints')) return source(current)(url, options);
      signal = options.signal;
      if (phase === 'headers') return pending;
      return Promise.resolve({ok: true, json() { reading = true; return pending; }});
    });
    await new Promise(setImmediate);
    assert.equal(reading, phase === 'body');
    t.mock.timers.tick(1999);
    assert.equal(signal.aborted, false);
    t.mock.timers.tick(1);
    assert.equal(signal.aborted, true);
    const {agents: [item]} = await loading;
    assert.equal(describeMile201Agent(item).action, active ? 'stop' : 'none');
    assert.match(describeMile201Agent(item).reason, /Rolle/);
    const catalog = {blueprints: [{id: 3, version: 7}]};
    finish(phase === 'headers' ? Response.json(catalog) : catalog);
    await new Promise(setImmediate);
    assert.equal(item.role, null);
    assert.equal(item.roleUnavailable, true);
    assert.equal(describeMile201Agent(item).action, active ? 'stop' : 'none');
    const refreshed = await loadMile201Agents(source(current));
    assert.equal(refreshed.agents[0].role.version, 1);
  }
});

test('a late core response cannot authorize a stop and an uncertain write is never repeated', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const active = agent({last_run: run('running')});
  const ready = agent({next_task: {id: 8, version: 7, title: 'Notizen ordnen'}, role: {id: 3, version: 1}});
  for (const step of ['list', 'preflight', 'start', 'stop', 'auto']) {
    const change = ['start', 'stop', 'auto'].includes(step);
    for (const phase of ['headers', 'body']) {
      let finish, signal, receipt, posts = 0, reading = false;
      const pending = new Promise(resolve => { finish = resolve; });
      const send = async (url, options) => {
        if (options.method === 'POST') posts++;
        if (url.endsWith('blueprints') || (change && url.endsWith('core-agents'))) return source(active)(url, options);
        signal = options.signal;
        receipt = step === 'start' ? {execution: {worker_id: ready.id, task_id: ready.next_task.id, start_request_id: JSON.parse(options.body).start_request_id}}
          : step === 'auto' ? {slot_id: ready.id, auto_work: true}
          : step === 'stop' ? confirmation : {schema: 'bach.core-system-agents.v1', agents: [active], configuration_version: 'v'};
        if (phase === 'headers') return pending;
        return {ok: true, json() { reading = true; return pending; }};
      };
      const action = step === 'list' ? loadMile201Agents(send)
        : step === 'auto' ? setMile201AutoWork({...ready, backend: 'ollama', model: 'm', auto_work: false}, 'v', true, send)
        : step === 'start' ? startMile201Agent(ready, 'v', send) : stopMile201Agent(active, send);
      const rejected = assert.rejects(action, error => {
        assert.match(mile201AgentMessage(error), change ? /Aktion ausgeführt wurde, ist unklar/ : /Laufstatus.*nicht rechtzeitig/);
        return true;
      });
      await new Promise(setImmediate);
      assert.equal(reading, phase === 'body');
      t.mock.timers.tick(3999);
      assert.equal(signal.aborted, false);
      t.mock.timers.tick(1);
      assert.equal(signal.aborted, true);
      await rejected;
      // Ignore abort and deliver the exact response that would have authorized the next step.
      finish(phase === 'headers' ? Response.json(receipt) : receipt);
      await new Promise(setImmediate);
      t.mock.timers.tick(300_000);
      assert.equal(posts, change ? 1 : 0, step + ' ' + phase);
    }
  }
});

test('a stale stop does not post, and a completed run does not count as a successful stop', async () => {
  const active = agent({last_run: run('running')});
  for (const changed of [run('running', {error_code: 'agent_run_stopped'}),
    run('running', {generation: 'b'.repeat(32)}), run('completed'), null]) {
    const before = answer.calls.length;
    await assert.rejects(stopMile201Agent(active, source(agent({last_run: changed}))));
    assert.ok(!answer.calls.slice(before).some(call => call.method === 'POST'));
  }
  for (const mismatch of [{generation: 'b'.repeat(32)}, {state: 'completed'}, {task_id: 7}, {worker_id: 'other'}]) {
    await assert.rejects(stopMile201Agent(active, source(active, undefined,
      {...confirmation, execution: {...stopped, ...mismatch}})));
  }
});

test('HTTP 200 requires a verified stop receipt with the host execution schema', async () => {
  const active = agent({last_run: run('running')});
  for (const fields of [
    {success: false}, {success: undefined}, {success: 'true'},
    {runtime_verified: false}, {runtime_verified: undefined}, {runtime_verified: 1},
    {execution: {...stopped, schema: 'unknown'}}, {execution: {...stopped, schema: undefined}},
    ...[{worker_thread_started: false}, {worker_thread_started: undefined},
      {service_instance: null}, {service_instance: 'wrong'}, {start_request_id: null},
      {start_request_id: ' '}, {start_request_id: 'short'}, {start_request_id: 'a'.repeat(65)}, {start_request_id: ['invalid']}]
      .map(change => ({execution: {...stopped, ...change}})),
    {started_at: null}, {finished_at: null}, {started_at: '2026-12-20T04:00:00.000001Z'},
    {finished_at: '2026-12-20T03:59:59.999999Z'}, {finished_at: '2026-02-31T04:05:00Z'},
  ]) {
    await assert.rejects(stopMile201Agent(active, source(active, undefined, {...confirmation, ...fields})),
      /agent stop not confirmed/);
  }
  // An immediate stop may finish at the very same instant, including the host's microseconds.
  for (const start_request_id of ['request_1', 'e'.repeat(64)]) { // Manual request and scheduler occurrence.
    await stopMile201Agent(active, source(active, undefined, {...confirmation, finished_at: '2026-12-20T04:00:00.000000Z',
      execution: {...stopped, start_request_id}}));
  }
});

test('start and stop count only when the host confirms this very run', async () => {
  const own = {...agent({last_run: run('running')}), role: {id: 3, version: 4}};
  const ready = agent({next_task: {id: 8, version: 7, title: 'Notizen ordnen'}, role: own.role});
  const confirm = (_url, {body}) => ({execution: {worker_id: own.id, task_id: 8, start_request_id: JSON.parse(body).start_request_id}});
  await startMile201Agent(ready, 'v', answer(confirm));
  const sent = answer.calls.at(-1);
  assert.equal(sent.url, '/api/agent-studio/blueprints/3/start');
  assert.deepEqual({...JSON.parse(sent.body), start_request_id: ''}, {
    expected_version: 4, configuration_version: 'v', start_request_id: '', expected_task_id: 8, expected_task_version: 7,
  });
  await assert.rejects(startMile201Agent(ready, 'v', answer({execution: {worker_id: own.id, task_id: 8, start_request_id: 'other'}})));

  await stopMile201Agent(own, source(own));
  assert.equal(answer.calls.at(-1).url, `/api/agent-studio/blueprints/3/runs/${RUN}/stop`);
  await assert.rejects(stopMile201Agent(own, source(own, undefined,
    {...confirmation, execution: {...stopped, terminal: false}})));
});

test('working by itself counts only when the host confirms it', async () => {
  const own = {...agent({backend: 'ollama', model: 'm', auto_work: false, blueprint_version: 4}), role: {id: 3, version: 4}};
  const receipt = {slot_id: own.id, auto_work: true, profile_version: 2, configuration_version: 'v2', worker_started: false};
  const before = answer.calls.length;
  await assert.rejects(setMile201AutoWork({...own, blueprint_version: 3}, 'v', false, answer(receipt)));
  assert.equal(answer.calls.length, before);
  for (const change of [{profile_version: 1}, {profile_version: 3}, {configuration_version: 'v'}, {worker_started: true}]) {
    await assert.rejects(setMile201AutoWork(own, 'v', true, answer({...receipt, ...change})));
  }
  await setMile201AutoWork(own, 'v', true, answer(receipt));
  const sent = answer.calls.at(-1);
  assert.equal(sent.url, '/api/agent-studio/blueprints/3/materialize');
  assert.deepEqual(JSON.parse(sent.body), {expected_version: 4, configuration_version: 'v',
    execution: {backend: 'ollama', model: 'm', mode: 'safe', auto_work: true}});
  await assert.rejects(setMile201AutoWork(own, 'v', false, answer({slot_id: own.id, auto_work: true})));
  await assert.rejects(setMile201AutoWork(own, 'v', true, answer({slot_id: own.id})));
  await assert.rejects(setMile201AutoWork(own, 'v', true, answer({slot_id: 'system-blueprint-4', auto_work: true})),
    error => error.outcomeUnknown === true);
});

test('a changed role requires explicit setup outside the automatic work switch', () => {
  assert.match(autoWorkHint(agent({role: {id: 3, version: 1}})), /Aufgaben aus Zeitplänen beginnen zu ihrer Zeit.*startest du selbst\.$/);
  assert.match(autoWorkHint(agent({role: {id: 3, version: 2}})), /richte den Agenten erneut ein/);
});

test('errors are explained without showing a code', async () => {
  const failed = await loadMile201Agents(answer({detail: 'agent_run_already_active: Auf diesem Host …'}, 409)).catch(error => error);
  assert.match(mile201AgentMessage(failed), /Gerade arbeitet schon ein Agent/);
  assert.match(mile201AgentMessage({status: 409, code: 'gui_chat_model_unavailable'}), /Modell/);
  assert.match(mile201AgentMessage({status: 401}), /Geräteanmeldung/);
  assert.match(mile201AgentMessage(new Error('x')), /nicht erreicht oder geprüft/);
});

test('only a host that lists agents shows them', () => {
  assert.equal(hostRunsAgents({endpoints: [{method: 'GET', path: '/api/system/core-agents'}]}), true);
  assert.equal(hostRunsAgents({endpoints: [{method: 'POST', path: '/api/system/core-agents'}]}), false);
  assert.equal(hostRunsAgents(null), false);
});

test('a configured device profile shows the last configuration, never a year zero', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 360, height: 740,
    endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {
    schema: 'bach.core-system-agents.v1', configuration_version: 'v',
    agents: [agent({profile_version: 2, configured_at: '0000-01-01T00:00:00Z'})],
  }}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: []}}));
  await page.goto(origin + '/agenten/running');
  const profile = page.locator('[data-agents-list]');
  await profile.getByText('Zuletzt konfiguriert', {exact: true}).waitFor();
  await profile.getByText('Zeitpunkt unbekannt', {exact: true}).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test('the reason why an agent cannot start follows the language', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 360, height: 740,
    endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {
    schema: 'bach.core-system-agents.v1', configuration_version: 'v', agents: [agent()]}}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({status: 503, json: {}}));
  await page.goto(origin + '/agenten/running');
  const reason = page.locator('[data-mile201-agents] .mile-agent-reason').first();
  await reason.filter({hasText: 'Die Rolle lässt sich nicht prüfen.'}).waitFor();
  await page.evaluate(() => window.bachI18n.setLocale('en'));
  await reason.filter({hasText: 'The role cannot be checked.'}).waitFor();
});

test('a refresh without a source clears the running badge and stop control', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 360, height: 740,
    endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  const data = {schema: 'bach.core-system-agents.v1', configuration_version: 'v',
    agents: [agent({last_run: run('running')})]};
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: data}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: []}}));
  await page.goto(origin + '/agenten/running');
  const view = page.locator('[data-mile201-agents]');
  const stop = view.getByRole('button', {name: 'Anhalten'});
  await stop.waitFor();
  delete data.schema;
  await view.locator('[data-agents-refresh]').click();
  await view.getByText('Laufstatus unbestätigt', {exact: true}).waitFor();
  assert.equal(await stop.count(), 0);
  assert.doesNotMatch(await view.innerText(), /arbeitet gerade|Notizen ordnen|Geräteprofil in mile201/i);
});

test('stalled reads clear stale controls and uncertain actions recover only from fresh evidence', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 360, height: 740,
    endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  await page.clock.install();
  const core = origin + '/api/system/core-agents';
  const writes = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let current = agent({last_run: run('running')}), blocked = false;
  await page.route(core, route => {
    if (!blocked) return route.fulfill({json: {schema: 'bach.core-system-agents.v1', agents: [current], configuration_version: 'v'}});
  });
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  await page.route(origin + '/api/agent-studio/blueprints/3/**', route => {
    writes.push(route.request().url().split('/').at(-1)); // The host never confirms the write.
  });
  await page.goto(origin + '/agenten/running');
  const view = page.locator('[data-mile201-agents]');
  const refresh = view.locator('[data-agents-refresh]');
  const idle = view.locator('[data-agents-list]:not([aria-busy])');
  const stop = view.getByRole('button', {name: 'Anhalten'});
  const start = view.getByRole('button', {name: 'Starten'});
  const expire = async (button, url, reload = false) => {
    const pending = page.waitForRequest(url);
    await button.click();
    await pending;
    const readback = reload && page.waitForRequest(core);
    await page.clock.fastForward(4100);
    if (readback) await readback;
  };
  await stop.waitFor();
  blocked = true;
  await expire(refresh, core);
  await view.getByText(/Laufstatus.*nicht rechtzeitig/).waitFor();
  assert.doesNotMatch(await view.innerText(), /arbeitet gerade|Anhalten|Notizen ordnen/i);

  blocked = false;
  await refresh.click();
  await stop.waitFor();
  blocked = true;
  await expire(stop, core, true);
  await view.getByText(/Laufstatus.*nicht rechtzeitig/).waitFor();
  assert.equal(await stop.count(), 0);
  await page.clock.fastForward(4100);
  await idle.waitFor({state: 'attached'});
  assert.deepEqual(writes, []);

  blocked = false;
  current = agent({next_task: {id: 8, version: 7, title: 'Notizen ordnen'}});
  await refresh.click();
  await start.waitFor();
  current = agent({last_run: run('running')});
  await expire(start, '**/3/start');
  await stop.waitFor();
  assert.match(await view.innerText(), /Aktion ausgeführt wurde, ist unklar/);
  assert.deepEqual(writes, ['start']);

  // The stop preflight succeeds. Its POST and the subsequent refresh both stall.
  const pending = page.waitForRequest('**/stop');
  await stop.click();
  await pending;
  blocked = true;
  const reload = page.waitForRequest(core);
  await page.clock.fastForward(4100);
  await reload;
  assert.equal(await stop.count(), 0);
  await page.clock.fastForward(4100);
  await idle.waitFor({state: 'attached'});
  assert.match(await view.innerText(), /Aktion ausgeführt wurde, ist unklar.*Laufstatus.*nicht rechtzeitig/);
  assert.doesNotMatch(await view.innerText(), /arbeitet gerade|Anhalten|Starten/i);
  await page.clock.fastForward(300_000);
  assert.deepEqual(writes, ['start', 'stop']);
  blocked = false;
  current = agent({last_run: run('running', {generation: 'b'.repeat(32), task_id: 9, task_title: 'Folgeauftrag'})});
  await refresh.click();
  await view.getByText('Folgeauftrag').waitFor();
  assert.equal(await stop.count(), 1);
  assert.equal(await view.locator('[data-agents-error]').textContent(), '');
  assert.deepEqual(errors, []);
});

test('an agent is started and stopped on the page and keeps the focus on its button', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 390, height: 844,
    endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let current = agent({next_task: {id: 8, version: 7, title: 'Notizen <b>ordnen</b>'}}), busy = true, quick = false;
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {schema: 'bach.core-system-agents.v1', agents: [current], configuration_version: 'v'}}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  await page.route(origin + '/api/agent-studio/blueprints/3/**', route => {
    const url = route.request().url();
    if (url.endsWith('/stop')) {
      current = agent({last_run: run('interrupted', {error_code: 'agent_run_stopped'}), next_task: {id: 8, version: 7, title: 'Notizen'}});
      return route.fulfill({json: confirmation});
    }
    if (busy) return route.fulfill({status: 409, json: {detail: 'agent_run_already_active: …'}});
    current = agent({last_run: run(quick ? 'completed' : 'running')});
    return route.fulfill({json: {execution: {worker_id: 'system-blueprint-3',
      task_id: 8, start_request_id: route.request().postDataJSON().start_request_id}}});
  });
  await page.goto(origin + '/agenten/running');
  const view = page.locator('[data-mile201-agents]');
  const start = view.getByRole('button', {name: 'Starten'});
  await view.getByRole('link', {name: 'Notizen <b>ordnen</b>'}).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal(await view.locator('[data-native-agent-slots]').getAttribute('open'), null);

  await start.click();
  await view.getByRole('alert').getByText('Gerade arbeitet schon ein Agent').waitFor();
  busy = false;
  await start.focus();
  await page.keyboard.press('Enter');
  const stop = view.getByRole('button', {name: 'Anhalten'});
  await stop.waitFor();
  assert.equal(await stop.evaluate(button => button === document.activeElement), true);
  assert.equal(await view.locator('[data-agents-error]').textContent(), '');
  const identifier = view.locator('.mile-run-identifier');
  assert.equal(await identifier.count(), 1);
  assert.equal(await identifier.locator('summary').innerText(), 'Lauf-ID');
  await identifier.locator('summary').click();
  assert.equal(await identifier.locator('code').innerText(), RUN);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await stop.click();
  await view.getByText('Der Lauf wurde angehalten.').waitFor();
  quick = true;  // The button goes away, the focus stays with the agent.
  await start.focus();
  await page.keyboard.press('Enter');
  await view.getByText('Fertig, wartet auf deine Prüfung:').waitFor();
  assert.equal(await view.locator('[data-agents-list] > li').evaluate(row => row.contains(document.activeElement)), true);
  assert.deepEqual(errors, []);
});

test('an agent is told to work by itself and the box shows only what the host confirmed', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 390, height: 844,
    endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  const own = {profile_version: 1, backend: 'ollama', model: 'm', auto_work: false};
  let agents = [agent(own), agent({id: 'system-blueprint-4', blueprint_id: 4, name: 'Alter Host'}),
    agent({...own, id: 'system-blueprint-6', blueprint_id: 6, blueprint_version: 3, name: 'Ältere Rolle'}),
    agent({...own, id: 'system-blueprint-5', blueprint_id: 5, name: 'Unbestätigt', profile_version: 0, auto_work: true})], refuse = true;
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {schema: 'bach.core-system-agents.v1', agents, configuration_version: 'v' + own.profile_version}}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: [{id: 3, version: 1}, {id: 4, version: 1}, {id: 5, version: 1}, {id: 6, version: 4}]}}));
  await page.route(origin + '/api/agent-studio/blueprints/3/materialize', route => {
    if (refuse) return route.fulfill({status: 409, json: {detail: 'agent_profile_configuration_conflict'}});
    own.profile_version++;
    own.auto_work = route.request().postDataJSON().execution.auto_work;
    agents = [agent(own), agents[1]];
    return route.fulfill({json: {slot_id: 'system-blueprint-3', auto_work: own.auto_work, worker_started: false, profile_version: own.profile_version, configuration_version: 'v' + own.profile_version}});
  });
  await page.goto(origin + '/agenten/running');
  const view = page.locator('[data-mile201-agents]'), box = view.getByRole('checkbox', {name: 'Arbeitet zugewiesene Aufgaben selbst ab'});
  await box.waitFor();
  await view.getByText('richte den Agenten erneut ein', {exact: false}).waitFor();
  assert.equal(await box.count(), 1);  // No switch for a missing setting or an unverified profile.
  await box.focus();
  await page.keyboard.press('Space');
  await view.getByRole('alert').getByText('Der Agent wurde inzwischen geändert').waitFor();
  await view.locator('[data-agents-list]:not([aria-busy]) input').waitFor();
  assert.equal(await box.evaluate(input => input === document.activeElement), true);
  assert.equal(await box.isChecked(), false);
  refuse = false;
  await box.focus();
  await page.keyboard.press('Space');
  await view.getByText('darf zugewiesene Aufgaben jetzt selbst beginnen').waitFor();
  assert.equal(await box.isChecked(), true);
  assert.equal(await box.evaluate(input => input === document.activeElement), true);
  agents = [agent({...own, last_run: run('running')}), agents[1]];  // The worker starts, nobody clicks.
  await view.getByRole('button', {name: 'Anhalten'}).waitFor({timeout: 15000});
  await box.click();
  await view.getByText('nimmt sich keine Aufgaben mehr selbst').waitFor();
  assert.equal(await box.isChecked(), false);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test('a late answer and a short outage leave the agents as they are', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  await page.clock.install();
  const own = {profile_version: 1, backend: 'ollama', model: 'm', auto_work: true};
  let hold = false, down = false, release;
  await page.route(origin + '/api/system/core-agents', async route => {
    if (down) return route.fulfill({status: 500, json: {}});
    const json = {schema: 'bach.core-system-agents.v1', agents: [agent(own)], configuration_version: 'v' + own.profile_version};
    if (hold) { hold = false; await new Promise(done => { release = done; }); }
    return route.fulfill({json});
  });
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  await page.route(origin + '/api/agent-studio/blueprints/3/materialize', route => {
    own.profile_version++;
    own.auto_work = route.request().postDataJSON().execution.auto_work;
    return route.fulfill({json: {slot_id: 'system-blueprint-3', auto_work: own.auto_work, worker_started: false, profile_version: own.profile_version, configuration_version: 'v' + own.profile_version}});
  });
  await page.goto(origin + '/agenten/running');
  const view = page.locator('[data-mile201-agents]'), box = view.getByRole('checkbox');
  await box.waitFor();
  down = true;
  await page.clock.runFor(10000);
  await view.getByRole('alert').getByText('nicht erreicht').waitFor();
  assert.equal(await box.count(), 1);
  down = false;
  await page.clock.runFor(10000);
  await page.waitForFunction(() => document.querySelector('[data-agents-error]').textContent === '');
  hold = true;  // This read still says that the agent works by itself.
  await view.getByRole('button', {name: 'Aktualisieren'}).click();
  await box.click();
  await view.getByText('nimmt sich keine Aufgaben mehr selbst').waitFor();
  const late = page.waitForResponse(origin + '/api/system/core-agents');
  release();
  await (await late).finished();
  await page.clock.runFor(1000);
  assert.equal(await box.isChecked(), false);
  down = true;  // The host saves the wish, then the list cannot be read.
  await box.click();
  await view.getByRole('alert').getByText('nicht erreicht').waitFor();
  assert.equal(await box.isChecked(), true);
  down = false;
  await page.clock.runFor(10000);
  await page.waitForFunction(() => document.querySelector('[data-mile201-agents] input[type=checkbox]').checked);
});

test('an identical active poll keeps the confirmed setting through an outage and focus through a timeout', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  await page.clock.install();
  const core = origin + '/api/system/core-agents';
  const save = origin + '/api/agent-studio/blueprints/3/materialize';
  const own = {profile_version: 1, backend: 'ollama', model: 'm', auto_work: true, last_run: run('running')};
  let reads = 0, posts = 0, down = false, version;
  await page.route(core, route => {
    if (down) return route.fulfill({status: 500, json: {}});
    return route.fulfill({json: {schema: 'bach.core-system-agents.v1', agents: [agent(own)], configuration_version: String(++reads)}});
  });
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  await page.route(save, route => {
    if (++posts > 1) return;  // No acknowledgement of the second change.
    const body = route.request().postDataJSON();
    version = body.configuration_version;
    own.profile_version++;
    own.auto_work = body.execution.auto_work;
    down = true;
    return route.fulfill({json: {slot_id: 'system-blueprint-3', auto_work: own.auto_work, worker_started: false, profile_version: own.profile_version, configuration_version: 'v' + own.profile_version}});
  });
  await page.goto(origin + '/agenten/running');
  const view = page.locator('[data-mile201-agents]'), box = view.getByRole('checkbox');
  await box.waitFor();
  const poll = page.waitForResponse(core);
  const roles = page.waitForResponse(origin + '/api/agent-studio/blueprints');
  await page.clock.fastForward(4000);
  await Promise.all([(await poll).finished(), (await roles).finished()]);
  await page.clock.runFor(100);
  await box.click();
  await view.getByRole('alert').getByText('nicht erreicht').waitFor();
  assert.equal(version, '2');
  assert.equal(own.auto_work, false);
  assert.equal(await box.isChecked(), false);
  assert.equal(await view.getByRole('button', {name: 'Anhalten'}).count(), 0);

  down = false;
  await page.clock.fastForward(10000);
  await view.getByRole('button', {name: 'Anhalten'}).waitFor();
  const pending = page.waitForRequest(save);
  await box.focus();
  await page.keyboard.press('Space');
  await pending;
  await page.clock.fastForward(4100);
  await view.getByText(/Aktion ausgeführt wurde, ist unklar/).waitFor();
  await view.locator('[data-agents-list]:not([aria-busy]) input').waitFor();
  assert.equal(await box.isChecked(), false);
  assert.equal(await box.evaluate(input => input === document.activeElement), true);
  assert.equal(posts, 2);
});

for (const status of [401, 403]) test(`a denied poll clears the list and stops retrying (${status})`, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  await page.clock.install();
  let reads = 0;
  await page.route(origin + '/api/system/core-agents', route => {
    if (++reads > 1) return route.fulfill({status, json: {}});
    return route.fulfill({json: {schema: 'bach.core-system-agents.v1', agents: [agent({auto_work: true})], configuration_version: 'v'}});
  });
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  await page.goto(origin + '/agenten/running');
  const rows = page.locator('[data-agents-list] > li');
  await rows.waitFor();
  await page.clock.fastForward(10000);
  await rows.waitFor({state: 'detached'});
  await page.clock.fastForward(60000);
  assert.equal(reads, 2);
});

for (const failure of ['503', 'timeout']) test(`a failed role catalog leaves the active stop button usable and blocks the next start (${failure})`, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201',
    endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  let current = agent({last_run: run('running')}), posts = 0;
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {
    schema: 'bach.core-system-agents.v1', agents: [current], configuration_version: 'v',
  }}));
  let restored = false;
  await page.route(origin + '/api/agent-studio/blueprints', route => {
    if (restored) return route.fulfill({json: {blueprints: [{id: 3, version: 1}]}});
    if (failure === '503') return route.fulfill({status: 503, json: {}});
    // No headers. The page must abandon this request itself, including after the action.
  });
  await page.route(origin + `/api/agent-studio/blueprints/3/runs/${RUN}/stop`, route => {
    assert.equal(route.request().method(), 'POST');
    posts++;
    current = agent({last_run: run('interrupted', {error_code: 'agent_run_stopped'}),
      next_task: {id: 8, version: 7, title: 'Notizen ordnen'}});
    return route.fulfill({json: confirmation});
  });
  await page.goto(origin + '/agenten/running');
  const view = page.locator('[data-mile201-agents]');
  await view.getByText('Die Rolle lässt sich nicht prüfen.', {exact: false}).waitFor();
  await view.getByRole('button', {name: 'Anhalten'}).click();
  await view.getByText('Der Lauf wurde angehalten.').waitFor();
  assert.equal(posts, 1);
  assert.equal(await view.locator('[data-agents-list]').getAttribute('aria-busy'), null);
  assert.equal(await view.getByRole('button', {name: 'Starten'}).count(), 0);
  assert.equal(await view.getByRole('button', {name: 'Anhalten'}).count(), 0);
  restored = true;
  await view.locator('[data-agents-refresh]').click();
  await view.getByRole('button', {name: 'Starten'}).waitFor();
  assert.doesNotMatch(await view.innerText(), /Rolle lässt sich nicht prüfen/);
});

test('a stop confirmation cannot overwrite a newer generation', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201',
    endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  let current = agent({last_run: run('running')});
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {
    schema: 'bach.core-system-agents.v1', agents: [current], configuration_version: 'v',
  }}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: []}}));
  await page.route(origin + `/api/agent-studio/blueprints/3/runs/${RUN}/stop`, route => {
    current = agent({last_run: run('running', {generation: 'b'.repeat(32), task_id: 9, task_title: 'Folgeauftrag'})});
    return route.fulfill({json: confirmation});
  });
  await page.goto(origin + '/agenten/running');
  const view = page.locator('[data-mile201-agents]');
  await view.getByRole('button', {name: 'Anhalten'}).click();
  await view.getByText('Folgeauftrag').waitFor();
  assert.match(await view.innerText(), /Protokollhilfe \(Agent 3\) arbeitet gerade/);
  assert.doesNotMatch(await view.innerText(), /angehalten|wieder offen/);
});

test('the role page shows only what mile201 can do and sets up an agent in one step', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/help', {host: 'mile201', calls});
  let roles = [], setUp;
  await page.route(origin + '/api/agent-studio/blueprints', route => {
    if (route.request().method() === 'GET') return route.fulfill({json: {templates: [], blueprints: roles}});
    const sent = route.request().postDataJSON();
    roles = [{...sent, id: 3, version: 1, module_role_origin: null, content_sha256: 'a'.repeat(64)}];
    return route.fulfill({json: {success: true, id: 3, version: 1, status: 'saved', snapshot_sha256: roles[0].content_sha256}});
  });
  await page.route(origin + '/api/agenten/library', route => route.fulfill({json: {templates: []}}));
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {agents: [], configuration_version: 'v'}}));
  await page.route(origin + '/api/chat-provider', route => route.fulfill({json: {
    schema: 'mile201.chat-provider.v1', editable: true, available: true, reason_code: null,
    selected: {backend: 'lmstudio', model: 'test'}, backends: [],
  }}));
  await page.route(origin + '/api/agent-studio/blueprints/3/materialize', route => {
    setUp = route.request().postDataJSON();
    return route.fulfill({json: {slot_id: 'system-blueprint-3'}});
  });
  await page.goto(origin + '/agenten/blueprints');
  await page.getByText('Du hast noch keine Rolle').waitFor();
  await page.getByRole('heading', {name: 'Rollen', level: 1, exact: true}).waitFor();
  assert.equal(await page.locator('[data-shared-only]:visible').count(), 0);

  await page.getByRole('button', {name: 'Neue Rolle'}).click();
  await page.locator('#bp-title').fill('Prüferin für Öle');
  await page.locator('#bp-persona').fill('Prüfe genau.');
  await page.locator('#bp-save').click();
  await page.getByRole('heading', {name: 'Prüferin für Öle'}).waitFor();
  assert.deepEqual([roles[0].name, roles[0].kind, roles[0].persona_role], ['prueferin-fuer-oele', 'role', 'task_worker']);

  await page.getByRole('button', {name: 'Als Agent einrichten'}).click();
  await page.waitForURL(origin + '/agenten/running');
  assert.deepEqual(setUp, {expected_version: 1, configuration_version: 'v', execution: {backend: 'lmstudio', model: 'test', mode: 'safe'}});
  // Nothing was asked for that this host does not have.
  assert.deepEqual([...new Set(calls)].filter(path => /skills|teams|prompts|presets|workers/.test(path)), []);
});

test('an older GET cannot restore automatic work after the switch was turned off', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  let version = 2, posts = 0;
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {
    schema: 'bach.core-system-agents.v1', configuration_version: 'v' + version,
    agents: [agent({profile_version: version, backend: 'ollama', model: 'm', auto_work: version === 2})],
  }}));
  await page.route(origin + '/api/agent-studio/blueprints', r => r.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  await page.route(origin + '/api/agent-studio/blueprints/3/materialize', r => {
    posts++;
    return r.fulfill({json: {slot_id: 'system-blueprint-3', profile_version: 3,
      auto_work: false, configuration_version: 'v3', worker_started: false}});
  });
  await page.goto(origin + '/agenten/running');
  const box = page.locator('[data-agents-list]').getByRole('checkbox');
  await box.click();
  await page.getByText('Ein veraltetes Profil', {exact: false}).waitFor();
  assert.equal(await box.count(), 0);
  version = 4;
  await page.locator('[data-agents-refresh]').click();
  await box.waitFor();
  assert.equal(await box.isChecked(), false);
  assert.equal(posts, 1);
});

for (const status of [401, 403]) test('denial closes idle legacy notes and discards private text: ' + status, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', endpoints: [
    {method: 'GET', path: '/api/system/core-agents'}, {method: 'GET', path: '/api/agents/{id}/memory', available: true},
  ]});
  await page.clock.install();
  let denied = false, writes = 0;
  page.on('request', r => { if (r.method() !== 'GET') writes++; });
  await page.route(origin + '/api/system/core-agents', r => r.fulfill(denied ? {status, json: {}} : {json: {
    schema: 'bach.core-system-agents.v1', configuration_version: 'v', agents: [agent({auto_work: false})],
  }}));
  await page.route(origin + '/api/agent-studio/blueprints', r => r.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  await page.route(origin + '/api/agents/system-blueprint-3/memory', r => r.fulfill({json: {
    schema: 'mile201.agent-memory.v1', agent_id: 'system-blueprint-3', max_entry_chars: 100,
    entries: [{id: 1, content: 'Synthetic legacy'}],
  }}));
  await page.goto(origin + '/agenten/running');
  await page.getByRole('button', {name: 'Merksätze'}).click();
  await page.getByText('Synthetic legacy').waitFor();
  await page.locator('#memory-content').fill('Entwurf');
  denied = true;
  await page.clock.fastForward(4100);
  await page.locator('#memory-editor[open]').waitFor({state: 'detached'});
  assert.equal(await page.locator('#memory-entries').innerHTML(), '');
  assert.equal(await page.locator('#memory-content').inputValue(), '');
  await page.evaluate(() => {
    document.querySelector('#memory-content').value = 'synthetic';
    document.querySelector('#memory-form').dispatchEvent(new Event('submit', {cancelable: true}));
  });
  assert.equal(writes, 0);
});

test('a blocked legacy list keeps the next task available only for manual start', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 390, height: 844,
    endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  const current = agent({
    last_run: run('blocked', {error_code: 'agent_run_legacy_task_list_ambiguous', task_status: 'blocked'}),
    next_task: {id: 9, version: 7, title: 'Folgeauftrag'},
  });
  const writes = [];
  page.on('request', request => {
    if (request.method() === 'POST') writes.push(request.url());
  });
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {
    schema: 'bach.core-system-agents.v1', agents: [current], configuration_version: 'v',
  }}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  const url = origin + '/api/agent-studio/blueprints/3/start';
  await page.route(url, route => route.fulfill({status: 409, json: {detail: 'agent_run_task_changed'}}));
  await page.goto(origin + '/agenten/running');
  const view = page.locator('[data-mile201-agents]');
  await view.getByText(/ältere Aufgabenliste.*Das Modell hat keine Daten erhalten/).waitFor();
  for (const name of ['Notizen ordnen', 'Folgeauftrag']) assert.ok(await view.getByRole('link', {name}).isVisible());
  assert.deepEqual(writes, []);
  const pending = page.waitForRequest(url);
  await view.getByRole('button', {name: 'Starten'}).click();
  assert.deepEqual(Object.keys((await pending).postDataJSON()).sort(), ['configuration_version', 'expected_task_id', 'expected_task_version', 'expected_version', 'start_request_id']);
  await view.getByRole('alert').getByText('Die Aufgabe wurde gerade geändert.').waitFor();
  assert.deepEqual(writes, [url]);
});

test('a manual start needs a versioned task and a receipt for that task', async () => {
  const role = {id: 3, version: 4};
  for (const version of [undefined, null, '', true, 0, -1, 0.1, '1', 2147483648]) {
    const next_task = {id: 8, version, title: 'Post'};
    const idle = agent({next_task, role});
    assert.equal(describeMile201Agent(idle).action, 'none');
    assert.match(describeMile201Agent(idle).reason, /Aufgabenversion/);
    const before = answer.calls.length;
    await assert.rejects(startMile201Agent(idle, 'v', answer({})));
    assert.equal(answer.calls.length, before);
    assert.equal(describeMile201Agent(agent({next_task, role, last_run: run('running')})).action, 'stop');
  }
  const ready = agent({next_task: {id: 8, version: 2, title: 'Post'}, role});
  for (const task_id of [undefined, 9, '8']) {
    await assert.rejects(startMile201Agent(ready, 'v', answer((_url, {body}) => ({
      execution: {worker_id: ready.id, start_request_id: JSON.parse(body).start_request_id, task_id},
    }))), error => error.outcomeUnknown === true);
  }
});

for (const lang of ['de', 'en']) test('a queue change asks for a fresh choice, once, in ' + lang, async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  await page.addInitScript(value => localStorage.setItem('bach-lang', value), lang);
  const posts = [];
  let next = {id: 8, version: 3, title: 'Alpha'};
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {
    schema: 'bach.core-system-agents.v1', agents: [agent({next_task: next})], configuration_version: 'v',
  }}));
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  await page.route(origin + '/api/agent-studio/blueprints/3/start', route => {
    posts.push(route.request().postDataJSON());
    next = {id: 9, version: 1, title: 'Beta'};
    return route.fulfill({status: 409, json: {detail: 'agent_next_task_changed'}});
  });
  await page.goto(origin + '/agenten/running');
  const view = page.locator('[data-mile201-agents]');
  await view.getByRole('link', {name: 'Alpha'}).waitFor();
  await view.getByRole('button', {name: lang === 'de' ? 'Starten' : 'Start', exact: true}).click();
  await view.getByRole('alert').getByText(lang === 'de' ? /Die nächste Aufgabe hat sich geändert/ : /The next task has changed/).waitFor();
  await view.getByRole('link', {name: 'Beta'}).waitFor();
  assert.deepEqual(posts.map(body => [body.expected_task_id, body.expected_task_version]), [[8, 3]]);
});


test('a later host model choice and a pending response are distinct from a running request', () => {
  const current = agent({model_source: 'host', active_execution: {backend: 'ollama', model: 'current'},
    next_execution: {backend: 'ollama', model: 'next'}, last_run: run('running'), pending_replies: 1});
  const result = describeMile201Agent(current);
  assert.equal(result.action, 'stop');
  assert.ok(result.rows.some(row => row.text === 'current'));
  assert.ok(result.rows.some(row => row.text === 'next'));
  assert.ok(result.rows.some(row => row.text.includes('verworfen')));
  assert.ok(!JSON.stringify(describeMile201Agent({...current, unverified: true})).includes('current'));
  const ready = agent({next_task: {id: 5, title: 'Todo', version: 1}, run_slot: 'running'});
  assert.equal(describeMile201Agent(ready).action, 'none');
  assert.equal(describeMile201Agent({...ready, run_slot: 'free'}).action, 'start');
  for (const code of ['agent_schedule_active', 'agent_schedule_check_unavailable', 'agent_role_source_removed']) {
    assert.notEqual(mile201AgentMessage({code}), mile201AgentMessage({code: 'unknown'}));
  }
});

test('a verified source block remains visible and does not outlive the cause', async () => {
  const next_task = {id: 8, version: 3, title: 'Notizen ordnen'};
  for (const [error_code, reason] of [
    ['agent_role_source_removed', 'entfernt'],
    ['agent_role_source_changed', 'geändert'],
    ['agent_role_source_unavailable', 'prüfen'],
  ]) {
    const last_run = run('blocked', {error_code, task_status: 'open'});
    for (const restored of [false, true]) {
      const current = agent({last_run, next_task, ...(!restored && {
        runtime_reason_code: error_code, running: null, status: 'configured', runtime_verified: false,
      })});
      const {agents: [item]} = await loadMile201Agents(source(current));
      assert.equal(item.unverified, false);
      const view = describeMile201Agent(item);
      assert.equal(view.action, restored ? 'start' : 'role');
      assert.ok(view.rows[0].note.includes(reason), view.rows[0].note);
    }
  }
  for (const [state, error_code] of [['blocked', 'agent_role_source_unknown'], ['interrupted', 'agent_role_source_removed']]) {
    const {agents: [item]} = await loadMile201Agents(source(agent({last_run: run(state, {error_code}), next_task})));
    assert.equal(item.unverified, true);
    assert.equal(describeMile201Agent(item).action, 'none');
  }
});

test('role selection failures keep the next action available and explain the cause', async () => {
  for (const code of ['agent_route_missing', 'agent_route_split', 'agent_route_ambiguous', 'agent_role_dispatch_unavailable']) {
    const last_run = run('blocked', {error_code: code});
    const {agents: [item]} = await loadMile201Agents(source(agent({last_run})));
    assert.equal(item.unverified, false, code);
    assert.deepEqual(item.last_run, last_run);
    const view = describeMile201Agent(item);
    assert.notEqual(view.action, 'none');
    assert.doesNotMatch(JSON.stringify(view), /internen Fehler|internal error/);
  }
});

test('switches between local model servers remain visible when the model name stays the same', () => {
  const current = agent({model_source: 'host', active_execution: {backend: 'ollama', model: 'swift'},
    next_execution: {backend: 'lmstudio', model: 'swift'}, last_run: run('running')});
  const rows = describeMile201Agent(current).rows.filter(row => row.text === 'swift');
  assert.deepEqual(rows.map(row => row.note), ['Ollama', 'LM Studio']);
  assert.ok(!JSON.stringify(describeMile201Agent({...current, unverified: true})).includes('LM Studio'));
});

test('the live status identifies which of two equally named agents owns the run slot', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const page = await open(t, '/help', {host: 'mile201', width: 320, height: 800,
    endpoints: [{method: 'GET', path: '/api/system/core-agents'}]});
  let active = 3;
  await page.route(origin + '/api/system/core-agents', route => route.fulfill({json: {
    schema: 'bach.core-system-agents.v1', configuration_version: 'v',
    agents: [3, 41].map(n => agent({id: 'system-blueprint-' + n, blueprint_id: n, name: 'Nora',
      last_run: active === n ? run('running', {blueprint_id: n, generation: (n === 3 ? 'a' : 'b').repeat(32)}) : null})),
  }}));
  await page.route(origin + '/api/agent-studio/blueprints', r => r.fulfill({json: {blueprints: []}}));
  await page.goto(origin + '/agenten/running');
  const status = page.locator('[data-agents-status]');
  await status.filter({hasText: 'Nora'}).waitFor();
  assert.equal(await status.innerText(), 'Nora (Agent 3) arbeitet gerade.');
  active = 41;
  await page.locator('[data-agents-refresh]').click();
  await status.filter({hasText: 'Agent 41'}).waitFor();
  assert.equal(await status.innerText(), 'Nora (Agent 41) arbeitet gerade.');
  await page.evaluate(() => localStorage.setItem('bach-lang', 'en'));
  await page.reload();
  await status.filter({hasText: 'Agent 41'}).waitFor();
  assert.equal(await status.innerText(), 'Nora (Agent 41) is working right now.');
});

const corePath = '/api/system/core-agents';
const coreRead = {method: 'GET', path: corePath, available: true};
function snapshot(agents, run_slot = 'free') {
  return {ok: true, schema: 'bach.core-system-agents.v1', agents, run_slot, configuration_version: 'v1'};
}

test('the dashboard uses device run evidence, never the configured model or an assumed idle slot', async () => {
  const {loadDashboardAgents} = await import('../src/lib/mile201-agents.mjs');
  const read = (body, status) => loadDashboardAgents({endpoints: [coreRead]}, answer(body, status));
  for (const endpoints of [[], [{...coreRead, available: false}], [{...coreRead, method: 'POST'}]]) {
    const before = answer.calls.length;
    const result = await loadDashboardAgents({endpoints}, answer({}));
    assert.equal(result.names.size, 0);
    assert.equal(answer.calls.length, before);
  }
  for (const status of [401, 403]) {
    const denied = await read(snapshot([agent()]), status);
    assert.equal(denied.names.size, 0);
    assert.equal(denied.generation, undefined);
    assert.match(status === 403 ? denied.message(false) : denied.message, /Gerät/);
  }
  const active = agent({last_run: run('running'), pending_replies: 1});
  for (const data of [
    snapshot([active], 'free'), snapshot([agent({last_run: run('running', {generation: ''})})], 'running'),
    snapshot([agent({running: true})]), snapshot([], 'unavailable'), {...snapshot([]), schema: 'unknown'},
  ]) {
    const result = await read(data);
    assert.equal(result.generation, undefined);
    assert.equal(result.message, 'Laufstatus unbestätigt');
  }
  assert.equal((await read(snapshot([]))).message, 'Du hast noch keinen Agenten.');
  assert.equal((await read(snapshot([agent()]))).message, 'Gerade arbeitet kein Agent.');
  assert.match((await read(snapshot([], 'standby'))).message(false), /Instanz/);
  assert.match((await read(snapshot([], 'running'))).message(false), /belegt/);
  const own = await read(snapshot([active], 'running'));
  assert.equal(own.generation, RUN);
  assert.equal(own.pending, true);
});

test('one dashboard read resolves names and the active run alongside a late reply, then clears on denial', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/help', {host: 'mile201', width: 390, endpoints: [coreRead], calls});
  let reads = 0;
  let status = 200;
  const active = agent({last_run: run('running'), model_source: 'host',
    active_execution: {backend: 'ollama', model: 'offline-1'}, next_execution: {backend: 'ollama', model: 'future-2'}});
  const waiting = agent({blueprint_id: 4, id: 'system-blueprint-4', pending_replies: 1});
  await page.route(origin + corePath, route => {
    reads++;
    return route.fulfill({status, json: snapshot([active, waiting], 'running')});
  });
  await page.route(origin + '/api/tasks?**', route => route.fulfill({json: {ok: true,
    tasks: route.request().url().includes('status=open') ? [{id: 7, title: 'Test', status: 'open', assignee: waiting.id}] : []}}));
  await page.goto(origin + '/');
  const panel = page.locator('#workspace-agent-unavailable');
  await page.waitForSelector('#tasks-container[aria-busy=false]');
  assert.equal(reads, 1);
  assert.match(await panel.innerText(), /Protokollhilfe \(Agent 3\).*arbeitet/);
  assert.match(await panel.innerText(), /offline-1/);
  assert.match(await panel.innerText(), /Ollama/);
  const reference = panel.locator('.mile-run-identifier');
  await reference.locator('summary').click();
  assert.equal(await reference.locator('code').innerText(), RUN);
  const activeTask = panel.getByRole('link', {name: 'Notizen ordnen'});
  assert.equal(await activeTask.getAttribute('href'), '/tasks?task=8');
  assert.doesNotMatch(await panel.innerText(), /future-2/);
  assert.match(await panel.innerText(), /Späte Antworten/);
  assert.equal(await panel.locator('[data-generation]').getAttribute('data-generation'), RUN);
  assert.match(await page.locator('#workspace-task-list').innerText(), /Protokollhilfe \(Agent 4\)/);
  assert.equal(await panel.getByRole('link', {name: 'Deine Agenten'}).getAttribute('href'), '/agenten/running');
  assert.equal(calls.some(path => /workers|blueprints|roles/.test(path)), false);
  assert.equal(await panel.evaluate(el => el.scrollWidth <= el.clientWidth), true);
  status = 403;
  await panel.locator('button').click();
  await panel.getByText(/Gerät/).waitFor();
  await page.waitForSelector('#tasks-container[aria-busy=false]');
  assert.equal(reads, 2);
  assert.equal(await panel.locator('[data-generation]').count(), 0);
  assert.doesNotMatch(await page.locator('body').innerText(), /Protokollhilfe|offline-1|Notizen ordnen/);
  assert.equal(await reference.count(), 0);
});

test('dashboard agent snapshots stay localized in a narrow layout even when tasks fail', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {readFileSync} = await import('node:fs');
  const page = await open(t, '/help', {host: 'mile201', width: 390, endpoints: [coreRead]});
  const name = 'x'.repeat(60);
  const active = agent({name, last_run: run('running'), pending_replies: 1, model_source: 'host',
    active_execution: {backend: 'ollama', model: 'offline'}});
  await page.route(origin + corePath, route => route.fulfill({json: snapshot([active], 'running')}));
  await page.route(origin + '/api/tasks?**', route => route.fulfill({status: 503, json: {}}));
  for (const code of ['de', 'en', 'ar', 'es', 'fr', 'hi', 'ja', 'pt', 'ru', 'zh']) {
    await page.evaluate(lang => localStorage.setItem('bach-lang', lang), code);
    await page.goto(origin + '/');
    const words = code === 'de' ? ['Laufendes Modell', 'Späte Antworten', 'Lauf-ID'] :
      code === 'en' ? ['Current model', 'Late replies', 'Run ID'] :
      ['Laufendes Modell', 'Der Modellserver kann noch rechnen. Späte Antworten werden verworfen.', 'Lauf-ID'].map(key =>
        JSON.parse(readFileSync(new URL('../src/i18n/pages/' + code + '.json', import.meta.url))).texts[key]);
    const panel = page.locator('#workspace-agent-unavailable');
    for (const word of words) {
      assert.ok(word, code);
      await panel.getByText(word, {exact: false}).first().waitFor({timeout: 5000});
    }
    assert.ok((await panel.innerText()).includes(name), code);
    assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth), code);
  }
});

test('dashboard skips both agent APIs on sign-out or without an advertised read', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  for (const host of ['signed-out', 'mile201']) {
    const calls = [];
    const page = await open(t, '/', {host, calls});
    await page.waitForSelector('#tasks-container[aria-busy=false]', {state: 'attached'});
    assert.equal(await page.locator('#workspace-agent-unavailable').isVisible(), host === 'mile201');
    assert.equal(calls.some(path => path === corePath || path === '/api/system/workers'), false);
  }
});

test('the dashboard follows the same run through completion without duplicating requests or moving focus', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/help', {host: 'mile201', width: 390, endpoints: [coreRead], calls});
  await page.clock.install();
  let active = true;
  let reads = 0, summaries = 0;
  await page.route(origin + corePath, route => {
    reads++;
    const current = agent({last_run: run(active ? 'running' : 'completed')});
    return route.fulfill({json: snapshot([current], active ? 'running' : 'free')});
  });
  await page.route(origin + '/api/tasks?**', route => {
    summaries++;
    return route.fulfill({json: {ok: true, tasks: []}});
  });
  await page.goto(origin + '/');
  const panel = page.locator('#workspace-run-state');
  const key = panel.locator('.mile-run-identifier');
  await page.waitForSelector('#tasks-container[aria-busy=false]', {state: 'attached'});
  await key.locator('summary').click();
  assert.equal(reads, 1);
  const initial = summaries;
  const refresh = page.waitForResponse(r => r.url() === origin + corePath, {timeout: 2000});
  await page.clock.fastForward(4100);
  await refresh;
  await page.waitForFunction(() => document.getElementById('tasks-container').getAttribute('aria-busy') === 'false');
  assert.equal(reads, 2);
  assert.equal(summaries, initial);
  assert.equal(await key.evaluate(e => e.open && e.contains(document.activeElement)), true);
  active = false;
  await page.clock.fastForward(4100);
  await panel.getByText('Gerade arbeitet kein Agent.').waitFor();
  await page.waitForSelector('#tasks-container[aria-busy=false]', {state: 'attached'});
  assert.equal(reads, 3);
  assert.equal(summaries, initial * 2);
  assert.equal(await key.count(), 0);
  await page.clock.fastForward(30000);
  assert.equal(reads, 3);
  assert.equal(calls.some(path => /workers|blueprints|roles/.test(path)), false);
});

test('unavailable host discovery must not send requests to a guessed dashboard API', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/help', {host: 'mile201', endpoints: [coreRead], calls});
  const failed = async route => route.fulfill({status: 503, json: {}});
  await page.route(origin + '/api/gui/capabilities', failed);
  calls.length = 0;
  await page.goto(origin + '/');
  await page.waitForSelector('#tasks-container[aria-busy=false]', {state: 'attached'});
  await page.locator('#workspace-agent-retry').waitFor();
  assert.deepEqual(calls.filter(path => ['/api/tasks', '/api/system/workers', corePath, '/api/system/cluster-cockpit', '/api/talk/config'].includes(path)), []);
  await page.unroute(origin + '/api/gui/capabilities', failed);
  await page.route(origin + corePath, route => route.fulfill({json: snapshot([agent()], 'free')}));
  await page.route(origin + '/api/tasks?**', route => route.fulfill({json: {ok: true, tasks: []}}));
  await page.locator('#workspace-agent-retry').click();
  await page.locator('#workspace-run-state').getByText('Gerade arbeitet kein Agent.').waitFor();
  assert.equal(calls.includes('/api/system/workers'), false);
});

async function liveCard(t, path = '/') {
  const calls = [];
  const page = await open(t, '/help', {host: 'mile201', width: 320, endpoints: [coreRead], calls});
  await page.clock.install();
  const active = agent({name: 'Mira', profile_version: 9, last_run: run('running'), pending_replies: 0,
    model_source: 'host', active_execution: {model: 'local-9', backend: 'lmstudio'}});
  const state = {body: snapshot([active], 'running'), status: 200, reads: 0};
  await page.route(origin + corePath, route => {
    state.reads++;
    return route.fulfill({status: state.status, json: state.body});
  });
  await page.route(origin + '/api/agent-studio/blueprints', route => route.fulfill({json: {blueprints: [{id: 3, version: 1}]}}));
  await page.route(origin + '/api/tasks?**', route => route.fulfill({json: {ok: true,
    tasks: route.request().url().includes('status=open') ? [{id: 8, title: 'Test', status: 'open', assignee: active.id, assignee_kind: 'agent'}] : []}}));
  const section = page.locator(path === '/' ? '#workspace-run-state' : '[data-mile201-agents]');
  const id = section.locator('.mile-run-identifier');
  const next = async (ms = 4100) => {
    const response = page.waitForResponse(r => r.url() === origin + corePath, {timeout: 2000});
    await page.clock.fastForward(ms);
    await response;
    await page.waitForFunction(() => document.getElementById('workspace-run-refresh')?.getAttribute('aria-disabled') !== 'true');
  };
  return {page, state, active, id, section, next, calls};
}

test('live cards hide a stale name, model, task and generation even after a missing row', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, state, active, id, section, next} = await liveCard(t);
  await page.goto(origin + '/');
  const list = page.locator('#workspace-task-list');
  const reload = async () => {
    await page.locator('#workspace-run-refresh').click();
    await page.waitForSelector('#tasks-container[aria-busy=false]', {state: 'attached'});
  };
  await list.getByText(/Mira/).waitFor();
  active.profile_version = 10; // Version-only changes also advance the minimum accepted profile.
  await next();
  for (const version of [9, 8, undefined]) {
    const stale = {...active, name: 'Old choice', profile_version: version,
      last_run: run('running', {task_id: 72, generation: 'c'.repeat(32), task_title: 'Wrong task'}),
      active_execution: {backend: 'ollama', model: 'old-model'}};
    state.body = snapshot([stale], 'running');
    await reload();
    assert.equal(await id.count(), 0);
    assert.doesNotMatch(await section.innerText(), /Old choice|old-model|Wrong task|arbeitet|kein Agent/);
    assert.doesNotMatch(await list.innerText(), /Old choice|Mira/);
    assert.equal(await section.locator('a[href="/tasks?task=72"]').count(), 0);
    state.body = snapshot([]);
    await reload();
  }
  state.body = snapshot([active], 'running');
  await reload();
  assert.equal(await id.locator('code').textContent(), RUN);
  assert.match(await list.innerText(), /Mira/);
});

for (const path of ['/', '/agenten/running']) {
  test('live cards retain the open ID and focus only for the same run on ' + path, async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {page, state, active, id, section, next} = await liveCard(t, path);
    await page.goto(origin + path);
    await id.locator('summary').click();
    active.pending_replies = 1;
    await next();
    await section.getByText(/Späte Antworten/).first().waitFor({timeout: 2500});
    assert.equal(await id.evaluate(e => e.open && e.contains(document.activeElement)), true);
    state.body.configuration_version = 'different';
    await next();
    assert.equal(await id.evaluate(e => e.open && e.contains(document.activeElement)), true);
    active.last_run.generation = 'e'.repeat(32);
    await next();
    await page.waitForFunction(() => document.querySelector('.mile-run-identifier code')?.textContent === 'e'.repeat(32), null, {timeout: 2500});
    assert.equal(await id.evaluate(e => e.open), false);
  });
}

for (const blocked of ['/api/status', '/api/tasks?status=open&limit=5', '/api/tasks?status=in_progress&limit=5']) {
  test('live cards keep polling and allow manual checks during a blocked ' + blocked, async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {page, state, id, section, next, calls} = await liveCard(t);
    const stalled = [];
    await page.route(origin + '/api/**', route => {
      if (route.request().url() !== origin + blocked) return route.fallback();
      stalled.push(route);
    });
    try {
      await page.goto(origin + '/');
      await id.waitFor();
      await page.waitForTimeout(30);
      assert.ok(stalled.length);
      await next();
      assert.equal(state.reads, 2);
      assert.equal(await section.locator('code').textContent(), RUN);
      state.status = 403;
      await page.locator('#workspace-run-refresh').click();
      await section.getByText(/darf den Laufstatus nicht lesen/).waitFor({timeout: 2000});
      assert.equal(await id.count(), 0);
      assert.equal(state.reads, 3);
      await page.clock.fastForward(20000);
      assert.equal(state.reads, 3);
      assert.doesNotMatch(await page.locator('#workspace-task-list').innerText(), /Mira/);
      assert.equal(calls.some(p => /workers/.test(p)), false);
    } finally {
      await Promise.all(stalled.map(route => route.abort().catch(() => {})));
    }
  });
}

test('live cards do not advertise a running task or stop action on a conflicting slot', async () => {
  const active = agent({last_run: run('running'), model_source: 'host', active_execution: {backend: 'ollama', model: 'live-only'}});
  const more = agent({id: 'system-blueprint-4', blueprint_id: 4, last_run: run('running', {blueprint_id: 4, generation: 'b'.repeat(32)})});
  for (const data of [snapshot([active], 'free'), snapshot([active], 'standby'), snapshot([active], 'unknown'),
      snapshot([active, more], 'running')]) {
    const result = await loadMile201Agents(answer(url => url === corePath ? data : {blueprints: []}));
    for (const row of result.agents) {
      assert.equal(row.unverified, true);
      assert.equal(row.last_run, null);
      const view = describeMile201Agent(row);
      assert.notEqual(view.action, 'stop');
      assert.doesNotMatch(JSON.stringify(view), /live-only|Notizen ordnen/);
    }
  }
});

test('live cards never send a stop when the confirming snapshot predates the visible profile', async () => {
  const active = agent({last_run: run('running'), profile_version: 12});
  for (const body of [snapshot([{...active, profile_version: 11}], 'running'), snapshot([active], 'standby')]) {
    const calls = [];
    await assert.rejects(stopMile201Agent(active, async (url, opts) => {
      calls.push([url, opts.method || 'GET']);
      if (url !== corePath) throw new Error('unexpected write');
      return Response.json(body);
    }), /agent run changed/);
    assert.deepEqual(calls, [[corePath, 'GET']]);
  }
});

test('live cards ignore an old task reply even if the request adapter ignores cancellation', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, state, id} = await liveCard(t);
  await page.addInitScript(() => {
    const read = window.fetch.bind(window);
    window.fetch = (...args) => {
      if (String(args[0]).includes('/api/tasks?status=open') && !window.finishOldTask) {
        return new Promise(resolve => {
          window.finishOldTask = () => resolve(Response.json({ok: true,
            tasks: [{id: 54, title: 'Stale content', status: 'open', assignee_kind: 'agent', assignee: 'system-blueprint-3'}]}));
        });
      }
      return read(...args);
    };
  });
  await page.goto(origin + '/');
  await id.waitFor();
  await page.waitForFunction(() => !!window.finishOldTask);
  state.status = 401;
  await page.locator('#workspace-run-refresh').click();
  await page.waitForSelector('#tasks-container[aria-busy=false]', {state: 'attached'});
  await page.evaluate(() => window.finishOldTask());
  await page.clock.fastForward(14000);
  const list = page.locator('#workspace-task-list');
  assert.match(await list.innerText(), /Test/);
  assert.doesNotMatch(await list.innerText(), /Mira|Stale content/);
  assert.equal(await id.count(), 0);
});

test('live cards leave legacy controls available after explicit missing-route compatibility', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const calls = [];
  const page = await open(t, '/help', {host: 'mile201', endpoints: [coreRead], calls});
  await page.route(origin + '/api/gui/capabilities', route => route.fulfill({status: 404, json: {}}));
  calls.length = 0;
  await page.goto(origin + '/');
  await page.waitForSelector('#tasks-container[aria-busy=false]', {state: 'attached'});
  await page.locator('#header-resource-status-action').waitFor({state: 'attached'});
  // The legacy overview itself loads the worker and core feeds in parallel.
  assert.equal(calls.filter(path => path === corePath).length, 1);
  for (const path of ['/api/system/cluster-cockpit', '/api/talk/config', '/api/system/workers']) {
    assert.ok(calls.includes(path), path);
  }
});

const conflictingReplies = [{ok: false}, {ok: null}, {ok: 1}, {ok: 'true'}, {success: false}, {success: 'false'}, {ok: true, success: 0}];

test('device reply flags cannot authorize a stop, even with a matching row and HTTP 200', async () => {
  const active = agent({last_run: run('running'), profile_version: 3});
  for (const flags of [...conflictingReplies, {configuration_version: '  '}]) {
    const calls = [];
    await assert.rejects(stopMile201Agent(active, async (path, opts) => {
      calls.push([path, opts.method || 'GET']);
      if (path !== corePath) throw new Error('unexpected write');
      return Response.json({...snapshot([active], 'running'), ...flags});
    }));
    assert.deepEqual(calls, [[corePath, 'GET']]);
  }
});

test('device reply flags agree across both views and the task name lookup', async () => {
  const {loadDashboardAgents, loadMile201AgentNames} = await import('../src/lib/mile201-agents.mjs');
  const current = agent({last_run: run('running')});
  for (const flags of conflictingReplies) {
    const payload = {...snapshot([current], 'running'), ...flags};
    const row = await loadDashboardAgents({endpoints: [coreRead]}, answer(payload));
    assert.equal(row.generation, undefined);
    assert.equal(row.names.size, 0);
    assert.equal((await loadMile201AgentNames(answer(payload))).size, 0);
    await assert.rejects(loadMile201Agents(answer(url => url === corePath ? payload : {blueprints: []})));
  }
  for (const flags of [{ok: undefined}, {ok: true}, {ok: true, success: true}]) {
    const payload = {...snapshot([current], 'running'), ...flags};
    const row = await loadDashboardAgents({endpoints: [coreRead]}, answer(payload));
    assert.equal(row.generation, RUN);
    assert.equal((await loadMile201AgentNames(answer(payload))).get(current.id), current.name);
    const list = await loadMile201Agents(answer(url => url === corePath ? payload : {blueprints: []}));
    assert.equal(list.agents[0].last_run.generation, RUN);
  }
});

test('device reply flags cannot confirm roles, a start or automatic work', async () => {
  const ready = agent({next_task: {id: 5, title: 'Todo', version: 1}, role: {id: 3, version: 1}, auto_work: false});
  for (const flags of conflictingReplies) {
    const list = await loadMile201Agents(answer(url => url === corePath ? snapshot([ready]) : {...flags, blueprints: [ready.role]}));
    assert.equal(list.agents[0].roleUnavailable, true);
    await assert.rejects(startMile201Agent(ready, 'v1', async (_, options) => Response.json({...flags, execution: {
      worker_id: ready.id, task_id: ready.next_task.id, start_request_id: JSON.parse(options.body).start_request_id,
    }})), error => error.outcomeUnknown === true);
    await assert.rejects(setMile201AutoWork(ready, 'v1', true, answer({
      ...flags, slot_id: ready.id, profile_version: 2, configuration_version: 'v2', worker_started: false, auto_work: true,
    })), error => error.outcomeUnknown === true);
  }
});

for (const path of ['/', '/agenten/running']) {
  test('live keyboard focus persists on a closed run ID on ' + path, async t => {
    if (!browser) return t.skip('Playwright Chromium is unavailable');
    const {page, active, id, section, next} = await liveCard(t, path);
    await page.goto(origin + path);
    await id.locator('summary').focus();
    active.pending_replies = 1;
    await next();
    await section.getByText(/Späte Antworten/).first().waitFor({timeout: 2500});
    assert.equal(await id.evaluate(e => !e.open && e.contains(document.activeElement)), true);
  });
}

test('device reply flags do not trigger a write from an existing Stop button', async t => {
  if (!browser) return t.skip('Playwright Chromium is unavailable');
  const {page, state, id, section} = await liveCard(t, '/agenten/running');
  const writes = [];
  await page.route(origin + '/api/agent-studio/blueprints/3/runs/**', route => {
    writes.push(route.request().method());
    return route.fulfill({status: 409, json: {}});
  });
  const stop = section.getByRole('button', {name: 'Anhalten'});
  for (const flags of conflictingReplies) {
    state.body = snapshot(state.body.agents, 'running');
    await page.goto(origin + '/agenten/running');
    await stop.waitFor({timeout: 2500});
    state.body = {...state.body, ...flags};
    await stop.click();
    await stop.waitFor({state: 'detached', timeout: 2500});
    await page.waitForFunction(() => !document.querySelector('[data-agents-list]').hasAttribute('aria-busy'));
    assert.equal(await id.count(), 0);
    assert.deepEqual(writes, []);
  }
});

test('model handoff keeps the active generation and stop action on the dashboard and agent page', async () => {
  const {loadDashboardAgents} = await import('../src/lib/mile201-agents.mjs');
  const revisions = new Set();
  for (const [phase, label, pattern] of [
    ['waiting', 'Wartet auf Modell', /wartet auf das Modell/],
    ['resumed', 'Wieder aufgenommen', /arbeitet weiter/],
    [undefined, 'Arbeitet gerade', /arbeitet gerade/],
  ]) {
    const row = agent({last_run: run('running', {model_phase: phase})});
    const {state, action} = describeMile201Agent(row);
    assert.equal(state.label, label);
    assert.equal(action, 'stop');
    const card = await loadDashboardAgents({endpoints: [coreRead]}, answer(snapshot([row], 'running')));
    assert.equal(card.generation, RUN);
    assert.equal(card.interval, 4000);
    assert.match(card.message(false), pattern);
    assert.ok(card.message(false).includes('Protokollhilfe'));
    revisions.add(card.revision);
  }
  assert.equal(revisions.size, 3);
  const unknown = describeMile201Agent(agent({last_run: run('running', {model_phase: '<other>'})}));
  assert.equal(unknown.action, 'stop');
  assert.equal(unknown.state.label, 'Arbeitet gerade');
});

test('a waiting worker that lost authority has a usable receipt and a specific reason', async () => {
  for (const code of ["agent_run_task_changed","agent_run_model_wait_timeout","agent_run_model_wait_unavailable","agent_run_auto_disabled","agent_schedule_inactive","agent_run_binding_changed"]) {
    const data = snapshot([agent({last_run: run('blocked', {task_status: 'blocked', error_code: code})})]);
    const list = await loadMile201Agents(answer(url => url === corePath ? data : {blueprints: []}));
    const item = list.agents[0];
    assert.equal(item.unverified, false, code);
    const detail = describeMile201Agent(item);
    const note = detail.rows.find(row => row.label === 'Zuletzt').note;
    assert.doesNotMatch(note, /internen Fehler|internal error/);
    assert.match(note, /Aufgabe|Modell|Bearbeitung|Zeitplan|Gerät/);
  }
});

test('agent and dashboard discard conflicting evidence inside a successful reply', async () => {
  const {loadDashboardAgents, runningBadge} = await import('../src/lib/mile201-agents.mjs');
  const current = run('running', {model_phase: 'waiting'});
  for (const conflict of [{ok: false}, {success: false}, {terminal: true}, {ended_at: current.started_at},
    {reason_code: 'agent_run_timeout'}, {error_code: 'agent_run_timeout'}, {next_attempt_at: current.started_at}]) {
    const bad = {...current, ...conflict};
    assert.equal(runningBadge(bad).label, 'Arbeitet gerade');
    const rows = [agent({last_run: bad})];
    if ('ok' in conflict || 'success' in conflict) rows.push(agent({...conflict, last_run: current}));
    for (const row of rows) {
      const data = snapshot([row], 'running');
      const list = await loadMile201Agents(answer(url => url === corePath ? data : {blueprints: []}));
      assert.equal(list.agents[0].unverified, true);
      assert.equal(list.agents[0].last_run, null);
      assert.notEqual(describeMile201Agent(list.agents[0]).action, 'stop');
      const card = await loadDashboardAgents({endpoints: [coreRead]}, answer(data));
      assert.ok(!card.generation);
      assert.equal(card.message, 'Laufstatus unbestätigt');
    }
  }
});
