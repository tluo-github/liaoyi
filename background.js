// 了义 — 后台翻译引擎与右键菜单
// 翻译任务在 Service Worker 中运行，支持页面右键直接触发、流式注入、滚动唤醒续译

import {
  PROVIDER_PRESETS,
  readSettings,
  buildSystemPrompt,
} from "./config.js";

// tabId -> { controller, running, mode, total, done, cached, statusText, isError }
const runners = new Map();

// ---------- 翻译结果本地缓存（TTL 24 小时，最多 600 条） ----------

const CACHE_KEY = "ly_translation_cache";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 600;

let cacheMap = null; // key -> { v: string, ts: number }
let cacheFlushTimer = null;

function hashString(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}_${str.length}`;
}

function makeCacheKey(targetLang, systemPrompt, text) {
  return hashString(`${targetLang}\u0000${systemPrompt}\u0000${text}`);
}

async function ensureCacheLoaded() {
  if (cacheMap) return cacheMap;
  cacheMap = new Map();
  try {
    const stored = await chrome.storage.local.get(CACHE_KEY);
    const raw = stored[CACHE_KEY];
    if (raw && typeof raw === "object") {
      const now = Date.now();
      for (const [k, entry] of Object.entries(raw)) {
        if (
          entry &&
          typeof entry.v === "string" &&
          typeof entry.ts === "number" &&
          now - entry.ts < CACHE_TTL_MS
        ) {
          cacheMap.set(k, entry);
        }
      }
    }
  } catch {
    /* ignore */
  }
  return cacheMap;
}

function scheduleCacheFlush() {
  if (cacheFlushTimer) return;
  cacheFlushTimer = setTimeout(async () => {
    cacheFlushTimer = null;
    if (!cacheMap) return;
    const now = Date.now();
    const valid = [];
    for (const [k, entry] of cacheMap.entries()) {
      if (now - entry.ts < CACHE_TTL_MS) {
        valid.push([k, entry]);
      } else {
        cacheMap.delete(k);
      }
    }
    if (valid.length > CACHE_MAX_ENTRIES) {
      valid.sort((a, b) => b[1].ts - a[1].ts);
      const kept = valid.slice(0, CACHE_MAX_ENTRIES);
      cacheMap = new Map(kept);
    }
    try {
      await chrome.storage.local.set({
        [CACHE_KEY]: Object.fromEntries(cacheMap),
      });
    } catch {
      /* ignore */
    }
  }, 400);
}

async function getCachedTranslation(key) {
  const map = await ensureCacheLoaded();
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts >= CACHE_TTL_MS) {
    map.delete(key);
    scheduleCacheFlush();
    return null;
  }
  entry.ts = Date.now();
  return entry.v;
}

async function setCachedTranslation(key, value) {
  if (!value) return;
  const map = await ensureCacheLoaded();
  map.set(key, { v: value, ts: Date.now() });
  scheduleCacheFlush();
}

// ---------- 右键菜单 ----------

function setupContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "ly-root",
      title: "了义",
      contexts: ["page", "selection"],
    });
    chrome.contextMenus.create({
      id: "ly-translate-selection",
      parentId: "ly-root",
      title: "翻译选中内容",
      contexts: ["selection"],
    });
    chrome.contextMenus.create({
      id: "ly-translate-page",
      parentId: "ly-root",
      title: "翻译本页",
      contexts: ["page", "selection"],
    });
    chrome.contextMenus.create({
      id: "ly-stop",
      parentId: "ly-root",
      title: "停止翻译",
      contexts: ["page", "selection"],
    });
    chrome.contextMenus.create({
      id: "ly-clear",
      parentId: "ly-root",
      title: "清除译文",
      contexts: ["page", "selection"],
    });
    chrome.contextMenus.create({
      id: "ly-sep",
      parentId: "ly-root",
      type: "separator",
      contexts: ["page", "selection"],
    });
    chrome.contextMenus.create({
      id: "ly-settings",
      parentId: "ly-root",
      title: "设置…",
      contexts: ["page", "selection"],
    });
  });
}

chrome.runtime.onInstalled.addListener(setupContextMenus);
chrome.runtime.onStartup.addListener(setupContextMenus);

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "ly-settings") {
    try {
      await chrome.action.openPopup();
    } catch {
      chrome.tabs.create({ url: chrome.runtime.getURL("popup.html") });
    }
    return;
  }
  if (!tab?.id) return;
  const tabId = tab.id;

  switch (info.menuItemId) {
    case "ly-translate-selection":
      startTabTranslation(tabId, { mode: "selection" });
      break;
    case "ly-translate-page":
      startTabTranslation(tabId, { mode: "page" });
      break;
    case "ly-stop":
      stopTabTranslation(tabId);
      break;
    case "ly-clear":
      clearTabTranslation(tabId);
      break;
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  const runner = runners.get(tabId);
  if (runner?.controller) runner.controller.abort();
  runners.delete(tabId);
});

// ---------- 页面通信 ----------

async function ensureContentScript(tabId) {
  try {
    const pong = await chrome.tabs.sendMessage(tabId, {
      type: "AI_TRANSLATE_PING",
    });
    if (pong && pong.ok) return;
  } catch {
    /* 尚未注入 */
  }
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
  } catch (err) {
    throw new Error(`当前页面无法注入内容脚本（${err.message}）`);
  }
}

async function sendTabMessage(tabId, message) {
  const res = await chrome.tabs.sendMessage(tabId, message);
  if (res && res.error) throw new Error(res.error);
  return res;
}

function sendToast(tabId, payload) {
  return chrome.tabs
    .sendMessage(tabId, { type: "AI_TRANSLATE_TOAST", ...payload })
    .catch(() => {});
}

// ---------- 文本分块与流式请求 ----------

function chunkText(text, maxLen = 4000) {
  if (text.length <= maxLen) return [text];

  const paragraphs = text.split(/\n{2,}/);
  const chunks = [];
  let current = "";

  for (const para of paragraphs) {
    const p = para.trim();
    if (!p) continue;
    if (current.length === 0) {
      current = p;
    } else if (current.length + p.length + 1 <= maxLen) {
      current += "\n\n" + p;
    } else {
      if (current.trim()) chunks.push(current.trim());
      current = p;
    }
    while (current.length > maxLen) {
      chunks.push(current.slice(0, maxLen));
      current = current.slice(maxLen);
    }
  }

  if (current.trim()) chunks.push(current.trim());
  return chunks.length > 0 ? chunks : [text];
}

async function resolveApiConfig(settings) {
  const provider = settings.provider || "local";
  const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.local;
  const p = settings.providers?.[provider] || {};
  const base = (p.apiBase || preset.defaultBase || "").trim().replace(/\/+$/, "");
  const key = (p.apiKey || "").trim();
  let model = (p.model || "").trim();

  if (!base) {
    throw new Error("请先在「了义」设置中填写接口地址");
  }
  if (preset.needsKey && !key) {
    throw new Error(`请先在「了义」设置中填写 ${preset.label} 的 API Key`);
  }

  // 若尚未选择模型，自动尝试拉取第一个可用模型
  if (!model) {
    try {
      const res = await fetch(`${base}/models`, {
        headers: key ? { Authorization: `Bearer ${key}` } : {},
        signal: AbortSignal.timeout(6000),
      });
      if (res.ok) {
        const data = await res.json();
        const models = (data.data || [])
          .map((m) => m.id)
          .filter((id) => typeof id === "string" && id)
          .sort();
        if (models.length > 0) {
          model = models[0];
          settings.providers[provider].model = model;
          chrome.storage.local.set({ providers: settings.providers }).catch(() => {});
        }
      }
    } catch {
      /* 忽略自动探测失败 */
    }
  }
  if (!model && preset.fallbackModels?.length > 0) {
    model = preset.fallbackModels[0];
  }
  if (!model) {
    throw new Error("请先在「了义」设置中选择模型");
  }

  return {
    provider,
    base,
    key,
    model,
    disableThinking: settings.disableThinking !== false,
    targetLang: (settings.customLang || settings.targetLang || "简体中文").trim() || "简体中文",
    systemPrompt: buildSystemPrompt(
      settings,
      (settings.customLang || settings.targetLang || "简体中文").trim() || "简体中文"
    ),
  };
}

async function callTranslate(text, apiConfig, onDelta, signal, hasTags = false) {
  const { provider, base, key, model, disableThinking, targetLang, systemPrompt } =
    apiConfig;

  let tagNote = "";
  if (hasTags) {
    const isZh = /中文|chinese|zh/i.test(targetLang);
    const example = isZh
      ? "示例：I wrote <t1>this post</t1> and <t2>that guide</t2>. → 我写了<t1>这篇文章</t1>和<t2>那份指南</t2>。\n"
      : "示例：<t1>source A</t1> ... <t2>source B</t2> → 译文中仍用 <t1>...</t1> 和 <t2>...</t2> 包裹对应译文。\n";
    tagNote =
      "【格式要求】原文包含 <t1>...</t1>、<t2>...</t2> 等成对样式标签（代表链接、加粗、斜体或行内代码）。" +
      "必须在译文对应位置原样保留所有开闭标签，不可删除、改名或更改编号。\n" +
      example +
      "\n";
  }
  const userText = `${tagNote}将以下文字翻译成 ${targetLang}，保持原有段落结构：\n\n${text}`;
  const body = {
    model,
    stream: true,
    temperature: 0.2,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userText },
    ],
  };
  if (provider === "deepseek" && disableThinking) {
    body.thinking = { type: "disabled" };
  }

  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`API ${res.status}: ${errText.slice(0, 200)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let full = "";
  let buf = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        try {
          const parsed = JSON.parse(payload);
          const delta = parsed.choices?.[0]?.delta?.content;
          if (delta) {
            full += delta;
            onDelta?.(full);
          }
        } catch {
          /* 忽略半包 */
        }
      }
    }
  } finally {
    try {
      reader.cancel();
    } catch {
      /* ignore */
    }
  }
  return full;
}

