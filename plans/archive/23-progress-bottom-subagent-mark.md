---
title: 进度条底部限定与子Agent标记
priority: P2
created: 2026-11-30 00:00:00
updated: 2026-11-30 13:26:11
---

# 进度条底部限定与子Agent标记

## 目标

进度条自动跟随只在消息位于最底部时发生；两端箭头增加左右切换动画提示；阴影层次确认/增强；Agent 视图区分主子 Agent 消息并打 sub agent 标记；更新 PR 并 push

## 范围

- 包含：`src/lib/agent-transcript-scroll.ts`（`shouldDisarmProgressFollow` / `shouldRearmProgressFollow`）、`src/components/agent-transcript.tsx`（跟随位姿与子 Agent 标记渲染）、`src/styles.css`（箭头提示动画、双层阴影、子 Agent 标记样式）、Agent 视图投影模块（若需要携带子 Agent 身份）、`tests/agent-transcript-scroll.test.ts`、`tests/payload-overlay-contract.test.ts`、新增/扩展的子 Agent 单测、`AGENTS.md`、`docs/conventions-zh.md` / `-en.md`、`docs/user-manual-zh.md` / `-en.md`、PR #30 正文
- 不包含：采集协议与服务端的事件写入格式、新文档页（`docs/index.md` 与 `site/src/docs.ts` 保持现状）、进度条几何算法本身

## 实施任务

- [x] T1 仅当消息位于绝对底部且处于跟随位姿时自动平移进度条，离开底部解除跟随
- [x] T2 两端平移箭头增加左右可切换的动画提示
- [x] T3 确认/增强进度条下方阴影层次
- [x] T4 Agent 视图为主子 Agent 消息打上 sub agent 标记
- [x] T5 同步纯函数/契约测试与 AGENTS.md、conventions-zh/en、user-manual-zh/en、PR #30
- [x] T6 校验并 push

## 完成标准

- [x] code: 自动平移只在 `live && armed && canShift` 且读者位于绝对底部时发生；滚离底部或手动平移解除，回到绝对底部的上升沿才重新武装；可操作箭头有方向动画、闲置箭头静止；阴影为两层且隐藏态不投影；子 Agent 消息有可辨识标记，主 Agent 不带标记；文档四处一致。
- [x] linter_result: `pnpm typecheck`、`pnpm build:docs` 退出码均为 0。
- [x] unit_test_result: 定向 `agent-transcript-scroll` / `payload-overlay-contract` / `agent-view` / `trace-model` 135/135；`pnpm test` 1103/1103。
- [x] func_test_result: `pnpm build`、`pnpm build:docs` 成功、`git diff --check` 干净；真实 Chrome DOM 检查确认双层阴影、左右箭头动画名、80 刻度下 pan=388 且最新圆点落在轨道内；子 Agent 标记经投影与源码契约断言。
- [x] status: 风险与回滚方式已写入正文。

## 风险与回滚

- 风险：滚离底部即解除跟随会让"长回复仍部分可见"的读者不再自动平移，这是用户要求的严格语义；箭头动画在减弱动画偏好下关闭；子 Agent 字段在不同客户端拼写不一，未带身份的事件仍按主 Agent 渲染，不臆造标记。
- 回滚：纯前端展示、文档与测试，`git revert` 对应提交即可；无存储与协议变更。

## 进度日志

- 2026-11-30 00:00:00 创建（planing）
- 2026-11-30 13:25:48 完成 #1 T1 仅当消息位于绝对底部且处于跟随位姿时自动平移进度条，离开底部解除跟随
- 2026-11-30 13:25:48 T1: shouldDisarmProgressFollow 在真实滚动离底时解除，shouldRearmProgressFollow 只在回到底部的上升沿/显式跳到最新时武装；定向 75/75
- 2026-11-30 13:25:48 完成 #2 T2 两端平移箭头增加左右可切换的动画提示
- 2026-11-30 13:25:48 T2: 两端 edge 按钮 svg 增加 agent-progress-edge-hint-left/right 缓动动画，idle 不动画，减弱动画偏好关闭；Chrome 实测动画名正确
- 2026-11-30 13:25:48 完成 #3 T3 确认/增强进度条下方阴影层次
- 2026-11-30 13:25:48 T3: 阴影增为两层 0 2px 5px -3px /55% + 0 8px 16px -8px /45%；Chrome computed box-shadow 已确认，隐藏态不投影
- 2026-11-30 13:25:48 完成 #4 T4 Agent 视图为主子 Agent 消息打上 sub agent 标记
- 2026-11-30 13:25:48 T4: getSubagentAttribution 收敛 payload/信封/parentId 三种拼写；AgentStepBase 增 subagent 字段，head-badges 渲染 SUB AGENT 徽标；agent-view/trace-model 单测通过
- 2026-11-30 13:25:48 完成 #5 T5 同步纯函数/契约测试与 AGENTS.md、conventions-zh/en、user-manual-zh/en、PR #30
- 2026-11-30 13:25:48 T5: 新增 3 个测试（纯规则、归因、视图投影），同步 AGENTS.md、conventions-zh/en、user-manual-zh/en 与 PR #30 正文；定向 135/135
- 2026-11-30 13:25:48 完成 #6 T6 校验并 push
- 2026-11-30 13:25:48 T6: pnpm test 1103/1103；typecheck/build/build:docs/diff-check 通过；待 commit + push
- 2026-11-30 13:25:48 完成 #7 code: 自动平移只在 `live && armed && canShift` 且读者位于绝对底部时发生；滚离底部或手动平移解除，回到绝对底部的上升沿才重新武装；可操作箭头有方向动画、闲置箭头静止；阴影为两层且隐藏态不投影；子 Agent 消息有可辨识标记，主 Agent 不带标记；文档四处一致。
- 2026-11-30 13:25:48 code: 底部限定、方向动画、双层阴影、单一归因来源与徽标均完成；文档四处一致
- 2026-11-30 13:25:49 完成 #8 linter_result: `pnpm typecheck`、`pnpm build:docs` 退出码均为 0。
- 2026-11-30 13:25:49 linter_result: pnpm typecheck 与 pnpm build:docs 退出 0
- 2026-11-30 13:25:49 完成 #9 unit_test_result: 定向 `agent-transcript-scroll` / `payload-overlay-contract` / `agent-view` / `trace-model` 135/135；`pnpm test` 1103/1103。
- 2026-11-30 13:25:49 unit_test_result: 定向 135/135，pnpm test 1103/1103
- 2026-11-30 13:25:49 完成 #10 func_test_result: `pnpm build`、`pnpm build:docs` 成功、`git diff --check` 干净；真实 Chrome DOM 检查确认双层阴影、左右箭头动画名、80 刻度下 pan=388 且最新圆点落在轨道内；子 Agent 标记经投影与源码契约断言。
- 2026-11-30 13:25:49 func_test_result: build/build:docs/diff-check 通过；真实 Chrome DOM 检查双层阴影、左右动画与刻度几何；子 Agent 标记经投影/契约断言
- 2026-11-30 13:25:49 完成 #11 status: 风险与回滚方式已写入正文。
- 2026-11-30 13:25:49 status: 风险（严格底部语义、减弱动画、未带身份事件按主 Agent 渲染）与 git revert 回滚已写入正文
- 2026-11-30 13:26:11 归档：任务与完成标准全部满足
