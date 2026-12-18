// 了义 — 轻量设置弹窗逻辑

import {
  DEFAULT_PROMPT,
  PROVIDER_PRESETS,
  cloneDefaults,
  readSettings,
} from "./config.js";

const $ = (id) => document.getElementById(id);

const els = {
  langSelect: $("langSelect"),
  langCustom: $("langCustom"),
  translateBtn: $("translateBtn"),
  stopBtn: $("stopBtn"),
  clearBtn: $("clearBtn"),
  status: $("status"),
  customPrompt: $("customPrompt"),
  resetPrompt: $("resetPrompt"),
  providerSelect: $("providerSelect"),
  apiBase: $("apiBase"),
  apiKey: $("apiKey"),
  modelSelect: $("modelSelect"),
  thinkingRow: $("thinkingRow"),
  disableThinking: $("disableThinking"),
  refreshModels: $("refreshModels"),
  providerHint: $("providerHint"),
};

let settings = cloneDefaults();
let currentTabId = null;
let statusTimer = null;

function setStatus(msg, isError = false) {
  els.status.textContent = msg;
  els.status.classList.toggle("error", Boolean(isError));
}

function applyProviderUI(provider) {
  const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.local;
  const p = settings.providers[provider];
  els.apiBase.value = p.apiBase || "";
  els.apiBase.placeholder = preset.defaultBase || "https://example.com/v1";
  els.apiKey.value = p.apiKey || "";
  els.apiKey.placeholder = preset.keyPlaceholder;
  els.thinkingRow.style.display = provider === "deepseek" ? "" : "none";
  els.disableThinking.checked = settings.disableThinking !== false;
  els.providerHint.textContent = preset.hint;
}

async function persistSettings() {
  const provider = settings.provider;
  const p = settings.providers[provider];
  p.apiBase = els.apiBase.value.trim();
  p.apiKey = els.apiKey.value.trim();
  if (els.modelSelect.value) p.model = els.modelSelect.value;
  settings.disableThinking = els.disableThinking.checked;

  if (els.langSelect.value === "__custom__") {
    settings.customLang = els.langCustom.value.trim();
    settings.targetLang = settings.customLang || "简体中文";
  } else {
    settings.customLang = "";
    settings.targetLang = els.langSelect.value;
  }

  const promptVal = els.customPrompt.value.trim();
  settings.customPrompt = promptVal === DEFAULT_PROMPT.trim() ? "" : promptVal;

  await chrome.storage.local.set({
    provider,
    providers: settings.providers,
    disableThinking: settings.disableThinking,
    targetLang: settings.targetLang,
    customLang: settings.customLang,
    sourceLang: settings.sourceLang,
    customPrompt: settings.customPrompt,
  });
}

