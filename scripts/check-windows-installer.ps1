# SPDX-License-Identifier: MIT
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if (-not $IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Run this installer check on the disposable Windows CI runner.'
}

# Windows-only. Bind commands to the installed process and the actual menu labels.
# No coordinates, foreground keyboard input or commands from the WebView.
function Initialize-ToolProbe([string]$Sandbox) {
    if (-not $IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
        throw 'The native tool probe requires a disposable Windows CI runner.'
    }
    Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Threading;
public static class NativeToolProof {
    delegate bool Callback(IntPtr window, IntPtr context);
    [DllImport("user32.dll")] static extern bool EnumWindows(Callback callback, IntPtr context);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll")] static extern IntPtr GetMenu(IntPtr window);
    [DllImport("user32.dll")] static extern int GetMenuItemCount(IntPtr menu);
    [DllImport("user32.dll")] static extern IntPtr GetSubMenu(IntPtr menu, int index);
    [DllImport("user32.dll")] static extern uint GetMenuItemID(IntPtr menu, int index);
    [DllImport("user32.dll")] static extern uint GetMenuState(IntPtr menu, uint index, uint flags);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetMenuString(IntPtr menu, uint index, StringBuilder text, int size, uint flags);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int size);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr window, IntPtr after, string cls, string title);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr w, uint msg, UIntPtr count, StringBuilder text, uint flags, uint ms, out UIntPtr result);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern bool PostMessage(IntPtr w, uint msg, UIntPtr arg, IntPtr data);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);

    static bool Owned(IntPtr window, uint pid) {
        uint owner;
        return GetWindowThreadProcessId(window, out owner) != 0 && owner == pid;
    }
    static string Label(IntPtr menu, int index) {
        var label = new StringBuilder(160);
        GetMenuString(menu, (uint)index, label, label.Capacity, 0x400);
        return label.ToString().Replace("&", "").Split('\t')[0];
    }
    public static void Invoke(uint pid) {
        IntPtr found = IntPtr.Zero;
        uint command = 0;
        int matches = 0;
        EnumWindows((window, _) => {
            if (!Owned(window, pid)) return true;
            var menu = GetMenu(window);
            for (int i = 0; i < GetMenuItemCount(menu); i++) {
                if (Label(menu, i) != "Werkzeuge") continue;
                var sub = GetSubMenu(menu, i);
                if (GetMenuItemCount(sub) != 1 || Label(sub, 0) != "Lokales Werkzeug öffnen" ||
                    (GetMenuState(sub, 0, 0x400) & 3) != 0) continue;
                found = window;
                command = GetMenuItemID(sub, 0);
                matches++;
            }
            return true;
        }, IntPtr.Zero);
        if (matches != 1 || command == 0 || command > 65535 || !Owned(found, pid) ||
            !PostMessage(found, 0x111, (UIntPtr)command, IntPtr.Zero))
            throw new Exception("Missing, ambiguous or unavailable native tool command.");
    }
    // Rust preserves the numeric Windows error even when the OS message is localized.
    const string Failure = "Das lokale Werkzeug konnte nicht gestartet werden.\n\nGrund: ";
    public static bool IsSpawnError(string text) {
        return text.StartsWith(Failure, StringComparison.Ordinal) &&
               text.EndsWith(" (os error 193)", StringComparison.Ordinal); // ERROR_BAD_EXE_FORMAT
    }
    public static void CheckDialogSet(IntPtr expected, IntPtr[] visible) {
        if (expected == IntPtr.Zero || visible.Length != 1 || visible[0] != expected)
            throw new Exception("Expected a single failure dialog with the original handle.");
    }
    static void RequireOnlyDialog(uint pid, IntPtr dialog) {
        var visible = new System.Collections.Generic.List<IntPtr>();
        if (!EnumWindows((window, _) => {
            if (!Owned(window, pid) || !IsWindowVisible(window)) return true;
            var text = new StringBuilder(512);
            GetClassName(window, text, text.Capacity);
            if (text.ToString() != "#32770") return true;
            GetWindowText(window, text, text.Capacity);
            if (text.ToString() == "mile201") visible.Add(window);
            return true;
        }, IntPtr.Zero)) throw new Exception("Could not count native failure dialogs.");
        CheckDialogSet(dialog, visible.ToArray());
    }
    public static void ExpectSpawnError(uint pid) { ExpectError(pid, null); }
    public static void ExpectError(uint pid, string reason) { CloseError(pid, WaitError(pid, reason)); }
    public static IntPtr ExpectSingleError(uint pid, string reason) {
        var dialog = WaitError(pid, reason);
        Invoke(pid);
        Invoke(pid);
        var timer = System.Diagnostics.Stopwatch.StartNew();
        do {
            Thread.Sleep(50);
            RequireOnlyDialog(pid, dialog);
        } while (timer.ElapsedMilliseconds < 1000);
        return dialog;
    }
    static IntPtr WaitError(uint pid, string reason) {
        var timer = System.Diagnostics.Stopwatch.StartNew();
        var expected = Failure + reason;
        IntPtr dialog = IntPtr.Zero;
        while (timer.ElapsedMilliseconds < 10000 && dialog == IntPtr.Zero) {
            EnumWindows((window, _) => {
                if (!Owned(window, pid) || !IsWindowVisible(window)) return true;
                var text = new StringBuilder(512);
                GetClassName(window, text, text.Capacity);
                if (text.ToString() != "#32770") return true;
                GetWindowText(window, text, text.Capacity);
                if (text.ToString() != "mile201") return true;
                IntPtr child = IntPtr.Zero;
                while ((child = FindWindowEx(window, child, "Static", null)) != IntPtr.Zero) {
                    UIntPtr size;
                    text.Clear();
                    if (SendMessageTimeout(child, 0xD, (UIntPtr)512, text, 2, 500, out size) == IntPtr.Zero) continue;
                    var message = text.ToString().Replace("\r\n", "\n");
                    if (reason == null ? IsSpawnError(message) : message == expected) {
                        dialog = window;
                        return false;
                    }
                }
                return true;
            }, IntPtr.Zero);
            Thread.Sleep(50);
        }
        if (dialog == IntPtr.Zero || !Owned(dialog, pid))
            throw new Exception("Expected a visible native failure dialog: " + (reason ?? "ERROR_BAD_EXE_FORMAT"));
        return dialog;
    }
    public static void CloseError(uint pid, IntPtr dialog) {
        RequireOnlyDialog(pid, dialog);
        if (!Owned(dialog, pid) || !PostMessage(dialog, 0x10, UIntPtr.Zero, IntPtr.Zero))
            throw new Exception("Could not close the owned failure dialog.");
        var timer = System.Diagnostics.Stopwatch.StartNew();
        while (Owned(dialog, pid) && timer.ElapsedMilliseconds < 12000) Thread.Sleep(50);
        if (Owned(dialog, pid)) throw new Exception("Native failure dialog stayed open.");
    }
}
'@
    $folder = Join-Path $Sandbox 'Synthetic tool'
    New-Item -ItemType Directory -Path $folder | Out-Null
    $source = Join-Path $folder 'Fixture.cs'
    $program = Join-Path $folder 'Fixture.exe'
    @'
