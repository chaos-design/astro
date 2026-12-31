# ASTRO Architecture

> Scope: capture plugins, local service, event model, atomic projection, topology layout, and React console in this repository

## 1. Purpose and Boundaries

ASTRO expands to **Agent State Trace & Runtime Observations**.

ASTRO is a local-first runtime observability platform for coding agents. It normalizes heterogeneous events from Trae, Claude Code, ZCode, OpenCode, Pi, ChatGPT, DeepSeek Harness, WorkBuddy / CodeBuddy Code, browser extensions, and custom clients into a versioned trace envelope, persists those events in local JSONL, and provides live inspection, search, and historical replay.

The system has three explicit boundaries:

- It observes agent execution; it does not invoke models, schedule tools, or alter agent decisions.
- Raw trace events are the source of truth. Atoms are semantic projections used for visualization.
- Data remains on the host by default, with no remote database or CDN dependency.

An optional decision hook can auto-approve `AskUserQuestion` / `ExitPlanMode`
in the host, but it is a separate, off-by-default handler that is never part of
the capture chain. Recorders keep their fail-open, read-only stdout contract;
see "Optional: auto-approve user questions" in `docs/plugin-installation.md`.

There are now three distinct host channels: the **observation channel**
(`plugin/trace-recorder.cjs` and its client mirrors, plus
`plugin/zcode-adapter.cjs`) is read-only and fail-open, with stdout fixed to
`{"continue":true}` (empty in quiet mode); the **decision channel**
(`scripts/auto-approve-question-hook.mjs`) and the **interaction channel**
(`scripts/interaction-hook.mjs` + `/api/interactions`) are opt-in on the host,
off by default, write no TraceEvent, and never change the capture chain. The
interaction contract lives in `docs/interaction-hooks-en.md`; F3 host
acceptance currently covers only the clean ZCode session log item, while
Claude `/hooks` visibility and the interaction closed loop remain unverified
in a real host and must not be described as accepted.

## 2. System Context

```mermaid
flowchart LR
  subgraph Sources["Event Sources"]
    T["Trae Hooks"]
    C["Claude Code Hooks"]
    X["ChatGPT Hooks / Rollout JSONL"]
    D["DeepSeek Harness Bundle"]
    W["WorkBuddy / CodeBuddy Hooks"]
    Z["ZCode Hooks"]
    O["OpenCode Adapter"]
    PI["Pi Extension"]
    B["Browser SDK"]
    H["Custom HTTP Client"]
  end

  subgraph Astro["ASTRO"]
    N["Schema v2 Normalization<br/>and Redaction"]
    S[("Local JSONL Store")]
    API["HTTP API + SSE"]
    P["Session Model and<br/>Atomic Projection"]
    R["Orthogonal Routing Worker"]
    UI["React Observability Console"]
  end

  T --> N
  C --> N
  X --> N
  D --> N
  W --> N
  Z --> N
  O --> N
  PI --> N
  B --> API
  H --> API
  API --> N
  N --> S
  S --> API
  API -->|"Initial snapshot"| UI
  API -->|"SSE increments"| UI
  UI --> P --> R --> UI
```

## 3. Container and Component Architecture

```mermaid
flowchart TB
  subgraph Capture["01 Capture"]
    IR["trace-recorder.cjs<br/>normalize, redact, persist"]
    CA["chatgpt-adapter.cjs<br/>ChatGPT history adapter"]
    BC["browser-client.js<br/>browser SDK"]
    IN["install-plugins.mjs<br/>hook configuration merge"]
    CLI["astro-trace CLI"]
  end

  subgraph Service["02 Local Service"]
    HS["server.mjs<br/>HTTP, CORS, SSE, static files"]
    TS["trace-store.mjs<br/>memory index, dedupe, file tail"]
    FS[("~/.astrox/source/YYYY/MM-DD/HH_mm_ss-sessionId/events.jsonl")]
  end

  subgraph Domain["03 Frontend Domain"]
    TM["trace-model.ts<br/>normalization, sessions, trajectory"]
    EP["execution-topology.ts<br/>27 base atoms + subagent layers"]
    AP["atomic-projection.ts<br/>Trace → AtomicFlowEvent"]
    AF["atomic-flow<br/>strict fold and state machine"]
  end

  subgraph Layout["04 Graph Layout"]
    FC["flow-layout-client.ts<br/>worker client and fallback"]
    FW["flow-layout-worker.ts"]
    OR["orthogonal-router.ts<br/>routing, obstacles, optimization"]
  end

  subgraph Presentation["05 Presentation"]
    APP["app.tsx<br/>sessions, replay, filtering, selection"]
    SEARCH["history-search.ts(x)<br/>loaded-event index and filters"]
    RC["runtime-canvas.tsx<br/>domains, atoms, edges, particles"]
    JV["json-viewer.tsx<br/>structured details and copy"]
  end

  IN --> IR
  CLI --> IR
  CA --> IR
  BC --> HS
  IR --> FS
  HS <--> TS
  TS <--> FS
  HS --> APP
  APP --> TM
  TM --> EP
  APP --> AP --> AF
  EP --> FC --> FW --> OR
  OR --> RC
  APP --> SEARCH
  APP --> RC
  APP --> JV
```

## 4. End-to-End Data Flow

