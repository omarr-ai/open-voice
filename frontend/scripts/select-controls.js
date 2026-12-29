(function (root) {
  "use strict";
  let sequence = 0,
    active = null;
  const chevron =
    '<svg class="select-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4"/></svg>';
  const tick =
    '<svg class="select-check" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 10 3 3 7-7"/></svg>';
  function valueOf(option) {
    return option.getAttribute("value") ?? option.textContent.trim();
  }
  function labelNode(text) {
    const label = document.createElement("span");
    label.className = "select-value";
    if (text.includes("+")) {
      label.classList.add("select-keycaps");
      text.split("+").forEach((key, index) => {
        if (index) {
          const separator = document.createElement("span");
          separator.className = "key-plus";
          separator.textContent = "+";
          label.appendChild(separator);
        }
        const keycap = document.createElement("kbd");
        keycap.textContent = key === "Control" ? "Ctrl" : key;
        label.appendChild(keycap);
      });
    } else label.textContent = text;
    return label;
  }
  function close(restore = false) {
    if (!active) return;
    const old = active;
    active = null;
    old.menu.remove();
    old.trigger.setAttribute("aria-expanded", "false");
    old.trigger.removeAttribute("aria-activedescendant");
    if (restore && old.trigger.isConnected) old.trigger.focus();
  }
  function position() {
    if (!active) return;
    const rect = active.trigger.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 260), innerWidth - 24);
    const left = Math.max(
      12,
      Math.min(rect.right - width, innerWidth - width - 12),
    );
    const height = Math.min(active.options.length * 43 + 14, 260);
    const top =
      rect.bottom + 8 + height > innerHeight - 12 && rect.top > height
        ? rect.top - height - 8
        : rect.bottom + 8;
    Object.assign(active.menu.style, {
      width: `${width}px`,
      left: `${left}px`,
      top: `${Math.max(12, top)}px`,
      maxHeight: `${Math.max(80, Math.min(260, innerHeight - top - 12))}px`,
    });
  }
  function highlight(index) {
    if (!active) return;
    active.index = Math.max(0, Math.min(active.options.length - 1, index));
    [...active.menu.children].forEach((node, item) =>
      node.classList.toggle("highlighted", item === active.index),
    );
    const option = active.menu.children[active.index];
    active.trigger.setAttribute("aria-activedescendant", option.id);
    option.scrollIntoView?.({ block: "nearest" });
  }
  function choose(index) {
    if (!active) return;
    const { select, options } = active;
    if (options[index].disabled) return;
    select.value = valueOf(options[index]);
    select.dispatchEvent(new Event("change", { bubbles: true }));
    close(true);
  }
  function open(select, trigger, index) {
    close();
    const options = [...select.options];
    if (!options.length) return;
    const menu = document.createElement("div");
    menu.id = trigger.getAttribute("aria-controls");
    menu.className = "select-menu";
    menu.setAttribute("role", "listbox");
    menu.setAttribute(
      "aria-label",
      select.getAttribute("aria-label") || "Choose an option",
    );
    options.forEach((option, number) => {
      const row = document.createElement("div");
      row.className = "select-option";
      row.id = `${menu.id}-${number}`;
      row.setAttribute("role", "option");
      row.setAttribute(
        "aria-selected",
        String(valueOf(option) === select.value),
      );
      row.setAttribute("aria-label", option.textContent.trim());
      row.appendChild(labelNode(option.textContent.trim()));
      if (option.dataset.customAction === "true") {
        row.classList.add("custom-shortcut-action");
        const symbol = document.createElement("span");
        symbol.className = "custom-shortcut-symbol";
        symbol.innerHTML =
          '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="4" width="16" height="12" rx="2"/><path d="M5 7h.1M8 7h.1M11 7h.1M14 7h.1M5 10h.1M8 10h.1M11 10h.1M14 10h.1M6 13h8"/></svg>';
        row.firstChild.prepend(symbol);
      }
      const mark = document.createElement("span");
      mark.className = "select-mark";
      mark.innerHTML = tick;
      row.appendChild(mark);
      if (option.disabled) row.setAttribute("aria-disabled", "true");
      row.addEventListener("pointerdown", (event) => event.preventDefault());
      row.addEventListener("pointermove", () => highlight(number));
      row.addEventListener("click", () => choose(number));
      menu.appendChild(row);
    });
    (select.closest("dialog") || document.body).appendChild(menu);
    active = { select, trigger, menu, options, index: 0 };
    trigger.setAttribute("aria-expanded", "true");
    position();
    highlight(
      index ??
        Math.max(
          0,
          options.findIndex((option) => valueOf(option) === select.value),
        ),
    );
  }
  function enhance(parent = document) {
    if (active && !active.trigger.isConnected) close();
    parent
      .querySelectorAll("select.field-select:not([data-enhanced])")
      .forEach((select) => {
        select.dataset.enhanced = "true";
        const wrapper = document.createElement("span");
        wrapper.className = "select-control";
        const trigger = document.createElement("button");
        trigger.type = "button";
        trigger.className = "select-trigger";
        trigger.setAttribute("role", "combobox");
        trigger.setAttribute("aria-haspopup", "listbox");
        trigger.setAttribute("aria-expanded", "false");
        trigger.setAttribute("aria-controls", `select-options-${++sequence}`);
        const name =
          select.getAttribute("aria-label") ||
          select.closest("label")?.querySelector(".field-label")?.textContent ||
          "Choose an option";
        const update = () => {
          const options = [...select.options];
          const selected =
            options.find((option) => valueOf(option) === select.value) ||
            options[0];
          trigger.replaceChildren(
            labelNode(selected?.textContent.trim() || "Choose"),
          );
          const arrow = document.createElement("span");
          arrow.className = "select-arrow";
          arrow.innerHTML = chevron;
          trigger.appendChild(arrow);
          trigger.setAttribute(
            "aria-label",
            `${name}: ${selected?.textContent.trim() || ""}`,
          );
        };
        select.parentNode.insertBefore(wrapper, select);
        wrapper.appendChild(select);
        wrapper.appendChild(trigger);
        select.hidden = true;
        select.tabIndex = -1;
        select.setAttribute("aria-hidden", "true");
        select.addEventListener("change", update);
        trigger.addEventListener("click", () =>
          active?.trigger === trigger ? close() : open(select, trigger),
        );
        trigger.addEventListener("keydown", (event) => {
          if (event.key === "Escape" && active?.trigger === trigger) {
            event.preventDefault();
            event.stopPropagation();
            close(true);
            return;
          }
          if (event.key === "Tab") {
            close();
            return;
          }
          if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            if (!active || active.trigger !== trigger) open(select, trigger);
            else
              highlight(
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? active.options.length - 1
                    : active.index + (event.key === "ArrowDown" ? 1 : -1),
              );
          } else if (
            (event.key === "Enter" || event.key === " ") &&
            active?.trigger === trigger
          ) {
            event.preventDefault();
            choose(active.index);
          }
        });
        update();
      });
  }
  document.addEventListener("pointerdown", (event) => {
    if (
      active &&
      !active.menu.contains(event.target) &&
      !active.trigger.contains(event.target)
    )
      close();
  });
  document.addEventListener(
    "scroll",
    (event) => {
      if (active && !active.menu.contains(event.target)) close();
    },
    true,
  );
  window.addEventListener("resize", () => close());
  root.OpenVoiceSelects = Object.freeze({ enhance, close });
})(window);