using System;
using System.IO;
using System.Runtime.InteropServices;
class LocalToolFixture {
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    static extern int MessageBox(IntPtr hwnd, string text, string title, uint flags);
    static int Main(string[] args) {
        string directory = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        if (args.Length != 0 || !String.Equals(Environment.CurrentDirectory, directory, StringComparison.OrdinalIgnoreCase))
            return 2;
        var process = System.Diagnostics.Process.GetCurrentProcess();
        using (var file = new FileStream("starting.txt", FileMode.CreateNew, FileAccess.Write))
        using (var writer = new StreamWriter(file)) writer.WriteLine(process.Id);
        File.Move("starting.txt", "started.txt");
        using (var timeout = new System.Threading.Timer(_ => Environment.Exit(3), null, 30000, -1))
            return MessageBox(IntPtr.Zero, "Synthetic data only", "mile201 test tool", 0) == 1 ? 0 : 4;
    }
}
'@ | Set-Content -LiteralPath $source -Encoding utf8NoBOM
    $compiler = Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    & $compiler /nologo /target:winexe "/out:$program" $source | Out-Host
    if ($LASTEXITCODE -ne 0) { throw 'Could not compile the local test tool.' }
    $roaming = [Environment]::GetFolderPath('ApplicationData')
    if (-not $roaming -or $roaming -ine $env:APPDATA) { throw 'Unexpected runner application data folder.' }
    return New-ToolConfiguration (Join-Path $roaming 'ai.ellmos.system-gui.desktop') $program
}

function New-ToolConfiguration([string]$Directory, [string]$Program) {
    if (Test-Path -LiteralPath $Directory) {
        $item = Get-Item -Force -LiteralPath $Directory
        if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            (Get-ChildItem -Force -LiteralPath $Directory)) { throw 'The runner app folder is not empty and isolated.' }
    } else {
        New-Item -ItemType Directory -Path $Directory | Out-Null
    }
    $path = Join-Path $Directory 'local-tool.json'
    $hash = (Get-FileHash -LiteralPath $Program -Algorithm SHA256).Hash
    $stream = [IO.File]::Open($path, 'CreateNew', 'ReadWrite', 'Read')
    $fixture = @{ Path = $path; Program = $Program; Hash = $hash; Stream = $stream; Bytes = $null }
    try { Set-ToolConfiguration $fixture @{ program = $Program } }
    catch { $stream.Dispose(); throw }
    return $fixture
}

function Set-ToolConfiguration($Fixture, $Value) {
    $data = [Text.Encoding]::UTF8.GetBytes(($Value | ConvertTo-Json -Compress))
    $Fixture.Stream.SetLength(0)
    $Fixture.Stream.Position = 0
    $Fixture.Stream.Write($data, 0, $data.Length)
    $Fixture.Stream.Flush($true)
    $Fixture.Bytes = $data
}

function Remove-ToolConfiguration($Fixture) {
    $Fixture.Stream.Dispose()
    $item = Get-Item -LiteralPath $Fixture.Path -Force
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-FileHash -LiteralPath $Fixture.Path -Algorithm SHA256).Hash -cne
        [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($Fixture.Bytes))) {
        throw 'Refusing to remove an unexpected local tool configuration.'
    }
    Remove-Item -LiteralPath $Fixture.Path
}

