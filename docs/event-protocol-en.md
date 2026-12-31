# ASTRO Event Protocol Reference

> Protocol version: Schema v2  
> Scope: hook recorder, ChatGPT history import, Browser SDK, HTTP API, JSONL import/export, and frontend projection

## 1. Design Goals

The ASTRO protocol converts lifecycle, message, tool, and subagent signals from different coding agents into one durable event model.

- **Facts first:** standard fields support search and correlation while source detail remains in `payload`.
- **Append only:** one event occupies one JSONL line; normal capture does not rewrite history.
- **Forward compatible:** unknown event names and additional payload fields remain readable.
- **Stable correlation:** sessions, turns, parent/child agents, and tool calls use explicit IDs.
- **Redact before persistence:** common credential fields and secret formats are processed before a write.
- **Local first:** the default root is `~/.astrox`; no remote database is required.

## 2. Canonical Envelope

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

### 2.1 Field Reference

| Field | Type | Required | Meaning and generation rule |
| --- | --- | --- | --- |
| `schemaVersion` | number | yes | Writers emit `2`; readers normalize older input. |
| `id` | string | yes | Unique event ID. Live capture normally uses UUIDs; ChatGPT history import uses a deterministic hash. |
| `capturedAt` | ISO 8601 string | yes | Source or capture time, normalized to an ISO string. |
| `source` | string | yes | Normalized producer such as `trae`, `claude`, `chatgpt`, `workbuddy`, or `browser`. |
| `sourceVersion` | string or null | yes | Producer version when available. |
| `workspaceId` | string | yes | Workspace isolation key; defaults to the first 12 SHA-256 characters of absolute `cwd`. |
| `sessionId` | string | yes | Native session ID, or `unknown-session`. |
| `turnId` | string or null | yes | Native turn ID when available. |
| `parentId` | string or null | yes | Parent agent, subagent, or parent execution ID. |
| `eventName` | string | yes | Canonical ASTRO event name; unknown names are preserved. |
| `nativeEventName` | string | yes | Original producer event name. |
| `toolUseId` | string or null | yes | Correlates tool start and result events. |
| `toolName` | string or null | yes | Tool, function, or native item type. |
| `cwd` | string or null | yes | Working directory or browser context URL. |
| `status` | string or null | yes | Native status or an inferred `failed` marker. |
| `sequence` | number or null | yes | Optional producer sequence. |
| `payload` | object | yes | Redacted native business payload and enriched fields. |
| `locator` | string | yes | Stable locator: `trace://source/session/event`. |

## 3. Source Normalization

Source values are lowercased and classified as follows:

| Input contains | Canonical source |
| --- | --- |
| `claude` | `claude` |
| `chatgpt` or `openai` | `chatgpt` |
| `deepseek` or exact `dsh` | `deepseek` |
| `workbuddy` or `codebuddy` | `workbuddy` |
| `trae` | `trae` |
| `browser`, `chrome`, or `extension` | `browser` |
| anything else | a custom name restricted to `a-z0-9._-` |

Custom producers should use a durable product identifier rather than embedding a version or machine name in `source`.

## 4. Canonical Event Names

ASTRO currently recognizes 18 core canonical events:

| Category | Event | Meaning |
| --- | --- | --- |
| Session | `SessionStart` | Session runtime became observable. |
| Session | `SessionEnd` | Session explicitly ended. |
| Session | `Interrupt` | Session or turn was aborted, cancelled, or interrupted. |
| Interaction | `UserPromptSubmit` | A user submitted one turn, including repeated text. |
| Model input | `ModelPrompt` | A snapshot (version) of the complete prompt the model read when a request was sent; see §9.1. |
| Message | `AgentMessage` | Visible intermediate or final agent message. |
| Message | `Reasoning` | Producer-provided reasoning summary or update. |
| Tool | `PreToolUse` | Tool execution started. |
| Tool | `PostToolUse` | Tool execution returned successfully. |
| Tool | `PostToolUseFailure` | Tool execution returned a failure. |
| Interaction | `PermissionRequest` | The agent requested permission or confirmation. |
| Interaction | `Elicitation` | The agent is waiting for structured user input. |
| Interaction | `ElicitationResult` | Requested user input was received. |
| Signal | `Notification` | Runtime signal that has no more specific canonical meaning. |
| Subagent | `SubagentStart` | A child agent started. |
| Subagent | `SubagentStop` | A child agent stopped and returned. |
| Turn | `Stop` | The current response completed; the session subscription remains open. |
| Turn | `StopFailure` | The current response stopped because of a runtime or API failure. |

Rate-limited `StopFailure` events and waiting notifications retain their
native semantics so the UI can show a waiting state. Other unknown names
survive normalization and render with Unknown semantics.

When an interaction hook request closes, the service writes one `Notification`:
`payload` carries `notification_type` (`answer_applied` / `answer_cancelled` /
`interaction_timeout` / `fallback_prompt`), `notification_id`,
`interaction_request_id` and an `answered` count. It describes the outcome and
the device, never an answer value, and passes through the §10 recursive
redaction before it is written.

The projection layer maps `PermissionRequest`, `PermissionDenied`,
`Elicitation`, `ElicitationResult`, and `Notification` to the
`user.question` display key. Generic tool lifecycles named
`AskUserQuestion`, `request_user_input`, or `UserQuestion` map to the same
atom. Their start and completion events open and close one waiting interaction.

**Whether it blocks is decided by answerable parameters**, by the one
predicate `isBlockingUserQuestionStartEvent` in `src/lib/trace-event-kind.ts`:

- A `PermissionRequest` or a `notification_type=permission_prompt`
  `Notification` is a question start only when it carries a non-empty
  `questions` / `plan`. Only then does it enter `user.question`, turn the run
  `waiting`, and offer an answer box in the Flow inspector.
