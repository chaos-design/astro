---
title: mapping 页二轮体验与布局重构
priority: P2
created: 2026-12-18 21:47:17
updated: 2026-12-18 22:01:38
---

# mapping 页二轮体验与布局重构

## 目标

按浏览器批注 1–3 与截图重做 `/mapping/` 页：header 只保留品牌、标题、右侧操作；搜索移到右侧，带 `Cmd/Ctrl+K` 快捷键与结果定位；使用指南改成内联折叠面板；对齐、背景、footer 按根控制台规范收敛；内置事件能查看事件释义与对应原子节点配置；新增规则改为递进式表单并补可视化节点预览。

## 范围

- 包含：`src/mapping-main.tsx`、`src/components/mapping-rules-view.tsx`、`src/components/searchable-picker.tsx`、`src/styles.css`、`tests/mapping-view-config.test.ts`、`tests/header-hover-hints-contract.test.ts`；新增 `src/config/mapping-copy.ts`（17 条规范事件中文注释）、`src/components/mapping-node-preview.tsx`（节点配置预览）、`src/components/mapping-search.tsx`（搜索对话框）。
- 包含：保留 `shared/mapping-rules.cjs` 作为规则/内置表真源；保留 `MappingRulesView` 为控制台与独立页共用；保留 `SearchablePicker` 为控制台 AgentSelect 与来源下拉共用。
- 不包含：不改 `shared/mapping-rules.cjs` 规则语义、服务端 API、运行状态 / 异常分类 / N LIVE；不改根控制台 `app.tsx` 的搜索对话框业务；不新增文档页（`docs/index.md` 与 `site/src/docs.ts` 保持现状）；不做提交或推送。

## 实施任务

- [x] 在 `src/mapping-main.tsx` 删除 header 中央 `mapping-page__api` 与居中 `InputGroup`；右侧新增 `history-search-trigger` 风格搜索按钮 + `⌘ + K` kbd，并在 window keydown 上注册 `Cmd/Ctrl+K` 切换；新增 `src/components/mapping-search.tsx` 用 Radix Dialog 列出事件、原子、来源结果（键盘上下/回车），选中后回写 `query`/展示模式并滚动到对应行。
- [x] 删除 `Sheet` 形式的指南；`src/mapping-main.tsx` 用 header 按钮 `aria-expanded` 控制 header 下方内联 `<section className="mapping-guide">`，三列步骤默认收起，打开时把内容推入布局而非覆盖；更新契约测试为「无 Sheet/抽屉/弹窗指南 + 有内联 section」。
- [x] `src/styles.css` 统一：header 两栏（brand 左、actions 右）与控制台 `studio-header` 同高同背景；三列列头等高、模式切换行等高、表格头吸顶背景用 `--panel`；删除 footer 长文案，仅保留右侧来源卡中的一行必要说明；修正编辑器表单 label/输入框/下拉宽度错位。
- [x] 新增 `src/config/mapping-copy.ts`：导出 `canonicalEventNotes: Record<string,string>`，为 `CANONICAL_EVENT_NAMES` 17 项逐条写明「事件含义 + 画布落点」；测试断言 17 项全覆盖且无额外键。
- [x] `src/components/mapping-node-preview.tsx`：按 `getAtomPlatformConfig().atoms` 渲染节点配置卡（label/key/kind/layer/section/description/input→output）；内置配置 tab 事件行可点选，右侧/下方展示所选事件释义与生效原子节点预览；事件说明在规则表 tooltip/副文本可见。
- [x] `src/components/mapping-rules-view.tsx` 的 FormEditor 改成 1 触发事件、2 目标原子、3 可选条件/保存的递进卡片：每步一行标题+说明+控件，步骤 2 内嵌 `MappingNodePreview`；新增规则自动滚动并聚焦；JSON 源码保留为「高级」tab，默认表单。
- [x] `tests/mapping-view-config.test.ts` 与 `tests/header-hover-hints-contract.test.ts` 更新/新增断言；`./node_modules/.bin/tsc --noEmit`、`node --test tests/*.test.*`（或 `node --test`）、`./node_modules/.bin/vite build`、`node scripts/verify-console-build.mjs`；本地静态服务 + headless Chrome CDP 截图核对 header、指南、搜索、内置配置、编辑表单。

## 完成标准

- [x] code: 7 项实施任务全部完成；无占位符残留；API 地址与居中搜索、Sheet 指南、footer 长文案均已移除；事件注释与节点预览有唯一实现。
- [x] linter_result: `./node_modules/.bin/tsc --noEmit` 与 `./node_modules/.bin/tsc -p site/tsconfig.json --noEmit` 退出码 0。
- [x] unit_test_result: 相关 mapping/header 契约用例全绿；`node --test tests/*.test.*` 全量执行并记录失败项；既有安装/沙箱与偶发服务端用例单独列出并与本次前端改动区分。
- [x] func_test_result: `vite build` + `verify-console-build.mjs` 退出码 0；CDP 截图确认 `/mapping/` 页面按批注呈现，搜索快捷键与指南开关可操作。
- [x] status: 剩余风险、未做提交/推送状态与回滚方式写入本文件。

## 风险与回滚

