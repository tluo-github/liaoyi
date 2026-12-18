# 了义（Liaoyi）

> 直达文意，不做生硬逐字直译。

**了义**是一款轻量、开源的 Chrome 网页双语对照 AI 翻译扩展。无需常驻侧边栏，网页右键即译，支持本地 LM Studio、DeepSeek 及任意 OpenAI 兼容接口，专为技术文章与长文双语阅读打磨。

## 核心特性

- **不登录、不注册、不联网**：零账号体系、零遥测上报；搭配本地 LM Studio 可**完全断网离线翻译**，阅读隐私完全留在自己电脑里
- **右键即译，零界面干扰**：网页任意位置右键 →「**了义**」即可触发「翻译本页」「翻译选中内容」「停止翻译」「清除译文」「设置…」，告别占屏的右侧大边栏
- **沉浸式双语卡片**：不改动原文样式，译文以轻质感卡片 + 左侧青蓝渐变细线呈现在段落下方，自动适配浅色与深色网页
- **行内样式完整保留**：原文中的**加粗**、*斜体*、颜色高亮、可点击链接与 `行内代码` 在译文中同步保留；自动过滤 `Go` → `Go` 等无效同文译文
- **滚动懒翻译**：仅翻译当前视口内容，向下滚动自动唤醒后台流式续译，省 Token 且响应快
- **24 小时本地缓存**：按「目标语言 + Prompt + 原文」本地缓存（上限 600 段），刷新或重开页面秒级还原
- **术语保留 & 自定义 Prompt**：默认保留编程语言、框架、API、CLI、代码标识符等计算机术语不翻译；支持在弹窗内自由编辑 System Prompt（支持 `{{targetLang}}` 占位符）并一键恢复默认
- **多服务商独立配置**：内置本地 LM Studio、DeepSeek 官方（默认关闭思考以提速省费）、自定义 OpenAI 兼容接口，配置分开保存互不覆盖

## 安装

### 方式一：让 AI 帮你安装（推荐）

将下面这句话直接发给你的 AI 助手（Antigravity / Claude Code / Cursor / Codex 等）：

```text
请帮我安装 Chrome 扩展「了义」：从 https://github.com/tluo-github/liaoyi/releases 下载最新的 liaoyi-*.zip 安装包，解压到我本机固定目录（例如 ~/Extensions/liaoyi），然后打开 Chrome 的 chrome://extensions 引导我启用开发者模式并加载该目录。
```

### 方式二：手动安装

1. 前往 [Releases](https://github.com/tluo-github/liaoyi/releases) 下载最新的 `liaoyi-v*.zip` 并解压（或执行 `git clone https://github.com/tluo-github/liaoyi.git`）
2. Chrome 地址栏打开 `chrome://extensions`，开启右上角「**开发者模式**」
3. 点击「**加载已解压的扩展程序**」，选择解压后的文件夹即可

## 使用与配置

1. 点击浏览器工具栏「**了义**」图标打开轻量设置弹窗：
   - 选择目标语言（内置 11 种语言，支持自定义）
   - 展开「**API 设置**」选择服务商并配置接口地址 / API Key / 模型：
     | 服务商 | 默认接口地址 | 说明 |
     |---|---|---|
     | 本地 LM Studio（默认） | `http://localhost:1234/v1` | API Key 留空即可，自动拉取本地已加载模型 |
     | DeepSeek 官方 | `https://api.deepseek.com/v1` | 填入 API Key；默认关闭思考以提速省费 |
     | 自定义（OpenAI 兼容） | 自填 | 支持通义千问、智谱、OpenRouter、Ollama 等 |
   - 可选：展开「**翻译提示词（Prompt）**」按需微调翻译风格
2. 打开任意外文网页，**右键 → 了义 → 翻译本页**（或先选中文字后右键 → **翻译选中内容**）
3. 页面右下角会浮现轻量状态胶囊，支持随时停止或一键清除译文

### 本地 LM Studio 小模型推荐

在 Apple Silicon Mac 上优先选用 **MLX（4-bit / 6-bit）** 量化版本：

- **极速轻量**：`HY-MT1.5-1.8B`（约 1.2GB，专用翻译模型，原生优化术语与标签保留）
- **综合均衡**：`HY-MT1.5-7B` 或 `Qwen3.5-4B` / `Qwen2.5-7B-Instruct`（约 2.5–4.5GB，技术中文表达自然、Prompt 遵循度高）
- **高配进阶**：`Qwen4-35B-A3B`（MoE 架构仅激活 3B，大内存机器速度接近小模型、译文质量极佳）

## 目录结构

```text
├── manifest.json          # MV3 扩展清单（右键菜单 + 轻量弹窗）
├── config.js              # 共享配置与默认技术翻译 Prompt
├── background.js          # 后台翻译引擎（流式请求、事件驱动续译、24h 本地缓存）
├── content.js             # 页面双语注入、行内样式安全还原、滚动唤醒与状态胶囊
├── popup.html / .css / .js # 轻量设置弹窗
├── icons/                 # 16 / 32 / 48 / 128 扩展图标
└── tools/make_icons.swift # 图标生成脚本（macOS）
```

## 开源协议

基于 [MIT License](./LICENSE) 开源。
