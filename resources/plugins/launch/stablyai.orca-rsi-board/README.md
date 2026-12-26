# serving-board (Orca Plugin)

Serving 调优多 Bot 团队的 Orca 动态看板插件。

- P0 阶段：最小空壳，包含 `trusted-worker`（监听 `*.serving-board.json`）、右侧栏 HTML 面板（`sidebar`）、`*.serving-board.json` 自定义编辑器（`board-editor`）和状态栏项（`status`）。
- 零外部网络请求，零 `eval`。
