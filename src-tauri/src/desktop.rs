//! Application windows, tray lifecycle, and global shortcut dispatch.
use crate::{commands, providers, state::AppState, storage};
use std::{collections::HashMap, sync::Mutex};
use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::ShortcutState;
pub fn run() {
    #[cfg(feature = "diagnostics")]
    let diagnostics =
        crate::diagnostics::Session::requested().expect("Could not prepare Windows verification");
    let context = tauri::generate_context!();
    #[cfg(feature = "diagnostics")]
    let context = {
        let mut context = context;
        if let Some(session) = &diagnostics {
            session.configure_context(&mut context);
        }
        context
    };
    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, event| {
                    #[cfg(feature = "diagnostics")]
                    crate::diagnostics::shortcut_event(app, event.state == ShortcutState::Pressed);
                    let action = if event.state == ShortcutState::Pressed {
                        "start"
                    } else {
                        "stop"
                    };
                    let _ = app.emit_to("main", "voice-shortcut", action);
                })
                .build(),
        )
        .setup(move |app| {
            let directory = app.path().app_data_dir()?;
            #[cfg(feature = "diagnostics")]
            let directory = diagnostics
                .as_ref()
                .map(|session| session.directory.clone())
                .unwrap_or(directory);
            std::fs::create_dir_all(&directory)?;
            let store = storage::Store::open(&directory.join("workspace.sqlite3"))?;
            #[cfg(feature = "diagnostics")]
            let store = {
                let mut store = store;
                if let Some(session) = &diagnostics {
                    session.seed_store(&mut store)?;
                }
                store
            };
            app.manage(AppState {
                store: Mutex::new(store),
                capture: Mutex::new(None),
                capture_starting: std::sync::atomic::AtomicBool::new(false),
                capture_generation: std::sync::atomic::AtomicU64::new(0),
                shortcut: Mutex::new(String::new()),
                client: providers::client()?,
                requests: Mutex::new(HashMap::new()),
                speech: Mutex::new(None),
            });
            #[cfg(feature = "diagnostics")]
            if let Some(session) = diagnostics {
                app.manage(session);
                crate::diagnostics::startup_watchdog(app.handle());
            }
            let open =
                tauri::menu::MenuItem::with_id(app, "open", "Open Open Voice", true, None::<&str>)?;
            let quit =
                tauri::menu::MenuItem::with_id(app, "quit", "Quit Open Voice", true, None::<&str>)?;
            let menu = tauri::menu::Menu::with_items(app, &[&open, &quit])?;
            tauri::tray::TrayIconBuilder::new()
                .icon(
                    app.default_window_icon()
                        .ok_or("The application icon is missing.")?
                        .clone(),
                )
                .tooltip("Open Voice")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => {
                        let _ = commands::speech_stop(app.state());
                        app.exit(0);
                    }
                    _ => (),
                })
                .build(app)?;
            // Renderers may invoke commands as soon as their webviews load.
            // Register every managed service before creating either window.
            for window in &app.config().app.windows {
                tauri::WebviewWindowBuilder::from_config(app, window)?.build()?;
            }
            Ok(())
        })
        .on_page_load(|webview, payload| {
            #[cfg(feature = "diagnostics")]
            crate::diagnostics::page_loaded(webview, payload);
            #[cfg(not(feature = "diagnostics"))]
            let _ = (webview, payload);
        })
        .on_window_event(|window, event| {
            if window.label() == "main"
                && let tauri::WindowEvent::CloseRequested { api, .. } = event
            {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::workspace_load,
            commands::workspace_save,
            commands::audio_put,
            commands::audio_get,
            commands::audio_delete,
            commands::credential_set,
            commands::credential_status,
            commands::model_discover,
            commands::assistant_request,
            commands::request_cancel,
            commands::wave_preferences,
            commands::transcribe_request,
            commands::capture_start,
            commands::capture_stop,
            commands::shortcut_set,
            commands::theme_set,
            commands::clipboard_write,
            commands::transcript_deliver,
            commands::file_save,
            commands::speech_say,
            commands::speech_stop,
            commands::overlay_ready,
            #[cfg(feature = "diagnostics")]
            crate::diagnostics::diagnostics_renderer_sample
        ])
        .run(context)
        .expect("Open Voice could not start");
}
