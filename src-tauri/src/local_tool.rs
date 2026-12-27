// Optional native menu entry "Werkzeuge -> Lokales Werkzeug öffnen".
//
// The program is named in a user-local file; the shell knows nothing about its purpose.
// Nothing here is reachable from a webview: no command, no capability, no event. The menu
// handler calls `open` directly, and neither the path nor the outcome is handed to any window.
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
#[cfg(any(windows, test))]
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::{AppHandle, Manager};

const FILE_NAME: &str = "local-tool.json";
const MAX_BYTES: u64 = 4096;

// Pure check of the file content. Anything but `{"program": "<absolute path of an existing file>"}`
// counts as "not set up". A single leading UTF-8 BOM (e.g. from Windows PowerShell 5.1) is tolerated.
fn check(bytes: &[u8]) -> Result<PathBuf, &'static str> {
    if bytes.len() as u64 > MAX_BYTES {
        return Err("file too large");
    }
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    let value: serde_json::Value = serde_json::from_slice(bytes).map_err(|_| "not JSON")?;
    let object = value.as_object().filter(|o| o.len() == 1).ok_or("not an object with exactly one key")?;
    let text = object.get("program").and_then(|v| v.as_str()).ok_or("no program text")?;
    if text.is_empty() {
        return Err("empty program text");
    }
    if text.contains('\0') {
        return Err("program path contains NUL");
    }
    let path = Path::new(text);
    if !path.is_absolute() {
        return Err("program path is not absolute");
    }
    if !std::fs::metadata(path).is_ok_and(|m| m.is_file()) {
        return Err("program is not an existing file");
    }
    Ok(path.to_path_buf())
}

fn program(config_dir: &Path) -> Result<PathBuf, &'static str> {
    let file = File::open(config_dir.join(FILE_NAME)).map_err(|_| "file not readable")?;
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1).read_to_end(&mut bytes).map_err(|_| "file not readable")?;
    check(&bytes)
}

fn config_dir(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok()
}

/// True when the file is valid right now; decides whether the menu entry exists at all.
pub fn configured(app: &AppHandle) -> bool {
    config_dir(app).is_some_and(|dir| program(&dir).is_ok())
}

// Reserve before spawning. The closure owns the permit until the blocking dialog
// returns, or drops it immediately if the thread could not be created.
#[cfg(any(windows, test))]
static DIALOG_OPEN: AtomicBool = AtomicBool::new(false);

#[cfg(any(windows, test))]
struct FailureDialog;

#[cfg(any(windows, test))]
impl FailureDialog {
    fn acquire() -> Option<Self> {
        DIALOG_OPEN
            .compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .ok()
            .map(|_| Self)
    }
}

#[cfg(any(windows, test))]
impl Drop for FailureDialog {
    fn drop(&mut self) {
        DIALOG_OPEN.store(false, Ordering::Release);
    }
}

/// Re-reads and re-checks the file, then starts the program without arguments. Failure prints
/// one line to stderr and, on Windows, shows a native error dialog on a background thread without
/// binding to or notifying any webview window.
pub fn open(app: &AppHandle) {
    if let Err(reason) = launch(app) {
        eprintln!("local tool not started: {reason}");
        #[cfg(windows)]
        if let Some(permit) = FailureDialog::acquire() {
            let _ = std::thread::Builder::new().spawn(move || {
                let _permit = permit;
                notify_failure(&reason);
            });
        }
    }
}

#[cfg(any(windows, test))]
fn format_failure_message(reason: &str) -> String {
    let clean = reason.replace('\0', "");
    format!("Das lokale Werkzeug konnte nicht gestartet werden.\n\nGrund: {clean}")
}

#[cfg(windows)]
fn notify_failure(reason: &str) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(hwnd: *mut std::ffi::c_void, text: *const u16, caption: *const u16, kind: u32) -> i32;
    }

    const MB_OK: u32 = 0x0000_0000;
    const MB_ICONERROR: u32 = 0x0000_0010;
    const MB_SETFOREGROUND: u32 = 0x0001_0000;

    fn wide(value: &str) -> Vec<u16> {
        OsStr::new(value).encode_wide().chain(std::iter::once(0)).collect()
    }

    let message = wide(&format_failure_message(reason));
    let caption = wide("mile201");
    // SAFETY: Both pointers reference null-terminated UTF-16 buffers alive for the synchronous call.
    // hwnd is null, so no window handle is passed or exposed.
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            message.as_ptr(),
            caption.as_ptr(),
            MB_OK | MB_ICONERROR | MB_SETFOREGROUND,
        );
    }
}

