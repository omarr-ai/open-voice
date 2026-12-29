/** Keeps the main workspace and voice indicator in sync with system appearance. */
(function (root) {
  "use strict";
  const system = matchMedia("(prefers-color-scheme: dark)");
  let preference = "auto";
  let onChange = () => {};

  function apply() {
    const resolved =
      preference === "auto" ? (system.matches ? "dark" : "light") : preference;
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
    onChange(resolved);
  }

  system.addEventListener("change", apply);
  root.OpenVoiceAppearance = Object.freeze({
    set(value, callback) {
      preference = ["light", "dark"].includes(value) ? value : "auto";
      if (callback) onChange = callback;
      apply();
      root.OpenVoiceNative?.setTheme(preference).catch(() => {});
    },
    get resolved() {
      return document.documentElement.dataset.theme || "dark";
    },
  });
})(window);
