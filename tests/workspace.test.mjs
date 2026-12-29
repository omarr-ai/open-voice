import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import test from "node:test";
import { parseHTML } from "linkedom";

const frontend = new URL("../frontend/", import.meta.url);
const html = await readFile(new URL("index.html", frontend), "utf8");
const scriptPaths = [...html.matchAll(/<script src="([^"]+)"/g)]
  .map((match) => match[1])
  .filter(
    (path) => !path.endsWith("desktop.js") && !path.endsWith("waveform.js"),
  );
const scripts = await Promise.all(
  scriptPaths.map(async (path) => ({
    path,
    source: await readFile(new URL(path, frontend), "utf8"),
  })),
);
const settle = async () => {
  for (let index = 0; index < 8; index++) await new Promise(setImmediate);
};

async function createWorkspace(saved = null, nativeOverrides = {}) {
  const { window, document } = parseHTML(html);
  const calls = [];
  const listeners = new Map();
  let stored = saved;
  let systemDark = false;
  let changeAppearance;
  const dialog = document.querySelector("#dialog");
  Object.defineProperty(dialog, "open", {
    get() {
      return this.hasAttribute("open");
    },
  });
  dialog.showModal = () => dialog.setAttribute("open", "");
  dialog.close = () => dialog.removeAttribute("open");
  window.HTMLElement.prototype.focus = function () {};
  window.HTMLElement.prototype.setSelectionRange = function () {};
  window.HTMLElement.prototype.getBoundingClientRect = () => ({
    width: 260,
    height: 40,
    left: 0,
    top: 0,
    right: 260,
    bottom: 40,
  });
  Object.defineProperty(window.HTMLSelectElement.prototype, "value", {
    get() {
      const option =
        this.querySelector("option[selected]") || this.querySelector("option");
      return option?.getAttribute("value") ?? option?.textContent ?? "";
    },
    set(value) {
      this.querySelectorAll("option").forEach((option) =>
        option.toggleAttribute(
          "selected",
          (option.getAttribute("value") ?? option.textContent) === value,
        ),
      );
    },
    configurable: true,
  });
  window.OpenVoiceWave = class {
    constructor() {}
    setTheme() {}
    setColour() {}
    setReducedMotion() {}
    attachAnalyser() {}
    show() {}
    hide() {}
    feed() {}
    endSpeech() {}
    destroy() {}
  };
  window.OpenVoiceNative = {
    loadWorkspace: async () => structuredClone(stored),
    saveWorkspace: async (workspace) => {
      stored = structuredClone(workspace);
    },
    setTheme: async (theme) => calls.push({ action: "theme", theme }),
    setWavePreferences: async () => {},
    cancelRequest: async () => {},
    speak: async () => {},
    stopSpeech: async () => {},
    setShortcut: async (shortcut) => {
      if (shortcut === "Alt+Space") throw new Error("Shortcut is in use");
      calls.push({ action: "shortcut", shortcut });
    },
    listen: async (name, callback) => listeners.set(name, callback),
    discoverModels: async (model) => {
      calls.push({ action: "discover", model });
      return ["local-test-model"];
    },
    setCredential: async (id, endpoint) =>
      calls.push({ action: "credential", id, endpoint }),
    hasCredential: async () => false,
    startCapture: async () => calls.push({ action: "capture-start" }),
    stopCapture: async (cancel) => {
      calls.push({ action: "capture-stop", cancel });
      return cancel ? null : { id: "captured-1", seconds: 2, size: 64044 };
    },
    transcribe: async (model, id, language) => {
      calls.push({ action: "transcribe", model, id, language });
      return "A clear test transcript.";
    },
    chat: async (model, messages) => {
      calls.push({ action: "chat", model, messages });
      return "A useful test answer.";
    },
    deliverTranscript: async (text, paste) =>
      calls.push({ action: "deliver", text, paste }),
    copyText: async () => {},
    saveFile: async () => true,
    getAudio: async () => new Blob(["wave"], { type: "audio/wav" }),
    deleteAudio: async () => {},
  };
  Object.assign(window.OpenVoiceNative, nativeOverrides);
  let timer = 0;
  const sandbox = {
    window,
    document,
    console,
    Event: window.Event,
    innerWidth: 1440,
    innerHeight: 900,
    crypto: webcrypto,
    structuredClone,
    performance,
    devicePixelRatio: 1,
    Blob,
    URL,
    FormData,
    AbortController,
    DOMException,
    matchMedia: (query) =>
      query.includes("color-scheme")
        ? {
            get matches() {
              return systemDark;
            },
            addEventListener(_, callback) {
              changeAppearance = callback;
            },
          }
        : { matches: false, addEventListener() {} },
    requestAnimationFrame: () => ++timer,
    cancelAnimationFrame() {},
    setTimeout: () => ++timer,
    clearTimeout() {},
    setInterval: () => ++timer,
    clearInterval() {},
    navigator: {},
    localStorage: {
      getItem() {
        throw new Error("Browser storage must not be used");
      },
    },
    fetch() {
      throw new Error("The renderer must not make model network requests");
    },
  };
  vm.createContext(sandbox);
  for (const { path, source } of scripts)
    await vm.runInContext(source, sandbox, { filename: path });
  await settle();
  const $ = (selector) => document.querySelector(selector);
  return {
    $,
    window,
    calls,
    listeners,
    state: () => stored,
    async click(selector) {
      assert.ok($(selector), `Missing ${selector}`);
      $(selector).click();
      await settle();
    },
    async change(selector, value) {
      $(selector).value = value;
      $(selector).dispatchEvent(new window.Event("change", { bubbles: true }));
      await settle();
    },
    async send(text) {
      $("#draft").value = text;
      $("#composer").onsubmit({ preventDefault() {} });
      await settle();
    },
    async systemTheme(dark) {
      systemDark = dark;
      changeAppearance();
      await settle();
    },
  };
}