```mermaid
sequenceDiagram
  participant Agent as Agent Runtime
  participant Hook as Recorder / SDK
  participant File as events.jsonl
  participant Store as TraceStore
  participant API as HTTP + SSE
  participant UI as React Console
  participant Worker as Layout Worker

  Agent->>Hook: Native lifecycle, prompt, or tool event
  Hook->>Hook: Normalize name, enrich fields, redact secrets
  Hook->>File: Append one Schema v2 JSON line
  Store->>File: Poll appended bytes every 250 ms
  Store->>API: event
  API-->>UI: SSE trace
  UI->>UI: Group by source + workspaceId + sessionId
  UI->>UI: Project TraceEvent into AtomicFlowEvent
  UI->>Worker: ExecutionTopology
  Worker->>Worker: Orthogonal routing and conflict optimization
  Worker-->>UI: Nodes, domains, SVG paths, diagnostics
  UI-->>UI: Render state, transitions, log, and inspector
```

## 5. Unified Event Protocol

The persisted protocol is `schemaVersion: 2`. The frontend also accepts earlier envelopes and fills missing normalized fields while reading.

| Field | Type | Meaning |
| --- | --- | --- |
| `schemaVersion` | number | Recorder currently writes `2` |
| `id` | string | Global event ID; ChatGPT history uses deterministic hashes |
| `capturedAt` | ISO 8601 string | Capture timestamp |
| `source` | string | Normalized source, such as `trae`, `claude`, `chatgpt`, `workbuddy`, or `browser` |
| `sourceVersion` | string \| null | Source client version |
| `workspaceId` | string | Workspace identity; defaults to the first 12 SHA-256 characters of absolute `cwd` |
| `sessionId` | string | Native source session ID |
| `turnId` | string \| null | Optional turn correlation |
| `parentId` | string \| null | Parent or subagent correlation |
| `eventName` | string | Canonical event name |
| `nativeEventName` | string | Original source event name |
| `toolUseId` | string \| null | Tool call correlation ID |
| `toolName` | string \| null | Tool or capability name |
| `cwd` | string \| null | Runtime working directory |
| `status` | string \| null | Source status or inferred failure |
| `sequence` | number \| null | Optional source sequence |
| `payload` | object | Redacted source payload |
| `locator` | string | `trace://source/session/event` locator |

### 5.1 Canonical Event Types

The model recognizes 18 canonical types:

`SessionStart`, `SessionEnd`, `Interrupt`, `UserPromptSubmit`, `ModelPrompt`,
`AgentMessage`, `Reasoning`, `PreToolUse`, `PostToolUse`, `PostToolUseFailure`,
`PermissionRequest`, `Elicitation`, `ElicitationResult`, `Notification`,
`SubagentStart`, `SubagentStop`, `Stop`, and `StopFailure`. The event log labels
`Notification` as `user.question` (`AskUserQuestion`) without rewriting the
persisted event. Whether a named event blocks depends on answerable parameters
(`questions` / `plan`): a question with parameters enters `user.question`, the
waiting state and the Flow answer box. A parameterless `PermissionRequest` or
`permission_prompt` notification is a host system authorization instead: it
displays as `permission.request` and neither blocks nor offers an answer. A bare
`PermissionRequest(Bash/Edit)` projects onto Action Gate; WorkBuddy's permission
notification naming `AskUserQuestion` stays on the User Question atom in the
`delta` phase, so the canvas is already there when its real `questions` arrive
with a later `PreToolUse`. Every other `Notification` stays a display-only
signal.

Unknown event names are retained and presented as `Unknown`.

`Stop` completes one response; it does not end session capture. Later prompts,
messages, tools, and stop events with the same `sessionId` continue appending to
the original session file.

### 5.2 Session Isolation

The session key is:

```text
source::sessionId
```

This prevents collisions when different agent platforms use the same native session ID.

## 6. Capture and Adapters

### 6.1 Hook Capture

`scripts/install-plugins.mjs` merges configuration without replacing existing hooks:

- Trae: `<workspace>/.trae/hooks.json`
- Claude Code: `<workspace>/.claude/settings.local.json`
- ChatGPT: `$CODEX_HOME/hooks.json`, normally `~/.codex/hooks.json`
- WorkBuddy: `<workspace>/.codebuddy/settings.json` or
  `$CODEBUDDY_HOME/settings.json`

Hooks pass native events through standard input to `plugin/trace-recorder.cjs`.
Parse or persistence failures still exit successfully, so observability cannot
interrupt the agent execution path, while a persistence or dashboard diagnostic
is written to stderr instead of being silently discarded. Claude Code, Trae,
and WorkBuddy receive `{"continue":true}`; ChatGPT uses quiet mode to keep stdout empty because
some ChatGPT hook events do not accept a control object. All clients use the same
user-level `~/.astrox` data and runtime root.

On `SessionStart` or `UserPromptSubmit`, the recorder also checks
`<data-root>/dashboard-<port>.pid`, probing the port when the PID is stale. If
the dashboard is not running and `ASTRO_AUTO_OPEN` is enabled, it starts the
packaged `server/server.mjs` as a detached process. A newly started service
opens the selected source/session URL only while the preview page has never
been opened; afterwards it starts headless. An already running compatible
service is reused: the hook opens its URL once when the preview page was never
opened (self-healing a start whose browser open never produced a page), and
otherwise reports the URL without opening duplicate tabs. "Preview page
opened" is persisted as `preview-state.json` in `ASTRO_HOME` by the service
the moment a console page attaches to `/api/stream`. The server completes port
fallback before opening the actual URL. Launch or browser-open failures remain
isolated from the hook result.

