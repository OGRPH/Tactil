#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs::{create_dir_all, OpenOptions};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Url, WindowEvent};

const DEFAULT_PORT: u16 = 8420;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

struct AgentState {
    child: Mutex<Option<Child>>,
    port: u16,
}

impl AgentState {
    fn stop(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut c) = guard.take() {
                let _ = c.kill();
                let _ = c.wait();
            }
        }
    }
}

fn find_project_root() -> Option<PathBuf> {
    // 1. Walk up from the executable directory looking for run.py
    if let Ok(exe) = std::env::current_exe() {
        let mut cur = exe.parent().map(|p| p.to_path_buf());
        while let Some(dir) = cur {
            if dir.join("run.py").exists() {
                return Some(dir);
            }
            cur = dir.parent().map(|p| p.to_path_buf());
        }
    }
    // 2. Walk up from current working directory
    if let Ok(cwd) = std::env::current_dir() {
        let mut cur = Some(cwd);
        while let Some(dir) = cur {
            if dir.join("run.py").exists() {
                return Some(dir);
            }
            cur = dir.parent().map(|p| p.to_path_buf());
        }
    }
    None
}

fn is_server_listening(port: u16) -> bool {
    let addr: SocketAddr = format!("127.0.0.1:{}", port).parse().unwrap();
    TcpStream::connect_timeout(&addr, Duration::from_millis(180)).is_ok()
}

fn spawn_backend(port: u16) -> Option<Child> {
    // 1. Standalone / Installed mode: launch bundled PyInstaller sidecar next to GlassDeck.exe
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let sidecar = exe_dir.join("glassdeck-agent.exe");
            if sidecar.is_file() {
                let data_dir = std::env::var("LOCALAPPDATA")
                    .map(|p| PathBuf::from(p).join("GlassDeck").join("data"))
                    .unwrap_or_else(|_| exe_dir.join("data"));
                let _ = create_dir_all(&data_dir);
                let log_path = data_dir.join("agent.log");

                let mut cmd = Command::new(&sidecar);
                cmd.arg("--port")
                    .arg(port.to_string())
                    .arg("--no-qr")
                    .current_dir(exe_dir);

                if let Ok(log_file) = OpenOptions::new().create(true).append(true).open(&log_path) {
                    if let Ok(err_file) = log_file.try_clone() {
                        cmd.stdout(Stdio::from(log_file)).stderr(Stdio::from(err_file));
                    }
                }

                #[cfg(windows)]
                cmd.creation_flags(CREATE_NO_WINDOW);

                if let Ok(child) = cmd.spawn() {
                    return Some(child);
                }
            }
        }
    }

    // 2. Development mode: strictly launch the verified local .venv Python inside project root
    let root = find_project_root()?;
    let run_py = root.join("run.py");

    let canonical_root = std::fs::canonicalize(&root).ok()?;
    let run_py = std::fs::canonicalize(&run_py).ok()?;
    if !run_py.starts_with(&canonical_root) || !run_py.is_file() {
        return None;
    }

    let python = canonical_root.join(".venv").join("Scripts").join("python.exe");
    let pythonw = canonical_root.join(".venv").join("Scripts").join("pythonw.exe");
    let exe = if python.is_file() {
        python
    } else if pythonw.is_file() {
        pythonw
    } else {
        return None;
    };

    let data_dir = canonical_root.join("data");
    let _ = create_dir_all(&data_dir);
    let log_path = data_dir.join("agent.log");

    let mut cmd = Command::new(exe);
    cmd.arg(&run_py)
        .arg("--port")
        .arg(port.to_string())
        .arg("--no-qr")
        .current_dir(&canonical_root);

    if let Ok(log_file) = OpenOptions::new().create(true).append(true).open(&log_path) {
        if let Ok(err_file) = log_file.try_clone() {
            cmd.stdout(Stdio::from(log_file)).stderr(Stdio::from(err_file));
        }
    }

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    cmd.spawn().ok()
}

fn ensure_backend_and_navigate(app: AppHandle, state: Arc<AgentState>, path: &'static str) {
    let port = state.port;
    thread::spawn(move || {
        if !is_server_listening(port) {
            if let Some(child) = spawn_backend(port) {
                if let Ok(mut guard) = state.child.lock() {
                    *guard = Some(child);
                }
            }
        }

        // Wait up to 12 seconds for FastAPI/Uvicorn to bind
        for _ in 0..60 {
            if is_server_listening(port) {
                break;
            }
            thread::sleep(Duration::from_millis(200));
        }

        if let Some(win) = app.get_webview_window("main") {
            if let Ok(url) = Url::parse(&format!("http://127.0.0.1:{}{}", port, path)) {
                let _ = win.navigate(url);
            }
        }
    });
}

fn show_main_window(app: &AppHandle, navigate_path: Option<&str>, port: u16) {
    if let Some(win) = app.get_webview_window("main") {
        if let Some(path) = navigate_path {
            if let Ok(url) = Url::parse(&format!("http://127.0.0.1:{}{}", port, path)) {
                let _ = win.navigate(url);
            }
        }
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn main() {
    let port: u16 = std::env::var("GLASSDECK_PORT")
        .or_else(|_| std::env::var("IPADDECK_PORT"))
        .ok()
        .and_then(|v| v.parse::<u16>().ok())
        .filter(|&p| p >= 1024)
        .unwrap_or(DEFAULT_PORT);

    let agent_state = Arc::new(AgentState {
        child: Mutex::new(None),
        port,
    });

    let setup_state = Arc::clone(&agent_state);
    let tray_state = Arc::clone(&agent_state);

    tauri::Builder::default()
        .setup(move |app| {
            // Build native Windows System Tray menu
            let open_editor = MenuItem::with_id(app, "open_editor", "Open Deck Editor", true, None::<&str>)?;
            let open_deck = MenuItem::with_id(app, "open_deck", "Open Deck Preview", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let restart_agent = MenuItem::with_id(app, "restart_agent", "Restart Local Agent", true, None::<&str>)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let quit = MenuItem::with_id(app, "quit", "Quit GlassDeck", true, None::<&str>)?;

            let menu = Menu::with_items(app, &[&open_editor, &open_deck, &sep1, &restart_agent, &sep2, &quit])?;

            let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/icon.png"))?;
            let state_for_menu = Arc::clone(&tray_state);

            TrayIconBuilder::with_id("glassdeck-tray")
                .icon(icon)
                .tooltip(format!("GlassDeck (:{})", port))
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(move |tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle(), None, port);
                    }
                })
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "open_editor" => show_main_window(app, Some("/editor"), port),
                    "open_deck" => show_main_window(app, Some("/"), port),
                    "restart_agent" => {
                        state_for_menu.stop();
                        ensure_backend_and_navigate(app.clone(), Arc::clone(&state_for_menu), "/editor");
                    }
                    "quit" => {
                        state_for_menu.stop();
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;

            // Start backend if needed and load the native Editor UI
            ensure_backend_and_navigate(app.handle().clone(), setup_state, "/editor");
            Ok(())
        })
        .on_window_event(|window, event| {
            // Minimize to Windows System Tray instead of closing the app
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running GlassDeck desktop app");
}