function Test-LocalTool($App, $Fixture) {
    $program = $Fixture.Program
    $started = Join-Path (Split-Path -Parent $program) 'started.txt'
    $missing = "$program.missing"
    if ((Test-Path -LiteralPath $started) -or (Test-Path -LiteralPath $missing)) { throw 'Unexpected tool fixture.' }
    foreach ($case in @(
        @{ Config = @{ program = $program; args = @() }; Reason = 'not an object with exactly one key' }
        @{ Config = @{ program = $missing }; Reason = 'program is not an existing file' }
    )) {
        Set-ToolConfiguration $Fixture $case.Config
        if ($App.HasExited) { throw 'The desktop closed before the tool probe.' }
        [NativeToolProof]::Invoke($App.Id)
        if ($case.Config.program -eq $missing) {
            # Keep the one refusal visible while starting a valid tool. The later
            # malformed executable must then produce a fresh, distinct error.
            $dialog = [NativeToolProof]::ExpectSingleError($App.Id, $case.Reason)
        } else {
            [NativeToolProof]::ExpectError($App.Id, $case.Reason)
        }
        if (Test-Path -LiteralPath $started) { throw 'A rejected tool configuration launched a program.' }
    }
    Set-ToolConfiguration $Fixture @{ program = $program }
    if ($App.HasExited -or (Get-FileHash -LiteralPath $program -Algorithm SHA256).Hash -cne $Fixture.Hash) {
        throw 'The test executable or desktop changed.'
    }
    [NativeToolProof]::Invoke($App.Id)
    $watch = [Diagnostics.Stopwatch]::StartNew()
    while (-not (Test-Path -LiteralPath $started) -and $watch.ElapsedMilliseconds -lt 10000) { Start-Sleep -Milliseconds 100 }
    $childId = [int](Get-Content -LiteralPath $started -Raw)
    $child = Get-Process -Id $childId
    try {
        # Get-Process attaches by id. Retain the native handle while the child is
        # alive or WaitForExit may succeed without an observable exit code.
        if ($child.Handle -eq [IntPtr]::Zero) { throw 'Could not retain the tool process handle.' }
        $record = Get-CimInstance Win32_Process -Filter "ProcessId=$childId"
        if ($App.HasExited -or $child.Path -ine $program -or $record.ParentProcessId -ne $App.Id) {
            throw 'Unexpected tool process or parent.'
        }
        while ($watch.ElapsedMilliseconds -lt 15000) {
            $child.Refresh()
            if ($child.HasExited) { throw 'Tool stopped before displaying a window.' }
            if ($child.MainWindowTitle -ceq 'mile201 test tool' -and [NativeToolProof]::IsWindowVisible($child.MainWindowHandle)) { break }
            Start-Sleep -Milliseconds 100
        }
        if ($child.MainWindowTitle -cne 'mile201 test tool' -or -not [NativeToolProof]::IsWindowVisible($child.MainWindowHandle)) {
            throw 'Local tool did not display its own visible window.'
        }
        if (-not $child.CloseMainWindow()) { throw 'Could not close the local tool window.' }
        if (-not $child.WaitForExit(5000)) { throw 'Local tool did not exit after closing its window.' }
        $code = $child.ExitCode
        if ($null -eq $code -or $code -ne 0) { throw "Unexpected local tool exit code [$code]." }
    } finally { $child.Dispose() }
    if ($App.HasExited) { throw 'The desktop closed while a tool error was open.' }
    [NativeToolProof]::CloseError($App.Id, $dialog)
    # Keep both synthetic inputs in the disposable tool folder. Only the marker
    # written relative to the child's working directory counts as batch evidence.
    $folder = Split-Path -Parent $program
    if ($folder -match '[%!]') { throw 'Batch fixture path contains expansion characters.' }
    $nonce = [guid]::NewGuid().ToString('N')
    $marker = Join-Path $folder "$nonce.ok"
    $batch = @(
        '@echo off'
        'if not "%~1"=="" exit /b 2'
        ">$nonce.tmp echo $nonce"
        "ren $nonce.tmp $nonce.ok"
    ) -join "`r`n"
    foreach ($extension in 'exe','bat') {
        $path = Join-Path $folder "$nonce.$extension"
        # A zero-byte file passes the existing-file check but CreateProcess rejects it with error 193.
        $content = if ($extension -eq 'exe') { '' } else { $batch + "`r`n" }
        $bytes = [Text.Encoding]::ASCII.GetBytes($content)
        $stream = [IO.File]::Open($path, 'CreateNew', 'Write', 'None')
        try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
        $guard = [IO.File]::Open($path, 'Open', 'Read', 'Read')
        try {
            $hash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes))
            if ($App.HasExited -or (Get-Item -LiteralPath $path).Attributes -band [IO.FileAttributes]::ReparsePoint -or
                (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -cne $hash -or
                (Test-Path -LiteralPath $marker) -or (Test-Path -LiteralPath (Join-Path $folder "$nonce.tmp"))) {
                throw 'Unexpected native launch fixture.'
            }
            Set-ToolConfiguration $Fixture @{ program = $path }
            [NativeToolProof]::Invoke($App.Id)
            if ($extension -eq 'exe') {
                [NativeToolProof]::ExpectSpawnError($App.Id)
                continue
            }
            $watch.Restart()
            while (-not (Test-Path -LiteralPath $marker) -and $watch.ElapsedMilliseconds -lt 10000) {
                Start-Sleep -Milliseconds 100
            }
            if ($App.HasExited -or -not (Test-Path -LiteralPath $marker -PathType Leaf) -or
                (Get-Item -LiteralPath $marker).Attributes -band [IO.FileAttributes]::ReparsePoint -or
                [IO.File]::ReadAllText($marker) -cne "$nonce`r`n") {
                throw 'Unexpected batch marker or working directory.'
            }
        } finally { $guard.Dispose() }
    }
    return [ordered]@{ test_program_sha256 = $Fixture.Hash; unsupported_arguments_rejected = $true
        batch_marker_verified = $true; spawn_failure_dialog = $true; single_failure_dialog = $true
        missing_program_rejected = $true; visible_child_window = $true; no_arguments = $true; working_directory_verified = $true }
}

