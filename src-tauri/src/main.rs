#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

#[cfg(not(all(windows, feature = "windows-integrated-runtime")))]
mod desktop_updates;
mod local_tool;
#[cfg(all(target_os = "macos", feature = "macos-native-smoke"))]
mod macos_native_smoke;
#[cfg(any(test, all(windows, feature = "windows-integrated-runtime")))]
mod packaged_runtime;

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use serde::Serialize;
use tauri::menu::{MenuBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};
use tauri::{Manager, Url, WebviewUrl, WebviewWindow, WindowEvent};

const CONNECTION: &str = "connection";
const BACKEND: &str = "backend";
const MAX_METADATA_BYTES: usize = 1024 * 1024;
const INTEGRATED_RUNTIME: bool = cfg!(all(windows, feature = "windows-integrated-runtime"));

#[derive(Default)]
struct DesktopState {
    attaching: AtomicBool,
    connection_epoch: AtomicU64,
    backend_displayed: AtomicBool,
    automatic_runtime_attempted: AtomicBool,
    #[cfg(all(windows, feature = "windows-integrated-runtime"))]
    packaged_runtime: packaged_runtime::PackagedRuntime,
}

impl DesktopState {
    fn interrupt_connection(&self) {
        self.connection_epoch.fetch_add(1, Ordering::AcqRel);
        self.automatic_runtime_attempted.store(true, Ordering::Release);
        #[cfg(all(windows, feature = "windows-integrated-runtime"))]
        self.packaged_runtime.stop(None);
    }
}

struct AttachPermit<'a>(&'a AtomicBool);

impl Drop for AttachPermit<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

#[cfg(not(all(windows, feature = "windows-integrated-runtime")))]
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct AttachRequest {
    url: String,
    allow_loopback_http: bool,
}

#[derive(Serialize)]
struct AttachReceipt {
    schema: &'static str,
    origin: String,
    transport: &'static str,
    contract: &'static str,
    instance_verified: bool,
    backend_started: bool,
}

fn local_document(url: &Url) -> bool {
    matches!((url.scheme(), url.host_str()),
        ("tauri", Some("localhost"))
        | ("http" | "https", Some("tauri.localhost")))
        && matches!(url.path(), "/" | "/index.html")
        && url.username().is_empty()
        && url.password().is_none()
}

fn require_connection_document(window: &WebviewWindow) -> Result<(), String> {
    // Keep the caller boundary explicit in addition to the Tauri capability.
    if window.label() != CONNECTION || !local_document(&window.url().map_err(|_| "Lokale Anschlussseite nicht verfügbar.")?) {
        return Err("Nur die lokale Anschlussseite darf eine Verbindung öffnen.".into());
    }
    Ok(())
}

#[cfg(not(all(windows, feature = "windows-integrated-runtime")))]
fn target_url(request: &AttachRequest) -> Result<Url, String> {
    if request.url.len() > 2048 || request.url.chars().any(char::is_control) {
        return Err("Die Backendadresse ist ungültig.".into());
    }
    let url = Url::parse(request.url.trim())
        .map_err(|_| "Bitte eine vollständige Backendadresse eingeben.".to_string())?;
    if !url.username().is_empty() || url.password().is_some()
        || url.query().is_some() || url.fragment().is_some()
    {
        return Err("Die Backendadresse darf keine Zugangsdaten, Suchparameter oder Fragmente enthalten.".into());
    }
    let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]" | "::1"));
    if url.scheme() != "https"
        && !(url.scheme() == "http" && loopback && request.allow_loopback_http)
    {
        return Err("HTTPS verwenden. HTTP ist nur für ausdrücklich bestätigte lokale Loopbackadressen möglich.".into());
    }
    if url.host_str().is_none() {
        return Err("Der Backendhost fehlt.".into());
    }
    Ok(url)
}

fn same_origin(url: &Url, origin: &str) -> bool {
    matches!(url.scheme(), "https" | "http")
        && url.username().is_empty()
        && url.password().is_none()
        && url.origin().ascii_serialization() == origin
}

