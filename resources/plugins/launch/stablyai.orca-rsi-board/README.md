# RSI / Serving 调优看板插件（Orca Plugin）

用于多 Bot 性能调优团队的 Orca 动态看板插件，包含右侧栏摘要面板、宽屏实验看板编辑器（`*.serving-board.json` / `*.rsi-board.json`）、实验卡表单编辑器（`experiment.yaml` / `*.serving-experiment.yaml`）和状态栏指示器。

## 核心能力

- **实验账本只读展示**：监听本地物化快照文件，按统一时间轴绘制主指标趋势曲线、多泳道时间线和主线配置演化树（含跨版本重测记录），并提供提案决策对比抽屉与本地 Markdown/JSON 导出。
- **实验卡无损编辑**：支持 Serving 与非 Serving 场景包（如 `operator` 算子优化）的表单编辑与 YAML 源码编辑，保存时完整保留 `knowledge`、`tracks`、`shapes` 等嵌套字段。
- **服务器 NPU 队列只读查看（SSH）**：
  - 仅在用户查看看板队列区域或点击刷新时触发，通过非交互式 `ssh -o BatchMode=yes -o ConnectTimeout=5 <target>` 执行只读查询（`qrun-next devices` 与 `qrun-next list`），绝不提示输入密码，也不提交、修改或取消任何作业。
  - 目标解析优先级：`npuSshTarget` 插件设置 > 看板请求参数 > 账本快照 `envServer.sshTarget` > `envs/<env>/env.yaml`。未配置目标时不发起任何 SSH 连接。
  - 支持多服务器独立缓存与并发隔离；用户停止操作超过 10 分钟后自动停止后台轮询；输出格式无法识别时明确报错，不会误报空闲。
- **本地纯 SVG 渲染**：看板图表全部采用纯本地 SVG 渲染，不向外部网站发起 HTTP 请求，不使用 `eval`。

## 宿主与单源维护说明

本目录（`resources/plugins/launch/stablyai.orca-rsi-board/`）是 RSI 调优看板插件的**唯一源码维护位置**，随 Orca Fork 内置发布：

- **Orca Fork（Host API 1.11+）**：声明 `settings:own` 与 `bot-groups:read` 能力，完整支持从提案与时间线直接跳转对应群聊消息；若在无 `botGroups` 能力的宿环境中运行，也会自动探测能力并优雅降级。
- **修改源码后的校验与哈希更新**：

```bash
# 1. 更新 bundled-plugins.json 中的 contentHash
node config/scripts/plugin-build/update-bundled-rsi-board-hash.mjs

# 2. 运行内置安装检查与全部插件单元测试（tests/rsi-board-plugin/）
pnpm test src/main/plugins/bootstrap/plugin-bundled-rsi-board.test.ts --maxWorkers=2

# 3. 运行覆盖 tests/ 的类型检查
node config/scripts/typecheck/e2e-admission/run-e2e-typecheck.mjs
```
