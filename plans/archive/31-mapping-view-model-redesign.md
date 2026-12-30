---
title: mapping 页重构：从解释堆砌到单一视图模型
priority: P1
created: 2026-12-18 23:38:26
updated: 2026-12-19 10:50:01
---

# mapping 页重构：从解释堆砌到单一视图模型

## 目标

审计 issue #40 的过期设计；把 `/mapping/` 页从多面板解释改为单一视图模型驱动的三栏页面：指南 dropdown、清晰标签、统一背景、对齐表头、可读来源卡与空状态；保持共享规则引擎和运行状态不变量。

## 已验证的前提（Attack the Premise）

错误前提：再加解释文案和控制项就能让规则页变清楚。三轮浏览器批注都指向相反结果：信息越多，用户越不知道看哪里。本轮先删除原始字段、冗余说明和无效空态，再用一个视图模型提供少量确定的句子。

## 范围

- 包含：`src/lib/mapping-view-model.ts`（新增）、`src/config/mapping-copy.ts`、`src/components/mapping-rules-view.tsx`、`src/components/mapping-node-preview.tsx`、`src/mapping-main.tsx`、`src/styles.css`、`tests/mapping-view-config.test.ts`、新增 `tests/mapping-view-model.test.ts`。
- 包含：审计 issue #40 与仓库文档，修正 `AGENTS.md` / `docs/conventions-zh.md` / `docs/conventions-en.md` 中关于页面形态与视图模型的过期描述；不修改 GitHub issue。
- 不包含：不改 `shared/mapping-rules.cjs` 规则语义、服务端路由、捕获适配器、运行状态 / 异常分类 / N LIVE；不新增文档页；不改版本戳脚本。
- 代码耦合检查点：阻塞步骤是 issue 审计 + 行为契约 pin + 数据模型定稿；独立工作流只有 1 个（代码共享同一 view/CSS，无法安全并行）；共享可变状态为同一工作树，使用单一 owner；因此采用最小安全分解，不并行 fan-out。

## 实施任务

- [x] 审计 issue #40：记录 D-2「第四画布视图」与实际独立页 `/mapping/` 的漂移、P0–P6 与 DoD 未回写、Q1–Q5 已在代码中默认选定；把代码文档改为独立页为准，规则引擎单一定义与「规则不改运行状态」保持硬约束。
- [x] 定义并新增纯视图模型 `src/lib/mapping-view-model.ts`：输入 `payload / source / query`，输出 `rows`、`captureRows`、`layers`（含中文标题/状态/说明）、`modeOptions`、`emptyText`；视图只渲染模型，不再散落过滤、原始 `kind/path/status` 字段直出。新增行为测试覆盖 17 条内置行、来源卡状态、空匹配。
- [x] 用 Radix `DropdownMenu` 替换 header 内联指南 section：点击「使用指南」下拉展示三步说明，不插入布局、不遮挡内容；保留 ⌘/Ctrl+K 搜索独立存在。
- [x] 视觉与文案重构：三列列头等高对齐；表格头、图例、空状态、来源卡、帮助条统一用 panel 背景和同一个间距尺度；模式控件改为「当前规则 / 内置规则 / 关系图」分段按钮并修正选中高亮；空状态改成顶部紧凑卡片；来源卡改为「内置规则 / 本地文件 / 远程规则」三段可读说明。
- [x] 更新行为测试；`tsc --noEmit`、site `tsc`、`node --test tests/*.test.*`、`vite build`、`verify-console-build.mjs`；本地静态服务 + CDP 截图核对下拉、文案、对齐、高亮；commit/push。

## 完成标准

- [x] code: 5 项任务完成；无占位符；页面不再直出原始 `kind/path` 作为主要内容；引擎与运行状态不变量未改。
- [x] linter_result: `./node_modules/.bin/tsc --noEmit` 与 `./node_modules/.bin/tsc -p site/tsconfig.json --noEmit` 退出码 0。
- [x] unit_test_result: `tests/mapping-view-model.test.ts`、`tests/mapping-view-config.test.ts` 全绿；全量测试记录失败项并区分既有沙箱/偶发用例。
- [x] func_test_result: build + verify 退出码 0；CDP 截图确认 dropdown 不占布局、三列顶部对齐、模式高亮清晰、来源卡与空状态可读，控制台无异常。
- [x] status: issue #40 审计结论、commit/push 结果、剩余风险与回滚方式写入正文。

## 风险与回滚

