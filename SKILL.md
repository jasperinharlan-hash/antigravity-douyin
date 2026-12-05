---
name: antigravity-douyin
description: "Watch and browse Douyin (抖音网页版) videos, search content, read and scroll comment sections, post user-directed comments, visually observe video storyboards/frames, transcribe audio, and take notes using a dedicated isolated Microsoft Edge browser. Dual-optimized for Antigravity and Codex without DSH. Use when the user asks to open Douyin, watch or browse Douyin videos, read or browse comments, post a comment, search videos, inspect video frames/storyboards, or transcribe Douyin audio."
---

# Antigravity & Codex Douyin Agent (`antigravity-douyin`)

本技能基于 [`LockyBee/dsh-douyin-agent`](https://github.com/LockyBee/dsh-douyin-agent) 的 Playwright + Edge 引擎深度适配，彻底剥离了 DSH（大肥鱼）宿主依赖，并针对 **Antigravity** 与 **OpenAI Codex** 的多模态交互工作流做了专项优化：

- **看视频 + 刷推荐流（`watch` / `next` / `observe`）**：支持直接打开抖音推荐流连续刷片、切视频、播控与带格编号分镜拼图采样（省 65%+ 视觉 Token）。
- **刷评论区 + 发评论（`comments` / `comment`）**：支持自动展开当前视频评论区、滚动加载更多评论读取热评，并在用户明确指令下发表单条评论（底层复用上游 `CommentBrowser` 身份与作品核对机制）。
- **跨进程无状态放大（`zoom`）**：后续随时在独立命令行中调 `zoom <sampleId> <cell>` 读取指定格原图。
- **不打断播放**：已关闭 CLI 退出时的 `pauseForLimits()` 强制暂停，保证 `play` → `observe` → `listen` → `comments` 连续流畅。
- **离线 Whisper 听音识字（`listen`）**：直接复用本机缓存的 Whisper 模型（`small`/`base`/`tiny`）与 `ffmpeg` 转写当前视频对白，零额外联网模型下载。

---

## ⚙️ 工具位置与隔离路径

假设技能安装目录为 `<SKILL_DIR>`（默认 `$HOME/.gemini/config/skills/antigravity-douyin` 或 `$HOME/.codex/skills/antigravity-douyin`）：

- **主脚本**：`<SKILL_DIR>/scripts/douyin_ag.mjs`
- **离线语音脚本**：`<SKILL_DIR>/scripts/transcribe_whisper.py`
- **底层引擎**：自动查找 `DOUYIN_UPSTREAM_ROOT`、`./vendor/dsh-douyin-agent` 或 `$HOME/Developer/dsh-douyin-agent`
- **独立状态目录**：`<SKILL_DIR>/state/`（所有截图帧、分镜与 `notes.md` 均在此隔离目录内，自动保留最近 30 组分镜与 60 张截图）

---

## 🚀 核心命令速查

统一调用方式（可选全局参数：`--out <file>` 将 UTF-8 JSON 同时落盘，避免终端截断；`--model <small|base|tiny>` 指定 Whisper 模型）：

```powershell
# PowerShell 建议先设 UTF-8，防止中文输出乱码
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$CLI = "$HOME\.gemini\config\skills\antigravity-douyin\scripts\douyin_ag.mjs"

# 1. 环境体检与打开专用 Edge（不弹窗自检）
node $CLI doctor
node $CLI open
node $CLI status

# 2. 刷视频、搜索、选片与播控
node $CLI watch 3 3
node $CLI search "AI短剧 爆款分镜"
node $CLI video 0
node $CLI video "https://www.douyin.com/video/7000000000000000000"
node $CLI next
node $CLI previous
node $CLI play
node $CLI pause

# 3. 刷评论区 & 发表评论
node $CLI comments 20
node $CLI comments 30 --scroll 3
node $CLI comment "这个转场节奏太丝滑了！"

# 4. 多模态视觉采样（分镜拼图 + 跨进程放大 + 截图）
node $CLI observe 3
node $CLI zoom <sampleId> 2
node $CLI screenshot

# 5. 离线语音转写 & 本地笔记 & 清理缓存
node $CLI listen 6
node $CLI note-save "选题笔记..."
node $CLI note-list "关键词"
node $CLI clean-cache
```

---

## 🧠 Antigravity 与 Codex 双平台视觉协同指南

1. **优先看分镜拼图，必要时再放大**：
   - 执行 `observe 3` 后，JSON 会返回 `storyboardPath`（单张带格编号分镜图）、`storyboardSummary` 和 `storyboardSampleId`。
   - **在 Antigravity 中**：直接调用 `read_file` 读取 `storyboardPath`。
   - **在 Codex 中**：直接调用 `view_image` 查看 `storyboardPath`。
   - 若某格小字看不清，再调用 `zoom <sampleId> <cell>` 获取该格原图路径，用 `read_file` / `view_image` 精读。
2. **听懂口播台词**：
   - 如需分析口播文案或钩子金句，直接运行 `listen 6`（或 `listen 10`）获取带时间戳的本地 Whisper 转写文本。
3. **PowerShell 中文防乱码（Codex / Antigravity 通用）**：
   - Windows 终端在运行 `search`、`status`、`listen` 前先加 `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8`，或直接附加 `--out state/last.json` 落盘后再读取文件。

---

## 📌 使用要点

- 仅基于 `status`、实拍 `storyboardPath`/`frame` 图片、`comments` 实读结果以及 `listen` 转写结果描述视频与评论内容，未采样到的部分明确说明未观察。