async function refreshModels() {
  const provider = settings.provider;
  const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.local;
  const savedModel = settings.providers[provider].model;
  const base = (els.apiBase.value.trim() || preset.defaultBase || "").replace(/\/+$/, "");
  const key = els.apiKey.value.trim();

  els.modelSelect.innerHTML = "";
  els.modelSelect.disabled = false;

  const fill = (models) => {
    for (const id of models) els.modelSelect.add(new Option(id, id));
    const pick = savedModel && models.includes(savedModel) ? savedModel : models[0];
    els.modelSelect.value = pick;
    settings.providers[provider].model = pick;
  };

  if (!base) {
    els.modelSelect.add(new Option("请先填写接口地址", ""));
    els.modelSelect.disabled = true;
    return;
  }

  try {
    const res = await fetch(`${base}/models`, {
      headers: key ? { Authorization: `Bearer ${key}` } : {},
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const models = (data.data || [])
      .map((m) => m.id)
      .filter((id) => typeof id === "string" && id)
      .sort();
    if (models.length === 0) throw new Error("接口未返回模型");
    fill(models);
  } catch (err) {
    const fallback = preset.fallbackModels || [];
    if (fallback.length > 0) {
      fill(fallback);
    } else {
      els.modelSelect.add(new Option(`无法获取模型（${err.message}）`, ""));
      els.modelSelect.disabled = true;
    }
  }
}

async function pollTabStatus() {
  if (currentTabId == null) return;
  try {
    const res = await chrome.runtime.sendMessage({
      type: "LY_GET_STATUS",
      tabId: currentTabId,
    });
    if (!res || !res.ok) return;
    els.stopBtn.style.display = res.running ? "" : "none";
    els.translateBtn.disabled = res.running;
    setStatus(res.statusText || "就绪", res.isError);
  } catch {
    /* ignore */
  }
}

// ---------- 事件 ----------

els.translateBtn.addEventListener("click", async () => {
  await persistSettings();
  if (currentTabId == null) {
    setStatus("无法获取当前标签页", true);
    return;
  }
  const res = await chrome.runtime.sendMessage({
    type: "LY_START",
    tabId: currentTabId,
    mode: "auto",
  });
  if (res && !res.ok) {
    setStatus(res.error || "启动翻译失败", true);
    return;
  }
  setStatus("已开始翻译…");
  pollTabStatus();
});

els.stopBtn.addEventListener("click", async () => {
  if (currentTabId == null) return;
  await chrome.runtime.sendMessage({ type: "LY_STOP", tabId: currentTabId });
  pollTabStatus();
});

els.clearBtn.addEventListener("click", async () => {
  if (currentTabId == null) return;
  await chrome.runtime.sendMessage({ type: "LY_CLEAR", tabId: currentTabId });
  setStatus("已清除译文");
  els.stopBtn.style.display = "none";
  els.translateBtn.disabled = false;
});

els.customPrompt.addEventListener("input", persistSettings);
els.resetPrompt.addEventListener("click", async () => {
  els.customPrompt.value = DEFAULT_PROMPT;
  await persistSettings();
  setStatus("已恢复默认提示词");
});

els.providerSelect.addEventListener("change", async () => {
  await persistSettings();
  const next = els.providerSelect.value;
  if (!PROVIDER_PRESETS[next]) return;
  settings.provider = next;
  applyProviderUI(next);
  await refreshModels();
  await persistSettings();
});

els.refreshModels.addEventListener("click", async () => {
  await persistSettings();
  await refreshModels();
  await persistSettings();
  setStatus("模型列表已刷新");
});
els.apiBase.addEventListener("change", async () => {
  await persistSettings();
  await refreshModels();
  await persistSettings();
});
els.apiKey.addEventListener("change", async () => {
  await persistSettings();
  await refreshModels();
  await persistSettings();
});
els.apiKey.addEventListener("input", persistSettings);
els.modelSelect.addEventListener("change", persistSettings);
els.disableThinking.addEventListener("change", persistSettings);

els.langSelect.addEventListener("change", (e) => {
  if (e.target.value === "__custom__") {
    els.langCustom.style.display = "";
    els.langCustom.focus();
  } else {
    els.langCustom.style.display = "none";
  }
  persistSettings();
});
els.langCustom.addEventListener("input", persistSettings);

// ---------- 初始化 ----------

(async function init() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTabId = tab?.id ?? null;
  } catch {
    /* ignore */
  }

  settings = await readSettings();

  if (settings.customLang) {
    els.langSelect.value = "__custom__";
    els.langCustom.style.display = "";
    els.langCustom.value = settings.customLang;
  } else if (settings.targetLang) {
    els.langSelect.value = settings.targetLang;
  }

  els.customPrompt.value = settings.customPrompt || DEFAULT_PROMPT;
  els.providerSelect.value = settings.provider;
  applyProviderUI(settings.provider);

  await refreshModels();
  await pollTabStatus();
  statusTimer = setInterval(pollTabStatus, 800);
})();

window.addEventListener("unload", () => {
  clearInterval(statusTimer);
});
