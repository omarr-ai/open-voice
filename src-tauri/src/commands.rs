//! Tauri IPC operations. Sensitive work stays outside the renderer.
use crate::providers::Model;
use base64::{Engine, engine::general_purpose::STANDARD};
use futures_util::future::{AbortHandle, Abortable};
use serde_json::{Value, json};
use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::GlobalShortcutExt;

use crate::{
    audio, credentials, providers,
    state::{AppState, lock},
};

#[tauri::command]
pub fn speech_say(state: tauri::State<AppState>, text: String) -> Result<(), String> {
    let mut current = lock(&state.speech)?;
    crate::speech::stop(&mut current);
    *current = Some(crate::speech::speak(&text)?);
    Ok(())
}

#[tauri::command]
pub fn speech_stop(state: tauri::State<AppState>) -> Result<(), String> {
    crate::speech::stop(&mut *lock(&state.speech)?);
    Ok(())
}
#[tauri::command]
pub fn workspace_load(state: tauri::State<AppState>) -> Result<Option<Value>, String> {
    lock(&state.store)?.load()
}

#[tauri::command]
pub fn workspace_save(
    app: tauri::AppHandle,
    state: tauri::State<AppState>,
    workspace: Value,
) -> Result<(), String> {
    lock(&state.store)?.save(&workspace)?;
    #[cfg(feature = "diagnostics")]
    crate::diagnostics::workspace_saved(&app, &workspace);
    #[cfg(not(feature = "diagnostics"))]
    let _ = app;
    Ok(())
}

#[tauri::command]
pub fn audio_put(
    state: tauri::State<AppState>,
    id: String,
    mime: String,
    data: String,
) -> Result<(), String> {
    let bytes = STANDARD.decode(data).map_err(|_| "Invalid audio data.")?;
    lock(&state.store)?.put_audio(&id, &mime, &bytes)
}

#[tauri::command]
pub fn audio_get(state: tauri::State<AppState>, id: String) -> Result<Value, String> {
    let (mime, bytes) = lock(&state.store)?.audio(&id)?;
    Ok(json!({"mime":mime,"data":STANDARD.encode(bytes)}))
}

#[tauri::command]
pub fn audio_delete(state: tauri::State<AppState>, id: String) -> Result<(), String> {
    lock(&state.store)?.delete_audio(&id)
}

#[tauri::command]
pub fn credential_set(id: String, endpoint: String, secret: String) -> Result<(), String> {
    providers::validate_endpoint(&endpoint, false)?;
    credentials::set(&id, &endpoint, &secret)
}

#[tauri::command]
pub fn credential_status(id: String, endpoint: String) -> Result<bool, String> {
    Ok(credentials::get(&id, &endpoint)?.is_some())
}

#[tauri::command]
pub async fn model_discover(
    state: tauri::State<'_, AppState>,
    model: Model,
) -> Result<Vec<String>, String> {
    providers::models(&state.client, &model).await
}

#[tauri::command]
pub async fn assistant_request(
    state: tauri::State<'_, AppState>,
    model: Model,
    messages: Vec<Value>,
    request_id: String,
) -> Result<String, String> {
    let (handle, registration) = AbortHandle::new_pair();
    lock(&state.requests)?.insert(request_id.clone(), handle);
    let response = Abortable::new(
        providers::chat(&state.client, &model, messages),
        registration,
    )
    .await;
    lock(&state.requests)?.remove(&request_id);
    response.map_err(|_| "Response stopped. Your message is saved.".to_string())?
}

#[tauri::command]
pub fn request_cancel(state: tauri::State<AppState>, request_id: String) -> Result<(), String> {
    if let Some(handle) = lock(&state.requests)?.remove(&request_id) {
        handle.abort();
    }
    Ok(())
}

#[tauri::command]
pub fn wave_preferences(
    app: tauri::AppHandle,
    colour: bool,
    reduced_motion: bool,
) -> Result<(), String> {
    app.emit_to(
        "overlay",
        "wave-preferences",
        json!({"colour":colour,"reducedMotion":reduced_motion}),
    )
    .map_err(|_| "Could not update the voice indicator.".into())
}

#[tauri::command]
pub async fn transcribe_request(
    state: tauri::State<'_, AppState>,
    model: Model,
    id: String,
    language: String,
) -> Result<String, String> {
    let (mime, audio) = lock(&state.store)?.audio(&id)?;
    providers::transcribe(&state.client, &model, audio, &mime, &language).await
}

pub fn position_overlay(app: &tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("overlay") {
        if let Ok(Some(monitor)) = window.current_monitor() {
            let scale = monitor.scale_factor();
            let size = monitor.size().to_logical::<f64>(scale);
            let position = monitor.position().to_logical::<f64>(scale);
            let _ = window.set_position(tauri::LogicalPosition::new(
                position.x + (size.width - 320.0) / 2.0,
                position.y + size.height - 154.0,
            ));
        }
        window
            .set_ignore_cursor_events(true)
            .map_err(|_| "Could not make the voice indicator click-through.")?;
        window
            .show()
            .map_err(|_| "Could not show the voice indicator.")?;
    }
    Ok(())
}

#[tauri::command]
pub async fn capture_start(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    if state
        .capture_starting
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Err("A recording is already active.".into());
    }
    let result = async {
        if lock(&state.capture)?.is_some() {
            return Err("A recording is already active.".to_string());
        }
        state.capture_generation.fetch_add(1, Ordering::AcqRel);
        let capture_app = app.clone();
        let capture =
            tauri::async_runtime::spawn_blocking(move || audio::Capture::start(capture_app))
                .await
                .map_err(|_| "Could not initialize the microphone.")??;
        if let Err(error) = position_overlay(&app) {
            capture.cancel();
            return Err(error);
        }
        *lock(&state.capture)? = Some(capture);
        #[cfg(feature = "diagnostics")]
        crate::diagnostics::capture_started(&app);
        Ok(())
    }
    .await;
    state.capture_starting.store(false, Ordering::Release);
    result?;
    let _ = app.emit_to("overlay", "voice-state", "listening");
    Ok(())
}

