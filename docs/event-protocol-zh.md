# ASTRO 事件协议参考

> 协议版本：Schema v2  
> 适用范围：Hook 采集器、ChatGPT 历史导入、Browser SDK、HTTP API、JSONL 导入导出与前端投影

## 1. 设计目标

ASTRO 事件协议把不同编码智能体的生命周期、消息、工具和子智能体信号转换为同一份可持久化事实。协议遵循以下约束：

- **事实优先**：标准字段用于检索和关联，来源原始信息继续保存在 `payload` 中。
- **追加写入**：一个事件对应 JSONL 中的一行，正常采集不会原地修改历史行。
- **未知兼容**：无法识别的事件名和额外字段不会导致整条记录被丢弃。
- **稳定关联**：会话、轮次、父子智能体和工具调用使用独立 ID，不依赖显示文本推断。
- **写前脱敏**：Hook 与 HTTP 写入链路在持久化前处理常见敏感字段和秘密格式。
- **本地优先**：默认写入 `~/.astrox`，不要求远程数据库。

## 2. 标准事件封装

一条完整事件示例：

```json
{
  "schemaVersion": 2,
  "id": "evt-018f5f7f",
  "capturedAt": "2026-09-09T06:30:12.418Z",
  "source": "trae",
  "sourceVersion": null,
  "workspaceId": "58f9d6b37d2a",
  "sessionId": "session-42",
  "turnId": "turn-3",
  "parentId": null,
  "eventName": "PreToolUse",
  "nativeEventName": "PreToolUse",
  "toolUseId": "tool-17",
  "toolName": "exec_command",
  "cwd": "/workspace/example",
  "status": null,
  "sequence": 18,
  "payload": {
    "tool_input": {
      "cmd": "pnpm test"
    }
  },
  "locator": "trace://trae/session-42/evt-018f5f7f"
}
```

### 2.1 字段定义

| 字段 | 类型 | 必填 | 语义与生成规则 |
| --- | --- | --- | --- |
| `schemaVersion` | number | 是 | 当前写入值为 `2`；读取端仍会归一化旧格式。 |
| `id` | string | 是 | 事件唯一 ID。实时采集默认生成 UUID；ChatGPT 历史导入使用确定性哈希。 |
| `capturedAt` | ISO 8601 string | 是 | 来源时间或采集时间，写入时标准化为 ISO 字符串。 |
| `source` | string | 是 | 规范化来源名，例如 `trae`、`claude`、`chatgpt`、`workbuddy`、`browser`。 |
| `sourceVersion` | string | null | 是 | 来源客户端版本；无法获知时为 `null`。 |
| `workspaceId` | string | 是 | 工作区隔离键；缺省时由绝对 `cwd` 的 SHA-256 前 12 位生成。 |
| `sessionId` | string | 是 | 来源侧会话 ID；无法获知时为 `unknown-session`。 |
| `turnId` | string | null | 是 | 来源侧轮次 ID；没有显式轮次时允许为 `null`。 |
| `parentId` | string | null | 是 | 父智能体、子智能体或父执行关系 ID。 |
| `eventName` | string | 是 | ASTRO 规范事件名；未知名称原样保留。 |
| `nativeEventName` | string | 是 | 来源原始事件名，用于排障和兼容性分析。 |
| `toolUseId` | string | null | 是 | 工具开始与结果的关联 ID。 |
| `toolName` | string | null | 是 | 工具、函数或来源 item 类型。 |
| `cwd` | string | null | 是 | 事件发生时的工作目录或浏览器上下文 URL。 |
| `status` | string | null | 是 | 来源状态或 ASTRO 推断的 `failed`。 |
| `sequence` | number | null | 是 | 来源可选序号；没有可靠序号时为 `null`。 |
| `payload` | object | 是 | 脱敏后的来源业务载荷和补充字段。 |
| `locator` | string | 是 | 可复制定位符：`trace://source/session/event`。 |

## 3. 来源名称归一化

采集器把来源名转为小写，并应用以下归类：

| 输入包含 | 标准来源 |
| --- | --- |
| `claude` | `claude` |
| `chatgpt` 或 `openai` | `chatgpt` |
| `deepseek` 或精确的 `dsh` | `deepseek` |
| `workbuddy` 或 `codebuddy` | `workbuddy` |
| `trae` | `trae` |
| `browser`、`chrome` 或 `extension` | `browser` |
| 其他名称 | 转为只含 `a-z0-9._-` 的自定义来源名 |

来源目录使用同样的小写安全名称。自定义来源应选择长期稳定的标识，不要把版本号或机器名拼入 `source`。

## 4. 规范事件类型

当前识别 18 类核心规范事件：

| 类别 | 事件 | 语义 |
| --- | --- | --- |
| 会话 | `SessionStart` | 会话运行时已创建或首次可观察。 |
| 会话 | `SessionEnd` | 会话明确结束。 |
| 会话 | `Interrupt` | 会话或轮次被中止、取消或打断。 |
| 交互 | `UserPromptSubmit` | 用户提交一轮输入；同文案重复提交也必须保留。 |
| 模型输入 | `ModelPrompt` | 模型请求发出前读取到的完整 prompt 状态快照（版本），见 §9.1。 |
| 消息 | `AgentMessage` | 智能体中间或最终可见消息。 |
| 消息 | `Reasoning` | 来源提供的推理摘要或推理更新。 |
| 工具 | `PreToolUse` | 工具调用开始。 |
| 工具 | `PostToolUse` | 工具调用成功返回。 |
| 工具 | `PostToolUseFailure` | 工具调用失败返回。 |
| 交互 | `PermissionRequest` | 智能体请求权限或确认。 |
| 交互 | `Elicitation` | 智能体等待结构化用户输入。 |
| 交互 | `ElicitationResult` | 已收到请求的用户输入。 |
| 信号 | `Notification` | 无法归入其他语义的运行时通知。 |
| 子智能体 | `SubagentStart` | 子智能体开始执行。 |
| 子智能体 | `SubagentStop` | 子智能体结束并返回。 |
| 轮次 | `Stop` | 当前回答或轮次完成，不代表整个会话订阅结束。 |
| 轮次 | `StopFailure` | 当前回答因运行时或 API 故障停止。 |

限流类 `StopFailure` 和等待类通知会保留原始语义，使界面可显示等待态。未识别
事件按原名称保留，前端以 Unknown 语义显示。

交互 Hook 关闭请求时，服务额外写一条 `Notification`：`payload` 含
`notification_type`（`answer_applied` / `answer_cancelled` / `interaction_timeout` /
`fallback_prompt`）、`notification_id`、`interaction_request_id` 与 `answered`
计数，只描述结果与设备，不含答案值；写入前同样经过 §10 递归脱敏。