function Invoke-Nsis($Program, $Arguments) {
    $process = Start-Process -FilePath $Program -ArgumentList $Arguments -WindowStyle Hidden -PassThru
    try {
        if (-not $process.WaitForExit(180000)) {
            $process.Kill()
            throw "Timed out running $Program"
        }
        if ($process.ExitCode -ne 0) {
            throw "$Program exited with code $($process.ExitCode)"
        }
    } finally {
        $process.Dispose()
    }
}

function Read-Registration($Key, $InstallDir) {
    $registration = Get-ItemProperty -LiteralPath $Key
    if ($registration.InstallLocation.Trim('"') -ine $InstallDir -or
        $registration.UninstallString.Trim('"') -ine (Join-Path $InstallDir 'uninstall.exe')) {
        throw 'The registered install location or uninstaller is incorrect.'
    }
    return $registration
}

function Uninstall-Nsis($InstallDir, $RegistrationKey, $UninstallCopy) {
    # Run from outside the install directory so NSIS can remove the original.
    Copy-Item -LiteralPath (Join-Path $InstallDir 'uninstall.exe') -Destination $UninstallCopy
    Invoke-Nsis $UninstallCopy "/S _?=$InstallDir"
    if ((Test-Path -LiteralPath $InstallDir) -or (Test-Path -LiteralPath $RegistrationKey)) {
        throw 'The installation directory or per-user registration remained after uninstall.'
    }
    Remove-Item -LiteralPath $UninstallCopy
}

function Wait-NativeWindow($Process) {
    if (-not $Process.WaitForInputIdle(20000) -or $Process.HasExited) {
        throw 'The updater test application did not reach its Windows message loop.'
    }
    $deadline = [Diagnostics.Stopwatch]::StartNew()
    do {
        $Process.Refresh()
        if ($Process.HasExited) { throw 'The updater test application stopped before showing its window.' }
        if ($Process.MainWindowHandle -ne [IntPtr]::Zero) { return $Process.Id }
        Start-Sleep -Milliseconds 250
    } while ($deadline.ElapsedMilliseconds -lt 20000)
    throw 'The updater test application did not show its window.'
}

function Stop-TestApplication($Process) {
    try {
        if (-not $Process.HasExited) {
            $Process.Kill()
            if (-not $Process.WaitForExit(10000)) { throw 'The updater test application did not stop.' }
        }
    } finally {
        $Process.Dispose()
    }
}

function Wait-RestartedProcess($Executable, $RequestedAfter) {
    $name = [IO.Path]::GetFileNameWithoutExtension($Executable)
    $deadline = [Diagnostics.Stopwatch]::StartNew()
    do {
        $instances = @(Get-Process -Name $name -ErrorAction SilentlyContinue | Where-Object {
            $_.Path -ieq $Executable -and -not $_.HasExited -and $_.StartTime -ge $RequestedAfter
        })
        if ($instances.Count -gt 1) { throw 'Multiple processes restarted from the update location.' }
        if ($instances.Count -eq 1) { return $instances[0] }
        Start-Sleep -Milliseconds 250
    } while ($deadline.ElapsedMilliseconds -lt 45000)
    throw 'The NSIS updater did not restart the installed application.'
}

function Confirm-RestoredWebView([int]$Port, [int]$RemainingMs) {
    if ($RemainingMs -le 0) { throw 'No time left to verify the reset form.' }
    $node = Get-Command node.exe -CommandType Application | Select-Object -First 1
    $start = [Diagnostics.ProcessStartInfo]::new($node.Source)
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.ArgumentList.Add((Join-Path $PSScriptRoot 'check-windows-webview.mjs'))
    $start.ArgumentList.Add([string]$Port)
    $start.ArgumentList.Add('--restored')
    $probe = [Diagnostics.Process]::Start($start)
    try {
        if (-not $probe.WaitForExit($RemainingMs)) {
            if (-not $probe.HasExited) { $probe.Kill() }
            if (-not $probe.WaitForExit(1000)) { throw 'The failed WebView2 restore probe did not stop.' }
            throw 'Timed out waiting for the bundled connection form to reset.'
        }
        if ($probe.ExitCode -ne 0) { throw "WebView2 restore probe failed (exit $($probe.ExitCode))." }
    } finally {
        $probe.Dispose()
    }
}

function Close-TestDesktop($Process, $Mode, $Port) {
    # WM_CLOSE first returns to the connection document. Its HWND can be visible
    # while the old page is still connected and Tauri is reloading the form.
    $Process.Refresh()
    $first = $Process.MainWindowHandle
    if ($first -eq [IntPtr]::Zero -or -not $Process.CloseMainWindow()) {
        throw "[$Mode] Could not request backend window close."
    }
    $deadline = [Diagnostics.Stopwatch]::StartNew()
    $verified = [IntPtr]::Zero
    $changes = 0
    $refused = 0
    $requested = $false
    $missing = 0
    $previous = 0
    while ($deadline.ElapsedMilliseconds -lt 10000) {
        $Process.Refresh()
        if ($Process.HasExited) { throw "[$Mode] App stopped before connection close (exit $($Process.ExitCode))." }
        $active = $Process.MainWindowHandle
        if ($verified -ne [IntPtr]::Zero -and $active -ne $verified) {
            $changes++
            $verified = [IntPtr]::Zero
        }
        if ($active -eq [IntPtr]::Zero -or $active -eq $first) {
            if ($active -eq $first) { $previous++ } else { $missing++ }
            $verified = [IntPtr]::Zero
            Start-Sleep -Milliseconds 100
            continue
        }
        if ($verified -ne $active) {
            try { Confirm-RestoredWebView $Port (10000 - $deadline.ElapsedMilliseconds) }
            catch {
                if ($Process.HasExited) { throw "[$Mode] App stopped before the form was ready (exit $($Process.ExitCode))." }
                throw "[$Mode] Connection restore failed. $($_.Exception.Message)"
            }
            $verified = $active
            $Process.Refresh()
            if ($Process.HasExited) { throw "[$Mode] App stopped before connection close (exit $($Process.ExitCode))." }
            if ($Process.MainWindowHandle -ne $verified) {
                $changes++
                $verified = [IntPtr]::Zero
                continue
            }
        }
        if ($deadline.ElapsedMilliseconds -ge 10000) { break }
        if ($Process.CloseMainWindow()) {
            $requested = $true
            break
        }
        $refused++
        Start-Sleep -Milliseconds 100
    }
    if (-not $requested) {
        throw "[$Mode] Timed out closing the verified connection window (missing=$missing, previous=$previous, changed=$changes, refused=$refused)."
    }
    if (-not $Process.WaitForExit(10000)) { throw "[$Mode] Timed out waiting for desktop exit after connection close." }
    if ($Process.ExitCode -ne 0) { throw "[$Mode] Desktop stopped abnormally (exit $($Process.ExitCode))." }
    return [ordered]@{
        connection_restored_after_backend_close = $true
        exit_code = $Process.ExitCode
        handle_changes = $changes
        refused_close_requests = $refused
        missing_handle_polls = $missing
        previous_handle_polls = $previous
    }
}