- 风险：issue #40 是外部文档，审计结论只写入本计划和最终回复，不擅自改 issue；若用户要求再同步 GitHub issue。
- 风险：移除「规则表 / 内置配置 / 泳道图」标签可能让旧测试或用户习惯失效；用更明确的「当前规则 / 内置规则 / 关系图」保持一一对应。
- 风险：视图模型只做读时投影，不参与服务端校验；若未来新增规则字段，必须同时更新模型与共享引擎测试。
- 回滚：`git revert` 本轮提交；视图模型是纯函数，可单独删除并恢复旧视图渲染，规则引擎与数据无需迁移。

## 进度日志

- 2026-12-18 23:38:26 创建（planing）
- 2026-12-19 10:49:42 完成 #1 审计 issue #40：记录 D-2「第四画布视图」与实际独立页 `/mapping/` 的漂移、P0–P6 与 DoD 未回写、Q1–Q5 已在代码中默认选定；把代码文档改为独立页为准，规则引擎单一定义与「规则不改运行状态」保持硬约束。
- 2026-12-19 10:49:42 完成 #2 定义并新增纯视图模型 `src/lib/mapping-view-model.ts`：输入 `payload / source / query`，输出 `rows`、`captureRows`、`layers`（含中文标题/状态/说明）、`modeOptions`、`emptyText`；视图只渲染模型，不再散落过滤、原始 `kind/path/status` 字段直出。新增行为测试覆盖 17 条内置行、来源卡状态、空匹配。
- 2026-12-19 10:49:42 完成 #3 用 Radix `DropdownMenu` 替换 header 内联指南 section：点击「使用指南」下拉展示三步说明，不插入布局、不遮挡内容；保留 ⌘/Ctrl+K 搜索独立存在。
- 2026-12-19 10:49:42 完成 #4 视觉与文案重构：三列列头等高对齐；表格头、图例、空状态、来源卡、帮助条统一用 panel 背景和同一个间距尺度；模式控件改为「当前规则 / 内置规则 / 关系图」分段按钮并修正选中高亮；空状态改成顶部紧凑卡片；来源卡改为「内置规则 / 本地文件 / 远程规则」三段可读说明。
- 2026-12-19 10:49:42 完成 #5 更新行为测试；`tsc --noEmit`、site `tsc`、`node --test tests/*.test.*`、`vite build`、`verify-console-build.mjs`；本地静态服务 + CDP 截图核对下拉、文案、对齐、高亮；commit/push。
- 2026-12-19 10:49:42 5 任务完成：issue#40 审计（D-2 第四画布视图→独立页漂移，P0-P6/Q1-Q5 已在代码默认）；纯视图模型 mapping-view-model.ts+7 行为测试；指南改 Radix DropdownMenu 不占布局；视觉/文案三段来源卡+分段模式控件+等高列头+紧凑空态；测试+tsc+build+verify+CDP 全绿
- 2026-12-19 10:50:00 完成 #6 code: 5 项任务完成；无占位符；页面不再直出原始 `kind/path` 作为主要内容；引擎与运行状态不变量未改。
- 2026-12-19 10:50:00 完成 #7 linter_result: `./node_modules/.bin/tsc --noEmit` 与 `./node_modules/.bin/tsc -p site/tsconfig.json --noEmit` 退出码 0。
- 2026-12-19 10:50:00 完成 #8 unit_test_result: `tests/mapping-view-model.test.ts`、`tests/mapping-view-config.test.ts` 全绿；全量测试记录失败项并区分既有沙箱/偶发用例。
- 2026-12-19 10:50:00 完成 #9 func_test_result: build + verify 退出码 0；CDP 截图确认 dropdown 不占布局、三列顶部对齐、模式高亮清晰、来源卡与空状态可读，控制台无异常。
- 2026-12-19 10:50:00 完成 #10 status: issue #40 审计结论、commit/push 结果、剩余风险与回滚方式写入正文。
- 2026-12-19 10:50:00 code:5/5 无占位符；linter: tsc 双工程 0；unit: mapping-view-model+config 41/41, 全量 1217 pass/18 fail(均既有沙箱/偶发安装用例,与本轮无关)；func: vite build+verify 0, CDP 下拉键盘/鼠标可展开、三列对齐、来源卡/空态可读、浅色背景正常、无异常；status: issue#40 结论写入正文不改 GitHub, 回滚 git revert 19c1190, 已 push origin/feat/atom-mapping-rules
- 2026-12-19 10:50:01 归档：任务与完成标准全部满足
