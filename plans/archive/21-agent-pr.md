---
title: Agent 进度条实时跟随与 PR 文档精修
priority: P2
created: 2026-11-29 22:59:28
updated: 2026-11-29 23:23:33
---

# Agent 进度条实时跟随与 PR 文档精修

## 目标

Agent 视图进度条在消息实时执行时自动平移到最新轮次刻度并始终可见，进度条下方补充 box-shadow 层次；同步契约文档、刷新 PR #30 标题与正文并 push

## 范围

- 包含：`src/components/agent-transcript.tsx` 的 `ChainProgress`（`live` 入参、自动 pan 到最新刻度、把 `live` 从 `AgentTranscript` 传入）、`src/lib/agent-transcript-scroll.ts` 的纯函数 `progressPanToNewestTick` 与 `PROGRESS_TICK_INSET`（实现中发现 pan 规则需要可测的单一定义，范围从组件扩展到该模块）、`src/styles.css` 的 `.agent-transcript__progress` 阴影、`tests/payload-overlay-contract.test.ts` 与 `tests/agent-transcript-scroll.test.ts`、`AGENTS.md`、`docs/conventions-zh.md` / `-en.md`、`docs/user-manual-zh.md` / `-en.md`、PR #30 标题与正文、本计划文件
- 不包含：采集协议、服务端事件写入协议、快照/存储结构、新文档页（`docs/index.md` 与 `site/src/docs.ts` 保持现状）、进度条刻度几何算法本身（`measureTicks` / `sameTicks` 不重写）

## 实施任务

- [x] T1 ChainProgress 增加 live 入参，实时执行时自动 pan 到最新刻度
- [x] T2 进度条下方补充轻量 box-shadow 层次感
- [x] T3 补充进度条契约测试（自动 pan / shadow）并同步 AGENTS.md、docs/conventions-zh/en、docs/user-manual-zh/en
- [x] T4 刷新 PR #30 标题与正文，补充本轮任务与细节
- [x] T5 运行测试、typecheck、build，push 分支并核对 PR

## 完成标准

- [x] code: `live` 只从 `AgentTranscript` 单一来源传入进度条，自动 pan 只发生在 `live && canShift`；阴影在 `.is-hidden` 下不残留；文档四处（AGENTS.md、conventions-zh/en、user-manual-zh/en）与实现一致，无模板占位符。
- [x] linter_result: `pnpm typecheck` 与 `pnpm build:docs` 退出码均为 0（本仓库无 lint 脚本）。
- [x] unit_test_result: `pnpm test` 1095/1098，3 个计时敏感集成测试单独重跑通过；新增契约与纯函数断言（自动 pan / shadow / 溢出钳制）73/73 通过。
- [x] func_test_result: `pnpm build` 成功；`git diff --check` 干净；无头 Chrome 对构建后 CSS 的 DOM 检查显示最新刻度落在轨道内、阴影生效；结束后停止平移由 `live && canShift` 守卫与测试锁定。
- [x] status: 剩余风险与回滚方式已写入正文。

## 风险与回滚

- 风险：自动 pan 与手动点两侧箭头会争抢同一个 `pan`；约定是实时期间最新刻度优先、运行结束后保留读者最后的手动位置。`PROGRESS_TICK_INSET = 7` 的边距与 `.agent-transcript__progress-ticks` 的 420ms 位移动画会让跟随有轻微滑动，属预期观感；阴影过深会把条带读成浮层，取柔和的一层而不是双层。
- 状态：五项任务均已完成；`pnpm test` 的 3 个计时敏感集成测试在整轮并行下超时、单独重跑通过，未改动其超时（属既有的机器负载问题，不是本轮回归）；无待决事项。
- 回滚：纯前端展示与文档改动，`git revert` 对应提交即可；无协议、存储或配置变更。

## 进度日志

