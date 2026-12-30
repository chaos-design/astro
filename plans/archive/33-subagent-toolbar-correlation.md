---
title: Subagent switcher in canvas toolbar and message correlation
priority: P1
created: 2026-12-30 18:10:54
updated: 2026-12-30 18:36:28
---

# Subagent switcher in canvas toolbar and message correlation

## 目标

画布顶栏提供跨视图主子 Agent 切换，RUN HISTORY / LOG / Agent 视图的消息明确标记主/子 Agent 名称、触发者、fan-out/fan-in 数据与消息关联和数据传递

## 范围

- 包含：
  - `src/lib/subagent-messages.ts`：以 `getSubagentAttribution` 与 `buildSubagentRunIndex` 为唯一输入，派生主子身份（main / subagent + 名称）、触发消息（主会话包含 `SubagentStart` 的 Prompt run 与其 LOG 序号）、fan-out / fan-in 分组（同一主消息派生与回收的子 Agent 列表及计数）、关联键（`parentSessionId` / `subagentSessionId` / `subagentHandle`）与双向数据传递摘要（spawn → child、child → stop/reply），不新增持久字段、不猜归属；
  - 画布顶栏（`canvas-toolbar`）主子 Agent 切换控件：覆盖 topology / trajectory / payload 三视图，列出 MAIN 与当前主会话的全部子运行（含名称、状态），支持直接选中任一子运行并返回 MAIN；移除 LOG 头部 `atomic-log__agent-toggle` 窄控件；设置文案改为指向画布顶栏；
  - RUN HISTORY 行与 LOG 行：每个消息行标明 `MAIN` 或 `SUB AGENT · <名称>`，tooltip / title 补充父会话、触发消息、关联键、fan-out/fan-in 序号与数据传递摘要；
  - AGENT RECORD：转录头部身份/关联卡（角色、名称、触发消息、关联键、fan-out/fan-in、数据传递），步骤角色徽标（主/子 + 名称），`SubagentStart` / `SubagentStop` 步骤的 FAN-OUT / FAN-IN 结构化块；
  - 文档与契约测试同步。
- 不包含：
  - 不改变 `TraceEvent` 持久化格式、不新增 canonical payload 键（沿用 #36 四键）；
  - 不改服务端路由、live 判定、异常分类、原子映射规则；
  - 不做子 Agent 调度 / 编排；
  - 不新增独立导航页。

## 实施任务

- [x] T1 新增单一派生模块 src/lib/subagent-messages.ts（主子身份、触发消息、fan-out/fan-in 分组、数据传递与关联键）及 tests/subagent-messages.test.ts
- [x] T2 画布顶栏主子 Agent 切换控件（覆盖 topology / trajectory / payload），移除 LOG 头部窄切换控件并更新设置文案
- [x] T3 RUN HISTORY 与 LOG 消息行明确主子 Agent 角色与名称，tooltip/悬停信息补充触发者、关联键与 fan-in/out
- [x] T4 AGENT RECORD（Agent 视图）头部身份与关联卡、步骤角色徽标、SubagentStart/Stop 的 fan-out/fan-in 与数据传递块
- [x] T5 同步文档（event-protocol / user-manual / architecture / conventions / AGENTS.md）并更新受影响的旧契约测试
- [x] T6 门禁：tsc、site tsc、node --test、vite build、verify-console-build、隔离 ASTRO_HOME 无头浏览器验证

## 完成标准

- [x] code: 实现、迁移和文档均完成后，主子 Agent 标记、fan-out/fan-in 与数据传递只经 `src/lib/subagent-messages.ts` 派生，无第二套归因或双轨判定，无模板占位符残留
- [x] linter_result: `./node_modules/.bin/tsc --noEmit` 与 `./node_modules/.bin/tsc -p site/tsconfig.json --noEmit` 退出码均为 0
- [x] unit_test_result: `node --test tests/*.test.*` 通过（新增用例全过，基线沙箱类失败除外并记录数量）
- [x] func_test_result: 隔离 `ASTRO_HOME` 写入父子会话并启动本地服务，无头 Chrome 验证顶栏切换、行/步骤标记、fan-out/fan-in 与关联数据，控制台 0 报错
- [x] status: 剩余风险与回滚方式已写入本计划正文

## 风险与回滚

- 风险：宿主 spawn payload 可能只含归因键，数据传递区会显示「未捕获下发数据」而不是编造内容；关联键全部来自已捕获字段，缺失时显示「未记录」，不猜测。
- 风险：多子运行时顶栏控件需要横向滚动或收缩；使用固定高度单行、`overflow-x: auto` 与 `title` 完整名称，避免挤压顶栏标题与右侧动作区。
- 风险：旧的 `atomic-log__agent-toggle` 契约测试会失败，需随新控件位置同步改写，不保留双控件。
- 回滚：改动集中在 `src/lib/subagent-messages.ts`、`src/app.tsx`、`src/components/*`、`src/styles.css`、相关测试与文档；revert 对应提交即可，无持久化迁移，旧捕获数据零改动。

## 进度日志

