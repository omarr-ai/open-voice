//! Opt-in integration evidence for real desktop startup, microphone, and shortcut checks.
//! This module is excluded from normal application builds.

use crate::storage;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    io::Cursor,
    path::PathBuf,
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{Manager, WebviewWindow};

pub const SHORTCUT: &str = "Control+Alt+F9";
const STARTUP_PROFILE: &str = "startup-profile-sentinel";
const STARTUP_TEMPLATE: &str = "startup-template-sentinel";

pub struct Session {
    pub directory: PathBuf,
    report_path: PathBuf,
    report: Mutex<Value>,
}

impl Session {
    pub fn requested() -> Result<Option<Self>, String> {
        let arguments: Vec<String> = std::env::args().collect();
        let Some(index) = arguments.iter().position(|argument| {
            matches!(argument.as_str(), "--verify-windows" | "--verify-startup")
        }) else {
            return Ok(None);
        };
        let startup_only = arguments[index] == "--verify-startup";
        let path = arguments
            .get(index + 1)
            .ok_or("Provide an absolute JSON report path after the verification option.")?;
        let report_path = PathBuf::from(path);
        if !report_path.is_absolute()
            || report_path
                .extension()
                .and_then(|extension| extension.to_str())
                != Some("json")
        {
            return Err("The verification report must use an absolute .json path.".into());
        }
        let parent = report_path
            .parent()
            .ok_or("The report needs a parent directory.")?;
        std::fs::create_dir_all(parent)
            .map_err(|_| "Could not create the verification report directory.")?;
        let reuse = arguments
            .iter()
            .any(|argument| argument == "--reuse-startup");
        if reuse && !startup_only {
            return Err("--reuse-startup requires --verify-startup.".into());
        }
        let directory = if reuse {
            let previous: Value = serde_json::from_slice(
                &std::fs::read(&report_path)
                    .map_err(|_| "Could not read the previous startup report.")?,
            )
            .map_err(|_| "The previous startup report is invalid.")?;
            let directory = previous["storageDirectory"]
                .as_str()
                .map(PathBuf::from)
                .ok_or("The previous report has no isolated storage directory.")?;
            let canonical_directory = directory
                .canonicalize()
                .map_err(|_| "The previous isolated storage directory is unavailable.")?;
            let parent = parent
                .canonicalize()
                .map_err(|_| "The startup report directory is unavailable.")?;
            if previous["mode"] != "startup"
                || previous["isolatedWorkspace"] != true
                || canonical_directory.parent() != Some(parent.as_path())
                || !canonical_directory
                    .file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(|name| name.starts_with("windows-session-"))
                || !directory.join("workspace.sqlite3").is_file()
            {
                return Err("Reuse requires a previous isolated startup session in the same report directory.".into());
            }
            directory
        } else {
            let directory = parent.join(format!("windows-session-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&directory)
                .map_err(|_| "Could not create isolated verification storage.")?;
            directory
        };
        let report = json!({
            "version": 1,
            "mode": if startup_only { "startup" } else { "windows" },
            "startedAtUnixMs": now_ms(),
            "status": "starting",
            "testShortcut": SHORTCUT,
            "isolatedWorkspace": true,
            "profileReused": reuse,
            "storageDirectory": directory,
            "instructions": if startup_only {
                "The real desktop renderers and native workspace commands are checked automatically. The app exits after the result is saved. No recording or model request is started."
            } else {
                "Leave the test app running. In another app, hold Control+Alt+F9, say: Open Voice makes it easy to capture a clear thought, then release F9. The microphone starts only when you press the shortcut."
            },
            "mainRendererReady": false,
            "overlayRendererReady": false,
            "workspacePreserved": false,
            "shortcut": { "registered": false, "pressed": 0, "released": 0, "pressedOutsideMainWindow": false },
            "microphone": { "started": false, "levelEvents": 0, "audibleLevelEvents": 0, "peakLevel": 0.0 },
            "canvas": { "samples": 0, "nonzeroFrames": 0, "changedFrames": 0, "edgeAlphaMax": 0, "maxAlpha": 0 },
            "capture": null,
            "transcription": null,
            "errors": []
        });
        let session = Self {
            directory,
            report_path,
            report: Mutex::new(report),
        };
        session.persist()?;
        Ok(Some(session))
    }

    fn persist(&self) -> Result<(), String> {
        let report = self
            .report
            .lock()
            .map_err(|_| "Verification report access was interrupted.")?;
        let text = serde_json::to_vec_pretty(&*report)
            .map_err(|_| "Could not encode the verification report.")?;
        let temporary = self.report_path.with_extension("json.tmp");
        std::fs::write(&temporary, text).map_err(|_| "Could not write the verification report.")?;
        std::fs::rename(temporary, &self.report_path)
            .map_err(|_| "Could not commit the verification report.".into())
    }

    fn update(&self, change: impl FnOnce(&mut Value)) {
        if let Ok(mut report) = self.report.lock() {
            change(&mut report);
            report["updatedAtUnixMs"] = json!(now_ms());
            update_result(&mut report);
        }
        let _ = self.persist();
    }

    pub fn seed_store(&self, store: &mut storage::Store) -> Result<(), String> {
        if self.is_startup_only()
            && let Some(workspace) = store.load()?
        {
            if !startup_workspace_preserved(&workspace) {
                return Err(
                    "The isolated startup workspace did not preserve its profile and template."
                        .into(),
                );
            }
            return Ok(());
        }
        let mut workspace = json!({
            "version":1,
            "settings":{
                "name":"Windows test",
                "shortcut":SHORTCUT,
                "shortcutCode":"F9",
                "assistantModel":"cloud-assistant",
                "transcriptionModel":"cloud-speech",
                "autoTranscribe":true,
                "copyTranscripts":false,
                "pasteTranscripts":false,
                "spokenLanguage":"auto",
                "theme":"auto",
                "colour":true,
                "reducedMotion":false
            },
            "templates":[],
            "recordings":[],
            "conversations":[],
            "activeTemplate":null,
            "models":[
                {"id":"cloud-speech","name":"GPT Transcribe","kind":"transcription","provider":"OpenRouter","preset":"openrouter","transport":"cloud","model":"openai/gpt-transcribe","endpoint":"https://openrouter.ai/api/v1","connected":true},
                {"id":"cloud-assistant","name":"GPT 4.1 Mini","kind":"assistant","provider":"OpenRouter","preset":"openrouter","transport":"cloud","model":"openai/gpt-4.1-mini","endpoint":"https://openrouter.ai/api/v1","connected":true}
            ]
        });
        if self.is_startup_only() {
            workspace["settings"]["autoTranscribe"] = json!(false);
            workspace["settings"]["assistantModel"] = json!("");
            workspace["settings"]["transcriptionModel"] = json!("");
            workspace["models"] = json!([]);
            workspace["profile"] = json!({ "id": STARTUP_PROFILE });
            workspace["templates"] = json!([{
                "id": STARTUP_TEMPLATE,
                "name": "Startup preservation check",
                "context": "Preserve this context across desktop startup.",
                "number": 1
            }]);
        }
        store.save(&workspace)
    }

    fn is_startup_only(&self) -> bool {
        self.report
            .lock()
            .is_ok_and(|report| report["mode"] == "startup")
    }

    fn startup_exit_code(&self) -> Option<i32> {
        let report = self.report.lock().ok()?;
        if report["mode"] != "startup" {
            return None;
        }
        match report["status"].as_str()? {
            "passed" => Some(0),
            "failed" => Some(1),
            _ => None,
        }
    }

    pub fn configure_context(&self, context: &mut tauri::Context<tauri::Wry>) {
        let profile = self.directory.join("webview");
        for window in &mut context.config_mut().app.windows {
            window.data_directory = Some(profile.clone());
            if window.label == "main" {
                window.title = "Open Voice — Windows verification".into();
            }
        }
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or_default()
}

fn increment(value: &mut Value, key: &str) {
    value[key] = json!(value[key].as_u64().unwrap_or(0) + 1);
}

fn startup_workspace_preserved(workspace: &Value) -> bool {
    workspace["version"] == 1
        && workspace["settings"]["name"] == "Windows test"
        && workspace["settings"]["shortcut"] == SHORTCUT
        && workspace["settings"]["autoTranscribe"] == false
        && workspace["models"].as_array().is_some_and(Vec::is_empty)
        && workspace["profile"]["id"] == STARTUP_PROFILE
        && workspace["templates"].as_array().is_some_and(|templates| {
            templates.iter().any(|template| {
                template["id"] == STARTUP_TEMPLATE
                    && template["name"] == "Startup preservation check"
                    && template["context"] == "Preserve this context across desktop startup."
            })
        })
}

fn update_result(report: &mut Value) {
    if report["mode"] == "startup" {
        let errors_empty = report["errors"]
            .as_array()
            .is_some_and(|errors| errors.is_empty());
        let microphone_idle = report["microphone"]["started"] == false;
        report["checks"] = json!({
            "mainRendererReady": report["mainRendererReady"] == true,
            "overlayRendererReady": report["overlayRendererReady"] == true,
            "shortcutRegistered": report["shortcut"]["registered"] == true,
            "workspacePreserved": report["workspacePreserved"] == true,
            "noRendererErrors": errors_empty,
            "microphoneNotStarted": microphone_idle
        });
        report["status"] = if !errors_empty || !microphone_idle {
            json!("failed")
        } else if report["checks"]
            .as_object()
            .is_some_and(|checks| checks.values().all(|passed| passed == true))
        {
            json!("passed")
        } else {
            json!("starting")
        };
        return;
    }
    if report["transcription"].is_null() {
        return;
    }
    let checks = json!({
        "mainRendererReady": report["mainRendererReady"] == true,
        "overlayRendererReady": report["overlayRendererReady"] == true,
        "shortcutRegistered": report["shortcut"]["registered"] == true,
        "shortcutPressedAndReleased": report["shortcut"]["pressed"].as_u64().unwrap_or(0) > 0 && report["shortcut"]["released"].as_u64().unwrap_or(0) > 0,
        "shortcutWorkedOutsideMainWindow": report["shortcut"]["pressedOutsideMainWindow"] == true,
        "microphoneProducedAudio": report["capture"]["peak"].as_f64().unwrap_or(0.0) > 0.001,
        "voiceLevelEvents": report["microphone"]["audibleLevelEvents"].as_u64().unwrap_or(0) > 0,
        "waveformRendered": report["canvas"]["nonzeroFrames"].as_u64().unwrap_or(0) > 0,
        "waveformChanged": report["canvas"]["changedFrames"].as_u64().unwrap_or(0) > 0,
        "canvasEdgesTransparent": report["canvas"]["edgeAlphaMax"].as_u64().unwrap_or(255) == 0,
        "overlayUndecorated": report["overlay"]["decorated"] == false,
        "overlayShadowDisabled": report["overlay"]["shadowConfigured"] == false,
        "overlayBackgroundTransparent": report["overlay"]["backgroundConfigured"][3] == 0,
        "overlayDidNotTakeFocus": report["overlay"]["focusedDuringCapture"] == false,
        "wavIs16kMono": report["capture"]["sampleRate"] == 16000 && report["capture"]["channels"] == 1,
        "transcriptContainsTestPhrase": report["transcription"]["containsOpenVoice"] == true,
        "noRendererErrors": report["errors"].as_array().is_some_and(|errors| errors.is_empty())
    });
    report["checks"] = checks;
    report["status"] = if report["checks"]
        .as_object()
        .is_some_and(|checks| checks.values().all(|passed| passed == true))
    {
        json!("passed")
    } else {
        json!("completed-with-failed-checks")
    };
}

fn finish_startup(app: &tauri::AppHandle) {
    if let Some(session) = app.try_state::<Session>()
        && let Some(code) = session.startup_exit_code()
    {
        app.exit(code);
    }
}

pub fn startup_watchdog(app: &tauri::AppHandle) {
    if !app
        .try_state::<Session>()
        .is_some_and(|session| session.is_startup_only())
    {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(20));
        if let Some(session) = app.try_state::<Session>() {
            session.update(|report| {
                if report["status"] != "passed"
                    && let Some(errors) = report["errors"].as_array_mut()
                {
                    errors.push(json!({
                        "window": "startup",
                        "message": "The desktop workspace did not finish startup within 20 seconds."
                    }));
                }
            });
        }
        finish_startup(&app);
    });
}

pub fn shortcut_registered(app: &tauri::AppHandle, shortcut: &str) {
    if let Some(session) = app.try_state::<Session>() {
        session.update(|report| {
            report["shortcut"]["registered"] = json!(shortcut == SHORTCUT);
            report["status"] = json!("waiting-for-shortcut");
        });
    }
    finish_startup(app);
}

pub fn shortcut_event(app: &tauri::AppHandle, pressed: bool) {
    if let Some(session) = app.try_state::<Session>() {
        let outside = app
            .get_webview_window("main")
            .and_then(|window| window.is_focused().ok())
            .is_some_and(|focused| !focused);
        session.update(|report| {
            increment(
                &mut report["shortcut"],
                if pressed { "pressed" } else { "released" },
            );
            if pressed {
                report["shortcut"]["pressedOutsideMainWindow"] = json!(outside);
                report["status"] = json!("recording");
            } else {
                report["status"] = json!("finishing-capture");
            }
        });
    }
}

pub fn capture_started(app: &tauri::AppHandle) {
    if let Some(session) = app.try_state::<Session>() {
        let overlay = app.get_webview_window("overlay").map(|window| json!({
            "decorated":window.is_decorated().ok(),
            "resizable":window.is_resizable().ok(),
            "alwaysOnTop":window.is_always_on_top().ok(),
            "focusedDuringCapture":window.is_focused().ok(),
            "shadowConfigured":app.config().app.windows.iter().find(|window| window.label == "overlay").map(|window| window.shadow),
            "backgroundConfigured":app.config().app.windows.iter().find(|window| window.label == "overlay").and_then(|window| window.background_color).map(|color| vec![color.0,color.1,color.2,color.3])
        })).unwrap_or(Value::Null);
        session.update(|report| {
            report["microphone"]["started"] = json!(true);
            report["overlay"] = overlay;
        });
    }
}

pub fn voice_level(app: &tauri::AppHandle, level: f32) {
    if !level.is_finite() {
        return;
    }
    if let Some(session) = app.try_state::<Session>() {
        // Capture audio callbacks update counters only; disk I/O stays out of the audio thread.
        if let Ok(mut report) = session.report.lock() {
            increment(&mut report["microphone"], "levelEvents");
            if level > 0.02 {
                increment(&mut report["microphone"], "audibleLevelEvents");
            }
            report["microphone"]["peakLevel"] = json!(
                report["microphone"]["peakLevel"]
                    .as_f64()
                    .unwrap_or(0.0)
                    .max(level as f64)
            );
        }
    }
}

pub fn capture_saved(app: &tauri::AppHandle, id: &str, wav: &[u8], seconds: f64) {
    if let Some(session) = app.try_state::<Session>() {
        let details = hound::WavReader::new(Cursor::new(wav)).ok().map(|mut reader| {
            let spec = reader.spec();
            let (count, peak, energy) = reader.samples::<i16>().filter_map(Result::ok).fold((0_u64, 0.0_f64, 0.0_f64), |(count, peak, energy), sample| {
                let sample = sample as f64 / i16::MAX as f64;
                (count + 1, peak.max(sample.abs()), energy + sample * sample)
            });
            let rms = (energy / count.max(1) as f64).sqrt();
            json!({"id":id,"bytes":wav.len(),"seconds":seconds,"sampleRate":spec.sample_rate,"channels":spec.channels,"sampleCount":count,"peak":peak,"rms":rms})
        });
        let _ = std::fs::write(session.directory.join("test-recording.wav"), wav);
        session.update(|report| {
            report["capture"] = details.unwrap_or(Value::Null);
            report["status"] = json!("awaiting-transcript");
        });
    }
}

pub fn workspace_saved(app: &tauri::AppHandle, workspace: &Value) {
    if let Some(session) = app.try_state::<Session>()
        && session.is_startup_only()
    {
        session.update(|report| {
            let preserved = startup_workspace_preserved(workspace);
            report["workspacePreserved"] = json!(preserved);
            if !preserved && let Some(errors) = report["errors"].as_array_mut() {
                errors.push(json!({
                    "window": "main",
                    "message": "The renderer did not preserve the isolated profile and template."
                }));
            }
        });
        finish_startup(app);
        return;
    }
    if let Some(session) = app.try_state::<Session>()
        && let Some(recording) = workspace["recordings"].as_array().and_then(|recordings| {
            recordings.iter().find(|recording| {
                recording["transcript"]
                    .as_str()
                    .is_some_and(|text| !text.trim().is_empty())
            })
        })
    {
        let text = recording["transcript"].as_str().unwrap_or_default();
        let normalized = text.to_lowercase();
        let snippet = if text.contains("sk-or-v1-") {
            "[redacted]".to_string()
        } else {
            text.chars().take(500).collect()
        };
        session.update(|report| report["transcription"] = json!({"recordingId":recording["id"],"wordCount":text.split_whitespace().count(),"containsOpenVoice":normalized.contains("open voice"),"textSnippet":snippet}));
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RendererSample {
    kind: String,
    samples: Option<u64>,
    nonzero_frames: Option<u64>,
    changed_frames: Option<u64>,
    edge_alpha_max: Option<u8>,
    max_alpha: Option<u8>,
    error: Option<String>,
}

#[tauri::command]
pub fn diagnostics_renderer_sample(
    window: WebviewWindow,
    app: tauri::AppHandle,
    sample: RendererSample,
) -> Result<(), String> {
    let session = app
        .try_state::<Session>()
        .ok_or("No Windows verification session is active.")?;
    match (window.label(), sample.kind.as_str()) {
        ("main", "ready") => session.update(|report| report["mainRendererReady"] = json!(true)),
        ("overlay", "ready") => session.update(|report| report["overlayRendererReady"] = json!(true)),
        ("overlay", "canvas") => session.update(|report| report["canvas"] = json!({
            "samples":sample.samples.unwrap_or(0),"nonzeroFrames":sample.nonzero_frames.unwrap_or(0),"changedFrames":sample.changed_frames.unwrap_or(0),"edgeAlphaMax":sample.edge_alpha_max.unwrap_or(0),"maxAlpha":sample.max_alpha.unwrap_or(0)
        })),
        ("main" | "overlay", "error") => session.update(|report| {
            if let Some(errors) = report["errors"].as_array_mut() && errors.len() < 12 { errors.push(json!({"window":window.label(),"message":sample.error.unwrap_or_default().chars().take(300).collect::<String>()})); }
            report["status"] = json!("failed");
        }),
        _ => return Err("Unsupported verification sample.".into()),
    }
    finish_startup(&app);
    Ok(())
}

pub fn page_loaded(webview: &tauri::Webview, payload: &tauri::webview::PageLoadPayload<'_>) {
    if payload.event() != tauri::webview::PageLoadEvent::Finished
        || payload.url().scheme() == "about"
        || !matches!(webview.label(), "main" | "overlay")
        || webview.app_handle().try_state::<Session>().is_none()
    {
        return;
    }
    let label = serde_json::to_string(webview.label()).unwrap_or_default();
    let script = format!(
        "window.__OPEN_VOICE_DIAGNOSTICS_LABEL__ = {label};\n{}",
        include_str!("../../tests/desktop-harness.js")
    );
    let _ = webview.eval(&script);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn incomplete_evidence_never_passes() {
        let mut report = json!({"transcription":{"containsOpenVoice":true},"shortcut":{},"microphone":{},"canvas":{},"overlay":{},"capture":{}});
        update_result(&mut report);
        assert_eq!(report["status"], "completed-with-failed-checks");
    }

    #[test]
    fn startup_requires_both_renderers_and_native_shortcut() {
        let mut report = json!({
            "mode":"startup", "mainRendererReady":true, "overlayRendererReady":false,
            "shortcut":{"registered":true}, "microphone":{"started":false}, "errors":[],
            "workspacePreserved":true
        });
        update_result(&mut report);
        assert_eq!(report["status"], "starting");
        report["overlayRendererReady"] = json!(true);
        update_result(&mut report);
        assert_eq!(report["status"], "passed");
    }

    #[test]
    fn startup_error_cannot_be_hidden_by_ready_renderers() {
        let mut report = json!({
            "mode":"startup", "mainRendererReady":true, "overlayRendererReady":true,
            "shortcut":{"registered":true}, "microphone":{"started":false},
            "errors":[{"message":"Workspace initialization failed."}]
        });
        update_result(&mut report);
        assert_eq!(report["status"], "failed");
    }
}
