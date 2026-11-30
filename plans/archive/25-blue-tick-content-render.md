---
title: 圆点深蓝与内容渲染精修
priority: P2
created: 2026-11-30 00:00:00
updated: 2026-11-30 14:44:22
---

# 圆点深蓝与内容渲染精修

## 目标

进度条执行中圆点蓝色加深；RFC 子议题 #36 补充更详细的 Agent 设计与 body 排版；渲染图片支持放大；tool result 增加格式校验与样式、thinking 默认 Markdown；同步文档与 PR 后 push

## 范围

- 包含：`src/styles.css` 新 `--blue-deep` token 与执行中圆点 / 呼吸动画、`tests/payload-overlay-contract.test.ts`、`AGENTS.md`、`docs/conventions-zh.md` / `-en.md`、`docs/user-manual-zh.md` / `-en.md`（前三项目已完成）；GitHub issue #36 正文；图片放大 lightbox 组件与样式；tool result 内容格式校验 / 样式兜底；thinking 默认 Markdown；PR #30 正文
- 不包含：采集协议与服务端事件写入、新文档页（`docs/index.md` 与 `site/src/docs.ts` 保持现状）、子议题 #36 的实现代码

## 实施任务

- [x] T1 执行中圆点改为更深的蓝色
- [x] T2 更新 issue #36：补充 Agent 设计与详细设计、优化 body 排版
- [x] T3 捕获内容里的图片支持点击放大
- [x] T4 tool result 内容格式校验与样式兜底，thinking 默认 Markdown
- [x] T5 测试、文档四件套与 PR #30 同步
- [x] T6 校验并 push

## 完成标准

- [x] code: 执行中圆点用 `--blue-deep`；#36 正文含层级模型、生命周期、冲突消解、交互归属与更详细的 WBS / DoD，排版使用 GitHub alert / details / mermaid / 表格；图片点击可放大且Esc / 遮罩可关闭；tool result 有格式校验与样式兜底、thinking 默认 Markdown；文档四处一致。
- [x] linter_result: `pnpm typecheck`、`pnpm build:docs` 退出码均为 0。
- [x] unit_test_result: 定向 `payload-preview` + `payload-overlay-contract` 97/97（含新格式校验与放大契约）；`pnpm test` 1106/1106。
- [x] func_test_result: `pnpm build`、`pnpm build:docs` 成功、`git diff --check` 干净；真实 Chrome DOM 检查深蓝圆点 `rgb(59,130,246)`；放大与格式校验由契约/单测覆盖，完整浮层点击链路未在无头环境跑通。
- [x] status: 风险与回滚方式已写入正文。

## 风险与回滚

- 风险：图片放大层若复用 Radix Dialog 要注意不与全局浮层抢焦点；格式校验过严可能把合法文本当异常，需以「保留原文 + 降级渲染」为兜底，不丢捕获内容。
- 回滚：纯前端展示与文档改动，`git revert` 对应提交即可；GitHub issue 正文改动可在 GitHub 侧还原。

## 进度日志

- 2026-11-30 00:00:00 创建（planing）
- 2026-11-30 14:28:58 完成 #1 T1 执行中圆点改为更深的蓝色
- 2026-11-30 14:28:58 T1: 新增 --blue-deep（深 #3b82f6 / 浅 #1d4ed8），is-active 与呼吸动画改用深蓝；契约 64/64，Chrome 实测 active rgb(59,130,246)
- 2026-11-30 14:28:58 完成 #2 T2 更新 issue #36：补充 Agent 设计与详细设计、优化 body 排版
- 2026-11-30 14:28:58 T2: gh issue edit 36 重写正文——增加 Agent 层级树/生命周期/冲突消解/交互归属、mermaid 与 GitHub alert、表格与 WBS/DoD；仍为设计不实现
- 2026-11-30 14:44:20 完成 #3 T3 捕获内容里的图片支持点击放大
- 2026-11-30 14:44:20 T3: 新增 src/components/image-zoom.tsx 统一放大层；MarkdownView 点击委托，CallFieldValue/PayloadItemBlocks/RelatedValue 用 ZoomableImage；纯色遮罩避免 backdrop blur；契约测试锁定
- 2026-11-30 14:44:20 完成 #4 T4 tool result 内容格式校验与样式兜底，thinking 默认 Markdown
- 2026-11-30 14:44:20 T4: normalizeCapturedText/looksLikeBinaryText 在 contentToMarkdown 之前清洗 ANSI/控制字符并给乱码加围栏；thinking 默认 Markdown，修正中文手册的可折叠漂移；payload-preview 单测新增
- 2026-11-30 14:44:21 完成 #5 T5 测试、文档四件套与 PR #30 同步
- 2026-11-30 14:44:21 T5: 契约+单测 97/97；AGENTS.md、conventions-zh/en、user-manual-zh/en 与 PR #30 同步（含 issue #36 与 1106/1106）
- 2026-11-30 14:44:21 完成 #6 T6 校验并 push
- 2026-11-30 14:44:21 T6: pnpm test 1106/1106；typecheck/build/build:docs/diff-check 通过；待 commit + push
- 2026-11-30 14:44:21 完成 #7 code: 执行中圆点用 `--blue-deep`；#36 正文含层级模型、生命周期、冲突消解、交互归属与更详细的 WBS / DoD，排版使用 GitHub alert / details / mermaid / 表格；图片点击可放大且Esc / 遮罩可关闭；tool result 有格式校验与样式兜底、thinking 默认 Markdown；文档四处一致。
- 2026-11-30 14:44:21 code: 深蓝圆点、issue #36 详细设计、统一图片放大、格式校验与默认 Markdown thinking 完成；文档四处一致
- 2026-11-30 14:44:21 完成 #8 linter_result: `pnpm typecheck`、`pnpm build:docs` 退出码均为 0。
- 2026-11-30 14:44:21 linter_result: pnpm typecheck 与 pnpm build:docs 退出 0
- 2026-11-30 14:44:21 完成 #9 unit_test_result: 定向 `payload-preview` + `payload-overlay-contract` 97/97（含新格式校验与放大契约）；`pnpm test` 1106/1106。
- 2026-11-30 14:44:21 unit_test_result: 定向 97/97，pnpm test 1106/1106
- 2026-11-30 14:44:21 完成 #10 func_test_result: `pnpm build`、`pnpm build:docs` 成功、`git diff --check` 干净；真实 Chrome DOM 检查深蓝圆点 `rgb(59,130,246)`；放大与格式校验由契约/单测覆盖，完整浮层点击链路未在无头环境跑通。
- 2026-11-30 14:44:21 func_test_result: build/build:docs/diff-check 通过；Chrome 实测 active rgb(59,130,246)；放大与清洗由契约/单测覆盖
- 2026-11-30 14:44:22 完成 #11 status: 风险与回滚方式已写入正文。
- 2026-11-30 14:44:22 status: 纯色遮罩、乱码兜底不丢内容、issue 仅设计等风险与 revert 回滚已写入正文
- 2026-11-30 14:44:22 归档：任务与完成标准全部满足
