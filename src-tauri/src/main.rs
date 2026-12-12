#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod database;
mod pi_sync;

use reqwest::{redirect::Policy, Url};
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::HashMap,
    fs,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::Duration,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
#[cfg(not(windows))]
use tauri_plugin_notification::NotificationExt;
use tokio::sync::oneshot;

#[derive(Default)]
struct DesktopState {
    tray: AtomicBool,
    requests: Mutex<HashMap<String, oneshot::Sender<()>>>,
    intention_panel: Mutex<Value>,
}

const QUICK_ADD: &str = "Control+Alt+Shift+L";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopStatus {
    version: String,
    tray: bool,
    window_visible: bool,
    quick_add_registered: bool,
    notification_permission: &'static str,
    notification_error: Option<String>,
}

fn workspace_path(app: &AppHandle, mode: &str) -> Result<PathBuf, String> {
    if !matches!(mode, "personal" | "demo") {
        return Err("invalid workspace mode".into());
    }
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|_| "app data directory unavailable")?;
    fs::create_dir_all(&directory).map_err(|_| "cannot create app data directory")?;
    Ok(directory.join("lock-it.sqlite3"))
}

#[tauri::command]
async fn read_workspace(app: AppHandle, mode: String) -> Result<database::Workspace, String> {
    let path = workspace_path(&app, &mode)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut db = database::connect(&path).map_err(|_| "could not open local database")?;
        database::read(&mut db, &mode)
    })
    .await
    .map_err(|_| "database task stopped")?
}

#[tauri::command]
async fn write_workspace(
    app: AppHandle,
    mode: String,
    expected: u64,
    data: Value,
) -> Result<u64, String> {
    let path = workspace_path(&app, &mode)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut db = database::connect(&path).map_err(|_| "could not open local database")?;
        database::save(&mut db, &mode, expected, data)
    })
    .await
    .map_err(|_| "database task stopped")?
}

#[tauri::command]
fn set_minimize_to_tray(app: AppHandle, state: State<'_, DesktopState>, enabled: bool) {
    state.tray.store(enabled, Ordering::Release);
    if let Some(tray) = app.tray_by_id("lock-it") {
        let status = if enabled {
            "Lock It · Reminders continue in tray"
        } else {
            "Lock It · Closing exits the app"
        };
        let _ = tray.set_tooltip(Some(status));
    }
}

#[tauri::command]
fn set_quick_add(app: AppHandle, enabled: bool) -> Result<(), String> {
    let shortcuts = app.global_shortcut();
    match (enabled, shortcuts.is_registered(QUICK_ADD)) {
        (true, false) => shortcuts.on_shortcut(QUICK_ADD, |app, _, event| {
            if event.state() == ShortcutState::Pressed {
                open_route(app, "/tasks?new=1".into());
            }
        }),
        (false, true) => shortcuts.unregister(QUICK_ADD),
        _ => Ok(()),
    }
    .map_err(|_| "The quick-add shortcut could not be registered or changed.".into())
}

#[cfg(windows)]
fn notification_permission(app: &AppHandle) -> (&'static str, Option<String>) {
    use windows::{
        core::HSTRING,
        UI::Notifications::{NotificationSetting, ToastNotificationManager},
    };
    let notifier = match ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(
        app.config().identifier.as_str(),
    )) {
        Ok(notifier) => notifier,
        Err(err) => {
            return (
                "unavailable",
                Some(format!("0x{:08X}", err.code().0 as u32)),
            )
        }
    };
    match notifier.Setting() {
        Ok(NotificationSetting::Enabled) => ("enabled", None),
        Ok(_) => ("disabled", None),
        // Windows may not create an app's settings record until it first accepts a toast.
        Err(err) if err.code().0 as u32 == 0x80070490 => ("not-requested", None),
        Err(err) => (
            "unavailable",
            Some(format!("0x{:08X}", err.code().0 as u32)),
        ),
    }
}

#[cfg(not(windows))]
fn notification_permission(_app: &AppHandle) -> (&'static str, Option<String>) {
    ("unavailable", None)
}