async fn observe_contract(target: &Url) -> Result<&'static str, String> {
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy()
        .build()
        .map_err(|_| "Die Verbindung konnte nicht vorbereitet werden.".to_string())?;
    let metadata = target.join("/api/gui/capabilities")
        .map_err(|_| "Die Backendadresse ist ungültig.".to_string())?;
    let mut response = client.get(metadata).send().await
        .map_err(|_| "Das Backend ist nicht erreichbar oder sein Zertifikat konnte nicht geprüft werden.".to_string())?;
    let status = response.status();
    if status.is_redirection() {
        let location = response.headers().get(reqwest::header::LOCATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| target.join(value).ok());
        if !location.as_ref().is_some_and(|url| same_origin(url, &target.origin().ascii_serialization())) {
            return Err("Das Backend leitet die Anmeldung an einen anderen Ursprung weiter.".into());
        }
        return Ok("authentication_required");
    }
    if status.as_u16() == 401 && response.headers().get("X-GUI-Auth-Mode").is_some_and(|mode| mode == "device") {
        return Ok("device_sign_in_required");
    }
    if matches!(status.as_u16(), 401 | 403) {
        return Ok("authentication_required");
    }
    if !status.is_success() {
        return Err("Das Backend stellt die gemeinsame GUI-Anbindung derzeit nicht bereit.".into());
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await
        .map_err(|_| "Die Backendauskunft konnte nicht vollständig gelesen werden.".to_string())?
    {
        if body.len() + chunk.len() > MAX_METADATA_BYTES {
            return Err("Die Backendauskunft überschreitet die erlaubte Größe.".into());
        }
        body.extend_from_slice(&chunk);
    }
    let report: serde_json::Value = serde_json::from_slice(&body)
        .map_err(|_| "Das Backend liefert keinen gültigen GUI-Vertrag.".to_string())?;
    if report.get("schema").and_then(|value| value.as_str()) != Some("ellmos.gui.capabilities.v1") {
        return Err("Das Backend unterstützt den gemeinsamen GUI-Vertrag nicht.".into());
    }
    Ok("schema_observed_instance_unverified")
}

/// Until a device is paired, mile201 asks for its sign-in here, and its page offers it.
/// Any other refusal would block that page as well.
#[cfg(any(test, all(windows, feature = "windows-integrated-runtime")))]
fn packaged_contract(contract: &str) -> bool {
    matches!(contract, "schema_observed_instance_unverified" | "device_sign_in_required")
}

#[cfg(not(all(windows, feature = "windows-integrated-runtime")))]
#[tauri::command]
async fn attach(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: tauri::State<'_, DesktopState>,
    request: AttachRequest,
) -> Result<AttachReceipt, String> {
    require_connection_document(&window)?;
    if state.attaching.compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed).is_err() {
        return Err("Eine Verbindung wird bereits vorbereitet.".into());
    }
    let _permit = AttachPermit(&state.attaching);
    let epoch = state.connection_epoch.load(Ordering::Acquire);
    if app.get_webview_window(BACKEND).is_some() {
        return Err("Bitte die bestehende Verbindung zuerst über das Menü wechseln.".into());
    }
    state.backend_displayed.store(false, Ordering::Release);
    let target = target_url(&request)?;
    let contract = observe_contract(&target).await?;
    open_backend_window(&app, &window, &state, epoch, target, contract, None)
}

