/* ════════════════════════════════════════════════════════════════════
   OPEN VOICE — MATRIX WAVEFORM  (1b · rounded pixels · articulate, + colour)

   Integration surface (everything else on this page is preview scaffolding):

     const wave = new OpenVoiceWave(canvasEl, { theme:'light'|'dark', colour:true, warm:1, glow:1 });
     wave.show();            // shortcut pressed  → appearing → listening
     wave.endSpeech();       // speech finished   → processing → disappearing → hidden
     wave.hide();            // cancel            → disappearing → hidden
     wave.feed({ level, low, mid, high, centroid });   // 0..1 each, call every frame from your audio pipeline
     wave.attachAnalyser(analyserNode)                 // …or let it read a WebAudio AnalyserNode itself
     wave.setReducedMotion(bool); wave.setTheme('dark'); wave.setColour(false);
   ════════════════════════════════════════════════════════════════════ */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v),
  lerp = (a, b, t) => a + (b - a) * t;
const sstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const eOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(t, 0, 1)));
const eOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const eInCubic = (t) => {
  t = clamp(t, 0, 1);
  return t * t * t;
};
const eInOutSine = (t) => -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) / 2;
const lp = (cur, tgt, tau, dt) => cur + (tgt - cur) * (1 - Math.exp(-dt / tau));
const mix = (a, b, t) => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
const rgba = (c, a) =>
  `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${clamp(a, 0, 1).toFixed(3)})`;
const ramp5 = (p, u) => {
  const x = clamp(u, 0, 0.9999) * 4,
    i = x | 0;
  return mix(p[i], p[i + 1], x - i);
};
function rrect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// cyan → blue → violet → rose → amber. Darker set for light backgrounds, luminous set for dark ones.
const PALETTE = {
  dark: [
    [96, 228, 248],
    [104, 156, 255],
    [172, 122, 255],
    [255, 122, 170],
    [255, 196, 104],
  ],
  light: [
    [0, 158, 198],
    [40, 106, 226],
    [116, 74, 224],
    [220, 56, 124],
    [228, 146, 28],
  ],
};

/* ── Voice features with musical attack/release. Feed raw {level,low,mid,high,centroid} (0..1). ── */
class Signal {
  constructor() {
    this.level = 0;
    this.energy = 0;
    this.low = 0;
    this.mid = 0;
    this.high = 0;
    this.centroid = 0.3;
    this.speaking = false;
    this.silentFor = 0;
    this.speechSeen = false;
  }
  update(raw, dt) {
    const ar = (c, t, a, r) => lp(c, t, t > c ? a : r, dt);
    this.level = ar(this.level, raw.level, 0.028, 0.14);
    this.energy = ar(this.energy, raw.level, 0.09, 0.5);
    this.low = ar(this.low, raw.low, 0.04, 0.2);
    this.mid = ar(this.mid, raw.mid, 0.03, 0.14);
    this.high = ar(this.high, raw.high, 0.015, 0.1);
    this.centroid = ar(this.centroid, raw.centroid, 0.06, 0.25);
    const active = raw.level > 0.08;
    if (active) {
      this.silentFor = 0;
      this.speechSeen = true;
    } else this.silentFor += dt;
    this.speaking = active || this.silentFor < 0.25;
  }
}

/* ── The overlay ── */
const APPEAR = 0.45,
  VANISH = 0.5,
  PROCESS = 1.4;