test("appearance, spoken language, and rejected shortcuts persist correctly", async () => {
  const app = await createWorkspace();
  assert.match(app.$("#main-content").textContent, /Hello, You/);
  assert.equal(app.state().recordings.length, 0);
  await app.click('[data-nav="settings"]');
  await app.change('[data-setting="theme"]', "dark");
  assert.equal(app.$("html").dataset.theme, "dark");
  await app.change('[data-setting="theme"]', "auto");
  await app.systemTheme(false);
  assert.equal(app.$("html").dataset.theme, "light");
  await app.systemTheme(true);
  assert.equal(app.$("html").dataset.theme, "dark");
  await app.change('[data-setting="spokenLanguage"]', "ar");
  assert.equal(app.state().settings.spokenLanguage, "ar");
  await app.change('[data-setting="shortcut"]', "Alt+Space");
  assert.equal(app.state().settings.shortcut, "Control+Shift+Space");
  assert.match(app.$("#toast").textContent, /in use/);
});

test("native recording flows through storage, selected speech model, and transcript delivery", async () => {
  const app = await createWorkspace();
  await app.listeners.get("voice-shortcut")("start");
  await settle();
  await app.listeners.get("voice-shortcut")("stop");
  await settle();
  const recording = app.state().recordings[0];
  assert.equal(recording.id, "captured-1");
  assert.equal(recording.transcript, "A clear test transcript.");
  assert.equal(recording.extension, ".wav");
  assert.equal(
    app.calls.find((call) => call.action === "transcribe").language,
    "auto",
  );
  assert.equal(app.calls.find((call) => call.action === "deliver").paste, true);
  await app.click('[data-nav="recordings"]');
  await app.click('[data-action="select-recording"][data-id="captured-1"]');
  assert.ok(app.$('[dir="auto"].transcript'));
  await app.click('[data-nav="profile"]');
  assert.equal(app.$(".profile-stats strong").textContent, "4");
});

test("local discovery, model selection, and template context reach the native request", async () => {
  const app = await createWorkspace();
  await app.click('[data-nav="settings"]');
  await app.click('[data-action="add-local-model"]');
  assert.equal(
    app.$("#connection-endpoint").value,
    "http://127.0.0.1:11434/v1",
  );
  app.$("#connection-name").value = "My local assistant";
  await app.click("#connection-discover");
  await app.click("#connection-models button");
  await app.click("#connection-test");
  const local = app
    .state()
    .models.find((model) => model.name === "My local assistant");
  assert.equal(local.transport, "local");
  await app.change('[data-setting="assistantModel"]', local.id);
  await app.send("Use template one and draft a follow-up");
  const request = app.calls.find((call) => call.action === "chat");
  assert.equal(request.model.endpoint, "http://127.0.0.1:11434/v1");
  assert.match(request.messages[0].content, /professional email/);
  assert.equal(request.messages.at(-1).content, "draft a follow-up");
  assert.match(app.$("#messages").textContent, /A useful test answer/);
  assert.equal(JSON.stringify(app.state()).includes("Authorization"), false);
});

test("templates and profile survive a desktop workspace reload", async () => {
  const app = await createWorkspace();
  await app.click('[data-nav="templates"]');
  await app.click('[data-action="new-template"]');
  app.$("#template-name").value = "Support reply";
  app.$("#template-context").value = "Use short paragraphs and one next step.";
  await app.click('[data-action="save-template"]');
  assert.equal(app.state().templates.at(-1).number, 4);
  const restored = await createWorkspace(app.state());
  await restored.click('[data-nav="templates"]');
  assert.match(restored.$("#main-content").textContent, /Support reply/);
  await restored.click('[data-nav="profile"]');
  restored.$("#profile-name").value = "Taylor";
  await restored.click('[data-action="save-profile"]');
  assert.equal(restored.state().settings.name, "Taylor");
});