#[tauri::command]
fn local_runtime_mode(window: WebviewWindow, state: tauri::State<'_, DesktopState>) -> Result<&'static str, String> {
    require_connection_document(&window)?;
    if !INTEGRATED_RUNTIME {
        return Ok("companion");
    }
    // Reloading the connection screen after a stop must not restart the backend.
    Ok(if state.automatic_runtime_attempted.swap(true, Ordering::AcqRel) { "packaged_manual" } else { "packaged_autostart" })
}

#[cfg(all(windows, feature = "windows-integrated-runtime"))]
#[tauri::command]
async fn start_packaged_runtime(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: tauri::State<'_, DesktopState>,
) -> Result<AttachReceipt, String> {
    require_connection_document(&window)?;
    if state.attaching.compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed).is_err() {
        return Err("Eine Verbindung wird bereits vorbereitet.".into());
    }
    let _permit = AttachPermit(&state.attaching);
    let epoch = state.connection_epoch.load(Ordering::Acquire);
    if app.get_webview_window(BACKEND).is_some() {
        return Err("Bitte die lokale Laufzeit zuerst über das Menü beenden.".into());
    }
    state.backend_displayed.store(false, Ordering::Release);
    state.automatic_runtime_attempted.store(true, Ordering::Release);
    let local_data = app.path().local_data_dir()
        .map_err(|_| "Der lokale App-Datenordner ist nicht verfügbar.".to_string())?;
    let ended_app = app.clone();
    let receiver = state.packaged_runtime.start(&local_data, epoch, ||
        state.connection_epoch.load(Ordering::Acquire) == epoch,
        move || packaged_runtime_ended(&ended_app, epoch))?;
    let result = async {
        let waiting_app = app.clone();
        let (target, device_token) = tauri::async_runtime::spawn_blocking(move || {
            packaged_runtime::wait_until_ready(receiver, packaged_runtime::START_TIMEOUT, || {
                waiting_app.state::<DesktopState>().connection_epoch.load(Ordering::Acquire) == epoch
            })
        }).await.map_err(|_| "Die mitgelieferte Laufzeit konnte nicht überwacht werden.".to_string())??;
        if state.connection_epoch.load(Ordering::Acquire) != epoch {
            return Err("Der Start wurde abgebrochen.".into());
        }
        let contract = observe_contract(&target).await?;
        if !packaged_contract(contract) {
            return Err("Die mitgelieferte Laufzeit lieferte keinen bestätigten GUI-Vertrag.".into());
        }
        let sign_in = device_token.map_or_else(String::new, |token|
            packaged_runtime::sign_in_script(&target.origin().ascii_serialization(), &token));
        open_backend_window(&app, &window, &state, epoch, target, contract, Some(sign_in))
    }.await;
    if result.is_err() {
        state.packaged_runtime.stop(Some(epoch));
    }
    result
}

fn open_backend_window(
    app: &tauri::AppHandle,
    window: &WebviewWindow,
    state: &DesktopState,
    epoch: u64,
    target: Url,
    contract: &'static str,
    packaged_script: Option<String>,
) -> Result<AttachReceipt, String> {
    if state.connection_epoch.load(Ordering::Acquire) != epoch {
        return Err("Der Verbindungsaufbau wurde abgebrochen.".into());
    }
    let origin = target.origin().ascii_serialization();
    let allowed_origin = origin.clone();
    let backend_started = packaged_script.is_some();
    let backend = WebviewWindowBuilder::new(app, BACKEND, WebviewUrl::External(target.clone()))
        .initialization_script(packaged_script.unwrap_or_default())
        .title("mile201")
        .visible(false)
        .inner_size(1280.0, 840.0)
        .min_inner_size(640.0, 480.0)
        .on_navigation(move |url| same_origin(url, &allowed_origin))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()
        .map_err(|_| "Das App-Fenster konnte nicht geöffnet werden.".to_string())?;
    if state.connection_epoch.load(Ordering::Acquire) != epoch {
        let _ = backend.close();
        return Err("Der Verbindungsaufbau wurde abgebrochen.".into());
    }
    // Hide before showing the backend: a subsequent close must reveal this
    // connection screen without a late hide racing its Destroyed handler.
    if window.hide().is_err() || backend.show().is_err() {
        let _ = backend.close();
        show_connection(app);
        return Err("Das App-Fenster konnte nicht angezeigt werden.".into());
    }
    state.backend_displayed.store(true, Ordering::Release);
    if state.connection_epoch.load(Ordering::Acquire) != epoch {
        state.backend_displayed.store(false, Ordering::Release);
        let _ = backend.close();
        show_connection(app);
        return Err("Der Verbindungsaufbau wurde abgebrochen.".into());
    }
    let _ = backend.set_focus();
    Ok(AttachReceipt {
        schema: "ellmos-system-gui.desktop-attach.v1",
        origin,
        transport: if backend_started { "packaged_loopback_http" } else if target.scheme() == "https" {
            "https_certificate_checked"
        } else { "explicit_loopback_http" },
        contract,
        instance_verified: false,
        backend_started,
    })
}

