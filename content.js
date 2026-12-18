// 了义 — 页面内双语注入
// 在原文段落下方插入醒目彩色译文；监听滚动自动唤醒后台懒翻译；右下角提供极简状态胶囊

(() => {
  if (globalThis.__aiTranslateContentLoaded) return;
  globalThis.__aiTranslateContentLoaded = true;

  const STYLE_ID = "ai-translate-style";
  const RESULT_CLASS = "ai-translate-result";
  const TOAST_ID = "ly-translate-toast";
  const BLOCK_SELECTOR =
    "p, h1, h2, h3, h4, h5, h6, li, blockquote, figcaption, dd, dt, td, th";
  const SKIP_SELECTOR =
    "nav, footer, aside, script, style, noscript, textarea, input, select, " +
    "pre, code, kbd, samp, svg, canvas, iframe, [contenteditable='true'], " +
    "." + RESULT_CLASS + ", #" + TOAST_ID + ", [data-ai-translate-id]";
  const MAX_BLOCKS = 400;
  const MAX_TEXT = 20000;
  const VIEW_MARGIN = 150;

  // id -> { el, text, mode: "after" | "inside", isHeading: boolean, state: "new" | "translating" | "done" | "error" }
  const anchors = new Map();
  let nextId = 1;
  let sessionActive = false;
  let sessionMode = "blocks";
  let scrollTimer = null;
  let toastHideTimer = null;

  // ---------- 主题检测与样式注入 ----------

  function parseRgb(colorStr) {
    if (!colorStr) return null;
    const m = colorStr.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (!m) return null;
    return {
      r: Number(m[1]),
      g: Number(m[2]),
      b: Number(m[3]),
      a: m[4] === undefined ? 1 : Number(m[4]),
    };
  }

  function isDarkPage() {
    for (const el of [document.body, document.documentElement]) {
      if (!el) continue;
      const bg = parseRgb(getComputedStyle(el).backgroundColor);
      if (bg && bg.a > 0.2) {
        const lum = (0.299 * bg.r + 0.587 * bg.g + 0.114 * bg.b) / 255;
        return lum < 0.45;
      }
    }
    const fg = parseRgb(document.body && getComputedStyle(document.body).color);
    if (fg) {
      const lum = (0.299 * fg.r + 0.587 * fg.g + 0.114 * fg.b) / 255;
      return lum > 0.6;
    }
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches || false;
  }

  function injectStyle() {
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement("style");
      style.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = `
      /* 译文卡片：温润面包片质感 + 贴边青蓝渐变左线 + 深墨正行 */
      div.${RESULT_CLASS}[data-ai-translate-id] {
        position: relative !important;
        overflow: hidden !important;
        display: block !important;
        margin: 0.45em 0 1.45em !important;
        padding: 0.65em 1.05em !important;
        border: none !important;
        border-radius: 10px !important;
        background-color: #f8fafc !important;
        box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06), 0 0 0 1px rgba(15, 23, 42, 0.045) !important;
        color: #1f2328 !important;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif !important;
        font-size: 1em !important;
        font-style: normal !important;
        font-weight: 400 !important;
        line-height: 1.82 !important;
        letter-spacing: 0.012em !important;
        text-align: left !important;
        white-space: pre-wrap !important;
        word-break: break-word !important;
        text-rendering: optimizeLegibility !important;
        opacity: 1 !important;
        box-sizing: border-box !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id]::before {
        content: "" !important;
        position: absolute !important;
        left: 0 !important;
        top: 0 !important;
        bottom: 0 !important;
        width: 2.5px !important;
        border-radius: 0 !important;
        background: linear-gradient(180deg, #3b82f6 0%, #06b6d4 100%) !important;
      }
      :is(li, td, th) > div.${RESULT_CLASS}[data-ai-translate-id] {
        margin: 0.4em 0 0.6em !important;
        padding: 0.5em 0.85em !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-heading="true"] {
        background-color: transparent !important;
        box-shadow: none !important;
        border-radius: 0 !important;
        padding: 0 !important;
        margin: 0.2em 0 1.05em !important;
        font-weight: 500 !important;
        line-height: 1.45 !important;
        color: #24292f !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-heading="true"]::before {
        display: none !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-heading-level="1"] {
        font-size: 1.25em !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-heading-level="2"] {
        font-size: 1.12em !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-heading-level="3"] {
        font-size: 1.04em !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-theme="dark"] {
        background-color: rgba(255, 255, 255, 0.045) !important;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.28), 0 0 0 1px rgba(255, 255, 255, 0.07) !important;
        color: #e2e8f0 !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-theme="dark"]::before {
        background: linear-gradient(180deg, #60a5fa 0%, #22d3ee 100%) !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-theme="dark"][data-heading="true"] {
        background-color: transparent !important;
        box-shadow: none !important;
        color: #e6ebf2 !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id] a {
        text-decoration: underline !important;
        text-decoration-thickness: 1px !important;
        text-decoration-color: color-mix(in srgb, currentColor 28%, transparent) !important;
        text-underline-offset: 0.24em !important;
        cursor: pointer !important;
        transition: text-decoration-color 0.15s ease !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id] a:hover {
        text-decoration-color: color-mix(in srgb, currentColor 80%, transparent) !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-heading="true"] a {
        text-decoration: none !important;
        color: inherit !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id] code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace !important;
        font-size: 0.88em !important;
        margin: 0 0.16em !important;
        padding: 0.1em 0.38em !important;
        border-radius: 4px !important;
        background: rgba(127, 127, 127, 0.11) !important;
        color: inherit !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id] mark {
        padding: 0 0.2em !important;
        border-radius: 3px !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-state="loading"] {
        color: #6b7280 !important;
        opacity: 0.72 !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-theme="dark"][data-state="loading"] {
        color: #9ca3af !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-state="error"] {
        background-color: rgba(220, 38, 38, 0.06) !important;
        box-shadow: 0 0 0 1px rgba(220, 38, 38, 0.18) !important;
        color: #b91c1c !important;
        opacity: 0.95 !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-state="error"]::before {
        background: #dc2626 !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-theme="dark"][data-state="error"] {
        color: #fca5a5 !important;
        background-color: rgba(248, 113, 113, 0.08) !important;
        box-shadow: 0 0 0 1px rgba(248, 113, 113, 0.22) !important;
      }
      div.${RESULT_CLASS}[data-ai-translate-id][data-theme="dark"][data-state="error"]::before {
        background: #f87171 !important;
      }

      #${TOAST_ID} {
        position: fixed;
        right: 18px;
        bottom: 18px;
        z-index: 2147483647;
        display: flex;
        align-items: center;
        gap: 8px;
        max-width: 420px;
        padding: 8px 12px;
        border-radius: 999px;
        background: rgba(17, 24, 39, 0.92);
        color: #f9fafb;
        border: 1px solid rgba(255, 255, 255, 0.12);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.24);
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
        font-size: 12.5px;
        line-height: 1.4;
        backdrop-filter: blur(8px);
        transition: opacity 0.2s ease, transform 0.2s ease;
      }
      #${TOAST_ID}[data-state="error"] {
        background: rgba(127, 29, 29, 0.95);
        border-color: rgba(248, 113, 113, 0.4);
      }
      #${TOAST_ID} .ly-badge {
        display: inline-flex;
        align-items: center;
        padding: 1px 6px;
        border-radius: 999px;
        background: #2563eb;
        color: #ffffff;
        font-size: 11px;
        font-weight: 600;
        flex-shrink: 0;
      }
      #${TOAST_ID}[data-state="error"] .ly-badge {
        background: #dc2626;
      }
      #${TOAST_ID} .ly-msg {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #${TOAST_ID} .ly-btn {
        border: none;
        background: rgba(255, 255, 255, 0.14);
        color: #f9fafb;
        border-radius: 999px;
        padding: 2px 8px;
        font-size: 11.5px;
        cursor: pointer;
        flex-shrink: 0;
      }
      #${TOAST_ID} .ly-btn:hover {
        background: rgba(255, 255, 255, 0.24);
      }
      #${TOAST_ID} .ly-close {
        border: none;
        background: transparent;
        color: #9ca3af;
        font-size: 14px;
        line-height: 1;
        padding: 0 2px;
        cursor: pointer;
        flex-shrink: 0;
      }
      #${TOAST_ID} .ly-close:hover {
        color: #ffffff;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // ---------- 悬浮状态胶囊 ----------

  function removeToast() {
    clearTimeout(toastHideTimer);
    toastHideTimer = null;
    const el = document.getElementById(TOAST_ID);
    if (el) el.remove();
  }

  function showToast(state, text) {
    injectStyle();
    clearTimeout(toastHideTimer);
    toastHideTimer = null;

    let el = document.getElementById(TOAST_ID);
    if (!el) {
      el = document.createElement("div");
      el.id = TOAST_ID;
      el.className = "notranslate";
      el.setAttribute("translate", "no");
      el.innerHTML = `
        <span class="ly-badge">了义</span>
        <span class="ly-msg"></span>
        <button type="button" class="ly-btn ly-stop" style="display:none">停止</button>
        <button type="button" class="ly-btn ly-clear" style="display:none">清除</button>
        <button type="button" class="ly-close" title="关闭提示">×</button>
      `;
      el.querySelector(".ly-stop").addEventListener("click", () => {
        chrome.runtime.sendMessage({ type: "LY_STOP" }).catch(() => {});
      });
      el.querySelector(".ly-clear").addEventListener("click", () => {
        chrome.runtime.sendMessage({ type: "LY_CLEAR" }).catch(() => {});
      });
      el.querySelector(".ly-close").addEventListener("click", removeToast);
      el.addEventListener("mouseenter", () => {
        clearTimeout(toastHideTimer);
        toastHideTimer = null;
      });
      (document.body || document.documentElement).appendChild(el);
    }

    el.dataset.state = state || "idle";
    el.querySelector(".ly-msg").textContent = text || "";

    const stopBtn = el.querySelector(".ly-stop");
    const clearBtn = el.querySelector(".ly-clear");
    stopBtn.style.display = state === "running" ? "" : "none";
    const hasResults = document.querySelector("." + RESULT_CLASS) !== null;
    clearBtn.style.display = state !== "running" && hasResults ? "" : "none";

    if (state === "done" || state === "stopped") {
      toastHideTimer = setTimeout(removeToast, 4000);
    }
  }

  // ---------- 扫描与块定位 ----------

  function isHidden(el) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") {
      return true;
    }
    const rect = el.getBoundingClientRect();
    return rect.width === 0 && rect.height === 0;
  }

  function cleanText(el) {
    return String(el.innerText || el.textContent || "")
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function isTranslatable(text) {
    return text.length >= 2 && /[\p{L}]/u.test(text);
  }

  function findScope() {
    const body = document.body;
    if (!body) return null;
    const candidates = document.querySelectorAll(
      "article, main, [role='main'], .post, .entry, .content, #content"
    );
    let best = body;
    let bestLen = 0;
    for (const node of candidates) {
      if (node.closest(SKIP_SELECTOR)) continue;
      if (isHidden(node)) continue;
      const len = cleanText(node).length;
      if (len > bestLen && len >= 100) {
        best = node;
        bestLen = len;
      }
    }
    return best;
  }

  // ---------- 行内样式提取与安全还原（加粗 / 颜色 / 链接 / 行内代码） ----------

  function isBoldWeight(weightStr) {
    if (!weightStr) return false;
    if (weightStr === "bold" || weightStr === "bolder") return true;
    const n = Number(weightStr);
    return !Number.isNaN(n) && n >= 600;
  }

  function sameRgb(c1, c2) {
    if (!c1 || !c2) return true;
    return (
      Math.abs(c1.r - c2.r) <= 12 &&
      Math.abs(c1.g - c2.g) <= 12 &&
      Math.abs(c1.b - c2.b) <= 12
    );
  }

  function isSafeHref(href) {
    if (!href) return false;
    const trimmed = href.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith("#") || trimmed.startsWith("/")) return true;
    try {
      const u = new URL(trimmed, location.href);
      return u.protocol === "http:" || u.protocol === "https:" || u.protocol === "mailto:";
    } catch {
      return false;
    }
  }

  /**
   * 将段落 DOM 序列化为带极简 <t1>...</t1> 标记的文本，并记录每个标记的样式元数据。
   * 若段落没有需要保留的行内样式，返回纯文本和空 Map。
   */
  function serializeBlock(rootEl) {
    const baseStyle = getComputedStyle(rootEl);
    const baseColor = parseRgb(baseStyle.color);
    const baseBold = isBoldWeight(baseStyle.fontWeight);
    const baseItalic = baseStyle.fontStyle === "italic";

    const tags = new Map();
    let tagSeq = 1;

    function walk(node, inherited) {
      if (node.nodeType === 3) {
        return node.nodeValue || "";
      }
      if (node.nodeType !== 1) return "";
      const tagName = node.tagName.toUpperCase();
      if (
        tagName === "SCRIPT" ||
        tagName === "STYLE" ||
        tagName === "NOSCRIPT" ||
        tagName === "SVG" ||
        node.classList?.contains(RESULT_CLASS)
      ) {
        return "";
      }
      if (tagName === "BR") return "\n";

      const cs = getComputedStyle(node);
      if (cs.display === "none" || cs.visibility === "hidden") return "";

      const curBold = isBoldWeight(cs.fontWeight);
      const curItalic = cs.fontStyle === "italic";
      const curColor = parseRgb(cs.color);
      const isLink = tagName === "A" && isSafeHref(node.getAttribute("href"));
      const isCode = tagName === "CODE" || tagName === "KBD" || tagName === "SAMP";
      const isMark = tagName === "MARK";

      const meta = {};
      if (isLink) {
        meta.href = node.href;
        if (curColor && !sameRgb(curColor, baseColor)) {
          meta.color = cs.color;
        }
      }
      if (curBold && !inherited.bold) {
        meta.bold = true;
      }
      if (curItalic && !inherited.italic) {
        meta.italic = true;
      }
      if (isCode && !inherited.code) {
        meta.code = true;
      }
      if (isMark) {
        meta.mark = true;
        if (cs.backgroundColor) meta.bg = cs.backgroundColor;
      }
      if (!isLink && curColor && !sameRgb(curColor, inherited.color)) {
        meta.color = cs.color;
      }

      const nextInherited = {
        bold: inherited.bold || Boolean(meta.bold),
        italic: inherited.italic || Boolean(meta.italic),
        code: inherited.code || Boolean(meta.code),
        color: meta.color ? curColor : inherited.color,
      };

      let inner = "";
      for (const child of node.childNodes) {
        inner += walk(child, nextInherited);
      }

      if (!inner.trim()) return inner;

      const hasMeta = Object.keys(meta).length > 0;
      if (!hasMeta) return inner;

      // 保持前导/尾随空白在标签外，减少模型错位
      const m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/);
      const lead = m ? m[1] : "";
      const core = m ? m[2] : inner;
      const trail = m ? m[3] : "";
      if (!core) return inner;

      const id = tagSeq++;
      tags.set(id, meta);
      return `${lead}<t${id}>${core}</t${id}>${trail}`;
    }

    let raw = "";
    for (const child of rootEl.childNodes) {
      raw += walk(child, {
        bold: baseBold,
        italic: baseItalic,
        code: false,
        color: baseColor,
      });
    }

    const cleaned = raw
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    return { text: cleaned.slice(0, MAX_TEXT), tags };
  }

  /**
   * 安全地将包含 <t1>...</t1> 的译文渲染为 DOM（不使用 innerHTML，防 XSS，兼容流式半截标签）
   */
  function renderRichText(container, text, tags) {
    container.textContent = "";
    if (!text) return;

    // 剥离流式末尾尚未闭合的半截标签（如 "<t" / "</t1"）
    const safeText = text.replace(/<\/?t\d*$/i, "");

    const stack = [container];
    const tokenRe = /<(\/?)t(\d+)>/gi;
    let lastIndex = 0;
    let match;

    while ((match = tokenRe.exec(safeText)) !== null) {
      if (match.index > lastIndex) {
        stack[stack.length - 1].appendChild(
          document.createTextNode(safeText.slice(lastIndex, match.index))
        );
      }
      lastIndex = tokenRe.lastIndex;

      const isClose = match[1] === "/";
      const id = Number(match[2]);

      if (!isClose) {
        const meta = tags?.get(id);
        if (!meta) continue;
        let el;
        if (meta.href) {
          el = document.createElement("a");
          el.href = meta.href;
          el.target = "_blank";
          el.rel = "noopener noreferrer";
        } else if (meta.code) {
          el = document.createElement("code");
        } else if (meta.mark) {
          el = document.createElement("mark");
        } else {
          el = document.createElement("span");
        }
        el.dataset.lyTag = String(id);
        if (meta.bold) el.style.setProperty("font-weight", "700", "important");
        if (meta.italic) el.style.setProperty("font-style", "italic", "important");
        if (meta.color) el.style.setProperty("color", meta.color, "important");
        if (meta.bg) el.style.setProperty("background-color", meta.bg, "important");
        stack[stack.length - 1].appendChild(el);
        stack.push(el);
      } else {
        // 向上找到匹配的开标签并弹出
        for (let i = stack.length - 1; i >= 1; i--) {
          if (stack[i].dataset?.lyTag === String(id)) {
            stack.length = i;
            break;
          }
        }
      }
    }

    if (lastIndex < safeText.length) {
      stack[stack.length - 1].appendChild(
        document.createTextNode(safeText.slice(lastIndex))
      );
    }
  }

  function collectBlocks(scope) {
    const all = Array.from(scope.querySelectorAll(BLOCK_SELECTOR));
    const result = [];
    for (const el of all) {
      if (result.length >= MAX_BLOCKS) break;
      if (el.closest(SKIP_SELECTOR)) continue;
      if (isHidden(el)) continue;

      const childBlock = Array.from(el.querySelectorAll(BLOCK_SELECTOR)).some(
        (child) => !child.closest(SKIP_SELECTOR) && isTranslatable(cleanText(child))
      );
      if (childBlock) continue;

      const plain = cleanText(el);
      if (!isTranslatable(plain)) continue;
      const { text, tags } = serializeBlock(el);
      result.push({ el, text: text || plain.slice(0, MAX_TEXT), plain, tags });
    }
    return result;
  }

  function insertMode(el) {
    return el.matches("li, td, th") ? "inside" : "after";
  }

  function isHeading(el) {
    return Boolean(el && el.matches && el.matches("h1, h2, h3, h4, h5, h6"));
  }

  function isNearViewport(el) {
    if (!el || !el.isConnected) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    const vh = window.innerHeight || document.documentElement.clientHeight || 800;
    return rect.bottom >= -VIEW_MARGIN && rect.top <= vh + VIEW_MARGIN;
  }

  function scan(requestedMode = "auto") {
    injectStyle();
    anchors.clear();
    nextId = 1;
    sessionActive = true;

    const sel = window.getSelection?.();
    const selText = sel && !sel.isCollapsed ? String(sel).trim() : "";

    if (requestedMode === "selection" || (requestedMode === "auto" && selText)) {
      if (!selText) {
        sessionActive = false;
        return { mode: "selection", items: [], total: 0, url: location.href, title: document.title };
      }
      const node = sel.anchorNode;
      const anchorEl =
        node && node.nodeType === 1 ? node : node?.parentElement || null;
      let target = anchorEl?.closest(BLOCK_SELECTOR) || null;
      if (target && target.closest("." + RESULT_CLASS)) target = null;
      if (!target) {
        target =
          anchorEl?.closest("div, section, article, main, body") ||
          document.body;
      }
      if (!target) {
        sessionActive = false;
        return { mode: "selection", items: [], total: 0 };
      }
      sessionMode = "selection";
      const id = nextId++;
      anchors.set(id, {
        el: target,
        text: selText.slice(0, MAX_TEXT),
        mode: insertMode(target),
        isHeading: isHeading(target),
        state: "translating",
      });
      return {
        mode: "selection",
        items: [{ id, text: selText.slice(0, MAX_TEXT) }],
        total: 1,
        url: location.href,
        title: document.title,
      };
    }

    sessionMode = "blocks";
    const scope = findScope();
    if (!scope) {
      sessionActive = false;
      return { mode: "blocks", items: [], total: 0, url: location.href, title: document.title };
    }
    const blocks = collectBlocks(scope);
    for (const { el, text, plain, tags } of blocks) {
      const id = nextId++;
      anchors.set(id, {
        el,
        text,
        plain,
        tags,
        mode: insertMode(el),
        isHeading: isHeading(el),
        headingLevel: isHeading(el) ? el.tagName.slice(1) : "",
        state: "new",
      });
    }
    if (anchors.size === 0) sessionActive = false;
    return {
      mode: "blocks",
      items: [],
      total: anchors.size,
      url: location.href,
      title: document.title,
    };
  }

  function poll() {
    const items = [];
    let done = 0;
    let error = 0;
    let remaining = 0;

    for (const [id, info] of [...anchors]) {
      if (!info.el || !info.el.isConnected) {
        anchors.delete(id);
        continue;
      }
      if (info.state === "done") {
        done++;
        continue;
      }
      if (info.state === "error") {
        error++;
        continue;
      }
      const visible = sessionMode === "selection" || isNearViewport(info.el);
      if (!visible) {
        remaining++;
        continue;
      }
      info.state = "translating";
      items.push({
        id,
        text: info.text,
        hasTags: Boolean(info.tags && info.tags.size > 0),
      });
      remaining++;
    }

    return {
      items,
      total: anchors.size,
      done,
      error,
      remaining,
      active: sessionActive,
    };
  }

  // ---------- 滚动唤醒后台 ----------

  function checkVisibleAndNotify() {
    if (!sessionActive || sessionMode !== "blocks") return;
    for (const info of anchors.values()) {
      if (info.state === "new" && isNearViewport(info.el)) {
        chrome.runtime.sendMessage({ type: "LY_RESUME_VISIBLE" }).catch(() => {});
        return;
      }
    }
  }

  function onViewportChange() {
    if (!sessionActive || sessionMode !== "blocks") return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(checkVisibleAndNotify, 200);
  }

  window.addEventListener("scroll", onViewportChange, { passive: true });
  window.addEventListener("resize", onViewportChange, { passive: true });

  // ---------- 译文节点插入与更新 ----------

  function findResult(id) {
    return document.querySelector(
      `.${RESULT_CLASS}[data-ai-translate-id="${id}"]`
    );
  }

  function normalizeForCompare(str) {
    return String(str || "")
      .replace(/<\/?t\d+>/gi, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function place(id) {
    const info = anchors.get(id);
    if (!info || !info.el || !info.el.isConnected) return null;
    let node = findResult(id);
    if (!node) {
      node = document.createElement("div");
      node.className = RESULT_CLASS + " notranslate";
      node.setAttribute("translate", "no");
      node.setAttribute("data-ai-translate-id", String(id));
      node.dataset.theme = isDarkPage() ? "dark" : "light";
      if (info.isHeading) {
        node.dataset.heading = "true";
        if (info.headingLevel) node.dataset.headingLevel = info.headingLevel;
      }
      if (info.mode === "inside") {
        info.el.appendChild(node);
      } else {
        info.el.insertAdjacentElement("afterend", node);
      }
    }
    node.dataset.state = "loading";
    node.textContent = "翻译中…";
    info.state = "translating";
    return node;
  }

  function update(id, text, state) {
    const info = anchors.get(id);
    let node = findResult(id);
    if (state === "remove") {
      if (node) node.remove();
      if (info && info.state !== "done") info.state = "new";
      return;
    }
    // 过滤无效同文译文（如 "Go" -> "Go"），不占多余空间
    if (
      state === "done" &&
      info?.plain &&
      normalizeForCompare(text) === normalizeForCompare(info.plain)
    ) {
      if (node) node.remove();
      info.state = "done";
      return;
    }
    if (!node) node = place(id);
    if (!node) return;
    node.dataset.state = state || "done";
    if (info?.tags && info.tags.size > 0 && state !== "error") {
      renderRichText(node, text, info.tags);
    } else {
      node.textContent = text;
    }
    if (info) {
      if (state === "error") info.state = "error";
      else if (state === "done") info.state = "done";
    }
  }

  function clear() {
    for (const node of document.querySelectorAll("." + RESULT_CLASS)) {
      node.remove();
    }
    anchors.clear();
    sessionActive = false;
    sessionMode = "blocks";
    removeToast();
  }

  function state() {
    let done = 0;
    let pending = 0;
    for (const info of anchors.values()) {
      if (info.state === "done") done++;
      else if (info.state !== "error") pending++;
    }
    return {
      active: sessionActive,
      mode: sessionMode,
      total: anchors.size,
      done,
      pending,
    };
  }

  // ---------- 消息监听 ----------

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg.type !== "string" || !msg.type.startsWith("AI_TRANSLATE_")) {
      return;
    }
    try {
      switch (msg.type) {
        case "AI_TRANSLATE_PING":
          sendResponse({ ok: true });
          break;
        case "AI_TRANSLATE_SCAN":
          sendResponse(scan(msg.mode || "auto"));
          break;
        case "AI_TRANSLATE_POLL":
          sendResponse(poll());
          break;
        case "AI_TRANSLATE_STATE":
          sendResponse(state());
          break;
        case "AI_TRANSLATE_PLACE":
          place(msg.id);
          sendResponse({ ok: true });
          break;
        case "AI_TRANSLATE_UPDATE":
          update(msg.id, msg.text ?? "", msg.state);
          sendResponse({ ok: true });
          break;
        case "AI_TRANSLATE_TOAST":
          showToast(msg.state, msg.text);
          sendResponse({ ok: true });
          break;
        case "AI_TRANSLATE_END":
          sessionActive = false;
          sendResponse({ ok: true });
          break;
        case "AI_TRANSLATE_CLEAR":
          clear();
          sendResponse({ ok: true });
          break;
        default:
          sendResponse({ ok: false });
      }
    } catch (err) {
      sendResponse({ error: err?.message || String(err) });
    }
  });
})();
