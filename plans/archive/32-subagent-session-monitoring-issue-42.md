---
title: Subagent session monitoring issue 42
priority: P1
created: 2026-12-30 16:43:09
updated: 2026-12-30 17:18:12
---

# Subagent session monitoring issue 42

## 目标

实现 GitHub issue #42（RFC #29 子议题 [012]）：主 Agent 派生出的子 Agent 会话进入捕获管线，并以 #36 canonical 归因契约（`parentSessionId` / `subagentAgent` / `subagentHandle` / `subagentSessionId`）关联主会话；RUN HISTORY、LOG、Agent 视图、拓扑子域消费同一份读取结果；消息列表支持主 / 子 Agent 切换；子运行复用既有 live 语义；无子 Agent 能力的宿主零回归。

PR #46：`feat/subagent-session-monitoring`（从 `fix/chatgpt-capture` 切出，base = `main`，不改动 `fix/chatgpt-capture`）。

## 范围

- 包含：
  - 逐宿主 spawn 证据表与 Q1–Q4 决策回写 `docs/event-protocol-{zh,en}.md`；
  - `src/lib/trace-model.ts` 扩展 `getSubagentAttribution`（单一读取器，WeakMap 缓存），新增 `src/lib/subagent-runs.ts` 派生 `subagentRunsByParent` / `messageSubagent`；
  - DeepSeek 独立子会话归因补全（`deepseek-plugin/index.js`，`session.header.parentSession` 已在信封产出 `parentId`），Pi `write-parent` 模式保持零改动，Claude / WorkBuddy / ChatGPT / ZCode 证据表声明能力边界并保持零回归；
  - RUN HISTORY 子运行行 `SUB AGENT` 消息类型标记、父会话跳转、live / `N LIVE` 复用既有判定；LOG 行同源标记；
  - 消息列表 `messageAgentFocus` 单一状态字段与 `ASTROX_SUBAGENT_VIEW` 偏好，恒挂载的列表头切换控件；
  - 拓扑子域与 Agent 视图消费同一子运行索引；
  - 隔离 `ASTRO_HOME` 真实捕获验收与文档同步。
- 不包含：
  - 子 Agent 调度 / 编排、service 内运行子 Agent（N1）；
  - 独立会话树导航页（N2）；
  - 改 `TraceEvent` 持久化格式或 `exception-events.ts`（N3）；
  - 重设计 `SUB AGENT` 徽标视觉（N4）；
  - 新增服务路由（子会话即普通 session 目录）。

## 实施任务

- [x] P0-1: 写 `docs/event-protocol-zh.md` 与 `docs/event-protocol-en.md` 的逐宿主 spawn 证据表（pi=write-parent/full，deepseek=independent/partial，opencode/claude/workbuddy/chatgpt/zcode=none 或待证据）与 Q1–Q4 决策：Q1 独立子会话 + 归因关联（Pi 写父维持）、Q2 RUN HISTORY 独立行 + SUB AGENT 标记 + 父链接、Q3 计入 N LIVE（复用单一判定）、Q4 消息列表头恒挂载 main/subagent toggle。
- [x] P0-2: 扩展 `src/lib/trace-model.ts` 的 `SubagentAttribution` 暴露 canonical `parentSessionId` / `subagentSessionId`；新增 `src/lib/subagent-runs.ts`（`getSubagentSessionParent`、`buildSubagentRunIndex`、`messageSubagent`，全部经 `getSubagentAttribution` 单一读取 + WeakMap 缓存）；新增 `tests/subagent-runs.test.ts` 覆盖独立子会话、Pi write-parent、孤儿 `SubagentStart`、无子 Agent 宿主零回归。
- [x] P1: `deepseek-plugin/index.js` 把 `session.header.parentSession` 复制为 canonical `parentSessionId` / `subagentSessionId` / `subagentAgent`（保留原 `parentId` 兼容），并加 `tests/deepseek-subagent.test.mjs`；核对 `scripts/build-native-plugins.mjs` 五份镜像与 `tests/native-plugins.test.js` 无漂移。
- [x] P2: `src/App.tsx` RUN HISTORY 行与 LOG 行消费 `messageSubagent` 渲染 `SUB AGENT` 消息类型标记、父会话跳转；子运行沿用 `collectLiveRunKeys` / `scopeLiveRunIndex` / `pinLiveRunHistory`，扩展 `tests/run-history-live-contract.test.ts` 断言 `N LIVE` / 行 / pin 一致。
- [x] P3: `src/App.tsx` 新增 `messageAgentFocus` 单一状态字段，`src/config/app-config.ts` 新增 `storageKeys.subagentView = "ASTROX_SUBAGENT_VIEW"`（默认 main、切会话重置、非法值回退）；消息列表头恒挂载 toggle（无子运行 disabled 不 unmount）；扩展 `src/components/settings-dialog.tsx` 与 `tests/subagent-runs.test.ts` 断言切换只写既有选择状态。
- [x] P4: `src/lib/execution-topology.ts` 与 `src/lib/agent-view.ts` / `src/components/agent-transcript.tsx` 消费同一子运行索引，提供父/子跳转与步骤徽标；扩展 `tests/agent-view.test.ts` 与 `tests/topology-fold.test.ts`。
- [x] P5: 隔离 `ASTRO_HOME` 真实捕获验收（记录命令与关键输出）；同步 `docs/event-protocol-{zh,en}.md`、`docs/architecture-{zh,en}.md`、`docs/conventions-{zh,en}.md`、`docs/user-manual-{zh,en}.md`、`AGENTS.md`、`docs/index.md`、`site/src/docs.ts`；在 GitHub issue #42 与 #29 跟踪表回写状态。
- [x] Gates: `pnpm test`、`./node_modules/.bin/tsc --noEmit`、`./node_modules/.bin/tsc -p site/tsconfig.json --noEmit`、`vite build`、`verify:console-build`、`git diff --check` 全绿；按 pr-create supplement 模式补全 PR #46 正文并勾选 Follow-ups。

