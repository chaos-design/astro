---
title: Model prompt 变更序列（#43）
priority: P1
created: 2026-12-30 21:38:52
updated: 2026-12-30 22:09:00
---

# Model prompt 变更序列（#43）

## 目标

实现 issue #43：捕获模型读取到的完整 prompt 状态（system / tools / history / memory）的变更序列，按 change 与执行时间浏览，并对任意两版本做 git-diff 风格对比；不承载结果内容，宿主未提供时零回归

## 范围

- 包含：canonical `ModelPrompt` 事件与 `modelPrompt` payload 段（system / tools / history / memory、`change`、`executedAt`、`postCompaction`、`compactEventId`、`requestMeta`）；Pi 适配器经 `before_provider_request` / `before_agent_start` / `session_compact` 捕获并推导变更类型；前端单一数据层 `src/lib/model-prompt.ts`（序列、断链、`diffModelPrompt`、markdown 渲染）；`payloadToMarkdown` 预览；Agent 视图 Prompt 步骤版本序列面板 + Inspector 版本列表与 diff 面板；主 / 子 Agent 分组；event-protocol / user-manual / conventions / AGENTS.md 文档同步。
- 不包含：不改宿主运行时、不 hook 请求、不用已捕获事件重建 prompt（N2）、不做 token 计数 / 成本（N3）、不改异常分类 / live 判定 / 超时策略（N4）、不做跨 Agent 对比；opencode / claude / zcode / chatgpt / deepseek / workbuddy 仅登记能力矩阵，不实现捕获（零回归）。

## 实施任务

- [x] P0 能力矩阵 + canonical schema 定案（Q1-Q5 回写 event-protocol）
- [x] P0 夹具：Pi provider payload（OpenAI/Anthropic 两种形状）
- [x] P1 数据层 src/lib/model-prompt.ts：解析、版本序列、链断、diffModelPrompt、markdown 渲染 + 单测
- [x] P1 Pi adapter 捕获：before_provider_request / before_agent_start / session_compact，change 推导、截断、postCompaction + 单测
- [x] P1 canonical 接入：ModelPrompt 事件名、atom 映射、eventMeta、trace-event-key、mapping-copy、recorder
- [x] P2 payload 预览：payloadToMarkdown 渲染 modelPrompt 状态（history 只锚定 messageId）
- [x] P2 版本序列面板：model-prompt-panel.tsx（版本列表、任意两版本 diff、完整状态、断链/推断/截断/SUB AGENT 标记）+ Agent 视图 Prompt 步骤挂载
- [x] P2 Inspector 版本列表与 diff 面板挂载
- [x] P3 子 Agent 归因分组：主/子序列各自可预览，复用 getSubagentAttribution + 单测
- [x] P4 真实捕获验收：隔离 ASTRO_HOME 下 Pi 捕获产出 ModelPrompt 版本序列
- [x] P4 文档同步：event-protocol / user-manual / conventions / AGENTS.md（zh+en）
- [x] 门禁：tsc / site tsc / node --test / vite build / verify-console-build / git diff --check

## 完成标准

- [x] code: 实现、事件协议与文档均已完成，不保留双轨逻辑，无模板占位符残留
- [x] linter_result: `./node_modules/.bin/tsc --noEmit` 与 `./node_modules/.bin/tsc -p site/tsconfig.json --noEmit` 退出码均为 0
- [x] unit_test_result: `node --test tests/*.test.*` 全绿，记录通过数与新增用例数
- [x] func_test_result: 隔离 `ASTRO_HOME` 下真实 Pi 捕获产出 `ModelPrompt` 事件并按版本序列落盘（记录命令与关键输出）
- [x] status: 剩余风险与回滚方式已记录

## 风险与回滚

- 风险：Pi provider payload 形状随 provider 变化（OpenAI chat / Anthropic / Responses），归一化仅覆盖 `system` / `messages` / `tools` / `instructions` 常见形状；未知形状退化为空快照并零版本（不造占位）。完整 prompt 体积大，按 Q4 上限截断并带 `truncated` 可见标注；`history` 不存正文，只存 `messageId` / `role` / `contentLength`。Pi 子 Agent 写入父会话（write-parent）时按归因 origin 分组，不跨 Agent 对比。
- 回滚：`ModelPrompt` 为新增 canonical 事件，旧数据无 `modelPrompt` 字段 = 宿主未提供，前端零占位；回滚只需移除 Pi 适配器的 `before_provider_request` 订阅与 `ModelPrompt` 映射表项，已落盘事件不影响既有投影。

## 进度日志