投影层将 `PermissionRequest`、`PermissionDenied`、`Elicitation`、
`ElicitationResult` 和 `Notification` 映射为 `user.question` 显示键。通用工具
生命周期中的 `AskUserQuestion`、`request_user_input` 或 `UserQuestion` 也映射到
同一原子；开始与完成事件分别打开和关闭一次等待交互。

**是否阻塞由载荷里有没有可作答参数决定**（唯一判定在
`src/lib/trace-event-kind.ts` 的 `isBlockingUserQuestionStartEvent`）：

- `PermissionRequest` 或 `notification_type=permission_prompt` 的 `Notification`
  只有带着非空的 `questions` / `plan` 才是提问开始，才进入 `user.question`、让运行
  进入 `waiting`、并在 Flow 的检查器作答区键入答案；
- 没有参数的同类事件是宿主的**系统授权**（ZCode 日志里大量
  `PermissionRequest(Bash/Edit)`，WorkBuddy 的 `needs your permission to use
  AskUserQuestion` 通知），显示键为 `permission.request`，不阻塞运行，也不提供
  作答入口。裸 `PermissionRequest(Bash/Edit)` 投影到 Action Gate；WorkBuddy
  那条点名提问工具的通知仍落在 User Question 原子上（delta 阶段），这样真正的
  `questions` 随后续 `PreToolUse` 落盘时，画布已经在提问原子上，能直接到达带选项
  的那条提问。通知正文出现工具名只是识别形状，不构成可作答参数。
- `idle_prompt`、`auth_success` 等普通 `Notification` 仍只是运行信号，显示键不变。

持久化的 `eventName` 与 `nativeEventName` 保持不变，仍可在详情中检查。

计划批准是 `user.question` 的另一种载荷形状：ZCode 与 Claude Code 以
`PermissionRequest` + `toolName: ExitPlanMode` 上报，问题正文是
`tool_input.plan` 里的 Markdown 计划全文，既没有 `questions` 数组也没有
`message`。采集端原样保留该字段，`src/lib/user-question-content.ts` 是唯一
解析它的地方，Input 预览把计划渲染为 `Plan` 段落，不改写持久化事件。对应的
`Pre/PostToolUse` 工具行由 `hasPlanContent()` 按内容回退预览，但仍归类为
`tool.call` / `tool.result`，不计入用户提问原子。

启用可选的自动同意决策 Hook 后，宿主会把答复注入工具输入：`tool_input.answers`
是「问题原文 → 选项 label」的映射（多选按逗号连接），`PostToolUse` 的
`tool_response.answers` 也可能带回同一结果。**该字段由宿主 Hook 注入，不是 Agent
产生的事实**；`TraceEvent` 仍按原样持久化，`src/lib/user-question-content.ts` 只把
它解析为预览内容，不回写、不改变事件状态或分类。自动同意不引入新的规范事件名，
`PermissionRequest` / `PostToolUse` 的配对关系与等待态口径保持不变。

交互 Hook（选项点击、文本输入、取消、超时、通知 Agent）的完整流程、消息格式与
字段约束见 `docs/interaction-hooks-zh.md`；它与自动同意共用同一份 `answers` 载荷
口径：`tool_input.answers` 仍由宿主 Hook 注入，不是在控制台里新增的事实字段。

### 4.1 错误与异常事件

异常不是单一事件，而是四种不同作用域的坏结果。同一份故障在不同客户端必须得到
相同的落盘状态与派生状态，因此按"作用域 → 事件 → 触发条件 → 行为"固定下来。

| 作用域 | 事件 | 触发条件 | 落盘 `status` | 派生状态 | 终态 |
| --- | --- | --- | --- | --- | --- |
| 工具 | `PostToolUseFailure` | 工具调用失败返回，`toolUseId` 与 `PreToolUse` 配对 | `failed` | `failed` | 否 |
| 工具 | `PostToolUse` | 成功通道返回，但 `tool_response.error` 非空或 `exitCode > 0` | 客户端原值 | `failed` | 否 |
| 轮次 | `StopFailure` | 模型或 API 故障导致本轮无法正常收尾 | `failed` | `failed`；带限流/退避证据时为 `waiting` | 是 |
| 轮次 | `Stop` + `status=failed` | 客户端把失败折叠进停止事件（ChatGPT `turn.failed`） | `failed` | `failed` | 是 |
| 交互 | `PermissionDenied` | 自动模式分类器拒绝工具调用，或用户拒绝权限 | 客户端原值 | `failed`；`payload.retry=true` 时为 `waiting` | 否 |
| 会话/轮次 | `Interrupt` | 用户中止、取消，或运行时被结束 | `interrupted` | `terminated` | 是 |
| 会话 | `SessionEnd` | 会话终止，含异常退出 | 客户端原值 | `terminated` | 是 |

判定顺序固定为 **终止 > 等待 > 失败 > 停止 > 恢复**。终止证据不会再被后续进度
事件改写；`waiting` 与 `failed` 只有在尚未收到终态证据时，才会被执行进展重置为
`active`。

五条边界：

1. **工具失败不升级为终态**。一次工具失败会把该步骤标为 `failed`，运行状态随之
   记为 `failed`，但后续进展或 `Stop` 会覆盖它；只有轮次级失败才是终态。
2. **限流不是失败**。`StopFailure` 或 `Notification` 携带 `rate_limit`、
   `overloaded`、`retry_after`、`backoff`、`throttl` 等证据时派生为 `waiting`，
   不显示为崩溃。
3. **工具事件不参与中止语义推断**。`Interrupt`、`SessionEnd` 直接终止；其余事件
   在 `status` 为 `aborted` / `cancelled` / `interrupted` / `terminated`，或原生名
   与 `payload.reason` 含中止语义时终止。`PreToolUse`、`PostToolUse`、
   `PostToolUseFailure` 以及任何带 `tool_response` 的事件被排除：工具失败文本里
   出现"terminated"不会把运行判成终止；自定义来源用自己的事件名（如
   `session.cancelled`）仍按中止处理。
4. **`PermissionDenied` 是用户决定**，不是技术故障。它按可恢复失败参与状态派生，
   持久化的 `eventName` 不变；`retry=true` 表示允许重试，派生为 `waiting`。
5. **状态以客户端为准**。客户端显式上报的 `status` 不会被采集器覆盖；只有缺省
   时，采集器才按规范事件名补 `failed`（`PostToolUseFailure`、`StopFailure`）或
   `interrupted`（`Interrupt`），因此不投递载荷的客户端与投递载荷的客户端得到
   相同结论。

各客户端的异常采集入口（`—` 表示该客户端不产生，不是"暂未实现"）：