fn show_connection(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window(CONNECTION) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn reset_connection(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window(CONNECTION) {
        // Reset only our bundled document. Reload also discards callbacks from
        // the previous attach; saved addresses remain in localStorage.
        if window.url().ok().as_ref().is_some_and(local_document) {
            let _ = window.eval("window.location.reload()");
        }
    }
    show_connection(app);
}

/// The code appears only in a console that the packaged runtime opens; no page and no IPC command can ask for it.
#[cfg(all(windows, feature = "windows-integrated-runtime"))]
fn request_device_code(app: &tauri::AppHandle) {
    let state = app.state::<DesktopState>();
    let result = if state.backend_displayed.load(Ordering::Acquire) {
        state.packaged_runtime.request_device_code(state.connection_epoch.load(Ordering::Acquire))
    } else {
        Err("mile201 läuft noch nicht. Starte es zuerst und wähle den Menüpunkt dann erneut.".into())
    };
    if let Err(message) = result {
        native_warning(app, "Gerät verbinden", &message);
    }
}

/// Windows deletes the data together with the app and does not say so.
#[cfg(all(windows, feature = "windows-integrated-runtime"))]
fn open_data_folder(app: &tauri::AppHandle) {
    native_warning(app, "Daten sichern", "Beim Deinstallieren löscht Windows alle Daten von mile201.\n\n\
        So sicherst du sie: Schließe mile201 und kopiere den Ordner „mile201“ an einen anderen Ort. \
        Zum Wiederherstellen schließt du mile201 und ersetzt den Ordner durch deine Kopie.\n\n\
        Nach OK öffnet sich der Datenordner.");
    let opened = app.path().local_data_dir()
        .map_err(|_| "Der lokale App-Datenordner ist nicht verfügbar.".to_string())
        .and_then(|local_data| packaged_runtime::open_data_folder(&local_data));
    if let Err(message) = opened {
        native_warning(app, "Daten sichern", &message);
    }
}

/// The runtime stopped without the user asking for it: replace the dead page by the start page and say so.
#[cfg(all(windows, feature = "windows-integrated-runtime"))]
fn packaged_runtime_ended(app: &tauri::AppHandle, epoch: u64) {
    let state = app.state::<DesktopState>();
    // A changed epoch means that the user stopped it or closed the app.
    if state.connection_epoch.compare_exchange(epoch, epoch + 1, Ordering::AcqRel, Ordering::Acquire).is_err() {
        return;
    }
    state.packaged_runtime.stop(Some(epoch));
    // Before the window is on screen, the start page itself reports the failed start.
    let displayed = state.backend_displayed.load(Ordering::Acquire);
    if let Some(window) = app.get_webview_window(BACKEND) {
        let _ = window.close();
    }
    if displayed {
        native_warning(app, "mile201", "mile201 wurde unerwartet beendet. Du kannst es auf der Startseite neu starten.");
    }
}

#[cfg(all(windows, feature = "windows-integrated-runtime"))]
fn native_warning(app: &tauri::AppHandle, title: &str, message: &str) {
    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(owner: *mut std::ffi::c_void, text: *const u16, title: *const u16, flags: u32) -> i32;
    }
    const MB_ICONWARNING: u32 = 0x30;
    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (text, title) = (wide(message), wide(title));
    // An owner keeps the dialog in front of the app. The start page outlives the backend window.
    let owner = app.get_webview_window(CONNECTION).and_then(|window| window.hwnd().ok())
        .map_or(std::ptr::null_mut(), |handle| handle.0);
    // Both buffers end with a null and live until the dialog closes.
    unsafe { MessageBoxW(owner, text.as_ptr(), title.as_ptr(), MB_ICONWARNING) };
}

