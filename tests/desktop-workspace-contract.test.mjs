// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import test from 'node:test';
import {desktopProbe, linuxConnectionWindow} from '../scripts/check-native-gui-pages.mjs';

const read = {method: 'GET', url: '/api/gui/capabilities'};
const home = {method: 'GET', url: '/'};

function challenge(probe) {
  let challenged = false;
  const response = {
    writeHead(status, headers) {
      assert.equal(status, 401);
      assert.equal(headers['Cache-Control'], 'no-store');
      return this;
    },
    end() { challenged = true; },
  };
  assert.equal(probe.handle(read, response), true);
  assert.equal(challenged, true);
}

test('the desktop login challenge precedes the independent page capability reads', () => {
  const probe = desktopProbe();
  assert.equal(probe.nativeReads, 0);
  assert.equal(probe.handle({...read, method: 'POST'}), false);
  challenge(probe);
  assert.equal(probe.nativeReads, 1);
  assert.equal(probe.handle(home), false);
  assert.equal(probe.handle(read), false, 'the page must receive the shared host fixture');
  assert.equal(probe.handle({method: 'GET', url: '/tasks'}), false);
  assert.equal(probe.handle(read), false);
  assert.equal(probe.pageReads, 2);
  assert.equal(probe.nativeReads, 1);
  probe.verify();
});

test('missing or duplicate transport probes and missing page reads fail independently', () => {
  const missing = desktopProbe();
  missing.handle(home);
  missing.handle(read);
  assert.throws(() => missing.verify(), /exactly one native/);
  const duplicate = desktopProbe();
  challenge(duplicate);
  challenge(duplicate);
  duplicate.handle(home);
  duplicate.handle(read);
  assert.throws(() => duplicate.verify(), /exactly one native/);
  const noPage = desktopProbe();
  challenge(noPage);
  noPage.handle(home);
  assert.throws(() => noPage.verify(), /No workspace capability/);
});

function webKitFixture(url, {windowVisible = true, needsRestore = false} = {}) {
  const events = [];
  let restored = false;
  const call = async (path, method, body) => {
    assert.equal(path, '/url');
    if (method === 'POST') {
      assert.deepEqual(body, {url: 'tauri://localhost/index.html'});
      events.push('restore');
      restored = true;
    } else {
      events.push('url');
      return restored ? 'tauri://localhost/index.html' : url;
    }
  };
  const evaluate = async () => {
    events.push('form');
    return restored || url === 'tauri://localhost/index.html';
  };
  const x11Window = async pattern => {
    assert.equal(pattern, '^mile201$');
    events.push('visible');
    return windowVisible && (restored || (!needsRestore && url === 'tauri://localhost/index.html'))
      ? {pid: 52, id: '4711'} : null;
  };
  const waitFor = async (probe, label) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const match = await probe();
      if (match) return match;
    }
    throw new Error('not ready: ' + label);
  };
  return {events, run: () => linuxConnectionWindow({waitFor, call, evaluate, x11Window})};
}

test('Linux automation restores a blank connection document before looking for its window title', async () => {
  for (const url of ['about:blank', '', 'tauri://localhost']) {
    const probe = webKitFixture(url);
    assert.deepEqual(await probe.run(), {pid: 52, id: '4711'});
    assert.equal(probe.events.filter(event => event === 'restore').length, 1);
    assert.ok(probe.events.indexOf('form') < probe.events.indexOf('visible'));
  }
  const loaded = webKitFixture('tauri://localhost/index.html');
  assert.deepEqual(await loaded.run(), {pid: 52, id: '4711'});
  assert.equal(loaded.events.includes('restore'), false);
});

test('a loaded form with no attached X11 window gets one local reload and full verification', async () => {
  const probe = webKitFixture('tauri://localhost/index.html', {needsRestore: true});
  assert.deepEqual(await probe.run(), {pid: 52, id: '4711'});
  assert.equal(probe.events.filter(event => event === 'restore').length, 1);
  assert.deepEqual(probe.events.slice(-4), ['restore', 'url', 'form', 'visible']);
});

test('Linux automation still requires the installed visible window and the trusted connection URL', async () => {
  const hidden = webKitFixture('tauri://localhost/index.html', {windowVisible: false});
  await assert.rejects(hidden.run(), /native connection window/);
  assert.equal(hidden.events.filter(event => event === 'restore').length, 1);
  const external = webKitFixture('https://outside.example.test/index.html');
  await assert.rejects(external.run(), /unexpected connection document/);
  assert.deepEqual(external.events, ['url']);
});