- Without parameters it is a host **system authorization** (the many
  `PermissionRequest(Bash/Edit)` rows in ZCode logs, WorkBuddy's "needs your
  permission to use AskUserQuestion" notification). It displays as
  `permission.request`, never blocks or offers an answer. A bare
  `PermissionRequest(Bash/Edit)` projects onto Action Gate; WorkBuddy's
  notification naming a question tool stays on the User Question atom in the
  `delta` phase, so when the real `questions` arrive with a later `PreToolUse`
  the canvas is already on that atom and the parameterized question is
  reachable. Naming a tool in prose only recognises the shape.
- Plain `idle_prompt` / `auth_success` notifications stay runtime signals with
  their existing display key.

Persisted `eventName` and `nativeEventName` values remain unchanged for
inspection.

Plan approval is another `user.question` payload shape: ZCode and Claude Code
report it as `PermissionRequest` with `toolName: ExitPlanMode`, and the question
text is the full Markdown plan in `tool_input.plan` — there is no `questions`
array and no `message`. The capture side keeps that field verbatim;
`src/lib/user-question-content.ts` is the single reader, and the Input preview
renders the plan as a `Plan` section without rewriting the persisted event. The
matching `Pre/PostToolUse` rows preview the plan through `hasPlanContent()` but
stay `tool.call` / `tool.result`, so they never enter the user-question atom.

With the optional auto-approve decision hook enabled, the host injects the
answer into the tool input: `tool_input.answers` maps each question's text to
the chosen option label (comma-joined for multi-select), and
`PostToolUse.tool_response.answers` may carry the same result. **This field is
injected by the host hook, not produced by the agent.** The `TraceEvent` is
still persisted verbatim; `src/lib/user-question-content.ts` only parses it for
the preview, never rewriting the event, its status or its classification.
Auto-approval introduces no new canonical event name, so the
`PermissionRequest` / `PostToolUse` pairing and waiting-state rules are unchanged.

The full interaction-hook flow (option clicks, free-text input, cancel, timeout
and Agent notification), message formats and field constraints are specified in
`docs/interaction-hooks-en.md`. It reuses the same `answers` payload rule:
`tool_input.answers` is still injected by the host hook, not a new fact produced
by the console.

### 4.1 Error and Exception Events

An exception is not one event but four different blast radii. The same fault
must produce the same persisted status and derived run state on every client,
so the contract fixes scope, event, trigger, and behavior together.

| Scope | Event | Trigger | Persisted `status` | Derived state | Terminal |
| --- | --- | --- | --- | --- | --- |
| Tool | `PostToolUseFailure` | A tool call returned a failure; paired with `PreToolUse` by `toolUseId` | `failed` | `failed` | No |
| Tool | `PostToolUse` | Success channel carried `tool_response.error` or `exitCode > 0` | producer value | `failed` | No |
| Turn | `StopFailure` | A model or API fault prevented the turn from finishing | `failed` | `failed`; `waiting` when throttling evidence is present | Yes |
| Turn | `Stop` + `status=failed` | The client folds the failure into its stop event (ChatGPT `turn.failed`) | `failed` | `failed` | Yes |
| Interaction | `PermissionDenied` | The auto-mode classifier denied a tool call, or the user rejected it | producer value | `failed`; `waiting` when `payload.retry=true` | No |
| Session/Turn | `Interrupt` | The user aborted or cancelled, or the runtime was stopped | `interrupted` | `terminated` | Yes |
| Session | `SessionEnd` | The session ended, including abnormal exits | producer value | `terminated` | Yes |

Precedence is fixed: **termination > waiting > failure > stop > recovery**.
Termination evidence is never rewritten by later progress. `waiting` and
`failed` only return to `active` on execution progress while no terminal
evidence has arrived.

Five boundaries:

1. **Tool failures do not escalate to terminal.** A tool failure marks the step
   and the run `failed`, but later progress or a `Stop` supersedes it. Only a
   turn-level failure is terminal.
2. **Throttling is not a failure.** A `StopFailure` or `Notification` carrying
   `rate_limit`, `overloaded`, `retry_after`, `backoff`, or `throttl` evidence
   derives `waiting` instead of a crash.
3. **Tool events never imply termination.** `Interrupt` and `SessionEnd`
   terminate directly. Other events terminate when `status` is `aborted` /
   `cancelled` / `interrupted` / `terminated`, or when the native name or
   `payload.reason` carries abort semantics. `PreToolUse`, `PostToolUse`,
   `PostToolUseFailure`, and any event carrying `tool_response` are excluded: a
   tool error whose text mentions "terminated" stays a tool failure. A custom
   producer naming its own event (`session.cancelled`) is still honored.
4. **`PermissionDenied` is a user decision**, not a technical fault. It
   participates as a recoverable failure without changing the persisted
   `eventName`; `retry=true` derives `waiting`.
5. **Producer status wins.** The recorder never overwrites an explicit
   `status`. Only when it is absent does the recorder infer `failed`
   (`PostToolUseFailure`, `StopFailure`) or `interrupted` (`Interrupt`) from the
   canonical event name, so clients that deliver no payload reach the same
   conclusion as clients that do.

Exception capture entry points per client (`—` means the client produces none,
not "not implemented yet"):

| Exception | Claude | ChatGPT | WorkBuddy | Trae | ZCode | DeepSeek | OpenCode | Pi |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Tool failure | `PostToolUseFailure` | folded into `PostToolUse` + `failed` | `PostToolUseFailure` | folded into `PostToolUse` | `PostToolUseFailure` | `tool/result` `isError` | `session.tool.failed` | `tool_result` `isError` |
| Turn/model failure | `StopFailure` | folded into `Stop` + `failed` | `StopFailure` | `StopFailure` | — | `turn/end` `failed` / `blocked` | derived `session.step.failed` | `message_end.stopReason=error` |
| User rejection | `PermissionDenied` (auto-mode classifier only) | — | `PermissionDenied` | `PermissionDenied` | — | — | `permission.replied` with `reply=reject` | — |
| Abort/interrupt | — (only `Stop` / `StopFailure`) | `Interrupt` | — | `Interrupt` | — | `turn/end` `aborted` / `interrupted` | derived `session.execution.interrupted` | `message_end.stopReason=aborted` |

Failure detail is read from `payload.error_message`, `payload.denial_reason`,
`payload.reason`, `payload.error`, then `payload.message`, truncated to 120
characters. `payload.error_type` keeps the native error class so throttling can
be distinguished from a real fault.

Exception hooks share the execution rules of every other hook: a 5 second
timeout, exit code 0 on every path, and write or configuration failures
reported on stderr with that single event dropped. **Observability must never
block the agent.**

## 5. ChatGPT Mapping

| ChatGPT record | ASTRO event |
| --- | --- |
| `session_meta`, `thread.started` | `SessionStart` |
| `turn.started`, runtime errors, other status signals | `Notification` |
| `turn.completed`, `task_complete` | `Stop` |
| `turn.aborted`, `turn.cancelled`, `turn_aborted` | `Interrupt` |
| tool-like `item.started` | `PreToolUse` |
| tool-like `item.completed` | `PostToolUse` |
| `agent_message`, `assistant_message` | `AgentMessage` |
| `reasoning` | `Reasoning` |
| user-role message | `UserPromptSubmit` |

Tool-like items include `command_execution`, `file_change`, `mcp_tool_call`, `web_search`, `function_call`, and `custom_tool_call`.

The DeepSeek Harness bundle consumes canonical Session events directly:
`user/message` becomes `UserPromptSubmit`, `assistant/message` becomes
`AgentMessage`, `tool/call` and `tool/result` become tool start/result events,
and `turn/end` becomes `Stop` or `Interrupt`. Other Harness events are retained
as `Notification`.

The Harness stamps `data.turn` only on `turn/start`, `step/*`, tool calls, the
message, and `turn/end`; the prompt and the inbox notifications inside the same
turn carry no number. The adapter remembers the current turn per session and
writes that `turnId` onto every event between `turn/start` and `turn/end`
(cleared afterwards), so one turn reaches the trace file with a single turn ID
and no reader has to infer it from a neighbour.

## 6. Identity and Correlation

### 6.1 Session isolation

Consumers must use the complete session key:

```text
source::sessionId
```

Native session IDs alone are not globally unique across platforms, so consumers include the source. `workspaceId` is only a workspace aggregation dimension: one session that changes `cwd` mid-run can report different `workspaceId` values, but the same `source + sessionId` must stay one session.

### 6.2 Tool pairing

A `PreToolUse` event pairs with `PostToolUse` or `PostToolUseFailure` through `toolUseId`. The trajectory model renders the pair as one step and calculates its duration. An unmatched start remains running.

### 6.3 Parent/child execution

`parentId` and source fields such as `agent_id` or `subagent_id` identify delegated work. ASTRO creates a dynamic execution domain for observed subagents. Structural steps without direct evidence are marked `INFERRED`.

#### 6.3.1 Subagent session capture contract (issue #42)

A child Agent with its own session is written into the existing "one directory per session" JSONL layout. Its first (or every) event payload carries the #36 canonical attribution keys:

```json
{
  "parentSessionId": "<parent session id>",
  "subagentAgent": "<host name>",
  "subagentHandle": "<spawn handle>",
  "subagentSessionId": "<this child's real session id>"
}
```

The parent session's `SubagentStart` payload carries the same keys; the two chains mirror each other on `parentSessionId` + `subagentSessionId`, paired by `Set` equality with **no new keys**. Omitted fields are absent, never empty placeholders. The single frontend reader is `getSubagentAttribution` in `src/lib/trace-model.ts` (WeakMap-cached per event); `messageSubagent`, RUN HISTORY / LOG rows, Agent view badges and topology subdomains all derive from it, never from event names. Message-level role/name, triggering message, fan-out / fan-in groups and data passing are derived from that reader plus the subagent run index only in `src/lib/subagent-messages.ts` (see §6.3.4).

#### 6.3.2 Per-host spawn evidence table

| host | mode | spawnEvidence | coverage |
| --- | --- | --- | --- |
| `pi` | `write-parent` | `SubagentStart`; env `PI_SUBAGENT_DEPTH` / `PI_SUBAGENT_STACK` / `PI_SUBAGENT_DELEGATION` and session JSONL `pi-subagent:delegation`; handleFields `parentSessionId` / `childSessionId` / `agent` / `handle` | `full` |
| `deepseek` | `independent` | `session.header.parentSession` on `session/created`, `session/event`, `session/disposed` → `parentId`, `subagentSessionId = session.id`, `subagentAgent = "deepseek"` | `partial` |
| `claude` | `none` | `SubagentStart` / `SubagentStop` hooks carry no child session id | `none` |
| `workbuddy` | `none` | `SubagentStart` / `SubagentStop` / `TeammateIdle` hooks pass `--event=` with no stdin payload | `none` |
| `chatgpt` | `none` | `SubagentStart` / `SubagentStop` hooks carry no child session id | `none` |
| `opencode` | `none` | current global event subscription exposes no parent field | `none` |
| `zcode` | `independent` | `~/.zcode/cli/agents/<parentSessionId>/agent_*/metadata.json` (`childSessionId` / `profileId` / `description` / `prompt` / `status` / `parentToolUseId` / `createdAt` / `outputFile`; `ASTRO_ZCODE_AGENTS_DIR` overrides the root) + the child's own `~/.zcode/cli/rollout/model-io-<childSessionId>.jsonl` (`querySource: "subagent"`); parent timeline mirrors `SubagentStart` / `SubagentStop` | `partial` |

Hosts not marked `full` / `partial` keep today's behaviour with zero regression. The table tracks observed host capability; it does not pre-declare coverage.

#### 6.3.3 Presentation decisions (Q1–Q4)

- **Q1 session mode**: both modes coexist. Pi = `write-parent` (unchanged); DeepSeek = `independent` + canonical attribution.
- **Q2 presentation**: child sessions are independent RUN HISTORY rows outside the parent's Prompt thread, carrying a `SUB AGENT · <name>` message-type marker, a `PARENT` jump and `FAN-OUT i/N` / `FAN-IN i/N` positions; main rows carry an explicit `MAIN · <source>` and no longer repeat the same-name `AGENT <source>` (the host tag is only added for a child whose name differs from the host source). Orphan rows without attribution degrade to ordinary rows; ownership is never guessed.
- **Q3 live semantics**: child runs count in `N LIVE` and reuse `isLiveRunStatus`, `isFreshLiveRun`, `collectLiveRunKeys`, `scopeLiveRunIndex` and `pinLiveRunHistory` with no second liveness rule.
- **Q4 main/sub switching**: the `MAIN / SUB AGENT` switcher lives on the canvas toolbar's second line (`canvas-toolbar`'s `toolbar-context`, beside `MAIN · <source> · N events`), covering EXECUTION TOPOLOGY, RUN TRAJECTORY and AGENT RECORD, instead of the cramped LOG header. Every view shares one rich dropdown (`AgentScopeSelect`, a Popover): the trigger shows the active role (MAIN / SUB AGENT), the task name (the child's captured `description`) and FAN-OUT / FAN-IN counts, and the menu lists MAIN plus every child run of the current main session — each row with a role avatar, task title, agent type / handle / status, `FAN-OUT i/N`, `FAN-IN i/N` and `↓` / `↑` data summaries; it renders **only when a child run exists — with no child runs the whole switcher is absent (no disabled placeholder)**. Switching writes only root state `messageAgentFocus` and re-projects existing selection; no new view surface. Preference `ASTROX_SUBAGENT_VIEW` defaults to `main` and resets per session. The toolbar's session facts read as **one bordered block** (`agent-header-block`): a role badge with an icon (Bot=MAIN, GitFork=SUB AGENT) plus name/handle/event count — a child additionally carries its return-state chip (returned / running · waiting / waiting / failed / terminated, the same `agentReturnState` the communication panel uses) — followed by a **2×2 mini-grid**: a main session shows `FAN-OUT n` / `FAN-IN r/n` / `↓ outbound o` / `↑ inbound i` (zero values stay visible so the header shape never shifts); a child shows the `← MAIN` return plus its own `FAN-OUT i/N` / `FAN-IN i/M or pending` / `↓ outbound` / `↑ inbound` snippets. Every cell's hover title carries the **complete detail** — the main grid's FAN-OUT cell lists every child (name, handle, state, position, trigger), FAN-IN lists returned and pending children, the data cells quote the full text per child; the child cells include the trigger message and correlation keys. TRIGGER and LINK live in the hover titles instead of taking their own segments.

#### 6.3.4 Message correlation, fan-out / fan-in and data passing

`src/lib/subagent-messages.ts` is the single derivation for message-level main/child relationships; its inputs are the session pool, `getSubagentAttribution` and the subagent run index. It never rewrites `TraceEvent` and adds no persisted field.

- **Link (`SubagentMessageLink`)**: grouped by canonical `origin` (`subagentSessionId` → `subagentHandle` → `subagentAgent` → `parentSessionId`); it maps `parentSessionId ↔ subagentSessionId` and `subagentHandle`, and points at both the child session row (when independent) and the parent row.
- **Triggering message**: the parent session's Prompt run (message) containing `SubagentStart` is the trigger; its `messageKey` / `title` / `index` and the spawn's 1-based LOG row in the parent are recorded. Without a mirrored `SubagentStart` the trigger stays empty and reads "not captured" — ownership is never guessed.
- **fan-out / fan-in groups**: children spawned by the same parent session + triggering message form one fan-out group (`{ groupKey, index, total }`); children in that group with a captured `SubagentStop` form the fan-in group (`{ groupKey, index, total }`), while unreturned ones read `PENDING`.
- **Data passing**:
  - outbound (main → child): fields of the `SubagentStart` payload minus correlation keys (`parentSessionId` / `subagentAgent` / `subagentHandle` / `subagentSessionId` / `runtime` / `parentId`), with primary text from `prompt` / `task` / `message` etc.; when the payload carries only correlation keys it falls back to the child's first `UserPromptSubmit`; `write-parent` mode searches the parent timeline by the same origin.
  - inbound (child → main): non-correlation fields of the `SubagentStop` payload, falling back to the child's last `AgentMessage` or the `Stop` response text.
  - When nothing was captured the UI reads "not captured" or "waiting for return (no SubagentStop captured)"; nothing is invented.

- **Late-event attribution and revival**: a prompt run closes at its terminal event, but mirrors written afterwards still join the prompt that launched them (the trigger never reads "not captured" because of slicing, and LOG / AGENT RECORD can trace the handoffs). While a spawned child has not returned, the message is not really over: the run returns to `active` (detail `N sub agents running (original <terminal reason>)`, clock advancing to the newest mirror); once fan-in lands the run settles back onto its terminal state carrying the updated data. Ordinary (non-mirror) noise never reopens a closed run.
- **Direction-aware primary text**: outbound (spawn / child-prompt) prefers `prompt` / `task` / `message` / `query` / `instructions` / `description`…; inbound (stop / child-reply) prefers `result` / `output` / `response` / `responseText` / `responsePreview` / `last_assistant_message` / `message` / `summary` / `content` / `text` / `error`. On the stop side `description` stays an ordinary field, so a task label is never mistaken for returned data; a failed child surfaces the host-recorded `error`.
- **Presentation**: RUN HISTORY rows carry an explicit `MAIN · <agent>` or `SUB AGENT · <name>` marker (never repeating a same-name host tag), show `FAN-OUT` / `FAN-IN` plus the parent jump; the role / PARENT / fan tags share the exact base chip styling of the `AGENT` / `STATUS` tags (the role reads through a quiet text accent instead of a heavier box), and the hover card adds `ROLE` / `TRIGGERED BY` / `CORRELATION` / `DATA TO CHILD` / `DATA FROM CHILD`; LOG rows no longer put a role text badge before the name: the role mark is a small icon right after the event key (Bot for main, GitFork for child, colored by role), whose hover `title` carries the full identity, trigger, correlation keys, fan-in/out and data summaries, while a click keeps the existing selection/locate tracing; the canvas toolbar's second line renders the session facts as one block (see Q4). AGENT RECORD renders the **`AgentCommunicationPanel` (AGENT communication)** above the transcript: the page keeps only one slim header row (`AGENT COMMUNICATION` label plus a dropdown trigger `{n} tasks · r/n returned · ↓o ↑i`) and the task cards open as a **floating dropdown** (`agent-comm-menu`, no page height spent) — each card keeps its content (task name, `FAN-OUT i/N`, return state, agent type / handle, trigger and `↓ outbound` / `↑ inbound` snippets with full text on hover; clicking a card opens that child's messages); on a child it renders sibling navigation (`← back to MAIN`, `task i/N`, previous / next subagent) with the same return-state chip plus the trigger, group position and both data directions in full; with nothing to correlate the whole panel is absent. Main-agent step cards carry no `MAIN` badge and a child session's own steps carry no per-step `SUB AGENT` badge; only agent-to-agent communication inside the main timeline (a child's reply message and the session's `SubagentStart` / `SubagentStop` handoffs) carries the `SUB AGENT · <name>` marker, and `SubagentStart` / `SubagentStop` steps additionally render a structured FAN-OUT / FAN-IN block (route, trigger, correlation keys, sibling group, both data directions and an open-child-session action). Every derivation reads `src/lib/subagent-messages.ts` only.