async function translateBlock(text, apiConfig, onDelta, signal, hasTags = false) {
  const chunks = chunkText(text);
  let all = "";
  for (const chunk of chunks) {
    if (signal.aborted) throw new DOMException("已停止", "AbortError");
    const chunkOut = await callTranslate(
      chunk,
      apiConfig,
      (partial) => {
        const joined = all + (all && partial ? "\n\n" : "") + partial;
        onDelta?.(joined);
      },
      signal,
      hasTags
    );
    all += (all ? "\n\n" : "") + chunkOut;
  }
  return all;
}

// ---------- 核心调度（事件驱动，免疫 Service Worker 休眠） ----------

function getOrCreateRunner(tabId) {
  let runner = runners.get(tabId);
  if (!runner) {
    runner = {
      controller: null,
      running: false,
      mode: "blocks",
      total: 0,
      done: 0,
      cached: 0,
      statusText: "就绪",
      isError: false,
    };
    runners.set(tabId, runner);
  }
  return runner;
}

async function startTabTranslation(tabId, { mode = "auto" } = {}) {
  const prev = runners.get(tabId);
  if (prev?.controller) {
    prev.controller.abort();
  }

  const runner = getOrCreateRunner(tabId);
  const controller = new AbortController();
  runner.controller = controller;
  runner.running = true;
  runner.isError = false;
  runner.done = 0;
  runner.cached = 0;
  runner.total = 0;
  runner.statusText = "正在扫描页面…";

  try {
    await ensureContentScript(tabId);
    const settings = await readSettings();
    const apiConfig = await resolveApiConfig(settings);

    await sendTabMessage(tabId, { type: "AI_TRANSLATE_CLEAR" });
    const scan = await sendTabMessage(tabId, {
      type: "AI_TRANSLATE_SCAN",
      mode,
    });
    if (!scan) throw new Error("扫描页面失败");
    if (!scan.total) {
      throw new Error(
        mode === "selection" ? "未检测到选中的文字" : "页面没有找到可翻译的文本"
      );
    }

    runner.mode = scan.mode || "blocks";
    runner.total = scan.total;
    await drainVisible(tabId, runner, controller, apiConfig, scan.items || []);
  } catch (err) {
    handleRunnerError(tabId, runner, controller, err);
  } finally {
    if (runner.controller === controller) {
      runner.running = false;
    }
  }
}

