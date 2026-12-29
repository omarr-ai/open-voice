(function (root) {
  "use strict";
  root.OpenVoiceViews ||= {};
  root.OpenVoiceViews.modelsView = function (context) {
    const { data, modelFilter, icon, esc } = context;

    const items = data.models.filter(
      (item) => modelFilter === "all" || item.kind === modelFilter,
    );
    return `<div class="section-heading" style="margin-top:4px"><div class="page-intro" style="margin:0"><h1>The right model for your voice.</h1><p>Choose what transcribes, thinks, and speaks.</p></div><button type="button" class="button secondary" data-action="new-model">${icon("plus")}Add model</button></div><div class="filters" style="margin:24px 0 20px">${[
      ["all", "All models"],
      ["transcription", "Transcription"],
      ["assistant", "Assistant"],
      ["voice", "Voice"],
    ]
      .map(
        ([id, title]) =>
          `<button type="button" class="chip${modelFilter === id ? " active" : ""}" data-action="model-filter" data-id="${id}">${title}</button>`,
      )
      .join(
        "",
      )}</div><div class="model-grid">${items.map((item) => `<article class="model-card${data.settings.assistantModel === item.id || data.settings.transcriptionModel === item.id ? " selected" : ""}"><div class="template-top">${icon(item.kind === "transcription" ? "mic" : item.kind === "voice" ? "speaker" : "models")}<span class="grow"></span><span class="tag${item.connected ? " teal" : ""}">${item.connected ? (item.checkedAt ? "Discovered" : "Configured") : item.id === "preview" ? "Preview only" : "Not connected"}</span></div><div><h3>${esc(item.name)}</h3><p>${esc(item.provider)}<br>${item.kind === "transcription" ? "Speech to text" : item.kind === "voice" ? "Text to speech" : "Questions and writing"}</p></div><div class="button-row">${!item.builtin ? `<button type="button" class="button secondary" data-action="configure-model" data-id="${esc(item.id)}">Configure</button>` : ""}<button type="button" class="button ${data.settings.assistantModel === item.id || data.settings.transcriptionModel === item.id ? "teal" : "secondary"}" data-action="select-model" data-id="${esc(item.id)}">${data.settings.assistantModel === item.id || data.settings.transcriptionModel === item.id ? icon("check") + " Selected" : "Use model"}</button></div></article>`).join("")}</div><div class="helper-box">Connect models you already run with Ollama, LM Studio, whisper.cpp, or a compatible server. Speech recognition and assistant models are selected independently. Local connections never fall back to the cloud.</div>`;
  };
})(window);
