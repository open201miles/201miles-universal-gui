import test from 'node:test';
import assert from 'node:assert/strict';
import {
  changeTaskLease, matchesReceipt, openReceiptBook, proofBody, remainingTime, supportsTaskLeases,
  taskObservation, ticketLeasePage,
} from '../src/lib/mile201-task-leases.mjs';
import {updateMile201Task} from '../src/lib/mile201-tasks.mjs';

const endpoints = ['', '/renew', '/release'].map(tail => ({
  method: 'POST', path: '/api/tasks/{id}/lease' + tail, available: true, auth: 'device-bearer',
  kind: 'write', protocol: 'mile201.task-lease.v1',
}));
const task = {id: 4, title: 'Review', status: 'open', description: '', priority: 'normal',
  assignee: '', version: 5, lease: {resource: '4', state: 'free', fence: 1}};
const active = {
  resource: '4', state: 'active', owner: '123456789abc', mine: true, fence: 2,
  issued_at: 1950000000, server_now: 1950000000, expires_at: 1950001800,
};
const held = {...task, lease: active};
const receipt = {...active, lease_id: 'a'.repeat(32)};
const response = (data, status = 200) => ({ok: status === 200, status, json: async () => data});

test('three distinct device endpoints on one protocol are required', () => {
  assert.ok(supportsTaskLeases(endpoints));
  for (const change of [{available: false}, {method: 'GET'}, {auth: 'none'}, {kind: 'read'}, {protocol: 'next'}]) {
    assert.equal(supportsTaskLeases([{...endpoints[0], ...change}, ...endpoints.slice(1)]), false);
  }
  for (const value of [null, {}, endpoints.slice(1), [...endpoints, endpoints[0]]]) assert.equal(supportsTaskLeases(value), false);
});

test('a same-device observation is insufficient without the matching receipt', () => {
  assert.ok(matchesReceipt(active, receipt));
  for (const entry of [null, active, {...receipt, resource: '2'}, {...receipt, fence: 1},
    {...receipt, owner: 'b'.repeat(12)}, {...receipt, lease_id: 'invalid'}]) {
    assert.throws(() => proofBody(active, entry));
  }
  assert.throws(() => proofBody({...active, mine: false}, receipt));
  for (const row of [receipt, {...active, mine: 1}, {...active, resource: '5'}, {...active, fence: 0},
    {...active, expires_at: 10}, {...active, owner: '<b>value</b>'}]) {
    assert.equal(taskObservation({...task, lease: row}), null);
  }
});

test('take, renew, edit and release bind task version and lease generation independently', async () => {
  const calls = [];
  const fallback = async (path, init) => {
    calls.push([path, init.method, JSON.parse(init.body)]);
    assert.equal(init.redirect, 'error');
    if (path.endsWith('/release')) return response({state: 'released', resource: '4', fence: 2});
    if (init.method === 'PATCH') return response({ok: true, task: {...held, title: 'Edited', version: 6}});
    return response(receipt);
  };
  const confirmation = await changeTaskLease(task, 'take', null, fallback);
  await changeTaskLease(held, 'renew', confirmation, fallback);
  await updateMile201Task(held, {title: 'Edited'}, fallback, proofBody(active, confirmation));
  await changeTaskLease(held, 'release', confirmation, fallback);
  const proof = {fence: 2, lease_id: receipt.lease_id};
  assert.deepEqual(calls, [
    ['/api/tasks/4/lease', 'POST', {expected_version: 5, expected_fence: 1, ttl_seconds: 1800}],
    ['/api/tasks/4/lease/renew', 'POST', proof],
    ['/api/tasks/4', 'PATCH', {title: 'Edited', expected_version: 5, lease: proof}],
    ['/api/tasks/4/lease/release', 'POST', proof],
  ]);
});

