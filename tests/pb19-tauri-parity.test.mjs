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

test('Desktop shell exposes exactly the known commands per build and one capability', () => {
  const handlers = [...readText('src-tauri/src/main.rs').matchAll(
    /#\[cfg\((.+)\)\]\r?\n\s*let builder = builder\s*(?:\.(?:plugin|manage)\(.*\)\s*)*\.invoke_handler\(tauri::generate_handler!\[([^\]]*)\]/g,
  )].map(([, build, names]) => [build, names.split(',').map(name => name.trim()).filter(Boolean)]);
  assert.deepEqual(handlers, [
    ['all(windows, feature = "windows-integrated-runtime")', ['local_runtime_mode', 'start_packaged_runtime']],
    ['not(all(windows, feature = "windows-integrated-runtime"))', [
      'attach',
      'local_runtime_mode',
      'desktop_updates::check_desktop_update',
      'desktop_updates::install_desktop_update',
    ]],
  ]);
  assert.equal((readText('src-tauri/src/main.rs').match(/generate_handler!/g) || []).length, 2);
  const declared = rustSources().reduce((sum, [, text]) => sum + (text.match(/#\[tauri::command\]/g) || []).length, 0);
  assert.equal(declared, 5);
  assert.deepEqual(
    [...readText('src-tauri/build.rs').matchAll(/"(\w+)",/g)].map(match => match[1]),
    ['attach', 'local_runtime_mode', 'start_packaged_runtime', 'check_desktop_update', 'install_desktop_update'],
  );
  assert.deepEqual(readdirSync(new URL('src-tauri/capabilities/', root)), ['local-connection.json']);
  assert.deepEqual(readJson('src-tauri/capabilities/local-connection.json'), {
    $schema: '../gen/schemas/desktop-schema.json',
    identifier: 'local-connection',
    description: 'Only the bundled connection screen may connect the desktop window, start the fixed packaged runtime or manage desktop updates.',
    local: true,
    windows: ['connection'],
    permissions: [
      'allow-attach', 'allow-local-runtime-mode', 'allow-start-packaged-runtime',
      'allow-check-desktop-update', 'allow-install-desktop-update',
    ],
  });
  assert.deepEqual(readJson('src-tauri/tauri.conf.json').app.security.capabilities, ['local-connection']);
});

function assertMainLocalToolPolicy(mainSource) {
  const main = withoutComments(mainSource).replace(/\r\n/g, '\n');
  assert.equal(main.match(/"local-tool" => ([^,\n]+),/)?.[1], 'local_tool::open(app)');
  assert.equal((main.match(/"local-tool"/g) || []).length, 2, 'menu id only in the item and its handler arm');
  const setupStart = main.indexOf('.setup(|app| {');
  assert.ok(setupStart >= 0, 'main.rs setup block not found');
  const setupEnd = main.indexOf('.on_window_event(', setupStart);
  assert.ok(setupEnd > setupStart, 'main.rs setup block end not found');
  const setupBody = main.slice(setupStart, setupEnd);
  assert.equal(
    setupBody.match(/\b(emit|emit_to|emit_filter|Emitter)\b/)?.[0],
    undefined,
    'main.rs setup block must not emit events to any window',
  );
}

// Start and end of a Rust function, from `fn name(` to its closing brace.
function functionSpan(source, name) {
  const start = source.search(new RegExp(`fn ${name}\\(`));
  if (start < 0) return null;
  let depth = 0;
  for (let index = source.indexOf('{', start); index > 0 && index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}' && --depth === 0) return [start, index + 1];
  }
  return null;
}

function assertLocalToolPolicy(toolSource) {
  const tool = withoutComments(toolSource);
  const forbidden = /\b(emit|emit_to|emit_filter|Emitter|eval|invoke|Webview\w*|get_webview_window|get_window|webview_windows)\b|\.windows\(\)|tauri::command|ipc|Channel/;
  assert.equal(tool.match(forbidden)?.[0], undefined, 'local_tool.rs must not reach a webview or add IPC');
  assert.equal((tool.match(/Command::new\(/g) || []).length, 1);
  assert.doesNotMatch(
    tool,
    /\.(arg|args|raw_arg|env|envs|env_clear|env_remove)\(/,
    'no arguments and no environment from the file',
  );
  assert.doesNotMatch(tool, /\b(sh|bash|cmd\.exe|powershell)\b/i, 'no shell text');
  if (tool.includes('MessageBoxW')) {
    assert.match(tool, /#\[cfg\(windows\)\]\s*fn notify_failure\(/, 'MessageBoxW must stay inside #[cfg(windows)] notify_failure');
    // Every mention, not just one: a second call elsewhere in the module must fail.
    const [start, end] = functionSpan(tool, 'notify_failure') ?? [0, 0];
    assert.doesNotMatch(tool.slice(0, start) + tool.slice(end), /MessageBoxW/, 'MessageBoxW must stay inside #[cfg(windows)] notify_failure');
    const owners = [...tool.slice(start, end).matchAll(/(?<!fn\s)MessageBoxW\s*\(\s*([^,]*),/g)].map(call => call[1].trim());
    assert.ok(owners.length > 0 && owners.every(owner => owner === 'std::ptr::null_mut()'), 'MessageBoxW must pass a null hwnd');
    assert.match(tool, /#\[cfg\(windows\)\]\s*if let Some\(permit\) = FailureDialog::acquire\(\) \{\s*let _ = std::thread::Builder::new\(\).spawn\(move \|\| \{\s*let _permit = permit;\s*notify_failure\(&reason\);\s*\}\);/, 'Windows error dialog must run on a background thread with exclusive ownership');
  }
}

test('Local tool menu branch starts a program natively and never talks to a window', () => {
  assertMainLocalToolPolicy(readText('src-tauri/src/main.rs'));
  const localTool = readText('src-tauri/src/local_tool.rs');
  assertLocalToolPolicy(localTool);
  const [start, end] = functionSpan(localTool, 'open');
  assert.match(localTool.slice(start, end), /if let Err\(reason\) = launch\(app\) \{[\s\S]*FailureDialog::acquire\(\)/);
  assert.match(withoutComments(localTool), /MessageBoxW\(/, 'Windows failure dialog must be present');

  for (const [name, text] of rustSources().filter(([name]) => !['local_tool.rs', 'packaged_runtime.rs'].includes(name))) {
    assert.doesNotMatch(withoutComments(text), /Command::new\(/, `${name} must not start processes`);
  }
});

test('Local tool static guard rejects raw_arg, env_remove, emits inside main.rs setup, and unsafe MessageBoxW usage', () => {
  const validTool = 'Command::new(&path).current_dir(dir);';
  assert.doesNotThrow(() => assertLocalToolPolicy(validTool));
  assert.throws(() => assertLocalToolPolicy(`${validTool} command.raw_arg("--flag");`), /no arguments/);
  assert.throws(() => assertLocalToolPolicy(`${validTool} command.env_remove("PATH");`), /no arguments/);
  assert.throws(
    () => assertLocalToolPolicy(`${validTool}\n#[cfg(windows)]\nfn notify_failure(reason: &str) {\n  MessageBoxW(hwnd, a, b, 0);\n}`),
    /null hwnd/,
  );
  assert.throws(
    () => assertLocalToolPolicy(`${validTool}\nfn notify_failure(reason: &str) {\n  MessageBoxW(std::ptr::null_mut(), a, b, 0);\n}`),
    /#\[cfg\(windows\)\]/,
  );
  assert.throws(
    () => assertLocalToolPolicy(`${validTool}\n#[cfg(windows)]\nfn notify_failure(reason: &str) {\n  MessageBoxW(std::ptr::null_mut(), a, b, 0);\n}`),
    /background thread/,
  );
  const validDialog = `${validTool}\n#[cfg(windows)]\nif let Some(permit) = FailureDialog::acquire() {\n`
    + '  let _ = std::thread::Builder::new().spawn(move || { let _permit = permit; notify_failure(&reason); });\n}\n'
    + '#[cfg(windows)]\nfn notify_failure(reason: &str) {\n  unsafe { MessageBoxW(std::ptr::null_mut(), a, b, 0); }\n}';
  assert.doesNotThrow(() => assertLocalToolPolicy(validDialog));
  assert.throws(() => assertLocalToolPolicy(validDialog.replace('let _permit = permit;', '')), /exclusive ownership/);
  assert.throws(() => assertLocalToolPolicy(validDialog.replace('FailureDialog::acquire()', 'Some(())')), /exclusive ownership/);
  assert.throws(
    () => assertLocalToolPolicy(`${validDialog}\nfn other() {\n  MessageBoxW(std::ptr::null_mut(), a, b, 0);\n}`),
    /stay inside/,
  );
  assert.throws(
    () => assertLocalToolPolicy(validDialog.replace('0); }', '0); MessageBoxW(hwnd, a, b, 0); }')),
    /null hwnd/,
  );
  assert.throws(
    () => assertLocalToolPolicy(validDialog.replace('0); }', '0); MessageBoxW (hwnd, a, b, 0); }')),
    /null hwnd/,
  );

  const validMain = '.setup(|app| {\n  .text("local-tool", "x")\n  "local-tool" => local_tool::open(app),\n})\n.on_window_event(|w, e| {})';
  assert.doesNotThrow(() => assertMainLocalToolPolicy(validMain));
  assert.throws(
    () => assertMainLocalToolPolicy(validMain.replace('.text("local-tool", "x")', '.text("local-tool", "x");\n  app.emit("tool-opened", "x");')),
    /must not emit events/,
  );
  assert.throws(
    () => assertMainLocalToolPolicy(validMain.replace('.text("local-tool", "x")', '.text("local-tool", "x");\n  app.emit_to("connection", "tool-opened", "x");')),
    /must not emit events/,
  );
});

test('Packaged runtime starts only the interpreter of the installed Windows package and Explorer on its data', () => {
  const source = withoutComments(readText('src-tauri/src/packaged_runtime.rs')).replace(/\r\n/g, '\n');
  const [, windowsOnly] = source.split('#[cfg(all(windows, feature = "windows-integrated-runtime"))]\nmod windows_runtime {');
  assert.ok(windowsOnly, 'the process start belongs to the Windows package build');
  const shipped = windowsOnly.split('#[cfg(test)]')[0];
  assert.equal((source.match(/Command::new\(/g) || []).length, 3, 'one start, one folder window, one test fixture');
  assert.deepEqual([...shipped.matchAll(/Command::new\(([^)]*)\)/g)].map(match => match[1]), ['explorer', 'python']);
  assert.match(shipped, /let folder = package_data\(local_data\)\?;\s*let explorer = system_root\(\)\?\.join\("explorer\.exe"\);/);
  assert.match(shipped, /Command::new\(explorer\)\.arg\(folder\)\.spawn\(\)/);
  assert.match(shipped, /let \(resources, python, backend\) = resources\(\)\?;/);
  assert.match(shipped, /fn resources\(\)[^{]*\{\s*let root = package_root\(\)\?;/);
  assert.match(shipped, /\.env_clear\(\)/);
  assert.doesNotMatch(shipped, /\b(sh|bash|cmd\.exe|powershell)\b/i, 'no shell text');

  // The webview can ask for the start, but it cannot name a program, a path or an argument.
  const command = withoutComments(readText('src-tauri/src/main.rs')).match(/async fn start_packaged_runtime\(([^)]*)\)/);
  assert.deepEqual(command[1].split(/,\s*(?=\w+:|$)/).map(part => part.trim()).filter(Boolean), [
    'app: tauri::AppHandle', 'window: WebviewWindow', "state: tauri::State<'_, DesktopState>",
  ]);
});
