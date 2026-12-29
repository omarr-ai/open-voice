/** Audio playback and waveform progress, driven by the media element's clock. */
(function (root) {
  "use strict";
  const PEAK_COUNT = 80;
  const clamp = (value, minimum, maximum) =>
    Math.min(maximum, Math.max(minimum, value));

  function readWave(buffer, count = PEAK_COUNT) {
    if (buffer.byteLength < 44) return null;
    const view = new DataView(buffer);
    const text = (offset, length) =>
      String.fromCharCode(...new Uint8Array(buffer, offset, length));
    if (text(0, 4) !== "RIFF" || text(8, 4) !== "WAVE") return null;
    let format, channels, rate, bits, dataOffset, dataLength;
    for (let offset = 12; offset + 8 <= view.byteLength;) {
      const size = view.getUint32(offset + 4, true);
      const start = offset + 8;
      if (
        text(offset, 4) === "fmt " &&
        size >= 16 &&
        start + 16 <= view.byteLength
      ) {
        format = view.getUint16(start, true);
        channels = view.getUint16(start + 2, true);
        rate = view.getUint32(start + 4, true);
        bits = view.getUint16(start + 14, true);
        if (format === 65534 && size >= 40 && start + 40 <= view.byteLength)
          format = view.getUint16(start + 24, true);
      } else if (text(offset, 4) === "data") {
        dataOffset = start;
        dataLength = Math.min(size, view.byteLength - start);
      }
      if (size > view.byteLength - start) break;
      offset = start + size + (size % 2);
    }
    const width = bits / 8;
    if (
      ![1, 3].includes(format) ||
      !channels ||
      channels > 32 ||
      !rate ||
      ![1, 2, 3, 4].includes(width) ||
      dataOffset === undefined ||
      (format === 3 && bits !== 32)
    )
      return null;
    const frames = Math.floor(dataLength / (width * channels));
    const peaks = new Array(count).fill(0);
    for (let frame = 0; frame < frames; frame++) {
      const bin = Math.min(count - 1, Math.floor((frame * count) / frames));
      for (let channel = 0; channel < channels; channel++) {
        const offset = dataOffset + (frame * channels + channel) * width;
        let sample;
        if (format === 3) sample = view.getFloat32(offset, true);
        else if (width === 1) sample = (view.getUint8(offset) - 128) / 128;
        else if (width === 2) sample = view.getInt16(offset, true) / 32768;
        else if (width === 3)
          sample =
            (view.getUint8(offset) |
              (view.getUint8(offset + 1) << 8) |
              (view.getInt8(offset + 2) << 16)) /
            8388608;
        else sample = view.getInt32(offset, true) / 2147483648;
        if (Number.isFinite(sample))
          peaks[bin] = Math.max(peaks[bin], Math.abs(sample));
      }
    }
    return { peaks: normalize(peaks), duration: frames / rate };
  }

  function normalize(peaks) {
    const maximum = Math.max(...peaks, 0);
    return peaks.map((peak) =>
      maximum ? Math.sqrt(clamp(peak / maximum, 0, 1)) : 0,
    );
  }

  async function analyze(blob) {
    const buffer = await blob.arrayBuffer();
    const wave = readWave(buffer);
    if (wave) return wave;
    const Offline = root.OfflineAudioContext || root.webkitOfflineAudioContext;
    const Engine = root.AudioContext || root.webkitAudioContext;
    if (!Offline && !Engine) return { peaks: null, duration: 0 };
    let context;
    try {
      context = Offline ? new Offline(1, 1, 16000) : new Engine();
      const decoded = await context.decodeAudioData(buffer);
      const peaks = new Array(PEAK_COUNT).fill(0);
      for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
        const samples = decoded.getChannelData(channel);
        for (let index = 0; index < samples.length; index++) {
          const bin = Math.min(
            PEAK_COUNT - 1,
            Math.floor((index * PEAK_COUNT) / samples.length),
          );
          const sample = Math.abs(samples[index]);
          if (Number.isFinite(sample))
            peaks[bin] = Math.max(peaks[bin], sample);
        }
      }
      return { peaks: normalize(peaks), duration: decoded.duration };
    } catch {
      return { peaks: null, duration: 0 };
    } finally {
      if (context?.close) await context.close().catch(() => {});
    }
  }

  class AudioPlayer {
    constructor({
      loadAudio,
      onChange = () => {},
      onError = () => {},
      createAudio = (url) => new root.Audio(url),
    }) {
      this.loadAudio = loadAudio;
      this.onChange = onChange;
      this.onError = onError;
      this.createAudio = createAudio;
      this.record = null;
      this.audio = null;
      this.url = null;
      this.generation = 0;
      this.frame = null;
      this.loading = null;
      this.playIntent = 0;
      this.peaks = new Map();
    }

    snapshot(id, fallbackDuration = 0) {
      const current = this.record?.id === id;
      const cached = this.peaks.get(id);
      const total = current
        ? this.record.duration
        : cached?.duration || fallbackDuration;
      const position =
        current && Number.isFinite(this.audio?.currentTime)
          ? this.audio.currentTime
          : current
            ? this.record.position
            : 0;
      return {
        id,
        duration: total || fallbackDuration || 0,
        currentTime: position,
        progress: total > 0 ? clamp(position / total, 0, 1) : 0,
        playing:
          current && !!this.audio && !this.audio.paused && !this.audio.ended,
        peaks: cached?.peaks || null,
        loading: current && this.record.status === "loading",
        available: current && this.record.status === "ready",
      };
    }

    async prepare(item, retry = false) {
      if (!item?.hasAudio) return;
      if (
        this.record?.id === item.id &&
        (!retry || this.record.status !== "error")
      )
        return this.loading;
      this.release();
      const generation = ++this.generation;
      this.record = {
        id: item.id,
        duration: item.seconds || 0,
        position: 0,
        status: "loading",
        blob: null,
      };
      this.onChange();
      this.loading = (async () => {
        try {
          const blob = await this.loadAudio(item.id);
          if (!blob) throw new Error("Audio is not available on this device.");
          const details = this.peaks.get(item.id) || (await analyze(blob));
          this.peaks.delete(item.id);
          this.peaks.set(item.id, details);
          if (this.peaks.size > 50)
            this.peaks.delete(this.peaks.keys().next().value);
          if (generation !== this.generation) return;
          this.record.blob = blob;
          this.record.duration = details.duration || item.seconds || 0;
          this.record.status = "ready";
          this.onChange();
        } catch (error) {
          if (generation !== this.generation) return;
          this.record.status = "error";
          this.onChange();
          this.onError(error?.message || String(error));
        }
      })();
      return this.loading;
    }

    async toggle(item) {
      if (!item?.hasAudio) return;
      const prepared = this.prepare(item, true);
      const intent = ++this.playIntent;
      await prepared;
      if (intent !== this.playIntent) return;
      if (this.record?.id !== item.id || this.record.status !== "ready") return;
      if (!this.audio) this.attachAudio();
      if (!this.audio.paused && !this.audio.ended) {
        this.pause();
        return;
      }
      if (this.audio.ended) this.audio.currentTime = 0;
      try {
        await this.audio.play();
        if (intent !== this.playIntent) return;
        this.sync();
        this.animate();
      } catch {
        if (intent !== this.playIntent) return;
        this.pause();
        this.onError(
          "This audio format could not be played. You can still download the original file.",
        );
      }
    }

    attachAudio() {
      this.url = URL.createObjectURL(this.record.blob);
      const audio = this.createAudio(this.url);
      this.audio = audio;
      const sync = () => {
        if (this.audio === audio) this.sync();
      };
      for (const event of [
        "timeupdate",
        "loadedmetadata",
        "durationchange",
        "seeking",
        "seeked",
        "pause",
        "play",
        "ended",
      ])
        audio.addEventListener(event, sync);
      audio.addEventListener("error", () => {
        if (this.audio === audio) {
          this.pause();
          this.onError(
            "This audio could not be played. Download the original file to try another player.",
          );
        }
      });
      audio.preload = "metadata";
    }

    sync() {
      if (!this.audio || !this.record) return;
      if (Number.isFinite(this.audio.duration) && this.audio.duration > 0)
        this.record.duration = this.audio.duration;
      if (Number.isFinite(this.audio.currentTime))
        this.record.position = this.audio.currentTime;
      if (this.audio.paused || this.audio.ended) this.cancelFrame();
      this.onChange();
    }

    animate() {
      this.cancelFrame();
      const tick = () => {
        this.frame = null;
        if (!this.audio || this.audio.paused || this.audio.ended) return;
        this.sync();
        this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    }

    seek(fraction) {
      if (
        !this.record ||
        this.record.status !== "ready" ||
        !this.record.duration
      )
        return;
      if (!this.audio) this.attachAudio();
      const position =
        clamp(Number(fraction) || 0, 0, 1) * this.record.duration;
      this.audio.currentTime = position;
      this.record.position = position;
      this.sync();
    }

    pause() {
      ++this.playIntent;
      this.audio?.pause();
      this.cancelFrame();
      this.sync();
    }
    cancelFrame() {
      if (this.frame !== null) cancelAnimationFrame(this.frame);
      this.frame = null;
    }

    release() {
      ++this.playIntent;
      this.cancelFrame();
      const audio = this.audio;
      this.audio = null;
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load?.();
      }
      if (this.url) URL.revokeObjectURL(this.url);
      this.url = null;
    }

    destroy() {
      ++this.generation;
      this.release();
      this.record = null;
      this.peaks.clear();
    }
  }

  root.OpenVoiceAudioPlayer = Object.freeze({
    create: (options) => new AudioPlayer(options),
    analyze,
    readWave,
    peakCount: PEAK_COUNT,
  });
})(window);