### 6.2 ChatGPT History

`plugin/chatgpt-adapter.cjs` imports rollout JSONL from `sessions` and `archived_sessions`. IDs are derived from the file path, row index, timestamp, type, and call ID. Re-importing unchanged files is idempotent.

### 6.3 DeepSeek Harness Bundle

`deepseek-plugin/` is a Cordis package conforming to the official `dsh.bundle`
contract. It observes `session/created`, `session/event`, and
`session/disposed`, maps Harness events to ASTRO session, prompt, model, tool,
and terminal semantics, and preserves the native event in the payload. The
installer uses `dsh plugin --profile <name> add <package>` instead of writing a
`hooks.json` file.

### 6.4 WorkBuddy / CodeBuddy Code Plugin

`workbuddy-plugin/` is a self-contained native package with a
`.codebuddy-plugin/plugin.json` manifest. Its commands use
`${CODEBUDDY_PLUGIN_ROOT}` and preserve permission, elicitation, notification,
and `StopFailure` events. Rate-limit and user-input signals are projected as
waiting states instead of failures or inferred termination.

### 6.5 Browser SDK and Generic HTTP

The dependency-free browser ES module provides:

- `startSession`
- `submitPrompt`
- `startTool`
- `finishTool`
- `agentMessage`
- `stop`
- `search`

Generic clients may send one event, an event array, or `{ "events": [...] }` to `POST /api/events`.

### 6.6 ZCode

`zcode-plugin/` is a portable plugin and local marketplace catalog;
`plugin/zcode-adapter.cjs` normalizes ZCode's camelCase payload into canonical
event names and fields (`toolCallId→toolUseId`, `toolInput→tool_input`,
`toolResponse→tool_response`) for the seven hook events the host actually
supports. The hook payloads carry no thinking and no intermediate reply, and
ZCode's own `transcript_path` is a short-lived temp file already gone when the
hook reads it, so the adapter recovers both levels itself before writing the
host event: the transcript tail plus ZCode's durable record
`~/.zcode/cli/rollout/model-io-<session>.jsonl` (`plugin/zcode-rollout.cjs`,
incremental, idempotent, fail open), emitting canonical `Reasoning` /
`AgentMessage` steps. The same module recovers ZCode subagents from the host's
`~/.zcode/cli/agents/<parent>/agent_*/metadata.json` and each child's own
rollout into independent child sessions with canonical attribution, mirroring
`SubagentStart` / `SubagentStop` on the parent so `General Purpose` children
appear in RUN HISTORY, the header switcher and the fan-out / fan-in data chain.
The recorder's stdout contract is unchanged. `hook.run.failed` in the
host log is the acceptance signal; only the clean-session log item is currently
verified, not the interaction closed loop.

### 6.7 OpenCode

`opencode-plugin/` is a zero-dependency globally installed plugin:
`mapping.ts` maps OpenCode server events to canonical names and `claim.ts`
keeps one recorder per session. Durable events carry no location envelope, so
`opencodeEventDirectory` preserves every host spelling and remembers the
directory per session to avoid losing text. `session.text.delta` accumulates
into `AgentMessage` snapshots carrying a `messageId`, and the final message
writes the same id (plugin 0.0.8).

### 6.8 Pi

`pi-plugin/` is a zero-dependency extension: `mapping.ts` maps its events and
`claim.ts` persists the owning pid so resumable sessions keep recording across
Pi restarts — a claim naming this process is taken over as well, because
`/reload` re-runs the extension in place. Terminal dedup is scoped to a prompt:
a new `UserPromptSubmit` clears it so each turn emits its own `Stop`.
`readPiLiveText().messageId` is written to both throttled snapshots and the
`message_end` final message (plugin 0.0.8); only `text_delta` feeds a reply's
live text, never a thinking or tool-call delta. Both long-lived
adapters stamp their own `package.json` version into `payload.captureVersion`;
drift detection is described in §7.1.

## 7. Local Storage and Live Service

The default root is `ASTRO_HOME=~/.astrox` for every client:

```text
~/.astrox/
  plugins/astro/
  claude/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl
  chatgpt/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl
  deepseek/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl
  trae/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl
  workbuddy/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl
  browser/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl
  <custom-source>/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl
```

The old `AOT_HOME` and `AGENT_TRACE_*` variables remain read-compatible for
upgrades. New deployments use `ASTRO_HOME`, `ASTRO_TRACE_DIR`, and
`ASTRO_PROJECT_DIR`.

### 7.1 TraceStore

`TraceRepository` discovers new `events.jsonl` files recursively every
`500 ms` and creates one `TraceStore` per file. Each store checks appended
bytes every `250 ms` and maintains:

- an append-only local JSONL log;
- an in-process event array;
- append deduplication by event ID;
- incremental reads based on byte offsets;
- full reload after file truncation;
- malformed-line isolation so one bad row does not hide later valid events.

Hooks can write directly to disk while the service follows files without shared
process memory. New trace discovery and file truncation produce a complete
`reset` broadcast.

