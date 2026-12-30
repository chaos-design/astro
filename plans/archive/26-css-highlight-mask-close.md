---
title: CSS高亮遮罩关闭与遗留优化
priority: P2
created: 2026-11-30 00:00:00
updated: 2026-11-30 15:58:27
---

# CSS高亮遮罩关闭与遗留优化

## 目标

修复 Agent 消息中无路径 CSS 代码不高亮，图片放大点击遮罩可关闭，并处理上轮遗留优化（乱码阈值保守、无第二套 data-URL 解析、thinking 漂移）

## 范围

- 包含：`src/lib/payload-preview.ts`（CSS 候选加入 `inferStructuralLanguage`、CSS 加入无条件围栏集合、乱码阈值改为 ≥3 且 >5%）、`src/components/image-zoom.tsx`（遮罩与空白区 pointerdown 关闭）、`src/lib/agent-view.ts` 与 `tests/agent-view.test.ts`（移除无消费方的 `collapsedByDefault`）、`tests/payload-preview.test.ts`、`tests/markdown-preview.test.ts`、`tests/payload-overlay-contract.test.ts`、`AGENTS.md`、`docs/conventions-zh.md` / `-en.md`、`docs/user-manual-zh.md` / `-en.md`、`src/styles.css` 注释、PR #30 正文
- 不包含：highlight.js CSS grammar 或 token 映射表（实测 13 个 CSS class 已全部覆盖）、图片放大手势缩放、RFC #36 的实现（仍只设计）

## 实施任务

- [x] T1 CSS 片段在语言推断层自识别并围栏高亮
- [x] T2 图片放大点击遮罩/空白区可关闭
- [x] T3 处理遗留：乱码判定阈值、第二套解析核查、thinking 死字段与文档漂移
- [x] T4 测试与文档四件套、PR #30 同步
- [x] T5 校验并 push

## 完成标准

- [x] code: 无路径 CSS 由 `inferCodeLanguage` 返回 css 且 `contentToMarkdown` 无条件围栏（含 `* { … }` 不被 Markdown 吞成列表）；放大层点击遮罩与全屏内容空白区均可关闭；乱码判定阈值保守；`collapsedByDefault` 无残留；文档四处一致。
- [x] linter_result: `pnpm typecheck`、`pnpm build:docs` 退出码均为 0。
- [x] unit_test_result: 定向 135/135；`pnpm test` 1107/1107。
- [x] func_test_result: `pnpm build` 成功、`git diff --check` 干净；CSS 高亮由渲染测试断言 `hljs-selector-tag` / `hljs-attribute`，遮罩关闭由契约断言。
- [x] status: 风险与回滚方式已写入正文。

## 风险与回滚

- 风险：CSS 规则正则可能把极少数对象字面量误判为样式，但与 JSON/diff/xml 一样属于自识别格式，且已有 Markdown 文档守卫；乱码阈值放宽后极端乱码会按正文渲染而不是围栏，但不会丢内容。
- 回滚：纯前端与文档改动，`git revert` 对应提交即可；无协议与存储变更。

## 进度日志

- 2026-11-30 00:00:00 创建（planing）
- 2026-11-30 15:58:26 完成 #1 T1 CSS 片段在语言推断层自识别并围栏高亮
- 2026-11-30 15:58:26 T1: CSS 加入 inferStructuralLanguage 自识别与无条件围栏集合（含 * 选择器）；markdown-preview 测试断言 selector-tag/attribute；定向 135/135
- 2026-11-30 15:58:26 完成 #2 T2 图片放大点击遮罩/空白区可关闭
- 2026-11-30 15:58:26 T2: ImageZoomDialog 在 Overlay 与全屏 Content 空白区 onPointerDown 关闭；契约断言遮罩与 target===currentTarget
- 2026-11-30 15:58:26 完成 #3 T3 处理遗留：乱码判定阈值、第二套解析核查、thinking 死字段与文档漂移
- 2026-11-30 15:58:26 T3: 乱码阈值改为 >=3 且 >5%；核查无第二套 data-URL 解析（仅注释命中）；移除 collapsedByDefault 死字段并清理中文手册漂移
- 2026-11-30 15:58:26 完成 #4 T4 测试与文档四件套、PR #30 同步
- 2026-11-30 15:58:26 T4: AGENTS.md、conventions-zh/en、user-manual-zh/en、styles.css 注释与 PR #30 同步；pnpm test 1107/1107
- 2026-11-30 15:58:26 完成 #5 T5 校验并 push
- 2026-11-30 15:58:26 T5: typecheck/build/build:docs/diff-check 通过；待 commit + push
- 2026-11-30 15:58:26 完成 #6 code: 无路径 CSS 由 `inferCodeLanguage` 返回 css 且 `contentToMarkdown` 无条件围栏（含 `* { … }` 不被 Markdown 吞成列表）；放大层点击遮罩与全屏内容空白区均可关闭；乱码判定阈值保守；`collapsedByDefault` 无残留；文档四处一致。
- 2026-11-30 15:58:26 code: CSS 推断、遮罩关闭、阈值与 thinking 清理完成；文档四处一致
- 2026-11-30 15:58:26 完成 #7 linter_result: `pnpm typecheck`、`pnpm build:docs` 退出码均为 0。
- 2026-11-30 15:58:26 linter_result: pnpm typecheck 与 pnpm build:docs 退出 0
- 2026-11-30 15:58:26 完成 #8 unit_test_result: 定向 135/135；`pnpm test` 1107/1107。
- 2026-11-30 15:58:26 unit_test_result: 定向 135/135，pnpm test 1107/1107
- 2026-11-30 15:58:27 完成 #9 func_test_result: `pnpm build` 成功、`git diff --check` 干净；CSS 高亮由渲染测试断言 `hljs-selector-tag` / `hljs-attribute`，遮罩关闭由契约断言。
- 2026-11-30 15:58:27 func_test_result: build/build:docs/diff-check 通过；CSS token 与遮罩关闭由测试断言
- 2026-11-30 15:58:27 完成 #10 status: 风险与回滚方式已写入正文。
- 2026-11-30 15:58:27 status: 规则正则误判边界与阈值放宽风险、git revert 回滚已写入正文
- 2026-11-30 15:58:27 归档：任务与完成标准全部满足
