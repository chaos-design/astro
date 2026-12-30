# ASTRO Documentation

**Agent State Trace & Runtime Observations**

This documentation is published online at
<https://astro-site-cyan-five.vercel.app/> (Vercel). The console preview is
published to GitHub Pages at <https://chaos-design.github.io/astro/> — open
<https://chaos-design.github.io/astro/?demo=1> to try it with the sample
dataset, no install needed.

This directory separates task-oriented guides from protocol, architecture, and operations references. Start with the user manual for normal use; use the protocol and operations documents when implementing an integration or diagnosing capture.

## 中文

| 文档 | 适用读者 | 内容 |
| --- | --- | --- |
| [使用手册](user-manual-zh.md) | 控制台使用者 | 安装、Prompt 子运行层级、拓扑、轨迹、回放、放大层 Agent/Preview/Code 三视图（步骤时长与异常原因悬停）、实时超时、默认时间范围与 Live 筛选、历史消息自动清理、页面帧率面板、导入导出和常见问题。 |
| [事件协议参考](event-protocol-zh.md) | 集成开发者 | Schema v2、17 类事件、状态优先级、关联、顺序、幂等、HTTP 与 SSE 契约。 |
| [原子化映射规则](mapping-rules-zh.md) | 集成开发者与控制台使用者 | 第四画布视图：v1 规则文档、三层内置/本地/远程来源、封闭谓词词表、解析优先级、`config.yaml` 与环境变量、远程加载安全、四个服务路由及「规则不改运行状态」不变式。 |
| [数据定义参考](data-definitions-zh.md) | 集成与维护者 | 事件字段与派生数据的完整定义。 |
| [架构说明](architecture-zh.md) | 维护者 | 采集与三类 Hook 通道、采集版本漂移、Repository、派生状态、共享时钟、投影、布局、已知架构问题和容量边界。 |
| [运维与故障处理](operations-zh.md) | 本地运维与发布人员 | 权限、目录、超时配置、升级、备份、恢复、连续问答验收与故障矩阵。 |
| [部署指南](deployment-zh.md) | 部署与运维人员 | 本地服务、云端控制台、文档站的完整参考：环境变量与配置全表、CORS、服务管理、故障速查。 |
| [实现细节与规划状态](implementation-details-zh.md) | 开发、评审与答辩人员 | 设计落地总表、实现机制、代码与测试证据、边界，以及明确标记的规划项。 |
| [项目约定与执行规则](conventions-zh.md) | 贡献者与编码智能体 | 目录职责、分支与提交、代码约定、时间窗口与 Live 筛选不变量、设置与偏好、文档同步和验证清单。 |
| [交互 Hook 流程设计与契约](interaction-hooks-zh.md) | 集成开发者 | AskUserQuestion 交互时序、行为矩阵、五类消息契约、`/api/interactions` 路由、SSE 三帧、通知规范与字段约束；宿主实测状态单独标注。 |
| [插件安装](plugin-installation.md) | 客户端管理员 | ChatGPT、Claude Code、DeepSeek Harness、WorkBuddy、Trae、直接 Hook、便携包安装，以及可选的自动同意与「控制台作答」两个交互 Hook。 |
| [项目架构与功能演示](project-overview-slides-zh.html) | 分享与评审 | 自包含、可离线打开和打印的 22 页 16:9 交互演示，含设计落地地图、实时状态边界与共享运行时配置。 |
| [技术面试项目深讲](project-interview-zh.html) | 面试与答辩 | 14 页演示与 41 题交互题库，区分事实与规划，并提供详细答案、递进追问、筛选及考试复盘。 |

## English