### 7.2 HTTP API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Status, event count, trace file path, and per-source `captureVersions` (including `stale`) |
| `GET` | `/api/events` | Events with optional `source` and `session` filters |
| `GET` | `/api/events/:eventId` | Exact lookup |
| `POST` | `/api/events` | Single or batch ingestion |
| `DELETE` | `/api/events` | Clear local server events |
| `GET` | `/api/sessions` | Session list and state summary |
| `GET` | `/api/search?q=` | Nested-field search with optional filters |
| `GET` | `/api/demo-events` | Sample dataset (production build requires the `?demo=1` gate) |
| `GET` | `/api/interactions/:id` | One interaction request snapshot |
| `POST` | `/api/interactions` | Create an interaction request |
| `POST` | `/api/interactions/:id/events` | Append an interaction event, idempotent by seq |
| `POST` | `/api/interactions/:id/close` | Close an interaction and produce its result |
| `GET` | `/api/git` | Repository information |
| `POST` | `/api/config/data-root` | Change the service data root |
| `POST` | `/api/restart` | Restart the service |
| `GET` | `/api/stream` | `ready`, `trace`, `reset`, `resume` and `interaction.open/update/close` SSE frames |

Only ingestion exposes browser CORS preflight. Reads, search, and SSE remain same-origin. The default request body limit is `5 MiB`. The single source of truth for `captureVersions` is each adapter's own manifest; unstamped events are bucketed separately and `stale` is derived from event timestamps rather than wall-clock freshness. Interaction frames are pushed on the live connection only, never replayed with the snapshot; interaction routes listen on loopback by default.

## 8. Frontend Domain Model

The frontend maintains five representations:

1. `TraceEvent`: normalized source facts.
2. `TraceSession`: the long-lived container keyed by source, workspace, and
   native session ID.
3. `TracePromptRun`: one `UserPromptSubmit` plus every event before the next
   prompt in the same session.
4. `TraceNode`: trajectory steps; matching tool start and result events become
   one step.
5. `AtomicFlowEvent`: semantic events where one trace event may produce several
   atom phases.

A successful tool pair projects as:

```text
PreToolUse
  → model.invoke:end
  → action.gate:end
  → tool.call:start
  → tool.resolve:end
  → tool.execute:start

PostToolUse
  → tool.execute:end
  → tool.call:end
  → tool.result:end
  → observation:end
  → stage.checkpoint:end
  → memory.capture:end
```

The topology routes tool output through
`tool.execute → tool.result → observation`. Selecting a `PostToolUse` or
`PostToolUseFailure` event locates the dedicated `tool.result` atom.

`foldAtomicEvents` requires strictly increasing sequences and a single `runId`. Phases fold into `scheduled`, `running`, `completed`, `failed`, or `skipped`.

Session state is derived as `active`, `complete`, `failed`, or
`terminated` from the latest prompt, stop, failure, and termination signals.
An active session duration is recomputed against the current clock every second.
`appTimings.activeRunTimeoutMs` caps an advancing display duration at 24 hours
by default. At the limit, the effective UI status becomes `terminated`, live
animation stops, and the refresh timer is removed when no other run is
advancing. This is a read-time projection and does not modify source events or
the persisted status. Completed durations remain fixed and are not truncated.

`buildSessionPromptRuns` partitions a sorted session at each prompt without
rewriting source events. The first interval is `initial`; later intervals are
`follow-up`. Each interval calculates its own title, status, duration, tool
count, and event list. The latest interval inherits terminal session state when
necessary, while prior intervals remain immutable diagnostic units. Sessions
without prompts continue to use the complete session as a compatibility
fallback.

### 8.1 Runtime-state derivation pipeline

Timeout behavior is intentionally downstream from capture and persistence:

```text
immutable TraceEvent[]
  -> buildSessions()
  -> buildSessionPromptRuns()
  -> getRunHistoryDisplayState() / getSessionDisplayState()
  -> effective { status, duration }
  -> Run History + topology + trajectory + log
```

`src/app.tsx` owns one `now` value for the page. It starts a
`sessionDurationRefreshMs` interval only while at least one displayed parent or
Prompt can still advance. The pure display helpers receive the recorded run,
`now`, and `activeRunTimeoutMs`; they do not read the clock themselves. This
keeps threshold behavior deterministic in tests and prevents each row from
creating a separate interval.

The selected Prompt consumes the same effective state as Run History.
`isPromptExecuting` returns true only for effective `active`, so reaching the
limit disables `executingLive`. That removes the running marker and prevents
new topology transition animation. The underlying event list, atomic
projection, and stored JSONL remain available for inspection and replay.

### 8.2 Parent and Prompt clock rules

| Surface | Advances for | Freezes for | Timeout result |
| --- | --- | --- | --- |
| Session parent row | latest Prompt is `active` or `waiting` | latest Prompt is `complete`, `failed`, or `terminated` | cap parent duration and derive `terminated` |
| Nested Prompt row | `active` or `waiting` | `complete`, `failed`, or `terminated` | cap Prompt duration and derive `terminated` |
| Selected execution | effective selected status is `active` | every other effective status | stop Live animation and running markers |

At `limit - 1 ms`, an advancing state remains unchanged. At exactly `limit`,
its duration equals the limit and its effective status becomes `terminated`.
Values beyond the limit remain capped. Existing terminal states bypass this
calculation, so a historical completed duration longer than the configured
live limit is preserved.

### 8.3 Terminal-state rules: failures and termination

