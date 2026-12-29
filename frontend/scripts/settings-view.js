/** Settings markup; persistence and desktop actions are handled by the controller. */
(function (root) {
  "use strict";
  const escape = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (character) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[character],
    );
  const field = (title, description, control) =>
    `<div class="setting-row"><div><div class="setting-title">${title}</div><div class="setting-description">${description}</div></div><div class="setting-control">${control}</div></div>`;
  const options = (values, selected) =>
    values
      .map(
        ([value, label]) =>
          `<option value="${escape(value)}" ${value === selected ? "selected" : ""}>${escape(label)}</option>`,
      )
      .join("");
  const select = (name, values, selected, label) =>
    `<select class="field-select" data-setting="${name}" aria-label="${label}">${options(values, selected)}</select>`;
  const toggle = (name, checked, label) =>
    `<input type="checkbox" class="switch" data-setting="${name}" aria-label="${label}" ${checked ? "checked" : ""}>`;

  function render(data, shortcut) {
    const { settings, models } = data;
    const modelChoices = (kind) => [
      ["", "Choose a model"],
      ...models
        .filter((model) => model.kind === kind)
        .map((model) => [
          model.id,
          `${model.name}${model.connected ? "" : " · configure first"}`,
        ]),
    ];
    return `<div class="page-intro"><h1>Make yourself at home.</h1><p>Your preferences, your shortcuts, your voice.</p></div>
      <section class="card settings-card"><h2>Appearance</h2>
        ${field(
          "Theme",
          "Auto follows your system appearance.",
          select(
            "theme",
            [
              ["auto", "Auto · system"],
              ["dark", "Dark"],
              ["light", "Light"],
            ],
            settings.theme,
            "Theme",
          ),
        )}
      </section>
      <section class="card settings-card"><h2>General</h2>
        ${field("Your name", "A familiar name for your workspace.", `<input class="field-input" data-setting="name" value="${escape(settings.name)}" maxlength="50" aria-label="Your name">`)}
        ${field("Voice shortcut", "Hold to record from any app. Release to finish.", shortcut)}
        ${field(
          "Spoken language",
          "Auto detects the language. Choose a language to give the speech model a hint.",
          select(
            "spokenLanguage",
            [
              ["auto", "Auto · detect language"],
              ["en", "English"],
              ["ar", "Arabic"],
              ["fr", "French"],
              ["de", "German"],
              ["es", "Spanish"],
              ["it", "Italian"],
              ["pt", "Portuguese"],
              ["tr", "Turkish"],
              ["hi", "Hindi"],
              ["ja", "Japanese"],
              ["ko", "Korean"],
              ["zh", "Chinese"],
            ],
            settings.spokenLanguage,
            "Spoken language",
          ),
        )}
        ${field("Transcribe after recording", "Keep the audio and turn it into text with your selected speech model.", toggle("autoTranscribe", settings.autoTranscribe, "Transcribe after recording"))}
        ${field("Copy completed transcripts", "Put the transcript on your clipboard, ready to paste into your current app.", toggle("copyTranscripts", settings.copyTranscripts, "Copy completed transcripts"))}
        ${field("Paste into the active app", "After a shortcut recording, paste the completed transcript wherever you are typing. On macOS, allow Accessibility access.", toggle("pasteTranscripts", settings.pasteTranscripts, "Paste into the active app"))}
      </section>
      <section class="card settings-card"><h2>Models & processing</h2>
        ${field("Speech recognition", "Choose a local speech model or a cloud provider.", select("transcriptionModel", modelChoices("transcription"), settings.transcriptionModel, "Speech recognition model"))}
        ${field("Assistant", "Choose which model answers questions and follows your templates.", select("assistantModel", modelChoices("assistant"), settings.assistantModel, "Assistant model"))}
        ${field("Use models on this device", "Connect Ollama, LM Studio, whisper.cpp, or another compatible local server. Local requests stay on this device, with no cloud fallback.", '<button type="button" class="button secondary" data-action="add-local-model">Connect local model</button>')}
        ${field("Cloud models", "Bring your own API key. Keys stay in your operating system credential store.", '<button type="button" class="button secondary" data-action="manage-models">Manage models</button>')}
      </section>
      <section class="card settings-card"><h2>Voice indicator</h2>
        ${field("Color follows your voice", "The matrix waveform responds to the microphone signal.", toggle("colour", settings.colour, "Color waveform"))}
        ${field("Reduced motion", "Use quieter animation with fewer moving details.", toggle("reducedMotion", settings.reducedMotion, "Reduce motion"))}
        ${field("Preview the waveform", "See the waveform with a sample signal.", '<button type="button" class="button secondary" data-action="preview-wave">Preview</button>')}
      </section>
      <section class="card settings-card"><h2>Workspace data</h2>
        ${field("Stored on this device", "Audio, messages, templates, and preferences are saved in your local desktop database.", '<span class="tag teal">Local workspace</span>')}
        ${field("Export workspace data", "Export text, templates, and settings as JSON. Download audio from each recording.", '<button type="button" class="button secondary" data-action="export-data">Export JSON</button>')}
        ${field("Import workspace data", "Bring your exported workspace into the desktop app. Existing items are kept.", '<button type="button" class="button secondary" data-action="import-workspace">Import JSON</button>')}
      </section>`;
  }

  root.OpenVoiceSettings = Object.freeze({ render });
})(window);
