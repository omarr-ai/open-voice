import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

const source = await readFile(
  new URL("../frontend/scripts/audio-player.js", import.meta.url),
  "utf8",
);

function wave(samples = [0, 0.25, 0.5, 1], channels = 1, sampleRate = 4) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (offset, value) =>
    [...value].forEach((character, index) =>
      view.setUint8(offset + index, character.charCodeAt(0)),
    );
  text(0, "RIFF");
  view.setUint32(4, buffer.byteLength - 8, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) =>
    view.setInt16(
      44 + index * 2,
      Math.max(-32768, Math.min(32767, Math.round(sample * 32768))),
      true,
    ),
  );
  return buffer;
}

class FakeAudio {
  constructor() {
    this.paused = true;
    this.ended = false;
    this.currentTime = 0;
    this.duration = 10;
    this.listeners = new Map();
    this.playCalls = 0;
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
    if (this.rejectPlay) throw new Error("Controlled playback failure");
    this.playCalls++;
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
}

function environment() {
  const window = {};
  const frames = new Map();
  const revoked = [];
  let sequence = 0;
  const sandbox = {
    window,
    Blob,
    DataView,
    Uint8Array,
    console,
    URL: {
      createObjectURL: () => `blob:test-${++sequence}`,
      revokeObjectURL: (url) => revoked.push(url),
    },
    requestAnimationFrame: (callback) => {
      const id = ++sequence;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
  };
  vm.runInNewContext(source, sandbox);
  return {
    api: window.OpenVoiceAudioPlayer,
    frames,
    revoked,
    step() {
      const current = [...frames];
      frames.clear();
      for (const [, callback] of current) callback();
    },
  };
}

test("recorded PCM samples determine waveform peaks and duration", () => {
  const { api } = environment();
  const result = api.readWave(wave(), 4);
  assert.equal(result.duration, 1);
  assert.equal(result.peaks[0], 0);
  assert.ok(Math.abs(result.peaks[1] - 0.5) < 0.001);
  assert.ok(Math.abs(result.peaks[2] - Math.SQRT1_2) < 0.001);
  assert.equal(result.peaks[3], 1);
  const stereo = api.readWave(wave([0.5, -0.5, 1, -1], 2, 2), 2);
  assert.ok(
    stereo.peaks[0] > 0.6,
    "Opposite channel phases must not cancel the displayed envelope",
  );
  assert.equal(api.readWave(new ArrayBuffer(8)), null);
});

test("playback position uses the media clock, pauses in place, seeks, and restarts after ending", async () => {
  const env = environment();
  let audio;
  let changes = 0;
  const player = env.api.create({
    loadAudio: async () => new Blob([wave(new Array(40).fill(0.5), 1, 4)]),
    onChange: () => changes++,
    createAudio: () => (audio = new FakeAudio()),
  });
  const item = { id: "a", hasAudio: true, seconds: 10 };
  await player.prepare(item);
  assert.equal(
    audio,
    undefined,
    "Waveform preparation must not start audio playback",
  );
  assert.equal(player.snapshot("a").peaks.length, 80);
  await player.toggle(item);
  audio.currentTime = 4;
  env.step();
  assert.equal(player.snapshot("a").progress, 0.4);
  assert.equal(player.snapshot("a").playing, true);
  await player.toggle(item);
  assert.equal(player.snapshot("a").playing, false);
  assert.equal(player.snapshot("a").currentTime, 4);
  assert.equal(env.frames.size, 0);
  await player.toggle(item);
  assert.equal(audio.currentTime, 4, "Resume must retain the paused position");
  player.seek(0.75);
  assert.equal(audio.currentTime, 7.5);
  audio.currentTime = 10;
  audio.ended = true;
  audio.paused = true;
  audio.emit("ended");
  assert.equal(player.snapshot("a").progress, 1);
  assert.equal(player.snapshot("a").playing, false);
  await player.toggle(item);
  assert.equal(audio.currentTime, 0);
  assert.equal(player.snapshot("a").playing, true);
  assert.ok(changes > 5);
  player.destroy();
  assert.equal(env.frames.size, 0);
  assert.equal(env.revoked.length, 1);
});

test("selecting another recording stops the old source and stale loads cannot replace it", async () => {
  const env = environment();
  let finishFirst;
  let audio;
  const blob = new Blob([wave()]);
  const player = env.api.create({
    loadAudio: (id) =>
      id === "slow"
        ? new Promise((resolve) => {
            finishFirst = resolve;
          })
        : Promise.resolve(blob),
    createAudio: () => (audio = new FakeAudio()),
  });
  const slow = player.prepare({ id: "slow", hasAudio: true, seconds: 12 });
  const current = { id: "current", hasAudio: true, seconds: 1 };
  await player.prepare(current);
  finishFirst(blob);
  await slow;
  assert.equal(player.snapshot("current").available, true);
  assert.equal(player.snapshot("slow").playing, false);
  await player.toggle(current);
  const previous = audio;
  await player.prepare({ id: "next", hasAudio: true, seconds: 1 });
  assert.equal(previous.paused, true);
  assert.equal(player.snapshot("next").currentTime, 0);
  assert.equal(player.snapshot("next").playing, false);
  assert.equal(env.revoked.length, 1);
});

test("load and playback errors remain recoverable without a fake waveform", async () => {
  const env = environment();
  const errors = [];
  let attempts = 0;
  let audio;
  const player = env.api.create({
    loadAudio: async () => {
      if (++attempts === 1) throw new Error("Missing audio");
      return new Blob(["unsupported audio"]);
    },
    onError: (message) => errors.push(message),
    createAudio: () => (audio = new FakeAudio()),
  });
  const item = { id: "broken", hasAudio: true, seconds: 7 };
  await player.prepare(item);
  assert.equal(player.snapshot("broken").available, false);
  assert.equal(errors[0], "Missing audio");
  await player.toggle(item);
  assert.equal(player.snapshot("broken").peaks, null);
  assert.equal(player.snapshot("broken").playing, true);
  player.pause();
  audio.rejectPlay = true;
  await player.toggle(item);
  assert.equal(player.snapshot("broken").playing, false);
  assert.match(errors.at(-1), /could not be played/);
  player.seek(-1);
  assert.equal(audio.currentTime, 0);
  player.seek(2);
  assert.equal(audio.currentTime, audio.duration);
});

test("pausing while audio is loading cancels a pending playback request", async () => {
  const env = environment();
  let complete;
  let created = 0;
  const player = env.api.create({
    loadAudio: () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
    createAudio: () => {
      created++;
      return new FakeAudio();
    },
  });
  const playing = player.toggle({ id: "pending", hasAudio: true, seconds: 1 });
  player.pause();
  complete(new Blob([wave()]));
  await playing;
  assert.equal(created, 0);
  assert.equal(player.snapshot("pending").playing, false);
});