### 6.4 Turns

An explicit `turnId` takes precedence. When a producer has no turn ID, the trajectory model infers boundaries from prompts, stop events, and ordering. Inference affects presentation only and never rewrites raw events.

Turn numbers come from one place, `buildTraceTurnIndex` in
`src/lib/trajectory-model.ts`; the LOG grouping and the trajectory view read
that same result:

- A source that numbers its own turns keeps that number. DeepSeek Harness
  writes `data.turn` as `turnId` (a string) and as `payload.turn` (a number);
  both spellings are one turn, and a resumed session may legitimately start at
  turn 5 — the console shows `TURN 05` rather than renumbering it to `TURN 01`.
- An opaque identity (for example `turn_1`) takes the next ordinal in
  first-seen order. A numeric identity that regresses (a restarted counter)
  takes a new ordinal, so a later turn never reads lower than an earlier one.
- Events without an identity stay in the executing turn, and a leading preamble
  (session start, the prompt itself) joins the first turn it introduces instead
  of opening an empty `TURN 01` group.
- Hook sources with no identity at all still infer turns from prompts and
  ordering, numbered from 1 inside each prompt run.
- The switch to the identity path is "any event in the batch carries an
  identity", not "most events do". A source that names even one turn is
  authoritative for the whole batch: unnumbered events ride in the turn that
  was executing, and a later `UserPromptSubmit` does not open a new turn. The
  official adapters honour this (DeepSeek/ChatGPT stamp every turn,
  Claude/ZCode/Pi/WorkBuddy stamp none). A *partially*-stamped source — a
  third-party HTTP collector or a future adapter that names only some turns —
  is the documented exception: its unnumbered later prompts fold into the
  previous turn rather than opening a new group, because identity presence
  already marked the source authoritative. This is a contract, not a
  heuristic, so a new adapter that stamps turns unevenly must either stamp
  every turn or none.

