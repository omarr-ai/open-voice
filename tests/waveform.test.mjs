import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

const source = await readFile(
  new URL("../frontend/scripts/waveform.js", import.meta.url),
  "utf8",
);

function createWaveform(options = {}) {
  let now = 0;
  let sequence = 0;
  let frame = null;
  let path = [];
  const callbacks = new Map();
  const frames = [];
  const properties = {};
  const numericArguments = (values) => {
    for (const value of values)
      assert.ok(
        Number.isFinite(value),
        "Canvas coordinates must remain finite",
      );
  };
  const context = new Proxy(
    {
      setTransform(...values) {
        numericArguments(values);
      },
      clearRect(...values) {
        numericArguments(values);
        frame = { shapes: [], colors: [], shadows: [] };
        frames.push(frame);
      },
      beginPath() {
        path = [];
      },
      moveTo(...values) {
        numericArguments(values);
        path.push(values);
      },
      arcTo(...values) {
        numericArguments(values);
        path.push(values);
      },
      closePath() {},
      fill() {
        frame.shapes.push(path.map((point) => [...point]));
        frame.colors.push(properties.fillStyle);
        frame.shadows.push(properties.shadowBlur || 0);
      },
    },
    {
      set(target, property, value) {
        if (typeof value === "number")
          assert.ok(
            Number.isFinite(value),
            `${String(property)} must remain finite`,
          );
        if (typeof value === "string")
          assert.doesNotMatch(value, /NaN|Infinity/);
        properties[property] = value;
        target[property] = value;
        return true;
      },
    },
  );
  const canvas = {
    clientWidth: 320,
    clientHeight: 140,
    width: 0,
    height: 0,
    getContext: () => context,
  };
  const window = {};
  const sandbox = {
    window,
    performance: { now: () => now },
    devicePixelRatio: 1.5,
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame(callback) {
      callbacks.set(++sequence, callback);
      return sequence;
    },
    cancelAnimationFrame(id) {
      callbacks.delete(id);
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "waveform.js" });
  const wave = new window.OpenVoiceWave(canvas, options);
  function advance(milliseconds) {
    const steps = Math.ceil(milliseconds / 16);
    for (let index = 0; index < steps; index++) {
      now += 16;
      const pending = [...callbacks.values()];
      callbacks.clear();
      for (const callback of pending) callback(now);
    }
  }
  return {
    wave,
    canvas,
    frames,
    callbacks,
    advance,
    currentFrame: () => frame,
  };
}

const silence = { level: 0, low: 0, mid: 0, high: 0, centroid: 0.3 };
const voice = { level: 0.8, low: 0.55, mid: 0.7, high: 0.45, centroid: 0.6 };

test("the real waveform appears, responds to speech amplitude, and animates between frames", () => {
  const harness = createWaveform({ theme: "dark" });
  const { wave, advance, currentFrame } = harness;
  advance(32);
  assert.equal(currentFrame().shapes.length, 0);
  wave.show();
  wave.feed(silence);
  advance(800);
  assert.equal(wave.state, "listening");
  const silentShapes = currentFrame().shapes.length;
  wave.feed(voice);
  advance(600);
  assert.ok(
    currentFrame().shapes.length > silentShapes * 2,
    "Speech should illuminate additional matrix rows",
  );
  assert.ok(wave.sig.level > 0.7);
  const activeFrame = JSON.stringify(currentFrame());
  advance(80);
  assert.notEqual(
    JSON.stringify(currentFrame()),
    activeFrame,
    "The live waveform should advance with time",
  );
  wave.feed(silence);
  advance(1400);
  assert.ok(wave.sig.level < 0.01);
  assert.ok(
    currentFrame().shapes.length < 50,
    "The waveform should settle after speech ends",
  );
  assert.equal(harness.canvas.width, 480);
  assert.equal(harness.canvas.height, 210);
  wave.destroy();
});