| 异常场景 | Claude | ChatGPT | WorkBuddy | Trae | ZCode | DeepSeek | OpenCode | Pi |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 工具调用失败 | `PostToolUseFailure` | 折叠为 `PostToolUse` + `failed` | `PostToolUseFailure` | 折叠为 `PostToolUse` | `PostToolUseFailure` | `tool/result` 的 `isError` | `session.tool.failed` | `tool_result` 的 `isError` |
| 轮次/模型失败 | `StopFailure` | 折叠为 `Stop` + `failed` | `StopFailure` | `StopFailure` | — | `turn/end` 的 `failed` / `blocked` | 推导 `session.step.failed` 等 | `message_end.stopReason=error` |
| 用户拒绝 | `PermissionDenied`（仅自动模式分类器拒绝） | — | `PermissionDenied` | `PermissionDenied` | — | — | `permission.replied` 且 `reply=reject` | — |
| 中止/中断 | —（只出 `Stop` / `StopFailure`） | `Interrupt` | — | `Interrupt` | — | `turn/end` 的 `aborted` / `interrupted` | 推导 `session.execution.interrupted` 等 | `message_end.stopReason=aborted` |

失败原因优先取 `payload.error_message`、`payload.denial_reason`、
`payload.reason`、`payload.error`、`payload.message`，完整保留为运行详情（投影层
不再截断；列表行与悬浮卡各自做视觉省略），`payload.error_type` 保留原始错误分类，
用于区分限流与真实故障。

异常 Hook 与其他 Hook 使用同一套执行约束：命令超时 5 秒，采集器始终以退出码 0
结束，写盘或配置失败只在 stderr 报告并丢弃该条事件，**不得阻断智能体执行**。

## 5. ChatGPT 原生事件映射

ChatGPT Hook 或 rollout 记录会按外层 `type` 和内层 `payload.type` 推断：

| ChatGPT 记录 | ASTRO 事件 |
| --- | --- |
| `session_meta`、`thread.started` | `SessionStart` |
| `turn.started`、运行错误或其他状态信号 | `Notification` |
| `turn.completed`、`task_complete` | `Stop` |
| `turn.aborted`、`turn.cancelled`、`turn_aborted` | `Interrupt` |
| 工具类 `item.started` | `PreToolUse` |
| 工具类 `item.completed` | `PostToolUse` |
| `agent_message`、`assistant_message` | `AgentMessage` |
| `reasoning` | `Reasoning` |
| 用户角色的 message | `UserPromptSubmit` |

工具类 item 包括 `command_execution`、`file_change`、`mcp_tool_call`、`web_search`、`function_call` 和 `custom_tool_call`。

DeepSeek Harness bundle 直接消费规范 Session 事件：`user/message` 映射为
`UserPromptSubmit`，`assistant/message` 映射为 `AgentMessage`，
`tool/call` 与 `tool/result` 映射为工具开始/结果，`turn/end` 映射为
`Stop` 或 `Interrupt`。其他 Harness 事件保留为 `Notification`。

Harness 只在 `turn/start`、`step/*`、工具调用、消息和 `turn/end` 上带
`data.turn`；同一轮里的 Prompt 与 inbox 通知没有这个数字。适配器按会话记住
当前轮次，在 `turn/start` 到 `turn/end` 之间把 `turnId` 补到每一条事件上，
`turn/end` 之后清空，因此一轮事件在落盘时就共享同一个轮次 ID，读取端不需要
再从邻居推断。

## 6. 标识与关联规则

### 6.1 会话隔离

前端会话键为：

```text
source::sessionId
```

只使用 `sessionId` 会让不同平台的同名会话互相污染，因此消费端必须带上来源。`workspaceId` 只是工作区聚合维度：同一会话执行中切换 `cwd` 会产生不同的 `workspaceId`，但不能把同一 `source + sessionId` 拆成多条会话。

### 6.2 工具配对

`PreToolUse` 与 `PostToolUse` / `PostToolUseFailure` 通过同一个 `toolUseId` 配对。配对后轨迹视图把两条事件显示为一个步骤，并计算开始到结果的持续时间。缺少结果事件时，该步骤保持运行中。

### 6.3 子智能体关系

`parentId`、`payload.agent_id`、`payload.subagent_id` 等来源字段用于识别委派关系。ASTRO 会为观测到的子智能体动态建立执行域；没有直接事件证据的中间原子会明确标记为 `INFERRED`。

#### 6.3.1 子会话捕获契约（issue #42）

主 Agent 派生的子 Agent 若拥有独立会话，子会话按既有「每会话一个目录」的 JSONL 布局写入，并由子会话首条事件（或每条事件）的 payload 携带 #36 canonical 归因键：

```json
{
  "parentSessionId": "<主会话 id>",
  "subagentAgent": "<宿主名>",
  "subagentHandle": "<spawn 句柄>",
  "subagentSessionId": "<自身真实会话 id>"
}
```

主会话的 `SubagentStart` payload 同带这些键；两条链在 `parentSessionId` + `subagentSessionId` 上互为镜像，配对即 `Set` 等值判断，**不发明新键**。缺失的字段整项缺省，不写空值占位。前端唯一读取器是 `src/lib/trace-model.ts` 的 `getSubagentAttribution`（按事件 WeakMap 缓存）；`messageSubagent` 标记、RUN HISTORY / LOG 行、Agent 视图徽标与拓扑子域全部经它派生，绝不由事件名猜测。消息级的主/子身份、触发消息、fan-out / fan-in 分组与数据传递统一由 `src/lib/subagent-messages.ts` 从该读取器与子运行索引派生（见 §6.3.4）。

#### 6.3.2 逐宿主 spawn 证据表

| host | mode | spawnEvidence | coverage |
| --- | --- | --- | --- |
| `pi` | `write-parent` | `SubagentStart`；env `PI_SUBAGENT_DEPTH` / `PI_SUBAGENT_STACK` / `PI_SUBAGENT_DELEGATION` 与会话 JSONL `pi-subagent:delegation`；handleFields `parentSessionId` / `childSessionId` / `agent` / `handle` | `full` |
| `deepseek` | `independent` | `session/created`、`session/event`、`session/disposed` 的 `session.header.parentSession` → `parentId`，`subagentSessionId = session.id`，`subagentAgent = "deepseek"` | `partial` |
| `claude` | `none` | `SubagentStart` / `SubagentStop` hook 无子会话 id | `none` |
| `workbuddy` | `none` | `SubagentStart` / `SubagentStop` / `TeammateIdle` hook 仅带 `--event=`，无 stdin payload | `none` |
| `chatgpt` | `none` | `SubagentStart` / `SubagentStop` hook 无子会话 id | `none` |
| `opencode` | `none` | 当前全局事件订阅无 parent 字段证据 | `none` |
| `zcode` | `independent` | `~/.zcode/cli/agents/<parentSessionId>/agent_*/metadata.json`（`childSessionId` / `profileId` / `description` / `prompt` / `status` / `parentToolUseId` / `createdAt` / `outputFile`；目录可用 `ASTRO_ZCODE_AGENTS_DIR` 改写）+ 子会话自己的 `~/.zcode/cli/rollout/model-io-<childSessionId>.jsonl`（`querySource: "subagent"`）；父会话镜像 `SubagentStart` / `SubagentStop` | `partial` |