#[tauri::command]
fn desktop_status(app: AppHandle, state: State<'_, DesktopState>) -> DesktopStatus {
    let (notification_permission, notification_error) = notification_permission(&app);
    DesktopStatus {
        version: app.package_info().version.to_string(),
        tray: state.tray.load(Ordering::Acquire),
        window_visible: app
            .get_webview_window("main")
            .and_then(|window| window.is_visible().ok())
            .unwrap_or(false),
        quick_add_registered: app.global_shortcut().is_registered(QUICK_ADD),
        notification_permission,
        notification_error,
    }
}

#[tauri::command]
fn quit_lock_it(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn cancel_ollama(state: State<'_, DesktopState>, request_id: String) {
    if let Ok(mut requests) = state.requests.lock() {
        if let Some(cancel) = requests.remove(&request_id) {
            let _ = cancel.send(());
        }
    }
}

#[tauri::command]
async fn ollama_request(
    state: State<'_, DesktopState>,
    request_id: String,
    base: String,
    path: String,
    body: Option<Value>,
    token: String,
    timeout: u64,
) -> Result<Value, String> {
    if !matches!(path.as_str(), "tags" | "chat") {
        return Err("unsupported Ollama request".into());
    }
    let mut url = Url::parse(&base).map_err(|_| "invalid Ollama URL")?;
    let loopback = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
    if !matches!(url.scheme(), "http" | "https")
        || url.query().is_some()
        || url.fragment().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path() != "/"
        || (!loopback && (url.scheme() != "https" || token.is_empty()))
    {
        return Err("Ollama requires loopback or authenticated HTTPS".into());
    }
    url.set_path(&format!("/api/{path}"));
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .timeout(Duration::from_millis(timeout.clamp(100, 30_000)))
        .build()
        .map_err(|_| "could not initialize Ollama request")?;
    let payload = if path == "chat" {
        Some(body.ok_or("missing Ollama request body")?)
    } else {
        None
    };
    let request = if let Some(value) = payload {
        client.post(url).json(&value)
    } else {
        client.get(url)
    };
    let request = if loopback {
        request
    } else {
        request.bearer_auth(token)
    };
    let (cancel, cancelled) = oneshot::channel();
    {
        let mut requests = state
            .requests
            .lock()
            .map_err(|_| "could not register Ollama request")?;
        if requests.len() >= 8 || requests.contains_key(&request_id) {
            return Err("too many Ollama requests".into());
        }
        requests.insert(request_id.clone(), cancel);
    }
    let result = tokio::select! {
        _ = cancelled => Err("Ollama request cancelled".into()),
        result = async {
            let mut response = request.send().await.map_err(|err| if err.is_timeout() { "Ollama request timed out" } else { "Ollama connection failed" })?;
            if !response.status().is_success() { return Err(format!("Ollama returned HTTP {}", response.status().as_u16())); }
            let mut result = Vec::new();
            while let Some(chunk) = response.chunk().await.map_err(|_| "could not read Ollama response")? {
                if result.len() + chunk.len() > 1_000_000 { return Err("Ollama response is too large".into()); }
                result.extend_from_slice(&chunk);
            }
            serde_json::from_slice(&result).map_err(|_| "Ollama did not return JSON".into())
        } => result,
    };
    if let Ok(mut requests) = state.requests.lock() {
        requests.remove(&request_id);
    }
    result
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn open_route(app: &AppHandle, path: String) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        show_main(&handle);
        let _ = handle.emit_to("main", "lock-it-notification", path);
    });
}

fn valid_notification_path(path: &str) -> bool {
    if matches!(
        path,
        "/" | "/tasks" | "/check-ins" | "/focus" | "/friends" | "/goals" | "/analytics"
        | "/intentions" | "/intentions?tab=review" | "/intentions?tab=schedule"
    ) {
        return true;
    }
    if let Some(id) = path.strip_prefix("/tasks?edit=").or_else(|| path.strip_prefix("/intentions?event=")) {
        return id.len() == 36
            && id
                .bytes()
                .all(|byte| byte.is_ascii_hexdigit() || byte == b'-');
    }
    ["/check-ins?id=", "/check-ins?recovery="]
        .iter()
        .any(|prefix| {
            path.strip_prefix(*prefix).is_some_and(|id| {
                !id.is_empty()
                    && id.len() <= 600
                    && id
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"_.~%:!-".contains(&b))
            })
        })
}