test("stop and cancellation clear the waveform, and destroy cancels its frame callback", () => {
  const { wave, advance, currentFrame, callbacks, frames } = createWaveform();
  wave.show();
  wave.feed(voice);
  advance(600);
  wave.endSpeech();
  assert.equal(wave.state, "processing");
  advance(2100);
  assert.equal(wave.state, "hidden");
  assert.equal(currentFrame().shapes.length, 0);
  wave.show();
  advance(100);
  wave.hide();
  advance(650);
  assert.equal(wave.state, "hidden");
  assert.equal(currentFrame().shapes.length, 0);
  wave.destroy();
  assert.equal(callbacks.size, 0);
  const rendered = frames.length;
  advance(100);
  assert.equal(frames.length, rendered);
});

test("themes change the palette and reduced motion removes traveling phase without muting amplitude", () => {
  const { wave, advance, currentFrame } = createWaveform({ theme: "dark" });
  wave.show();
  wave.feed(voice);
  advance(900);
  const darkColors = [...currentFrame().colors];
  assert.ok(currentFrame().shadows.some((blur) => blur > 0));
  wave.setTheme("light");
  advance(16);
  assert.notDeepEqual(currentFrame().colors, darkColors);
  assert.ok(currentFrame().shadows.every((blur) => blur === 0));
  wave.setReducedMotion(true);
  const phase = wave.ph;
  advance(600);
  assert.equal(wave.ph, phase);
  assert.ok(
    currentFrame().shapes.length > 50,
    "Reduced motion should still communicate speech amplitude",
  );
  wave.setColour(false);
  advance(16);
  assert.ok(currentFrame().shapes.length > 0);
  wave.destroy();
});

test("valid microphone extremes keep every rendered coordinate and signal finite", () => {
  const { wave, advance } = createWaveform({ theme: "dark" });
  wave.show();
  for (let index = 0; index < 180; index++) {
    const value = index % 3 === 0 ? 0 : index % 3 === 1 ? 1 : 0.001;
    wave.feed({
      level: value,
      low: 1 - value,
      mid: value / 2,
      high: value,
      centroid: 1 - value,
    });
    advance(16);
    for (const key of ["level", "energy", "low", "mid", "high", "centroid"]) {
      assert.ok(Number.isFinite(wave.sig[key]));
      assert.ok(wave.sig[key] >= 0 && wave.sig[key] <= 1);
    }
    assert.ok([...wave.colA].every(Number.isFinite));
  }
  wave.destroy();
});

test("the floating indicator disables native framing and input focus", async () => {
  const config = JSON.parse(
    await readFile(
      new URL("../src-tauri/tauri.conf.json", import.meta.url),
      "utf8",
    ),
  );
  const overlay = config.app.windows.find(
    (window) => window.label === "overlay",
  );
  assert.equal(overlay.decorations, false);
  assert.equal(overlay.shadow, false);
  assert.equal(overlay.transparent, true);
  assert.equal(overlay.backgroundColor, "#00000000");
  assert.equal(overlay.focusable, false);
  assert.equal(overlay.focus, false);
  assert.equal(overlay.alwaysOnTop, true);
});

test("missing, invalid, and out-of-range microphone fields cannot poison the animation", () => {
  const { wave, advance } = createWaveform({ theme: "dark" });
  wave.show();
  const malformed = [
    null,
    undefined,
    {},
    { level: NaN, low: Infinity, mid: -Infinity, high: "loud", centroid: NaN },
    { level: 9, low: -3, mid: 2, high: -1, centroid: 7 },
    { level: 0.7 },
  ];
  for (const payload of malformed) {
    wave.feed(payload);
    advance(96);
    for (const key of ["level", "low", "mid", "high", "centroid"]) {
      assert.ok(Number.isFinite(wave.raw[key]));
      assert.ok(wave.raw[key] >= 0 && wave.raw[key] <= 1);
      assert.ok(Number.isFinite(wave.sig[key]));
    }
    assert.ok([...wave.colA].every(Number.isFinite));
  }
  wave.feed(null);
  assert.equal(wave.raw.centroid, 0.3);
  wave.feed(voice);
  advance(800);
  assert.ok(
    wave.sig.level > 0.7,
    "A valid signal should still animate after invalid payloads",
  );
  wave.destroy();
});