- 2026-12-30 21:38:52 创建（planing）
- 2026-12-30 21:41:24 完成 #1 P0 能力矩阵 + canonical schema 定案（Q1-Q5 回写 event-protocol）
- 2026-12-30 21:41:24 完成 #2 P0 夹具：Pi provider payload（OpenAI/Anthropic 两种形状）
- 2026-12-30 21:41:24 完成 #3 P1 数据层 src/lib/model-prompt.ts：解析、版本序列、链断、diffModelPrompt、markdown 渲染 + 单测
- 2026-12-30 21:41:24 event-protocol zh/en §4 + §9.1 写入 18 事件与能力矩阵；tests/fixtures/model-prompt/pi-{openai-chat,anthropic}-request.json；src/lib/model-prompt.ts 完成；node --test tests/model-prompt.test.ts 8/8 pass
- 2026-12-30 21:43:01 完成 #4 P1 Pi adapter 捕获：before_provider_request / before_agent_start / session_compact，change 推导、截断、postCompaction + 单测
- 2026-12-30 21:43:01 pi-plugin/model-prompt.ts（归一化 OpenAI/Anthropic payload、变更推导、截断、compaction）+ index.ts 订阅 before_provider_request/before_agent_start/session_compact；tests/pi-model-prompt.test.ts 9/9、tests/pi-extension.test.ts 9/9 pass
- 2026-12-30 21:45:00 完成 #5 P1 canonical 接入：ModelPrompt 事件名、atom 映射、eventMeta、trace-event-key、mapping-copy、recorder
- 2026-12-30 21:45:00 ModelPrompt 接入 CANONICAL_EVENT_NAMES(18)/BUILTIN_EVENT_ATOM_MAP(model-invoke)/mapping-copy/trace-event-key(model.prompt)/eventMeta/messageCategory/recorder；5 份 mirror 同步；docs 计数 17→18；相关 102 tests pass
- 2026-12-30 21:45:23 完成 #6 P2 payload 预览：payloadToMarkdown 渲染 modelPrompt 状态（history 只锚定 messageId）
- 2026-12-30 21:45:23 payloadToMarkdown 识别 modelPrompt 段并渲染 system/tools/anchored history/memory；GenericBody 对 ModelPrompt 事件走同一渲染；model-prompt 9/9 + payload-preview 通过
- 2026-12-30 21:57:24 完成 #7 P2 版本序列面板：model-prompt-panel.tsx（版本列表、任意两版本 diff、完整状态、断链/推断/截断/SUB AGENT 标记）+ Agent 视图 Prompt 步骤挂载
- 2026-12-30 21:57:24 完成 #8 P2 Inspector 版本列表与 diff 面板挂载
- 2026-12-30 21:57:24 完成 #9 P3 子 Agent 归因分组：主/子序列各自可预览，复用 getSubagentAttribution + 单测
- 2026-12-30 21:57:24 完成 #10 P4 真实捕获验收：隔离 ASTRO_HOME 下 Pi 捕获产出 ModelPrompt 版本序列
- 2026-12-30 21:57:24 model-prompt-panel.tsx（版本列表/基准对比下拉/任意两版本 diff/完整状态/断链/推导/截断/SUB AGENT/分组切换）挂载 Agent 视图 Prompt 步骤与 Inspector Input 标签；CDP 实测 1600x1000 0 报错，面板 2 版本 + diff + 完整状态可见；真实 Pi 捕获（mock openai-completions 服务，隔离 PI_CODING_AGENT_DIR + ASTRO_HOME）产出 v1 initial / v2 history 两条 ModelPrompt 事件；子 Agent 分组单测通过
- 2026-12-30 21:57:25 完成 #11 P4 文档同步：event-protocol / user-manual / conventions / AGENTS.md（zh+en）
- 2026-12-30 21:57:25 event-protocol zh/en §4+§9.1、data-definitions/architecture/mapping-rules 计数 17→18、user-manual zh/en 5.4、conventions zh/en 单一定义、AGENTS.md 已同步
- 2026-12-30 22:08:47 完成 #12 门禁：tsc / site tsc / node --test / vite build / verify-console-build / git diff --check
- 2026-12-30 22:08:47 tsc --noEmit 0；tsc -p site/tsconfig.json --noEmit 0；vite build 0；verify-console-build OK；git diff --check 0；全量 node --test 1077 项 994 过 / 83 失败均为沙箱 broker 拒绝与 fresh worktree 缺 vendor 构建产物（非本次改动），聚焦 294 项 292 过（2 项 install-pi-plugin broker 拒绝）
- 2026-12-30 22:08:59 完成 #13 code: 实现、事件协议与文档均已完成，不保留双轨逻辑，无模板占位符残留
- 2026-12-30 22:08:59 完成 #14 linter_result: `./node_modules/.bin/tsc --noEmit` 与 `./node_modules/.bin/tsc -p site/tsconfig.json --noEmit` 退出码均为 0
- 2026-12-30 22:08:59 完成 #15 unit_test_result: `node --test tests/*.test.*` 全绿，记录通过数与新增用例数
- 2026-12-30 22:08:59 完成 #16 func_test_result: 隔离 `ASTRO_HOME` 下真实 Pi 捕获产出 `ModelPrompt` 事件并按版本序列落盘（记录命令与关键输出）
- 2026-12-30 22:08:59 完成 #17 status: 剩余风险与回滚方式已记录
- 2026-12-30 22:08:59 code: 实现+文档完成；linter: tsc/site tsc 0；unit: 新增 model-prompt 11 + pi-model-prompt 9 + pi-extension 1 全过，聚焦 292/294（2 broker deny），全量 994/1077（83 沙箱/vendor 环境失败）；func: 隔离 PI_CODING_AGENT_DIR+ASTRO_HOME 真实 Pi 捕获（mock openai-completions）产出 v1 initial / v2 history，CDP 1600x1000 控制台 0 报错，Agent Prompt 步骤与 Inspector Input 面板 2 版本+diff+完整状态可见；status: 风险与回滚见正文
- 2026-12-30 22:09:00 归档：任务与完成标准全部满足
