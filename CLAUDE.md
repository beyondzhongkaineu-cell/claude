# CLAUDE.md — Claude 专用补充

<!-- HANDOFF-PROTOCOL:START v2.6 -->
## 项目记忆与无缝交接规范（Claude 补充）

- 共享规则以 AGENTS.md 为准；本文件只写 Claude 专用的补充。
- 接手顺序：AGENTS.md → CLAUDE.md → PROJECT_MEMORY.md → `项目进展报告/` 最新一份 → `对话记录/`（若本地有）。读完用 3–5 句话复述“终极目标 / 当前阶段 / 下一步”，用户确认后再动手。
- Claude Code 已装全局钩子自动保存对话记录时（文件名带 `_CC`），不再手写同一会话的记录，只在 `00_索引.md` 补“一句话结论”；云端会话、网页版没有钩子，需手写并在会话结束前交给用户。
- 每次有实质进展：更新 PROJECT_MEMORY.md；阶段结束：出一份 `项目进展报告_YYYYMMDD.md/.html`。
<!-- HANDOFF-PROTOCOL:END -->

## Claude 工作提示

- 云端会话里没有 GPU：无头 Chromium 用 SwiftShader 软件渲染，截图可信但帧率不可信；性能问题以用户真机反馈为准。
- 发布为 Artifact 时用 `dist/artifact.html`（不含 html/head/body 外壳）并附带 `audio/bgm.mp3`；独立文件用 `dist/index.html`。
- 托管页面会在根元素上写 `data-theme`（明/暗），本项目的色系属性因此叫 `data-palette`，不要改回 `data-theme`。
- 本仓库现有两件作品：根目录的 Lumora Filaments，和 `last-invention/`（AI 未来演示）。后者发布在线预览用 `last-invention/dist/artifact.html`，同一 URL：https://claude.ai/artifact/DDapwuThfXG33jPyXVAmpm 。
- 演示页截图测试：无头浏览器帧率极低，转场来不及完成；在控制台调用 `window.__ff(秒)` 把粒子模拟快进后再截图。