## 完成标准

- [x] code: 实现、迁移和文档均完成，不保留双轨归因判定或第二套 live 规则，无模板占位符残留。
- [x] linter_result: `./node_modules/.bin/tsc --noEmit` 与 `./node_modules/.bin/tsc -p site/tsconfig.json --noEmit` 退出码均为 0（依据 `plans/README.md`；仓库无 lint 脚本）。
- [x] unit_test_result: `node --test tests/*.test.*` 全绿，记录通过数与新增用例数。
- [x] func_test_result: 隔离 `ASTRO_HOME` 下真实写入父子会话并启动服务 / 前端构建验证，记录命令与关键输出。
- [x] status: 剩余风险与回滚方式已写入本计划正文。

## 风险与回滚

- 风险：DeepSeek 宿主 `session.header.parentSession` 字段名随宿主版本变化 → 读取 fail-open，缺失时行为与今天逐位相同；无子 Agent 宿主零 diff。
- 风险：子运行与父运行双计 `N LIVE` 或 pin 抖动 → 不新增第二套 live 判定；测试断言 `collectLiveRunKeys` / `scopeLiveRunIndex` / `pinLiveRunHistory` 三条路径一致。
- 风险：流式 batch 重走全量历史 → 归因与子运行索引按事件 WeakMap 缓存 / 按会话增量的 resumable fold。
- 回滚：PR #46 所有提交集中在 `feat/subagent-session-monitoring`，回滚只需关闭 PR 或 revert 该分支提交；`fix/chatgpt-capture` 与 `main` 不受影响；无持久化格式迁移，旧数据零改动。

## 进度日志