#[tauri::command]
fn windows_login_launch() -> bool {
    cfg!(windows) && std::env::args().any(|argument| argument == "--windows-login")
}

#[tauri::command]
fn foreground_executable() -> Option<String> {
    #[cfg(windows)]
    unsafe {
        use windows::{core::PWSTR, Win32::{Foundation::CloseHandle,
            System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION},
            UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId}}};
        let window = GetForegroundWindow();
        if window.is_invalid() { return None; }
        let mut process = 0;
        GetWindowThreadProcessId(window, Some(&mut process));
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process).ok()?;
        let mut path = [0u16; 1024];
        let mut size = path.len() as u32;
        let result = QueryFullProcessImageNameW(handle, PROCESS_NAME_WIN32, PWSTR(path.as_mut_ptr()), &mut size);
        let _ = CloseHandle(handle);
        result.ok()?;
        let path = String::from_utf16_lossy(&path[..size as usize]);
        return std::path::Path::new(&path).file_name()?.to_str().map(str::to_ascii_lowercase);
    }
    #[cfg(not(windows))]
    None
}

#[tauri::command]
fn set_intention_tray(app: AppHandle, enabled: bool, summary: String) -> Result<(), String> {
    if summary.len() > 120 { return Err("Tray summary is too long".into()); }
    let update = || -> tauri::Result<()> {
        let Some(tray) = app.tray_by_id("lock-it") else { return Ok(()); };
        let open = MenuItem::with_id(&app, "open", "Open Lock It", true, None::<&str>)?;
        let exit = MenuItem::with_id(&app, "exit", "Quit Lock It", true, None::<&str>)?;
        let menu = Menu::with_items(&app, &[&open])?;
        if enabled {
            let summary = MenuItem::with_id(&app, "ire-summary", summary, false, None::<&str>)?;
            menu.append(&summary)?;
            for (id, title) in [("ire-directives", "View active directives"), ("ire-next", "Next intention"),
                ("ire-quick", "Quick intention check-in"), ("ire-focus", "Begin focus session"),
                ("ire-review", "Open daily review"), ("ire-pause", "Pause reminders for one hour"),
                ("ire-quiet", "Toggle quiet mode")] {
                let item = MenuItem::with_id(&app, id, title, true, None::<&str>)?;
                menu.append(&item)?;
            }
        }
        menu.append(&exit)?;
        tray.set_menu(Some(menu))
    };
    update().map_err(|error| error.to_string())
}

#[tauri::command]
fn set_intention_panel(state: State<'_, DesktopState>, snapshot: Value) -> Result<(), String> {
    if snapshot.to_string().len() > 2000 { return Err("Reminder summary is too long".into()); }
    *state.intention_panel.lock().map_err(|_| "Reminder window is unavailable")? = snapshot;
    Ok(())
}

#[tauri::command]
fn get_intention_panel(state: State<'_, DesktopState>) -> Result<Value, String> {
    let snapshot = state.intention_panel.lock().map_err(|_| "Reminder window is unavailable")?;
    Ok(snapshot.clone())
}

#[tauri::command]
async fn open_intention_panel(app: AppHandle) -> Result<(), String> {
    if let Some(panel) = app.get_webview_window("intentions-panel") {
        let _ = panel.show();
        return panel.set_focus().map_err(|error| error.to_string());
    }
    tauri::WebviewWindowBuilder::new(&app, "intentions-panel", tauri::WebviewUrl::App("index.html".into()))
        .title("Lock It · Intentions").inner_size(330.0, 240.0).min_inner_size(280.0, 210.0)
        .always_on_top(true).build().map(|_| ()).map_err(|error| error.to_string())
}

#[tauri::command]
fn open_intentions_main(app: AppHandle) {
    open_route(&app, "/intentions?quick=1".into());
}