test("shortcut release stops recording even when a dialog opens mid-capture", async () => {
  const app = await createWorkspace();
  app.listeners.get("voice-shortcut")("start");
  await settle();
  app.$("#dialog").showModal();
  app.listeners.get("voice-shortcut")("stop");
  await settle();
  assert.equal(
    app.calls.filter((call) => call.action === "capture-stop").length,
    1,
  );
  assert.equal(app.state().recordings.length, 1);
  assert.equal(app.$("#recording-controls").hidden, true);
});

test("pending microphone cancellation remains cancelled after shortcut release", async () => {
  let ready;
  const microphoneReady = new Promise((resolve) => {
    ready = resolve;
  });
  const stops = [];
  const app = await createWorkspace(null, {
    startCapture: () => microphoneReady,
    stopCapture: async (cancel) => {
      stops.push(cancel);
      return null;
    },
  });
  app.listeners.get("voice-shortcut")("start");
  await settle();
  const escape = new app.window.Event("keydown");
  Object.defineProperty(escape, "key", { value: "Escape" });
  app.window.dispatchEvent(escape);
  app.listeners.get("voice-shortcut")("stop");
  ready();
  await settle();
  assert.deepEqual(stops, [true]);
  assert.equal(app.state().recordings.length, 0);
});

test("a new capture can start during transcription without pasting an older result", async () => {
  const completions = new Map();
  const deliveries = [];
  let starts = 0;
  let stops = 0;
  const app = await createWorkspace(null, {
    startCapture: async () => {
      starts += 1;
    },
    stopCapture: async () => ({
      id: `capture-${++stops}`,
      seconds: 2,
      size: 64044,
    }),
    transcribe: (_, id) =>
      new Promise((resolve) => completions.set(id, resolve)),
    deliverTranscript: async (text, paste) => deliveries.push({ text, paste }),
  });
  await app.click('[data-nav="settings"]');
  const paste = app.$('[data-setting="pasteTranscripts"]');
  paste.checked = true;
  paste.dispatchEvent(new app.window.Event("change", { bubbles: true }));
  await settle();
  app.listeners.get("voice-shortcut")("start");
  await settle();
  app.listeners.get("voice-shortcut")("stop");
  await settle();
  assert.equal(completions.has("capture-1"), true);
  app.listeners.get("voice-shortcut")("start");
  await settle();
  assert.equal(starts, 2);
  app.listeners.get("voice-shortcut")("stop");
  await settle();
  assert.equal(completions.has("capture-2"), true);
  completions.get("capture-2")("Second transcript.");
  await settle();
  completions.get("capture-1")("First transcript.");
  await settle();
  assert.deepEqual(deliveries, [{ text: "Second transcript.", paste: true }]);
  assert.equal(
    app.state().recordings.find((item) => item.id === "capture-1").transcript,
    "First transcript.",
  );
  assert.equal(
    app.state().recordings.find((item) => item.id === "capture-2").transcript,
    "Second transcript.",
  );
});

test("an older spoken template command cannot change a newer capture's context", async () => {
  let completeFirst;
  const app = await createWorkspace(null, {
    transcribe: () =>
      new Promise((resolve) => {
        completeFirst = resolve;
      }),
  });
  app.listeners.get("voice-shortcut")("start");
  await settle();
  app.listeners.get("voice-shortcut")("stop");
  await settle();
  app.listeners.get("voice-shortcut")("start");
  await settle();
  completeFirst("Use template one");
  await settle();
  assert.equal(app.state().activeTemplate, null);
  assert.equal(app.state().recordings[0].templateId, "email");
});