未列入 `full` / `partial` 的宿主维持现状，零回归；证据表随宿主能力更新，不预先声明覆盖。

#### 6.3.3 呈现决策（Q1–Q4）

- **Q1 子会话模式**：允许共存。Pi = `write-parent`（维持现状）；DeepSeek = `independent` + canonical 归因关联。
- **Q2 呈现形态**：子会话作为 RUN HISTORY 独立行（主会话 Prompt 线程之外），带 `SUB AGENT · <名称>` 消息类型标记、`PARENT` 父会话跳转与 `FAN-OUT i/N` / `FAN-IN i/N` 位置；主 Agent 行显式带 `MAIN · <source>`，不再重复显示同名的 `AGENT <source>`（仅当子 Agent 名称与宿主 source 不同才补宿主标签）。无归因的孤儿行退化为普通行，不猜归属。
- **Q3 live 语义**：子运行计入 `N LIVE`，完全复用 `isLiveRunStatus` / `isFreshLiveRun` / `collectLiveRunKeys` / `scopeLiveRunIndex` / `pinLiveRunHistory`，不生长第二套判定。
- **Q4 主子切换**：`MAIN / SUB AGENT` 切换控件放在画布顶栏第二行（`canvas-toolbar` 的 `toolbar-context`，与 `MAIN · <source> · N events` 同一行），覆盖 EXECUTION TOPOLOGY / RUN TRAJECTORY / AGENT RECORD 三视图，不再占用右边狭窄的 LOG 列表头。所有视图共用同一个富下拉（`AgentScopeSelect`，Popover 实现）：触发按钮显示当前角色（MAIN / SUB AGENT）、任务名（子 Agent 取捕获的 `description`）与 FAN-OUT / FAN-IN 计数，点开的菜单列出 MAIN 与当前主会话的全部子运行——每项带角色头像、任务标题、Agent 类型 / handle / 运行状态、`FAN-OUT i/N`、`FAN-IN i/N` 与 `↓`/`↑` 双向数据摘要；**仅在存在子运行时渲染，没有子运行整个控件不展示（不存在禁用占位）**。切换只写根状态 `messageAgentFocus` 并重投影既有选择，不新增视图面；偏好 `ASTROX_SUBAGENT_VIEW` 默认 `main`、按会话重置。顶栏第二行的会话信息读作**一个带边框的块**（`agent-header-block`）：先是带角色图标（Bot=MAIN、GitFork=SUB AGENT）的角色徽标与名称/handle/事件数（子会话额外带返回状态章：已返回 / 运行中 · 等待返回 / 等待中 / 失败 / 已终止，与通信面板共用 `agentReturnState` 单一判定），随后是 **2×2 迷你信息栅格**——主会话四格为 `FAN-OUT n` / `FAN-IN r/n` / `↓ 下发 o` / `↑ 回传 i`（无子 Agent 时为 0 值，不隐藏、header 形状不变）；子会话为 `← MAIN` 回跳 + `FAN-OUT i/N` / `FAN-IN i/M 或 待返回` / `↓ 下发` / `↑ 回传` 摘要。每格悬停 title 给**完整明细**：主会话 FAN-OUT 格列出全部子 Agent（名称、handle、状态、位置、触发消息），FAN-IN 格列出已返回/未返回清单，下发/回传格逐子 Agent 给全文；子会话格带触发消息与关联键。触发消息与 LINK 关联键收进悬停 title，不再单独占段。

#### 6.3.4 消息关联、fan-out / fan-in 与数据传递

`src/lib/subagent-messages.ts` 是消息级主子关系的唯一派生模块，输入只有会话池、`getSubagentAttribution` 与子运行索引；不改写 `TraceEvent`、不新增持久字段。

- **关联单元（`SubagentMessageLink`）**：按 canonical `origin`（`subagentSessionId` → `subagentHandle` → `subagentAgent` → `parentSessionId`）聚合；映射 `parentSessionId ↔ subagentSessionId` 与 `subagentHandle`，并指向子会话行（独立子会话存在时）与父会话行。
- **触发消息**：父会话中包含 `SubagentStart` 的 Prompt run（消息）即触发消息，记录其 `messageKey` / `title` / `index` 与 spawn 在父会话的 1-based LOG 序号；没有镜像 `SubagentStart` 时触发消息留空并显示「未捕获」，不猜测归属。
- **fan-out / fan-in 分组**：同一父会话 + 同一触发消息派生出的子 Agent 组成一个 fan-out 组（`{ groupKey, index, total }`）；该组内捕获到 `SubagentStop` 的子 Agent 组成 fan-in 组（`{ groupKey, index, total }`），未返回者显式显示 `PENDING`。
- **数据传递**：
  - 下发（main → child）：优先读 `SubagentStart` payload 中除归因键（`parentSessionId` / `subagentAgent` / `subagentHandle` / `subagentSessionId` / `runtime` / `parentId`）以外的字段（主文本取 `prompt` / `task` / `message` 等）；payload 只有归因键时回退到子会话首条 `UserPromptSubmit`；write-parent 模式在父会话内按同一 origin 查找。
  - 回传（child → main）：优先读 `SubagentStop` payload 的非归因字段，缺失时回退到子会话最后一条 `AgentMessage` 或 `Stop` 的响应文本。
  - 全部缺失时界面显示「未捕获」或「等待返回（未捕获 SubagentStop）」，绝不编造。