The console additionally derives a prompt run at every `UserPromptSubmit`.
That run includes the prompt and all following events before the next prompt.
The first run is classified as `initial`; later runs are `follow-up`. This is a
read-time UI projection, not a new protocol field or persisted record.

## 7. Session State and Duration

`Stop` completes a response, not the session. A later `UserPromptSubmit` with
the same session ID starts a new Prompt run and returns the event-derived state
to `active` until another stop, wait, failure, or termination signal.

### 7.1 Event-derived state

Events are reduced in deterministic order. Later applicable events replace
earlier state:

| Event or condition | Event-derived state | Notes |
| --- | --- | --- |
| `SessionStart` or `UserPromptSubmit` | `active` | A new Prompt starts a new diagnostic interval. |
| Permission, user-question, rate-limit, backoff, or explicit waiting signal | `waiting` | Waiting is not failure or termination. |
| Execution progress after `waiting` or `failed` | `active` | New evidence shows execution resumed. |
| Failure signal | `failed` | Remains until later progress, Prompt, or terminal evidence. |
| `Stop` | `complete` | Completes only the current answer. |
| `Interrupt`, `SessionEnd`, cancel, abort, or equivalent signal | `terminated` | Explicit terminal evidence. |
| Newer session for the same source and workspace | older active session becomes `terminated` | Prevents an abandoned session from remaining live forever. |

