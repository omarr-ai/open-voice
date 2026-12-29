(function (root) {
  "use strict";
  root.OpenVoiceViews ||= {};
  root.OpenVoiceViews.recordingView = function (context) {
    const {
      data,
      filter,
      query,
      currentRecording,
      duration,
      editingTranscript,
      playback,
      button,
      esc,
      icon,
      date,
      clock,
      words,
      rows,
      empty,
    } = context;

    const records = data.recordings.filter(
      (item) =>
        (filter === "all" ||
          (filter === "imported"
            ? item.kind === "imported"
            : filter === "recorded"
              ? !item.sample && item.kind === "dictation"
              : item.sample)) &&
        `${item.title} ${item.transcript}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    );
    const selected = currentRecording();
    const summary = `<div class="summary-card"><div class="summary-title">${icon("audio")}<strong>Your recordings</strong><div class="grow"></div><span class="count">${data.recordings.length} saved</span>${button("import-audio", "upload", "Import audio")}${button("record", "plus", "New recording")}</div><div class="filters">${[
      ["all", "All voices"],
      ["recorded", "Recorded"],
      ["imported", "Imported"],
      ["samples", "Samples"],
    ]
      .map(
        ([id, label]) =>
          `<button type="button" class="chip${filter === id ? " active" : ""}" data-action="recording-filter" data-id="${id}">${label}</button>`,
      )
      .join(
        "",
      )}<label class="search">${icon("search")}<input id="recording-search" placeholder="Search recordings" aria-label="Search recordings" value="${esc(query)}"></label></div></div>`;
    let detail = "";
    if (selected && !query && filter === "all") {
      const applied = data.templates.find(
        (item) => item.id === selected.templateId,
      );
      const hasAudio = !!selected.hasAudio;
      const peaks =
        playback.peaks ||
        new Array(window.OpenVoiceAudioPlayer.peakCount).fill(0);
      const bars = peaks
        .map(
          (peak) =>
            '<i style="height:' + (3 + peak * 29).toFixed(1) + 'px"></i>',
        )
        .join("");
      detail = `<article class="card"><div class="card-header"><h2>${esc(selected.title)}</h2>${button("edit-title", "edit", "Rename recording")}${button("copy-transcript", "copy", "Copy transcript")}${button("delete-recording", "trash", "Delete recording")}${button("download-audio", "download", "Download audio", !hasAudio ? "disabled" : "")}</div><div class="card-body"><div class="card-subtitle"><span>${date(selected.createdAt)} · ${clock(selected.createdAt)}</span><span>·</span><span>${duration(selected.seconds || 0)}</span><span>·</span><span>${words(selected.transcript)} words</span>${selected.sample ? '<span class="tag sample">Sample</span>' : ""}${applied ? `<span class="tag teal">Template ${applied.number} · ${esc(applied.name)}</span>` : ""}</div><div class="audio-player" data-audio-recording="${esc(selected.id)}"><button type="button" class="play-audio" data-action="play-audio" ${!hasAudio ? 'disabled title="Record or import audio to play"' : ""} aria-label="${playback.playing ? "Pause recording" : "Play recording"}">${icon(playback.playing ? "pause" : "play")}</button><div class="audio-timeline" data-audio-seek role="slider" tabindex="${hasAudio ? "0" : "-1"}" aria-label="Recording playback position" aria-disabled="${!hasAudio}" aria-valuemin="0" aria-valuemax="${Math.ceil(playback.duration)}" aria-valuenow="${Math.floor(playback.currentTime)}" aria-valuetext="${duration(playback.currentTime)} of ${duration(playback.duration)}" style="--playback-progress:${(playback.progress * 100).toFixed(3)}%"><div class="audio-bars" data-audio-bars aria-hidden="true">${bars}</div><div class="audio-played" aria-hidden="true"><div class="audio-bars" data-audio-bars>${bars}</div></div><i class="audio-playhead" aria-hidden="true"></i></div><span class="time audio-time" data-audio-time>${duration(playback.currentTime)} / ${duration(playback.duration)}</span></div>${editingTranscript ? `<textarea class="transcript editor" id="transcript-editor" aria-label="Edit transcript">${esc(selected.transcript)}</textarea><div class="button-row" style="margin-top:12px"><button type="button" class="button" data-action="save-transcript">Save transcript</button><button type="button" class="button secondary" data-action="cancel-transcript">Cancel</button></div>` : selected.transcript ? `<div class="transcript" dir="auto">${esc(selected.transcript)}</div>` : `<div class="transcript muted">Your audio is saved. Add a transcript, or connect a transcription model to turn it into text.</div>`}${selected.originalTranscript && selected.originalTranscript !== selected.transcript ? `<details class="original-transcript"><summary>Original transcript</summary><div class="transcript" dir="auto">${esc(selected.originalTranscript)}</div></details>` : ""}<div class="transcript-note"><span>${selected.sample ? "An example of how your dictation can look." : "Audio stored locally on this device."}</span><span class="button-row"><button type="button" class="text-button" data-action="edit-transcript">${selected.transcript ? "Edit text" : "Add text"}</button>${hasAudio ? '<button type="button" class="text-button" data-action="transcribe">Transcribe</button>' : ""}<button type="button" class="text-button" data-action="use-in-chat">Use in chat ↗</button></span></div></div></article>`;
    }
    return (
      summary +
      detail +
      `<div class="section-heading"><h2>${query ? "Search results" : "Recent recordings"}</h2><button type="button" class="text-button" data-action="import-audio">Import audio</button></div><div class="recording-list">${records.length ? rows(records) : empty("audio", "A little space for your voice", query ? "No recordings match your search." : "Record your first thought, or import an audio file.", "record", "Start recording")}</div>`
    );
  };
})(window);
