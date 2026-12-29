(function (root) {
  "use strict";
  root.OpenVoiceViews ||= {};
  root.OpenVoiceViews.messagesView = function (context) {
    const { data, conversationId, icon, esc, date, clock, empty } = context;

    return `<div class="section-heading" style="margin-top:4px"><div class="page-intro" style="margin:0"><h1>A place for your questions.</h1><p>Pick up a conversation or start a new thought.</p></div><button type="button" class="button secondary" data-action="new-chat">${icon("plus")}New chat</button></div><div class="recording-list" style="margin-top:26px">${data.conversations.map((item) => `<button type="button" class="recording-row${item.id === conversationId ? " selected" : ""}" data-action="select-chat" data-id="${esc(item.id)}"><span class="recording-symbol">${icon("messages")}</span><span class="grow"><span class="recording-name">${esc(item.title)}</span><span class="recording-meta">${item.messages.length} messages · ${date(item.updatedAt)}</span></span><span class="row-tail">${clock(item.updatedAt)}</span></button>`).join("") || empty("messages", "Your next conversation starts here", "A quick question, a clearer sentence, or a new idea.", "new-chat", "New conversation")}</div>`;
  };
})(window);