- 风险：搜索对话框若在静态 GitHub Pages 上选择结果，`query` 仅过滤当前视图内置表，不修改服务端规则；事件注释来自事件协议文档的人写摘要，需与 17 项白名单测试同步。
- 风险：节点预览读取 `getAtomPlatformConfig().atoms`，若未来原子 id 改名，预览缺失字段；用 fallback 文案而非崩溃。
- 回滚：本次仅改前端源码/样式与测试；`git diff` 逐文件回退即可。已 push 的基线 `e85fac4` 不受影响；本轮不做提交/推送。

## 进度日志

- 2026-12-18 21:47:17 创建（planing）
- 2026-12-18 21:50:00 补齐范围、实施任务、完成标准、风险与回滚；按 README 修正 lint/test 命令
- 2026-12-18 21:51:41 完成 #1 在 `src/mapping-main.tsx` 删除 header 中央 `mapping-page__api` 与居中 `InputGroup`；右侧新增 `history-search-trigger` 风格搜索按钮 + `⌘ + K` kbd，并在 window keydown 上注册 `Cmd/Ctrl+K` 切换；新增 `src/components/mapping-search.tsx` 用 Radix Dialog 列出事件、原子、来源结果（键盘上下/回车），选中后回写 `query`/展示模式并滚动到对应行。
- 2026-12-18 21:51:41 完成 #2 删除 `Sheet` 形式的指南；`src/mapping-main.tsx` 用 header 按钮 `aria-expanded` 控制 header 下方内联 `<section className="mapping-guide">`，三列步骤默认收起，打开时把内容推入布局而非覆盖；更新契约测试为「无 Sheet/抽屉/弹窗指南 + 有内联 section」。
- 2026-12-18 21:51:41 完成 #3 `src/styles.css` 统一：header 两栏（brand 左、actions 右）与控制台 `studio-header` 同高同背景；三列列头等高、模式切换行等高、表格头吸顶背景用 `--panel`；删除 footer 长文案，仅保留右侧来源卡中的一行必要说明；修正编辑器表单 label/输入框/下拉宽度错位。
- 2026-12-18 21:51:41 完成 #4 新增 `src/config/mapping-copy.ts`：导出 `canonicalEventNotes: Record<string,string>`，为 `CANONICAL_EVENT_NAMES` 17 项逐条写明「事件含义 + 画布落点」；测试断言 17 项全覆盖且无额外键。
- 2026-12-18 21:51:41 完成 #5 `src/components/mapping-node-preview.tsx`：按 `getAtomPlatformConfig().atoms` 渲染节点配置卡（label/key/kind/layer/section/description/input→output）；内置配置 tab 事件行可点选，右侧/下方展示所选事件释义与生效原子节点预览；事件说明在规则表 tooltip/副文本可见。
- 2026-12-18 21:51:41 完成 #6 `src/components/mapping-rules-view.tsx` 的 FormEditor 改成 1 触发事件、2 目标原子、3 可选条件/保存的递进卡片：每步一行标题+说明+控件，步骤 2 内嵌 `MappingNodePreview`；新增规则自动滚动并聚焦；JSON 源码保留为「高级」tab，默认表单。
- 2026-12-18 21:51:41 mapping-main/view/search/copy/node-preview 与样式已改；tsc --noEmit 退出0；mapping-view-config 15/15 通过
- 2026-12-18 22:00:38 完成 #7 `tests/mapping-view-config.test.ts` 与 `tests/header-hover-hints-contract.test.ts` 更新/新增断言；`./node_modules/.bin/tsc --noEmit`、`node --test tests/*.test.*`（或 `node --test`）、`./node_modules/.bin/vite build`、`node scripts/verify-console-build.mjs`；本地静态服务 + headless Chrome CDP 截图核对 header、指南、搜索、内置配置、编辑表单。
- 2026-12-18 22:00:38 tsc 双工程退出0；mapping+header 20/20；全量 1223 tests 1203 pass/20 fail（18 既有安装沙箱，2 偶发 session-capture fetch failed，单独复跑通过）；vite build + verify 退出0；CDP errors=[]，shortcut searchOpen=true，guide false→true，footer/api=false
- 2026-12-18 22:00:57 完成 #8 code: 7 项实施任务全部完成；无占位符残留；API 地址与居中搜索、Sheet 指南、footer 长文案均已移除；事件注释与节点预览有唯一实现。
- 2026-12-18 22:00:57 完成 #9 linter_result: `./node_modules/.bin/tsc --noEmit` 与 `./node_modules/.bin/tsc -p site/tsconfig.json --noEmit` 退出码 0。
- 2026-12-18 22:00:57 完成 #10 unit_test_result: 相关 mapping/header 契约用例全绿；`node --test tests/*.test.*` 全量执行并记录失败项；既有安装/沙箱与偶发服务端用例单独列出并与本次前端改动区分。
- 2026-12-18 22:00:57 完成 #11 func_test_result: `vite build` + `verify-console-build.mjs` 退出码 0；CDP 截图确认 `/mapping/` 页面按批注呈现，搜索快捷键与指南开关可操作。
- 2026-12-18 22:00:57 完成 #12 status: 剩余风险、未做提交/推送状态与回滚方式写入本文件。
- 2026-12-18 22:00:57 code: e85fac4 基线后 7/7 任务完成；lint: tsc --noEmit + site tsc 退出0；unit: 20/20 相关，全量失败已记录；func: build/verify/CDP 通过；status: 风险与回滚已写入，未提交/推送
- 2026-12-18 22:01:38 归档：任务与完成标准全部满足
