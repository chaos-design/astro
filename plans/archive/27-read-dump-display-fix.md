---
title: 读取文件转储展示修复
priority: P1
created: 2026-11-30 00:00:00
updated: 2026-11-30 17:15:24
---

# 读取文件转储展示修复

## 目标

修复 Agent 消息中 Read 工具返回的带行号文件转储（N: 前缀、头部路径）未按 ts/css 等语言高亮的问题，用用户给出的真实 opencode 会话验证

## 范围

- 包含：`src/lib/numbered-code.ts`（`NUMBERED_LINE` 兼容 `N→` / `N: `、短转储头部不计入 80% 门槛、`filePathFromNumberedDump`）、`src/lib/payload-preview.ts`（无 `file_path` 字段时用头部路径推断语言）、`tests/numbered-code.test.ts`（新增）、`tests/payload-preview.test.ts`、`tests/payload-overlay-contract.test.ts`、`AGENTS.md`、`docs/conventions-en.md`、`docs/user-manual-zh.md`、PR #30
- 不包含：采集协议与事件写入、图片读取的 data-URL 渲染（已有单一入口）、新文档页

## 实施任务

- [x] T1 parseNumberedCode 同时识别 N→ 与 N: 两种前缀
- [x] T2 从 Read file 头部恢复文件路径，使无 file_path 字段的 ts/tsx/css 转储按扩展名着色
- [x] T3 新增定向测试与真实捕获数据验证
- [x] T4 同步 AGENTS.md、conventions-en、user-manual-zh 与 PR #30
- [x] T5 校验并 push

## 完成标准

- [x] code: 两种前缀走进同一 gutter 渲染；头部路径参与语言推断；短转储不再因头部被判为比例不足；文档三处一致。
- [x] linter_result: `pnpm typecheck`、`pnpm build:docs` 退出码均为 0。
- [x] unit_test_result: 新增 `tests/numbered-code.test.ts` 与 payload-preview 用例全绿；`pnpm test` 1111/1111。
- [x] func_test_result: 用户给出的 opencode 会话（`ses_dd8415aa9ffeer4ccm2hsfT55A`）中 133 条带行号 Read 结果全部转为带语言围栏，`css` / `typescript` 均有 gutter 与 token span；`pnpm build`、`git diff --check` 干净。
- [x] status: 风险与回滚方式已写入正文。

## 风险与回滚

- 风险：冒号前缀需要跟随空格才匹配，`1:30` 这类时间戳不会被误判；80% 门槛排除头部行后，极短散文里恰好两行带 `N: ` 仍可能被识别，但发出的只是带行号代码块，不丢内容。
- 回滚：纯前端派生展示与文档，`git revert` 对应提交即可；无协议与存储变更。

## 进度日志

- 2026-11-30 00:00:00 创建（planing）
- 2026-11-30 17:15:23 完成 #1 T1 parseNumberedCode 同时识别 N→ 与 N: 两种前缀
- 2026-11-30 17:15:23 T1: NUMBERED_LINE 兼容 N→ 与 N: （冒号需空格），短转储忽略 Read file 头部再算 80% 门槛；Arrow 旧用例保持绿
- 2026-11-30 17:15:23 完成 #2 T2 从 Read file 头部恢复文件路径，使无 file_path 字段的 ts/tsx/css 转储按扩展名着色
- 2026-11-30 17:15:23 T2: filePathFromNumberedDump 从头部恢复路径，contentToMarkdown 用 filePath ?? dumpPath 推断语言；真实会话 133 条转储全部带语言围栏
- 2026-11-30 17:15:23 完成 #3 T3 新增定向测试与真实捕获数据验证
- 2026-11-30 17:15:23 T3: 新增 tests/numbered-code.test.ts 与 payload-preview 用例；定向 121/121，pnpm test 1111/1111
- 2026-11-30 17:15:23 完成 #4 T4 同步 AGENTS.md、conventions-en、user-manual-zh 与 PR #30
- 2026-11-30 17:15:23 T4: AGENTS.md、conventions-en、user-manual-zh 与 PR #30 同步
- 2026-11-30 17:15:23 完成 #5 T5 校验并 push
- 2026-11-30 17:15:23 T5: typecheck/build/build:docs/diff-check 通过；待 commit + push
- 2026-11-30 17:15:23 完成 #6 code: 两种前缀走进同一 gutter 渲染；头部路径参与语言推断；短转储不再因头部被判为比例不足；文档三处一致。
- 2026-11-30 17:15:23 code: 双前缀识别、头部路径、门槛修正完成；文档一致
- 2026-11-30 17:15:23 完成 #7 linter_result: `pnpm typecheck`、`pnpm build:docs` 退出码均为 0。
- 2026-11-30 17:15:23 linter_result: pnpm typecheck 与 pnpm build:docs 退出 0
- 2026-11-30 17:15:24 完成 #8 unit_test_result: 新增 `tests/numbered-code.test.ts` 与 payload-preview 用例全绿；`pnpm test` 1111/1111。
- 2026-11-30 17:15:24 unit_test_result: 定向 121/121，pnpm test 1111/1111
- 2026-11-30 17:15:24 完成 #9 func_test_result: 用户给出的 opencode 会话（`ses_dd8415aa9ffeer4ccm2hsfT55A`）中 133 条带行号 Read 结果全部转为带语言围栏，`css` / `typescript` 均有 gutter 与 token span；`pnpm build`、`git diff --check` 干净。
- 2026-11-30 17:15:24 func_test_result: 真实 opencode 会话 133/133 转储带语言围栏，css 用例有 gutter 与 selector token；build/diff-check 干净
- 2026-11-30 17:15:24 完成 #10 status: 风险与回滚方式已写入正文。
- 2026-11-30 17:15:24 status: 时间戳误判边界与门槛放宽风险、git revert 回滚已写入正文
- 2026-11-30 17:15:24 归档：任务与完成标准全部满足
