(function (root) {
  "use strict";
  root.OpenVoiceViews ||= {};
  root.OpenVoiceViews.homeView = function (context) {
    const { data, esc, mascot, icon, rows } = context;

    const greeting = `Hello, ${esc(data.settings.name || "You")}.`;
    return `<div class="page-intro" style="text-align:center;margin:55px 0 40px">${mascot("home-mascot")}<h1>${greeting}</h1><p>A little room for everything you want to say.</p></div><div class="template-grid">${[
      [
        "record",
        "mic",
        "Capture a thought",
        "Start a new recording, right where you are.",
      ],
      [
        "new-chat",
        "messages",
        "Ask a quick question",
        "Make space for a clearer answer.",
      ],
      [
        "templates",
        "templates",
        "Give your words context",
        "Choose the instructions you want to keep.",
      ],
      [
        "import-audio",
        "upload",
        "Bring your audio along",
        "Keep a recording and its transcript together.",
      ],
    ]
      .map(
        ([action, symbol, title, description]) =>
          `<button type="button" class="template-card" style="text-align:left" data-action="${action}"><div class="template-top">${icon(symbol)}</div><div><h3>${title}</h3><p>${description}</p></div></button>`,
      )
      .join(
        "",
      )}</div><div class="section-heading"><h2>Recently saved</h2><button type="button" class="text-button" data-action="recordings">All recordings ↗</button></div>${rows(data.recordings.slice(0, 3))}`;
  };
})(window);
