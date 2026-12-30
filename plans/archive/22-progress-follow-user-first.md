---
title: 进度条跟随优先用户行为
priority: P2
created: 2026-11-30 00:00:00
updated: 2026-11-30 11:52:21
---

# 进度条跟随优先用户行为

## 目标

Agent 进度条在用户手动平移/点选刻度后暂停自动跟随最新轮次，只有滚动回最新消息或跳到最新后才恢复自动关联

## 范围

- 包含：`src/components/agent-transcript.tsx`（`ChainProgress` 的 `armed` / `onManualNavigate`，`AgentTranscript` 的武装状态与滚动回尾/跳到最新的重新武装）、`src/lib/agent-transcript-scroll.ts` 的纯规则 `shouldRearmProgressFollow`、`tests/agent-transcript-scroll.test.ts`、`tests/payload-overlay-contract.test.ts`、`AGENTS.md`、`docs/conventions-zh.md` / `-en.md`、`docs/user-manual-zh.md` / `-en.md`、PR #30 正文
- 不包含：进度条几何、fill 的滚动读值、消息列表的钉底/胶囊规则、采集与服务端协议、新文档页

## 实施任务

- [x] T1 ChainProgress 增加 armed / onManualNavigate，人工操作解除跟随
- [x] T2 AgentTranscript 在真实滚动回最新消息或跳到最新时重新武装
- [x] T3 纯函数规则、契约测试与文档四件套同步
- [x] T4 更新 PR #30 正文反映新行为
- [x] T5 校验并 push

## 完成标准

- [x] code: 自动平移只在 `live && armed && canShift` 时发生；手动点两端按钮或刻度解除武装；只有真实滚动事件回到最新步骤、跳到最新、定位最后一步或切换消息链才重新武装；批次复查（`syncScrollState(false)`）绝不重新武装；文档四处一致。
- [x] linter_result: `pnpm typecheck`、`pnpm build:docs` 退出码均为 0。
- [x] unit_test_result: 定向 `agent-transcript-scroll` + `payload-overlay-contract` 75/75；`pnpm test` 1100/1100（早期一轮并行下 1095/1098，3 个计时敏感项单独重跑通过）。
- [x] func_test_result: `pnpm build`、`pnpm build:docs` 成功、`git diff --check` 干净；CSS 几何沿用计划 21 的真实 Chrome 检查（本轮 CSS 未改）；无头浏览器未能通过点击打开浮层，故用户优先的武装/解除逻辑由纯规则与契约测试覆盖，未做端到端点击验证。
- [x] status: 风险与回滚方式已写入正文。

## 风险与回滚

- 风险：重新武装依赖真实滚动事件，程序化钉底必须排除，否则流批次会在读者手动平移后立刻抢回窗口；用户点在底部时手动平移不会立刻恢复，需要滚离再回到最新，或按「回到最新」。
- 回滚：纯前端状态与文档，`git revert` 对应提交即可；无存储与协议变更。

## 进度日志

- 2026-11-30 00:00:00 创建（planing）
- 2026-11-30 11:52:13 完成 #1 T1 ChainProgress 增加 armed / onManualNavigate，人工操作解除跟随
- 2026-11-30 11:52:13 T1: ChainProgress 接 armed/onManualNavigate，两端按钮与 tick 点选调用 disarmProgress，followLatestTick 加 !armed 守卫；定向 75/75
- 2026-11-30 11:52:13 完成 #2 T2 AgentTranscript 在真实滚动回最新消息或跳到最新时重新武装
- 2026-11-30 11:52:13 T2: AgentTranscript 以 progressArmedRef + state 记录位姿；真实滚动事件经 shouldRearmProgressFollow 重新武装，跳到最新/定位最后一步/切换链也武装；批次复查不武装
- 2026-11-30 11:52:13 完成 #3 T3 纯函数规则、契约测试与文档四件套同步
- 2026-11-30 11:52:13 T3: 新增 1 个纯函数测试 + 1 个契约测试；AGENTS.md、conventions-zh/en、user-manual-zh/en 已同步；定向 75/75，typecheck 退出 0
- 2026-11-30 11:52:14 完成 #4 T4 更新 PR #30 正文反映新行为
- 2026-11-30 11:52:14 T4: gh pr edit 30 更新正文的用户优先跟随规则、任务与测试结果（1100/1100），标题保持准确不变
- 2026-11-30 11:52:14 完成 #5 T5 校验并 push
- 2026-11-30 11:52:14 T5: pnpm test 1100/1100；typecheck/build/build:docs/diff-check 通过；待 commit + push
- 2026-11-30 11:52:14 完成 #6 code: 自动平移只在 `live && armed && canShift` 时发生；手动点两端按钮或刻度解除武装；只有真实滚动事件回到最新步骤、跳到最新、定位最后一步或切换消息链才重新武装；批次复查（`syncScrollState(false)`）绝不重新武装；文档四处一致。
- 2026-11-30 11:52:14 code: armed 单一来源、手动解除、真实滚动重新武装；无双轨；文档四处一致
- 2026-11-30 11:52:14 完成 #7 linter_result: `pnpm typecheck`、`pnpm build:docs` 退出码均为 0。
- 2026-11-30 11:52:14 linter_result: pnpm typecheck 与 pnpm build:docs 退出 0
- 2026-11-30 11:52:14 完成 #8 unit_test_result: 定向 `agent-transcript-scroll` + `payload-overlay-contract` 75/75；`pnpm test` 1100/1100（早期一轮并行下 1095/1098，3 个计时敏感项单独重跑通过）。
- 2026-11-30 11:52:14 unit_test_result: 定向 75/75，pnpm test 1100/1100
- 2026-11-30 11:52:14 完成 #9 func_test_result: `pnpm build`、`pnpm build:docs` 成功、`git diff --check` 干净；CSS 几何沿用计划 21 的真实 Chrome 检查（本轮 CSS 未改）；无头浏览器未能通过点击打开浮层，故用户优先的武装/解除逻辑由纯规则与契约测试覆盖，未做端到端点击验证。
- 2026-11-30 11:52:14 func_test_result: build/build:docs/diff-check 通过；CSS 几何沿用上一轮 Chrome 检查；端到端点击未驱动成功，已在正文与 PR 如实记录
- 2026-11-30 11:52:14 完成 #10 status: 风险与回滚方式已写入正文。
- 2026-11-30 11:52:14 status: 风险（程序钉底不得重新武装）与 git revert 回滚已写入正文
- 2026-11-30 11:52:21 归档：任务与完成标准全部满足
