# Antigravity & Codex Douyin Agent (`antigravity-douyin`)

> **将 [`LockyBee/dsh-douyin-agent`](https://github.com/LockyBee/dsh-douyin-agent) 彻底去 DSH 化，重构为原生适配 Google Antigravity 与 OpenAI Codex 的抖音网页版多模态看视频 & 刷评论 Skill。**

无需 DSH（大肥鱼）客户端、无需额外购买多模态 API Key，直接复用 **Antigravity / Codex 自身的多模态看图能力** 与本地专用 Microsoft Edge 浏览器，实现抖音推荐流连看、站内搜索、刷评论区与单条评论互动、分镜拼图采样（省 65%+ 视觉 Token）、跨进程原图放大与离线 Whisper 听音转写。

---

## ✨ 相比原版 DSH 插件的核心改造与优化

| 维度 | 原版 `dsh-douyin-agent` | 本适配版 `antigravity-douyin` |
| :--- | :--- | :--- |
| **运行宿主** | 强依赖 DSH Desktop (Cordis 插件) 或独立桌面版 | **零宿主依赖**，标准 `SKILL.md` + `agents/openai.yaml`，原生接入 **Antigravity & Codex** |
| **状态与路径隔离** | 读写 `~/.dsh/douyin-browser` 与 QQ 记忆库 | 全部状态、专用 Edge 资料、截图帧与 `notes.md` **严格隔离在 `./state/` 内** |
| **CLI 播控连续性** | 每次 CLI `close()` 会触发 `pauseForLimits()` 强行暂停视频 | **已禁用退出强制暂停**，`play` → `observe` → `listen` 跨命令流畅接力 |
| **视觉采样 & 放大** | `StoryboardFrameStore` 仅存单进程内存，CLI 退出后 `zoom` 必失效 | `observe` **直出带格编号分镜拼图**，并落盘 `manifest.json` 实现**跨进程 `zoom`** |
| **音频转写 (`listen`)** | 媒体适配默认路径找不到本地 Whisper 包 | 独立 `transcribe_whisper.py`，自动对接本机 `ffmpeg` 与已缓存的 Whisper 模型离线转写 |
| **功能覆盖** | 含自动刷片、评论、私信分享、QQ 桥接 | **支持推荐流连看视频（`watch`）、展开滚动刷评论区（`comments`）、发表评论（`comment`）、分镜采样与离线听写** |

---

## 🏗️ 架构工作流

```mermaid
flowchart LR
    U["用户 / Antigravity / Codex"] -->|"自然语言或命令行"| CLI["scripts/douyin_ag.mjs"]
    CLI -->|"CDP (无强杀/退出不暂停)"| EDGE["专用 Microsoft Edge (隔离 Profile)"]
    CLI -->|"observe [秒]"| SB["分镜拼图 storyboard.jpg + state/storyboards/<id>/"]
    SB -->|"read_file / view_image (省 65%+ Token)"| U
    U -->|"zoom <sampleId> <cell>"| CELL["读取单格高清原图 cell-N.jpg"]
    CLI -->|"listen [秒]"| WH["scripts/transcribe_whisper.py (离线 Whisper + ffmpeg)"]
    WH -->|"带时间戳 JSON 台词"| U
```

---

## 🛠️ 环境要求与一键安装

### 前置依赖
* **Node.js** `>= 22.13.0`
* **Microsoft Edge**（Windows 系统自带）
* **可选（用于 `listen` 离线台词转写）**：`ffmpeg` + Python 3（已安装 `openai-whisper` 与本地 `.pt` 模型缓存）

### 两步快速安装

```bash
# 1. 克隆本仓库
git clone https://github.com/jasperinharlan-hash/antigravity-douyin.git
cd antigravity-douyin

# 2. 自动拉取上游浏览器引擎、安装 playwright-core（跳过浏览器重复下载）并挂载到 Antigravity / Codex
node scripts/setup.mjs --link-agents
```

> 安装脚本会自动探测或克隆 `LockyBee/dsh-douyin-agent` 到 `./vendor/dsh-douyin-agent`（也可通过环境变量 `DOUYIN_UPSTREAM_ROOT` 指定已有路径），并在最后自动运行 `doctor` 体检。

---

## 🚀 核心命令一览

```powershell
# PowerShell 建议设置 UTF-8 避免中文输出乱码；或任意命令附加 --out result.json 落盘
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# 环境与引擎体检（不启动浏览器）
node scripts/douyin_ag.mjs doctor

# 打开专用 Edge 并等待手动扫码登录 / 过验证码
node scripts/douyin_ag.mjs open
node scripts/douyin_ag.mjs status

# 刷视频、搜索与播控
node scripts/douyin_ag.mjs watch 3 3
node scripts/douyin_ag.mjs search "AI短剧 爆款分镜"
node scripts/douyin_ag.mjs video 0
node scripts/douyin_ag.mjs video "https://www.douyin.com/video/7000000000000000000"
node scripts/douyin_ag.mjs next | previous | play | pause

# 刷评论区 & 发表单条评论
node scripts/douyin_ag.mjs comments 20
node scripts/douyin_ag.mjs comments 30 --scroll 3
node scripts/douyin_ag.mjs comment "这个转场太帅了！"

# 多模态视觉采样（分镜拼图 + 跨进程放大 + 截图）
node scripts/douyin_ag.mjs observe 3
node scripts/douyin_ag.mjs zoom <sampleId> <cell> [videoId]
node scripts/douyin_ag.mjs screenshot

# 离线音频转写 & 本地调研笔记 & 清理缓存
node scripts/douyin_ag.mjs listen 6
node scripts/douyin_ag.mjs note-save "选题拆解：3秒黄金钩子..."
node scripts/douyin_ag.mjs note-list "钩子"
node scripts/douyin_ag.mjs clean-cache
```

---

## 💡 在 Antigravity / Codex 中怎么用？

1. **首次登录**：对 Agent 说 *“用 `antigravity-douyin` 打开抖音”*，在弹出的专用 Edge 窗口里手动完成一次扫码登录（登录态自动保存在本地隔离目录）。
2. **刷视频 & 看评论区**：
   > *“用 `$antigravity-douyin` 在推荐流连刷 3 条视频看看最近热点，遇到有意思的帮我展开评论区滚两页看看热评，再帮我发一条评论。”*
3. **搜片看画面拆结构**：
   > *“用 `$antigravity-douyin` 在抖音搜索‘漫剧 爆款’，点开第 1 条运行 `observe 3` 看分镜拼图，再用 `listen 8` 听一下前 8 秒口播文案，帮我拆解它的开头钩子和分镜节奏。”*

---

## 🙏 致谢与许可

本项目原创适配代码采用 [MIT License](./LICENSE) 开源，核心上游依赖与版权说明详见 [NOTICE.md](./NOTICE.md)：
* 上游浏览器与分镜底座：[LockyBee/dsh-douyin-agent](https://github.com/LockyBee/dsh-douyin-agent)（MIT）
* 分镜网格排版：[SAOS-3624/dsh-video-storyboard](https://github.com/SAOS-3624/dsh-video-storyboard)（MIT）