async function resumeVisible(tabId) {
  const existing = runners.get(tabId);
  if (existing?.running) return;

  const runner = getOrCreateRunner(tabId);
  const controller = new AbortController();
  runner.controller = controller;
  runner.running = true;
  runner.isError = false;

  try {
    const settings = await readSettings();
    const apiConfig = await resolveApiConfig(settings);
    await drainVisible(tabId, runner, controller, apiConfig, []);
  } catch (err) {
    handleRunnerError(tabId, runner, controller, err);
  } finally {
    if (runner.controller === controller) {
      runner.running = false;
    }
  }
}

async function drainVisible(tabId, runner, controller, apiConfig, initialItems) {
  let batch = initialItems;
  let activeItemId = null;
  let activeText = "";
  let placed = false;

  const sendUpdate = (id, text, state) =>
    sendTabMessage(tabId, {
      type: "AI_TRANSLATE_UPDATE",
      id,
      text,
      state,
    }).catch(() => {});

  try {
    while (true) {
      if (controller.signal.aborted) {
        throw new DOMException("已停止", "AbortError");
      }

      let poll = null;
      if (batch.length === 0) {
        poll = await sendTabMessage(tabId, { type: "AI_TRANSLATE_POLL" });
        if (!poll || !poll.active) return;
        batch = poll.items || [];
        if (typeof poll.total === "number" && poll.total > 0) {
          runner.total = poll.total;
        }
        if (typeof poll.done === "number") {
          runner.done = poll.done;
        }
      }

      if (batch.length === 0) {
        if (!poll) {
          poll = await sendTabMessage(tabId, { type: "AI_TRANSLATE_POLL" });
        }
        if (!poll || !poll.active) return;
        runner.done = poll.done ?? runner.done;
        runner.total = poll.total ?? runner.total;

        if ((poll.remaining || 0) === 0) {
          await sendTabMessage(tabId, { type: "AI_TRANSLATE_END" }).catch(() => {});
          const cacheNote = runner.cached > 0 ? `（命中缓存 ${runner.cached} 段）` : "";
          runner.statusText =
            runner.mode === "selection"
              ? `翻译完成（选中文本）${cacheNote}`
              : `翻译完成 · 共 ${runner.done} 段${cacheNote}`;
          await sendToast(tabId, {
            state: "done",
            text: runner.statusText,
          });
        } else {
          runner.statusText = `已译 ${runner.done}/${runner.total} 段 · 滚动继续`;
          await sendToast(tabId, {
            state: "idle",
            text: runner.statusText,
          });
        }
        return;
      }

      for (const item of batch) {
        if (controller.signal.aborted) {
          throw new DOMException("已停止", "AbortError");
        }
        activeItemId = item.id;
        activeText = "";
        placed = false;

        // 优先命中本地缓存，免去重复请求
        const cacheKey = makeCacheKey(
          apiConfig.targetLang,
          apiConfig.systemPrompt,
          item.text
        );
        const cached = await getCachedTranslation(cacheKey);
        if (cached !== null) {
          await sendUpdate(item.id, cached, "done");
          activeItemId = null;
          runner.done++;
          runner.cached++;
          continue;
        }

        runner.statusText =
          runner.mode === "selection"
            ? "翻译中（选中文本）…"
            : runner.total > 1
              ? `翻译中 ${runner.done + 1}/${runner.total} 段…`
              : "翻译中…";

        await sendToast(tabId, {
          state: "running",
          text: runner.statusText,
        });

        await sendTabMessage(tabId, { type: "AI_TRANSLATE_PLACE", id: item.id });
        placed = true;

        let lastSent = 0;
        const onDelta = (partial) => {
          activeText = partial;
          const now = Date.now();
          if (now - lastSent >= 100) {
            lastSent = now;
            sendUpdate(item.id, partial, "streaming");
          }
        };

        const blockResult = await translateBlock(
          item.text,
          apiConfig,
          onDelta,
          controller.signal,
          Boolean(item.hasTags)
        );
        await setCachedTranslation(cacheKey, blockResult);
        await sendUpdate(item.id, blockResult, "done");
        placed = false;
        activeItemId = null;
        activeText = "";
        runner.done++;
      }

      batch = [];
    }
  } catch (err) {
    const aborted = controller.signal.aborted || err?.name === "AbortError";
    if (aborted && placed && activeItemId != null) {
      if (activeText) {
        await sendUpdate(activeItemId, activeText, "done");
      } else {
        await sendUpdate(activeItemId, "", "remove");
      }
    } else if (!aborted && placed && activeItemId != null) {
      await sendUpdate(
        activeItemId,
        activeText || `翻译失败：${err.message}`,
        "error"
      );
    }
    throw err;
  }
}