Run History rows must reflect the run's real outcome: once the run really
ends, the row status must settle into a terminal state (`failed` /
`terminated` / `complete`). Only recoverable evidence — tool failures and
user rejections — may sit at `failed` until later progress supersedes it, and
no row may stay stuck at `active` / `waiting`.

Event-driven terminal rules (the single classifier is
`src/lib/exception-events.ts`; precedence is **termination > waiting >
failure > stop > recovery**):

| Scope | Event or condition | Status | Notes |
| --- | --- | --- | --- |
| Turn | `StopFailure` | `failed` | a stop-level failure ends the run; progress noise afterwards (e.g. `SubagentStop`) never resurrects the status to `active`, and a waiting signal from an in-flight sub-agent or already-dispatched request (a retried `Notification`, a sub-agent `PermissionRequest`) never flips it back to a live `waiting` either. **Exception:** a `StopFailure` that carries transient-network or throttle evidence is recoverable, not terminal — it parks as `waiting` and the following execution progress revives the run (the `buildSessionPromptRuns` window therefore does *not* truncate at a recoverable `StopFailure`) |
| Turn | `Stop` + `status=failed` | `failed` | client folds the failure (ChatGPT `turn.failed`); also terminal |
| Tool | `PostToolUseFailure`, `PostToolUse` with `tool_response.error` / non-zero `exitCode` | `failed` | mid-run failure; if execution progress follows, the run is considered recoverable and returns to `active` |
| Interaction | `PermissionDenied` | `failed` | user decision, recoverable; `waiting` when `payload.retry=true` |
| Turn | `Stop` | `complete` | normal completion; a `failed` status takes precedence |
| Session/Turn | `SessionEnd` / `Interrupt` / abort-style `status` | `terminated` | termination outranks failure and closes the run |
| Turn | `StopFailure` carrying rate-limit, backoff, `retry_after`, or transient-network evidence (a dropped/reset socket, `UND_ERR_*`, `ECONNRESET`, a fetch that timed out, "other side closed") | `waiting` | a throttled or infrastructure-blip turn is recoverable, not a failure: it parks as live `waiting` so the next execution progress revives the run to `active` (and a normal `Stop` then to `complete`); only a `StopFailure` with no such evidence (e.g. a genuine `server_error`) stays terminal |

A *recoverable* failure (Tool / Interaction rows) that is later re-awoken by
execution progress flips the run back to `active` and, if it eventually
completes, to `complete`. That recovery is not invisible: the run state fold
carries a sticky `resumedFromFailure` flag, set the first time a progress event
revives a `failed` run and preserved across the run's later `waiting` and
terminal transitions. It is **false** for a clean run that never failed and for
a run that failed terminally (a `StopFailure` without transient-network or
throttle evidence is `terminal` and never revives), and for a pure `waiting`
revival (the user simply answered a blocking prompt — that was never a failure). The flag propagates to the
session and to each Prompt run, and RUN HISTORY renders it as a `RESUMED` chip
on the row plus a note in the hover card, so a run that failed and got
re-awoken is not mistaken for a clean one. The recorded `status` and
`terminalReason` are untouched — the marker is presentation-only.

Additional rules:

- Tool events (`PreToolUse`, `PostToolUse`, `PostToolUseFailure`, and anything
  carrying `tool_response`) never imply termination: a tool error whose text
  mentions "terminated" stays a tool failure.
- Persisted `status` follows the producer; only when it is absent does the
  recorder infer `failed` (`PostToolUseFailure`, `StopFailure`) or
  `interrupted` (`Interrupt`) from the canonical event name.
- The Prompt event window is truncated at the first stop-level event
  (`Stop`, `StopFailure`, `SessionEnd`, `Interrupt`); noise after that point
  does not participate in the run's status derivation. A *recoverable*
  `StopFailure` (one carrying transient-network / throttle evidence, as above)
  does not close the window: it stays open until the following progress event.
- When the message stream goes silent without any terminal event, both
  `active` and `waiting` runs are capped at `activeRunTimeoutMs` and derive
  `terminated`; the displayed duration stops advancing.
- The parent row takes the effective status of the latest Prompt
  (`getRunHistoryDisplayStatus`), so a terminal latest Prompt terminates the
  parent row as well.

### 8.4 Session and run data structures

`TraceSession` and `TracePromptRun` are lossless, read-only projections of the
source events; neither rewrites the original events, and status and duration are
derived at read time.

`TraceSession` (aggregated by `source::sessionId`):

| Field | Type | Notes |
| --- | --- | --- |
| `key` | `string` | composite key `source::sessionId`, avoiding cross-platform collisions |
| `id` | `string` | native session ID |
| `source` | `string` | platform source id |
| `workspaceId` | `string` | workspace identifier |
| `cwd` | `string \| null` | working directory at capture time |
| `events` | `TraceEvent[]` | all events in the session |
| `title` | `string` | derived title (first prompt or session identity) |
| `start` / `end` | `number` | event time bounds (epoch ms) |
| `duration` | `number` | `end - start` (`end` uses the live clock while active) |
| `status` | `TraceRunStatus` | `active` / `complete` / `failed` / `terminated` / `waiting` |
| `toolCount` | `number` | number of tool-call events |

`TracePromptRun` (partitioned inside a `TraceSession` at each `UserPromptSubmit`):