- **迟到事件归属与复活**：prompt run 在终止事件处关闭，宿主在运行结束后才写入的迟到 `SubagentStart` / `SubagentStop` 镜像仍在 `session.events` 里；派生把它们并入其前的 prompt run（触发消息不读「未捕获」，LOG / AGENT RECORD 可追溯这些交接）。只要镜像里还有未返回的 `SubagentStart`，该消息就不算真正结束：run 重新变回 `active`（状态细节写 `N 个子 Agent 执行中（原任务 <终态原因>）`，时钟走到最新镜像）；fan-in 全部落地后 run 回落到原终态并携带更新后的数据。已关闭的 run 不会被普通噪声（非镜像事件）重开。
- **主文本按键方向取值**：下发（spawn / child-prompt）优先 `prompt` / `task` / `message` / `query` / `instructions` / `description`…；回传（stop / child-reply）优先 `result` / `output` / `response` / `responseText` / `responsePreview` / `last_assistant_message` / `message` / `summary` / `content` / `text` / `error`。`description` 在 stop 方向只作为普通字段保留，不再把任务标签误当成回传数据；失败的子 Agent 优先显示宿主记录的 `error`。
- **呈现**：RUN HISTORY 行显式标记 `MAIN · <agent>` 或 `SUB AGENT · <name>`（不重复同名宿主标签），展示 `FAN-OUT` / `FAN-IN` 与父跳转；角色 / PARENT / FAN 标签与 `AGENT` / `STATUS` 等普通标签共用同一套芯片样式（角色只以安静的文字色区分，不再用更重的底色框），悬停卡补充 `ROLE` / `TRIGGERED BY` / `CORRELATION` / `DATA TO CHILD` / `DATA FROM CHILD`；LOG 行不再在名称前放角色文字徽标：角色标记是**事件键（event key）之后**的一个小图标（主 Agent=Bot、子 Agent=GitFork，按角色着色），悬停图标的 `title` 给出完整身份、触发者、关联键、fan-in/out 与数据摘要；点击行仍按既有选中态定位（可追溯即可）；画布顶栏第二行把会话信息渲染为一个块（见 Q4）。AGENT RECORD 在转录上方渲染 **`AgentCommunicationPanel`（AGENT 通信）**：正文只保留一行纤细头部（`AGENT 通信` 标签 + 下拉触发按钮 `{n} 个子任务 · 已返回 r/n · ↓o ↑i`），任务卡收进**浮层下拉**（`agent-comm-menu`，不占正文高度）——卡片内容不变：任务名、`FAN-OUT i/N`、返回状态、Agent 类型 / handle、触发消息与 `↓ 下发` / `↑ 回传` 摘要（悬停全文），点击整卡即切到该子 Agent 的消息；子会话渲染兄弟导航（`← 返回 MAIN`、`子任务 i/N`、上一个 / 下一个子 Agent）并带同一返回状态章，另有触发消息、组内位置与双向数据全文；无可关联内容时整个面板不渲染。消息步骤卡片不再给主 Agent 步骤加 `MAIN` 徽标，子会话自己的步骤也不逐个加 `SUB AGENT` 徽标；只有主时间线里的 Agent-to-Agent 通信（子 Agent 的回复消息与本会话的 `SubagentStart` / `SubagentStop` 交接）才在卡片头部带 `SUB AGENT · <name>` 标记，`SubagentStart` / `SubagentStop` 步骤额外渲染 FAN-OUT / FAN-IN 结构化块（路由、触发消息、关联键、同组兄弟、双向数据与打开子会话入口）。所有派生只经 `src/lib/subagent-messages.ts`。

### 6.4 轮次关系

优先使用显式 `turnId`。来源没有轮次 ID 时，轨迹模型会依据提示词、停止和事件顺序推断轮次边界。推断结果只用于展示，不会回写原始事件。

轮次编号由 `src/lib/trajectory-model.ts` 的 `buildTraceTurnIndex` 统一给出，日志分组与轨迹视图共用同一份结果：

- 来源自己编号时保留它给出的数字。DeepSeek Harness 的 `data.turn` 落在
  `turnId`（字符串）和 `payload.turn`（数字）两种写法上，两者视为同一个轮次；
  恢复的会话可以不是从 1 开始（例如整段只跑第 5 轮），界面照实显示 `TURN 05`
  而不是重排成 `TURN 01`。
- 只有不透明标识（如 `turn_1`）时，按首次出现顺序给序号；数字标识回退（计数器
  重新开始）时分配新的序号，保证后出现的轮次编号不会小于先出现的。
- 没有标识的事件跟随当前轮次；会话开始、Prompt 这类前导事件归入它引出的第一个
  轮次，不会额外生成一个空的 `TURN 01` 分组。
- 完全没有标识的 Hook 来源仍按提示词和事件顺序推断，每个 Prompt 子运行内从 1
  开始编号。
- 切到身份模式的判定是「批内任一带轮次标识」而非「多数带」：来源只要命名过任
  一轮次即视为整批权威，其后无编号的事件跟随当时正在执行的轮次，后续的
  `UserPromptSubmit` 不再开新轮。官方适配器都遵守这条（DeepSeek/ChatGPT 给每轮都
  盖章，Claude/ZCode/Pi/WorkBuddy 一个都不盖）。*部分*盖章的来源——第三方 HTTP
  采集器，或未来只给部分轮次命名标识的适配器——是文档化的例外：它无编号的后续
  prompt 折入上一轮，而不是新开分组，因为标识的存在本身已把该来源标记为权威。
  这是**契约而非启发式**，因此一个盖章不均匀的新适配器必须「要么每轮都盖、要么
  全都不盖」。

控制台还会从每条 `UserPromptSubmit` 派生一个 Prompt 子运行。该子运行包含当前 Prompt
及下一条 Prompt 之前的全部事件；第一项分类为 `initial`，后续项分类为
`follow-up`。这是读取时的 UI 投影，不会新增协议字段或持久化记录。

## 7. 会话状态与持续时间

`Stop` 是一轮回答完成，不会关闭同一 `sessionId` 的后续采集。新的
`UserPromptSubmit` 会开始一个 Prompt 子运行，并把事件派生状态重新置为 `active`，
直到下一次停止、等待、失败或终止信号。

### 7.1 事件派生状态

事件按确定顺序折叠，后到且适用的证据会覆盖先前状态：

| 事件或条件 | 事件派生状态 | 说明 |
| --- | --- | --- |
| `SessionStart` 或 `UserPromptSubmit` | `active` | 新 Prompt 开始新的诊断区间。 |
| 权限、用户问题、限流、退避或显式等待信号 | `waiting` | 等待不等于失败或终止。 |
| `waiting` 或 `failed` 后出现执行进展 | `active` | 新证据表明执行已经恢复。 |
| 失败信号 | `failed` | 保持到后续进展、Prompt 或终态证据出现。 |
| `Stop` | `complete` | 只结束当前回答。 |
| `Interrupt`、`SessionEnd`、取消、中止或等价信号 | `terminated` | 明确的终止证据。 |
| 同一来源和工作区出现更新会话 | 旧 active 会话变为 `terminated` | 避免遗留会话永久保持 Live。 |

这些状态属于读取模型。生产者应上报真实观察事件，不应生成虚构的超时事件。

### 7.2 持续时间与有效显示状态

已完成运行的持续时间是最后事件减第一事件。对 `active` 和 `waiting` Prompt 子运行，
候选实时持续时间为：

