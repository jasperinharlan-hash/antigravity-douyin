# Third-Party Notices & Upstream Attributions

`antigravity-douyin` is a decoupled Agent Skill adapter built on top of open-source browser & media components:

1. **[LockyBee/dsh-douyin-agent](https://github.com/LockyBee/dsh-douyin-agent)** — MIT License (`Copyright (c) 2026 LockyBee and contributors`). Provides the underlying Playwright browser controller, Douyin page state reader, storyboard frame builder, and audio capture modules (cloned at setup time via `scripts/setup.mjs`).
2. **[SAOS-3624/dsh-video-storyboard](https://github.com/SAOS-3624/dsh-video-storyboard)** — MIT License. Numbered storyboard contact-sheet composition consumed via upstream `video-storyboard.mjs`.
3. **jpeg-js** — BSD-3-Clause (with Apache-2.0 decoder notice / Adobe BSD encoder notice), bundled inside upstream `storyboard/vendor/jpeg-js/`.
4. **Microsoft Playwright (`playwright-core`)** — Apache-2.0 License, installed at setup time (`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`) to drive local Microsoft Edge via CDP.
5. **OpenAI Whisper** — MIT License (used optionally offline when `whisper` is installed in the user's Python environment).