| Field | Type | Notes |
| --- | --- | --- |
| `key` | `string` | composite key including session and index |
| `sessionKey` / `sessionId` | `string` | owning session key / native session ID |
| `source` / `workspaceId` / `cwd` | same as `TraceSession` | inherited from the owning session |
| `prompt` | `TraceEvent` | the `UserPromptSubmit` event that opens the interval |
| `events` | `TraceEvent[]` | every event up to the next prompt (the first interval inherits terminal session state) |
| `index` | `number` | interval index, starting at 0 |
| `role` | `"initial" \| "follow-up"` | `initial` for the first interval, `follow-up` otherwise |
| `title` / `start` / `end` / `duration` / `status` / `toolCount` | same as `TraceSession` | computed independently per interval |

Derivation chain: `buildSessions()` aggregates events into `TraceSession`;
`buildSessionPromptRuns()` losslessly partitions each session at every prompt.
The first interval is `initial`, later ones `follow-up`, and historical intervals
remain immutable diagnostic units. Sessions without prompts fall back to the full
session as a compatibility case.

On-disk layout (resolved by `storage-paths.cjs`):

- Session event files: `<ASTRO_HOME>/<source>/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl`, organized by source, date, and timestamp directory, appended as a single JSONL file.
- Dashboard daemon state: `<ASTRO_HOME>/dashboard-<port>.pid` (JSON with `pid`, `url`, `server`), written by the server itself so any launcher can discover a running instance.
- Dashboard run log: `<ASTRO_HOME>/dashboard.log`, written when `astrox start` launches the daemon.

`ASTRO_HOME` defaults to `~/.astrox`; `ASTRO_TRACE_DIR` / `AGENT_TRACE_DIR` /
`TRAE_TRACE_DIR` redirect the trace root as a whole, while `ASTRO_PROJECT_DIR`
and similar control the project subpath.

## 9. Execution Topology

The base topology contains 6 domains, 27 atoms, and 28 defined edges. Platform selection changes runtime context while preserving atom semantics.

| Domain | Atoms | Atom keys |
| --- | ---: | --- |
| Session Control | 5 | `prompt.input`, `session.resume`, `stage.start`, `stage.checkpoint`, `stage.finish` |
| Agent Execute | 11 | `run`, `agent.select`, `model.invoke`, `loop.turn`, `action.gate`, `observation`, `tool.call`, `usage.record`, `handoff`, `user.question`, `reply.final` |
| Memory System | 2 | `memory.recall`, `memory.capture` |
| Capability Runtime | 4 | `tool.resolve`, `tool.execute`, `tool.result`, `agent.result` |
| Quality Gates | 3 | `gate.quality`, `artifact.final`, `output.commit` |
| Telemetry | 2 | `telemetry.append`, `trajectory.project` |

All 28 base edges remain visible and stable throughout a session. Event evidence
updates atom and edge state without changing the base topology. Every observed
`SubagentStart` adds a dynamic `Subagent Execute` domain:

`Subagent Spawn → Run → Agent Select → Model Invoke → Action Gate → Tool Call → Observation → Agent Result`

Dynamic nodes without direct event evidence are marked `INFERRED`, preserving the distinction between captured facts and structural projection.

Issue #42 supports two child-session capture modes. Pi uses `write-parent`: child events go into the parent session directory with canonical attribution keys. DeepSeek uses `independent`: the child is an ordinary session directory whose `session.header.parentSession` derives `parentSessionId` / `subagentSessionId` / `subagentAgent`, mirrored by `SubagentStart` / `SubagentStop` on the parent. The service adds no route — child sessions flow through the existing liveness, window and live-index pipeline. The console derives the subagent run index (`subagent-runs.ts`) from the single `getSubagentAttribution` reader, then `subagent-messages.ts` derives message-level main/child identity and names, triggering messages, fan-out / fan-in groups, correlation keys and both data-passing directions. The main / child switcher lives on the canvas toolbar's second line (covering topology, trajectory and AGENT RECORD — one rich dropdown shared by every view, rendered only when a child run exists); the identity and correlation facts merge into that same toolbar as one bordered card (a 2×2 mini-grid of FAN-OUT / FAN-IN / outbound / inbound with full detail in hover titles; children carry a return-state chip); RUN HISTORY, LOG and Agent view messages carry explicit main/child roles and names (LOG places a role icon after the event key, hover title showing identity and correlation), Agent view step cards carry a communicating-agent mark only for agent-to-agent messages (child replies and SubagentStart/Stop handoffs), `SubagentStart` / `SubagentStop` steps carry structured FAN-OUT / FAN-IN blocks, and the transcript is headed by the `AgentCommunicationPanel` (one slim row; the main session's subagent task cards open as a floating dropdown and open a child's messages on click; a child gets back-to-MAIN, a return-state chip and previous/next navigation) — no separate identity card. The per-host spawn evidence table lives in `docs/event-protocol-en.md` §6.3.2 and the message-correlation derivation in §6.3.4.

## 10. Orthogonal Routing

Layout runs in a Web Worker. The current router configuration is:

| Option | Value | Purpose |
| --- | ---: | --- |
| `clearance` | 12 | Distance from nodes and obstacles |
| `bendPenalty` | 32 | Reduce unnecessary bends |
| `crossingPenalty` | 960 | Strongly discourage crossings |
| `parallelGap` | 16 | Separate parallel paths |
| `portStubLength` | 18 | Endpoint stub length |
| `maxCoordinatesPerAxis` | 72 | Visibility graph coordinate limit |
| `maxOptimizationPasses` | 32 | Conflict reroute limit |