```text
max(已记录跨度, 当前时间 - 开始时间)
```

前端将该值与 `appTimings.activeRunTimeoutMs` 比较，默认阈值为 24 小时：

| 候选持续时间 | 有效持续时间 | 有效状态 |
| --- | ---: | --- |
| `< 阈值` | 候选持续时间 | 事件派生状态 |
| `= 阈值` | 阈值 | `terminated` |
| `> 阈值` | 阈值 | `terminated` |

已有终态不会进入实时计算，原始状态和时长都会保留。Session 父行与 Prompt 子行
按同一规则计时：最新 Prompt 为 `active` 或 `waiting` 时继续计时，为
`complete`、`failed` 或 `terminated` 时冻结。

超时只是有效 UI 投影，不会新增事件、替换已存 Session 状态或改写 JSONL。它会停止
当前选中运行的 Live 动画与运行标记。当没有父行或 Prompt 仍符合继续计时条件时，
页面会移除一秒刷新定时器。刷新页面后，系统根据事件、时间戳、当前时间和配置阈值
重新得到相同结果。

### 7.3 边界示例

以 24 小时阈值为例：

- `23:59:59.999` 仍保持 Live；
- `24:00:00.000` 恰好封顶并显示为 `terminated`；
- 一条持续 30 小时且已完成的历史运行仍显示 complete 和 30 小时时长；
- waiting Prompt 子行会超时，但其父行（Session）仍会继续计时，因为 `waiting`
  的最新 Prompt 仍算 live，只有终态（`complete`/`failed`/`terminated`）才冻结父行；
- 修改阈值只会在重新构建前端后改变展示，不需要迁移已存事件。

## 8. 顺序、幂等与重复数据

- JSONL 保留实际追加顺序。
- Repository 聚合多个文件时先按 `capturedAt`，再按 `id` 排序。
- 会话模型内部先按 `capturedAt`，同时间再按 `sequence` 排序。
- API 与 Repository 以 `id` 去重；已存在 ID 不会再次追加。
- ChatGPT 历史导入 ID 由文件路径、行号、时间、类型和调用 ID 共同确定，因此未变化的文件可重复导入。
- 实时 Hook 事件默认生成随机 ID；两个内容完全相同的后续问题或回答仍是两条独立事件。

消费端不得按消息文本去重，也不应假设不同来源的 `sequence` 可比较。

## 9. Payload 补全

为方便跨来源展示，采集器会在不删除原字段的前提下补充常用结构：

| 事件 | 规范 payload 字段 | 补全来源 |
| --- | --- | --- |
| `UserPromptSubmit` | `prompt` | message、嵌套 message 或文本 content |
| `AgentMessage` | `message` | 嵌套 message、item.text 或文本 content |
| `PreToolUse` | `tool_input` | item.arguments、item.command 或 item 本身 |
| `PostToolUse*` | `tool_response` | item.output、item.result 或 item 本身 |

`AgentMessage` 另带可选 `messageId` 与 `streamed`：同一消息的流式累积快照与最终完整消息共享同一个 `messageId`，快照以 `streamed: true` 标记；消费端据此把多个前缀快照合并为一条回复，老数据缺少这些字段时按独立事件呈现。

字符串形式的工具参数会优先尝试 JSON 解析，解析失败则保留原字符串。

### 9.1 模型输入快照（`ModelPrompt`）

`ModelPrompt` 携带 `payload.modelPrompt`：宿主在模型请求发出时提供的完整 prompt 状态快照（一个版本）。只捕获宿主提供的证据；宿主不提供时不产生该事件（零回归），也不用已捕获事件重建一份「伪完整 prompt」。本事件不承载结果内容：助手回复与工具结果仍归既有 `AgentMessage` / 工具事件，`history` 只按 `messageId` 锚定既有事件，不复制正文。

| 字段 | 说明 |
| --- | --- |
| `version` | 同一 Agent（按归因分组）会话内单调递增的版本序号，从 1 开始 |
| `parentVersion` | 上一版本序号；`null` 表示链首 |
| `executedAt` | 宿主提供的模型读取 / 请求发出时刻（ISO 8601）。缺失时消费端退化为事件 `capturedAt` 并标 `executedAtInferred: true`，不静默混同 |
| `change.kind` | 产生该版本的变更类型：`initial` / `system` / `tool` / `history` / `memory`，可组合为 `system+tool` |
| `change.inferred` | 采集端按与上一版的结构差异推导时为 `true`；宿主直接提供时为 `false` |
| `system` | `{ text, source? }`；宿主未暴露 system prompt 时整块缺省 |
| `tools` | `[{ name, description? }]`；按 `name` 对齐 |
| `history` | `[{ role, messageId, contentLength }]`；不复制结果正文 |
| `memory` | `[{ id, label, content? }]`；宿主不暴露记忆 / 规则通道时整块缺省，不造空数组 |
| `postCompaction` / `compactEventId` | 压缩后的首个版本为 `true`，并指向同轮 `PostCompact` 事件 id |
| `requestMeta` | `{ model?, requestId? }` |
| `truncated` / `truncatedBytes` | 超出体积上限时截断并带可见标注，不静默截断 |

变更点驱动：与上一版无结构差异的请求不产生新版本。版本只在同一 Agent 的序列内浏览与对比（跨 Agent 对比不做）；压缩后的历史变更与 `PreCompact` / `PostCompact` 同轮关联。前端版本序列、断链与 diff 只有一份定义（`src/lib/model-prompt.ts` 的 `buildModelPromptSequences` / `diffModelPrompt`），预览走 `payloadToMarkdown`，不造第二渲染器。

宿主能力矩阵（v1 只实现 `pi`；其余宿主零回归，不产生占位）：

| 宿主 | 完整请求 | 仅 messages | 初始状态 | 压缩后 | 通道 | 备注 |
| --- | --- | --- | --- | --- | --- | --- |
| pi | ✅ | ✅ | ✅ | ✅ | `before_provider_request` + `before_agent_start` + `session_compact` | 首个覆盖宿主；provider payload 为最终序列化请求 |
| opencode | ⚠️ 部分 | ✅ | ✅ | ✅ | 插件 hook / 服务器事件 | 仅 system 可观测，无工具声明；v1 不覆盖 |
| claude | ❌ | ✅ | ❌ | TBD | hook（`transcript_path`） | hook 层拿不到请求体；transcript 无 system / tools；v1 不覆盖 |
| zcode | ❌ | ⚠️ 尾部窗口 | ❌ | ✅ | rollout `model-io-*.jsonl` | 有 `tools` 与尾部 messages 窗口，无 system prompt；不冒充完整 prompt，v1 不覆盖 |
| chatgpt / deepseek / workbuddy / 其他 | ❌ | ❌ | ❌ | ❌ | 无模型输入 hook | 零回归 |

