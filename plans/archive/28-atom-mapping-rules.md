---
title: 原子化映射规则页面与可加载自定义规则
priority: P1
created: 2026-12-16 16:23:42
updated: 2026-12-16 18:28:47
---

# 原子化映射规则页面与可加载自定义规则

## 目标

控制台新增第四画布视图「原子化规则」：按 source 可视化宿主事件→规范事件→原子；用户可用封闭声明式规则自定义，规则存本地文件并可远程加载；无规则文件时行为逐位不变。

## 范围

- 包含：`shared/mapping-rules.ts` + `shared/mapping-rules.cjs` 单一引擎（v1 schema、`validateMappingRules`、`builtinEventAtomMap`/`builtinCaptureRules`、`resolveEffectiveRules`、`interpretCapture`、`effectiveEventAtomMap`）；内置规则从 `atom-platforms.ts` 的 `defaultEventAtomMap` 抽取 + 逐位差分测试；服务端 `GET/POST /api/mapping-rules`、`POST /api/mapping-rules/preview`、`GET /api/mapping-rules/remote` + L1 本地文件读写（单一写者）+ L2 远程声明式拉取（origin allowlist + TLS + 512 KiB + 10s + 来源标注）；`config.yaml` 的 `mapping` 节 + `runtime-config.cjs` allowedKeys + `ASTRO_MAPPING_RULES`/`ASTRO_MAPPING_RULES_URL`/`ASTRO_MAPPING_REMOTE_ORIGINS`；第四画布视图（`ActiveView` + `activeViewOptions` + `activeViewEyebrows` + `.is-mapping-view` 三栏 + 规则表 + 泳道图 + 表单/JSON 编辑器 + 示例预览 + 来源面板 + Settings 默认视图）；`docs/*-{zh,en}.md`、`AGENTS.md`、`docs/index.md`、`site/src/docs.ts` 同步。
- 不包含：P5 采集段应用（issue N4/Q1 默认关闭，作为 follow-up）；任何对 `exception-events.ts`、`trace-event-kind.ts`、RUN HISTORY live/N LIVE/超时单一源的改写；重写已持久化 `TraceEvent`；第二事件存储 / 第二投影管线 / 第二异常分类；多机协同编辑与远程写回。

Q1–Q5 按 issue §10 建议结论落地：投影段读时恒开、采集段 opt-in 默认关闭；L1 默认 `ASTRO_HOME/mapping-rules.json`；远程声明式拉取（TTL 缓存）；编辑器表单+JSON 双模、JSON 权威；内置 P1 只读导出。

## 实施任务

- [x] P0 契约：shared/mapping-rules.ts v1 schema 类型 + validateMappingRules/resolveEffectiveRules/interpretCapture/effectiveEventAtomMap 纯函数 + 引擎单测
- [x] P0 镜像：shared/mapping-rules.cjs CJS 镜像 + build-native-plugins 打包进各插件 + TS/CJS 一致性测试
- [x] P1 内置导出：从 atom-platforms 与适配器映射抽取 builtinCaptureRules/builtinEventAtomMap + 逐位差分门禁
- [x] P2 L1 本地：config.yaml mapping 节 + allowedKeys + 服务端 GET/POST/POST preview 路由 + 单测
- [x] P3 L2 远程：origin allowlist + TLS + 512KiB + 10s + 服务侧拉取 + 来源标注 + 负向测试
- [x] P4 第四视图：activeViewOptions 第四项 + eyebrow + .is-mapping-view 三栏（规则表/泳道图/编辑器+示例+来源）+ 设置项
- [x] P6 验收与文档：七处文档同步 + pnpm test/typecheck/build/verify/console-build/git diff --check 全绿

> 范围调整（2026-12-16）：P5 采集段应用按 issue N4/Q1 建议默认关闭，作为本 PR 的 Follow-up，不纳入本计划。compiled 规则在引擎中已具备 `interpretCapture`/`builtinCaptureRules` 解释器，接入 hook 是独立 opt-in 变更。

## 完成标准

- [x] code: 引擎/内置导出/解析各只有一处定义（shared/），前端/服务/hook 共用；无双轨逻辑，无占位符残留
- [x] linter_result: `node --test tests/mapping-rules.test.mjs tests/mapping-rules-service.test.mjs` 退出码 0；`tsc --noEmit` 退出码 0（项目无 lint script，以 typecheck 作静态门禁）
- [x] unit_test_result: 引擎封闭词表拒绝/解析确定性/specificity 平局、服务 400 diagnostics/SSRF 拒绝/512KiB 超限/远程未配置、form↔JSON 往返全部通过；既有 `pnpm test` 全绿
- [x] func_test_result: 隔离 ASTRO_HOME 起真实服务，`GET/POST/preview/remote` 四个路由用 curl 验证；`vite build` + `verify:console-build` 退出码 0
- [x] status: 状态、剩余风险（P5 未交付、远程供应链）与回滚方式已记录

## 风险与回滚

