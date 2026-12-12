// PB-19: Tauri-Desktop-GUI parity and contract validation
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';

const root = new URL('../', import.meta.url);
const readJson = rel => JSON.parse(readFileSync(new URL(rel, root), 'utf8'));
const readText = rel => readFileSync(new URL(rel, root), 'utf8');

function pagePaths(directory) {
  return readdirSync(directory, {withFileTypes: true}).flatMap(entry =>
    entry.isDirectory() ? pagePaths(new URL(entry.name + '/', directory)) : [new URL(entry.name, directory)]
  );
}

test('Tauri configuration version matches package.json', () => {
  const pkg = readJson('package.json');
  const tauri = readJson('src-tauri/tauri.conf.json');
  assert.equal(tauri.version, pkg.version);
});

test('Cargo.toml version matches package.json and Cargo.lock is synced', () => {
  const pkg = readJson('package.json');
  const cargo = readText('src-tauri/Cargo.toml');
  const match = cargo.match(/^version\s*=\s*"([^"]+)"/m);
  assert.ok(match, 'version in Cargo.toml not found');
  assert.equal(match[1], pkg.version);

  const cargoLock = readText('src-tauri/Cargo.lock');
  assert.match(cargoLock, new RegExp(`name = "ellmos-system-gui-desktop"\\r?\\nversion = "${pkg.version}"`));
});

test('Tauri product and window titles use mile201 without changing the app identifier', () => {
  const tauri = readJson('src-tauri/tauri.conf.json');
  assert.equal(tauri.productName, 'mile201');
  assert.equal(tauri.identifier, 'ai.ellmos.system-gui.desktop');
  assert.match(tauri.bundle.shortDescription, /mile201 \(mile200\)/);

  const mainRs = readText('src-tauri/src/main.rs');
  assert.equal((mainRs.match(/\.title\("mile201"\)/g) || []).length, 2);
  assert.match(readText('desktop/index.html'), /<title>mile201<\/title>/);
});

test('Tauri updater configuration structure is valid', () => {
  const tauri = readJson('src-tauri/tauri.conf.json');
  assert.ok(tauri.plugins?.updater, 'plugins.updater missing');
  assert.ok(Array.isArray(tauri.plugins.updater.endpoints), 'endpoints must be an array');
  assert.ok(tauri.plugins.updater.endpoints.length > 0, 'endpoints array must not be empty');
  for (const endpoint of tauri.plugins.updater.endpoints) {
    const url = new URL(endpoint);
    assert.equal(url.protocol, 'https:');
  }
});

test('Tauri expected_page_count matches Web-Build parity (52 productive pages, incl. /foerderplaner)', () => {
  const pages = pagePaths(new URL('src/pages/', root)).filter(p => p.pathname.endsWith('.astro'));
  assert.equal(pages.length, 52);
});

// Optional "Werkzeuge -> Lokales Werkzeug öffnen" menu entry: a native-only start. These checks pin
// the promise that nothing a webview runs can trigger it or name the program.
const rustSources = () => readdirSync(new URL('src-tauri/src/', root))
  .filter(name => name.endsWith('.rs'))
  .map(name => [name, readText(`src-tauri/src/${name}`)]);
const withoutComments = text => text.replace(/\/\/.*$/gm, '');

test('Desktop shell exposes exactly the three known commands and one capability', () => {
  const handler = readText('src-tauri/src/main.rs').match(/generate_handler!\[([^\]]*)\]/);
  assert.ok(handler, 'generate_handler! not found');
  assert.deepEqual(handler[1].split(',').map(name => name.trim()).filter(Boolean), [
    'attach',
    'desktop_updates::check_desktop_update',
    'desktop_updates::install_desktop_update',
  ]);
  const declared = rustSources().reduce((sum, [, text]) => sum + (text.match(/#\[tauri::command\]/g) || []).length, 0);
  assert.equal(declared, 3);
  assert.deepEqual(
    [...readText('src-tauri/build.rs').matchAll(/"(\w+)",/g)].map(match => match[1]),
    ['attach', 'check_desktop_update', 'install_desktop_update'],
  );
  assert.deepEqual(readdirSync(new URL('src-tauri/capabilities/', root)), ['local-connection.json']);
  assert.deepEqual(readJson('src-tauri/capabilities/local-connection.json'), {
    $schema: '../gen/schemas/desktop-schema.json',
    identifier: 'local-connection',
    description: 'Only the bundled connection screen may attach the desktop window or manage desktop updates.',
    local: true,
    windows: ['connection'],
    permissions: ['allow-attach', 'allow-check-desktop-update', 'allow-install-desktop-update'],
  });
  assert.deepEqual(readJson('src-tauri/tauri.conf.json').app.security.capabilities, ['local-connection']);
});

test('Local tool menu branch starts a program natively and never talks to a window', () => {
  const main = withoutComments(readText('src-tauri/src/main.rs'));
  assert.equal(main.match(/"local-tool" => ([^,\n]+),/)?.[1], 'local_tool::open(app)');
  assert.equal((main.match(/"local-tool"/g) || []).length, 2, 'menu id only in the item and its handler arm');

  const tool = withoutComments(readText('src-tauri/src/local_tool.rs'));
  const forbidden = /\b(emit|emit_to|emit_filter|Emitter|eval|invoke|Webview\w*|get_webview_window|get_window|webview_windows)\b|\.windows\(\)|tauri::command|ipc|Channel/;
  assert.equal(tool.match(forbidden)?.[0], undefined, 'local_tool.rs must not reach a webview or add IPC');
  assert.equal((tool.match(/Command::new\(/g) || []).length, 1);
  assert.doesNotMatch(tool, /\.(arg|args|env|envs|env_clear)\(/, 'no arguments and no environment from the file');
  assert.doesNotMatch(tool, /\b(sh|bash|cmd\.exe|powershell)\b/i, 'no shell text');

  for (const [name, text] of rustSources().filter(([name]) => name !== 'local_tool.rs')) {
    assert.doesNotMatch(withoutComments(text), /Command::new\(/, `${name} must not start processes`);
  }
});
