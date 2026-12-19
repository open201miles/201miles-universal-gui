import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {runInNewContext} from 'node:vm';

const html = readFileSync(new URL('../desktop/index.html', import.meta.url), 'utf8');
const script = readFileSync(new URL('../desktop/connection.js', import.meta.url), 'utf8');
const receipt = {schema: 'ellmos-system-gui.desktop-attach.v1', backend_started: true};

function connection(invoke) {
  const nodes = new Map(Array.from(html.matchAll(/id="([^"\s]+)"([^>]*?)>/g), ([, id, rest]) => {
    const handlers = new Map();
    return [id, {
      hidden: /\bhidden\b/.test(rest), disabled: false, value: '', dataset: {}, textContent: '',
      addEventListener: (event, handler) => handlers.set(event, handler),
      dispatch: (event) => handlers.get(event)({preventDefault() {}}),
    }];
  }));
  const node = id => nodes.get(id);
  const storage = new Map();
  const commands = [];
  runInNewContext(script, {
    window: {__TAURI__: {core: {invoke: async (name, args) => {
      commands.push(args ? [name, JSON.parse(JSON.stringify(args))] : [name]);
      return invoke(name);
    }}}},
    document: {getElementById: node},
    localStorage: {getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value)},
  });
  return {node, storage, commands, status: node('connection-status')};
}

test('Companion keeps explicit external attach and never starts the packaged runtime', async () => {
  const fixture = connection(name => name === 'local_runtime_mode' ? 'companion' : {...receipt, backend_started: false});
  await setImmediate();
  assert.deepEqual(fixture.commands, [['local_runtime_mode']]);
  assert.equal(fixture.node('packaged-connection').hidden, true);
  assert.equal(fixture.node('connection-form').hidden, false);
  fixture.node('backend-url').value = 'http://127.0.0.1:8081/';
  fixture.node('allow-loopback-http').checked = true;
  await fixture.node('connection-form').dispatch('submit');
  assert.deepEqual(fixture.commands[1], ['attach', {request: {url: 'http://127.0.0.1:8081/', allow_loopback_http: true}}]);
  assert.equal(fixture.status.dataset.state, 'connected');
  assert.equal(fixture.storage.get('ellmos-desktop-last-url'), 'http://127.0.0.1:8081/');
});

test('packaged startup reports native failures and offers a deliberate retry with no arbitrary arguments', async () => {
  let releaseFirstStart;
  let attempted = false;
  const fixture = connection(name => {
    if (name === 'local_runtime_mode') return 'packaged_autostart';
    if (!attempted) {
      attempted = true;
      return new Promise((_, reject) => { releaseFirstStart = reject; });
    }
    return receipt;
  });
  await setImmediate();
  assert.equal(fixture.node('connection-form').hidden, true);
  assert.equal(fixture.node('packaged-connection').hidden, false);
  assert.equal(fixture.node('companion-updates').hidden, true);
  assert.equal(fixture.status.dataset.state, 'connecting');
  await fixture.node('start-packaged-runtime').dispatch('click');
  await fixture.node('connection-form').dispatch('submit');
  assert.deepEqual(fixture.commands, [['local_runtime_mode'], ['start_packaged_runtime']]);
  releaseFirstStart('Die mitgelieferte Laufzeit benötigt das installierte Windows-App-Paket.');
  await setImmediate();
  assert.equal(fixture.status.dataset.state, 'error');
  assert.match(fixture.status.textContent, /installierte Windows-App-Paket/);
  await fixture.node('start-packaged-runtime').dispatch('click');
  assert.deepEqual(fixture.commands, [['local_runtime_mode'], ['start_packaged_runtime'], ['start_packaged_runtime']]);
  assert.equal(fixture.status.dataset.state, 'connected');
  assert.equal(fixture.storage.size, 0);
});

test('a bundled connection screen reopened after a stop never automatically starts again', async () => {
  const fixture = connection(name => name === 'local_runtime_mode' ? 'packaged_manual' : {...receipt, backend_started: false});
  await setImmediate();
  assert.deepEqual(fixture.commands, [['local_runtime_mode']]);
  assert.equal(fixture.status.textContent, 'Bereit zum lokalen Start.');
  assert.equal(fixture.node('start-packaged-runtime').disabled, false);
  await fixture.node('start-packaged-runtime').dispatch('click');
  assert.equal(fixture.status.dataset.state, 'error');
  assert.match(fixture.status.textContent, /Start .* nicht bestätigt/);
});