test('rejects stale or unrelated receipts and never retries an uncertain write', async () => {
  const replies = [response({}, 409), response({}, 503), response({...receipt, resource: '9'}),
    response({...receipt, fence: 3}), response({...receipt, mine: false}), response({...receipt, issued_at: 4}),
    response({...receipt, lease_id: 'hello'}), {...response(receipt), redirected: true}];
  for (const result of replies) {
    let count = 0;
    await assert.rejects(() => changeTaskLease(task, 'take', null, async () => { count++; return result; }));
    assert.equal(count, 1);
  }
  await assert.rejects(() => changeTaskLease(held, 'renew', receipt, async () => response({...receipt, lease_id: 'b'.repeat(32)})));
  await assert.rejects(() => changeTaskLease(held, 'release', receipt, async () => response({state: 'released', resource: '4', fence: 4})));
  for (const [view, action] of [[held, 'take'], [task, 'release'], [task, 'unknown'], [held, 'renew']]) {
    let requests = 0;
    await assert.rejects(() => changeTaskLease(view, action, null, async () => { requests++; }));
    assert.equal(requests, 0);
  }
});

test('network delay, suspended clocks and clock changes never extend local access', () => {
  const start = {wall: 300, clock: 10};
  assert.equal(remainingTime(active, start, {wall: 3300, clock: 20}), 1796000);
  for (const now of [{wall: 299, clock: 12}, {wall: 300, clock: 9}, {wall: 1820000, clock: 12},
    {wall: 310, clock: 1810000}]) assert.equal(remainingTime(active, start, now), 0);
});

test('ticket pages use a stable cursor, no ticket body and active unique rows only', async () => {
  const page = Array.from({length: 25}, (_, i) => ({...active, resource: 'T-20260101-' + (100 + i)}));
  const read = async (items, next_after, after = '') => ticketLeasePage(after, async (path, init) => {
    assert.equal(path, '/api/tasks?limit=1&ticket_lease_after=' + after);
    assert.equal(init.redirect, 'error');
    return response({ok: true, ticket_leases: {items, next_after}});
  });
  assert.equal((await read(page, page.at(-1).resource)).items.length, 25);
  assert.deepEqual(await read([], null, page.at(-1).resource), {items: [], next: null});
  for (const items of [[page[1], page[0]], [page[0], page[0]], [{...page[0], lease_id: 'a'.repeat(32)}],
    [active], [{...page[0], state: 'expired'}], [...page, ...page]]) await assert.rejects(() => read(items, null));
  await assert.rejects(() => read(page, page[0].resource));
  await assert.rejects(() => read(page, null, page[1].resource));
  await assert.rejects(() => read([], null, 'invalid'));
});

test('a tab without storage can still renew and forget a receipt, without exposing it through the task', async () => {
  const book = await openReceiptBook({get sessionStorage() { throw new Error('not available'); }});
  assert.equal(book.persistent, false);
  book.record(receipt);
  assert.equal(book.lookup(active).lease_id, receipt.lease_id);
  book.observe({...active, fence: 3});
  assert.equal(book.lookup(active), null);
  book.record(receipt);
  book.observe({...active, mine: false});
  assert.equal(book.lookup(active), null);
  assert.ok(!JSON.stringify(held).includes(receipt.lease_id));
});

test('a document returning from history cannot reuse a receipt after its tab lock changed hands', async () => {
  let slot = false;
  function tab(value) {
    const env = new EventTarget();
    return Object.assign(env, {
      crypto: {randomUUID: () => '0'.repeat(36)},
      sessionStorage: {getItem: () => value, setItem: (_, data) => { value = data; }},
      navigator: {locks: {request: async (_, options, callback) => {
        assert.equal(options.ifAvailable, true);
        if (slot) return callback(null);
        slot = true;
        await callback({});
        slot = false;
      }}},
    });
  }
  const first = tab(null);
  const a = await openReceiptBook(first);
  a.record(receipt);
  const second = tab(first.sessionStorage.getItem());
  first.dispatchEvent(new Event('pagehide'));
  await Promise.resolve();
  const b = await openReceiptBook(second);
  first.dispatchEvent(Object.assign(new Event('pageshow'), {persisted: true}));
  assert.equal(b.lookup(active)?.lease_id, receipt.lease_id);
  assert.equal(a.lookup(active), null);
  a.record(receipt);
  assert.equal(a.lookup(active), null);
  second.dispatchEvent(new Event('pagehide'));
});

test('a task edit has a bounded wait even if the host becomes unreachable', async () => {
  await updateMile201Task(held, {title: 'Edited'}, async (_, init) => {
    assert.ok(init.signal instanceof AbortSignal);
    return response({ok: true, task: {...held, title: 'Edited', version: 6}});
  }, proofBody(active, receipt));
});
