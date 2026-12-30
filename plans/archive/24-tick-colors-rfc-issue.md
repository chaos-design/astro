---
title: 圆点状态配色与RFC子议题
priority: P2
created: 2026-11-30 00:00:00
updated: 2026-11-30 13:52:41
---

# 圆点状态配色与RFC子议题

## 目标

进度条圆点按状态配色（进行中蓝、完成绿），并在 RFC #29 下新建子议题 #36 记录主子 Agent 归因设计（不实现）

## 范围

- 包含：`src/styles.css` 的 `.agent-transcript__progress-tick.is-passed::after`（新增 `--green` token，深/浅主题各一）、`.is-active::after` 与 `@keyframes agent-progress-breathe`（`--blue`）、hover/focus 只放大不改色；`tests/payload-overlay-contract.test.ts`、`AGENTS.md`、`docs/conventions-zh.md` / `-en.md`、`docs/user-manual-zh.md` / `-en.md`、PR #30 正文；GitHub RFC #29 与其新子议题 #36
- 不包含：子议题 #36 的设计落地（本轮明确不实现）、采集侧映射代码、服务端协议、新文档页

## 实施任务

- [x] T1 在 RFC #29 下创建子议题 #36，补充主子 Agent 归因详细设计并回写 RFC 能力地图
- [x] T2 进度条圆点：已完成用绿色、进行中用蓝色
- [x] T3 同步契约测试与 AGENTS.md、conventions-zh/en、user-manual-zh/en、PR #30
- [x] T4 校验并 push

## 完成标准

- [x] code: 已完成轮次圆点为新 `--green` token（深 `#4ade80` / 浅 `#15803d`）、执行中为 `--blue`（含呼吸动画），hover 不改状态色；文档四处一致；#36 已作为 #29 的子议题并含完整设计细节，RFC 能力地图已回写，本轮无实现代码。
- [x] linter_result: `pnpm typecheck`、`pnpm build:docs` 退出码均为 0。
- [x] unit_test_result: 定向契约测试 64/64；`pnpm test` 1103/1103。
- [x] func_test_result: `pnpm build` 成功、`git diff --check` 干净；真实 Chrome 对构建后 CSS 的 DOM 检查：passed `rgb(74,222,128)`、active `rgb(96,165,250)`、双层阴影与左右箭头动画均生效。
- [x] status: 风险与回滚方式已写入正文。

## 风险与回滚

- 风险：`--status-completed` 在深色主题是青绿，与填充起始色 teal 接近，靠环形描边区分；绿色只代表「已走过的轮次」，不表示工具调用成功。#36 只设计不实施，进度镜像留在 RFC。
- 回滚：纯 CSS / 文档改动，`git revert` 对应提交即可；issue 与 RFC 的回写可在 GitHub 侧撤销。

## 进度日志

- 2026-11-30 00:00:00 创建（planing）
- 2026-11-30 13:52:40 完成 #1 T1 在 RFC #29 下创建子议题 #36，补充主子 Agent 归因详细设计并回写 RFC 能力地图
- 2026-11-30 13:52:40 T1: gh issue create #36 并按 RFC 模板写完整设计（契约/采集映射/单一读取/UI/兼容/WBS/DoD）；GraphQL addSubIssue 挂到 #29；gh issue edit 29 回写元信息、能力地图、任务镜像与依赖图
- 2026-11-30 13:52:40 完成 #2 T2 进度条圆点：已完成用绿色、进行中用蓝色
- 2026-11-30 13:52:40 T2: 新增 --green token（深 #4ade80 / 浅 #15803d），is-passed 用绿、is-active 与呼吸动画用 --blue，hover 仅放大；Chrome 实测 passed rgb(74,222,128) / active rgb(96,165,250)
- 2026-11-30 13:52:40 完成 #3 T3 同步契约测试与 AGENTS.md、conventions-zh/en、user-manual-zh/en、PR #30
- 2026-11-30 13:52:40 T3: 契约测试加配色断言并 64/64；AGENTS.md、conventions-zh/en、user-manual-zh/en 与 PR #30 正文同步
- 2026-11-30 13:52:40 完成 #4 T4 校验并 push
- 2026-11-30 13:52:40 T4: pnpm test 1103/1103；typecheck/build/build:docs/diff-check 通过；待 commit + push
- 2026-11-30 13:52:40 完成 #5 code: 已完成轮次圆点为新 `--green` token（深 `#4ade80` / 浅 `#15803d`）、执行中为 `--blue`（含呼吸动画），hover 不改状态色；文档四处一致；#36 已作为 #29 的子议题并含完整设计细节，RFC 能力地图已回写，本轮无实现代码。
- 2026-11-30 13:52:40 code: 圆点配色与 RFC 子议题设计记录完成，#36 无实现代码；四处文档一致
- 2026-11-30 13:52:40 完成 #6 linter_result: `pnpm typecheck`、`pnpm build:docs` 退出码均为 0。
- 2026-11-30 13:52:40 linter_result: pnpm typecheck 与 pnpm build:docs 退出 0
- 2026-11-30 13:52:41 完成 #7 unit_test_result: 定向契约测试 64/64；`pnpm test` 1103/1103。
- 2026-11-30 13:52:41 unit_test_result: 定向契约 64/64，pnpm test 1103/1103
- 2026-11-30 13:52:41 完成 #8 func_test_result: `pnpm build` 成功、`git diff --check` 干净；真实 Chrome 对构建后 CSS 的 DOM 检查：passed `rgb(74,222,128)`、active `rgb(96,165,250)`、双层阴影与左右箭头动画均生效。
- 2026-11-30 13:52:41 func_test_result: build/build:docs/diff-check 通过；Chrome DOM 检查双状态圆点颜色、双层阴影、左右箭头动画与刻度几何
- 2026-11-30 13:52:41 完成 #9 status: 风险与回滚方式已写入正文。
- 2026-11-30 13:52:41 status: 青绿填充靠描边区分、新 green token、#36 仅设计不实施等风险与 revert 回滚已写入正文
- 2026-11-30 13:52:41 归档：任务与完成标准全部满足