This state belongs to the read model. Producers should emit observed events
rather than synthesizing a timeout event.

### 7.2 Duration and effective display state

Completed duration is last event minus first event. For `active` and `waiting`
Prompt runs, the candidate live duration is:

```text
max(recorded span, now - start)
```

The frontend compares that value with
`appTimings.activeRunTimeoutMs`, which defaults to 24 hours:

| Candidate duration | Effective duration | Effective status |
| --- | ---: | --- |
| `< timeout` | candidate duration | event-derived status |
| `= timeout` | timeout | `terminated` |
| `> timeout` | timeout | `terminated` |

Terminal event-derived states bypass the live calculation; their recorded
duration and status are preserved. The Session parent row and the nested Prompt
row advance under the same rule: for `active` or `waiting`, and freeze for
`complete`, `failed`, or `terminated`.

The timeout is an effective UI projection. It does not append an event, replace
the stored session state, or change JSONL. It stops selected-run live animation
and running markers. The page removes its one-second refresh interval when no
displayed parent or Prompt remains eligible to advance. Reloading recomputes the
same result from events, timestamps, current time, and the configured limit.

### 7.3 Boundary examples

With a 24-hour limit:

- `23:59:59.999` remains live;
- `24:00:00.000` is capped and displayed as `terminated`;
- a 30-hour completed historical run remains complete with a 30-hour duration;
- a waiting nested Prompt times out while its parent row keeps advancing,
  because a `waiting` latest Prompt still counts as live; only a terminal
  latest Prompt freezes the parent;
