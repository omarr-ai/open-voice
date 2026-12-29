/** Connection editor for independent local or cloud speech and assistant models. */
(function (root) {
  "use strict";
  const presets = {
    ollama: {
      label: "Ollama · local",
      endpoint: "http://127.0.0.1:11434/v1",
      transport: "local",
      kind: "assistant",
    },
    lmstudio: {
      label: "LM Studio · local",
      endpoint: "http://127.0.0.1:1234/v1",
      transport: "local",
      kind: "assistant",
    },
    whispercpp: {
      label: "whisper.cpp · local speech",
      endpoint: "http://127.0.0.1:8080",
      transport: "whispercpp",
      kind: "transcription",
    },
    local: {
      label: "Other local server",
      endpoint: "http://127.0.0.1:8000/v1",
      transport: "local",
      kind: "transcription",
    },
    openrouter: {
      label: "OpenRouter · cloud",
      endpoint: "https://openrouter.ai/api/v1",
      transport: "cloud",
      kind: "assistant",
    },
    cloud: {
      label: "Other cloud provider",
      endpoint: "https://api.example.com/v1",
      transport: "cloud",
      kind: "assistant",
    },
  };

  function open({
    item,
    local = false,
    escape,
    openDialog,
    closeDialog,
    onSave,
    notify,
  }) {
    const $ = (selector) => document.querySelector(selector);
    const native = root.OpenVoiceNative;
    const id = item?.id || crypto.randomUUID();
    const initial = item?.preset || (local ? "ollama" : "openrouter");
    const preset = presets[initial] || presets.cloud;
    const option = (value, label, current) =>
      `<option value="${value}" ${value === current ? "selected" : ""}>${label}</option>`;

    openDialog(
      item ? `Configure ${item.name}` : "Connect a model",
      "Choose where your audio or questions are processed.",
      `
      <label class="field"><span class="field-label">Provider</span><select class="field-select" id="connection-provider">${Object.entries(
        presets,
      )
        .map(([value, preset]) => option(value, preset.label, initial))
        .join("")}</select></label>
      <label class="field"><span class="field-label">Name</span><input class="field-input" id="connection-name" maxlength="80" value="${escape(item?.name || "")}" placeholder="My local assistant"></label>
      <label class="field"><span class="field-label">Use for</span><select class="field-select" id="connection-kind">${option("assistant", "Assistant", item?.kind || preset.kind)}${option("transcription", "Speech recognition", item?.kind || preset.kind)}</select></label>
      <label class="field"><span class="field-label">Base URL</span><input class="field-input" id="connection-endpoint" type="url" value="${escape(item?.endpoint || preset.endpoint)}"><span class="field-help" id="connection-location"></span></label>
      <label class="field"><span class="field-label">Model ID</span><input class="field-input" id="connection-model" value="${escape(item?.model || "")}" placeholder="Enter the model ID or discover installed models"><span class="field-help">Use a speech recognition model for audio and a chat model for the assistant.</span></label>
      <div class="button-row"><button type="button" class="button secondary" id="connection-discover">Discover models</button><span class="field-help" id="connection-status" role="status"></span></div>
      <div id="connection-models" class="menu-list discovered-models"></div>
      <label class="field"><span class="field-label">API key · optional for local servers</span><input class="field-input" id="connection-key" type="password" autocomplete="new-password" placeholder="Stored securely by your operating system"><span class="field-help">Leave blank to keep the saved key. It is never included in exports or installers.</span></label>
      <button type="button" class="text-button" id="connection-forget-key" hidden>Remove saved key</button>
      <div class="form-error" id="form-error" role="alert"></div>`,
      '<button type="button" class="button secondary" data-close>Cancel</button><button type="button" class="button secondary" id="connection-save">Save</button><button type="button" class="button" id="connection-test">Save & test</button>',
    );

    function values() {
      const presetId = $("#connection-provider").value;
      const selected = presets[presetId];
      return {
        id,
        name: $("#connection-name").value.trim(),
        kind: $("#connection-kind").value,
        endpoint: $("#connection-endpoint").value.trim().replace(/\/+$/, ""),
        model: $("#connection-model").value.trim(),
        preset: presetId,
        provider: selected.label,
        transport: selected.transport,
        connected: false,
      };
    }

    function updateHint() {
      const selected = presets[$("#connection-provider").value];
      $("#connection-location").textContent =
        selected.transport === "cloud"
          ? "Requests go to this cloud provider over HTTPS."
          : "This connection uses this device only. Start your local model server first.";
      $("#connection-discover").disabled = selected.transport === "whispercpp";
      if (selected.transport === "whispercpp")
        $("#connection-status").textContent =
          "Use the model already loaded by whisper-server.";
    }

    $("#connection-provider").addEventListener("change", () => {
      const selected = presets[$("#connection-provider").value];
      $("#connection-endpoint").value = selected.endpoint;
      $("#connection-kind").value = selected.kind;
      $("#connection-model").value =
        selected.transport === "whispercpp" ? "whisper" : "";
      $("#connection-status").textContent = "";
      $("#connection-models").replaceChildren();
      root.OpenVoiceSelects.enhance($("#dialog"));
      updateHint();
    });

    async function saveKey(model) {
      const input = $("#connection-key");
      if (!input.value.trim()) return;
      await native.setCredential(model.id, model.endpoint, input.value.trim());
      input.value = "";
      input.placeholder = "Key saved in your operating system credential store";
    }

    $("#connection-discover").onclick = async () => {
      const button = $("#connection-discover");
      button.disabled = true;
      $("#form-error").textContent = "";
      $("#connection-status").textContent = "Connecting…";
      try {
        const model = values();
        await saveKey(model);
        const models = await native.discoverModels(model);
        $("#connection-status").textContent = `${models.length} models found`;
        const list = $("#connection-models");
        list.replaceChildren();
        for (const modelId of models) {
          const option = document.createElement("button");
          option.type = "button";
          option.className = "menu-item";
          option.textContent = modelId;
          option.onclick = () => {
            $("#connection-model").value = modelId;
            list.replaceChildren();
          };
          list.append(option);
        }
      } catch (error) {
        $("#form-error").textContent = String(error);
        $("#connection-status").textContent = "";
      } finally {
        button.disabled = false;
      }
    };

    async function save(test) {
      const model = values();
      if (!model.name || !model.model) {
        $("#form-error").textContent = "Enter a name and model ID.";
        return;
      }
      let endpoint;
      try {
        endpoint = new URL(model.endpoint);
      } catch {
        $("#form-error").textContent = "Enter a valid base URL.";
        return;
      }
      const loopback =
        endpoint.hostname === "localhost" ||
        endpoint.hostname === "127.0.0.1" ||
        endpoint.hostname === "[::1]";
      if (model.transport !== "cloud" && !loopback) {
        $("#form-error").textContent =
          "Local mode requires a localhost or loopback endpoint.";
        return;
      }
      if (!loopback && endpoint.protocol !== "https:") {
        $("#form-error").textContent = "Cloud providers require HTTPS.";
        return;
      }
      const button = $("#connection-test");
      button.disabled = true;
      $("#form-error").textContent = "";
      try {
        await saveKey(model);
        if (test) {
          button.textContent = "Testing…";
          const available = await native.discoverModels(model);
          if (!available.includes(model.model))
            throw new Error(
              "Connected, but that model ID was not found. Use Discover models to choose an installed model.",
            );
          model.connected = true;
          model.checkedAt = Date.now();
        }
        model.connected = true;
        await onSave(model);
        closeDialog();
        notify(
          test
            ? "Model discovered successfully. Send a request to verify inference."
            : "Model configuration saved",
        );
      } catch (error) {
        $("#form-error").textContent = String(error).replace(/^Error: /, "");
      } finally {
        button.disabled = false;
        button.textContent = "Save & test";
      }
    }

    $("#connection-save").onclick = () => save(false);
    $("#connection-test").onclick = () => save(true);
    $("#connection-forget-key").onclick = async () => {
      try {
        const model = values();
        await native.setCredential(id, model.endpoint, "");
        $("#connection-key").value = "";
        $("#connection-key").placeholder = "No key saved for this connection";
        $("#connection-forget-key").hidden = true;
      } catch (error) {
        $("#form-error").textContent = String(error);
      }
    };
    native
      .hasCredential?.(id, values().endpoint)
      .then((saved) => {
        const input = $("#connection-key");
        if (saved && input) {
          input.placeholder = "A key is saved on this device";
          $("#connection-forget-key").hidden = false;
        }
      })
      .catch(() => {});
    updateHint();
  }

  root.OpenVoiceModelSettings = Object.freeze({ open });
})(window);
