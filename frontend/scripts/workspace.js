"use strict";
(async () => {
  const native = window.OpenVoiceNative;
  if (!native) {
    document.body.textContent =
      "Open Voice is a desktop application. Launch the installed app to open your workspace.";
    return;
  }
  const $ = (selector) => document.querySelector(selector);
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[char],
    );
  const uid = () =>
    crypto.randomUUID?.() ||
    `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const messageOf = (error) =>
    typeof error === "string"
      ? error
      : error?.message || "The operation could not be completed.";
  const workspaceVersion = 1;
  const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const icon = window.OpenVoiceIcons.render;
  const mascot = (extra = "") =>
    `<svg class="project-avatar ${extra}" aria-hidden="true"><use href="#project-mascot"/></svg>`;
  function hydrateIcons(root = document) {
    root.querySelectorAll("[data-icon]").forEach((node) => {
      node.innerHTML = icon(node.dataset.icon);
    });
  }
  const date = (value) =>
    new Intl.DateTimeFormat("en", {
      month: "short",
      day: "numeric",
      timeZone: data?.profile?.timeZone || TZ,
    }).format(new Date(value));
  const clock = (value) =>
    new Intl.DateTimeFormat("en", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: data?.profile?.timeZone || TZ,
    }).format(new Date(value));
  const duration = (seconds) =>
    `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  const words = (text) =>
    String(text || "")
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
  const defaults = {
    version: 1,
    settings: {
      name: "You",
      assistantModel: "cloud-assistant",
      transcriptionModel: "cloud-speech",
      shortcut: "Control+Shift+Space",
      autoTranscribe: true,
      theme: "auto",
      spokenLanguage: "auto",
      copyTranscripts: true,
      pasteTranscripts: true,
      colour: true,
      reducedMotion: false,
      speechRate: 1,
      chatWidth: null,
    },
    templates: [
      {
        id: "email",
        number: 1,
        name: "Professional email",
        context:
          "Turn my spoken thoughts into a clear, professional email. Preserve the meaning and facts, remove filler words, use a natural greeting, organize the message into short paragraphs, and end with a concise sign-off. Do not invent details.",
      },
      {
        id: "meeting",
        number: 2,
        name: "Meeting notes",
        context:
          "Organize this dictation into concise meeting notes. Include a summary, key decisions, and action items. Only include people, dates, and responsibilities that are actually mentioned.",
      },
      {
        id: "quick",
        number: 3,
        name: "Quick answer",
        context:
          "Answer my question directly in a few clear sentences. Use plain language, give a useful example when needed, and ask for clarification when essential information is missing.",
      },
    ],
    activeTemplate: "email",
    recordings: [],
    models: [],
    conversations: [],
  };
  defaults.recordings = [];
  defaults.conversations = [];
  defaults.activeTemplate = null;
  defaults.models = [
    {
      id: "cloud-speech",
      name: "GPT Transcribe",
      kind: "transcription",
      provider: "OpenRouter · cloud",
      preset: "openrouter",
      transport: "cloud",
      model: "openai/gpt-transcribe",
      endpoint: "https://openrouter.ai/api/v1",
      connected: true,
    },
    {
      id: "cloud-economy",
      name: "Whisper Turbo · economy",
      kind: "transcription",
      provider: "OpenRouter · cloud",
      preset: "openrouter",
      transport: "cloud",
      model: "openai/whisper-large-v3-turbo",
      endpoint: "https://openrouter.ai/api/v1",
      connected: true,
    },
    {
      id: "cloud-assistant",
      name: "GPT 4.1 Mini",
      kind: "assistant",
      provider: "OpenRouter · cloud",
      preset: "openrouter",
      transport: "cloud",
      model: "openai/gpt-4.1-mini",
      endpoint: "https://openrouter.ai/api/v1",
      connected: true,
    },
    {
      id: "system-voice",
      name: "System voice",
      kind: "voice",
      provider: "System speech synthesis",
      model: "default",
      endpoint: "",
      connected: true,
      builtin: true,
    },
  ];
  let data;
  try {
    const saved = await native.loadWorkspace();
    data =
      saved?.version === workspaceVersion &&
      ["recordings", "templates", "models", "conversations"].every((name) =>
        Array.isArray(saved[name]),
      )
        ? saved
        : structuredClone(defaults);
    data.settings = { ...defaults.settings, ...data.settings };
  } catch (error) {
    document.body.textContent = `Open Voice could not load your workspace. Your existing data has not been replaced. ${String(error)}`;
    return;
  }
  data.profile = {
    id: uid(),
    email: "",
    language: "auto",
    timeZone: TZ,
    avatar: "",
    writingTone: "natural",
    writingPreferences: "",
    createdAt: Date.now(),
    ...data.profile,
  };
  let route = "home",
    query = "",
    filter = "all",
    modelFilter = "all";
  let selectedRecording = data.recordings[0]?.id || null;
  let conversationId = data.conversations[0]?.id || null;
  let focus = null,
    editingTranscript = false,
    submitting = false;
  let toastTimer;
  let recorder = null,
    recordingStarted = 0,
    recordingTick = null;
  let recordingTemplate = null;

  let abortRequest = null;
  const wave = new window.OpenVoiceWave($("#voice-overlay"), {
    theme: "dark",
    colour: data.settings.colour,
    reducedMotion:
      data.settings.reducedMotion ||
      matchMedia("(prefers-reduced-motion: reduce)").matches,
  });
  wave.autoEnd = false;
  const notify = (message) => {
    clearTimeout(toastTimer);
    $("#toast").textContent = message;
    $("#toast").classList.add("visible");
    toastTimer = setTimeout(
      () => $("#toast").classList.remove("visible"),
      4200,
    );
  };
  function save() {
    native.saveWorkspace(data).catch((error) => notify(String(error)));
    return true;
  }
  const storeAudio = (id, blob) => native.storeAudio(id, blob);
  const getAudio = (id) => native.getAudio(id);
  const deleteAudio = (id) => native.deleteAudio(id);
  const audioPlayer = window.OpenVoiceAudioPlayer.create({
    loadAudio: getAudio,
    onChange: updatePlayback,
    onError: notify,
  });
  const template = () =>
    data.templates.find((item) => item.id === data.activeTemplate);
  const currentRecording = () =>
    data.recordings.find((item) => item.id === selectedRecording);
  const currentConversation = () =>
    data.conversations.find((item) => item.id === conversationId);
  function makeConversation() {
    const item = {
      id: uid(),
      title: "New conversation",
      updatedAt: Date.now(),
      messages: [],
    };
    data.conversations.unshift(item);
    conversationId = item.id;
    save();
    renderChat();
    return item;
  }
  function setTemplate(id, feedback = true, refreshView = true) {
    data.activeTemplate = id || null;
    save();
    renderTemplateSelection();
    if (route === "templates" && refreshView) renderMain();
    if (feedback)
      notify(
        id
          ? `Using template ${template()?.number}: ${template()?.name}`
          : "Template cleared",
      );
  }
  function renderTemplateSelection() {
    const item = template();
    $("#active-template").innerHTML =
      `<i></i><span>${esc(item?.name || "No template")}</span>`;
    $("#composer-template").innerHTML = item
      ? `${icon("templates")}<button type="button" data-action="template-picker">Template ${item.number} · ${esc(item.name)}</button><button type="button" data-action="clear-template" aria-label="Clear active template">×</button>`
      : `${icon("templates")}<button type="button" data-action="template-picker">Add a template</button>`;
  }
  function button(action, name, label, extra = "") {
    return `<button type="button" class="icon-button small" data-action="${action}" aria-label="${esc(label)}" title="${esc(label)}" ${extra}>${icon(name)}</button>`;
  }
  function navigate(next) {
    route = next;
    query = "";
    filter = "all";
    editingTranscript = false;
    if (next === "messages" && innerWidth <= 800)
      $("#workspace").classList.add("mobile-chat");
    else $("#workspace").classList.remove("mobile-chat");
    renderNavigation();
    renderMain();
  }
  function renderNavigation() {
    const items = [
      ["home", "Home", "home"],
      ["recordings", "Recordings", "mic"],
      ["messages", "Messages", "messages"],
      ["templates", "Templates", "templates"],
      ["models", "Models", "models"],
    ];
    $("#navigation").innerHTML = items
      .map(
        ([id, name, symbol]) =>
          `<button type="button" class="nav-button${route === id ? " active" : ""}" data-nav="${id}" title="${name}" aria-label="${name}" ${route === id ? 'aria-current="page"' : ""}>${icon(symbol)}</button>`,
      )
      .join("");
    $('[data-nav="settings"]').classList.toggle("active", route === "settings");
    $(".profile").innerHTML = data.profile.avatar
      ? `<img src="${esc(data.profile.avatar)}" alt="Your profile photo">`
      : esc((data.settings.name || "You").slice(0, 1).toUpperCase());
    $(".profile").classList.toggle("active", route === "profile");
    $(".profile").setAttribute(
      "aria-label",
      `${data.settings.name || "Your"} profile`,
    );
    $("#page-title").textContent = {
      home: "Open Voice",
      recordings: "Recordings",
      messages: "Messages",
      templates: "Templates",
      models: "Models",
      settings: "Settings",
      profile: "Your profile",
    }[route];
  }
  function empty(symbol, title, text, action = "", label = "") {
    return `<div class="empty">${icon(symbol)}<h3>${esc(title)}</h3><p>${esc(text)}</p>${action ? `<button type="button" class="button secondary" data-action="${action}">${esc(label)}</button>` : ""}</div>`;
  }
  function rows(records) {
    return records
      .map(
        (item) =>
          `<button type="button" class="recording-row${item.id === selectedRecording ? " selected" : ""}" data-action="select-recording" data-id="${esc(item.id)}"><span class="recording-symbol">${icon(item.kind === "imported" ? "upload" : "audio")}</span><span class="grow"><span class="recording-name">${esc(item.title)}</span><span class="recording-meta">${date(item.createdAt)} · ${clock(item.createdAt)} · ${item.sample ? "Sample transcript" : item.kind === "imported" ? "Imported audio" : "Recording"}</span></span><span class="row-tail">${duration(item.seconds || 0)}</span></button>`,
      )
      .join("");
  }
  function recordingView() {
    return window.OpenVoiceViews.recordingView(viewContext());
  }
  function templatesView() {
    return window.OpenVoiceViews.templatesView(viewContext());
  }
  function modelsView() {
    return window.OpenVoiceViews.modelsView(viewContext());
  }
  function settingsView() {
    return window.OpenVoiceSettings.render(data, shortcutControl());
  }
  function messagesView() {
    return window.OpenVoiceViews.messagesView(viewContext());
  }
  function shortcutControl() {
    const presets = ["Control+Shift+Space", "Alt+Space", "Control+Alt+Space"];
    const current = data.settings.shortcut;
    const values = presets.includes(current) ? presets : [...presets, current];
    return `<select class="field-select" data-setting="shortcut" aria-label="Voice shortcut">${values.map((value) => `<option value="${esc(value)}" ${value === current ? "selected" : ""}>${esc(value)}</option>`).join("")}<option value="__custom__" data-custom-action="true">Customize shortcut…</option></select>`;
  }
  let pendingShortcut = null;
  function customizeShortcut() {
    pendingShortcut = null;
    openDialog(
      "Make it your shortcut",
      "Choose the keys that feel natural to you.",
      `<div class="shortcut-recorder" id="shortcut-recorder" tabindex="0" role="group" aria-label="Press your preferred key combination"><span class="shortcut-recorder-icon">${icon("audio")}</span><div id="shortcut-preview">Press your shortcut</div><span class="shortcut-recorder-hint" id="shortcut-recorder-hint">For example, Ctrl + Shift + D</span></div><p class="field-help">Use a modifier with a letter or number, or choose a function key. System-reserved combinations may not be available.</p><div class="form-error" id="shortcut-error"></div>`,
      `${cancelButton}<button type="button" class="button" id="save-custom-shortcut" disabled>Save shortcut</button>`,
    );
    $("#shortcut-recorder").focus();
    $("#save-custom-shortcut").onclick = async () => {
      if (!pendingShortcut) return;
      try {
        await native.setShortcut(pendingShortcut.label);
      } catch (error) {
        $("#shortcut-error").textContent = String(error);
        return;
      }
      data.settings.shortcut = pendingShortcut.label;
      data.settings.shortcutCode = pendingShortcut.code;
      const saved = save();
      closeDialog();
      renderMain();
      if (saved) notify("Custom shortcut saved");
    };
  }
  function captureShortcut(event) {
    if (!$("#dialog").open || !$("#shortcut-recorder")) return false;
    if (
      document.activeElement &&
      document.activeElement !== $("#shortcut-recorder") &&
      document.activeElement !== document.body &&
      document.activeElement !== $("#dialog")
    )
      return false;
    if (event.key === "Escape") return false;
    if (event.key === "Tab") return true;
    event.preventDefault();
    event.stopPropagation();
    if (
      ["Control", "Alt", "Shift", "Meta", "AltGraph"].includes(event.key) ||
      event.repeat
    )
      return true;
    const modifiers = [
      event.ctrlKey && "Control",
      event.altKey && "Alt",
      event.shiftKey && "Shift",
      event.metaKey && "Meta",
    ].filter(Boolean);
    const functionKey = /^F(?:[1-9]|1[0-2])$/.test(event.code);
    if (
      !event.code ||
      (!functionKey && !event.ctrlKey && !event.altKey && !event.metaKey)
    ) {
      $("#shortcut-error").textContent =
        "Add Ctrl, Alt, or Command to this key.";
      return true;
    }
    const reserved =
      ((event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        ["KeyW", "KeyT", "KeyN", "KeyL", "KeyR"].includes(event.code)) ||
      ["F1", "F5", "F11", "F12"].includes(event.code);
    if (reserved) {
      $("#shortcut-error").textContent =
        "That combination is reserved by the system. Try another.";
      return true;
    }
    const keyName =
      event.code === "Space"
        ? "Space"
        : event.code.startsWith("Key")
          ? event.code.slice(3)
          : event.code.startsWith("Digit")
            ? event.code.slice(5)
            : event.code.startsWith("Numpad")
              ? "Num " + event.code.slice(6)
              : event.code;
    pendingShortcut = {
      label: [...modifiers, keyName].join("+"),
      code: event.code,
    };
    $("#shortcut-preview").innerHTML =
      `<span class="select-keycaps">${[...modifiers, keyName].map((value) => `<kbd>${esc(value === "Control" ? "Ctrl" : value === "Meta" ? "⌘" : value)}</kbd>`).join('<span class="key-plus">+</span>')}</span>`;
    $("#shortcut-recorder-hint").textContent =
      "Looks good. Save it, or press a different combination.";
    $("#shortcut-error").textContent = "";
    $("#save-custom-shortcut").disabled = false;
    return true;
  }
  function activityView() {
    const filter = data.profile.activityFilter || "all";
    const activity = window.OpenVoiceActivity.build(
      data.recordings,
      data.conversations,
      data.profile.timeZone,
      filter,
    );
    const cells = activity.days
      .map(
        (day) =>
          `<button type="button" class="activity-cell${day.today ? " today" : ""}" tabindex="${day.today ? "0" : "-1"}" data-level="${day.level}" data-action="activity-day" data-date="${day.key}" data-tooltip="${esc(`${day.count} ${day.count === 1 ? "activity" : "activities"} · ${day.label}`)}" aria-label="${esc(`${day.count} ${day.count === 1 ? "activity" : "activities"} on ${day.label}`)}" ${day.outside ? 'disabled aria-hidden="true" data-outside="true"' : ""}></button>`,
      )
      .join("");
    return `<section class="card profile-activity" id="profile-activity"><div class="activity-heading"><div><h2>Your activity</h2><p>${activity.total.toLocaleString()} ${activity.total === 1 ? "activity" : "activities"} in the last year</p></div><label class="activity-filter"><select class="field-select" id="activity-filter" aria-label="Activity type">${[
      ["all", "All activity"],
      ["recordings", "Recordings"],
      ["messages", "Messages"],
    ]
      .map(
        ([value, label]) =>
          `<option value="${value}" ${value === filter ? "selected" : ""}>${label}</option>`,
      )
      .join(
        "",
      )}</select></label></div><div class="activity-scroll"><div class="activity-chart"><div class="activity-weekdays" aria-hidden="true"><span style="grid-row:2">Mon</span><span style="grid-row:4">Wed</span><span style="grid-row:6">Fri</span></div><div><div class="activity-months" style="grid-template-columns:repeat(${activity.columns},10px)" aria-hidden="true">${activity.months.map((month) => `<span style="grid-column:${month.column + 1}">${month.label}</span>`).join("")}</div><div class="activity-grid" role="group" aria-label="Daily recording and message activity">${cells}</div></div></div></div><div class="activity-footer"><span>${activity.activeDays} active ${activity.activeDays === 1 ? "day" : "days"} · samples excluded</span><span class="activity-legend" aria-label="Darker squares mean less activity, brighter teal squares mean more"><span>Less</span>${[0, 1, 2, 3, 4].map((level) => `<i data-level="${level}"></i>`).join("")}<span>More</span></span></div></section>`;
  }
  function refreshActivity() {
    const current = $("#profile-activity");
    if (!current) return;
    const restore =
      document.activeElement && current.contains(document.activeElement);
    hideActivityTooltip();
    current.outerHTML = activityView();
    window.OpenVoiceSelects.enhance($("#profile-activity"));
    if (restore) $("#profile-activity .select-trigger")?.focus();
  }
  function activityDay(key) {
    const activity = window.OpenVoiceActivity.build(
      data.recordings,
      data.conversations,
      data.profile.timeZone,
      data.profile.activityFilter || "all",
    );
    const day = activity.days.find((item) => item.key === key);
    if (!day || day.outside) return;
    openDialog(
      day.label,
      `${day.count} ${day.count === 1 ? "activity" : "activities"} in your workspace.`,
      day.items.length
        ? `<div class="menu-list">${day.items.map((item) => `<button type="button" class="menu-item" data-action="${item.type === "recording" ? "open-activity-recording" : "open-activity-chat"}" data-id="${esc(item.id)}">${icon(item.type === "recording" ? "mic" : "messages")}<div class="grow"><h3>${esc(item.title)}</h3><p>${item.type === "recording" ? "Recording" : "Message"} · ${clock(item.at)}</p></div></button>`).join("")}</div>`
        : '<div class="activity-empty">A quiet day. Your recordings and messages will show up here as you use Open Voice.</div>',
      '<button type="button" class="button secondary" data-close>Done</button>',
    );
  }
  function hideActivityTooltip() {
    $("#activity-tooltip")?.remove();
  }
  function showActivityTooltip(cell) {
    hideActivityTooltip();
    if (!cell || cell.disabled) return;
    const tooltip = document.createElement("div");
    tooltip.id = "activity-tooltip";
    tooltip.className = "activity-tooltip";
    tooltip.setAttribute("role", "tooltip");
    tooltip.textContent = cell.dataset.tooltip;
    document.body.appendChild(tooltip);
    const rect = cell.getBoundingClientRect(),
      box = tooltip.getBoundingClientRect();
    const left = Math.max(
      10,
      Math.min(
        rect.left + rect.width / 2 - box.width / 2,
        innerWidth - box.width - 10,
      ),
    );
    const top =
      rect.top > box.height + 12 ? rect.top - box.height - 8 : rect.bottom + 8;
    Object.assign(tooltip.style, { left: `${left}px`, top: `${top}px` });
  }
  document.addEventListener("pointerover", (event) => {
    const cell = event.target.closest?.(".activity-cell");
    if (cell) showActivityTooltip(cell);
  });
  document.addEventListener("pointerout", (event) => {
    if (event.target.closest?.(".activity-cell")) hideActivityTooltip();
  });
  document.addEventListener("focusin", (event) => {
    const cell = event.target.closest?.(".activity-cell");
    if (cell) showActivityTooltip(cell);
  });
  document.addEventListener("focusout", (event) => {
    if (event.target.closest?.(".activity-cell")) hideActivityTooltip();
  });
  document.addEventListener("click", hideActivityTooltip);
  document.addEventListener("scroll", hideActivityTooltip, true);
  document.addEventListener("keydown", (event) => {
    const cell = event.target.closest?.(".activity-cell");
    if (!cell) return;
    const offsets = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
    if (!(event.key in offsets) && !["Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const cells = [
        ...$("#profile-activity").querySelectorAll(".activity-cell"),
      ].filter((item) => !item.disabled),
      index = cells.indexOf(cell);
    let next = index + (offsets[event.key] || 0);
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = cells.length - 1;
    next = Math.max(0, Math.min(cells.length - 1, next));
    cells.forEach((item) => (item.tabIndex = -1));
    cells[next].tabIndex = 0;
    cells[next].focus();
  });
  function profileView() {
    return window.OpenVoiceViews.profileView(viewContext());
  }
  function saveProfile() {
    const name = $("#profile-name").value.trim(),
      email = $("#profile-email").value.trim(),
      timeZone = $("#profile-timezone").value.trim();
    if (!name) {
      $("#profile-error").textContent = "Add a display name.";
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      $("#profile-error").textContent = "Enter a valid email address.";
      return;
    }
    try {
      new Intl.DateTimeFormat("en", { timeZone });
    } catch {
      $("#profile-error").textContent =
        "Enter a valid time zone, such as Asia/Tokyo.";
      return;
    }
    data.settings.name = name;
    Object.assign(data.profile, {
      email,
      timeZone,
      language: $("#profile-language").value,
      writingTone: $("#profile-tone").value,
      writingPreferences: $("#profile-preferences").value.trim(),
    });
    const saved = save();
    renderNavigation();
    renderMain();
    if (saved) notify("Profile saved");
  }
  async function changeProfilePhoto(file) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      notify("Choose a PNG, JPG, or WebP photo.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      notify("Choose a profile photo smaller than 2 MB.");
      return;
    }
    try {
      const image = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      data.profile.avatar = image;
      const saved = save();
      renderNavigation();
      renderMain();
      if (saved) notify("Profile photo updated");
    } catch {
      notify("That photo could not be loaded.");
    }
  }
  function homeView() {
    return window.OpenVoiceViews.homeView(viewContext());
  }
  function viewContext() {
    return {
      data,
      icon,
      esc,
      mascot,
      button,
      empty,
      rows,
      date,
      clock,
      duration,
      words,
      query,
      filter,
      modelFilter,
      selectedRecording,
      currentRecording,
      editingTranscript,
      playback: audioPlayer.snapshot(
        selectedRecording,
        currentRecording()?.seconds,
      ),
      conversationId,
      activityView,
    };
  }
  function renderMain() {
    const views = {
      recordings: recordingView,
      templates: templatesView,
      models: modelsView,
      settings: settingsView,
      messages: messagesView,
      home: homeView,
      profile: profileView,
    };
    $("#main-content").innerHTML = views[route]();
    hydrateIcons($("#main-content"));
    window.OpenVoiceSelects.enhance($("#main-content"));
    if (route === "recordings" && $("[data-audio-recording]")) {
      updatePlayback();
      audioPlayer.prepare(currentRecording());
    }
  }
  function renderChat() {
    const conversation = currentConversation();
    $("#conversation-title").textContent =
      conversation?.title || "New conversation";
    const messages = conversation?.messages || [];
    $("#messages").innerHTML = messages.length
      ? messages
          .map((message) =>
            message.role === "system"
              ? `<div class="message-system">${esc(message.text)}</div>`
              : message.role === "user"
                ? `<div class="message-user"><div class="user-bubble" dir="auto">${esc(message.text)}</div><div class="message-actions">${button("copy-message", "copy", "Copy message", `data-id="${esc(message.id)}"`)}</div></div>`
                : `<article class="message-agent"><div class="agent-heading"><span class="agent-avatar">${mascot()}</span><strong>Open Voice</strong><time>${clock(message.createdAt)}</time></div><div class="agent-body" dir="auto">${esc(message.text)}</div><div class="agent-meta">${message.sample ? "Example conversation · Professional email template" : esc(message.model || "Your assistant")}</div><div class="agent-tools">${button("read-message", "speaker", "Read aloud", `data-id="${esc(message.id)}"`)}${button("copy-message", "copy", "Copy answer", `data-id="${esc(message.id)}"`)}${button("insert-answer", "edit", "Save as transcript", `data-id="${esc(message.id)}"`)}</div></article>`,
          )
          .join("")
      : `<div class="welcome"><span class="agent-avatar">${mascot()}</span><h3>What’s on your mind?</h3>Ask a question, work with a recording, or choose a template for your next thought.<span>Try “Use template one”</span></div>`;
    if (submitting)
      $("#messages").insertAdjacentHTML(
        "beforeend",
        '<div class="thinking"><i></i><i></i><i></i><span style="margin-left:7px">Thinking…</span></div>',
      );
    $("#messages").scrollTop = $("#messages").scrollHeight;
    const selected = data.models.find(
      (item) => item.id === data.settings.assistantModel,
    );
    $("#model-label").textContent = selected?.name || "Choose model";
    $("#composer-footnote").textContent =
      selected?.id === "preview"
        ? "Example workspace · connect a model for live answers"
        : selected?.connected
          ? `Using ${selected.name}`
          : "Connect a model in Models for live answers";
    $("#send-button").disabled = !$("#draft").value.trim() && !submitting;
    $("#send-button").innerHTML = icon(submitting ? "stop" : "arrow-up");
    $("#send-button").setAttribute(
      "aria-label",
      submitting ? "Stop response" : "Send message",
    );
  }
  function pushMessage(conversation, role, text, extra = {}) {
    const item = { id: uid(), role, text, createdAt: Date.now(), ...extra };
    conversation.messages.push(item);
    conversation.updatedAt = Date.now();
    if (role === "user" && conversation.title === "New conversation")
      conversation.title = text.slice(0, 52);
    save();
    renderChat();
    if (route === "messages") renderMain();
    if (route === "profile") refreshActivity();
    return item;
  }
  function openDialog(title, description, body, footer = "") {
    window.OpenVoiceSelects.close();
    $("#dialog-content").innerHTML =
      `<div class="dialog-heading"><div class="grow"><h2>${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ""}</div><button type="button" class="icon-button small" data-close aria-label="Close dialog">${icon("x")}</button></div>${body}${footer ? `<div class="dialog-footer">${footer}</div>` : ""}`;
    $("#dialog-form").onsubmit = (event) => event.preventDefault();
    if (!$("#dialog").open) $("#dialog").showModal();
    window.OpenVoiceSelects.enhance($("#dialog"));
    setTimeout(
      () =>
        $("#dialog")
          .querySelector(
            'input:not([type="hidden"]),textarea,select,button:not([data-close])',
          )
          ?.focus(),
      0,
    );
  }
  const closeDialog = () => $("#dialog").close();
  const cancelButton =
    '<button type="button" class="button secondary" data-close>Cancel</button>';
  function templatePicker() {
    openDialog(
      "Use a template",
      "Your saved context, ready when you need it.",
      `<div class="menu-list">${data.templates.map((item) => `<button type="button" class="menu-item${data.activeTemplate === item.id ? " selected" : ""}" data-action="pick-template" data-id="${esc(item.id)}">${icon("templates")}<div class="grow"><h3>${item.number}. ${esc(item.name)}</h3><p>${esc(item.context.slice(0, 115))}${item.context.length > 115 ? "…" : ""}</p></div></button>`).join("")}</div><p class="field-help">You can also type “Use template one” or use the template’s name.</p>`,
      '<button type="button" class="button secondary" data-action="new-template">Create template</button>',
    );
  }
  function editTemplate(id = null) {
    const item = data.templates.find((item) => item.id === id);
    const number =
      item?.number ||
      Math.max(0, ...data.templates.map((item) => item.number)) + 1;
    openDialog(
      item ? "Edit template" : "New template",
      `Template ${number} · Say “Use template ${number}” to choose it.`,
      `<label class="field"><span class="field-label">Name</span><input class="field-input" id="template-name" maxlength="60" value="${esc(item?.name || "")}" placeholder="e.g. Professional email" required></label><label class="field"><span class="field-label">Context & instructions</span><textarea class="field-textarea" id="template-context" maxlength="12000" placeholder="Tell Open Voice how to use your words…" required>${esc(item?.context || "")}</textarea><span class="field-help">These instructions are included with requests when this template is active.</span></label><div class="form-error" id="form-error"></div>`,
      `${item ? `<button type="button" class="button danger" style="margin-right:auto" data-action="delete-template" data-id="${esc(item.id)}">Delete</button>` : ""}${cancelButton}<button type="button" class="button" data-action="save-template" data-id="${esc(id || "")}" data-number="${number}">Save template</button>`,
    );
    $("#dialog-form").onsubmit = (event) => {
      event.preventDefault();
      saveTemplate(id, number);
    };
  }
  function saveTemplate(id, number) {
    const name = $("#template-name").value.trim(),
      context = $("#template-context").value.trim();
    if (!name || !context) {
      $("#form-error").textContent =
        "Give your template a name and some context.";
      return;
    }
    if (
      data.templates.some(
        (item) =>
          item.id !== id &&
          window.OpenVoiceTemplateCommands.normalize(item.name) ===
            window.OpenVoiceTemplateCommands.normalize(name),
      )
    ) {
      $("#form-error").textContent = "A template already uses that name.";
      return;
    }
    const item = { id: id || uid(), number: Number(number), name, context };
    if (id)
      data.templates = data.templates.map((old) =>
        old.id === id ? item : old,
      );
    else data.templates.push(item);
    save();
    closeDialog();
    renderMain();
    renderTemplateSelection();
    notify(`Template ${number} saved`);
  }
  function modelPicker() {
    openDialog(
      "Choose an assistant",
      "Use a connected model for live replies.",
      `<div class="menu-list">${data.models
        .filter((item) => item.kind === "assistant")
        .map(
          (item) =>
            `<button type="button" class="menu-item${data.settings.assistantModel === item.id ? " selected" : ""}" data-action="pick-model" data-id="${esc(item.id)}"><span class="menu-dot${item.connected ? " online" : ""}"></span><div class="grow"><h3>${esc(item.name)}</h3><p>${item.id === "preview" ? "Save messages and try the workspace without a model." : item.connected ? esc(item.model) + " · connected endpoint" : "Configure an endpoint to connect"}</p></div>${data.settings.assistantModel === item.id ? icon("check") : ""}</button>`,
        )
        .join("")}</div>`,
      '<button type="button" class="button secondary" data-action="manage-models">Manage models</button>',
    );
  }
  function editModel(id = null, local = false) {
    window.OpenVoiceModelSettings.open({
      item: data.models.find((item) => item.id === id),
      local,
      escape: esc,
      openDialog,
      closeDialog,
      notify,
      async onSave(item) {
        const index = data.models.findIndex((model) => model.id === item.id);
        if (index < 0) data.models.push(item);
        else data.models[index] = item;
        await native.saveWorkspace(data);
        renderMain();
        renderChat();
      },
    });
  }
  function selectModel(id) {
    const item = data.models.find((item) => item.id === id);
    if (!item) return;
    if (item.kind === "voice") {
      notify("Use Read aloud on an answer to hear the system voice.");
      return;
    }
    if (!item.connected && item.id !== "preview") {
      editModel(id);
      return;
    }
    data.settings[
      item.kind === "assistant" ? "assistantModel" : "transcriptionModel"
    ] = id;
    save();
    renderMain();
    renderChat();
    notify(`${item.name} selected`);
  }
  function confirmAction(title, text, accept, danger = true) {
    openDialog(
      title,
      text,
      "",
      `${cancelButton}<button type="button" class="button${danger ? " danger" : ""}" id="confirm-action">${danger ? "Delete" : "Confirm"}</button>`,
    );
    $("#confirm-action").onclick = async () => {
      closeDialog();
      await accept();
    };
  }
  async function copyText(text) {
    try {
      await native.copyText(text);
      notify("Copied");
    } catch {
      openDialog(
        "Copy text",
        "Select the text below to copy it.",
        `<textarea class="field-textarea" id="copy-fallback" readonly>${esc(text)}</textarea>`,
        '<button type="button" class="button secondary" data-close>Done</button>',
      );
      $("#copy-fallback").select();
    }
  }
  function download(blob, filename) {
    native.saveFile(blob, filename).catch((error) => notify(String(error)));
  }
  async function importWorkspace() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = async () => {
      try {
        const file = input.files[0];
        if (!file) return;
        if (file.size > 20 * 1024 * 1024)
          throw new Error("Choose a workspace export smaller than 20 MB.");
        const incoming = JSON.parse(await file.text());
        if (
          incoming.version !== 1 ||
          !["recordings", "templates", "models", "conversations"].every(
            (name) => Array.isArray(incoming[name]),
          )
        )
          throw new Error("This is not a valid workspace export.");
        for (const name of ["recordings", "templates", "conversations"]) {
          const known = new Set(data[name].map((item) => item.id));
          for (const item of incoming[name])
            if (!known.has(item.id))
              data[name].push(
                name === "recordings" ? { ...item, hasAudio: false } : item,
              );
        }
        await native.saveWorkspace(data);
        renderMain();
        renderChat();
        notify(
          "Workspace text imported. Download and import audio separately from the original workspace.",
        );
      } catch (error) {
        notify(String(error));
      }
    };
    input.click();
  }
  function safeName(text) {
    return (
      String(text)
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
        .slice(0, 100) || "Open Voice"
    );
  }
  function updatePlayback() {
    const container = $("[data-audio-recording]");
    if (!container) return;
    const item = currentRecording();
    if (!item || container.dataset.audioRecording !== item.id) return;
    const state = audioPlayer.snapshot(item.id, item.seconds);
    const timeline = container.querySelector("[data-audio-seek]");
    const label = container.querySelector("[data-audio-time]");
    const play = container.querySelector(".play-audio");
    const progress = (state.progress * 100).toFixed(3) + "%";
    if (timeline.playbackProgress !== progress) {
      timeline.style.setProperty("--playback-progress", progress);
      timeline.playbackProgress = progress;
    }
    const elapsed = Math.floor(state.currentTime);
    const total = state.duration.toFixed(3);
    if (
      timeline.playbackSecond !== elapsed ||
      timeline.playbackDuration !== total ||
      timeline.playbackEnded !== (state.progress === 1)
    ) {
      timeline.setAttribute("aria-valuemax", total);
      timeline.setAttribute(
        "aria-valuenow",
        state.progress === 1 ? total : String(elapsed),
      );
      timeline.setAttribute(
        "aria-valuetext",
        duration(state.currentTime) + " of " + duration(state.duration),
      );
      label.textContent =
        duration(state.currentTime) + " / " + duration(state.duration);
      timeline.playbackSecond = elapsed;
      timeline.playbackDuration = total;
      timeline.playbackEnded = state.progress === 1;
    }
    if (timeline.playbackLoading !== state.loading) {
      timeline.setAttribute("aria-busy", String(state.loading));
      timeline.playbackLoading = state.loading;
    }
    const progressState = state.progress > 0 ? "started" : "empty";
    if (timeline.dataset.progress !== progressState)
      timeline.dataset.progress = progressState;
    if (timeline.waveformPeaks !== state.peaks) {
      const peaks =
        state.peaks || new Array(window.OpenVoiceAudioPlayer.peakCount).fill(0);
      const bars = peaks
        .map(
          (peak) =>
            '<i style="height:' + (3 + peak * 29).toFixed(1) + 'px"></i>',
        )
        .join("");
      timeline.querySelectorAll("[data-audio-bars]").forEach((layer) => {
        layer.innerHTML = bars;
      });
      timeline.waveformPeaks = state.peaks;
      timeline.classList.toggle("waveform-unavailable", !state.peaks);
    }
    if (play.dataset.playing !== String(state.playing)) {
      play.innerHTML = icon(state.playing ? "pause" : "play");
      play.setAttribute(
        "aria-label",
        state.playing ? "Pause recording" : "Play recording",
      );
      play.setAttribute(
        "title",
        state.playing ? "Pause recording" : "Play recording",
      );
      play.dataset.playing = String(state.playing);
    }
  }

  async function toggleAudio() {
    const item = currentRecording();
    if (item?.hasAudio) await audioPlayer.toggle(item);
  }

  document.addEventListener("pointerdown", (event) => {
    const timeline = event.target.closest?.("[data-audio-seek]");
    if (!timeline || timeline.getAttribute("aria-disabled") === "true") return;
    event.preventDefault();
    timeline.focus();
    const seek = (pointer) => {
      const rect = timeline.getBoundingClientRect();
      if (rect.width > 0)
        audioPlayer.seek((pointer.clientX - rect.left) / rect.width);
    };
    seek(event);
    const move = (pointer) => {
      if (!timeline.isConnected) {
        finish();
        return;
      }
      seek(pointer);
    };
    const finish = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", finish);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish, { once: true });
    window.addEventListener("pointercancel", finish, { once: true });
    window.addEventListener("blur", finish, { once: true });
  });

  document.addEventListener("keydown", (event) => {
    if (!event.target.closest?.("[data-audio-seek]")) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const item = currentRecording();
    if (!item?.hasAudio) return;
    const state = audioPlayer.snapshot(item.id, item.seconds);
    if ([" ", "Enter"].includes(event.key)) {
      event.preventDefault();
      toggleAudio();
      return;
    }
    const offsets = { ArrowLeft: -5, ArrowRight: 5, ArrowDown: -5, ArrowUp: 5 };
    if (!(event.key in offsets) && !["Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const position =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? state.duration
          : state.currentTime + offsets[event.key];
    if (state.duration > 0) audioPlayer.seek(position / state.duration);
  });

  async function downloadAudio() {
    const item = currentRecording();
    if (!item?.hasAudio) return;
    try {
      const blob = await getAudio(item.id);
      if (!blob) throw new Error();
      download(blob, safeName(item.title) + (item.extension || ".webm"));
    } catch {
      notify("Audio is not available on this device.");
    }
  }
  function audioDuration(blob) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(blob),
        audio = new Audio();
      let timer;
      const finish = (value) => {
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        audio.removeAttribute("src");
        resolve(Number.isFinite(value) ? value : 0);
      };
      audio.onloadedmetadata = () => finish(audio.duration);
      audio.onerror = () => finish(0);
      timer = setTimeout(() => finish(0), 3000);
      audio.src = url;
    });
  }
  async function importAudio(files) {
    for (const file of [...files].slice(0, 12)) {
      if (
        !file.type.startsWith("audio/") &&
        !/\.(wav|mp3|m4a|ogg|opus|flac|webm|aac)$/i.test(file.name)
      ) {
        notify(`${file.name} is not a supported audio file.`);
        continue;
      }
      if (file.size > 100 * 1024 * 1024) {
        notify("Import audio files smaller than 100 MB.");
        continue;
      }
      try {
        const id = uid();
        await storeAudio(id, file);
        const seconds = await audioDuration(file);
        const active = template();
        data.recordings.unshift({
          id,
          title: file.name.replace(/\.[^.]+$/, ""),
          filename: file.name,
          extension: file.name.match(/\.[^.]+$/)?.[0] || ".audio",
          createdAt: Date.now(),
          seconds,
          kind: "imported",
          transcript: "",
          hasAudio: true,
          size: file.size,
          templateId: active?.id || null,
          contextSnapshot: active?.context || "",
        });
        selectedRecording = id;
        save();
      } catch {
        notify(`Could not save ${file.name}. Check available local storage.`);
      }
    }
    navigate("recordings");
  }
  let recordingPending = false;
  let pendingStop = null;
  let recordingStopping = false;
  let recordingFromShortcut = false;
  let recordingGeneration = 0;

  function releaseCapture() {
    clearInterval(recordingTick);
    recordingTick = null;
    $("#recording-controls").hidden = true;
    $("#record-button").innerHTML = icon("mic");
    $("#record-button").setAttribute("aria-label", "Start recording");
    recorder = null;
    recordingPending = false;
  }

  async function startRecording(fromShortcut = false) {
    audioPlayer.pause();
    if (recorder || recordingPending || recordingStopping) return;
    recordingPending = true;
    recordingFromShortcut = fromShortcut;
    recordingGeneration += 1;
    pendingStop = null;
    recordingTemplate = template() ? { ...template() } : null;
    try {
      await native.startCapture();
      recorder = { state: "recording" };
      recordingPending = false;
      recordingStarted = Date.now();
      $("#recording-controls").hidden = false;
      $("#recording-timer").textContent = "0:00";
      $("#record-button").innerHTML = icon("stop");
      $("#record-button").setAttribute("aria-label", "Stop and save recording");
      recordingTick = setInterval(() => {
        $("#recording-timer").textContent = duration(
          (Date.now() - recordingStarted) / 1000,
        );
      }, 250);
      if (pendingStop !== null) await stopRecording(pendingStop);
    } catch (error) {
      releaseCapture();
      notify(String(error));
    }
  }

  async function stopRecording(cancel = false) {
    if (recordingPending) {
      pendingStop = pendingStop === true || cancel;
      return;
    }
    if (!recorder || recordingStopping) return;
    recordingStopping = true;
    const active = recordingTemplate;
    const paste = recordingFromShortcut && data.settings.pasteTranscripts;
    const deliveryGeneration = recordingGeneration;
    let savedRecording = null;
    releaseCapture();
    try {
      const captured = await native.stopCapture(cancel);
      if (!captured) return;
      const now = Date.now();
      const item = {
        ...captured,
        title: "Recording · " + date(now) + ", " + clock(now),
        createdAt: now,
        kind: "dictation",
        transcript: "",
        hasAudio: true,
        extension: ".wav",
        templateId: active?.id || null,
        contextSnapshot: active?.context || "",
      };
      data.recordings.unshift(item);
      if (!paste) selectedRecording = item.id;
      await native.saveWorkspace(data);
      if (!document.hidden && !paste) navigate("recordings");
      notify("Recording saved");
      savedRecording = item;
    } catch (error) {
      notify(String(error));
    } finally {
      recordingStopping = false;
    }
    if (savedRecording && data.settings.autoTranscribe) {
      await transcribeRecording(savedRecording, paste, deliveryGeneration);
    }
  }
  async function transcribeRecording(
    item = currentRecording(),
    paste = false,
    deliveryGeneration = null,
  ) {
    if (!item?.hasAudio) return;
    const isCurrentDelivery = () =>
      deliveryGeneration === null || deliveryGeneration === recordingGeneration;
    const model = data.models.find(
      (model) =>
        model.id === data.settings.transcriptionModel && model.connected,
    );
    if (!model) {
      notify("Choose a connected transcription model first.");
      navigate("models");
      return;
    }
    try {
      notify("Transcribing your recording…");
      const result = {
        text: await native.transcribe(
          model,
          item.id,
          data.settings.spokenLanguage,
        ),
      };
      item.transcript = result.text;
      const command = window.OpenVoiceTemplateCommands.resolve(
        result.text,
        data.templates,
      );
      if (command?.found) {
        if (isCurrentDelivery())
          setTemplate(command.template.id, false, !paste);
        item.templateId = command.template.id;
        item.contextSnapshot = command.template.context;
        item.transcript = command.remaining || result.text;
      }
      item.originalTranscript = result.text;
      await native.saveWorkspace(data);
      if (command?.found && !command.remaining) {
        if (route === "recordings" && !paste) renderMain();
        notify(`Template ${command.template.number} selected`);
        return;
      }
      if (item.contextSnapshot) {
        const assistant = data.models.find(
          (model) =>
            model.id === data.settings.assistantModel && model.connected,
        );
        if (assistant) {
          notify("Applying your template…");
          try {
            item.transcript = await native.chat(assistant, [
              {
                role: "system",
                content: `Apply the user's writing template to the dictated text. Preserve its meaning, facts, and language. Do not invent details. Return only the finished text.\n\nTemplate instructions:\n${item.contextSnapshot}\n\nWriting preferences:\n${data.profile.writingPreferences || "No additional preferences."}`,
              },
              { role: "user", content: item.transcript },
            ]);
          } catch (error) {
            notify(
              `The original transcript is saved. The template could not be applied: ${messageOf(error)}`,
            );
            if (route === "recordings" && !paste) renderMain();
            return;
          }
        }
      }
      await native.saveWorkspace(data);
      if (route === "recordings" && !paste) renderMain();
      const shouldDeliver =
        isCurrentDelivery() &&
        (data.settings.copyTranscripts || paste) &&
        item.transcript;
      if (shouldDeliver) await native.deliverTranscript(item.transcript, paste);
      notify(
        shouldDeliver
          ? paste
            ? "Transcript inserted"
            : "Transcript saved and copied"
          : "Transcript saved",
      );
    } catch (error) {
      notify(
        error.message === "Failed to fetch"
          ? "Could not reach the transcription endpoint. Your audio is still saved."
          : messageOf(error),
      );
    }
  }
  async function sendMessage() {
    if (submitting) {
      abortRequest?.abort();
      return;
    }
    const text = $("#draft").value.trim();
    if (!text) return;
    const conversation = currentConversation() || makeConversation();
    $("#draft").value = "";
    $("#draft").style.height = "";
    pushMessage(conversation, "user", text);
    const command = window.OpenVoiceTemplateCommands.resolve(
      text,
      data.templates,
    );
    let request = text;
    if (command) {
      if (!command.found) {
        pushMessage(
          conversation,
          "system",
          "That template was not found. Choose a saved template or create one in Templates.",
        );
        return;
      }
      setTemplate(command.template.id, false);
      pushMessage(
        conversation,
        "system",
        `Using template ${command.template.number}: ${command.template.name}`,
      );
      if (!command.remaining) return;
      request = command.remaining;
    }
    const model = data.models.find(
      (item) => item.id === data.settings.assistantModel,
    );
    if (!model?.connected || !model.endpoint || model.id === "preview") {
      pushMessage(
        conversation,
        "system",
        "Your message is saved. Connect an assistant model in Models to receive live AI answers.",
      );
      return;
    }
    const active = template(),
      selected = currentRecording();
    const instructions = [
      "You are Open Voice, a clear and helpful voice-first assistant.",
      data.profile.language !== "auto"
        ? `Preferred response language: ${data.profile.language === "ar" ? "Arabic" : "English"}.`
        : "",
      data.profile.writingTone !== "natural"
        ? `The user prefers a ${data.profile.writingTone} writing tone.`
        : "",
      data.profile.writingPreferences
        ? `User-saved writing preferences:\n${data.profile.writingPreferences}`
        : "",
      active
        ? `The user selected template ${active.number}, ${active.name}. Follow this context:\n${active.context}`
        : "",
      selected?.transcript
        ? `The recording currently selected by the user is titled ${selected.title}. Its transcript:\n${selected.transcript}`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const history = conversation.messages
      .filter(
        (item) => ["user", "assistant"].includes(item.role) && !item.sample,
      )
      .slice(-18)
      .map((item) => ({ role: item.role, content: item.text }));
    if (command && history.length)
      history[history.length - 1].content = request;
    submitting = true;
    renderChat();
    abortRequest = new AbortController();
    const requestId = uid();
    abortRequest.signal.addEventListener(
      "abort",
      () => {
        native.cancelRequest(requestId).catch(() => {});
      },
      { once: true },
    );
    try {
      const answer = await native.chat(
        model,
        [{ role: "system", content: instructions }, ...history],
        requestId,
      );
      if (abortRequest.signal.aborted)
        throw new DOMException("Response stopped", "AbortError");
      if (typeof answer !== "string" || !answer.trim())
        throw new Error("The model did not return a text answer.");
      submitting = false;
      pushMessage(conversation, "assistant", answer, { model: model.name });
    } catch (error) {
      submitting = false;
      pushMessage(
        conversation,
        "system",
        error.name === "AbortError"
          ? "Response stopped. Your message is saved."
          : error.message === "Failed to fetch"
            ? "Could not reach the model. Check its endpoint and provider settings. Your message is saved."
            : messageOf(error),
      );
    } finally {
      abortRequest = null;
      submitting = false;
      renderChat();
    }
  }
  function previewWave() {
    wave.attachAnalyser(null);
    wave.show();
    const start = performance.now();
    function tick(now) {
      const t = (now - start) / 1000;
      if (recorder || recordingPending) return;
      if (t > 5) {
        wave.feed({ level: 0, low: 0, mid: 0, high: 0, centroid: 0.3 });
        wave.endSpeech();
        return;
      }
      const level = 0.32 + 0.24 * Math.sin(t * 3) ** 2;
      wave.feed({
        level,
        low: level * 0.6,
        mid: level * 0.8,
        high: level * 0.35,
        centroid: 0.4,
      });
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
  function updateLayout() {
    $("#workspace").classList.toggle("chat-hidden", focus === "canvas");
    $("#workspace").classList.toggle("chat-focus", focus === "chat");
    if (data.settings.chatWidth)
      document.documentElement.style.setProperty(
        "--chat-width",
        data.settings.chatWidth + "px",
      );
    $("#toggle-chat").setAttribute("aria-expanded", String(focus !== "canvas"));
    $("#toggle-chat").setAttribute(
      "aria-label",
      focus === "canvas" ? "Show assistant" : "Hide assistant",
    );
  }
  const actions = {
    "activity-day": (node) => activityDay(node.dataset.date),
    "open-activity-recording": (node) => {
      closeDialog();
      selectedRecording = node.dataset.id;
      navigate("recordings");
    },
    "open-activity-chat": (node) => {
      closeDialog();
      conversationId = node.dataset.id;
      navigate("messages");
      renderChat();
    },
    "customize-shortcut": customizeShortcut,
    "add-local-model": () => editModel(null, true),
    "import-workspace": importWorkspace,
    "save-profile": saveProfile,
    "change-profile-photo": () => {
      $("#profile-photo").value = "";
      $("#profile-photo").click();
    },
    "remove-profile-photo": () => {
      data.profile.avatar = "";
      const saved = save();
      renderNavigation();
      renderMain();
      if (saved) notify("Profile photo removed");
    },
    record: () =>
      recorder || recordingPending ? stopRecording() : startRecording(),
    "import-audio": () => {
      $("#audio-import").value = "";
      $("#audio-import").click();
    },
    "select-recording": (node) => {
      selectedRecording = node.dataset.id;
      editingTranscript = false;
      query = "";
      filter = "all";
      navigate("recordings");
    },
    "recording-filter": (node) => {
      filter = node.dataset.id;
      renderMain();
    },
    "edit-title": () => {
      const item = currentRecording();
      if (!item) return;
      openDialog(
        "Rename recording",
        "",
        `<label class="field"><span class="field-label">Name</span><input class="field-input" id="recording-title-input" maxlength="120" value="${esc(item.title)}"></label>`,
        `${cancelButton}<button type="button" class="button" id="save-recording-title">Save</button>`,
      );
      $("#save-recording-title").onclick = () => {
        const title = $("#recording-title-input").value.trim();
        if (!title) return;
        item.title = title;
        save();
        closeDialog();
        renderMain();
      };
    },
    "delete-recording": () => {
      const item = currentRecording();
      if (!item) return;
      confirmAction(
        "Delete recording?",
        "The recording audio and transcript will be removed from this device.",
        async () => {
          if (item.hasAudio) await deleteAudio(item.id);
          data.recordings = data.recordings.filter(
            (recording) => recording.id !== item.id,
          );
          selectedRecording = data.recordings[0]?.id || null;
          await native.saveWorkspace(data);
          renderMain();
          notify("Recording deleted");
        },
      );
    },
    "edit-transcript": () => {
      editingTranscript = true;
      renderMain();
      $("#transcript-editor")?.focus();
    },
    "cancel-transcript": () => {
      editingTranscript = false;
      renderMain();
    },
    "save-transcript": () => {
      const item = currentRecording();
      if (!item) return;
      item.transcript = $("#transcript-editor").value.trim();
      save();
      editingTranscript = false;
      renderMain();
      notify("Transcript saved");
    },
    "copy-transcript": () => copyText(currentRecording()?.transcript || ""),
    "play-audio": toggleAudio,
    "download-audio": downloadAudio,
    transcribe: () => transcribeRecording(),
    "use-in-chat": () => {
      const item = currentRecording();
      if (!item) return;
      if (
        item.templateId &&
        data.templates.some((template) => template.id === item.templateId)
      )
        setTemplate(item.templateId, false);
      $("#draft").value = `Help me refine “${item.title}”.`;
      renderChat();
      $("#workspace").classList.remove("chat-hidden");
      focus = null;
      if (innerWidth <= 800) $("#workspace").classList.add("mobile-chat");
      updateLayout();
      $("#draft").focus();
    },
    "new-template": () => editTemplate(),
    "edit-template": (node) => editTemplate(node.dataset.id),
    "save-template": (node) =>
      saveTemplate(node.dataset.id || null, node.dataset.number),
    "use-template": (node) => setTemplate(node.dataset.id),
    "pick-template": (node) => {
      setTemplate(node.dataset.id);
      closeDialog();
    },
    "clear-template": () => setTemplate(null),
    "template-picker": templatePicker,
    "duplicate-template": (node) => {
      const original = data.templates.find(
        (item) => item.id === node.dataset.id,
      );
      if (!original) return;
      data.templates.push({
        ...original,
        id: uid(),
        number: Math.max(0, ...data.templates.map((item) => item.number)) + 1,
        name: original.name + " copy",
      });
      save();
      renderMain();
      notify("Template duplicated");
    },
    "delete-template": (node) => {
      const item = data.templates.find((item) => item.id === node.dataset.id);
      if (!item) return;
      confirmAction(
        "Delete template?",
        `“${item.name}” will be removed. Existing recordings retain their saved context.`,
        () => {
          data.templates = data.templates.filter((old) => old.id !== item.id);
          if (data.activeTemplate === item.id) data.activeTemplate = null;
          save();
          renderMain();
          renderTemplateSelection();
        },
      );
    },
    "model-filter": (node) => {
      modelFilter = node.dataset.id;
      renderMain();
    },
    "new-model": () => editModel(),
    "configure-model": (node) => editModel(node.dataset.id),
    "select-model": (node) => selectModel(node.dataset.id),
    "pick-model": (node) => {
      const item = data.models.find((item) => item.id === node.dataset.id);
      if (!item) return;
      if (item.id !== "preview" && !item.connected) {
        editModel(item.id);
        return;
      }
      data.settings.assistantModel = item.id;
      save();
      renderChat();
      closeDialog();
    },
    "manage-models": () => {
      closeDialog();
      navigate("models");
    },
    "new-chat": () => {
      makeConversation();
      if (route === "messages") renderMain();
      focus = null;
      updateLayout();
      if (innerWidth <= 800) $("#workspace").classList.add("mobile-chat");
      $("#draft").focus();
    },
    "select-chat": (node) => {
      conversationId = node.dataset.id;
      renderChat();
      renderMain();
      if (innerWidth <= 800) $("#workspace").classList.add("mobile-chat");
    },
    "copy-message": (node) =>
      copyText(
        currentConversation()?.messages.find(
          (item) => item.id === node.dataset.id,
        )?.text || "",
      ),
    "read-message": (node) => {
      const item = currentConversation()?.messages.find(
        (item) => item.id === node.dataset.id,
      );
      if (item)
        native.speak(item.text).catch((error) => notify(messageOf(error)));
    },
    "insert-answer": (node) => {
      const item = currentConversation()?.messages.find(
        (item) => item.id === node.dataset.id,
      );
      if (!item) return;
      const id = uid();
      data.recordings.unshift({
        id,
        title: currentConversation().title,
        transcript: item.text,
        createdAt: Date.now(),
        seconds: 0,
        kind: "note",
        templateId: template()?.id || null,
        contextSnapshot: template()?.context || "",
      });
      selectedRecording = id;
      save();
      navigate("recordings");
      notify("Answer saved to your workspace");
    },
    "export-data": () =>
      download(
        new Blob(
          [
            JSON.stringify(
              {
                ...data,
                exportedAt: new Date().toISOString(),
                audioIncluded: false,
              },
              null,
              2,
            ),
          ],
          { type: "application/json" },
        ),
        "open-voice-workspace.json",
      ),

    "preview-wave": previewWave,
    templates: () => navigate("templates"),
    recordings: () => navigate("recordings"),
  };
  document.addEventListener("click", (event) => {
    const close = event.target.closest("[data-close]");
    if (close) {
      closeDialog();
      return;
    }
    const nav = event.target.closest("[data-nav]");
    if (nav) {
      focus = null;
      updateLayout();
      navigate(nav.dataset.nav);
      return;
    }
    const target = event.target.closest("[data-action]");
    if (target && actions[target.dataset.action])
      Promise.resolve(actions[target.dataset.action](target)).catch((error) => {
        notify(error.message || "That action could not be completed.");
        console.error(error);
      });
  });
  $("#active-template").onclick = templatePicker;
  $("#model-select").onclick = modelPicker;
  $("#new-chat").onclick = actions["new-chat"];
  $("#attach-audio").onclick = actions["import-audio"];
  $("#record-button").onclick = actions.record;
  $("#finish-recording").onclick = () => stopRecording();
  $("#cancel-recording").onclick = () => stopRecording(true);
  $("#toggle-chat").onclick = () => {
    if (innerWidth <= 800) {
      $("#workspace").classList.toggle("mobile-chat");
      return;
    }
    focus = focus === "canvas" ? null : "canvas";
    updateLayout();
  };
  $("#focus-canvas").onclick = () => {
    focus = focus === "canvas" ? null : "canvas";
    updateLayout();
  };
  $("#focus-chat").onclick = () => {
    if (innerWidth <= 800) {
      $("#workspace").classList.remove("mobile-chat");
      return;
    }
    focus = focus === "chat" ? null : "chat";
    updateLayout();
  };
  $("#chat-menu").onclick = () => {
    const conversation = currentConversation();
    openDialog(
      "Conversation",
      "",
      `<div class="menu-list"><button type="button" class="menu-item" id="export-conversation">${icon("download")}Export conversation</button>${submitting ? `<button type="button" class="menu-item" id="stop-answer">${icon("stop")}Stop response</button>` : ""}${conversation ? `<button type="button" class="menu-item" id="delete-conversation">${icon("trash")}Delete conversation</button>` : ""}</div>`,
    );
    $("#export-conversation").onclick = () => {
      download(
        new Blob([JSON.stringify(conversation || {}, null, 2)], {
          type: "application/json",
        }),
        safeName(conversation?.title || "Conversation") + ".json",
      );
      closeDialog();
    };
    $("#stop-answer")?.addEventListener("click", () => {
      abortRequest?.abort();
      closeDialog();
    });
    $("#delete-conversation")?.addEventListener("click", () =>
      confirmAction(
        "Delete conversation?",
        "Its messages will be removed from this device.",
        () => {
          data.conversations = data.conversations.filter(
            (item) => item.id !== conversation.id,
          );
          conversationId = data.conversations[0]?.id || null;
          save();
          renderChat();
          if (route === "messages") renderMain();
        },
      ),
    );
  };
  $("#composer").onsubmit = (event) => {
    event.preventDefault();
    sendMessage();
  };
  $("#draft").addEventListener("input", () => {
    const input = $("#draft");
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 220) + "px";
    $("#send-button").disabled = !input.value.trim() && !submitting;
  });
  $("#draft").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      sendMessage();
    }
  });
  $("#audio-import").onchange = (event) => importAudio(event.target.files);
  $("#profile-photo").onchange = (event) =>
    changeProfilePhoto(event.target.files[0]);
  document.addEventListener("input", (event) => {
    if (event.target.id !== "recording-search") return;
    const caret = event.target.selectionStart;
    query = event.target.value;
    renderMain();
    const input = $("#recording-search");
    input.focus();
    input.setSelectionRange(caret, caret);
  });
  document.addEventListener("change", async (event) => {
    if (event.target.id === "activity-filter") {
      data.profile.activityFilter = event.target.value;
      save();
      refreshActivity();
      return;
    }
    const setting = event.target.dataset.setting;
    if (!setting) return;
    if (setting === "shortcut" && event.target.value === "__custom__") {
      event.target.value = data.settings.shortcut;
      event.target.dispatchEvent(new Event("change", { bubbles: true }));
      customizeShortcut();
      return;
    }
    if (setting === "shortcut") {
      try {
        await native.setShortcut(event.target.value);
      } catch (error) {
        notify(String(error));
        renderMain();
        return;
      }
    }
    data.settings[setting] =
      event.target.type === "checkbox"
        ? event.target.checked
        : event.target.value;
    if (
      setting === "shortcut" &&
      ["Control+Shift+Space", "Alt+Space", "Control+Alt+Space"].includes(
        event.target.value,
      )
    )
      data.settings.shortcutCode = "Space";
    if (setting === "theme")
      window.OpenVoiceAppearance.set(event.target.value, (theme) =>
        wave.setTheme(theme),
      );
    if (setting === "colour") wave.setColour(event.target.checked);
    if (setting === "reducedMotion")
      wave.setReducedMotion(
        event.target.checked ||
          matchMedia("(prefers-reduced-motion: reduce)").matches,
      );
    if (["colour", "reducedMotion"].includes(setting))
      native
        .setWavePreferences(data.settings.colour, data.settings.reducedMotion)
        .catch((error) => notify(messageOf(error)));
    save();
    renderNavigation();
  });
  $("#dialog").addEventListener("click", (event) => {
    if (event.target === $("#dialog")) {
      const rect = $("#dialog").getBoundingClientRect();
      if (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
        closeDialog();
    }
  });
  $("#resizer").addEventListener("pointerdown", (event) => {
    event.preventDefault();
    const startX = event.clientX,
      startWidth = $("#chat-pane").getBoundingClientRect().width;
    $("#resizer").classList.add("dragging");
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    const move = (moveEvent) => {
      data.settings.chatWidth = Math.round(
        Math.max(
          300,
          Math.min(
            innerWidth - 56 - 360,
            startWidth + startX - moveEvent.clientX,
          ),
        ),
      );
      document.documentElement.style.setProperty(
        "--chat-width",
        data.settings.chatWidth + "px",
      );
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      $("#resizer").classList.remove("dragging");
      save();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
  });
  $("#resizer").ondblclick = () => {
    data.settings.chatWidth = null;
    document.documentElement.style.removeProperty("--chat-width");
    save();
  };
  $("#resizer").onkeydown = (event) => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const width =
      $("#chat-pane").getBoundingClientRect().width +
      (event.key === "ArrowLeft" ? 20 : -20);
    data.settings.chatWidth = Math.max(300, Math.min(innerWidth - 416, width));
    updateLayout();
    save();
  };
  window.addEventListener("keydown", (event) => {
    if ($("#dialog").open) {
      captureShortcut(event);
      return;
    }
    if (event.key === "Escape") {
      native.stopSpeech().catch(() => {});
      if (recorder || recordingPending) stopRecording(true);
      else if (abortRequest) abortRequest.abort();
      else if (focus || $("#workspace").classList.contains("mobile-chat")) {
        focus = null;
        $("#workspace").classList.remove("mobile-chat");
        updateLayout();
      }
      return;
    }
  });

  window.addEventListener("pagehide", () => {
    if (recorder || recordingPending) stopRecording();
    audioPlayer.destroy();
    window.speechSynthesis?.cancel();
    wave.destroy();
  });
  window.addEventListener("resize", () => {
    if (data.settings.chatWidth) {
      data.settings.chatWidth = Math.max(
        300,
        Math.min(Math.max(300, innerWidth - 416), data.settings.chatWidth),
      );
      updateLayout();
    }
  });
  window.OpenVoiceApp = Object.freeze({
    receiveTranscript: (text) => {
      const command = window.OpenVoiceTemplateCommands.resolve(
        text,
        data.templates,
      );
      if (command?.found) {
        setTemplate(command.template.id);
        if (command.remaining) {
          $("#draft").value = command.remaining;
          renderChat();
        }
        return true;
      }
      $("#draft").value = String(text);
      renderChat();
      return false;
    },
  });
  window.OpenVoiceAppearance.set(data.settings.theme, (theme) =>
    wave.setTheme(theme),
  );
  await native.listen("voice-shortcut", (action) => {
    if (action === "stop") stopRecording();
    else if (action === "start" && !$("#dialog").open) startRecording(true);
  });
  await native.listen("capture-limit", () => {
    stopRecording();
    notify(
      "The 10-minute recording limit was reached. Your audio is being saved.",
    );
  });
  await native.listen("capture-error", (message) => {
    stopRecording();
    notify(message);
  });
  native
    .setShortcut(data.settings.shortcut)
    .catch((error) => notify(String(error)));
  native
    .setWavePreferences(data.settings.colour, data.settings.reducedMotion)
    .catch((error) => notify(messageOf(error)));
  hydrateIcons();
  renderNavigation();
  renderMain();
  renderTemplateSelection();
  renderChat();
  updateLayout();
  save();
})();