- 2026-12-30 18:10:54 创建（planing）
- 2026-12-30 18:13:01 完成 #1 T1 新增单一派生模块 src/lib/subagent-messages.ts（主子身份、触发消息、fan-out/fan-in 分组、数据传递与关联键）及 tests/subagent-messages.test.ts
- 2026-12-30 18:13:01 新增 src/lib/subagent-messages.ts 与 tests/subagent-messages.test.ts；node --test tests/subagent-messages.test.ts tests/subagent-runs.test.ts 16/16 通过，tsc --noEmit 退出码 0
- 2026-12-30 18:25:45 完成 #2 T2 画布顶栏主子 Agent 切换控件（覆盖 topology / trajectory / payload），移除 LOG 头部窄切换控件并更新设置文案
- 2026-12-30 18:25:45 新增 src/components/agent-scope-switcher.tsx 并接入画布顶栏 toolbar-summary__line（topology/trajectory/payload 共用），移除 LOG 头部 atomic-log__agent-toggle 与 canvas-toolbar__parent-link，设置文案改为画布顶栏；vite build 成功，无头 Chrome 1600x1000 验证 MAIN/SUB 切换
- 2026-12-30 18:25:46 完成 #3 T3 RUN HISTORY 与 LOG 消息行明确主子 Agent 角色与名称，tooltip/悬停信息补充触发者、关联键与 fan-in/out
- 2026-12-30 18:25:46 RUN HISTORY 行显式 MAIN · <agent> / SUB AGENT · <name> 并带 FAN-OUT/FAN-IN 标记，tooltip 增补 TRIGGERED BY/CORRELATION/DATA TO/FROM CHILD；LOG 行显式 MAIN/SUB AGENT 徽标与 title 关联信息；相关测试通过
- 2026-12-30 18:25:46 完成 #4 T4 AGENT RECORD（Agent 视图）头部身份与关联卡、步骤角色徽标、SubagentStart/Stop 的 fan-out/fan-in 与数据传递块
- 2026-12-30 18:25:46 AGENT RECORD 新增 AgentIdentityCard、步骤 MAIN/SUB AGENT 徽标与 SubagentFlowBlock（FAN-OUT/FAN-IN、TRIGGERED BY、CORRELATION、DATA TO/FROM CHILD）；PayloadSurface 透传 agentSummary/subagentGraph/onOpenSession；无头 Chrome 验证主子会话卡片与 FAN-OUT/FAN-IN 块
- 2026-12-30 18:36:20 完成 #5 T5 同步文档（event-protocol / user-manual / architecture / conventions / AGENTS.md）并更新受影响的旧契约测试
- 2026-12-30 18:36:20 同步 event-protocol-zh/en §6.3.3 Q2/Q4 + 新 §6.3.4、user-manual-zh/en、architecture-zh/en、conventions-zh/en、AGENTS.md；改写 tests/subagent-runs.test.ts 旧控件契约，新增 tests/subagent-messages.test.ts 9 项
- 2026-12-30 18:36:21 完成 #6 T6 门禁：tsc、site tsc、node --test、vite build、verify-console-build、隔离 ASTRO_HOME 无头浏览器验证
- 2026-12-30 18:36:21 tsc --noEmit 0；site tsc 0；vite build 0；verify-console-build OK；git diff --check 0；全量 node --test 1148 项 1105 过 43 败（28 项沙箱/broker 既有失败 + broker 容量 8192/8192 耗尽导致 15 个测试文件中止，单独重跑该 15 文件 116/116 过）；隔离 ASTRO_HOME 夹具 + 无头 Chrome 1600x1000 0 报错，验证顶栏切换、行/步骤徽标、身份关联卡与 FAN-OUT/FAN-IN 块
- 2026-12-30 18:36:21 完成 #7 code: 实现、迁移和文档均完成后，主子 Agent 标记、fan-out/fan-in 与数据传递只经 `src/lib/subagent-messages.ts` 派生，无第二套归因或双轨判定，无模板占位符残留
- 2026-12-30 18:36:21 完成 #8 linter_result: `./node_modules/.bin/tsc --noEmit` 与 `./node_modules/.bin/tsc -p site/tsconfig.json --noEmit` 退出码均为 0
- 2026-12-30 18:36:21 code：主子标记/触发消息/fan-out-fan-in/数据传递仅由 src/lib/subagent-messages.ts 派生；tsc --noEmit 与 site tsc 退出码 0
- 2026-12-30 18:36:21 完成 #9 unit_test_result: `node --test tests/*.test.*` 通过（新增用例全过，基线沙箱类失败除外并记录数量）
- 2026-12-30 18:36:21 unit_test_result：subagent-messages 9/9、subagent-runs 10/10、key UI/model 179/179 通过；全量 1148 项 1105 过，43 败均为沙箱/broker 类（重跑受影响 15 文件 116/116 过）
- 2026-12-30 18:36:22 完成 #10 func_test_result: 隔离 `ASTRO_HOME` 写入父子会话并启动本地服务，无头 Chrome 验证顶栏切换、行/步骤标记、fan-out/fan-in 与关联数据，控制台 0 报错
- 2026-12-30 18:36:22 func_test_result：ASTRO_HOME=/tmp/astro-subagent-demo ASTRO_PORT=4399 node server/server.mjs + 无头 Chrome 1600x1000，0 控制台错误；验证 MAIN/SUB AGENT 顶栏切换、RUN HISTORY/LOG 角色标记、AGENT RECORD 身份卡与 FAN-OUT/FAN-IN、DATA TO/FROM CHILD
- 2026-12-30 18:36:22 完成 #11 status: 剩余风险与回滚方式已写入本计划正文
- 2026-12-30 18:36:22 status：风险与回滚写入计划正文（未捕获字段不编造、顶栏横向滚动、无持久化迁移）
- 2026-12-30 18:36:28 归档：任务与完成标准全部满足