- changing the limit affects presentation after rebuilding the frontend and
  does not migrate stored events.

## 8. Ordering and Idempotency

- JSONL preserves append order.
- Repository aggregation sorts by `capturedAt`, then `id`.
- Session construction sorts by `capturedAt`, then `sequence` for equal times.
- API and repository writes deduplicate by event `id`.
- ChatGPT history IDs depend on file path, line number, timestamp, type, and call ID, making unchanged imports repeatable.
- Live hooks generate a new ID for each real event. Identical follow-up questions and answers remain separate events.

Never deduplicate by message text, and never compare sequence numbers across unrelated producers.

## 9. Payload Enrichment

| Event | Canonical payload field | Fallback sources |
| --- | --- | --- |
| `UserPromptSubmit` | `prompt` | message, nested message, textual content |
| `AgentMessage` | `message` | nested message, item text, textual content |
| `PreToolUse` | `tool_input` | item arguments, command, or the item itself |
| `PostToolUse*` | `tool_response` | item output, result, or the item itself |

`AgentMessage` also carries optional `messageId` and `streamed`. Throttled accumulated snapshots and the final complete message of one reply share the same `messageId`; snapshots are marked `streamed: true` so consumers can merge the prefixes into a single reply. Older events without these fields are still shown as independent events.

String tool arguments are parsed as JSON when possible and otherwise preserved verbatim.

### 9.1 Model Input Snapshot (`ModelPrompt`)

`ModelPrompt` carries `payload.modelPrompt`: the complete prompt state (one version) the host exposes when a model request is sent. Capture only host-provided evidence; a host that exposes nothing produces no such event (zero regression), and captured events are never used to reconstruct a "full prompt". The event does not carry result content: assistant replies and tool results stay on `AgentMessage` / tool events, and `history` only anchors existing events by `messageId` without copying their body.

| Field | Meaning |
| --- | --- |
| `version` | Monotonic version number within one agent's (attribution-grouped) session, starting at 1 |
| `parentVersion` | Previous version number; `null` for the chain head |
| `executedAt` | Host-provided time the model read / the request was sent (ISO 8601). When absent, consumers fall back to the event `capturedAt` and mark `executedAtInferred: true` |
| `change.kind` | Why this version exists: `initial` / `system` / `tool` / `history` / `memory`, combinable as `system+tool` |
| `change.inferred` | `true` when the capture side derived the kind from the structural diff against the previous version; `false` when the host provided it |
| `system` | `{ text, source? }`; omitted when the host does not expose a system prompt |
| `tools` | `[{ name, description? }]`; aligned by `name` |
| `history` | `[{ role, messageId, contentLength }]`; no result body is copied |
| `memory` | `[{ id, label, content? }]`; omitted when the host exposes no memory / rules channel, never an empty array |
| `postCompaction` / `compactEventId` | `true` on the first version after compaction, pointing at the same-turn `PostCompact` event id |
| `requestMeta` | `{ model?, requestId? }` |
| `truncated` / `truncatedBytes` | Set when a volume cap truncated the snapshot; visible, never silent |

Change-point driven: a request whose structural state equals the previous version produces no new version. Versions are browsed and diffed only inside one agent's sequence (no cross-agent diff); post-compaction history changes correlate with the same-turn `PreCompact` / `PostCompact` events. The front end has one definition for sequences, chain breaks and diff (`buildModelPromptSequences` / `diffModelPrompt` in `src/lib/model-prompt.ts`); previews go through `payloadToMarkdown`, never a second renderer.

Host capability matrix (v1 implements `pi` only; every other host keeps zero regression and produces no placeholder):

| Host | Full request | Messages only | Initial state | Post-compaction | Channel | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| pi | ✅ | ✅ | ✅ | ✅ | `before_provider_request` + `before_agent_start` + `session_compact` | First covered host; the provider payload is the final serialized request |
| opencode | ⚠️ partial | ✅ | ✅ | ✅ | plugin hooks / server events | System prompt only; no tool declarations; not covered in v1 |
| claude | ❌ | ✅ | ❌ | TBD | hook (`transcript_path`) | Hooks see no request body; transcript has no system / tools; not covered in v1 |
| zcode | ❌ | ⚠️ tail window | ❌ | ✅ | rollout `model-io-*.jsonl` | Has `tools` and a tail-windowed `messages`, no system prompt; not presented as a full prompt; not covered in v1 |
| chatgpt / deepseek / workbuddy / others | ❌ | ❌ | ❌ | ❌ | no model-input hook | Zero regression |