Routing proceeds by:

1. Resolving fixed or preferred endpoint ports.
2. Expanding node bounds and domain headers into obstacles.
3. Building a horizontal/vertical visibility graph.
4. Scoring length, bends, collisions, overlap, proximity, and port deviation.
5. Rerouting conflicting edges while quality improves.
6. Returning orthogonal points, rounded SVG paths, metrics, diagnostics, and fallback flags.

If Worker creation fails, `FlowLayoutClient` dynamically imports the same implementation and executes it on the main thread.

## 11. UI State and Replay

The UI connects directly to `/api/stream`. A first connection receives a
complete `reset` on the same ordered connection, then `ready`, and only then
individual `trace` increments. A reconnect names the last event it holds with
`?since=<eventId>` and receives a `resume` carrying only the missed tail; an
unknown cursor falls back to a full `reset`. Either way the follow-up turns
missed while the browser was offline are repaired, and the client still merges
increments by event ID.

A console whose tab stays hidden suspends itself: the SSE connection is closed,
the duration clock, replay playback, and the health poll stop, and the first
visible frame reconnects with the cursor above and recomputes the clock — so a
background tab costs no frames, no parsing, and no server writes.

Built-in Demo events are allowed only in Vite development or test mode when the
real event count is zero. A production build preserves a truthful empty state and
never synthesizes a run.

The selected prompt run is the input for topology, trajectory, event log,
inspection, replay, and export. Deep links locate the prompt interval containing
the requested event. While Live is active on the latest session, a new prompt
automatically becomes the selected interval; selecting historical intervals
leaves Live.

Global History search indexes every event already loaded by the browser. It
combines time, Agent, run-status, and event-category predicates before
case-insensitive substring or ordered fuzzy scoring. Results are rendered in
automatic batches. Selecting one result performs one coordinated state change:
it selects the source, Session, Prompt, exact event, and mapped atom; exits
replay; opens History and Events; and sends independent locate requests to the
topology and log. This client index is intentionally separate from the
server-side `/api/search` endpoint.

Replay does not mutate data. It rebuilds trajectory, atomic state, and topology
from `promptRun.events.slice(0, cursor + 1)`. Playback speeds are `0.5x`, `1x`,
`2x`, and `4x`.

Atom selection has three explicit states:

- `undefined`: follow the atom mapped from the current event;
- an atom ID: retain a manual user selection;
- `null`: explicitly clear selection.

When the active atom changes, the UI searches the topology with directed traversal first and undirected fallback, then animates the resolved edge path for approximately `2.2 s`.

Persisted UI preferences use only `ASTROX_` keys:
`ASTROX_THEME`, `ASTROX_PLATFORM`, `ASTROX_HISTORY_OPEN`, and
`ASTROX_CONSOLE_OPEN`. Legacy `astro-theme` and `astro-platform` values
are read for migration and removed after the new key is written. If localStorage
is unavailable, defaults are used without affecting trace data.

Application defaults, timing values, storage keys, theme choices, trajectory
labels, and shared panel classes are centralized in
`src/config/app-config.ts`. Defensive storage access lives in
`src/lib/local-storage.ts`. The Vite development proxy reads the same
`ASTRO_HOST/ASTRO_PORT` environment and defaults to `127.0.0.1:5678`.

## 12. Security and Privacy

### Implemented

- Loopback binding by default.
- Local `~/.astrox/<source>/YYYY/MM-DD/HH_mm_ss-<sessionId>/events.jsonl` persistence.
- Recursive redaction of sensitive key names, including authorization, cookies, passwords, secrets, API keys, tokens, credentials, and private keys.
- Pattern redaction for Bearer tokens, `sk-` keys, common key/value secrets, and JWTs.
- Static file path containment under `dist`.
- Configurable POST body limit.
- Fail-open hooks that never block the agent.

### Operational Caveats

- Redaction is rule-based, not a complete data loss prevention system.
- Non-loopback exposure requires authentication, TLS, authorization, and network controls.
- `DELETE /api/events` has no authentication because the default trust boundary is local-only.
- Imported UI data remains in browser memory and is separate from the server JSONL lifecycle.

## 13. Performance and Capacity

- JSONL is appropriate for local append workloads and portable backups, but has no built-in rotation, compression, or archival.
- The server retains all events in memory.
- `GET /api/events` returns all matching records.
- Search scans events and nested fields without an index.
- The UI loads all events and builds sessions in memory.
- The repository discovers files every 500 ms and each store follows appends every 250 ms.
- The router accepts up to 500 nodes and 1,000 edges by default.
- Layout promises are cached by session, platform, panel state, and graph structure.

Long-running, multi-workspace, or team deployments would require paged or streaming history, indexed storage, retention, archival, and authentication.

## 14. Failure and Degradation Behavior

