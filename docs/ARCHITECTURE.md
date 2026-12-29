# Architecture

## Startup lifecycle

Configured windows use `create: false`. The setup hook opens the workspace database, registers all managed backend services, and installs the tray before building either WebView from its configuration. This ordering ensures that workspace and overlay commands always have their managed state, including on fast launches with a cached WebView profile.

## Boundaries

The main webview renders the workspace. A second transparent, non-focusing window renders the voice waveform. Neither window loads remote content. A restrictive content security policy blocks renderer network connections to model providers.

The desktop bridge exposes narrow operations through Tauri commands. Rust owns microphone capture, global shortcuts, model networking, clipboard delivery, save dialogs, SQLite, and credential access.

Read aloud uses the operating system's installed voices. Windows passes text through standard input to a constant system speech script; macOS uses its native `say` utility. User text is never interpolated into executable command text. Escape stops playback.

## Recording path

1. A global shortcut emits press and release events to the main workspace controller.
2. Rust starts the default microphone through CPAL. The indicator window appears without stealing input focus.
3. Voice levels update the waveform. Amplitude and signal-difference measurements drive its animation; the UI is an indicator rather than a calibrated spectrum analyzer.
4. Release stops capture. A windowed-sinc low-pass conversion produces 16 kHz mono PCM WAV.
5. Audio is saved in SQLite before workspace metadata is updated.
6. If automatic transcription is enabled, the selected speech provider receives the recording. Auto language omits the provider's language parameter.
7. The transcript is saved and optionally copied or pasted. Audio remains saved if inference fails.

## Model transport

Speech and assistant connections are independent. OpenRouter uses its dedicated JSON/base64 transcription API. Compatible local speech servers use multipart uploads. whisper.cpp uses `/inference`. Assistant requests use `/chat/completions`.

Local mode permits loopback addresses only. HTTP is allowed only for loopback servers; remote providers require HTTPS. Redirects and automatic proxies are disabled. No cloud fallback, model download, telemetry, or remote logging is configured.

Credentials are scoped to a connection's ID and endpoint hash. OpenRouter connections share a credential only for the exact `https://openrouter.ai/api/v1` endpoint. Changing another provider's URL cannot reuse the old URL's credential.

## Persistence

SQLite uses WAL mode. Workspace metadata occupies a versioned JSON document, and recording audio is stored separately as blobs. Renderer saves are serialized to prevent older asynchronous saves from overwriting newer changes.

The database is local and is not application-encrypted. Operating system credential storage protects API keys separately. Database and audio exports do not contain API keys.

## Performance choices

The app uses the system webview, a small dependency-free interface at runtime, and a Rust core. Native capture runs on its own thread. A bounded capture avoids unbounded audio growth. Release builds use thin LTO and stripped symbols. Startup time and memory must be measured on actual hardware; no performance numbers are claimed without measurements.

## Platform work

Windows and macOS share the implementation. Permission dialogs, accessibility-based text insertion, code signing, installation, global shortcut conflicts, and audio devices require target-platform testing. A successful Windows build is not evidence that a macOS installer has been verified.