#[tauri::command]
fn notify_desktop(app: AppHandle, title: String, body: String, path: String) -> Result<(), String> {
    if !valid_notification_path(&path) || title.len() > 300 || body.len() > 1000 {
        return Err("invalid desktop notification".into());
    }
    #[cfg(windows)]
    {
        if !matches!(notification_permission(&app).0, "enabled" | "not-requested") {
            return Err("Windows notifications are unavailable or turned off.".into());
        }
        let handle = app.clone();
        tauri_winrt_notification::Toast::new(&app.config().identifier)
            .title(&title)
            .text1(&body)
            .on_activated(move |_| {
                open_route(&handle, path.clone());
                Ok(())
            })
            .show()
            .map_err(|err| match err {
                tauri_winrt_notification::Error::Os(error) => format!(
                    "Windows rejected the notification (0x{:08X}).",
                    error.code().0 as u32
                ),
                tauri_winrt_notification::Error::Io(_) => {
                    "Windows could not prepare the notification.".into()
                }
            })
    }
    #[cfg(not(windows))]
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|_| "could not show the notification".into())
}

fn main() {
    let context = tauri::generate_context!();
    #[cfg(windows)]
    {
        use windows::{core::HSTRING, Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID};
        let app_id = HSTRING::from(context.config().identifier.as_str());
        // The same identifier is registered by the per-user NSIS installer.
        let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&app_id) };
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_main(app)
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--windows-login"]),
        ))
        .manage(DesktopState::default())
        .setup(|app| {
            let open = MenuItem::with_id(app, "open", "Open Lock It", true, None::<&str>)?;
            let exit = MenuItem::with_id(app, "exit", "Quit Lock It", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &exit])?;
            let mut tray = TrayIconBuilder::with_id("lock-it")
                .menu(&menu)
                .tooltip("Lock It · Closing exits the app")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => show_main(app),
                    "exit" => app.exit(0),
                    "ire-directives" => open_route(app, "/intentions?tab=directives".into()),
                    "ire-next" => open_route(app, "/intentions".into()),
                    "ire-quick" => open_route(app, "/intentions?quick=1".into()),
                    "ire-focus" => open_route(app, "/focus".into()),
                    "ire-review" => open_route(app, "/intentions?tab=review".into()),
                    "ire-pause" | "ire-quiet" => {
                        let _ = app.emit_to("main", "lock-it-intention-tray", event.id().as_ref());
                    }
                    _ => (),
                })
                .on_tray_icon_event(|tray, event| {
                    if matches!(
                        event,
                        TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        }
                    ) {
                        show_main(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(Duration::from_secs(15));
                interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
                loop {
                    interval.tick().await;
                    let _ = handle.emit_to("main", "lock-it-heartbeat", ());
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" || !window.state::<DesktopState>().tray.load(Ordering::Acquire) {
                return;
            }
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    let _ = window.hide();
                }
                WindowEvent::Resized(_) | WindowEvent::Focused(false) => {
                    let window = window.clone();
                    tauri::async_runtime::spawn(async move {
                        tokio::time::sleep(Duration::from_millis(150)).await;
                        let target = window.clone();
                        let _ = window.run_on_main_thread(move || {
                            if target.state::<DesktopState>().tray.load(Ordering::Acquire)
                                && target.is_minimized().unwrap_or(false)
                            {
                                let _ = target.hide();
                            }
                        });
                    });
                }
                _ => (),
            }
        })
        .invoke_handler(tauri::generate_handler![
            read_workspace,
            write_workspace,
            pi_sync::pi_request,
            pi_sync::pi_auto_enroll,
            pi_sync::pi_store_credential,
            pi_sync::pi_forget_credential,
            pi_sync::pi_backup_workspace,
            set_minimize_to_tray,
            set_quick_add,
            desktop_status,
            windows_login_launch,
            foreground_executable,
            set_intention_tray,
            set_intention_panel,
            get_intention_panel,
            open_intention_panel,
            open_intentions_main,
            quit_lock_it,
            ollama_request,
            cancel_ollama,
            notify_desktop
        ])
        .run(context)
        .expect("Lock It failed to initialize");
}