function handleRunnerError(tabId, runner, controller, err) {
  const aborted = controller.signal.aborted || err?.name === "AbortError";
  if (aborted) {
    runner.statusText = "已停止";
    runner.isError = false;
    sendTabMessage(tabId, { type: "AI_TRANSLATE_END" }).catch(() => {});
    sendToast(tabId, { state: "stopped", text: "已停止翻译" });
  } else {
    const msg = err?.message || String(err);
    runner.statusText = `错误：${msg}`;
    runner.isError = true;
    sendTabMessage(tabId, { type: "AI_TRANSLATE_END" }).catch(() => {});
    sendToast(tabId, { state: "error", text: msg });
  }
}

async function stopTabTranslation(tabId) {
  const runner = runners.get(tabId);
  if (runner?.controller) {
    runner.controller.abort();
  }
  await sendTabMessage(tabId, { type: "AI_TRANSLATE_END" }).catch(() => {});
  if (runner) {
    runner.running = false;
    runner.statusText = "已停止";
    runner.isError = false;
  }
  sendToast(tabId, { state: "stopped", text: "已停止翻译" });
}

async function clearTabTranslation(tabId) {
  const runner = runners.get(tabId);
  if (runner?.controller) {
    runner.controller.abort();
  }
  runners.delete(tabId);
  await sendTabMessage(tabId, { type: "AI_TRANSLATE_CLEAR" }).catch(() => {});
}