| Document | Audience | Coverage |
| --- | --- | --- |
| [User Manual](user-manual-en.md) | Console users | Installation, prompt-run hierarchy, topology, trajectory, replay, the overlay's Agent/Preview/Code views (step durations and anomaly reasons on hover), live timeout, default range and Live filter, history retention, the page-FPS panel, import/export, troubleshooting. |
| [Event Protocol Reference](event-protocol-en.md) | Integration developers | Schema v2, 17 event types, status precedence, correlation, ordering, idempotency, HTTP and SSE contracts. |
| [Atomic Mapping Rules](mapping-rules-en.md) | Integrators and console users | Fourth canvas view: v1 rule document, builtin/local/remote layers, closed predicate vocabulary, resolution precedence, config and env vars, remote-loading safety, four service routes, and the "rules never change run state" invariant. |
| [Data Definitions Reference](data-definitions-en.md) | Integrators and maintainers | Complete field and derived-data definitions. |
| [Architecture](architecture-en.md) | Maintainers | Capture and three host channels, version drift, repository, derived state, shared clock, projection, layout, known architecture issues, and capacity. |
| [Operations and Troubleshooting](operations-en.md) | Local operators and release owners | Permissions, directories, timeout configuration, upgrade, backup, recovery, and acceptance tests. |
| [Deployment Guide](deployment-en.md) | Deployment and operators | Complete reference for the local service, cloud console, and docs site: full env-var and config table, CORS, service management, and troubleshooting. |
| [Implementation Details and Delivery Status](implementation-details-en.md) | Developers and reviewers | Delivery matrix, mechanisms, code and test evidence, boundaries, and explicitly marked plans. |
| [Project Conventions and Execution Rules](conventions-en.md) | Contributors and coding agents | Directory responsibilities, branches and commits, code conventions, time window and Live filter invariants, settings and preferences, doc sync, verification. |
| [Interaction Hook Flow Design and Contract](interaction-hooks-en.md) | Integration developers | AskUserQuestion interaction timing, behavior matrix, five message contracts, `/api/interactions` routes, three SSE frames, notification spec and field constraints; host acceptance status is called out separately. |
| [Plugin Installation](plugin-installation.md) | Client administrators | ChatGPT, Claude Code, DeepSeek Harness, WorkBuddy, Trae, direct hooks, portable archive installation, and the two optional hooks (auto-approve, answer from the console). |

## Recommended Reading Paths

- First use: User Manual -> Plugin Installation -> Operations.
- Auto-approving user questions: Plugin Installation (Optional: auto-approve user questions) -> root `AGENTS.md` decision-hook invariants -> `tests/auto-approve-hook.test.mjs`.
- Answering user questions from the console: Plugin Installation (Optional: answer user questions from the console) -> Interaction Hook Flow Design §5–§10 -> Event Protocol §4 / §13 -> User Manual §5.5.2.
- New producer integration: Event Protocol -> Architecture -> HTTP or Browser SDK sections in the User Manual.
- Missing events: Operations health checks -> multi-turn and prompt-hierarchy acceptance test -> incident matrix.
- Status or duration mismatch: Event Protocol state rules -> User Manual visible behavior -> Operations timeout acceptance test.
- Understanding the Agent view: User Manual §5.5 (overlay Agent / Preview / Code) -> Event Protocol §9 (`messageId` / `streamed`) and §12.1 (transcript recovery) -> `src/lib/agent-view.ts` -> `tests/agent-view.test.ts` / `tests/agent-view-duration.test.ts`.
- Retention and the performance panel: User Manual §5.8 (settings) and the performance-panel section -> Event Protocol §12.2 (`/api/retention/*`) -> `server/retention.mjs` -> `tests/retention.test.mjs`.
- Implementation or delivery review: Implementation Details -> Architecture -> focused tests.
- Project sharing: Project presentation -> Implementation Details -> Architecture.
- Interview preparation: Technical interview deep dive -> Implementation Details -> source evidence.
- Release review: Architecture verification -> Operations release checklist -> HTML presentation.
- Repository contributors and coding agents: root `AGENTS.md` -> Project Conventions -> Architecture -> relevant tests.

## Visual Assets

- `assets/astro-desktop.png`: source dashboard screenshot used by Markdown documents.
- `assets/astro-hero-banner.png`: the README hero's brand banner, a design asset
  kept as the image itself. `astro-hero.png` is the banner over a fresh console
  capture; `scripts/capture-doc-screenshots.mjs` re-composes it (and re-shots
  the other `docs/assets/*.png`) from a running service. A brand change means
  replacing the banner asset, not the script.
- `project-overview-slides-zh.html`: fully self-contained 22-page presentation. Screenshots, diagrams, CSS, and JavaScript are embedded; it includes a delivery map and a clearly labeled configuration plan.
- `project-interview-zh.html`: self-contained 14-page technical interview deck and 41-question practice bank with fact-versus-plan guidance, implementation evidence, follow-ups, exam scoring, responsive layouts, and local progress persistence.