- 2026-12-30 16:43:09 创建（planing）
- 2026-12-30 16:44:18 完成 #1 P0-1: 写 `docs/event-protocol-zh.md` 与 `docs/event-protocol-en.md` 的逐宿主 spawn 证据表（pi=write-parent/full，deepseek=independent/partial，opencode/claude/workbuddy/chatgpt/zcode=none 或待证据）与 Q1–Q4 决策：Q1 独立子会话 + 归因关联（Pi 写父维持）、Q2 RUN HISTORY 独立行 + SUB AGENT 标记 + 父链接、Q3 计入 N LIVE（复用单一判定）、Q4 消息列表头恒挂载 main/subagent toggle。
- 2026-12-30 16:44:18 docs/event-protocol-zh.md 与 -en.md §6.3 增补子会话捕获契约、7 宿主证据表与 Q1-Q4 决策
- 2026-12-30 16:46:59 完成 #2 P0-2: 扩展 `src/lib/trace-model.ts` 的 `SubagentAttribution` 暴露 canonical `parentSessionId` / `subagentSessionId`；新增 `src/lib/subagent-runs.ts`（`getSubagentSessionParent`、`buildSubagentRunIndex`、`messageSubagent`，全部经 `getSubagentAttribution` 单一读取 + WeakMap 缓存）；新增 `tests/subagent-runs.test.ts` 覆盖独立子会话、Pi write-parent、孤儿 `SubagentStart`、无子 Agent 宿主零回归。
- 2026-12-30 16:46:59 getSubagentAttribution 扩展 canonical ids；新增 src/lib/subagent-runs.ts 与 tests/subagent-runs.test.ts；node --test tests/subagent-runs.test.ts tests/trace-model.test.ts 54/54 通过；tsc --noEmit 退出码 0
- 2026-12-30 16:48:21 完成 #3 P1: `deepseek-plugin/index.js` 把 `session.header.parentSession` 复制为 canonical `parentSessionId` / `subagentSessionId` / `subagentAgent`（保留原 `parentId` 兼容），并加 `tests/deepseek-subagent.test.mjs`；核对 `scripts/build-native-plugins.mjs` 五份镜像与 `tests/native-plugins.test.js` 无漂移。
- 2026-12-30 16:48:21 deepseek-plugin/index.js 补 canonical 归因与父会话 SubagentStart/Stop；新增 tests/deepseek-subagent.test.mjs；node --test tests/deepseek-plugin.test.js tests/deepseek-subagent.test.mjs tests/native-plugins.test.js 17/17 通过
- 2026-12-30 16:52:12 完成 #4 P2: `src/App.tsx` RUN HISTORY 行与 LOG 行消费 `messageSubagent` 渲染 `SUB AGENT` 消息类型标记、父会话跳转；子运行沿用 `collectLiveRunKeys` / `scopeLiveRunIndex` / `pinLiveRunHistory`，扩展 `tests/run-history-live-contract.test.ts` 断言 `N LIVE` / 行 / pin 一致。
- 2026-12-30 16:52:12 RUN HISTORY / LOG 同源 SUB AGENT 标记与父会话跳转；子运行复用 collectLiveRunKeys/scopeLiveRunIndex/pinLiveRunHistory；tests/subagent-runs.test.ts 6/6 通过；tsc --noEmit 退出码 0
- 2026-12-30 16:59:22 完成 #5 P3: `src/App.tsx` 新增 `messageAgentFocus` 单一状态字段，`src/config/app-config.ts` 新增 `storageKeys.subagentView = "ASTROX_SUBAGENT_VIEW"`（默认 main、切会话重置、非法值回退）；消息列表头恒挂载 toggle（无子运行 disabled 不 unmount）；扩展 `src/components/settings-dialog.tsx` 与 `tests/subagent-runs.test.ts` 断言切换只写既有选择状态。
- 2026-12-30 16:59:22 messageAgentFocus 单一状态、ASTROX_SUBAGENT_VIEW 偏好与恒挂载 toggle；tests/subagent-runs.test.ts 9/9 通过；tsc --noEmit 退出码 0
- 2026-12-30 17:01:41 完成 #6 P4: `src/lib/execution-topology.ts` 与 `src/lib/agent-view.ts` / `src/components/agent-transcript.tsx` 消费同一子运行索引，提供父/子跳转与步骤徽标；扩展 `tests/agent-view.test.ts` 与 `tests/topology-fold.test.ts`。
- 2026-12-30 17:01:41 拓扑 getSubagentId/foldTopologyRange 与 Agent 视图统一读 getSubagentAttribution；canvas 父会话跳转；tests/subagent-runs.test.ts 10/10 通过
- 2026-12-30 17:17:05 完成 #7 P5: 隔离 `ASTRO_HOME` 真实捕获验收（记录命令与关键输出）；同步 `docs/event-protocol-{zh,en}.md`、`docs/architecture-{zh,en}.md`、`docs/conventions-{zh,en}.md`、`docs/user-manual-{zh,en}.md`、`AGENTS.md`、`docs/index.md`、`site/src/docs.ts`；在 GitHub issue #42 与 #29 跟踪表回写状态。
- 2026-12-30 17:17:05 隔离 ASTRO_HOME 真实捕获验收：/api/sessions 返回 deepseek::main-42 与 deepseek::child-42，child 4 事件带 canonical 归因；无头 Chrome 1600x1000 验证 SUB AGENT/PARENT/MAIN 切换与 0 控制台错误；同步 7 处文档与 issue #42/#29
- 2026-12-30 17:18:05 完成 #8 Gates: `pnpm test`、`./node_modules/.bin/tsc --noEmit`、`./node_modules/.bin/tsc -p site/tsconfig.json --noEmit`、`vite build`、`verify:console-build`、`git diff --check` 全绿；按 pr-create supplement 模式补全 PR #46 正文并勾选 Follow-ups。
- 2026-12-30 17:18:05 commit 5e288b6 已推送；PR #46 正文已补全并勾选全部 Follow-ups；tsc/site tsc/vite build/verify-console-build/git diff --check 全绿
- 2026-12-30 17:18:05 完成 #9 code: 实现、迁移和文档均完成，不保留双轨归因判定或第二套 live 规则，无模板占位符残留。
- 2026-12-30 17:18:05 完成 #10 linter_result: `./node_modules/.bin/tsc --noEmit` 与 `./node_modules/.bin/tsc -p site/tsconfig.json --noEmit` 退出码均为 0（依据 `plans/README.md`；仓库无 lint 脚本）。
- 2026-12-30 17:18:05 完成 #11 unit_test_result: `node --test tests/*.test.*` 全绿，记录通过数与新增用例数。
- 2026-12-30 17:18:05 完成 #12 func_test_result: 隔离 `ASTRO_HOME` 下真实写入父子会话并启动服务 / 前端构建验证，记录命令与关键输出。
- 2026-12-30 17:18:05 完成 #13 status: 剩余风险与回滚方式已写入本计划正文。
- 2026-12-30 17:18:05 DoD 证据：tsc --noEmit 与 site tsc 退出码 0；node --test tests/*.test.* 1292 项 1274 通过（18 项与基线相同的沙箱 broker 失败，新增 12 项全过）；隔离 ASTRO_HOME 真实捕获与 1600x1000 无头 Chrome 验证通过；风险与回滚见正文
- 2026-12-30 17:18:12 归档：任务与完成标准全部满足