体积策略：`system.text` ≤ 256 KiB、单个 tool `description` ≤ 8 KiB、单条 `memory.content` ≤ 64 KiB；超限截断并置 `truncated` / `truncatedBytes`。`history` 不存正文，因此天然有界。

## 10. 写入前脱敏

以下键名会递归替换为 `[redacted]`：authorization、cookie、password、passwd、secret、API key、access token、refresh token、credential 和 private key 的常见写法。

字符串中还会处理：

- Bearer Token；
- `sk-` 前缀密钥；
- 常见 `key=value` 或 `key: value` 秘密；
- 三段式 JWT。

这是降低误采集风险的规则集，不是完整 DLP。提示词、代码、文件路径和业务数据仍可能敏感，导出或分享前必须人工检查。

## 11. JSONL 约定

每行必须是一个独立 JSON 对象：

```jsonl
{"schemaVersion":2,"id":"e1","capturedAt":"2026-09-09T06:30:00.000Z","source":"custom-agent","workspaceId":"demo","sessionId":"s1","eventName":"SessionStart","payload":{}}
{"schemaVersion":2,"id":"e2","capturedAt":"2026-09-09T06:30:01.000Z","source":"custom-agent","workspaceId":"demo","sessionId":"s1","eventName":"UserPromptSubmit","payload":{"prompt":"Inspect the build"}}
```

读取器会隔离损坏行并继续处理后续有效行。不要格式化为跨多行 JSON，也不要在同一行拼接两个对象。

## 12. HTTP 写入契约

`POST /api/events` 接受三种请求体：

1. 单个事件对象；
2. 事件数组；
3. `{ "events": [...] }` 包装体。

可通过 `X-Astro-Source` 指定来源。成功返回 HTTP 202：

```json
{
  "accepted": 1,
  "events": [
    {
      "id": "evt-018f5f7f",
      "locator": "trace://custom-agent/s1/evt-018f5f7f"
    }
  ]
}
```

`accepted` 只统计本次真正新增的事件。重复 ID 被忽略。请求体超过 `ASTRO_MAX_BODY_BYTES` 返回 413，无效 JSON 返回 400。

### 12.1 转录补采（transcript recovery）

只上报 hook 事件的客户端（WorkBuddy / CodeBuddy / Claude / ZCode）在 payload 里给出
会话转录文件 `transcript_path`；模型的思考与中间回复只存在于该文件。记录器在写入
宿主事件之前读取转录的新增尾部，并写入规范事件：

| 字段 | 值 |
| --- | --- |
| `eventName` | `Reasoning`（思考）或 `AgentMessage`（回复） |
| `payload.recoveredFrom` | 固定 `"transcript"` |
| `payload.client` | 产生转录的客户端名 |
| `payload.messageId` | 转录条目自己的 id（Claude 用 `message.id`），使同一消息的多个块按 `messageId` 合并 |
| `payload.text` / `payload.message` | 转录原文，逐字保留（不经二次拼接或截断） |
| `payload.transcriptKey` | `<kind>:<id>:<正文摘要>`，去重键 |
| `nativeEventName` | `"transcript"` |

- **增量**：游标为字节偏移，存放在 `ASTRO_HOME/transcript-state/<source>-<session>.json`；
  转录文件被重写（变小）时偏移归零，但已记住的 `transcriptKey` 保留，因此 ZCode
  每次 hook 给一个新的临时目录也不会重复写入。
- **有界**：单次最多读 256 KiB、最多解析 200 条；剩余部分留给下一次 hook。
- **路径识别**：`transcript_path` / `transcriptPath` 之外还接受 `session_file` /
  `conversation_file` / `history_file` / `messages_file` / `log_file`（snake 与 camel，
  含嵌套 `payload.*`）；宿主完全不提供路径时，可用 `ASTRO_TRANSCRIPT_PATH=<file>`
  显式指定（支持 `~/`），读取规则与游标完全相同。**Trae 的 hook 不提供转录**
  （其 workbench 包里没有 `transcript_path`），因此 Trae 目前没有可补采的正文。
- **fail-open**：文件缺失、行损坏、形状未知都只损失那一次读取；`ASTRO_TRANSCRIPT_ENRICH=0`
  关闭补采，模块缺失时记录器照常写宿主事件。

**ZCode 还有一个更持久的补采来源**：它的 `transcript_path` 是 hook 读取时
已消失的临时文件，上面的转录补采对 ZCode 拿不到正文。模型的思考与回复存在
宿主的持久 rollout 文件 `~/.zcode/cli/rollout/model-io-<session>.jsonl`
（每个模型调用一行，含 `requestId` / `attempt` /
`response.reasoningText` / `response.text`；目录可用
`ASTRO_ZCODE_ROLLOUT_DIR` 改写）。`plugin/zcode-adapter.cjs` 在每次 hook
写入宿主事件前调用 `plugin/zcode-rollout.cjs` 读取该文件的新增尾部，按模型
产出顺序发出规范事件：

| 字段 | 值 |
| --- | --- |
| `eventName` | `Reasoning`（思考）或 `AgentMessage`（回复） |
| `payload.recoveredFrom` | 固定 `"zcode-rollout"` |
| `payload.messageId` | `zcode-<requestId>`（没有 `requestId` 的行不带 id，同消息快照不合并） |
| `payload.text` / `payload.message` | rollout 原文，逐字保留 |
| `payload.transcriptKey` | `<requestId>:<attempt>:<kind>`，去重键 |
| `nativeEventName` | `"zcode-rollout"` |

- **增量且幂等**：游标为字节偏移（存放在
  `ASTRO_HOME/transcript-state/zcode-rollout-state-<session>.json`，
  `<session>` 为清洗后的会话 ID），去重环保留最多 4000 条
  `transcriptKey`；中断后恢复的流把同一个模型调用写多遍也不会写两遍。
  首次读取取整个文件（上限 8 MiB，单条超限时放大到换行边界），历史思考
  不会被撇在后面。
- **fail-open**：文件缺失、行损坏、状态目录只读都只损失那一次读取，hook
  不会失败；两级补采（转录尾 + 持久 rollout）各自幂等。