test("the recording player updates progress in place, resumes, seeks, and pauses before capture", async () => {
  const bytes = new ArrayBuffer(44 + 32000);
  const header = new DataView(bytes);
  const text = (offset, value) =>
    [...value].forEach((character, index) =>
      header.setUint8(offset + index, character.charCodeAt(0)),
    );
  text(0, "RIFF");
  header.setUint32(4, bytes.byteLength - 8, true);
  text(8, "WAVE");
  text(12, "fmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, 16000, true);
  header.setUint32(28, 32000, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  text(36, "data");
  header.setUint32(40, 32000, true);
  for (let index = 0; index < 16000; index++)
    header.setInt16(
      44 + index * 2,
      Math.sin(index / 20) * (index < 8000 ? 4000 : 16000),
      true,
    );
  const app = await createWorkspace(null, {
    getAudio: async () => new Blob([bytes], { type: "audio/wav" }),
  });
  let audio;
  app.window.Audio = class {
    constructor() {
      audio = this;
      this.paused = true;
      this.ended = false;
      this.duration = 12;
      this.currentTime = 0;
      this.listeners = new Map();
    }
    addEventListener(name, callback) {
      const callbacks = this.listeners.get(name) || [];
      callbacks.push(callback);
      this.listeners.set(name, callbacks);
    }
    emit(name) {
      for (const callback of this.listeners.get(name) || []) callback();
    }
    async play() {
      this.paused = false;
      this.ended = false;
      this.emit("play");
    }
    pause() {
      this.paused = true;
      this.emit("pause");
    }
    removeAttribute() {}
    load() {}
  };
  await app.listeners.get("voice-shortcut")("start");
  await settle();
  await app.listeners.get("voice-shortcut")("stop");
  await settle();
  await app.click('[data-nav="recordings"]');
  await app.click('[data-action="select-recording"][data-id="captured-1"]');
  const card = app.$("[data-audio-recording]");
  const timeline = app.$("[data-audio-seek]");
  assert.equal(timeline.querySelectorAll("[data-audio-bars] i").length, 160);
  const heights = new Set(
    [...timeline.querySelectorAll("[data-audio-bars] i")].map(
      (bar) => bar.style.height,
    ),
  );
  assert.ok(
    heights.size > 1,
    "The envelope must reflect the actual recording amplitudes",
  );
  await app.click('[data-action="play-audio"]');
  audio.currentTime = 5;
  audio.emit("timeupdate");
  assert.equal(
    app.$("[data-audio-recording]"),
    card,
    "Media updates must not rebuild the selected recording view",
  );
  assert.match(timeline.getAttribute("style"), /41\.667%/);
  assert.equal(app.$("[data-audio-time]").textContent, "0:05 / 0:12");
  assert.equal(
    app.$('[data-action="play-audio"]').getAttribute("aria-label"),
    "Pause recording",
  );
  await app.click('[data-action="play-audio"]');
  assert.equal(audio.paused, true);
  await app.click('[data-action="play-audio"]');
  assert.equal(audio.currentTime, 5);
  const seek = new app.window.Event("keydown", { bubbles: true });
  seek.key = "ArrowRight";
  timeline.dispatchEvent(seek);
  assert.equal(audio.currentTime, 10);
  const dictationShortcut = new app.window.Event("keydown", { bubbles: true });
  dictationShortcut.key = " ";
  dictationShortcut.altKey = true;
  timeline.dispatchEvent(dictationShortcut);
  await settle();
  assert.equal(
    audio.paused,
    false,
    "The dictation shortcut must not also toggle playback",
  );
  await app.listeners.get("voice-shortcut")("start");
  await settle();
  assert.equal(
    audio.paused,
    true,
    "Starting dictation must pause replay to avoid recording its own audio",
  );
});

test("automatic insertion is the new-workspace default but the in-app record button only copies", async () => {
  const app = await createWorkspace();
  assert.equal(app.state().settings.pasteTranscripts, true);
  await app.click("#record-button");
  await app.click("#record-button");
  const delivered = app.calls.find((call) => call.action === "deliver");
  assert.ok(delivered);
  assert.equal(delivered.paste, false);
});

test("shortcut insertion preserves the focused settings field and current page", async () => {
  const app = await createWorkspace();
  await app.click('[data-nav="settings"]');
  const field = app.$('[data-setting="name"]');
  field.value = "An unfinished name";
  await app.listeners.get("voice-shortcut")("start");
  await settle();
  await app.listeners.get("voice-shortcut")("stop");
  await settle();
  assert.equal(app.$('[data-setting="name"]'), field);
  assert.equal(field.value, "An unfinished name");
  assert.equal(app.$("#page-title").textContent, "Settings");
  assert.equal(app.calls.find((call) => call.action === "deliver").paste, true);
});

test("shortcut insertion preserves the selected recording and an unfinished transcript edit", async () => {
  let count = 0;
  const app = await createWorkspace(null, {
    stopCapture: async () => ({
      id: `recording-${++count}`,
      seconds: 2,
      size: 64044,
    }),
  });
  await app.click("#record-button");
  await app.click("#record-button");
  await app.click('[data-action="edit-transcript"]');
  const editor = app.$("#transcript-editor");
  editor.value = "An unfinished edit";
  await app.listeners.get("voice-shortcut")("start");
  await settle();
  await app.listeners.get("voice-shortcut")("stop");
  await settle();
  assert.equal(app.$("#transcript-editor"), editor);
  assert.equal(editor.value, "An unfinished edit");
  await app.click('[data-action="save-transcript"]');
  assert.equal(
    app.state().recordings.find((recording) => recording.id === "recording-1")
      .transcript,
    "An unfinished edit",
  );
  assert.equal(
    app.state().recordings.find((recording) => recording.id === "recording-2")
      .transcript,
    "A clear test transcript.",
  );
});