Volume policy: `system.text` ≤ 256 KiB, one tool `description` ≤ 8 KiB, one `memory.content` ≤ 64 KiB; over-cap content is truncated with `truncated` / `truncatedBytes`. `history` stores no body and is therefore bounded by construction.

## 10. Redaction Before Write

Keys matching common authorization, cookie, password, secret, API key, token, credential, and private-key forms are recursively replaced with `[redacted]`. Strings are also scanned for Bearer tokens, `sk-` keys, common secret assignments, and three-part JWTs.

This is a risk-reduction rule set, not complete DLP. Prompts, source code, paths, and business data may still be sensitive. Inspect a trace before sharing it.

## 11. JSONL Rules

Each physical line must be one complete JSON object. The reader isolates a malformed line and continues with later valid lines. Do not pretty-print one event over multiple lines or concatenate multiple objects on one line.

## 12. HTTP Ingestion Contract

`POST /api/events` accepts a single object, an array, or `{ "events": [...] }`. `X-Astro-Source` may override the source. A successful write returns HTTP 202:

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

`accepted` counts only newly appended IDs. Oversized bodies return 413 and malformed JSON returns 400.

### 12.1 Transcript recovery

Hook-only clients (WorkBuddy / CodeBuddy / Claude / ZCode) name their session
transcript as `transcript_path` in the hook payload; the model's thinking and
intermediate replies exist only in that file. Before writing the host event,
the recorder reads the transcript's new tail and emits canonical events:

| Field | Value |
| --- | --- |
| `eventName` | `Reasoning` (thinking) or `AgentMessage` (reply) |
| `payload.recoveredFrom` | always `"transcript"` |
| `payload.client` | the client that produced the transcript |
| `payload.messageId` | the transcript entry's own id (Claude uses `message.id`), so blocks of one message merge by `messageId` |
| `payload.text` / `payload.message` | the verbatim transcript text (no re-joining, no truncation) |
| `payload.transcriptKey` | `<kind>:<id>:<body digest>`, the de-duplication key |
| `nativeEventName` | `"transcript"` |

- **Incremental**: the cursor is a byte offset stored in
  `ASTRO_HOME/transcript-state/<source>-<session>.json`. A rewritten (shrunk)
  file resets the offset but keeps the remembered `transcriptKey` values, so
  ZCode's fresh temp directory per hook cannot duplicate a step.
- **Bounded**: one read takes at most 256 KiB and parses at most 200 entries;
  the rest waits for the next hook.
- **Path lookup**: besides `transcript_path` / `transcriptPath`, the recorder
  accepts `session_file` / `conversation_file` / `history_file` /
  `messages_file` / `log_file` (snake and camel, nested under `payload`). A
  host that names no file at all can be pointed at one with
  `ASTRO_TRANSCRIPT_PATH=<file>` (`~/` expands); the read rules and the cursor
  are identical. **Trae's hook publishes no transcript** (its workbench bundle
  has no `transcript_path`), so Trae has no body to recover today.
- **Fail-open**: a missing file, a corrupt line or an unknown shape costs only
  that read. `ASTRO_TRANSCRIPT_ENRICH=0` disables recovery, and a missing
  module leaves the host event untouched.

**ZCode has a second, more durable source of recovery**: its `transcript_path`
 is a short-lived temp file that is already gone by the time the hook reads it,
 so the transcript recovery above yields no body for ZCode. The model's
 thinking and replies live in the host's durable rollout file
 `~/.zcode/cli/rollout/model-io-<session>.jsonl` (one line per model call,
 with `requestId` / `attempt` / `response.reasoningText` /
 `response.text`; the directory is overridden by `ASTRO_ZCODE_ROLLOUT_DIR`).
 On every hook, `plugin/zcode-adapter.cjs` calls `plugin/zcode-rollout.cjs`,
 which reads the file's new tail before the host event is written and emits
 canonical events in the order the model produced them:

| Field | Value |
| --- | --- |
| `eventName` | `Reasoning` (thinking) or `AgentMessage` (reply) |
| `payload.recoveredFrom` | always `"zcode-rollout"` |
| `payload.messageId` | `zcode-<requestId>` (a line without a `requestId` gets no id, so snapshots of one message do not merge) |
| `payload.text` / `payload.message` | the verbatim rollout text |
| `payload.transcriptKey` | `<requestId>:<attempt>:<kind>`, the de-duplication key |
| `nativeEventName` | `"zcode-rollout"` |

- **Incremental and idempotent**: the cursor is a byte offset stored in
  `ASTRO_HOME/transcript-state/zcode-rollout-state-<session>.json`
  (`<session>` is the sanitized session id); the de-duplication ring keeps at
  most 4000 `transcriptKey`s, so a resumed stream that re-writes the same
  model call is never recorded twice. The first read takes the whole file
  (bounded at 8 MiB, growing to the record's newline when one line exceeds
  the bound), so older thinking is not stranded.
- **Fail-open**: a missing file, a corrupt line or a read-only state
  directory costs only that read; the hook never fails. Both recovery levels
  (transcript tail + durable rollout) are idempotent on their own cursors.

