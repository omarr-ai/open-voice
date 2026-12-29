import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

const source = await readFile(
  new URL("../frontend/scripts/overlay.js", import.meta.url),
  "utf8",
);
const settle = async () => {
  for (let index = 0; index < 4; index++) await new Promise(setImmediate);
};

async function createOverlay() {
  const listeners = new Map();
  const invocations = [];
  const errors = [];
  let resolveSnapshot;
  let systemChange;
  let systemDark = false;
  let waveform;
  const pendingSnapshot = new Promise((resolve) => {
    resolveSnapshot = resolve;
  });
  class Waveform {
    constructor() {
      waveform = this;
      this.feeds = [];
      this.listening = false;
    }
    feed(signal) {
      this.feeds.push(signal);
    }
    show() {
      this.listening = true;
    }
    hide() {
      this.listening = false;
    }
    setTheme(theme) {
      this.theme = theme;
    }
    setColour(colour) {
      this.colour = colour;
    }
    setReducedMotion(reducedMotion) {
      this.reducedMotion = reducedMotion;
    }
  }
  const window = {
    OpenVoiceWave: Waveform,
    __TAURI__: {
      event: {
        listen: async (event, callback) => {
          listeners.set(event, callback);
          return () => listeners.delete(event);
        },
      },
      core: {
        invoke: async (command) => {
          invocations.push(command);
          return pendingSnapshot;
        },
      },
    },
  };
  const sandbox = {
    window,
    document: { querySelector: () => ({}) },
    matchMedia: () => ({
      get matches() {
        return systemDark;
      },
      addEventListener(_, callback) {
        systemChange = callback;
      },
    }),
    console: { error: (...arguments_) => errors.push(arguments_) },
  };
  vm.createContext(sandbox);
  const initialization = vm.runInContext(source, sandbox, {
    filename: "overlay.js",
  });
  await settle();
  return {
    waveform,
    listeners,
    invocations,
    errors,
    emit(event, payload) {
      assert.ok(listeners.has(event), `Missing listener for ${event}`);
      listeners.get(event)({ payload });
    },
    async hydrate(snapshot) {
      resolveSnapshot(snapshot);
      await initialization;
    },
    changeSystemTheme(dark) {
      systemDark = dark;
      systemChange();
    },
  };
}

const snapshot = {
  theme: "dark",
  colour: false,
  reducedMotion: true,
  listening: true,
};

test("overlay readiness hydrates current listening state and appearance after registering listeners", async () => {
  const overlay = await createOverlay();
  assert.deepEqual(overlay.invocations, ["overlay_ready"]);
  assert.equal(overlay.listeners.size, 4);
  await overlay.hydrate(snapshot);
  assert.equal(overlay.waveform.listening, true);
  assert.equal(overlay.waveform.theme, "dark");
  assert.equal(overlay.waveform.colour, false);
  assert.equal(overlay.waveform.reducedMotion, true);
  assert.equal(overlay.waveform.feeds.at(-1).level, 0);
  assert.equal(overlay.errors.length, 0);
});

test("a newer appearance event cannot discard listening state from startup hydration", async () => {
  const overlay = await createOverlay();
  overlay.emit("theme-changed", "light");
  await overlay.hydrate(snapshot);
  assert.equal(overlay.waveform.listening, true);
  assert.equal(overlay.waveform.theme, "light");
  assert.equal(overlay.waveform.colour, false);
  assert.equal(overlay.waveform.reducedMotion, true);
});

test("a newer stop event prevents stale snapshot activation while hydrating unrelated appearance", async () => {
  const overlay = await createOverlay();
  overlay.emit("voice-state", "idle");
  await overlay.hydrate(snapshot);
  assert.equal(overlay.waveform.listening, false);
  assert.equal(overlay.waveform.theme, "dark");
  assert.equal(overlay.waveform.colour, false);
  assert.equal(overlay.waveform.reducedMotion, true);
});

test("idle and restart events clear previous input and Auto follows the operating system", async () => {
  const overlay = await createOverlay();
  await overlay.hydrate({ ...snapshot, theme: "auto" });
  assert.equal(overlay.waveform.theme, "light");
  overlay.changeSystemTheme(true);
  assert.equal(overlay.waveform.theme, "dark");
  overlay.emit("voice-level", {
    level: 1,
    low: 1,
    mid: 1,
    high: 1,
    centroid: 1,
  });
  overlay.emit("voice-state", "idle");
  assert.equal(overlay.waveform.listening, false);
  assert.equal(overlay.waveform.feeds.at(-1).level, 0);
  overlay.emit("voice-state", "listening");
  assert.equal(overlay.waveform.listening, true);
  assert.equal(overlay.waveform.feeds.at(-1).level, 0);
});
