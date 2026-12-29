(async function () {
  "use strict";
  if (window.__OPEN_VOICE_DIAGNOSTICS_INSTALLED__) return;
  window.__OPEN_VOICE_DIAGNOSTICS_INSTALLED__ = true;
  const role = window.__OPEN_VOICE_DIAGNOSTICS_LABEL__;
  const invoke = window.__TAURI__.core.invoke;
  const listen = window.__TAURI__.event.listen;
  const send = (sample) => {
    if (sample.error && /sk-or-v1-|bearer\s|api[_ -]?key/i.test(sample.error))
      sample.error = "[redacted]";
    return invoke("diagnostics_renderer_sample", { sample }).catch(() => {});
  };
  window.addEventListener("error", (event) =>
    send({ kind: "error", error: event.message || "Renderer error" }),
  );
  window.addEventListener("unhandledrejection", (event) =>
    send({ kind: "error", error: String(event.reason) }),
  );
  const logError = console.error;
  console.error = (...messages) => {
    logError.apply(console, messages);
    send({ kind: "error", error: messages.map(String).join(" ") });
  };

  if (role === "main") {
    const deadline = performance.now() + 15000;
    const homeReady = () =>
      window.OpenVoiceApp &&
      document.querySelector("#main-content .page-intro h1")?.textContent ===
        "Hello, Windows test." &&
      document.querySelectorAll("#main-content .template-card").length === 4 &&
      document
        .querySelector("#main-content .home-mascot")
        ?.getBoundingClientRect().width > 0;
    while (!homeReady() && performance.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 50));
    if (homeReady()) {
      try {
        const workspace = await invoke("workspace_load");
        if (
          workspace?.version !== 1 ||
          workspace.settings?.name !== "Windows test"
        )
          throw new Error(
            "The native workspace did not match the rendered home.",
          );
      } catch (error) {
        await send({ kind: "error", error: String(error) });
        return;
      }
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      await send({ kind: "ready" });
      const toast = document.querySelector("#toast");
      if (toast) {
        let previous = "";
        new MutationObserver(() => {
          const message = toast.textContent.trim();
          if (message === previous) return;
          previous = message;
          if (
            /could not|failed|unavailable|not found|no microphone|not allowed|authentication|insufficient|permission|timed out|rate limited|provider returned/i.test(
              message,
            )
          ) {
            send({
              kind: "error",
              error: message.includes("sk-or-v1-") ? "[redacted]" : message,
            });
          }
        }).observe(toast, {
          childList: true,
          characterData: true,
          subtree: true,
        });
      }
    } else
      await send({
        kind: "error",
        error: "The main workspace did not finish initialization.",
      });
    return;
  }

  const canvas = document.querySelector("#indicator");
  const context = canvas?.getContext("2d", { willReadFrequently: true });
  if (!canvas || !context) {
    await send({
      kind: "error",
      error: "The voice indicator canvas is unavailable.",
    });
    return;
  }
  try {
    const snapshot = await invoke("overlay_ready");
    if (typeof snapshot?.listening !== "boolean")
      throw new Error("The native voice indicator state is invalid.");
  } catch (error) {
    await send({ kind: "error", error: String(error) });
    return;
  }
  let active = false;
  let previous = null;
  const metrics = {
    kind: "canvas",
    samples: 0,
    nonzeroFrames: 0,
    changedFrames: 0,
    edgeAlphaMax: 0,
    maxAlpha: 0,
  };

  function sampleCanvas() {
    if (!canvas.width || !canvas.height) return;
    const { width, height } = canvas;
    const pixels = context.getImageData(0, 0, width, height).data;
    let signature = 0;
    let maximum = 0;
    let edgeMaximum = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const offset = (y * width + x) * 4;
        const alpha = pixels[offset + 3];
        maximum = Math.max(maximum, alpha);
        if (y === 0 || y === height - 1 || x === 0 || x === width - 1)
          edgeMaximum = Math.max(edgeMaximum, alpha);
        if (alpha)
          signature =
            (signature +
              pixels[offset] * 3 +
              pixels[offset + 1] * 5 +
              pixels[offset + 2] * 7 +
              alpha * (x + y * 31)) >>>
            0;
      }
    }
    metrics.samples++;
    if (maximum) metrics.nonzeroFrames++;
    if (previous !== null && signature !== previous) metrics.changedFrames++;
    metrics.maxAlpha = Math.max(metrics.maxAlpha, maximum);
    metrics.edgeAlphaMax = Math.max(metrics.edgeAlphaMax, edgeMaximum);
    previous = signature;
  }

  await listen("voice-state", ({ payload }) => {
    active = payload === "listening";
    sampleCanvas();
    send(metrics);
  });
  setInterval(() => {
    if (active) sampleCanvas();
  }, 50);
  setInterval(() => send(metrics), 500);
  await send({ kind: "ready" });
})();