**ZCode subagent recovery**: ZCode creates an independent child session per
delegated agent. The host persists each child in
`~/.zcode/cli/agents/<parentSessionId>/agent_*/metadata.json` (`childSessionId` /
`profileId` / `description` / `prompt` / `status` / `parentToolUseId` /
`createdAt` / `completedAt` / `outputFile`) plus
`~/.zcode/cli/rollout/model-io-<childSessionId>.jsonl`. On every hook,
`recoverZcodeSubagents` in `plugin/zcode-rollout.cjs` turns each metadata record
into an ordinary independent child session (`SessionStart`, `UserPromptSubmit`
using `description` as the task title while the full prompt stays on the
parent `SubagentStart`'s `payload.prompt`, recovered `Reasoning` /
`AgentMessage` steps from the child rollout, and a terminal `Stop` /
`StopFailure` / `Interrupt`), with canonical attribution keys and `parentId` on
each child event. The parent timeline mirrors `SubagentStart` (carrying
`prompt` / `description` / `profileId` / `parentToolUseId`) and `SubagentStop`
(carrying `result` read from `outputFile`, capped at 256 KiB, plus
`subagentStatus` / `error`). State lives in
`zcode-subagent-state-<parentSessionId>.json`; recovery is incremental,
idempotent and fail-open. Hosts' `General Purpose` subagents therefore appear in
RUN HISTORY, the header switcher, and the fan-out / fan-in data chain.
Captures recorded before that recovery shipped are backfilled by
`scripts/backfill-zcode-subagents.cjs` (dry-run by default, `--apply` writes
canonical events with stable, idempotent ids).

### 12.2 Retention

| Method | Path | Contract |
| --- | --- | --- |
| `GET` | `/api/retention/preview?days=<1..3650>` | Read-only preview: `{ days, cutoff, now, sessions[], eventFiles, bytes }` |
| `POST` | `/api/retention/prune` with `{ "days": 15 }` | Deletes expired session directories, returns `{ days, cutoff, removed, bytes, directories }`, then drops those sessions from memory and broadcasts `reset` |

Expiry is the session's **newest event `capturedAt`**, never the file mtime.
Only `events.jsonl` session directories under the trace root are deleted;
`data/demo-events.json` is never a candidate. A non-integer or out-of-range
`days` is a 400.

## 13. SSE Contract

`GET /api/stream` accepts `hours=<n>` (capped at 744) to bound the first snapshot;
without it the server sends the full history. The window is anchored at the newest
event, and a session that is still active/waiting within the last fifteen minutes
keeps its full history regardless of the window. The ordered sequence is:

1. `reset`: snapshot metadata, with an empty `events` list and
   `streaming: true` when the events follow in batches; metadata carries
   `eventCount`, `totalEventCount`, `hours`, `truncated`, `anchor` and
   `snapshot`. A `since` cursor the server still holds produces `resume`
   instead (only the missed tail); a matching `snapshot` key produces
   `reset-same` (a one-line acknowledgement);
2. `trace`: snapshot events in batches of 400 (the same frame as live events).
   Clients buffer them until `ready` and replace the list once, so appending
   each batch cannot turn into quadratic copying;
3. `ready`: the snapshot is complete; repeats the metadata and adds
   `connectedAt`;
4. `trace`: one newly appended event at a time (snapshot batches and live
   events may interleave; deduplicate by ID);
5. later `reset`: file truncation, newly discovered trace files, or repository
   resynchronization. A later reset uses the same chunked protocol as the
   initial snapshot — an empty `reset` metadata frame, the history in `trace`
   batches, then a `ready` commit marker — instead of one frame carrying the
   whole history, so a multi-gigabyte install can never cross V8's string
   limit.

The `snapshot` key is "event count + rolling hash of every event id", plus the
window and its count (`<historyKey>@<hours>:<count>`). After a service restart
the console drops its resume cursor and asks for the snapshot for its current
window while naming the key it already holds. An unchanged history and window
are answered with `reset-same` (a few dozen bytes), so the page transfers
nothing and parses nothing; a changed history misses the key and gets the
regular `reset` plus batched `trace` frames. The key only answers "is this the
same history" and takes no part in event deduplication.

The interaction channel (the optional interaction hook) reuses the same stream:
it adds `interaction.open` (`InteractionRequest`), `interaction.update`
(`InteractionEvent`) and `interaction.close` (`InteractionResult`). Interactions
are live-only and are not replayed after `reset` / `reset-same`; the write side
is `POST /api/interactions`, `POST /api/interactions/<id>/events`,
`POST /api/interactions/<id>/close` and `GET /api/interactions/<id>` — see
`docs/interaction-hooks-en.md` §5–§6. `POST /api/events` still only writes
TraceEvents and is not the answer channel.

The server advertises `retry: 1000`. A plain reconnect receives another
snapshot before live increments, so follow-up turns missed during disconnection
are repaired. A console that suspended a hidden tab reconnects with
`?since=<eventId>` and receives a `resume` carrying just the missed tail, which
keeps the refresh proportional to what was missed instead of to the whole
history; an unknown cursor falls back to the windowed snapshot. Clients should
still deduplicate `trace` events by ID.

## 14. Import, Export, and Compatibility

- Browser import accepts a JSON array or JSONL.
- Legacy fields such as `event_name`, `session_id`, and `tool_use_id` normalize on read.
- Browser-imported events remain in page memory and are not persisted automatically.
- Export writes the selected prompt run as canonical JSONL. Sessions without a
  prompt event use a session-level compatibility fallback.
- Consumers should preserve unknown payload fields instead of copying only a fixed whitelist.

## 15. Versioning Rules

Any protocol change should:

1. retain old-field read compatibility or ship an explicit migration;
2. define defaults and nullability for new fields;
3. update hook, HTTP, Browser SDK, and import tests;
4. update both architecture guides, both user manuals, and this reference;
5. add idempotency and replay regression coverage for identity or correlation changes.

## 16. Producer Checklist

- Use stable `source`, `workspaceId`, and `sessionId` values.
- Generate a unique `id` for every real event; do not deduplicate by text.
- Reuse one `toolUseId` for tool start and result.
- Supply `turnId`, `parentId`, and monotonic `sequence` when available.
- Emit timezone-aware ISO 8601 timestamps.
- Preserve the source event name in `nativeEventName`.
- Avoid unnecessary credentials and large binary data in payloads.
- Verify persistence and streaming with `/api/health`, `/api/events`, and `/api/stream`.

For implementation ownership, code references, and delivery status, see
[Implementation Details and Delivery Status](implementation-details-en.md).
