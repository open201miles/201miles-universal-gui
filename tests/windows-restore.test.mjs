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

if (process.platform === 'win32' || process.env.TEST_WINDOWS_PWSH === '1') {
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
    $item.Ready = $true
}
foreach ($case in 'early','stale','timeout','crash','clean') {
    $item = [pscustomobject]@{
        HasExited = $false
        MainWindowHandle = [IntPtr]101
        ExitCode = $(if ($case -eq 'crash') { 42 } else { 0 })
        Closes = 0
        Ready = $false
    }
    $item | Add-Member ScriptMethod Refresh {}
    $item | Add-Member ScriptMethod CloseMainWindow {
        $this.Closes++
        if ($this.Closes -eq 1) {
            $this.MainWindowHandle = [IntPtr]102
            $this.HasExited = $case -eq 'early'
        } elseif (-not $this.Ready) { throw 'Closed before form reset' }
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
    $wanted = @{early='before.*exit 0'; stale='stale form'; timeout='timed out'; crash='exit 42'; clean='^$'}
    if ($message -notmatch $wanted[$case]) { throw "Case $case got [$message]" }
    if ($case -in @('early','stale') -and $item.Closes -ne 1) { throw 'Unexpected second close' }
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
