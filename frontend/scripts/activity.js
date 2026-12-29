(function (root) {
  "use strict";
  const DAY = 86400000;
  function dayKey(value, timeZone) {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(value));
    const part = (type) => parts.find((item) => item.type === type).value;
    return `${part("year")}-${part("month")}-${part("day")}`;
  }
  function build(
    recordings,
    conversations,
    timeZone = "UTC",
    filter = "all",
    now = Date.now(),
  ) {
    const todayKey = dayKey(now, timeZone),
      today = Date.parse(todayKey + "T00:00:00Z");
    const first = today - 364 * DAY,
      start = first - new Date(first).getUTCDay() * DAY;
    const columns = Math.floor((today - start) / DAY / 7) + 1;
    const entries = new Map();
    function add(item) {
      if (!Number.isFinite(Number(item.at))) return;
      const key = dayKey(Number(item.at), timeZone),
        stamp = Date.parse(key + "T00:00:00Z");
      if (stamp < first || stamp > today) return;
      if (!entries.has(key)) entries.set(key, []);
      entries.get(key).push(item);
    }
    if (filter !== "messages")
      recordings
        .filter((item) => !item.sample && item.hasAudio)
        .forEach((item) =>
          add({
            type: "recording",
            id: item.id,
            title: item.title,
            at: item.createdAt,
          }),
        );
    if (filter !== "recordings")
      conversations.forEach((conversation) =>
        conversation.messages
          .filter((item) => item.role === "user" && !item.sample)
          .forEach((item) =>
            add({
              type: "message",
              id: conversation.id,
              title: conversation.title,
              at: item.createdAt,
            }),
          ),
      );
    const days = [],
      months = new Map();
    let total = 0,
      activeDays = 0;
    for (let index = 0; index < columns * 7; index++) {
      const stamp = start + index * DAY,
        date = new Date(stamp),
        key = date.toISOString().slice(0, 10),
        outside = stamp < first || stamp > today;
      const items = outside ? [] : entries.get(key) || [],
        count = items.length;
      const column = Math.floor(index / 7);
      if (index === 0 || date.getUTCDate() === 1)
        months.set(
          column,
          new Intl.DateTimeFormat("en", {
            month: "short",
            timeZone: "UTC",
          }).format(date),
        );
      const label = new Intl.DateTimeFormat("en", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(date);
      const level =
        count === 0 ? 0 : count === 1 ? 1 : count < 4 ? 2 : count < 7 ? 3 : 4;
      days.push({
        key,
        label,
        count,
        level,
        outside,
        today: key === todayKey,
        items,
      });
      total += count;
      if (count) activeDays++;
    }
    return {
      days,
      months: [...months].map(([column, label]) => ({ column, label })),
      columns,
      total,
      activeDays,
      today: todayKey,
    };
  }
  root.OpenVoiceActivity = Object.freeze({ build, dayKey });
})(window);