// ---------- 消息监听 ----------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== "string" || !msg.type.startsWith("LY_")) {
    return;
  }

  (async () => {
    switch (msg.type) {
      case "LY_START": {
        const tabId = msg.tabId ?? sender.tab?.id;
        if (tabId == null) return sendResponse({ ok: false, error: "无有效标签页" });
        startTabTranslation(tabId, { mode: msg.mode || "auto" });
        return sendResponse({ ok: true });
      }
      case "LY_STOP": {
        const tabId = msg.tabId ?? sender.tab?.id;
        if (tabId != null) await stopTabTranslation(tabId);
        return sendResponse({ ok: true });
      }
      case "LY_CLEAR": {
        const tabId = msg.tabId ?? sender.tab?.id;
        if (tabId != null) await clearTabTranslation(tabId);
        return sendResponse({ ok: true });
      }
      case "LY_RESUME_VISIBLE": {
        const tabId = sender.tab?.id;
        if (tabId != null) resumeVisible(tabId);
        return sendResponse({ ok: true });
      }
      case "LY_GET_STATUS": {
        const tabId = msg.tabId;
        const runner = tabId != null ? runners.get(tabId) : null;
        let pageState = null;
        if (tabId != null) {
          try {
            pageState = await chrome.tabs.sendMessage(tabId, {
              type: "AI_TRANSLATE_STATE",
            });
          } catch {
            /* 未注入 */
          }
        }
        return sendResponse({
          ok: true,
          running: Boolean(runner?.running),
          active: Boolean(pageState?.active),
          done: pageState?.done ?? runner?.done ?? 0,
          total: pageState?.total ?? runner?.total ?? 0,
          statusText: runner?.statusText || (pageState?.done ? `已译 ${pageState.done}/${pageState.total} 段` : "就绪"),
          isError: Boolean(runner?.isError),
        });
      }
      default:
        return sendResponse({ ok: false });
    }
  })().catch((err) => {
    sendResponse({ ok: false, error: err?.message || String(err) });
  });

  return true;
});