fn main() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if app.state::<DesktopState>().attaching.load(Ordering::Acquire) {
                show_connection(app);
                return;
            }
            if let Some(window) = app.get_webview_window(BACKEND) {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            } else {
                show_connection(app);
            }
        }))
        .manage(DesktopState::default());
    // MSIX updates belong to Windows package servicing, so this build has no companion update IPC or plugin.
    #[cfg(all(windows, feature = "windows-integrated-runtime"))]
    let builder = builder.invoke_handler(tauri::generate_handler![local_runtime_mode, start_packaged_runtime]);
    #[cfg(not(all(windows, feature = "windows-integrated-runtime")))]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(desktop_updates::DesktopUpdates::default())
        .invoke_handler(tauri::generate_handler![
            attach,
            local_runtime_mode,
            desktop_updates::check_desktop_update,
            desktop_updates::install_desktop_update
        ]);
    let app = builder
        .setup(|app| {
            let connection = SubmenuBuilder::new(app, "Verbindung")
                .text("connection", if INTEGRATED_RUNTIME { "Lokale Laufzeit beenden" } else { "Verbindung wechseln …" })
                .text("reload", "Ansicht neu laden");
            #[cfg(all(windows, feature = "windows-integrated-runtime"))]
            let connection = connection
                .text("device-code", "Gerät mit Einmalcode verbinden …")
                .text("data-folder", "Daten sichern …");
            let connection = connection
                .separator()
                .text("quit", "App schließen")
                .build()?;
            let edit = SubmenuBuilder::new(app, "Bearbeiten")
                .item(&PredefinedMenuItem::undo(app, Some("Rückgängig"))?)
                .item(&PredefinedMenuItem::redo(app, Some("Wiederholen"))?)
                .separator()
                .item(&PredefinedMenuItem::cut(app, Some("Ausschneiden"))?)
                .item(&PredefinedMenuItem::copy(app, Some("Kopieren"))?)
                .item(&PredefinedMenuItem::paste(app, Some("Einfügen"))?)
                .item(&PredefinedMenuItem::select_all(app, Some("Alles auswählen"))?)
                .build()?;
            let mut menu = MenuBuilder::new(app).item(&connection).item(&edit);
            // Only with a valid user-local file; otherwise the menu stays exactly as before.
            if local_tool::configured(app.handle()) {
                let tools = SubmenuBuilder::new(app, "Werkzeuge")
                    .text("local-tool", "Lokales Werkzeug öffnen")
                    .build()?;
                menu = menu.item(&tools);
            }
            let menu = menu.build()?;
            app.set_menu(menu)?;
            app.on_menu_event(|app, event| match event.id().as_ref() {
                "connection" => {
                    app.state::<DesktopState>().interrupt_connection();
                    if let Some(window) = app.get_webview_window(BACKEND) {
                        let _ = window.close();
                        // Destroyed resets the page after an actual display.
                        show_connection(app);
                    } else {
                        // Cancel an outstanding probe, including its JS reply.
                        reset_connection(app);
                    }
                }
                "reload" => {
                    if let Some(window) = app.get_webview_window(BACKEND) {
                        let _ = window.eval("window.location.reload()");
                    }
                }
                #[cfg(all(windows, feature = "windows-integrated-runtime"))]
                "device-code" => request_device_code(app),
                #[cfg(all(windows, feature = "windows-integrated-runtime"))]
                "data-folder" => open_data_folder(app),
                "quit" => {
                    app.state::<DesktopState>().interrupt_connection();
                    app.exit(0);
                }
                "local-tool" => local_tool::open(app),
                _ => {}
            });
            // Tauri shortens the exact name "index.html" to a pathless custom URL.
            // Use the explicit file so the connection navigation policy can match it.
            WebviewWindowBuilder::new(app, CONNECTION, WebviewUrl::App("./index.html".into()))
                .title("mile201")
                .inner_size(760.0, 620.0)
                .min_inner_size(560.0, 520.0)
                .on_navigation(local_document)
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .build()?;
            #[cfg(all(target_os = "macos", feature = "macos-native-smoke"))]
            macos_native_smoke::start(
                app.handle().clone(),
                app.get_webview_window(CONNECTION).expect("connection window"),
            )?;
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::Destroyed if window.label() == BACKEND => {
                let app = window.app_handle();
                let state = app.state::<DesktopState>();
                state.interrupt_connection();
                if state.backend_displayed.swap(false, Ordering::AcqRel) {
                    reset_connection(app);
                } else {
                    // Keep the real error when a hidden backend could not show.
                    show_connection(app);
                }
            }
            WindowEvent::CloseRequested { .. } if window.label() == CONNECTION => {
                let app = window.app_handle();
                app.state::<DesktopState>().interrupt_connection();
                app.exit(0);
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("desktop runtime failed");
    app.run(|app, event| {
        if matches!(event, tauri::RunEvent::Exit) {
            app.state::<DesktopState>().interrupt_connection();
        }
    });
}
