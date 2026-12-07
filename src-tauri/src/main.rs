#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod database;

use reqwest::{redirect::Policy, Url};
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
#[cfg(windows)]
use tauri::Emitter;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, State, WindowEvent,
};
#[cfg(not(windows))]
use tauri_plugin_notification::NotificationExt;
use tokio::sync::oneshot;

#[derive(Default)]
struct DesktopState {
    tray: AtomicBool,
    requests: Mutex<HashMap<String, oneshot::Sender<()>>>,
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
fn set_minimize_to_tray(state: State<'_, DesktopState>, enabled: bool) {
    state.tray.store(enabled, Ordering::Release);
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

#[tauri::command]
fn notify_desktop(app: AppHandle, title: String, body: String, path: String) -> Result<(), String> {
    if !matches!(
        path.as_str(),
        "/" | "/tasks" | "/check-ins" | "/focus" | "/friends" | "/goals" | "/analytics"
    ) || title.len() > 300
        || body.len() > 1000
    {
        return Err("invalid desktop notification".into());
    }
    #[cfg(windows)]
    {
        let handle = app.clone();
        tauri_winrt_notification::Toast::new(&app.config().identifier)
            .title(&title)
            .text1(&body)
            .on_activated(move |_| {
                show_main(&handle);
                let _ = handle.emit_to("main", "lock-it-notification", path.clone());
                Ok(())
            })
            .show()
            .map_err(|_| "Windows could not show the notification".into())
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
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            show_main(app)
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .manage(DesktopState::default())
        .setup(|app| {
            let open = MenuItem::with_id(app, "open", "Open Lock It", true, None::<&str>)?;
            let exit = MenuItem::with_id(app, "exit", "Quit Lock It", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &exit])?;
            let mut tray = TrayIconBuilder::with_id("lock-it")
                .menu(&menu)
                .tooltip("Lock It")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => show_main(app),
                    "exit" => app.exit(0),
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
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.state::<DesktopState>().tray.load(Ordering::Acquire) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            read_workspace,
            write_workspace,
            set_minimize_to_tray,
            ollama_request,
            cancel_ollama,
            notify_desktop
        ])
        .run(tauri::generate_context!())
        .expect("Lock It failed to initialize");
}
