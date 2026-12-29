(function (root) {
  "use strict";
  root.OpenVoiceViews ||= {};
  root.OpenVoiceViews.templatesView = function (context) {
    const { data, icon, esc, button, empty } = context;

    const cards = data.templates
      .map(
        (item) =>
          `<article class="template-card${data.activeTemplate === item.id ? " selected" : ""}"><div class="template-top">${icon("templates")}<span class="template-number">#${item.number}</span></div><div><h3>${esc(item.name)}</h3><p>${esc(item.context)}</p></div><div class="template-actions"><button type="button" class="button ${data.activeTemplate === item.id ? "teal" : "secondary"}" data-action="use-template" data-id="${esc(item.id)}">${data.activeTemplate === item.id ? icon("check") + " Selected" : "Use template"}</button>${button("edit-template", "edit", "Edit template", `data-id="${esc(item.id)}"`)}${button("duplicate-template", "copy", "Duplicate template", `data-id="${esc(item.id)}"`)}</div></article>`,
      )
      .join("");
    return `<div class="section-heading" style="margin-top:4px"><div class="page-intro" style="margin:0"><h1>Words with a little context.</h1><p>Save the instructions you use again and again.</p></div><button type="button" class="button secondary" data-action="new-template">${icon("plus")}New template</button></div><div class="template-grid" style="margin-top:28px">${cards || empty("templates", "Your first template", "Give it a name and a context. Your shortcut will remember the rest.", "new-template", "Create template")}</div><p class="command-note">Try <code>Use template one</code> or <code>Use template Professional email</code> in the message box. You can also select a template here. Spoken commands can use the same parser when a transcription model is connected.</p>`;
  };
})(window);