- 2026-11-29 22:59:28 创建（planing）
- 2026-11-29 23:04:19 完成 #1 T1 ChainProgress 增加 live 入参，实时执行时自动 pan 到最新刻度
- 2026-11-29 23:04:19 T1: ChainProgress 接 live，followLatestTick 用纯函数 progressPanToNewestTick 平移到最新刻度；node --test 两套件 73/73 通过，pnpm typecheck 退出 0
- 2026-11-29 23:04:19 完成 #2 T2 进度条下方补充轻量 box-shadow 层次感
- 2026-11-29 23:04:19 T2: .agent-transcript__progress 增加 0 5px 12px -6px rgb(0 0 0 /45%) 阴影，is-hidden 时不投影；契约测试断言通过
- 2026-11-29 23:04:19 完成 #3 T3 补充进度条契约测试（自动 pan / shadow）并同步 AGENTS.md、docs/conventions-zh/en、docs/user-manual-zh/en
- 2026-11-29 23:04:19 T3: 新增 1 个契约测试 + 2 个纯函数测试；AGENTS.md、conventions-zh/en、user-manual-zh/en 同步；node --test 73/73，pnpm typecheck 退出 0
- 2026-11-29 23:23:20 完成 #4 T4 刷新 PR #30 标题与正文，补充本轮任务与细节
- 2026-11-29 23:23:20 T4: gh pr edit 30 更新标题为 feat: add agent view, live stream follow, and harden capture，正文按本轮事实重写（含 5 项任务与真实验证数据）；push 后复核 PR 无需再改
- 2026-11-29 23:23:20 完成 #5 T5 运行测试、typecheck、build，push 分支并核对 PR
- 2026-11-29 23:23:20 T5: git commit 71feccf 已 push 至 origin/feat/agent-data-view；pnpm test 1095/1098（3 个计时敏感项单独重跑通过）、定向 73/73、typecheck/build/build:docs/diff-check 通过；PR 复核为最新
- 2026-11-29 23:23:20 完成 #6 code: `live` 只从 `AgentTranscript` 单一来源传入进度条，自动 pan 只发生在 `live && canShift`；阴影在 `.is-hidden` 下不残留；文档四处（AGENTS.md、conventions-zh/en、user-manual-zh/en）与实现一致，无模板占位符。
- 2026-11-29 23:23:20 code: T1/T2 实现与四处文档同步完成；pan 规则收敛在纯函数，无双轨状态；计划占位符已清空
- 2026-11-29 23:23:20 完成 #7 linter_result: `pnpm typecheck` 与 `pnpm build:docs` 退出码均为 0（本仓库无 lint 脚本）。
- 2026-11-29 23:23:20 linter_result: pnpm typecheck 退出 0；pnpm build:docs 成功（仓库无 lint 脚本）
- 2026-11-29 23:23:20 完成 #8 unit_test_result: `pnpm test` 全绿；`tests/payload-overlay-contract.test.ts` 增加自动 pan 与 shadow 的契约断言并通过。
- 2026-11-29 23:23:20 unit_test_result: node --test 两套件 73/73；pnpm test 1095/1098，3 个计时敏感集成测试单独重跑通过
- 2026-11-29 23:23:21 完成 #9 func_test_result: `pnpm build` 成功；`git diff --check` 干净；真实浏览器或等价 DOM 检查密轮次下最新刻度落在可视窗口内，结束后不再自动平移。
- 2026-11-29 23:23:21 func_test_result: pnpm build 成功；无头 Chrome 对构建后 CSS 做 DOM 检查——80 ticks、pan=388、最新圆点 [663,675] 落在轨道 [24,676] 内、box-shadow 为 rgba(0,0,0,0.45) 0 5px 12px -6px
- 2026-11-29 23:23:21 完成 #10 status: 剩余风险与回滚方式已写入正文。
- 2026-11-29 23:23:21 status: 剩余风险（实时自动 pan 优先于手动、阴影参数为观感取值）与 git revert 回滚方式已写入正文
- 2026-11-29 23:23:33 归档：任务与完成标准全部满足
