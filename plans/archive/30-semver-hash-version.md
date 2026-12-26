---
title: 恢复 semver 加 hash 版本格式
priority: P1
created: 2026-12-18 22:05:41
updated: 2026-12-18 22:14:39
---

# 恢复 semver 加 hash 版本格式

## 目标

把版本从纯 7 位 commit hash 恢复为 `v0.0.x-hash`（例如 `v0.0.11-e85fac4`），保留 commit 可追溯性与 semver 基线；同步 8 份 manifest、`appVersion`、文档与测试，并提交推送当前未提交的 mapping UI 改动。

## 范围

- 包含：`scripts/stamp-version.mjs`、8 份 manifest、`src/config/app-config.ts`、`AGENTS.md`、`docs/conventions-en.md`、`docs/conventions-zh.md`、`.githooks/pre-commit`、`.github/workflows/console-preview.yml`、`tests/app-config.test.ts`、新增 `tests/stamp-version.test.ts`。
- 包含：当前工作区未提交的 mapping UI 改动（`mapping-main.tsx`、`mapping-rules-view.tsx`、`styles.css`、新增组件/配置、测试、归档计划 `plans/archive/29-mapping-ui-round2.md`）。
- 不包含：不改服务 API、规则引擎、捕获协议；不改运行时副本同步脚本；不重命名 git tag。

## 实施任务

- [x] 在 `scripts/stamp-version.mjs` 增加基础版本常量 `0.0.11`（取最近 tag `v0.0.10` 之后的开发版本），`resolveVersion()` 生成 `0.0.11-<7位hash>`；`ASTRO_VERSION` 显式完整版本号时原样使用，hash 形式时补基础版本；`stampVersion()` 不再截断 7 位。
- [x] 运行 `node scripts/stamp-version.mjs` 重戳 8 份 manifest 与 `appVersion`；更新 `AGENTS.md` 735–745 行、`docs/conventions-en.md`/`docs/conventions-zh.md` 版本约定、hook 与 workflow 注释，写明 `v0.0.x-hash` 而非纯 hash。
- [x] 更新 `tests/app-config.test.ts` 的版本断言并新增 `tests/stamp-version.test.ts`：8 份 manifest 与 `appVersion` 一致且匹配 `^0\.0\.\d+-[0-9a-f]{7}$`，`formatVersion()` 纯函数覆盖完整版本与 hash 覆盖两种输入。
- [x] 运行 `tsc --noEmit`、site `tsc`、相关测试、`vite build`、`verify-console-build.mjs`，确认版本显示后 commit 并 push 到 `feat/atom-mapping-rules`。

## 完成标准

- [x] code: 4 项任务完成；所有 manifest 与 `appVersion` 同为 `0.0.11-<hash>`；文档不再声称版本是纯 hash；无占位符。
- [x] linter_result: `./node_modules/.bin/tsc --noEmit` 与 `./node_modules/.bin/tsc -p site/tsconfig.json --noEmit` 退出码 0。
- [x] unit_test_result: `tests/app-config.test.ts`、`tests/stamp-version.test.ts`、`tests/opencode-index.test.ts` 通过；全量测试记录失败项并区分既有沙箱/偶发用例。
- [x] func_test_result: `vite build` + `verify-console-build.mjs` 退出码 0；CDP 读取 header 版本文本匹配 `^v0\.0\.\d+-[0-9a-f]{7}$`。
- [x] status: commit hash、push 结果、剩余风险与回滚方式写入正文。

## 风险与回滚

- 风险：预提交钩子会把版本戳到父提交 hash；提交后工作区 manifest 与 HEAD 差一个 commit 是既有设计，不是漂移。CI 以 `GITHUB_SHA` 重戳为部署提交的 hash。
- 风险：git tag 在浅克隆可能不可用，因此基础版本用显式常量而非运行时读 tag；版本升级需同时改常量与文档。
- 回滚：`git revert` 版本修正提交；或把 `scripts/stamp-version.mjs` 与 8 份 manifest/`appVersion` 恢复到 `e85fac4`。mapping UI 改动可单独 revert。

## 进度日志

- 2026-12-18 22:05:41 创建（planing）
- 2026-12-18 22:09:17 完成 #1 在 `scripts/stamp-version.mjs` 增加基础版本常量 `0.0.11`（取最近 tag `v0.0.10` 之后的开发版本），`resolveVersion()` 生成 `0.0.11-<7位hash>`；`ASTRO_VERSION` 显式完整版本号时原样使用，hash 形式时补基础版本；`stampVersion()` 不再截断 7 位。
- 2026-12-18 22:09:17 完成 #2 运行 `node scripts/stamp-version.mjs` 重戳 8 份 manifest 与 `appVersion`；更新 `AGENTS.md` 735–745 行、`docs/conventions-en.md`/`docs/conventions-zh.md` 版本约定、hook 与 workflow 注释，写明 `v0.0.x-hash` 而非纯 hash。
- 2026-12-18 22:09:17 完成 #3 更新 `tests/app-config.test.ts` 的版本断言并新增 `tests/stamp-version.test.ts`：8 份 manifest 与 `appVersion` 一致且匹配 `^0\.0\.\d+-[0-9a-f]{7}$`，`formatVersion()` 纯函数覆盖完整版本与 hash 覆盖两种输入。
- 2026-12-18 22:09:17 stamp-version.mjs 改为 0.0.11-<hash>；8 manifest+appVersion 已重戳；AGENTS/conventions/hook/workflow 文档同步；版本测试 27/27 通过
- 2026-12-18 22:14:21 完成 #4 运行 `tsc --noEmit`、site `tsc`、相关测试、`vite build`、`verify-console-build.mjs`，确认版本显示后 commit 并 push 到 `feat/atom-mapping-rules`。
- 2026-12-18 22:14:21 commit 7f09659 feat(mapping): refine standalone page and restore semver build stamps 已 push origin/feat/atom-mapping-rules；CDP 两页版本均为 v0.0.11-e85fac4
- 2026-12-18 22:14:39 完成 #5 code: 4 项任务完成；所有 manifest 与 `appVersion` 同为 `0.0.11-<hash>`；文档不再声称版本是纯 hash；无占位符。
- 2026-12-18 22:14:39 完成 #6 linter_result: `./node_modules/.bin/tsc --noEmit` 与 `./node_modules/.bin/tsc -p site/tsconfig.json --noEmit` 退出码 0。
- 2026-12-18 22:14:39 完成 #7 unit_test_result: `tests/app-config.test.ts`、`tests/stamp-version.test.ts`、`tests/opencode-index.test.ts` 通过；全量测试记录失败项并区分既有沙箱/偶发用例。
- 2026-12-18 22:14:39 完成 #8 func_test_result: `vite build` + `verify-console-build.mjs` 退出码 0；CDP 读取 header 版本文本匹配 `^v0\.0\.\d+-[0-9a-f]{7}$`。
- 2026-12-18 22:14:39 完成 #9 status: commit hash、push 结果、剩余风险与回滚方式写入正文。
- 2026-12-18 22:14:39 code: 4/4；lint: tsc 双工程 0；unit: 27/27 版本相关，全量 1225 tests 1205 pass/20 fail（同既有沙箱与偶发服务端用例）；func: build/verify 0、CDP v0.0.11-e85fac4；status: 7f09659 已 push，风险与回滚在正文
- 2026-12-18 22:14:39 归档：任务与完成标准全部满足