function Test-SignedNsisUpdate($Installer, $InstallerHash, $PayloadHash, $Version, $RegistrationKey, $ProfileSamples) {
    $baselineVersion = '0.2.39'
    if ((Test-Path -LiteralPath $RegistrationKey) -or
        $Version -cnotmatch '^\d+\.\d+\.\d+$' -or [version]$Version -le [version]$baselineVersion) {
        throw "Expected a clean registration and an update candidate newer than $baselineVersion."
    }
    $fixture = Join-Path $env:RUNNER_TEMP ('ocean-signed-nsis-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $fixture | Out-Null
    $baselineConfig = Join-Path $fixture 'baseline.json'
    @{ version = $baselineVersion } | ConvertTo-Json | Set-Content -LiteralPath $baselineConfig -Encoding utf8NoBOM
    # Keep the product identity and install a versioned baseline distinct from the renamed BACH package.
    $cli = Join-Path $root '.github/desktop-toolchain/node_modules/@tauri-apps/cli/tauri.js'
    & node $cli build --ci --no-sign --bundles nsis --config $baselineConfig -- --locked | Out-Host
    if ($LASTEXITCODE) { throw "Building the NSIS baseline failed (exit $LASTEXITCODE)." }
    $bundles = Join-Path $root 'src-tauri/target/release/bundle/nsis'
    $baseline = Join-Path $bundles "mile201_${baselineVersion}_x64-setup.exe"
    $baselineHash = (Get-FileHash -LiteralPath $baseline -Algorithm SHA256).Hash.ToLowerInvariant()

    $directory = Join-Path $fixture 'installed app'
    $executable = Join-Path $directory $binaryName
    $uninstaller = Join-Path $fixture 'uninstall.exe'
    Invoke-Nsis $baseline "/S /D=$directory"
    $restarted = $null
    try {
        $oldHash = (Get-FileHash -LiteralPath $executable -Algorithm SHA256).Hash.ToLowerInvariant()
        if ((Read-Registration $RegistrationKey $directory).DisplayVersion -cne $baselineVersion -or
            $oldHash -ceq $PayloadHash) { throw 'The NSIS update baseline was not installed.' }
        $previous = Start-Process -FilePath $executable -WorkingDirectory $directory -WindowStyle Normal -PassThru
        try { $before = Wait-NativeWindow $previous }
        finally { Stop-TestApplication $previous }

        $updateRequested = Get-Date
        $opensslPath = $env:PATH
        try {
            if (-not (Get-Command openssl.exe -ErrorAction SilentlyContinue)) {
                $gitRoot = Split-Path -Parent (Split-Path -Parent (Get-Command git.exe).Source)
                $opensslBin = Join-Path $gitRoot 'usr/bin'
                if (-not (Test-Path -LiteralPath (Join-Path $opensslBin 'openssl.exe') -PathType Leaf)) {
                    throw 'OpenSSL is missing on the disposable Windows runner.'
                }
                $env:PATH = "$opensslBin;$opensslPath"
            }
            $proof = python -B (Join-Path $PSScriptRoot 'desktop_update_fixture.py') $Installer $fixture $Version
            if ($LASTEXITCODE) { throw "Native signed NSIS updater check failed (exit $LASTEXITCODE)." }
        } finally {
            $env:PATH = $opensslPath
        }
        $proof = $proof | ConvertFrom-Json -AsHashtable
        if ($proof.package_sha256 -cne $InstallerHash -or $proof.tampered_payload_rejected -ne $true -or
            $proof.incorrect_version_rejected -ne $true) { throw 'Unexpected signature check receipt.' }

        # The native updater launches NSIS asynchronously before it exits.
        $handoff = @(Get-ChildItem -LiteralPath (Join-Path $fixture 'temp') -Recurse -File -Filter '*-installer.exe')
        if ($handoff.Count -ne 1 -or
            (Get-FileHash -LiteralPath $handoff[0].FullName -Algorithm SHA256).Hash.ToLowerInvariant() -cne $InstallerHash) {
            throw 'The native updater did not hand off the signed NSIS bytes.'
        }
        $installerProcess = Get-CimInstance Win32_Process -Filter "Name='$($handoff[0].Name)'" |
            Where-Object { $_.ExecutablePath -ieq $handoff[0].FullName } | Select-Object -First 1
        if ($installerProcess) {
            $pending = Get-Process -Id $installerProcess.ProcessId -ErrorAction SilentlyContinue
            if ($pending -and -not $pending.WaitForExit(90000)) {
                $pending.Refresh()
                throw "The signed NSIS installer did not finish. Window: $($pending.MainWindowTitle)"
            }
        }
        $restarted = Wait-RestartedProcess $executable $updateRequested
        if ((Read-Registration $RegistrationKey $directory).DisplayVersion -cne $Version -or
            (Get-FileHash -LiteralPath $executable -Algorithm SHA256).Hash.ToLowerInvariant() -cne $PayloadHash) {
            throw 'NSIS did not install the signed update at the original location.'
        }
        $after = Wait-NativeWindow $restarted
        foreach ($sample in $ProfileSamples) {
            if ((Get-FileHash -LiteralPath $sample.File -Algorithm SHA256).Hash -cne $sample.Hash) {
                throw 'A profile sample changed during the signed NSIS update.'
            }
        }
    } finally {
        try { if ($restarted) { Stop-TestApplication $restarted } }
        finally { Uninstall-Nsis $directory $RegistrationKey $uninstaller }
    }
    return [ordered]@{
        baseline_version = $baselineVersion
        baseline_installer_sha256 = $baselineHash
        baseline_binary_sha256 = $oldHash
        previous_window_visible = $true
        updated_window_visible = $true
        automatic_restart = $true
        previous_process_id = $before
        restarted_process_id = $after
        installed_binary_sha256 = $PayloadHash
        signed_installer_sha256 = $proof.package_sha256
        tampered_payload_rejected = $proof.tampered_payload_rejected
        incorrect_version_rejected = $proof.incorrect_version_rejected
        roaming_and_local_data_samples_preserved = $true
        installed_files_and_registration_removed = $true
    }
}

$root = Split-Path -Parent $PSScriptRoot
$package = Join-Path $root 'desktop-package'
$receipt = Get-Content -LiteralPath (Join-Path $package 'desktop-artifact.json') -Raw | ConvertFrom-Json -AsHashtable
$config = Get-Content -LiteralPath (Join-Path $root 'src-tauri/tauri.conf.json') -Raw | ConvertFrom-Json
$binaryName = 'ellmos-system-gui-desktop.exe'
$installerName = $receipt.bundles.nsis.file
if ($receipt.source.repository -cne $env:GITHUB_REPOSITORY -or
    $receipt.source.commit -cne $env:DESKTOP_SOURCE_COMMIT -or $receipt.build.os -cne 'Windows' -or
    $receipt.build.run_id -ne [long]$env:GITHUB_RUN_ID -or
    $installerName -notmatch '^bundles/[^/\\]+-setup\.exe$') {
    throw 'Unexpected Windows desktop artifact receipt.'
}

$installer = Join-Path $package $installerName
$installerHash = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
if ($installerHash -cne $receipt.files[$installerName].sha256) {
    throw 'The installer does not match the build receipt.'
}
$regPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$($config.productName)"
if (Test-Path -LiteralPath $regPath) {
    throw 'The CI runner already has this product installed.'
}

$sandbox = Join-Path $env:RUNNER_TEMP ('openocean-installer-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $sandbox | Out-Null
$installDir = Join-Path $sandbox 'installed app'
$installed = Join-Path $installDir $binaryName

# Use the executable packaged by NSIS as the reference for the installed bytes.
$payloadDir = Join-Path $sandbox 'payload'
$sevenZip = Join-Path $env:ProgramFiles '7-Zip/7z.exe'
& $sevenZip e -y "-o$payloadDir" $installer $binaryName -r
if ($LASTEXITCODE -ne 0) {
    throw "Could not extract the NSIS application payload (exit $LASTEXITCODE)."
}
$payload = Join-Path $payloadDir $binaryName
$payloadHash = (Get-FileHash -LiteralPath $payload -Algorithm SHA256).Hash.ToLowerInvariant()

$legacy = $null
if ($env:LEGACY_RUN) {
    $legacyPackage = Join-Path $env:RUNNER_TEMP 'legacy-desktop'
    $legacyReceipt = Get-Content -LiteralPath (Join-Path $legacyPackage 'desktop-artifact.json') -Raw | ConvertFrom-Json -AsHashtable
    $legacyInstaller = $legacyReceipt.bundles.nsis.file
    if ($legacyReceipt.source.repository -cne $env:GITHUB_REPOSITORY -or
        $legacyReceipt.source.commit -cne $env:LEGACY_COMMIT -or
        $legacyReceipt.build.run_id -ne [long]$env:LEGACY_RUN -or $legacyReceipt.build.os -cne 'Windows' -or
        $legacyInstaller -cnotmatch '^bundles/BACH Ocean_(\d+\.\d+\.\d+)_x64-setup\.exe$') {
        throw 'Unexpected legacy desktop build receipt.'
    }
    $legacyVersion = $Matches[1]
    $legacySetup = Join-Path $legacyPackage $legacyInstaller
    $legacyHash = (Get-FileHash -LiteralPath $legacySetup -Algorithm SHA256).Hash.ToLowerInvariant()
    if ([version]$legacyVersion -ge [version]$config.version -or
        $legacyHash -cne $env:LEGACY_INSTALLER_SHA256 -or $legacyHash -cne $legacyReceipt.files[$legacyInstaller].sha256) {
        throw 'The legacy installer version or checksum does not match the requested baseline.'
    }
    $legacyKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\BACH Ocean'
    $legacyDir = Join-Path $sandbox 'legacy app'
    if (Test-Path -LiteralPath $legacyKey) {
        throw 'The Windows runner already has the legacy product installed.'
    }
    Invoke-Nsis $legacySetup "/S /D=$legacyDir"
    if ((Read-Registration $legacyKey $legacyDir).DisplayVersion -cne $legacyVersion) {
        throw 'The legacy installer registered the wrong version.'
    }
    $legacyBinary = Join-Path $legacyDir $binaryName
    $legacyBinaryHash = (Get-FileHash -LiteralPath $legacyBinary -Algorithm SHA256).Hash.ToLowerInvariant()
    # Cover both data directories addressed by the legacy uninstaller.
    $profileSamples = foreach ($parent in @($env:APPDATA, $env:LOCALAPPDATA)) {
        $profileDir = Join-Path $parent $config.identifier
        New-Item -ItemType Directory -Path $profileDir -Force | Out-Null
        $sample = Join-Path $profileDir ("preservation-" + [Guid]::NewGuid().ToString('N') + '.txt')
        Set-Content -LiteralPath $sample -Value ([Guid]::NewGuid().ToString('N')) -Encoding utf8
        [pscustomobject]@{ File = $sample; Hash = (Get-FileHash -LiteralPath $sample -Algorithm SHA256).Hash }
    }
    $legacy = [ordered]@{
        source = $legacyReceipt.source
        run_id = $legacyReceipt.build.run_id
        version = $legacyVersion
        installer_sha256 = $legacyHash
    }
}

# NSIS consumes the final directory argument verbatim, including spaces.
Invoke-Nsis $installer "/S /D=$installDir"
if ((Read-Registration $regPath $installDir).DisplayVersion -cne $config.version) {
    throw 'The installed version is incorrect.'
}
$installedHash = (Get-FileHash -LiteralPath $installed -Algorithm SHA256).Hash.ToLowerInvariant()
if ($installedHash -cne $payloadHash) {
    throw 'The installed executable does not match the verified NSIS payload.'
}

$uninstallCopy = Join-Path $sandbox 'uninstall.exe'
$testPolicyKey = 'SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
$testPolicy = $null
$ownsTestPolicy = $false
$toolFixture = $null
$toolProof = $null
try {
    # Manual migration runs already contain intentional profile samples.
    if ($null -eq $legacy) {
        if ($config.identifier -cne 'ai.ellmos.system-gui.desktop') { throw 'Unexpected app ID.' }
        $toolFixture = Initialize-ToolProbe $sandbox
    }
    # Elevated WebView2 hosts ignore debug arguments from the environment.
    $testPolicy = [Microsoft.Win32.Registry]::LocalMachine.CreateSubKey($testPolicyKey)
    if ($testPolicy.GetValueNames() -contains $binaryName) {
        throw 'The Windows runner already has a WebView2 policy for this executable.'
    }
    $ownsTestPolicy = $true
    $bachPages = $null
    $windowClose = [ordered]@{}
    $modes = @('fixture')
    if ($env:BACH_SMOKE_ARCHIVE) { $modes += 'bach' }
    foreach ($mode in $modes) {
        $webviewProfile = Join-Path $sandbox "webview-profile-$mode"
        $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
        $listener.Start()
        try { $webviewPort = $listener.LocalEndpoint.Port }
        finally { $listener.Stop() }
        $testPolicy.SetValue($binaryName, "--remote-debugging-address=127.0.0.1 --remote-debugging-port=$webviewPort")
        $app = Start-Process -FilePath $installed -WorkingDirectory $installDir -WindowStyle Hidden -PassThru -Environment @{
            WEBVIEW2_USER_DATA_FOLDER = $webviewProfile
        }
        try {
            if (-not $app.WaitForInputIdle(20000) -or $app.HasExited) {
                throw 'The installed executable did not reach an idle Windows message loop.'
            }
            $runtimeDeadline = [Diagnostics.Stopwatch]::StartNew()
            do {
                if ($app.HasExited) {
                    throw "The installed app exited before WebView2 started (exit $($app.ExitCode))."
                }
                $runtime = Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe' AND ParentProcessId=$($app.Id)" |
                    Where-Object { $_.CommandLine -and $_.CommandLine.Contains($webviewProfile, [StringComparison]::OrdinalIgnoreCase) } |
                    Select-Object -First 1
                if ($runtime -and (Test-Path -LiteralPath $webviewProfile -PathType Container)) { break }
                Start-Sleep -Milliseconds 250
            } while ($runtimeDeadline.ElapsedMilliseconds -lt 20000)
            if (-not $runtime -or -not (Test-Path -LiteralPath $webviewProfile -PathType Container) -or $app.HasExited) {
                throw 'The installed app did not start WebView2 with its isolated test profile.'
            }
            if (-not $runtime.CommandLine.Contains("--remote-debugging-port=$webviewPort")) {
                throw 'WebView2 did not apply the executable-specific debug policy.'
            }
            if ($mode -eq 'fixture' -and $null -eq $legacy) {
                try { $toolProof = Test-LocalTool $app $toolFixture }
                finally {
                    $ownedTool = $toolFixture
                    $toolFixture = $null
                    Remove-ToolConfiguration $ownedTool
                }
            }
            if ($mode -eq 'bach') {
                $output = Join-Path $package 'bach-native-smoke'
                & python (Join-Path $PSScriptRoot 'check-bach-backend.py') '.ci-bach' $env:BACH_SMOKE_ARCHIVE $output `
                    --native --webview2-port $webviewPort | Out-Host
                if ($LASTEXITCODE -ne 0) { throw "The BACH WebView2 integration failed (exit $LASTEXITCODE)." }
                $bachPages = Get-Content -LiteralPath (Join-Path $output 'result.json') -Raw | ConvertFrom-Json -AsHashtable
                if ($bachPages.bach_installer_verified -ne $true -or
                    $bachPages.native_webview.desktop_source_commit -cne $env:DESKTOP_SOURCE_COMMIT -or
                    $bachPages.native_webview.renderer -cne 'WebView2' -or
                    $bachPages.native_webview.device_session_verified -ne $true) {
                    throw 'The BACH WebView2 test did not return its expected receipt.'
                }
            } else {
                $probe = node (Join-Path $PSScriptRoot 'check-windows-webview.mjs') $webviewPort
                if ($LASTEXITCODE -ne 0) { throw "The WebView2 connection test failed (exit $LASTEXITCODE)." }
                $connection = $probe | ConvertFrom-Json -AsHashtable
                if ($connection.schema -cne 'ellmos-system-gui.windows-webview-check.v1' -or
                    $connection.loopback_opt_in_enforced -ne $true -or $connection.fixture_opened -ne $true -or
                    $connection.authentication_required -ne $true) {
                    throw 'The WebView2 connection test did not return its expected receipt.'
                }
                $pages = $connection.native_pages
                if ($pages.source_commit -cne $env:DESKTOP_SOURCE_COMMIT -or $pages.routes.Count -ne 3 -or
                    $pages.web_build_page_count -ne $pages.page_contract_count -or $pages.uncaught_javascript_errors -ne 0) {
                    throw 'The native page smoke did not return its expected receipt.'
                }
            }
            $windowClose[$mode] = Close-TestDesktop $app $mode $webviewPort
        } finally {
            if (-not $app.HasExited) {
                $app.Kill()
                if (-not $app.WaitForExit(10000)) {
                    throw 'The application process did not stop after termination.'
                }
            }
            $app.Dispose()
        }
    }
    if ($null -ne $legacy) {
        if ((Get-FileHash -LiteralPath $legacyBinary -Algorithm SHA256).Hash.ToLowerInvariant() -cne $legacyBinaryHash -or
            (Read-Registration $legacyKey $legacyDir).DisplayVersion -cne $legacyVersion) {
            throw 'The old product was changed before the replacement was started.'
        }
        Uninstall-Nsis $legacyDir $legacyKey $uninstallCopy
        if ((Read-Registration $regPath $installDir).DisplayVersion -cne $config.version -or
            (Get-FileHash -LiteralPath $installed -Algorithm SHA256).Hash.ToLowerInvariant() -cne $installedHash) {
            throw 'Removing the legacy product changed the replacement installation.'
        }
    }
} finally {
    try {
        try { if ($toolFixture) { Remove-ToolConfiguration $toolFixture } }
        finally { if ($ownsTestPolicy) { $testPolicy.DeleteValue($binaryName) } }
    } finally {
        if ($testPolicy) { $testPolicy.Dispose() }
        Uninstall-Nsis $installDir $regPath $uninstallCopy
    }
}
if ($null -ne $legacy) {
    Invoke-Nsis $legacySetup "/S /D=$legacyDir"
    if ((Read-Registration $legacyKey $legacyDir).DisplayVersion -cne $legacyVersion -or
        (Get-FileHash -LiteralPath $legacyBinary -Algorithm SHA256).Hash.ToLowerInvariant() -cne $legacyBinaryHash) {
        throw 'The previous installer did not restore the verified legacy installation.'
    }
    Uninstall-Nsis $legacyDir $legacyKey $uninstallCopy
    foreach ($sample in $profileSamples) {
        if ((Get-FileHash -LiteralPath $sample.File -Algorithm SHA256).Hash -cne $sample.Hash) {
            throw 'A profile sample changed during the migration or rollback.'
        }
    }
    $legacy['coexistence_until_replacement_started'] = $true
    $legacy['old_installation_removed'] = $true
    $legacy['rollback_installer_restored_previous_version'] = $true
    $legacy['roaming_and_local_data_samples_preserved'] = $true
}

if ($null -eq $legacy -and $toolProof.visible_child_window -ne $true) {
    throw 'Missing local tool window evidence.'
}
if ($null -eq $legacy -and ($toolProof.batch_marker_verified -ne $true -or $toolProof.spawn_failure_dialog -ne $true -or
    $toolProof.single_failure_dialog -ne $true)) {
    throw 'Missing batch launch or native failure evidence.'
}
$evidence = [ordered]@{
    schema = 'ellmos-system-gui.windows-installer-check.v1'
    environment = 'github-hosted-windows'
    source = $receipt.source
    run_id = $receipt.build.run_id
    run_attempt = $receipt.build.run_attempt
    version = $config.version
    installer_sha256 = $installerHash
    installer_payload_sha256 = $payloadHash
    installed_binary_sha256 = $installedHash
    per_user_registration_verified = $true
    windows_message_loop_idle = $true
    native_local_tool = $toolProof
    installed_webview = [ordered]@{
        runtime_child_started = $true
        isolated_profile_created = $true
        clean_window_exit = $true
        window_close = $windowClose
        connection = $connection
        bach_native_pages = $bachPages
    }
    installed_files_and_registration_removed = $true
}
if ($null -ne $legacy) {
    $evidence['legacy_migration'] = $legacy
    $evidence['signed_nsis_update'] = Test-SignedNsisUpdate $installer $installerHash $payloadHash `
        $config.version $regPath $profileSamples
}
$evidence | ConvertTo-Json -Depth 9 | Set-Content -LiteralPath (Join-Path $package 'windows-installer-check.json') -Encoding utf8
Write-Output "Installed, launched and uninstalled Windows desktop version $($config.version)."
