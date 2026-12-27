// SPDX-License-Identifier: MIT
import {silenceBrowser} from '../scripts/quiet-browser.mjs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {chromium} from 'playwright-core';
import * as checks from '../scripts/check-native-gui-pages.mjs';

test('WebView2 requires the visible, reloaded connection form before the second close', async t => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_EXECUTABLE || undefined});
  t.after(() => browser.close());
  const page = await browser.newPage({locale: 'de-DE'});
  await silenceBrowser(page.context());
  const html = await readFile(new URL('../desktop/index.html', import.meta.url), 'utf8');
  await page.route('**/*', route => route.request().isNavigationRequest()
    ? route.fulfill({contentType:'text/html', body:html})
    : route.abort());
  await page.goto('http://tauri.localhost/index.html');
  await page.locator('#connection-status').evaluate(node => node.dataset.state = 'connected');
  await assert.rejects(checks.windowsConnectionReady(page, 180), /Timeout/);
  await Promise.all([checks.windowsConnectionReady(page), page.reload()]);
  await page.locator('#connect').evaluate(node => node.disabled = true);
  await assert.rejects(checks.windowsConnectionReady(page, 180), /Timeout/);
  await page.locator('#connection-form').evaluate(node => node.style.visibility = 'hidden');
  await page.locator('#connect').evaluate(node => node.disabled = false);
  await assert.rejects(checks.windowsConnectionReady(page, 180), /Timeout/);
});

test('WebView2 rejects a form on another host, path or port before touching the page', async () => {
  for (const url of ['http://127.0.0.1:8000/', 'http://tauri.localhost:8000/',
    'https://tauri.localhost/other', 'https://tauri.localhost.example/', 'about:blank']) {
    await assert.rejects(checks.windowsConnectionReady({url:() => url}), /unexpected connection document/);
  }
});