class OpenVoiceWave {
  constructor(canvas, opts = {}) {
    this.c = canvas;
    this.ctx = canvas.getContext("2d");
    this.opts = Object.assign(
      {
        theme: "light",
        colour: true,
        warm: 1,
        glow: 1,
        reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      },
      opts,
    );
    this.sig = new Signal();
    this.raw = { level: 0, low: 0, mid: 0, high: 0, centroid: 0.3 };
    this.state = "hidden";
    this.st = 0;
    this.t = 0;
    this.cols = 25;
    this.rows = 7;
    this.colA = new Float32Array(25);
    this.ph = 0;
    this.proc = 0;
    this.an = null;
    this.agc = 0.3;
    this.onState = null;
    this.last = performance.now();
    this.raf = requestAnimationFrame((n) => this.tick(n));
  }
  // ── public ──
  show() {
    if (this.state === "hidden" || this.state === "disappearing") {
      this.sig.speechSeen = false;
      this.sig.silentFor = 0;
      this.go("appearing");
    }
  }
  endSpeech() {
    if (this.state === "appearing" || this.state === "listening")
      this.go("processing");
  }
  hide() {
    if (this.state !== "hidden" && this.state !== "disappearing")
      this.go("disappearing");
  }
  feed(raw) {
    const signal = raw || {};
    const bounded = (value, fallback = 0) =>
      Number.isFinite(value) ? clamp(value, 0, 1) : fallback;
    this.raw = {
      level: bounded(signal.level),
      low: bounded(signal.low),
      mid: bounded(signal.mid),
      high: bounded(signal.high),
      centroid: bounded(signal.centroid, 0.3),
    };
  }
  attachAnalyser(an) {
    this.an = an;
    if (an) {
      this.td = new Float32Array(an.fftSize);
      this.fd = new Float32Array(an.frequencyBinCount);
    }
  }
  setReducedMotion(v) {
    this.opts.reducedMotion = !!v;
  }
  setTheme(v) {
    this.opts.theme = v;
  }
  setColour(v) {
    this.opts.colour = !!v;
  }
  destroy() {
    cancelAnimationFrame(this.raf);
  }
  // ── internals ──
  go(s) {
    this.state = s;
    this.st = 0;
    this.onState && this.onState(s);
  }
  readAnalyser(dt) {
    const { an, td, fd } = this,
      ac = an.context;
    an.getFloatTimeDomainData(td);
    an.getFloatFrequencyData(fd);
    let s = 0;
    for (let i = 0; i < td.length; i++) s += td[i] * td[i];
    const lin = Math.sqrt(s / td.length) * 5;
    this.agc = Math.max(this.agc * Math.exp(-dt / 4), lin); // slow auto-gain so whispers still read
    const level = clamp(
      Math.pow((lin / Math.max(0.25, this.agc)) * 0.9, 0.85),
      0,
      1,
    );
    const binHz = ac.sampleRate / an.fftSize;
    const band = (f0, f1) => {
      let a = 0,
        n = 0;
      const i0 = Math.max(1, Math.floor(f0 / binHz)),
        i1 = Math.min(fd.length, Math.max(i0 + 1, Math.ceil(f1 / binHz)));
      for (let i = i0; i < i1; i++) {
        a += Math.pow(10, fd[i] / 20);
        n++;
      }
      return n ? a / n : 0;
    };
    const lo = band(80, 300),
      mi = band(300, 2000),
      hi = band(2000, 8000),
      sum = lo + mi + hi + 1e-9;
    return {
      level,
      low: clamp(level * (lo / sum) * 2.2, 0, 1),
      mid: clamp(level * (mi / sum) * 2.6, 0, 1),
      high: clamp(level * (hi / sum) * 4, 0, 1),
      centroid: clamp((mi / sum) * 0.5 + (hi / sum) * 1.6, 0, 1),
    };
  }
  tick(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000) || 0.016;
    this.last = now;
    this.t += dt;
    this.st += dt;
    if (this.an) this.raw = this.readAnalyser(dt);
    this.sig.update(this.raw, dt);
    // state machine (timing only; the host decides when speech is over via endSpeech(), or we auto-detect 1.3 s of silence)
    const S = this.state,
      sig = this.sig;
    if (S === "appearing" && this.st > APPEAR) this.go("listening");
    else if (
      S === "listening" &&
      this.autoEnd &&
      sig.speechSeen &&
      sig.silentFor > 1.3
    )
      this.go("processing");
    else if (S === "processing" && this.st > PROCESS) this.go("disappearing");
    else if (S === "disappearing" && this.st > VANISH) this.go("hidden");
    this.draw(dt);
    this.raf = requestAnimationFrame((n) => this.tick(n));
  }
  envelope() {
    const { state, st } = this,
      r = this.opts.reducedMotion,
      p =
        state === "appearing"
          ? clamp(st / APPEAR, 0, 1)
          : state === "disappearing"
            ? clamp(st / VANISH, 0, 1)
            : 0;
    if (state === "hidden") return { vis: 0, open: 0, p };
    if (state === "appearing")
      return r
        ? { vis: eOutCubic(p), open: 1, p }
        : { vis: clamp(p * 2.2, 0, 1), open: eOutExpo(p), p };
    if (state === "disappearing")
      return r
        ? { vis: 1 - eInOutSine(p), open: 1, p }
        : { vis: 1 - eInOutSine(p), open: 1 - eInCubic(p) * 0.95, p };
    return { vis: 1, open: 1, p };
  }
  draw(dt) {
    const c = this.c,
      ctx = this.ctx,
      dpr = Math.min(2, devicePixelRatio || 1),
      w = c.clientWidth,
      h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const env = this.envelope();
    if (env.vis <= 0.002) {
      this.colA.fill(0);
      return;
    }
    const { sig, state, st: pe, t } = this,
      { theme, colour, warm, glow, reducedMotion: reduced } = this.opts,
      dark = theme === "dark",
      pal = PALETTE[dark ? "dark" : "light"],
      p = env.p;
    this.proc = lp(this.proc, state === "processing" ? 1 : 0, 0.3, dt);
    this.ph += (reduced ? 0 : 2.6 + 5 * sig.level) * dt;
    const cols = this.cols,
      rows = this.rows,
      pitch = 5,
      dot = 3.2,
      cx = w / 2,
      cy = h / 2,
      mid = (rows - 1) / 2,
      half = (cols - 1) / 2;
    const k = 1.6 + 1.6 * sig.centroid;
    // colour: how far the palette has "unfolded" — 0 = one cyan, 1 = cyan→amber across the field
    const spread = colour
      ? clamp(sig.energy * 1.25 + sig.level * 0.45, 0, 1) * warm
      : 0;
    ctx.globalCompositeOperation = "source-over";
    for (let col = 0; col < cols; col++) {
      const u = (col - half) / half,
        au = Math.abs(u),
        win = Math.pow(1 - u * u, 0.8);
      const wave = reduced
        ? 0.5
        : 0.5 + 0.5 * Math.sin(k * Math.PI * u - this.ph); // energy travels outward from the centre
      const target =
        clamp(
          (sig.level * (0.4 + 0.6 * wave) +
            sig.energy * 0.18 +
            sig.high * 0.25 * wave) *
            win *
            1.15,
          0,
          1,
        ) *
        (1 - this.proc);
      this.colA[col] = lp(
        this.colA[col],
        target,
        target > this.colA[col] ? 0.035 + 0.02 * au : 0.16 + 0.05 * au,
        dt,
      ); // outer columns trail by a beat
      const reach = this.colA[col] * (mid + 0.8);
      let colVis = 1,
        colScale = 1;
      if (state === "appearing" && !reduced) {
        const s = clamp((p * 1.3 - au * 0.3) / 0.4, 0, 1);
        colVis = s;
        colScale = eOutCubic(s);
      }
      if (state === "disappearing" && !reduced) {
        const s = 1 - sstep((1 - au) * 0.45, (1 - au) * 0.45 + 0.5, p);
        colVis = s;
        colScale = 0.5 + 0.5 * s;
      }
      let pulse = 0;
      if (this.proc > 0.01) {
        if (reduced) pulse = 0.25 + 0.25 * Math.sin(pe * 2.5);
        else
          for (let q = 0; q < 2; q++) {
            const r = (pe * 0.75 + q * 0.5) % 1,
              d = au - r;
            pulse += Math.exp(-(d * d) / (2 * 0.07 * 0.07)) * (1 - r * 0.6);
          }
      }
      const hue = clamp(
        0.02 + spread * (0.12 + 0.86 * au) + 0.08 * sig.centroid * spread,
        0,
        1,
      );
      for (let r = 0; r < rows; r++) {
        const ry = Math.abs(r - mid);
        let I = sstep(reach + 0.7, reach - 0.3, ry);
        if (ry === 0) {
          const idle = reduced ? 0.3 : 0.26 + 0.1 * Math.sin(t * 1.3 - u * 1.6);
          I = Math.max(
            I,
            idle * (1 - this.proc) +
              this.proc * (0.12 + 0.8 * Math.min(1, pulse)),
          );
        } else I *= 1 - this.proc;
        if (I <= 0.01) continue;
        let rgb = ramp5(
          pal,
          hue + 0.05 * (ry / mid) + (ry === 0 ? pulse * 0.3 * this.proc : 0),
        );
        if (dark && I > 0.6) rgb = mix(rgb, [255, 255, 255], (I - 0.6) * 0.6);
        const x = cx + (col - half) * pitch,
          y = cy + (r - mid) * pitch,
          d = dot * colScale * (0.85 + 0.15 * I);
        ctx.globalAlpha =
          env.vis * colVis * Math.min(1, (dark ? 0.15 : 0.1) + I);
        ctx.fillStyle = rgba(rgb, 1);
        if (dark && I > 0.45) {
          ctx.shadowColor = rgba(rgb, 0.9);
          ctx.shadowBlur = (6 + 6 * I) * glow;
        } else ctx.shadowBlur = 0;
        ctx.beginPath();
        rrect(ctx, x - d / 2, y - d / 2, d, d, d * 0.32);
        ctx.fill();
      }
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }
}

window.OpenVoiceWave = OpenVoiceWave;
