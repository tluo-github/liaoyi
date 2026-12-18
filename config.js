// 了义 — 共享配置与默认提示词

export const DEFAULT_PROMPT = `你是一名专业技术翻译。请将用户提供的原文翻译成{{targetLang}}。
要求：
1. 只输出译文，不要任何解释、前言或后记；
2. 保留原文段落结构；
3. 计算机术语、编程语言、框架与库名、API、命令行、代码标识符、专有名词及链接保持英文原样不翻译（如 Zig、Rust、Go、C、API、CLI、DOM、Linux、Docker、HTTP、JSON 等）；
4. 译文自然流畅，符合目标语言的技术写作习惯。`;

export const PROVIDER_PRESETS = {
  local: {
    label: "本地 LM Studio",
    defaultBase: "http://localhost:1234/v1",
    keyPlaceholder: "可选，本地模型通常不用填",
    fallbackModels: [],
    needsKey: false,
    hint: "默认使用本机 LM Studio（http://localhost:1234/v1）。也可切换到 DeepSeek 或其他 OpenAI 兼容接口。",
  },
  deepseek: {
    label: "DeepSeek 官方",
    defaultBase: "https://api.deepseek.com/v1",
    keyPlaceholder: "sk-...",
    fallbackModels: ["deepseek-flash", "deepseek-v4-pro"],
    needsKey: true,
    hint: "DeepSeek 官方接口。翻译时默认关闭思考以加快速度、节省费用。",
  },
  custom: {
    label: "自定义（OpenAI 兼容）",
    defaultBase: "",
    keyPlaceholder: "sk-...",
    fallbackModels: [],
    needsKey: false,
    hint: "任意 OpenAI 兼容接口（通义千问、智谱、OpenRouter、Ollama 等），填入接口地址和 Key 后刷新模型列表。",
  },
};

export const DEFAULTS = {
  provider: "local",
  providers: {
    local: { apiBase: "http://localhost:1234/v1", apiKey: "", model: "" },
    deepseek: {
      apiBase: "https://api.deepseek.com/v1",
      apiKey: "",
      model: "deepseek-flash",
    },
    custom: { apiBase: "", apiKey: "", model: "" },
  },
  disableThinking: true,
  targetLang: "简体中文",
  customLang: "",
  sourceLang: "自动检测",
  customPrompt: "",
};

export function cloneDefaults() {
  return {
    ...DEFAULTS,
    providers: {
      local: { ...DEFAULTS.providers.local },
      deepseek: { ...DEFAULTS.providers.deepseek },
      custom: { ...DEFAULTS.providers.custom },
    },
  };
}

export function normalizeProviders(raw) {
  const out = {};
  for (const key of Object.keys(DEFAULTS.providers)) {
    const base = DEFAULTS.providers[key];
    const src = raw && typeof raw[key] === "object" && raw[key] ? raw[key] : {};
    out[key] = {
      apiBase: typeof src.apiBase === "string" ? src.apiBase : base.apiBase,
      apiKey: typeof src.apiKey === "string" ? src.apiKey : base.apiKey,
      model: typeof src.model === "string" ? src.model : base.model,
    };
  }
  return out;
}

export async function readSettings() {
  const stored = await chrome.storage.local.get(null);
  const settings = cloneDefaults();

  if (stored.providers && typeof stored.providers === "object") {
    settings.providers = normalizeProviders(stored.providers);
    settings.provider =
      typeof stored.provider === "string" && PROVIDER_PRESETS[stored.provider]
        ? stored.provider
        : "local";
  } else {
    // 兼容旧版扁平配置
    const oldBase = typeof stored.apiBase === "string" ? stored.apiBase.trim() : "";
    if (oldBase) {
      const target = oldBase.includes("deepseek") ? "deepseek" : "local";
      settings.providers[target].apiBase = oldBase;
      if (stored.apiKey) settings.providers[target].apiKey = stored.apiKey;
      if (stored.model) settings.providers[target].model = stored.model;
      if (target === "deepseek") settings.provider = "deepseek";
    }
  }

  if (typeof stored.disableThinking === "boolean") {
    settings.disableThinking = stored.disableThinking;
  }
  if (stored.targetLang) settings.targetLang = stored.targetLang;
  if (typeof stored.customLang === "string") settings.customLang = stored.customLang;
  if (typeof stored.customPrompt === "string") settings.customPrompt = stored.customPrompt;

  return settings;
}

export function buildSystemPrompt(settings, targetLang) {
  const tpl = (settings.customPrompt || "").trim() || DEFAULT_PROMPT;
  if (tpl.includes("{{targetLang}}")) {
    return tpl.replaceAll("{{targetLang}}", targetLang);
  }
  return `${tpl}\n\n目标语言：${targetLang}`;
}