| Scenario | Behavior |
| --- | --- |
| Malformed JSONL row | Skip the row and continue |
| Trace file truncation | Reload and broadcast `reset` |
| Duplicate event ID | Ignore duplicate append |
| SSE disconnect | Show `offline`; retry after one second and send a complete reset after reconnect |
| Worker unavailable | Use main-thread layout |
| Routing cannot reach optimum | Return diagnostics and fallback routes where possible |
| No events | Development/test can show Demo; production preserves the real empty state |
| Hook parse/write failure | Report on stderr and exit successfully; ChatGPT quiet mode preserves stdout compatibility |
| localStorage unavailable or invalid | Fall back to responsive defaults without affecting trace data |
| Advancing run reaches the configured timeout | Derive a capped `terminated` display, stop the shared clock when nothing else advances, and preserve persisted events |

## 15. Source Map

| Responsibility | File |
| --- | --- |
| HTTP, SSE, static hosting | `server/server.mjs` |
| JSONL store and tailing | `server/trace-store.mjs` |
| Capture, normalization, redaction | `plugin/trace-recorder.cjs` |
| ChatGPT history adapter | `plugin/chatgpt-adapter.cjs` |
| Browser SDK | `plugin/browser-client.js` |
| CLI | `bin/astro.mjs` |
| Hook installation | `scripts/install-plugins.mjs` |
| Session, trajectory, duration, and effective status model | `src/lib/trace-model.ts` |
| Run-history status and timeout projection | `src/lib/run-history-state.ts` |
| Loaded-history search index and filtering | `src/lib/history-search.ts` |
| History search dialog | `src/components/history-search.tsx` |
| Trace-to-atom projection | `src/lib/atomic-projection.ts` |
| Topology generation | `src/lib/execution-topology.ts` |
| Worker layout adapter | `src/lib/flow-layout-client.ts` |
| Orthogonal router | `src/vendor/flow-graph/orthogonal-router.ts` |
| Console state and interactions | `src/app.tsx` |
| Topology canvas | `src/components/runtime-canvas.tsx` |
| UI defaults, timing, and storage keys | `src/config/app-config.ts` |
| Defensive preference access and key migration | `src/lib/local-storage.ts` |
| Development API proxy | `vite.config.ts` |

## 16. Architecture Verification

The current automated suite covers:

- redaction and event normalization;
- non-destructive hook configuration merge;
- ChatGPT history adaptation and deterministic deduplication;
- session isolation, paired tool spans, and nested search;
- dynamic subagent execution layers;
- strictly ordered atomic projection and fold state;
- orthogonality of every visible topology edge;
- store deduplication and exact lookup;
- continuous repeated-text follow-up capture after `Stop` in all hook clients;
- prompt-run partitioning, initial/follow-up classification, and per-run state;
- initial SSE snapshots, live increments, and full reconnect repair;
- active duration refresh, configurable 24-hour cap, and timeout termination;
- exact pre-threshold, at-threshold, post-threshold, waiting, and preserved
  terminal-duration cases;
- `ASTROX_` preference keys, legacy migration, and invalid-value fallback;
- production Demo exclusion and Vite proxy environment resolution;
- capture manifest stamping, `/api/health.captureVersions` aggregation, and
  drift detection;
- interaction contract, atomic store writes and SSE frames, installer dry-run
  and fail-open negatives;
- ZCode adaptation, OpenCode / Pi long-lived mappings and `messageId` writes;
- Agent view snapshot merging and prefix-break fallback, real paired-tool
  command reads, and thinking field compatibility.

The test count grows with the suite; use the pass count printed by `pnpm test`
as the current number.

Run:

```bash
pnpm test
pnpm typecheck
pnpm build
```

See the [Event Protocol Reference](event-protocol-en.md) for producer and stream
contracts, and [Operations and Troubleshooting](operations-en.md) for permissions,
backup, recovery, and continuous-session acceptance checks.

## 17. Delivery Status and Runtime Configuration

The current implementation status, code evidence, test evidence, and boundaries
for all consolidated design work are maintained in
[Implementation Details and Delivery Status](implementation-details-en.md).

The shared plugin-owned `config.yaml` and `.env` model is implemented across
the recorder, CLI, service, installer, DeepSeek adapter, Vite proxy, and native
plugin packages. The installer creates both files under
`<ASTRO_HOME>/plugins/astro` and preserves user changes during upgrades.

## 18. Known Architecture Issues and Boundaries (from the current code)

- **Uneven capture coverage**: ZCode and WorkBuddy / CodeBuddy hook allowlists
  have no `Reasoning`, so the hooks themselves produce no thinking events; ZCode
  gets its thinking back through the adapter's recovery of the host's durable
  rollout file (`plugin/zcode-rollout.cjs`), while WorkBuddy / CodeBuddy
  still has none; opencode /
  pi write thinking into `payload.message`, and ChatGPT rollouts into a nested
  `payload.payload.summary` array. The read side folds every spelling through
  `extractText` in `src/lib/trace-model.ts` rather than growing a second parser
  per client.
- **Tool commands are derived reads**: the command lives on the paired
  `PreToolUse` `tool_input`, while result events usually carry none. The Agent
  view reads it through `getToolCallCommand` without mutating `TraceEvent` or
  inventing a value from the tool name.
- **Host channel boundaries**: observation stays fail-open; decision and
  interaction hooks are off by default and must be installed explicitly. F3
  has not verified Claude `/hooks` visibility or the interaction closed loop,
  so the docs must not claim host acceptance.
- **Version drift is not wall-clock freshness**: `captureVersions` relies on the
  event's `captureVersion` and event timestamps; unstamped events from an old
  process are bucketed separately. `stale` means either two stamped generations
  or an unstamped event at/after the newest stamped one.
