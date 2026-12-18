import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkspaceReader} from '../src/lib/workspace-host.mjs';

const native = {schema:'mile201.gui.capabilities.v1', system:{id:'mile201'}};
const shared = {schema:'ellmos.gui.capabilities.v1'};
const json = value => new Response(JSON.stringify(value));

test('workspace identity depends on a matching capability contract', async () => {
  for (const [value, expected] of [[native, 'mile201'], [shared, 'shared'],
    [{...native,system:{id:'other'}}, 'unknown'], [{system:native.system}, 'unknown'],
    [{product:'mile201'}, 'unknown'], [null, 'unknown']]) {
    const result = await createWorkspaceReader(async () => json(value))();
    assert.equal(result.host, expected);
    assert.deepEqual(result.capabilities, expected === 'unknown' ? null : value);
  }
});

test('shell and page share the read, explicit retry obtains fresh evidence', async () => {
  let calls = 0;
  const read = createWorkspaceReader(async (path, options) => {
    assert.equal(path, '/api/gui/capabilities');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.redirect, 'error');
    return ++calls === 1 ? new Response(null, {status:401}) : json(native);
  });
  const [a,b] = await Promise.all([read(),read()]);
  assert.equal(calls, 1);
  assert.equal(a.host, 'signed-out');
  assert.equal(a, b);
  assert.equal((await read({refresh:true})).host, 'mile201');
  assert.equal((await read()).host, 'mile201');
  assert.equal(calls, 2);
});

test('unavailable, invalid, timed-out or denied capabilities never imply mile201', async () => {
  for (const fixture of [
    () => new Response(null, {status:404}),
    () => new Response(null, {status:403}),
    () => new Response('<html>'),
    () => Promise.reject(new Error('offline')),
    (_, {signal}) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
  ]) {
    assert.deepEqual(await createWorkspaceReader(fixture, 15)(), {host:'unknown',capabilities:null});
  }
  const denied = createWorkspaceReader(() => new Response(null, {status:403,headers:{'X-GUI-Auth-Mode':'device'}}));
  assert.equal((await denied()).host, 'signed-out');
});
