(async function () {
  "use strict";
  const { listen } = window.__TAURI__.event;
  const waveform = new window.OpenVoiceWave(
    document.querySelector("#indicator"),
    { theme: "dark", colour: true },
  );
  waveform.autoEnd = false;
  const system = matchMedia("(prefers-color-scheme: dark)");
  let theme = "auto";
  const revision = { state: 0, theme: 0, preferences: 0 };
  const silence = () =>
    waveform.feed({ level: 0, low: 0, mid: 0, high: 0, centroid: 0.3 });
  const updateState = (listening) => {
    silence();
    if (listening) waveform.show();
    else waveform.hide();
  };
  const updateTheme = () =>
    waveform.setTheme(
      theme === "auto" ? (system.matches ? "dark" : "light") : theme,
    );
  system.addEventListener("change", updateTheme);
  await listen("voice-level", ({ payload }) => waveform.feed(payload));
  await listen("voice-state", ({ payload }) => {
    revision.state++;
    updateState(payload === "listening");
  });
  await listen("theme-changed", ({ payload }) => {
    theme = payload;
    revision.theme++;
    updateTheme();
  });
  await listen("wave-preferences", ({ payload }) => {
    waveform.setColour(payload.colour);
    waveform.setReducedMotion(payload.reducedMotion);
    revision.preferences++;
  });
  updateTheme();
  try {
    const snapshot = await window.__TAURI__.core.invoke("overlay_ready");
    if (revision.theme === 0) {
      theme = snapshot.theme;
      updateTheme();
    }
    if (revision.preferences === 0) {
      waveform.setColour(snapshot.colour);
      waveform.setReducedMotion(snapshot.reducedMotion);
    }
    if (revision.state === 0) updateState(snapshot.listening);
  } catch (error) {
    console.error("Voice indicator initialization failed:", String(error));
  }
})();
