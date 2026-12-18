// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import test from 'node:test';
import {desktopProbe} from '../scripts/check-native-gui-pages.mjs';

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
