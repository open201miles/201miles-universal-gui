use std::io::{self, BufRead, Read};
use std::sync::mpsc::{Receiver, RecvTimeoutError, SyncSender};
use std::time::{Duration, Instant};

use serde::Deserialize;
use tauri::Url;

const READY_SCHEMA: &str = "ellmos.ocean-desktop-runtime.v1";
const READY_LIMIT: u64 = 4096;
// On a slow computer the runtime may take 120 seconds to check its packages and another 120 to become healthy.
pub const START_TIMEOUT: Duration = Duration::from_secs(300);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Ready {
    schema: String,
    status: String,
    #[serde(default)]
    origin: String,
    #[serde(default)]
    device_token: Option<String>,
    /// Why the runtime could not start, in words for the person using the app.
    #[serde(default)]
    reason: Option<String>,
}

/// The runtime's address and, when it could sign this app in, the token for the app's own window.
pub type Opened = (Url, Option<String>);

fn is_device_token(token: &str) -> bool {
    token.strip_prefix("m201d_").is_some_and(|secret| secret.len() == 43
        && secret.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_'))
}

/// Signs the window in before its page loads. Only once per window, so signing out in the page lasts until the next
/// start. WebView2 also runs such a script in frames and at other addresses, so the script checks both itself.
pub fn sign_in_script(origin: &str, token: &str) -> String {
    format!("if (window === window.top && location.origin === '{origin}' && !sessionStorage.getItem('mile201_signed_in')) {{ \
        localStorage.setItem('bach_device_token', '{token}'); sessionStorage.setItem('mile201_signed_in', '1'); }}")
}

fn read_ready(reader: &mut impl BufRead) -> Result<Opened, String> {
    let invalid = || "Die mitgelieferte Laufzeit hat keinen gültigen Bereitschaftsbeleg geliefert.".to_string();
    let mut line = Vec::new();
    reader.take(READY_LIMIT + 1).read_until(b'\n', &mut line)
        .map_err(|_| "Die Bereitschaftsmeldung konnte nicht gelesen werden.".to_string())?;
    if line.is_empty() {
        return Err("mile201 konnte nicht gestartet werden. Versuche es noch einmal.".into());
    }
    if line.len() as u64 > READY_LIMIT || !line.ends_with(b"\n") {
        return Err(invalid());
    }
    let ready: Ready = serde_json::from_slice(&line).map_err(|_| invalid())?;
    if ready.schema == READY_SCHEMA && ready.status == "failed" {
        return Err(ready.reason.filter(|reason| !reason.is_empty()).unwrap_or_else(invalid));
    }
    if ready.schema != READY_SCHEMA || ready.status != "ready"
        || ready.device_token.as_deref().is_some_and(|token| !is_device_token(token))
    {
        return Err(invalid());
    }
    let url = Url::parse(&ready.origin).map_err(|_| invalid())?;
    if url.scheme() != "http"
        || url.host_str() != Some("127.0.0.1")
        || !url.port().is_some_and(|port| port != 0)
        || url.origin().ascii_serialization() != ready.origin
    {
        return Err("Die mitgelieferte Laufzeit hat keine gültige lokale HTTP-Adresse gemeldet.".into());
    }
    Ok((url, ready.device_token))
}

/// Report the first line, then follow the output to its end: that is when the runtime has stopped.
fn follow(mut reader: impl BufRead, sender: SyncSender<Result<Opened, String>>, ended: impl FnOnce()) {
    let ready = read_ready(&mut reader);
    let started = ready.is_ok();
    let _ = sender.send(ready);
    // Also keeps the child from blocking if it writes again after READY.
    let _ = io::copy(&mut reader, &mut io::sink());
    if started {
        ended();
    }
}

pub fn wait_until_ready(
    receiver: Receiver<Result<Opened, String>>,
    timeout: Duration,
    still_current: impl Fn() -> bool,
) -> Result<Opened, String> {
    let deadline = Instant::now() + timeout;
    loop {
        if !still_current() {
            return Err("Der Start wurde abgebrochen.".into());
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err("Die mitgelieferte Laufzeit hat das Startzeitlimit überschritten.".into());
        }
        match receiver.recv_timeout(remaining.min(Duration::from_millis(200))) {
            Ok(result) => return result,
            Err(RecvTimeoutError::Timeout) => continue,
            Err(RecvTimeoutError::Disconnected) => {
                return Err("Die mitgelieferte Laufzeit wurde vor dem Start beendet.".into());
            }
        }
    }
}

#[cfg(all(windows, feature = "windows-integrated-runtime"))]
mod windows_runtime {
    use super::*;
    use std::ffi::OsString;
    use std::fs;
    use std::io::{BufReader, Write};
    use std::os::windows::ffi::OsStringExt;
    use std::os::windows::fs::MetadataExt;
    use std::os::windows::process::CommandExt;
    use std::path::{Path, PathBuf};
    use std::process::{Child, ChildStdin, Command, Stdio};
    use std::sync::{mpsc, Mutex};
    use std::thread;

    const ERROR_INSUFFICIENT_BUFFER: i32 = 122;
    const APPMODEL_ERROR_NO_PACKAGE: i32 = 15700;
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const DEVICE_CODE_REQUEST: &[u8] = b"P";

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentPackagePath(path_length: *mut u32, path: *mut u16) -> i32;
        fn GetCurrentPackageFamilyName(name_length: *mut u32, name: *mut u16) -> i32;
    }

    fn package_value(query: unsafe extern "system" fn(*mut u32, *mut u16) -> i32) -> Result<OsString, String> {
        let unavailable = || "Die Identität des installierten Windows-App-Pakets konnte nicht geprüft werden.".to_string();
        let mut length = 0;
        // Windows reports the required UTF-16 capacity when the buffer is null.
        let status = unsafe { query(&mut length, std::ptr::null_mut()) };
        if status == APPMODEL_ERROR_NO_PACKAGE {
            return Err("Die mitgelieferte Laufzeit benötigt das installierte Windows-App-Paket.".into());
        }
        if status != ERROR_INSUFFICIENT_BUFFER || !(2..=32768).contains(&length) {
            return Err(unavailable());
        }
        let mut buffer = vec![0; length as usize];
        // The allocation matches the size passed to Windows, in UTF-16 code units.
        let status = unsafe { query(&mut length, buffer.as_mut_ptr()) };
        if status != 0 {
            return Err(unavailable());
        }
        let used = buffer.iter().position(|&unit| unit == 0).filter(|&end| end > 0).ok_or_else(unavailable)?;
        Ok(OsString::from_wide(&buffer[..used]))
    }

    fn package_root() -> Result<PathBuf, String> {
        let root = PathBuf::from(package_value(GetCurrentPackagePath)?);
        if !root.is_absolute() {
            return Err("Der Ordner des installierten Windows-App-Pakets ist nicht verfügbar.".into());
        }
        Ok(root)
    }

    /// The package's own data folder. Windows redirects new files elsewhere under AppData\Local to a private copy,
    /// and the runtime refuses a workspace that turns out to be somewhere else than it was told.
    fn package_data(local_data: &Path) -> Result<PathBuf, String> {
        let family = package_value(GetCurrentPackageFamilyName)?;
        if !local_data.is_absolute() {
            return Err("Der lokale App-Datenordner ist nicht verfügbar.".into());
        }
        Ok(local_data.join("Packages").join(family).join("LocalState"))
    }

    fn system_root() -> Result<PathBuf, String> {
        std::env::var_os("SystemRoot").map(PathBuf::from)
            .filter(|root| root.is_absolute())
            .ok_or_else(|| "Der Windows-Systemordner ist nicht verfügbar.".to_string())
    }

    /// Let Explorer show the folder with the user's data. This also works when the runtime does not start.
    pub fn open_data_folder(local_data: &Path) -> Result<(), String> {
        let folder = package_data(local_data)?;
        let explorer = system_root()?.join("explorer.exe");
        let mut child = Command::new(explorer).arg(folder).spawn()
            .map_err(|_| "Der Datenordner konnte nicht geöffnet werden.".to_string())?;
        thread::spawn(move || child.wait());
        Ok(())
    }

    fn is_package_entry(path: &Path, directory: bool) -> bool {
        fs::symlink_metadata(path).is_ok_and(|metadata| {
            metadata.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0
                && if directory { metadata.is_dir() } else { metadata.is_file() }
        })
    }

    fn resources() -> Result<(PathBuf, PathBuf, PathBuf), String> {
        let root = package_root()?;
        let resources = root.join("ocean-runtime");
        let python_dir = resources.join("python");
        let composition = resources.join("composition");
        let python = python_dir.join("python.exe");
        let backend = resources.join("desktop_backend.py");
        if ![&root, &resources, &python_dir, &composition].iter().all(|path| is_package_entry(path, true))
            || ![
                &python, &backend, &composition.join("desktop-public-runtime.json"),
                &composition.join("mile201.zip"), &composition.join("gui.zip"),
            ].iter().all(|path| is_package_entry(path, false))
        {
            return Err("Das Windows-App-Paket enthält keine vollständige mile201-Laufzeit.".into());
        }
        Ok((resources, python, backend))
    }

    struct OwnedProcess {
        epoch: u64,
        child: Child,
        ownership: Option<ChildStdin>,
    }

    #[derive(Default)]
    pub struct PackagedRuntime(Mutex<Option<OwnedProcess>>);

    impl PackagedRuntime {
        pub fn start(
            &self,
            local_data: &Path,
            epoch: u64,
            still_current: impl FnOnce() -> bool,
            ended: impl FnOnce() + Send + 'static,
        ) -> Result<Receiver<Result<Opened, String>>, String> {
            let (resources, python, backend) = resources()?;
            let system_root = system_root()?;
            let workspace = package_data(local_data)?.join("mile201");
            let mut slot = self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            if !still_current() {
                return Err("Der Start wurde abgebrochen.".into());
            }
            if let Some(process) = slot.as_mut() {
                if !matches!(process.child.try_wait(), Ok(Some(_))) {
                    return Err("Die vorherige lokale Laufzeit wird noch beendet. Versuche es gleich erneut.".into());
                }
            }
            let mut command = Command::new(python);
            command.args(["-I", "-B"])
                .arg(backend).arg("--resources").arg(&resources).arg("--workspace").arg(workspace)
                .current_dir(resources)
                .env_clear().env("SystemRoot", &system_root).env("WINDIR", &system_root)
                .env("PATH", system_root.join("System32"))
                // This app understands "device_token" in the readiness message. An older runtime ignores the variable.
                .env("MILE201_DESKTOP_SIGN_IN", "1")
                .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
                .creation_flags(CREATE_NO_WINDOW);
            let mut child = command.spawn()
                .map_err(|_| "Die mitgelieferte mile201-Laufzeit konnte nicht gestartet werden.".to_string())?;
            let ownership = child.stdin.take()
                .ok_or_else(|| "Der private Steuerkanal konnte nicht geöffnet werden.".to_string())?;
            let stdout = child.stdout.take()
                .ok_or_else(|| "Der Bereitschaftskanal konnte nicht geöffnet werden.".to_string())?;
            *slot = Some(OwnedProcess { epoch, child, ownership: Some(ownership) });
            let (sender, receiver) = mpsc::sync_channel(1);
            thread::spawn(move || follow(BufReader::new(stdout), sender, ended));
            Ok(receiver)
        }

        /// Ask the running backend for its console with a device code; the code never returns here.
        pub fn request_device_code(&self, epoch: u64) -> Result<(), String> {
            let unavailable = || "mile201 läuft nicht mehr. Starte es neu und wähle den Menüpunkt dann erneut.".to_string();
            let mut slot = self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            let process = slot.as_mut().filter(|process| process.epoch == epoch).ok_or_else(unavailable)?;
            if !matches!(process.child.try_wait(), Ok(None)) {
                return Err(unavailable());
            }
            process.ownership.as_mut().ok_or_else(unavailable)?
                .write_all(DEVICE_CODE_REQUEST).map_err(|_| unavailable())
        }

        pub fn stop(&self, epoch: Option<u64>) {
            let mut slot = self.0.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
            if let Some(process) = slot.as_mut().filter(|process| epoch.is_none_or(|epoch| process.epoch == epoch)) {
                // The backend owns shutdown of its supervised instance. Dropping this pipe signals EOF.
                drop(process.ownership.take());
            }
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn unpackaged_windows_process_has_no_runtime_authority() {
            assert!(package_root().unwrap_err().contains("installierte Windows-App-Paket"));
            assert!(package_data(&std::env::temp_dir()).unwrap_err().contains("installierte Windows-App-Paket"));
            assert!(open_data_folder(&std::env::temp_dir()).unwrap_err().contains("installierte Windows-App-Paket"));
        }

        #[test]
        fn wait_for_owner_eof() {
            if let Ok(expected) = std::env::var("MILE201_TEST_OWNERSHIP_PIPE") {
                println!("ownership pipe ready");
                io::stdout().flush().unwrap();
                assert_eq!(io::copy(&mut io::stdin(), &mut io::sink()).unwrap().to_string(), expected);
            }
        }

        fn fixture_process(epoch: u64, expected_bytes: &str) -> OwnedProcess {
            let mut child = Command::new(std::env::current_exe().unwrap())
                .args(["--exact", "packaged_runtime::windows_runtime::tests::wait_for_owner_eof", "--nocapture"])
                .env("MILE201_TEST_OWNERSHIP_PIPE", expected_bytes)
                .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().unwrap();
            let ownership = child.stdin.take();
            let mut lines = BufReader::new(child.stdout.as_mut().unwrap()).lines();
            assert!(lines.any(|line| line.unwrap().contains("ownership pipe ready")));
            OwnedProcess { epoch, child, ownership }
        }

        #[test]
        fn device_code_request_reaches_only_the_current_running_backend() {
            let runtime = PackagedRuntime(Mutex::new(Some(fixture_process(42, "1"))));
            assert!(runtime.request_device_code(41).is_err());
            runtime.request_device_code(42).unwrap();
            runtime.stop(Some(42));
            assert!(runtime.request_device_code(42).is_err());
            let mut own = runtime.0.into_inner().unwrap().unwrap();
            assert!(own.child.wait().unwrap().success());
            assert!(PackagedRuntime::default().request_device_code(0).is_err());
        }

        #[test]
        fn only_the_current_owned_pipe_is_closed() {
            let runtime = PackagedRuntime(Mutex::new(Some(fixture_process(42, "0"))));
            let mut other = fixture_process(43, "0");
            runtime.stop(Some(41));
            assert!(runtime.0.lock().unwrap().as_ref().unwrap().ownership.is_some());
            runtime.stop(Some(42));
            let mut own = runtime.0.into_inner().unwrap().unwrap();
            let deadline = Instant::now() + Duration::from_secs(5);
            loop {
                if let Some(status) = own.child.try_wait().unwrap() {
                    assert!(status.success());
                    break;
                }
                assert!(Instant::now() < deadline, "owned process did not receive EOF");
                thread::sleep(Duration::from_millis(10));
            }
            assert!(other.child.try_wait().unwrap().is_none());
            drop(other.ownership.take());
            assert!(other.child.wait().unwrap().success());
        }
    }
}

#[cfg(all(windows, feature = "windows-integrated-runtime"))]
pub use windows_runtime::{open_data_folder, PackagedRuntime};

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    use std::sync::mpsc;

    fn record(origin: &str) -> Vec<u8> {
        format!("{{\"schema\":\"{READY_SCHEMA}\",\"status\":\"ready\",\"origin\":\"{origin}\"}}\r\n").into_bytes()
    }

    #[test]
    fn ready_only_accepts_the_exact_http_loopback_origin() {
        let (target, token) = read_ready(&mut Cursor::new(record("http://127.0.0.1:49153"))).unwrap();
        assert_eq!((target.port(), token), (Some(49153), None));
        for origin in [
            "http://127.0.0.1", "http://127.0.0.1:0", "http://127.0.0.1:80", "http://127.0.0.1:65536",
            "http://127.0.0.1:049153", "http://127.0.0.1:49153/", "http://127.0.0.1:49153#x",
            "http://127.0.0.1:49153?x", "http://name@127.0.0.1:49153", "http://localhost:49153",
            "http://2130706433:49153", "http://[::1]:49153", "https://127.0.0.1:49153", "http://192.0.2.1:49153",
        ] {
            assert!(read_ready(&mut Cursor::new(record(origin))).is_err(), "accepted {origin}");
        }
    }

    #[test]
    fn only_a_well_formed_device_token_signs_the_own_window_in() {
        let ready = |token: &str| read_ready(&mut Cursor::new(format!(
            "{{\"schema\":\"{READY_SCHEMA}\",\"status\":\"ready\",\"origin\":\"http://127.0.0.1:49153\",\"device_token\":\"{token}\"}}\n")));
        let token = format!("m201d_{}", &"aB3_-".repeat(9)[..43]);
        assert_eq!(ready(&token).unwrap().1.as_deref(), Some(token.as_str()));
        for bad in ["", "m201d_", &token[1..], &token[..48], &format!("{token}a"), &token.replace('B', "'"), &token.replace('B', "ä")] {
            assert!(ready(bad).is_err(), "accepted {bad}");
        }
        let script = sign_in_script("http://127.0.0.1:49153", &token);
        for part in ["window === window.top", "location.origin === 'http://127.0.0.1:49153'", "!sessionStorage.getItem(",
                     &format!("localStorage.setItem('bach_device_token', '{token}')")] {
            assert!(script.contains(part), "missing {part}");
        }
    }

    #[test]
    fn a_runtime_that_cannot_start_tells_the_user_why() {
        let failed = |rest: &str| read_ready(&mut Cursor::new(format!(
            "{{\"schema\":\"{READY_SCHEMA}\",\"status\":\"failed\"{rest}}}\r\n"))).unwrap_err();
        assert_eq!(failed(r#","reason":"Ein anderes Programm l\u00e4uft.""#), "Ein anderes Programm läuft.");
        assert!(failed("").contains("Bereitschaftsbeleg"));
        assert!(read_ready(&mut Cursor::new(b"")).unwrap_err().contains("noch einmal"));
    }

    #[test]
    fn ready_rejects_bad_schema_frames_and_excess_input() {
        for line in [
            b"{}\n".as_slice(),
            b"{\"schema\":\"wrong\",\"status\":\"ready\",\"origin\":\"http://127.0.0.1:49153\"}\n",
            b"{\"schema\":\"ellmos.ocean-desktop-runtime.v1\",\"status\":\"failed\",\"origin\":\"http://127.0.0.1:49153\"}\n",
            b"{\"schema\":\"ellmos.ocean-desktop-runtime.v1\",\"status\":\"ready\",\"origin\":\"http://127.0.0.1:49153\",\"other\":1}\n",
        ] {
            assert!(read_ready(&mut Cursor::new(line)).is_err());
        }
        let mut truncated = record("http://127.0.0.1:49153");
        truncated.pop();
        assert!(read_ready(&mut Cursor::new(truncated)).is_err());
        let mut long = vec![b' '; READY_LIMIT as usize];
        long.extend(record("http://127.0.0.1:49153"));
        let mut reader = Cursor::new(long);
        assert!(read_ready(&mut reader).is_err());
        assert_eq!(reader.position(), READY_LIMIT + 1);
    }

    #[test]
    fn the_end_is_reported_once_and_only_for_a_runtime_that_was_ready() {
        for (line, expected) in [(record("http://127.0.0.1:49153"), 1), (b"{}\n".to_vec(), 0), (Vec::new(), 0)] {
            let (sender, receiver) = mpsc::sync_channel(1);
            let mut ended = 0;
            follow(Cursor::new([line, b"later output\n".to_vec()].concat()), sender, || ended += 1);
            assert_eq!((ended, receiver.recv().unwrap().is_ok()), (expected, expected == 1));
        }
    }

    #[test]
    fn only_the_gui_contract_or_the_device_sign_in_opens_the_packaged_runtime() {
        for (head, body, accepted) in [
            ("401 Unauthorized\r\nX-GUI-Auth-Mode: device", "", true),
            ("401 Unauthorized", "", false),
            ("403 Forbidden\r\nX-GUI-Auth-Mode: device", "", false),
            ("302 Found\r\nLocation: /login", "", false),
            ("200 OK", r#"{"schema":"ellmos.gui.capabilities.v1"}"#, true),
        ] {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let target = Url::parse(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
            let server = std::thread::spawn(move || {
                let (mut stream, _) = listener.accept().unwrap();
                let mut request = io::BufReader::new(stream.try_clone().unwrap()).lines();
                while request.next().is_some_and(|line| !line.unwrap().is_empty()) {}
                io::Write::write_all(&mut stream, format!(
                    "HTTP/1.1 {head}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes()).unwrap();
            });
            let contract = tauri::async_runtime::block_on(crate::observe_contract(&target)).unwrap();
            server.join().unwrap();
            assert_eq!(crate::packaged_contract(contract), accepted, "{head}");
        }
    }

    #[test]
    fn readiness_wait_has_a_deadline_and_can_be_cancelled() {
        let (_sender, receiver) = mpsc::channel();
        assert!(wait_until_ready(receiver, Duration::from_millis(5), || true)
            .unwrap_err().contains("Startzeitlimit"));
        let (sender, receiver) = mpsc::channel();
        sender.send(Ok((Url::parse("http://127.0.0.1:49153").unwrap(), None))).unwrap();
        assert!(wait_until_ready(receiver, START_TIMEOUT, || false)
            .unwrap_err().contains("abgebrochen"));
        let (sender, receiver) = mpsc::channel();
        drop(sender);
        assert!(wait_until_ready(receiver, START_TIMEOUT, || true)
            .unwrap_err().contains("vor dem Start beendet"));
    }
}