test('the disposable Windows launch check requires the native tool evidence before WebView navigation', async () => {
  const script = await readFile(new URL('../scripts/check-windows-installer.ps1', import.meta.url), 'utf8');
  const start = script.indexOf('$app = Start-Process -FilePath $installed');
  const probe = script.indexOf('$toolProof = Test-LocalTool $app $toolFixture');
  const webview = script.indexOf("$probe = node (Join-Path $PSScriptRoot 'check-windows-webview.mjs')");
  assert.ok(script.includes("$env:RUNNER_ENVIRONMENT -ne 'github-hosted'"));
  const hashCheck = script.indexOf('$installedHash -cne $payloadHash');
  const prepare = script.indexOf('$toolFixture = Initialize-ToolProbe');
  assert.ok(hashCheck >= 0 && hashCheck < prepare && prepare < start && start < probe && probe < webview);
  assert.match(script, /if \(\$null -eq \$legacy -and \$toolProof\.visible_child_window -ne \$true\)/);
  assert.match(script, /native_local_tool = \$toolProof/);
  assert.match(script, /\$toolProof\.batch_marker_verified -ne \$true/);
  assert.match(script, /\$toolProof\.spawn_failure_dialog -ne \$true/);
  assert.match(script, /\$toolProof\.single_failure_dialog -ne \$true/);
  assert.match(script, /ExpectSingleError\(\$App\.Id, \$case\.Reason\)/);
  assert.match(script, /Invoke\(pid\);\s*Invoke\(pid\);[\s\S]*?RequireOnlyDialog\(pid, dialog\)/);
  assert.match(script, /\[NativeToolProof\]::ExpectSpawnError\(\$App\.Id\)/);
  assert.match(script, /if not "%~1"=="" exit \/b 2/);
  assert.match(script, /Label\(sub, 0\) != "Lokales Werkzeug öffnen"/);
  assert.match(script, /!Owned\(found, pid\)[\s\S]*!PostMessage\(found, 0x111,/);
  assert.match(script, /'CreateNew', 'ReadWrite', 'Read'/);
  assert.doesNotMatch(script, /SendKeys|SetForegroundWindow|mouse_event|SendInput/);
});

if (process.platform === 'win32' || process.env.TEST_WINDOWS_PWSH === '1') {
  test('native tool checks guard ownership, dialogs, visibility and the runner configuration', () => {
    const script = String.raw`
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$file = (Resolve-Path 'scripts/check-windows-installer.ps1').Path
$errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($file, [ref]$null, [ref]$errors)
if ($errors.Count) { throw $errors[0] }
# Compile both C# snippets as in-memory libraries, never call native code or start the application.
$sources = $ast.FindAll({param($n)
    $n -is [Management.Automation.Language.StringConstantExpressionAst] -and $n.Value.StartsWith('using System;')
}, $true)
if ($sources.Count -ne 2) { throw 'Expected two C# snippets' }
foreach ($source in $sources) { Add-Type -TypeDefinition ($source.Value.Replace('NativeToolProof','CompiledProof')) }
foreach ($name in 'New-ToolConfiguration','Set-ToolConfiguration','Remove-ToolConfiguration','Test-LocalTool') {
    $def = $ast.Find({param($n)
        $n -is [Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name
    }, $false)
    . ([ScriptBlock]::Create($def.Extent.Text))
}
$prefix = "Das lokale Werkzeug konnte nicht gestartet werden." + [char]10 + [char]10 + 'Grund: '
if (-not [CompiledProof]::IsSpawnError($prefix + 'Test (os error 193)')) { throw 'Localized OS failure not recognized' }
foreach ($wrong in 'program is not an existing file','Test (os error 2)','Test (os error 216)','(os error 193) extra') {
    if ([CompiledProof]::IsSpawnError($prefix + $wrong)) { throw 'Unrelated error accepted' }
}
if ([CompiledProof]::IsSpawnError('Other (os error 193)')) { throw 'Unrelated dialog accepted' }
foreach ($handles in @(@(12,13),@(13),@(12,12))) {
    $rejected = $false
    try { [CompiledProof]::CheckDialogSet([IntPtr]12, [IntPtr[]]$handles) } catch {
        $rejected = $_.Exception.Message -like '*single failure dialog*'
    }
    if (-not $rejected) { throw 'Changed or stacked dialogs accepted' }
}
[CompiledProof]::CheckDialogSet([IntPtr]12, [IntPtr[]]@([IntPtr]12))
class NativeToolProof {
    static [bool]$held
    static [IntPtr] ExpectSingleError([int]$id, [string]$reason) {
        [NativeToolProof]::ExpectError($id, $reason)
        if ([NativeToolProof]::calls -ne 2) { throw 'Wrong repeated failure' }
        [NativeToolProof]::held = $true
        return [IntPtr]12
    }
    static [void] CloseError([int]$id, [IntPtr]$dialog) {
        if ($id -ne 700 -or $dialog -ne [IntPtr]12 -or -not [NativeToolProof]::held -or
            [NativeToolProof]::calls -ne 3) { throw 'Wrong dialog or premature close' }
        [NativeToolProof]::held = $false
    }
    static [string]$scenario
    static [void] ExpectSpawnError([int]$id) {
        if ($id -ne 700 -or [NativeToolProof]::calls -ne 4 -or [NativeToolProof]::held) { throw 'Wrong spawn probe' }
        if ([NativeToolProof]::scenario -eq 'no-dialog') { throw 'No native error' }
    }
    static [int]$calls
    static [bool]$visible
    static [void] Invoke([int]$id) {
        if ($id -ne 700) { throw 'Wrong process' }
        [NativeToolProof]::calls++
        if ([NativeToolProof]::calls -eq 3) {
            if (-not [NativeToolProof]::held) { throw 'Success must run with the dialog open' }
            [IO.File]::WriteAllText($env:FAKE_RECEIPT,'701')
        }
        if ([NativeToolProof]::calls -ge 4) {
            $dir = [IO.Path]::GetDirectoryName($env:FAKE_RECEIPT)
            $config = $null
            $reader = [IO.File]::Open((Join-Path $dir 'fixture/local-tool.json'),'Open','Read','ReadWrite')
            try { $config = [IO.StreamReader]::new($reader).ReadToEnd() | ConvertFrom-Json }
            finally { $reader.Dispose() }
            if (-not [IO.File]::Exists($config.program)) { throw 'Missing synthetic file' }
            if ([NativeToolProof]::calls -eq 4) {
                if ($config.program -notlike '*.exe' -or [IO.FileInfo]::new($config.program).Length -ne 0) { throw 'Expected malformed executable' }
                return
            }
            if ([IO.Path]::GetFileName($config.program) -cnotmatch '^([a-f0-9]{32})\.bat$') { throw 'Expected unique batch' }
            $nonce = $Matches[1]
            $marker = Join-Path $dir ($nonce + '.ok')
            $value = if ([NativeToolProof]::scenario -eq 'wrong-marker') { 'wrong' } else { $nonce }
            [IO.File]::WriteAllText($marker,$value + [char]13 + [char]10)
        }
    }
    static [void] ExpectError([int]$id, [string]$reason) {
        $messages = @('not an object with exactly one key','program is not an existing file')
        if ($id -ne 700 -or $reason -cne $messages[([NativeToolProof]::calls - 1)]) { throw 'Wrong refusal' }
    }
    static [bool] IsWindowVisible([IntPtr]$handle) { return [NativeToolProof]::visible -and $handle -eq [IntPtr]9 }
}
function Get-CimInstance($ClassName, $Filter) {
    if ($ClassName -ne 'Win32_Process' -or $Filter -ne 'ProcessId=701') { throw 'Wrong query' }
    [pscustomobject]@{ ParentProcessId = $parentId }
}
function Get-Process($Id) {
    if ($Id -ne 701) { throw 'Wrong child' }
    $child = [pscustomobject]@{
        Path = $tool; HasExited = $false; MainWindowTitle = 'mile201 test tool'; MainWindowHandle = [IntPtr]9; Bound = $false
    }
    $child | Add-Member ScriptMethod Refresh { if (-not [NativeToolProof]::visible) { $this.HasExited = $true } }
    $child | Add-Member ScriptProperty Handle { $this.Bound = $true; [IntPtr]11 }
    $child | Add-Member ScriptProperty ExitCode { if ($this.Bound) { $fixtureExitCode } }
    $child | Add-Member ScriptMethod CloseMainWindow { $true }
    $child | Add-Member ScriptMethod WaitForExit { $true }
    $child | Add-Member ScriptMethod Dispose {}
    $child
}
$base = Join-Path ([IO.Path]::GetTempPath()) ('local-proof-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $base | Out-Null
$tool = Join-Path $base 'synthetic data.txt'
$env:FAKE_RECEIPT = Join-Path $base 'started.txt'
[IO.File]::WriteAllText($tool,'No executable')
$profileDir = Join-Path $base 'fixture'
foreach ($case in 'valid','foreign','hidden','nonzero','wrong-marker','no-dialog') {
    [NativeToolProof]::scenario = $case
    $fixtureExitCode = if ($case -eq 'nonzero') { 4 } else { 0 }
    $parentId = if ($case -eq 'foreign') { 900 } else { 700 }
    [NativeToolProof]::visible = $case -ne 'hidden'
    [NativeToolProof]::calls = 0
    [NativeToolProof]::held = $false
    $fixture = New-ToolConfiguration $profileDir $tool
    $message = ''
    try {
        $proof = Test-LocalTool ([pscustomobject]@{HasExited=$false; Id=700}) $fixture
    } catch { $message = $_.Exception.Message }
    finally { Remove-ToolConfiguration $fixture }
    if ($case -eq 'valid' -and ($message -or -not $proof.visible_child_window -or
        -not $proof.batch_marker_verified -or -not $proof.spawn_failure_dialog -or
        -not $proof.single_failure_dialog -or [NativeToolProof]::calls -ne 5)) {
        throw "Unexpected proof: $message"
    }
    if ($case -eq 'foreign' -and $message -notmatch 'Unexpected tool process') { throw 'Wrong parent accepted' }
    if ($case -eq 'nonzero' -and $message -notmatch 'exit code') { throw 'Nonzero exit accepted' }
    if ($case -eq 'hidden' -and $message -notmatch 'before displaying') { throw 'Invisible child accepted' }
    if ($case -eq 'wrong-marker' -and $message -notmatch 'Unexpected batch marker') { throw 'Wrong marker accepted' }
    if ($case -eq 'no-dialog' -and $message -notmatch 'No native error') { throw 'Missing dialog accepted' }
    foreach ($f in [IO.Directory]::GetFiles($base)) {
        if ([IO.Path]::GetFileName($f) -cmatch '^[a-f0-9]{32}\.(bat|exe|ok)$') { [IO.File]::Delete($f) }
    }
    Remove-Item -LiteralPath $env:FAKE_RECEIPT
}
$file = Join-Path $profileDir 'local-tool.json'
[IO.File]::WriteAllText($file,'Existing fixture')
$blocked = $false
try { New-ToolConfiguration $profileDir $tool } catch { $blocked = $_.Exception.Message -like '*not empty*' }
if (-not $blocked -or [IO.File]::ReadAllText($file) -cne 'Existing fixture') { throw 'Existing files must be preserved' }
Remove-Item -LiteralPath $file
$fixture = New-ToolConfiguration $profileDir $tool
$fixture.Stream.Dispose()
[IO.File]::WriteAllText($file,'Replaced fixture')
$blocked = $false
try { Remove-ToolConfiguration $fixture } catch { $blocked = $_.Exception.Message -like '*Refusing to remove*' }
if (-not $blocked -or [IO.File]::ReadAllText($file) -cne 'Replaced fixture') { throw 'Replacement must survive cleanup' }
Remove-Item -LiteralPath $file
Remove-Item -LiteralPath $tool
[IO.Directory]::Delete($profileDir)
[IO.Directory]::Delete($base)
'Local tool checks passed'`;
    const run = spawnSync('pwsh', ['-NoLogo','-NoProfile','-NonInteractive','-Command',script],
      {encoding:'utf8',timeout:30000});
    assert.equal(run.status, 0, String(run.error ?? run.stderr));
    assert.match(run.stdout, /Local tool checks passed/);
  });

  test('the Windows installer rejects premature exit, stale content, timeout and nonzero exit', () => {
    const script = String.raw`
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$scriptFile = (Resolve-Path 'scripts/check-windows-installer.ps1').Path
$errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($scriptFile, [ref]$null, [ref]$errors)
if ($errors.Count) { throw $errors[0] }
# Load the close function alone. Never execute the installer, registry or policy code in a unit test.
$definition = $ast.Find({ param($n)
    $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Close-TestDesktop'
}, $false)
. ([ScriptBlock]::Create($definition.Extent.Text))
function Confirm-RestoredWebView($Port, $RemainingMs) {
    if ($Port -ne 4321 -or $RemainingMs -le 0 -or $RemainingMs -gt 10000) { throw 'Wrong request' }
    if ($case -eq 'stale') { throw 'stale form' }
    $item.Probes++
    $item.Ready = $true
    if ($case -eq 'changed' -and $item.Probes -eq 1) {
        $item.MainWindowHandle = [IntPtr]103
        $item.Ready = $false
    }
}
foreach ($case in 'early','stale','timeout','crash','clean','changed','retry','retry-switch','stops') {
    $item = [pscustomobject]@{
        HasExited = $false
        MainWindowHandle = [IntPtr]101
        ExitCode = $(if ($case -eq 'crash') { 42 } else { 0 })
        Closes = 0
        Probes = 0
        Ready = $false
    }
    $item | Add-Member ScriptMethod Refresh {}
    $item | Add-Member ScriptMethod CloseMainWindow {
        $this.Closes++
        if ($this.Closes -eq 1) {
            $this.MainWindowHandle = [IntPtr]102
            $this.HasExited = $case -eq 'early'
        } elseif (-not $this.Ready) { throw 'Closed before form reset' }
        elseif ($this.Closes -eq 2 -and $case -in @('retry','retry-switch','stops')) {
            if ($case -eq 'retry-switch') {
                $this.MainWindowHandle = [IntPtr]103
                $this.Ready = $false
            }
            if ($case -eq 'stops') { $this.HasExited = $true }
            return $false
        }
        return $true
    }
    $item | Add-Member ScriptMethod WaitForExit {
        param($ms)
        if ($ms -ne 10000) { throw 'Unexpected timeout' }
        return $case -ne 'timeout'
    }
    $message = ''
    try { $receipt = Close-TestDesktop $item 'fixture' 4321 }
    catch { $message = $_.Exception.Message }
    $wanted = @{early='before.*exit 0'; stale='stale form'; timeout='timed out'; crash='exit 42'; clean='^$';
        changed='^$'; retry='^$'; 'retry-switch'='^$'; stops='before.*exit 0'}
    if ($message -notmatch $wanted[$case]) { throw "Case $case got [$message]" }
    if ($case -in @('early','stale') -and $item.Closes -ne 1) { throw 'Unexpected second close' }
    if ($case -in @('clean','changed','retry','retry-switch')) {
        $changed = $case -in @('changed','retry-switch')
        $retry = $case -in @('retry','retry-switch')
        if ($item.Probes -ne (1 + [int]$changed) -or $item.Closes -ne (2 + [int]$retry) -or
            $receipt.handle_changes -ne [int]$changed -or $receipt.refused_close_requests -ne [int]$retry) {
            throw "Wrong attempts or unverified handle in case $case"
        }
    }
    if ($case -eq 'clean' -and ($item.Closes -ne 2 -or $receipt.exit_code -ne 0 -or
        -not $receipt.connection_restored_after_backend_close)) { throw 'Missing receipt' }
}
'Window close cases passed'`;
    const run = spawnSync('pwsh', ['-NoLogo','-NoProfile','-NonInteractive','-Command',script],
      {encoding:'utf8',timeout:20000});
    assert.equal(run.status, 0, String(run.error ?? run.stderr));
    assert.match(run.stdout, /Window close cases passed/);
  });
}
