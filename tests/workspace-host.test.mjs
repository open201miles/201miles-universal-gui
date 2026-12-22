import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createWorkspaceReader, anonymizerNotice} from '../src/lib/workspace-host.mjs';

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
    () => new Response(null, {status:503}),
    () => json({schema:'invalid', pages:[{path:'/anonymizer', status:'configured'}]}),
    () => new Response(null, {status:403}),
    () => new Response('<html>'),
    () => Promise.reject(new Error('offline')),
    (_, {signal}) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
  ]) {
    const result = await createWorkspaceReader(fixture, 15)();
    assert.deepEqual(result, {host:'unknown',capabilities:null});
    assert.match(anonymizerNotice(result.host, result.capabilities), /nicht geprüft/);
  }
  const missing = await createWorkspaceReader(() => new Response(null, {status:404}))();
  assert.deepEqual(missing, {host:'unknown', capabilities:null, routeMissing:true});
  assert.match(anonymizerNotice(missing.host, missing.capabilities), /nicht geprüft/);
  const denied = createWorkspaceReader(() => new Response(null, {status:403,headers:{'X-GUI-Auth-Mode':'device'}}));
  assert.equal((await denied()).host, 'signed-out');
});

test('anonymization respects shared hosts and the native page contract', () => {
  const page = {path:'/anonymizer', status:'configured'};
  assert.equal(anonymizerNotice('shared', shared), null);
  const blocked = {...page, status:'unavailable'};
  for (const host of ['shared', 'mile201']) {
    for (const pages of [[blocked], [blocked, page], [page, blocked]]) {
      assert.match(anonymizerNotice(host, {pages}), /nicht verfügbar/);
    }
    assert.equal(anonymizerNotice(host, {pages:[page, {...page}]}), null);
  }
  assert.match(anonymizerNotice('unknown', {pages:[page]}), /nicht geprüft/);
  assert.match(anonymizerNotice('signed-out', {pages:[page]}), /Melde dich an/);
  assert.equal(anonymizerNotice('mile201', {...native, pages:[page]}), null);
  for (const pages of [undefined, [], {}, [null], [{...page, status:'unavailable'}], [{...page, path:'/other'}]]) {
    assert.match(anonymizerNotice('mile201', {...native, pages}), /nicht verfügbar/);
  }
});

test('the shell covers static and dynamic file links with a visible alternative', () => {
  const source = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
  assert.match(source('components/Header.astro'), /dataset\.anonymizer = notice === null/);
  const css = source('styles/workspace.css');
  assert.ok(css.includes('html:not([data-anonymizer="available"]) a:is([href="/anonymizer"], [href^="/anonymizer?"])'));
  for (const page of ['artefakte', 'inbox', 'domains', 'settings']) {
    const html = source('pages/' + page + '.astro');
    assert.match(html, /href="\/anonymizer"/);
    assert.match(html, /data-anonymizer-notice role="status"/);
  }
  assert.match(source('pages/artefakte.astro'), /anonymizer\?file=.*encodeURIComponent/);
  assert.doesNotMatch(source('pages/index.astro'), /name="robot"[^\n]*Agentenplätze ansehen/);
});