fn launch(app: &AppHandle) -> Result<(), String> {
    let dir = config_dir(app).ok_or("no config directory")?;
    let path = program(&dir)?;
    let mut command = Command::new(&path);
    command
        .current_dir(path.parent().ok_or("program has no folder")?)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console flash for .bat/.cmd
    }
    let mut child = command.spawn().map_err(|err| err.to_string())?;
    // Do not wait for the program, but reap it so it does not linger as a zombie.
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn exe() -> PathBuf {
        std::env::current_exe().unwrap()
    }

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("local-tool-test-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn accepts_existing_absolute_file() {
        let bytes = json!({"program": exe()}).to_string();
        assert_eq!(check(bytes.as_bytes()), Ok(exe()));
    }

    #[test]
    fn rejects_oversized_file() {
        let padding = " ".repeat(MAX_BYTES as usize);
        let bytes = format!("{}{padding}", json!({"program": exe()}));
        assert_eq!(check(bytes.as_bytes()), Err("file too large"));
    }

    #[test]
    fn rejects_non_json_and_non_objects() {
        assert_eq!(check(b"program = x"), Err("not JSON"));
        assert!(check(b"").is_err());
        assert!(check(json!([exe()]).to_string().as_bytes()).is_err());
        assert!(check(json!("x").to_string().as_bytes()).is_err());
    }

    #[test]
    fn rejects_extra_or_wrong_keys() {
        let extra = json!({"program": exe(), "args": ["x"]}).to_string();
        assert!(check(extra.as_bytes()).is_err());
        assert!(check(json!({"prog": exe()}).to_string().as_bytes()).is_err());
        assert!(check(json!({"program": 7}).to_string().as_bytes()).is_err());
    }

    #[test]
    fn rejects_empty_text_and_nul() {
        assert_eq!(check(json!({"program": ""}).to_string().as_bytes()), Err("empty program text"));
        let with_nul = json!({"program": format!("{}\0", exe().display())}).to_string();
        assert_eq!(check(with_nul.as_bytes()), Err("program path contains NUL"));
    }

    #[test]
    fn accepts_leading_utf8_bom_and_rejects_double_bom() {
        let bom = [0xEF, 0xBB, 0xBF];
        let body = json!({"program": exe()}).to_string();
        let mut with_bom = Vec::with_capacity(bom.len() + body.len());
        with_bom.extend_from_slice(&bom);
        with_bom.extend_from_slice(body.as_bytes());
        assert_eq!(check(&with_bom), Ok(exe()));

        let mut double_bom = Vec::with_capacity(bom.len() + with_bom.len());
        double_bom.extend_from_slice(&bom);
        double_bom.extend_from_slice(&with_bom);
        assert_eq!(check(&double_bom), Err("not JSON"));
    }

    #[test]
    fn rejects_relative_path() {
        let name = exe().file_name().unwrap().to_str().unwrap().to_owned();
        let bytes = json!({"program": name}).to_string();
        assert_eq!(check(bytes.as_bytes()), Err("program path is not absolute"));
    }

    #[test]
    fn rejects_folder_and_missing_file() {
        let dir = scratch("folder");
        let folder = json!({"program": &dir}).to_string();
        assert_eq!(check(folder.as_bytes()), Err("program is not an existing file"));
        let missing = json!({"program": dir.join("missing")}).to_string();
        assert_eq!(check(missing.as_bytes()), Err("program is not an existing file"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn reads_the_file_from_the_config_directory() {
        let dir = scratch("read");
        assert_eq!(program(&dir), Err("file not readable"));
        std::fs::write(dir.join(FILE_NAME), json!({"program": exe()}).to_string()).unwrap();
        assert_eq!(program(&dir), Ok(exe()));
        std::fs::write(dir.join(FILE_NAME), " ".repeat(MAX_BYTES as usize + 1)).unwrap();
        assert_eq!(program(&dir), Err("file too large"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn failure_dialog_reserves_before_spawn_and_reopens_after_close() {
        let permit = FailureDialog::acquire().expect("first error");
        assert!(FailureDialog::acquire().is_none());
        std::thread::spawn(move || {
            assert!(FailureDialog::acquire().is_none());
            drop(permit);
        })
        .join()
        .unwrap();
        let next = FailureDialog::acquire().expect("new error after closing");
        assert!(FailureDialog::acquire().is_none());
        drop(next);
    }

    #[test]
    fn formats_failure_message_and_strips_nul() {
        assert_eq!(
            format_failure_message("file not readable"),
            "Das lokale Werkzeug konnte nicht gestartet werden.\n\nGrund: file not readable"
        );
        assert_eq!(
            format_failure_message("bad\0reason"),
            "Das lokale Werkzeug konnte nicht gestartet werden.\n\nGrund: badreason"
        );
    }
}
