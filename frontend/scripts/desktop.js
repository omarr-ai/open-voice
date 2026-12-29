/** Narrow bridge between the workspace UI and privileged desktop operations. */
(function (root) {
  "use strict";
  if (!root.__TAURI__) return;

  const { invoke } = root.__TAURI__.core;
  const { listen } = root.__TAURI__.event;
  let pendingSave = Promise.resolve();

  async function encodeBlob(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 8192) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    }
    return btoa(binary);
  }

  function decodeBlob({ data, mime }) {
    const binary = atob(data);
    const bytes = Uint8Array.from(binary, (character) =>
      character.charCodeAt(0),
    );
    return new Blob([bytes], { type: mime });
  }

  root.OpenVoiceNative = Object.freeze({
    loadWorkspace: () => invoke("workspace_load"),
    saveWorkspace(workspace) {
      const snapshot = structuredClone(workspace);
      const save = pendingSave
        .catch(() => {})
        .then(() => invoke("workspace_save", { workspace: snapshot }));
      pendingSave = save;
      return save;
    },
    async storeAudio(id, blob) {
      return invoke("audio_put", {
        id,
        mime: blob.type || "audio/wav",
        data: await encodeBlob(blob),
      });
    },
    getAudio: async (id) => decodeBlob(await invoke("audio_get", { id })),
    deleteAudio: (id) => invoke("audio_delete", { id }),
    setCredential: (id, endpoint, secret) =>
      invoke("credential_set", { id, endpoint, secret }),
    hasCredential: (id, endpoint) =>
      invoke("credential_status", { id, endpoint }),
    discoverModels: (model) => invoke("model_discover", { model }),
    chat: (model, messages, requestId = crypto.randomUUID()) =>
      invoke("assistant_request", { model, messages, requestId }),
    cancelRequest: (requestId) => invoke("request_cancel", { requestId }),
    setWavePreferences: (colour, reducedMotion) =>
      invoke("wave_preferences", { colour, reducedMotion }),
    transcribe: (model, id, language) =>
      invoke("transcribe_request", { model, id, language }),
    startCapture: () => invoke("capture_start"),
    stopCapture: (cancel = false) => invoke("capture_stop", { cancel }),
    setShortcut: (shortcut) => invoke("shortcut_set", { shortcut }),
    setTheme: (theme) => invoke("theme_set", { theme }),
    copyText: (text) => invoke("clipboard_write", { text }),
    speak: (text) => invoke("speech_say", { text }),
    stopSpeech: () => invoke("speech_stop"),
    deliverTranscript: (text, paste) =>
      invoke("transcript_deliver", { text, paste }),
    saveFile: async (blob, name) =>
      invoke("file_save", { name, data: await encodeBlob(blob) }),
    listen: (event, callback) =>
      listen(event, ({ payload }) => callback(payload)),
  });
})(window);