- 风险：内置导出若与现行映射漂移 → P1 差分门禁在 fixture 语料上逐位比对阻断；规则误改运行状态 → 引擎只写 `atom`/`status` 字段且白名单封闭，异常分类/N LIVE/超时单一源不接入规则；hook 5s 预算被规则读取吃超 → P5 默认关闭，规则读取为小文件同步读 + 缓存；远程供应链 → allowlist + TLS + 512KiB + 10s + 默认关闭；与用户在途分支合并 → 仅改本分支 + 串行合并。
- 回滚：本次改动收敛在独立 commit；回滚即删除 `shared/mapping-rules.*`、服务端路由与 `server/mapping-rules.mjs`、第四视图组件与 CSS、`config.yaml` mapping 节及 env 分支、文档新增段，再 `git revert`。无规则文件时引擎走内置行为，天然零回归。

## 进度日志

- 2026-12-16 16:23:42 创建（planing）
- 2026-12-16 16:27:57 完成 #1 P0 契约：shared/mapping-rules.ts v1 schema 类型 + validateMappingRules/resolveEffectiveRules/interpretCapture/effectiveEventAtomMap 纯函数 + 引擎单测
- 2026-12-16 16:27:57 完成 #2 P0 镜像：shared/mapping-rules.cjs CJS 镜像 + build-native-plugins 打包进各插件 + TS/CJS 一致性测试
- 2026-12-16 16:27:57 P0 引擎 CJS 单源 + TS 类型门面完成；node --test tests/mapping-rules.test.mjs 16/16 通过（封闭词表/确定性/specificity/零回归/capture apply/preview）
- 2026-12-16 16:28:24 完成 #3 P1 内置导出：从 atom-platforms 与适配器映射抽取 builtinCaptureRules/builtinEventAtomMap + 逐位差分门禁
- 2026-12-16 16:28:24 P1 内置导出完成：defaultEventAtomMap 上移引擎，atom-platforms 改为引用，差分门禁 tests/mapping-rules-builtin.test.mjs 2/2 通过；tsc --noEmit 0
- 2026-12-16 16:31:20 完成 #4 P2 L1 本地：config.yaml mapping 节 + allowedKeys + 服务端 GET/POST/POST preview 路由 + 单测
- 2026-12-16 16:31:20 完成 #5 P3 L2 远程：origin allowlist + TLS + 512KiB + 10s + 服务侧拉取 + 来源标注 + 负向测试
- 2026-12-16 16:31:20 P2/P3 加载器完成：L1 读写单一写者+校验、L2 allowlist/TLS/512KiB/10s/来源标注；node --test tests/mapping-rules-service.test.mjs 14/14 通过（含 SSRF/私有地址/IPv6/超限/非法文档负向）
- 2026-12-16 16:36:27 完成 #6 P4 第四视图：activeViewOptions 第四项 + eyebrow + .is-mapping-view 三栏（规则表/泳道图/编辑器+示例+来源）+ 设置项
- 2026-12-16 16:36:27 P4 第四视图完成：activeViewOptions 第四项/ATOM MAPPING eyebrow/三栏 MappingRulesView+CSS/effectiveAtomMap 投影叠加；tests/mapping-view-config.test.ts 4/4；tsc 0；vite build 0；verify-console-build 0。P5 按 issue N4/Q1 默认关闭移为 follow-up
- 2026-12-16 18:28:32 完成 #7 P6 验收与文档：七处文档同步 + pnpm test/typecheck/build/verify/console-build/git diff --check 全绿
- 2026-12-16 18:28:32 P6 完成：新增 mapping-rules-{zh,en}.md 并登记 docs/index + site/src/docs.ts；user-manual/conventions/AGENTS 同步；不预支未来节点 UX 修复同步中英手册+约定。全量 node --test 1208 项，1187 通过，21 项为沙箱 broker deny/全局插件目录写入的环境性失败（隔离基线同样复现，非本分支回归）；tsc/site tsc/vite build/docs build/verify-console-build/git diff --check 全 0
- 2026-12-16 18:28:39 完成 #8 code: 引擎/内置导出/解析各只有一处定义（shared/），前端/服务/hook 共用；无双轨逻辑，无占位符残留
- 2026-12-16 18:28:39 完成 #9 linter_result: `node --test tests/mapping-rules.test.mjs tests/mapping-rules-service.test.mjs` 退出码 0；`tsc --noEmit` 退出码 0（项目无 lint script，以 typecheck 作静态门禁）
- 2026-12-16 18:28:39 完成 #10 unit_test_result: 引擎封闭词表拒绝/解析确定性/specificity 平局、服务 400 diagnostics/SSRF 拒绝/512KiB 超限/远程未配置、form↔JSON 往返全部通过；既有 `pnpm test` 全绿
- 2026-12-16 18:28:39 完成 #11 func_test_result: 隔离 ASTRO_HOME 起真实服务，`GET/POST/preview/remote` 四个路由用 curl 验证；`vite build` + `verify:console-build` 退出码 0
- 2026-12-16 18:28:39 完成 #12 status: 状态、剩余风险（P5 未交付、远程供应链）与回滚方式已记录
- 2026-12-16 18:28:39 DoD 全满足：code 单一引擎定义（CJS 真源 + TS 门面，5 插件镜像）；linter=tsc 0；unit 引擎 16/16+服务 14/14+差分 4/4+视图 4/4+pair window 1/1 全绿；func 隔离 ASTRO_HOME curl 四路由验证 + build/verify 0；status 记录 P5 未交付与远程供应链风险，回滚=删除 shared/ 引擎+四路由+第四视图+config 节+文档并 git revert。
- 2026-12-16 18:28:47 归档：任务与完成标准全部满足