**ZCode 子 Agent 补采**：ZCode 给每个派生的子 Agent 建独立子会话，宿主持久化在
`~/.zcode/cli/agents/<parentSessionId>/agent_*/metadata.json`（`childSessionId` /
`profileId` / `description` / `prompt` / `status` / `parentToolUseId` / `createdAt` /
`completedAt` / `outputFile`）与 `~/.zcode/cli/rollout/model-io-<childSessionId>.jsonl`。
`plugin/zcode-rollout.cjs` 的 `recoverZcodeSubagents` 在每次 hook 里按 metadata 为每个子
Agent 建立普通独立会话（`SessionStart` + `UserPromptSubmit`（以 `description` 作为任务标题，
完整 prompt 留在父 `SubagentStart` 的 `payload.prompt`）+ 该子 rollout 补采的
`Reasoning` / `AgentMessage` + 终态 `Stop` / `StopFailure` / `Interrupt`），每条子事件带
canonical 归因键与 `parentId`；同时在父时间线镜像 `SubagentStart`（含 `prompt` /
`description` / `profileId` / `parentToolUseId`）与 `SubagentStop`（含 `result`（读
`outputFile`，上限 256 KiB）/ `subagentStatus` / `error`）。状态写入
`zcode-subagent-state-<parentSessionId>.json`，增量、幂等、fail-open；宿主 UI 中显示为
`General Purpose` 的子 Agent 因此进入 RUN HISTORY / 顶栏切换列表 / fan-out 与 fan-in
数据链路。
旧捕获（恢复逻辑上线前录制的会话）用 `scripts/backfill-zcode-subagents.cjs` 补采：默认 dry-run，
`--apply` 后经 canonical recorder 写入，事件 id 稳定、可重复执行。

### 12.2 保留策略（retention）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/retention/preview?days=<1..3650>` | 只读预览：`{ days, cutoff, now, sessions[], eventFiles, bytes }` |
| `POST` | `/api/retention/prune`，体 `{ "days": 15 }` | 删除过期会话目录，返回 `{ days, cutoff, removed, bytes, directories }`；随后服务端丢弃这些会话的内存副本并广播 `reset` |

过期口径是会话**最后一条事件的 `capturedAt`**，不是文件 mtime；只删除 trace 根下
`events.jsonl` 所在会话目录，`data/demo-events.json` 永不参与。`days` 非整数或越界
返回 400。

## 13. SSE 实时契约

连接 `GET /api/stream` 后可带 `hours=<小时数>`（上限 744）限定首屏快照的时间窗口；
缺省表示不裁剪。窗口以最新事件为锚点，正在执行（active/waiting 且最近 15 分钟有活动）
的会话不受窗口限制，始终带上其全部事件。服务按以下顺序发送：

1. `reset`：快照元数据，`events` 为空，`streaming: true` 表示事件随后逐批发送；
   元数据包含 `eventCount`、`totalEventCount`、`hours`、`truncated`、`anchor`、
   `snapshot`。若客户端用 `since` 指定了服务端仍持有的事件，则改为 `resume`，只补发
   该事件之后的增量；若客户端用 `snapshot` 指定了与当前窗口完全一致的快照签名，
   则改为 `reset-same`，只回一条确认；
2. `trace`：快照事件按每批 400 条发送（与实时事件同一帧类型）；客户端应在 `ready`
   之前缓冲这些帧，收到 `ready` 时一次性替换事件列表，避免逐条追加造成平方级拷贝；
3. `ready`：快照发送完毕，重复上述元数据并附 `connectedAt`；
4. `trace`：连接存续期间的单条新增事件（快照批次与实时事件可能交错，按 ID 去重）；
5. 后续 `reset`：文件截断、发现新 Trace 文件或 Repository 需要全量同步时发送。
   后续 reset 与初始快照共用同一套分块协议——先一条 `events` 为空的 `reset`
   元数据帧，历史事件按 `trace` 批次下发，最后以 `ready` 提交——而不是把全部
   历史塞进单个帧，多 GB 的安装规模因此不会触碰 V8 字符串上限。

`snapshot` 签名是「事件条数 + 全部事件 ID 的滚动哈希」，并带窗口与窗口内条数
（`<historyKey>@<hours>:<count>`），随历史或窗口变化而变化。服务重启后控制台会丢弃
续传游标、改为按当前窗口请求快照，并带上自己已有的签名：历史与窗口都没有变化时
服务端回 `reset-same`（几十字节），页面既不重新传输也不重新解析；有变化时签名不匹配，
照常下发 `reset` + 分批 `trace`。签名只描述「是不是同一份历史」，不参与事件去重。

交互通道（可选交互 Hook）复用同一条流：除上述帧外还会发送 `interaction.open`
（`InteractionRequest`）、`interaction.update`（`InteractionEvent`）与
`interaction.close`（`InteractionResult`）。交互只在连接存续期间有效，`reset` /
`reset-same` 后不补播；写侧为 `POST /api/interactions`、
`POST /api/interactions/<id>/events`、`POST /api/interactions/<id>/close` 与
`GET /api/interactions/<id>`，契约见 `docs/interaction-hooks-zh.md` §5–§6。
`POST /api/events` 仍只写 TraceEvent，不是答案回传通道。

服务声明 `retry: 1000`。普通重连会再次收到快照，因此断线期间遗漏的后续问答能够被
补齐。因标签页长时间不可视而挂起的控制台会用 `?since=<eventId>` 重连，收到只含遗漏
增量的 `resume`，让刷新成本与遗漏量成正比而不是与全部历史成正比；服务端无法定位该
游标时回退到窗口快照。客户端处理 `trace` 时仍应按 ID 去重。

## 14. 导入、导出与兼容

- 页面导入支持 JSON 数组和 JSONL。
- 旧字段如 `event_name`、`session_id`、`tool_use_id` 会在读取时归一化。
- 页面导入只存在当前浏览器内存，不自动写入服务端。
- 页面导出以标准 JSONL 保存当前 Prompt 子运行；没有 Prompt 的会话使用会话级
  兼容回退。
- 未知 `payload` 字段应透传；新增消费者不应只白名单复制已知业务字段。

## 15. 版本演进规则

修改协议时应同时完成：

1. 保持旧字段读取兼容，或明确提供迁移工具。
2. 对新增字段给出缺省值和 nullability。
3. 更新 Hook、HTTP、Browser SDK 和导入路径的测试。
4. 更新中英文架构、用户手册和本协议文档。
5. 对事件 ID、会话键或关联规则的变化增加幂等与回放回归测试。

## 16. 生产者检查清单

- 使用稳定的 `source`、`workspaceId` 和 `sessionId`。
- 每个实际事件生成唯一 `id`；不要按消息文本去重。
- 工具开始和结束复用同一个 `toolUseId`。
- 可用时提供 `turnId`、`parentId` 和单调 `sequence`。
- 时间使用带时区的 ISO 8601。
- 把来源原始名称写入 `nativeEventName`。
- 在发送前避免放入不必要的凭证和大体积二进制内容。
- 用 `/api/health`、`/api/events` 和 `/api/stream` 验证落盘与实时链路。

实现归属、代码证据与交付状态参见
[实现细节与规划状态](implementation-details-zh.md)。
