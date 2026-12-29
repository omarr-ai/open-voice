(function (root) {
  "use strict";
  root.OpenVoiceViews ||= {};
  root.OpenVoiceViews.profileView = function (context) {
    const { data, words, mascot, esc, icon, activityView } = context;

    const profile = data.profile;
    const recordings = data.recordings.filter((item) => !item.sample);
    const totalWords = recordings.reduce(
      (sum, item) => sum + words(item.transcript),
      0,
    );
    const totalMinutes = Math.floor(
      recordings.reduce((sum, item) => sum + (item.seconds || 0), 0) / 60,
    );
    const options = (values, current) =>
      values
        .map(
          ([value, name]) =>
            `<option value="${value}" ${value === current ? "selected" : ""}>${name}</option>`,
        )
        .join("");
    return `<div class="page-intro profile-intro"><h1>A workspace that feels like you.</h1><p>Your details, your preferences, your own voice.</p></div><section class="card profile-hero"><div class="profile-portrait">${profile.avatar ? `<img src="${esc(profile.avatar)}" alt="Your profile photo">` : mascot("profile-mascot")}</div><div class="profile-identity"><h2>${esc(data.settings.name || "You")}</h2><p>${esc(profile.email || "Your personal Open Voice workspace")}</p><span class="tag teal">Personal profile</span></div><div class="profile-photo-actions"><button type="button" class="button secondary" data-action="change-profile-photo">${icon("upload")}Change photo</button>${profile.avatar ? '<button type="button" class="text-button" data-action="remove-profile-photo">Remove photo</button>' : ""}</div></section><div class="profile-stats"><div><strong>${totalWords.toLocaleString()}</strong><span>Words saved</span></div><div><strong>${totalMinutes.toLocaleString()}</strong><span>Minutes recorded</span></div><div><strong>${data.templates.length}</strong><span>Your templates</span></div></div>${activityView()}<section class="card profile-details"><div class="profile-section-heading"><h2>Personal details</h2><p>A few details to make this space yours.</p></div><div class="profile-field-grid"><label class="field"><span class="field-label">Display name</span><input class="field-input" id="profile-name" maxlength="50" autocomplete="name" value="${esc(data.settings.name)}"></label><label class="field"><span class="field-label">Email address</span><input class="field-input" id="profile-email" type="email" maxlength="254" autocomplete="email" placeholder="you@example.com" value="${esc(profile.email)}"></label><label class="field"><span class="field-label">Preferred language</span><select class="field-select" id="profile-language" aria-label="Preferred language">${options(
      [
        ["auto", "Automatic"],
        ["en", "English"],
        ["ar", "Arabic"],
      ],
      profile.language,
    )}</select></label><label class="field"><span class="field-label">Time zone</span><input class="field-input" id="profile-timezone" value="${esc(profile.timeZone)}" placeholder="Asia/Tokyo"></label></div><div class="profile-section-heading"><h2>How you like to write</h2><p>Preferences you choose for your assistant.</p></div><label class="field profile-tone"><span class="field-label">Default tone</span><select class="field-select" id="profile-tone" aria-label="Default writing tone">${options(
      [
        ["natural", "Natural"],
        ["professional", "Professional"],
        ["friendly", "Friendly"],
        ["concise", "Concise"],
      ],
      profile.writingTone,
    )}</select></label><label class="field"><span class="field-label">Writing preferences</span><textarea class="field-textarea" id="profile-preferences" maxlength="4000" placeholder="For example: short paragraphs, a warm greeting, and simple language.">${esc(profile.writingPreferences)}</textarea><span class="field-help">These preferences are included with your assistant requests. Automatic style learning is planned separately.</span></label><div class="profile-save-row"><span>Profile details are saved on this device.</span><button type="button" class="button" data-action="save-profile">Save changes</button></div><div class="form-error" id="profile-error"></div></section>`;
  };
})(window);