#[tauri::command]
pub async fn capture_stop(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    cancel: bool,
) -> Result<Option<Value>, String> {
    let capture = lock(&state.capture)?.take();
    let _ = app.emit_to("overlay", "voice-state", "idle");
    if let Some(window) = app.get_webview_window("overlay") {
        let _ = window.hide();
    }
    let Some(capture) = capture else {
        return Ok(None);
    };
    if cancel {
        capture.cancel();
        return Ok(None);
    }
    let result = tauri::async_runtime::spawn_blocking(move || capture.finish())
        .await
        .map_err(|_| "Could not finish microphone capture.")?;
    let captured = result?;
    let id = uuid::Uuid::new_v4().to_string();
    lock(&state.store)?.put_audio(&id, "audio/wav", &captured.wav)?;
    #[cfg(feature = "diagnostics")]
    crate::diagnostics::capture_saved(&app, &id, &captured.wav, captured.seconds);
    Ok(Some(
        json!({"id":id,"seconds":captured.seconds,"size":captured.wav.len()}),
    ))
}

#[tauri::command]
pub fn shortcut_set(
    app: tauri::AppHandle,
    state: tauri::State<AppState>,
    shortcut: String,
) -> Result<(), String> {
    let parsed = shortcut
        .parse::<tauri_plugin_global_shortcut::Shortcut>()
        .map_err(|_| "This keyboard shortcut is not supported by your operating system.")?;
    let mut current = lock(&state.shortcut)?;
    if *current == shortcut {
        return Ok(());
    }
    app.global_shortcut()
        .register(parsed)
        .map_err(|_| "This shortcut is already in use. Choose a different combination.")?;
    if !current.is_empty() {
        let _ = app.global_shortcut().unregister(current.as_str());
    }
    *current = shortcut;
    #[cfg(feature = "diagnostics")]
    crate::diagnostics::shortcut_registered(&app, &current);
    Ok(())
}

#[tauri::command]
pub fn overlay_ready(
    app: tauri::AppHandle,
    state: tauri::State<AppState>,
) -> Result<Value, String> {
    if let Some(window) = app.get_webview_window("overlay") {
        window
            .set_ignore_cursor_events(true)
            .map_err(|_| "Could not initialize the voice indicator.")?;
        window
            .set_shadow(false)
            .map_err(|_| "Could not remove the voice indicator frame.")?;
    }
    let workspace = lock(&state.store)?.load()?.unwrap_or(Value::Null);
    Ok(json!({
        "listening": lock(&state.capture)?.is_some(),
        "theme": workspace["settings"]["theme"].as_str().unwrap_or("auto"),
        "colour": workspace["settings"]["colour"].as_bool().unwrap_or(true),
        "reducedMotion": workspace["settings"]["reducedMotion"].as_bool().unwrap_or(false)
    }))
}

#[tauri::command]
pub fn theme_set(app: tauri::AppHandle, theme: String) -> Result<(), String> {
    let native = match theme.as_str() {
        "light" => Some(tauri::Theme::Light),
        "dark" => Some(tauri::Theme::Dark),
        _ => None,
    };
    if let Some(window) = app.get_webview_window("main") {
        window
            .set_theme(native)
            .map_err(|_| "Could not update the window appearance.")?;
    }
    let _ = app.emit_to("overlay", "theme-changed", theme);
    Ok(())
}

#[tauri::command]
pub fn clipboard_write(text: String) -> Result<(), String> {
    arboard::Clipboard::new()
        .and_then(|mut clipboard| clipboard.set_text(text))
        .map_err(|_| "Could not copy text to the clipboard.".into())
}

#[tauri::command]
pub async fn transcript_deliver(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    text: String,
    paste: bool,
) -> Result<(), String> {
    let generation = state
        .capture_generation
        .load(std::sync::atomic::Ordering::Acquire);
    if paste
        && (lock(&state.capture)?.is_some()
            || state
                .capture_starting
                .load(std::sync::atomic::Ordering::Acquire))
    {
        return Err(
            "The transcript is saved. Paste was skipped because another recording has started."
                .into(),
        );
    }
    clipboard_write(text)?;
    if paste {
        tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
            crate::text_delivery::wait_for_shortcut_release()?;
            let current = app.state::<AppState>();
            if current.capture_generation.load(std::sync::atomic::Ordering::Acquire) != generation || lock(&current.capture)?.is_some() || current.capture_starting.load(std::sync::atomic::Ordering::Acquire) {
                return Err("The transcript is saved. Insertion was skipped because another recording started.".into());
            }
            crate::text_delivery::paste_from_clipboard()
        }).await.map_err(|_| "Text insertion was interrupted. The transcript is copied.")??;
    }
    Ok(())
}

#[tauri::command]
pub async fn file_save(name: String, data: String) -> Result<bool, String> {
    let bytes = STANDARD
        .decode(data)
        .map_err(|_| "Could not encode this export.")?;
    let destination = rfd::AsyncFileDialog::new()
        .set_file_name(name)
        .save_file()
        .await;
    let Some(destination) = destination else {
        return Ok(false);
    };
    std::fs::write(destination.path(), bytes).map_err(|_| "Could not save the exported file.")?;
    Ok(true)
}
