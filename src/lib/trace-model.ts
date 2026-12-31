import { buildExecutionTopology } from "./execution-topology.ts";
import {
  getExceptionOutcome,
  isToolFailureEvent,
} from "./exception-events.ts";
import { isWaitingTraceEvent } from "./trace-status.ts";
import { isUserQuestionStartEvent } from "./trace-event-kind.ts";
import { nonEmptyRecord } from "./payload-preview.ts";
import { modelPromptSummary, readModelPromptState } from "./model-prompt-state.ts";
import { userQuestionSummary } from "./user-question-content.ts";
import {
  hashEventPrefixKey,
  matchesEventPrefix,
} from "./event-prefix.ts";
import { getWaitingEventsForSource } from "../config/atom-platforms.ts";
import type {
  EventMeta,
  FlowEntry,
  GraphEdge,
  MessageCategory,
  RunTerminalReason,
  TraceEvent,
  TraceEventInput,
  TraceFlow,
  TraceNode,
  TracePayload,
  TracePromptRun,
  TraceRunStatus,
  TraceSession,
} from "@/types/trace";

const eventOrder = [
  "SessionStart",
  "UserPromptSubmit",
  "ModelPrompt",
  "AgentMessage",
  "Reasoning",
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "PermissionRequest",
  "PermissionDenied",
  "Notification",
  "SubagentStart",
  "SubagentStop",
  "Stop",
  "StopFailure",
  "Elicitation",
  "ElicitationResult",
  "Interrupt",
  "SessionEnd",
];

export const eventMeta: Record<string, EventMeta> = {
  SessionStart: { label: "Session", tone: "session", lane: 0 },
  SessionEnd: { label: "Session end", tone: "complete", lane: 0 },
  UserPromptSubmit: { label: "Prompt", tone: "prompt", lane: 0 },
  ModelPrompt: { label: "Model prompt", tone: "prompt", lane: 2 },
  AgentMessage: { label: "Agent", tone: "agent", lane: 0 },
  Reasoning: { label: "Reasoning", tone: "reasoning", lane: 2 },
  PreToolUse: { label: "Tool call", tone: "tool", lane: 1 },
  PostToolUse: { label: "Tool result", tone: "tool", lane: 1 },
  PostToolUseFailure: { label: "Tool failure", tone: "failed", lane: 1 },
  PermissionRequest: { label: "Permission", tone: "signal", lane: 2 },
  PermissionDenied: { label: "Permission denied", tone: "failed", lane: 2 },
  Notification: { label: "Signal", tone: "signal", lane: 2 },
  SubagentStart: { label: "Subagent", tone: "signal", lane: 2 },
  SubagentStop: { label: "Subagent end", tone: "signal", lane: 2 },
  Stop: { label: "Response", tone: "complete", lane: 0 },
  StopFailure: { label: "Response failure", tone: "failed", lane: 0 },
  Elicitation: { label: "Input requested", tone: "signal", lane: 2 },
  ElicitationResult: { label: "Input received", tone: "signal", lane: 2 },
  PreCompact: { label: "Compacting", tone: "reasoning", lane: 2 },
  PostCompact: { label: "Compacted", tone: "agent", lane: 2 },
  Interrupt: { label: "Interrupted", tone: "failed", lane: 0 },
  Unknown: { label: "Event", tone: "unknown", lane: 2 },
};

export const sourceMeta = {
  trae: { label: "TRAE", tone: "lime" },
  claude: { label: "CLAUDE", tone: "amber" },
  chatgpt: { label: "CHATGPT", tone: "cyan" },
  deepseek: { label: "DEEPSEEK", tone: "cyan" },
  browser: { label: "BROWSER", tone: "violet" },
  opencode: { label: "OPENCODE", tone: "violet" },
  zcode: { label: "ZCODE", tone: "violet" },
  workbuddy: { label: "WORKBUDDY", tone: "lime" },
  gemini: { label: "GEMINI", tone: "cyan" },
  qwen: { label: "QWEN", tone: "violet" },
  copilot: { label: "COPILOT", tone: "amber" },
  cursor: { label: "CURSOR", tone: "lime" },
  cline: { label: "CLINE", tone: "violet" },
  windsurf: { label: "WINDSURF", tone: "cyan" },
  iflow: { label: "IFLOW", tone: "amber" },
  generic: { label: "GENERIC", tone: "neutral" },
};

/**
 * Maps known canonical event names onto common, user-facing message categories.
 * Any event name that is not present here (including `Unknown` and native event
 * names that have no canonical mapping) falls back to `session`, so every
 * event is covered by one of the user-facing buckets.
 */
const messageCategoryByEvent: Record<string, MessageCategory> = {
  SessionStart: "session",
  SessionEnd: "session",
  Interrupt: "session",
  UserPromptSubmit: "prompt",
  ModelPrompt: "prompt",
  AgentMessage: "agent",
  Stop: "agent",
  StopFailure: "agent",
  Reasoning: "reasoning",
  PreCompact: "reasoning",
  PostCompact: "reasoning",
  PreToolUse: "tool",
  PostToolUse: "tool",
  PostToolUseFailure: "tool",
  PermissionRequest: "interaction",
  PermissionDenied: "interaction",
  Notification: "interaction",
  Elicitation: "interaction",
  ElicitationResult: "interaction",
  SubagentStart: "subagent",
  SubagentStop: "subagent",
};

export const messageCategoryOrder: readonly MessageCategory[] = [
  "prompt",
  "agent",
  "reasoning",
  "tool",
  "interaction",
  "subagent",
  "session",
];

export const messageCategoryLabels: Readonly<Record<MessageCategory, string>> = {
  prompt: "Prompt",
  agent: "Agent",
  reasoning: "Reasoning",
  tool: "Tool",
  interaction: "Interaction",
  subagent: "Subagent",
  session: "Session",
};

export function getMessageCategory(
  event: Pick<TraceEvent, "eventName">,
): MessageCategory {
  return messageCategoryByEvent[event.eventName] ?? "session";
}

function stableHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function normalizeSource(value: unknown, fallback = "generic") {
  const source = String(value || fallback).trim().toLowerCase();
  if (source.includes("claude")) return "claude";
  // "codex" is the pre-rename Codex spelling; keep it mapping to the ChatGPT
  // platform so traces recorded before the rename still resolve.
  if (
    source.includes("codex") ||
    source.includes("chatgpt") ||
    source.includes("openai")
  ) {
    return "chatgpt";
  }
  if (source.includes("deepseek") || source === "dsh") return "deepseek";
  if (source.includes("workbuddy") || source.includes("codebuddy")) {
    return "workbuddy";
  }
  if (source.includes("trae")) return "trae";
  if (source.includes("opencode")) return "opencode";
  if (source.includes("zcode")) return "zcode";
  if (
    source.includes("browser") ||
    source.includes("chrome") ||
    source.includes("extension")
  ) {
    return "browser";
  }
  return source.replace(/[^a-z0-9._-]+/g, "-") || fallback;
}

const eventOrderSet = new Set(eventOrder);

/**
 * Lookup tables for {@link canonicalizeEventName}. Canonicalization ran a
 * `find` over `eventOrder` — two `toLowerCase` calls and a regex replace per
 * candidate, per event — which cost more than the rest of normalization
 * combined on a large snapshot. Both spellings ("PreToolUse", "pre_tool_use")
 * are resolved from one map built once at module load.
 */
const canonicalEventNames = new Map<string, string>();
for (const eventName of eventOrder) {
  canonicalEventNames.set(eventName.toLowerCase(), eventName);
  canonicalEventNames.set(
    eventName.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase(),
    eventName,
  );
}
const eventNameAliases = new Map<string, string>([
  ["askuserquestion", "PermissionRequest"],
  ["requestuserinput", "PermissionRequest"],
  ["userquestion", "PermissionRequest"],
]);

function canonicalizeEventName(value: unknown) {
  const name = String(value || "Unknown");
  // The recorder already reports canonical names; that case must not allocate
  // (it is the common one on every load and every live batch).
  if (eventOrderSet.has(name)) {
    return name;
  }
  const lower = name.toLowerCase();
  const canonical = canonicalEventNames.get(lower);
  if (canonical) {
    return canonical;
  }
  return (
    eventNameAliases.get(lower.replace(/[^a-z0-9]+/g, "")) ?? name
  );
}

export function createTraceLocator(event: TraceEvent) {
  return `trace://${encodeURIComponent(event.source)}/${encodeURIComponent(
    event.sessionId,
  )}/${encodeURIComponent(event.id)}`;
}

/**
 * Session identity is source + native session id, matching the server's
 * session-state index. `workspaceId` is derived from the event's current
 * `cwd` (a hook run after `cd subdir` reports another workspace), so folding
 * it into the session key split ONE session into several RUN HISTORY rows.
 * Workspace stays an aggregation dimension on each event, not session identity.
 */
export function getSessionKey(event: TraceEvent) {
  return [event.source, event.sessionId].join("::");
}

/**
 * One definition of "this event came from a subagent". Pi writes the
 * attribution into the payload, older captures carry it on the event envelope,
 * and other hosts only set `parentId`; all three spellings resolve here so the
 * reply grouping and the Agent view's badge cannot disagree.
 */
export type SubagentAttribution = {
  /** Stable origin for reply grouping; empty only for a main-agent event. */
  readonly origin: string;
  /** Host's own name / handle when it published one, for the badge. */
  readonly name: string | null;
  /** Canonical parent session id from #36, when the host published one. */
  readonly parentSessionId: string | null;
  /** Canonical child session id from #36, when the host published one. */
  readonly subagentSessionId: string | null;
  /** Canonical spawn handle from #36, when the host published one. */
  readonly handle: string | null;
};

/** TraceEvents are immutable, so an event's attribution can be derived once
 *  and reused by every batch of every projection (the Agent view asks for it
 *  once per event per rebuild). */
const subagentAttributions = new WeakMap<TraceEvent, SubagentAttribution | null>();

export function getSubagentAttribution(
  event: TraceEvent,
): SubagentAttribution | null {
  const cached = subagentAttributions.get(event);
  if (cached !== undefined) {
    return cached;
  }
  const envelope = event as TraceEvent & {
    subagentAgent?: unknown;
    subagentHandle?: unknown;
    subagentSessionId?: unknown;
    parentSessionId?: unknown;
  };
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const text = (value: unknown): string | null =>
    typeof value === "string" && value.trim() ? value.trim() : null;
  const sessionId =
    text(envelope.subagentSessionId) ?? text(payload.subagentSessionId);
  const handle = text(envelope.subagentHandle) ?? text(payload.subagentHandle);
  const agent = text(envelope.subagentAgent) ?? text(payload.subagentAgent);
  const parent =
    text(envelope.parentSessionId) ?? text(payload.parentSessionId);
  const origin =
    sessionId ?? handle ?? agent ?? parent ?? event.parentId ?? "";
  const attribution = origin
    ? {
        origin,
        name: agent ?? handle ?? sessionId ?? null,
        parentSessionId: parent,
        subagentSessionId: sessionId,
        handle,
      }
    : null;
  subagentAttributions.set(event, attribution);
  return attribution;
}

/**
 * A canonical event built by {@link normalizeTraceEvent} (or by the recorder
 * on the server). Streaming paths re-derive projections from lists of these
 * on every batch, so re-normalizing them would allocate a full copy of the
 * session per frame; the shape check short-circuits that.
 */
function isCanonicalTraceEvent(
  value: TraceEventInput | TraceEvent,
): value is TraceEvent {
  const candidate = value as Partial<TraceEvent>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.capturedAt === "string" &&
    typeof candidate.source === "string" &&
    typeof candidate.sessionId === "string" &&
    typeof candidate.workspaceId === "string" &&
    typeof candidate.eventName === "string" &&
    typeof candidate.nativeEventName === "string" &&
    typeof candidate.locator === "string" &&
    typeof candidate.payload === "object" &&
    candidate.payload !== null &&
    !Array.isArray(candidate.payload)
  );
}

export function normalizeTraceEvent(
  value: TraceEventInput,
  index = 0,
): TraceEvent {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Trace event must be a JSON object.");
  }
  if (isCanonicalTraceEvent(value)) {
    return value;
  }
  if (value.payload != null &&
      (typeof value.payload !== "object" || Array.isArray(value.payload))) {
    throw new TypeError("Trace payload must be a JSON object.");
  }
  const payload = (value.payload || value) as TracePayload;
  const eventName = canonicalizeEventName(
    value.eventName ||
      value.event_name ||
      value.hook_event_name ||
      payload.hook_event_name ||
      "Unknown",
  );
  const capturedAt =
    value.capturedAt ||
    value.timestamp ||
    payload.timestamp ||
    new Date().toISOString();
  const source = normalizeSource(
    value.source || payload.source,
    value.schemaVersion === 1 || value.hook_event_name ? "trae" : "generic",
  );
  const cwd = value.cwd || payload.cwd || null;
  const sessionId = String(
    value.sessionId ||
      value.session_id ||
      payload.session_id ||
      payload.thread_id ||
      "unknown-session",
  );
  const event: TraceEvent = {
    schemaVersion: value.schemaVersion || 1,
    id: String(value.id || `${sessionId}-${index}-${capturedAt}`),
    capturedAt: String(capturedAt),
    source,
    sourceVersion: value.sourceVersion || value.source_version || null,
    workspaceId:
      String(
        value.workspaceId ||
          value.workspace_id ||
          (cwd ? stableHash(cwd) : "unknown"),
      ),
    sessionId,
    turnId:
      value.turnId || value.turn_id || payload.turn_id || null,
    parentId:
      value.parentId || value.parent_id || payload.agent_id || null,
    eventName,
    nativeEventName:
      value.nativeEventName ||
      value.event_name ||
      value.hook_event_name ||
      payload.hook_event_name ||
      eventName,
    toolUseId:
      value.toolUseId ||
      value.tool_use_id ||
      payload.tool_use_id ||
      payload.call_id ||
      null,
    toolName:
      value.toolName ||
      value.tool_name ||
      payload.tool_name ||
      payload.name ||
      null,
    cwd: cwd ? String(cwd) : null,
    status: value.status || payload.status || null,
    sequence:
      typeof value.sequence === "number" && Number.isFinite(value.sequence)
        ? value.sequence
        : null,
    payload,
    locator: "",
  };
  event.locator = value.locator || createTraceLocator(event);
  return event;
}

export function parseImportedTrace(text: string): TraceEvent[] {
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }

  if (trimmed.startsWith("[")) {
    const parsed: unknown = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) {
      throw new TypeError("JSON import must be an array.");
    }
    return parsed.map((item, index) =>
      normalizeTraceEvent(item as TraceEventInput, index),
    );
  }

  return trimmed
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, index) =>
      normalizeTraceEvent(JSON.parse(line) as TraceEventInput, index),
    );
}

/**
 * Parsed `capturedAt` cache. Every session build sorts its events (two
 * comparisons per step) and every duration is derived from the same
 * timestamps, so the same string used to be parsed hundreds of times per
 * session — the dominant cost of projecting a long history on load. Keyed by
 * event identity, so spreading an event into a new object simply re-parses it;
 * the persisted event itself is never touched.
 */
const eventTimestamps = new WeakMap<TraceEvent, number>();

export function getEventTimestamp(event: TraceEvent) {
  const cached = eventTimestamps.get(event);
  if (cached !== undefined) {
    return cached;
  }
  const parsed = Date.parse(event.capturedAt);
  const timestamp = Number.isFinite(parsed) ? parsed : 0;
  eventTimestamps.set(event, timestamp);
  return timestamp;
}

export function formatDuration(milliseconds: number) {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) {
    return "--";
  }
  const totalSeconds = Math.max(0, Math.round(milliseconds / 1000));
  const pad2 = (value: number) => String(value).padStart(2, "0");
  if (totalSeconds < 60) {
    return `${pad2(totalSeconds)}s`;
  }
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) {
    return `${pad2(totalMinutes)}m ${pad2(seconds)}s`;
  }
  // From an hour up the reading is fixed-shape: H / M / S are always printed,
  // each padded to two digits so a ticking value never reflows. Once a run
  // reaches a full 24h a day tier is prefixed — its count is a single natural
  // digit (never padded), so `43h 02m 32s` reads `1D 19h 02m 32s`.
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  const hms = `${pad2(hours)}h ${pad2(minutes)}m ${pad2(seconds)}s`;
  return days > 0 ? `${days}D ${hms}` : hms;
}

type SessionDisplayStateSource = {
  duration: number;
  start: number;
  status: TraceRunStatus;
};

export function getSessionDisplayState(
  session: SessionDisplayStateSource,
  now: number,
  activeRunTimeoutMs = Number.POSITIVE_INFINITY,
): {
  duration: number;
  status: TraceRunStatus;
} {
  const advancing =
    session.status === "active" || session.status === "waiting";
  if (!advancing) {
    return {
      duration: session.duration,
      status: session.status,
    };
  }

  const liveDuration = Math.max(session.duration, now - session.start);
  const durationLimit = Number.isFinite(activeRunTimeoutMs)
    ? Math.max(0, activeRunTimeoutMs)
    : Number.POSITIVE_INFINITY;
  const timedOut = liveDuration >= durationLimit;

  return {
    duration: Math.min(liveDuration, durationLimit),
    status: timedOut ? "terminated" : session.status,
  };
}

export function getSessionDuration(
  session: SessionDisplayStateSource,
  now: number,
  activeRunTimeoutMs = Number.POSITIVE_INFINITY,
) {
  return getSessionDisplayState(
    session,
    now,
    activeRunTimeoutMs,
  ).duration;
}

function extractText(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(extractText).filter(Boolean).join(" ");
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return extractText(record.text || record.input_text || record.output_text ||
      record.message || record.content) || JSON.stringify(value);
  }
  return value == null ? "" : String(value);
}

/**
 * Event summaries are pure functions of the (immutable) event, and they are
 * requested repeatedly — per rendered log row, per projection rebuild, per
 * search pass. The WeakMap ties the cache to the event's lifetime, mirroring
 * the search-haystack cache in `event-search.ts`.
 */
const eventSummaries = new WeakMap<TraceEvent, string>();

export function getEventSummary(event: TraceEvent): string {
  if (eventSummaries.has(event)) {
    return eventSummaries.get(event) as string;
  }
  const summary = extractText(getSummaryValue(event));
  eventSummaries.set(event, summary);
  return summary;
}

function getSummaryValue(event: TraceEvent): unknown {
  const payload = event.payload || {};
  // A question row reads as the question the user was asked, not as the tool
  // that transported it. The same text feeds the LOG, the atomic projection
  // and the inspector, so the reader cannot see three different labels for one
  // question. Answer events keep the tool-name summary; only the asking half
  // (PermissionRequest / question PreToolUse / Elicitation) changes.
  if (isUserQuestionStartEvent(event)) {
    const question = userQuestionSummary(payload);
    if (question) {
      return question;
    }
  }
  if (event.eventName === "UserPromptSubmit") {
    return (
      payload.prompt ||
      payload.message ||
      payload.payload?.message ||
      extractText(payload.content || payload.payload?.content) ||
      "Prompt submitted"
    );
  }
  if (event.eventName === "ModelPrompt") {
    const state = readModelPromptState(payload);
    return state ? modelPromptSummary(state) : "Model prompt";
  }
  if (event.eventName === "AgentMessage") {
    return (
      payload.message ||
      payload.payload?.message ||
      payload.text ||
      extractText(payload.content || payload.payload?.content) ||
      "Agent message"
    );
  }
  if (event.eventName === "Reasoning") {
    // Long-lived adapters (opencode / pi) write the captured thinking into
    // `message`, and ChatGPT rollouts put it in a nested summary array.
    // Reading only summary/text/content silently replaced real thinking with
    // this placeholder, so extractText now folds every producer spelling.
    return (
      extractText(
        payload.summary ||
          payload.text ||
          payload.message ||
          payload.payload?.summary ||
          payload.payload?.message ||
          payload.content ||
          payload.payload?.content,
      ) || "Reasoning update"
    );
  }
  if (event.eventName === "SessionStart") {
    return payload.source || payload.matcher || "Agent runtime initialized";
  }
  if (event.eventName === "Notification") {
    return (
      payload.message ||
      payload.notification_type ||
      payload.payload?.type ||
      event.nativeEventName ||
      "Runtime signal"
    );
  }
  // A failure must not borrow the normal completion wording: payload-less
  // clients (WorkBuddy) only deliver the event name, and "Response committed"
  // on a StopFailure row reads as success.
  if (event.eventName === "StopFailure") {
    return (
      payload.error_message ||
      payload.last_assistant_message ||
      payload.message ||
      payload.reason ||
      "Response failed"
    );
  }
  if (event.eventName === "Stop") {
    return (
      payload.last_assistant_message ||
      payload.message ||
      payload.reason ||
      "Response committed"
    );
  }
  if (event.eventName === "SessionEnd") {
    return payload.reason || payload.message || "Session ended";
  }
  return (
    payload.llm_tool_name ||
    event.toolName ||
    payload.tool_input?.command ||
    "Tool execution"
  );
}

/**
 * The real captured tool command, or `null` when no producer reported one.
 * Keeping the normalization here (instead of in a view) means the Agent view
 * and the inspector read the same fields, without inventing a command from a
 * tool name for a payload that never carried one.
 */
/** The command string is a pure function of immutable events; the Agent view
 *  and the inspector otherwise re-normalise the same payloads each batch. */
const toolCommands = new WeakMap<TraceEvent, string | null>();
const toolCommandsWithStart = new WeakMap<
  TraceEvent,
  WeakMap<TraceEvent, string | null>
>();

export function getToolCallCommand(
  event: TraceEvent | null,
  startEvent?: TraceEvent | null,
): string | null {
  if (event && startEvent) {
    let byStart = toolCommandsWithStart.get(event);
    if (byStart?.has(startEvent)) {
      return byStart.get(startEvent) ?? null;
    }
    const value = deriveToolCallCommand(event, startEvent);
    if (!byStart) {
      byStart = new WeakMap();
      toolCommandsWithStart.set(event, byStart);
    }
    byStart.set(startEvent, value);
    return value;
  }
  if (event) {
    const cached = toolCommands.get(event);
    if (cached !== undefined) {
      return cached;
    }
    const value = deriveToolCallCommand(event, null);
    toolCommands.set(event, value);
    return value;
  }
  return deriveToolCallCommand(event, startEvent ?? null);
}

function deriveToolCallCommand(
  event: TraceEvent | null,
  startEvent: TraceEvent | null,
): string | null {
  const source = startEvent || event;
  const sourceInput =
    nonEmptyRecord(source?.payload?.tool_input) ??
    nonEmptyRecord(source?.payload?.toolInput);
  const eventInput =
    nonEmptyRecord(event?.payload?.tool_input) ??
    nonEmptyRecord(event?.payload?.toolInput);
  const rawCommand =
    sourceInput?.command ||
    sourceInput?.cmd ||
    source?.payload?.command ||
    eventInput?.command ||
    eventInput?.cmd ||
    event?.payload?.command;
  const command = Array.isArray(rawCommand)
    ? rawCommand.map(String).join(" ")
    : typeof rawCommand === "string"
      ? rawCommand
      : "";
  return command.replace(/\s+/g, " ").trim() || null;
}

export function getExecutionInstruction(
  event: TraceEvent | null,
  startEvent?: TraceEvent | null,
) {
  const source = startEvent || event;
  return (
    getToolCallCommand(event, startEvent) ||
    source?.toolName ||
    event?.toolName ||
    event?.eventName ||
    "Event"
  );
}

/**
 * The change-carrying inputs keep their own diff rendering; naming them in
 * an invocation would print the whole patch twice. One Set at module scope —
 * building it per event was measurable on a streaming batch.
 */
const EXCLUDED_INPUT_KEYS = new Set([
  "old_string", "oldString", "new_string", "newString",
  "content", "contentText", "patch", "structuredPatch",
]);

function describeInputValue(value: unknown): { value: string; literal: string } {
  if (typeof value === "string") {
    return {
      value,
      literal: /[\s"'\\]/.test(value) ? JSON.stringify(value) : value,
    };
  }
  if (typeof value === "number" || typeof value === "boolean") {
    const text = String(value);
    return { value: text, literal: text };
  }
  const text = JSON.stringify(value);
  return { value: text, literal: text };
}

/** One short input of a structured tool call. */
export type ToolInputField = {
  readonly key: string;
  /** Readable value, without the JSON quotes the compact line needs. */
  readonly value: string;
  /** The exact `key=value` token used in the compact invocation line. */
  readonly literal: string;
};

/**
 * The structured shape of a tool call: the captured shell command when a
 * producer reported one, otherwise the tool name and every short input as a
 * separate field. This is the one extraction — the compact string below and
 * the Agent view's field rendering both read it, so a field is never parsed
 * out of a string that was flattened for a different surface. Multi-line
 * values stay complete, JSON-escaped in `literal`, never truncated.
 */
export type ToolCallInputs = {
  readonly command: string | null;
  readonly toolName: string;
  readonly fields: readonly ToolInputField[];
};

/** Same immutable-event cache for the structured inputs: one field list is
 *  built once, then shared by every LOG / Agent view rebuild. */
const toolInputsCache = new WeakMap<TraceEvent, ToolCallInputs | null>();
const toolInputsWithStartCache = new WeakMap<
  TraceEvent,
  WeakMap<TraceEvent, ToolCallInputs | null>
>();

export function getToolCallInputs(
  event: TraceEvent | null,
  startEvent?: TraceEvent | null,
): ToolCallInputs | null {
  if (event && startEvent) {
    let byStart = toolInputsWithStartCache.get(event);
    if (byStart?.has(startEvent)) {
      return byStart.get(startEvent) ?? null;
    }
    const value = deriveToolCallInputs(event, startEvent);
    if (!byStart) {
      byStart = new WeakMap();
      toolInputsWithStartCache.set(event, byStart);
    }
    byStart.set(startEvent, value);
    return value;
  }
  if (event) {
    const cached = toolInputsCache.get(event);
    if (cached !== undefined) {
      return cached;
    }
    const value = deriveToolCallInputs(event, null);
    toolInputsCache.set(event, value);
    return value;
  }
  return deriveToolCallInputs(event, startEvent ?? null);
}

function deriveToolCallInputs(
  event: TraceEvent | null,
  startEvent: TraceEvent | null,
): ToolCallInputs | null {
  const command = getToolCallCommand(event, startEvent);
  const source = startEvent || event;
  const payload = (source?.payload ?? {}) as Record<string, unknown>;
  const toolInput =
    nonEmptyRecord(payload.tool_input) ?? nonEmptyRecord(payload.toolInput) ?? {};
  const fields =
    toolInput && typeof toolInput === "object" && !Array.isArray(toolInput)
      ? (toolInput as Record<string, unknown>)
      : {};
  const toolName =
    source?.toolName ??
    (typeof payload.tool_name === "string" ? payload.tool_name : "");
  const inputs: ToolInputField[] = [];
  for (const [key, value] of Object.entries(fields)) {
    // A captured command is already shown as the terminal line; repeating its
    // raw `command` / `cmd` key as a field would print the same text twice.
    if (
      value === null ||
      value === undefined ||
      EXCLUDED_INPUT_KEYS.has(key) ||
      (command !== null && (key === "command" || key === "cmd"))
    ) {
      continue;
    }
    const shown = describeInputValue(value);
    inputs.push({ key, value: shown.value, literal: `${key}=${shown.literal}` });
  }
  if (!command && !toolName && inputs.length === 0) {
    return null;
  }
  return { command, toolName, fields: inputs };
}

/** The compact invocation line, formatted from the one structured extractor. */
export function getToolCallInvocation(
  event: TraceEvent | null,
  startEvent?: TraceEvent | null,
): string | null {
  const inputs = getToolCallInputs(event, startEvent);
  if (!inputs) {
    return null;
  }
  if (inputs.command) {
    return inputs.command;
  }
  return [inputs.toolName, ...inputs.fields.map((field) => field.literal)]
    .filter(Boolean)
    .join(" ")
    .trim() || null;
}

/**
 * Raw prompt text, without the display placeholder that
 * {@link getEventSummary} falls back to. Empty when the client reported the
 * prompt lifecycle without delivering its input (WorkBuddy, for example).
 */
export function getPromptInput(event: TraceEvent): string {
  const payload = (event.payload || {}) as Record<string, unknown>;
  const nested = payload.payload as Record<string, unknown> | undefined;
  const value =
    payload.prompt ??
    payload.message ??
    nested?.message ??
    extractText(payload.content ?? nested?.content);
  return extractText(value).replace(/\s+/g, " ").trim();
}

/**
 * Session title: the first prompt that actually carries input. Prompts whose
 * text was never delivered are skipped so the run list shows a real request
 * instead of a placeholder.
 */
export function getSessionTitle(events: TraceEvent[]) {
  for (const event of events) {
    if (event.eventName !== "UserPromptSubmit") {
      continue;
    }
    const value = getPromptInput(event);
    if (value) {
      return value;
    }
  }
  return events[0]?.cwd?.split("/").filter(Boolean).at(-1) || "Untitled trace";
}

/**
 * The run state is a pure left fold: it starts active and each event either
 * keeps, moves, or terminates it. Splitting it into a per-event step lets the
 * streaming projection resume the fold from where a previous batch left off
 * instead of re-walking the whole (possibly huge) session on every appended
 * slice.
 */
export type RunFoldState = {
  status: TraceRunStatus;
  reason: RunTerminalReason | null;
  detail: string | null;
  runEnded: boolean;
  /**
   * Sticky: a *recoverable* failure was later revived by an execution-progress
   * event. A run that failed and got re-awoken is not the same as a clean run
   * that never failed, but the live status alone (`active` / `complete`) cannot
   * tell the two apart — this flag carries that history so the reader can.
   */
  resumedFromFailure: boolean;
};

const INITIAL_RUN_STATE: RunFoldState = {
  status: "active",
  reason: null,
  detail: null,
  runEnded: false,
  resumedFromFailure: false,
};

function stepRunState(
  state: RunFoldState,
  event: TraceEvent,
  waitingEvents?: readonly string[],
): RunFoldState {
  const exception = getExceptionOutcome(event, waitingEvents);
  if (
    event.eventName === "SessionStart" ||
    event.eventName === "UserPromptSubmit"
  ) {
    // A new prompt (or session) starts a fresh run.
    return INITIAL_RUN_STATE;
  }
  if (exception) {
    // A tool-scoped failure belongs to the step, not to the run. OpenCode can
    // emit several recoverable step failures while the agent keeps working;
    // flipping the run to `failed` and back on the next progress event made
    // the row and its chime flicker. Keep the run status and let the Agent view
    // show the failure through `getExceptionOutcome` on that step.
    if (
      exception.status === "failed" &&
      !exception.terminal &&
      exception.scope === "tool"
    ) {
      return state;
    }
    return {
      status: exception.status,
      reason: exception.reason,
      detail: readStatusDetail(event),
      // A terminal outcome (turn failure, interruption, session end) ends the
      // run: later progress noise must not resurrect it to "active" in the
      // run history.
      runEnded: exception.terminal,
      // A terminal stop still carries the run's earlier recoverable-failure
      // history: it failed, was re-awoken, and only now stopped for good.
      resumedFromFailure: state.resumedFromFailure,
    };
  }
  if (!state.runEnded && isWaitingTraceEvent(event, waitingEvents)) {
    return { ...state, status: "waiting", reason: null, detail: readStatusDetail(event) };
  }
  if (event.eventName === "Stop") {
    return { status: "complete", reason: "completed", detail: null, runEnded: true, resumedFromFailure: state.resumedFromFailure };
  }
  if (
    !state.runEnded &&
    (state.status === "waiting" || state.status === "failed") &&
    isExecutionProgressEvent(event)
  ) {
    return {
      status: "active",
      reason: null,
      detail: null,
      runEnded: state.runEnded,
      // Reviving a *failed* run is what the marker names: it did not end
      // cleanly — it failed and was re-awoken. A pure `waiting` revival (the
      // user just answered a blocking prompt) is not a failure recovery, so it
      // does not set the flag.
      resumedFromFailure: state.resumedFromFailure || state.status === "failed",
    };
  }
  return state;
}

function foldRunState(
  events: readonly TraceEvent[],
  waitingEvents?: readonly string[],
  from: RunFoldState = INITIAL_RUN_STATE,
): RunFoldState {
  let state = from;
  for (const event of events) {
    state = stepRunState(state, event, waitingEvents);
  }
  return state;
}

function getTraceRunState(
  events: readonly TraceEvent[],
  waitingEvents?: readonly string[],
): {
  status: TraceRunStatus;
  reason: RunTerminalReason | null;
  detail: string | null;
  resumedFromFailure: boolean;
} {
  const state = foldRunState(events, waitingEvents);
  return {
    status: state.status,
    reason: state.reason,
    detail: state.detail,
    resumedFromFailure: state.resumedFromFailure,
  };
}

/**
 * Whether this event is one of the agent-communication mirror events a host
 * writes for delegated children (`SubagentStart` / `SubagentStop`).
 */
function isSubagentMirrorEvent(event: TraceEvent): boolean {
  return (
    event.eventName === "SubagentStart" || event.eventName === "SubagentStop"
  );
}

/**
 * How many spawned children in a mirror tail have not returned yet: a
 * `SubagentStart` opens its origin, a `SubagentStop` closes it. Events without
 * attribution count through their own id so an unattributed mirror can never
 * leak a permanent "running" state.
 */
function countUnreturnedSpawns(mirrors: readonly TraceEvent[]): number {
  const open = new Set<string>();
  for (const event of mirrors) {
    const origin =
      getSubagentAttribution(event)?.origin ?? event.id;
    if (event.eventName === "SubagentStart") {
      open.add(origin);
    } else {
      open.delete(origin);
    }
  }
  return open.size;
}

/**
 * Resume a run-state fold that stopped at an earlier point: fold only the/**
 * Resume a run-state fold that stopped at an earlier point: fold only the
 * appended slice starting from the previous final state. Used by the
 * streaming projection so a long live session is not re-walked in full on
 * every batch.
 */
export function resumeRunStateFold(
  appended: readonly TraceEvent[],
  waitingEvents: readonly string[] | undefined,
  previous: RunFoldState,
): RunFoldState {
  return foldRunState(appended, waitingEvents, previous);
}

/** Short human-readable cause (payload reason / error / status token). */
function readStatusDetail(event: TraceEvent) {
  const candidates = [
    // Clients report failure text under different keys: Claude sends
    // `error_message` on StopFailure/PostToolUseFailure and `reason` on
    // PermissionDenied, while derived clients reuse `reason` or `status`.
    event.payload?.error_message,
    event.payload?.denial_reason,
    event.payload?.reason,
    event.payload?.error,
    event.payload?.message,
    event.status,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      // Keep the captured reason whole. It used to be cut at 120 characters
      // here, in the projection — past the point where a reader could recover
      // the tail. UI surfaces that need a single line clamp/expand visually
      // (their tooltips and step-body folds carry the full text).
      return candidate.trim();
    }
  }
  return null;
}

function getTraceRunStatus(
  events: readonly TraceEvent[],
  waitingEvents?: readonly string[],
): TraceRunStatus {
  return getTraceRunState(events, waitingEvents).status;
}

/**
 * Clients are inconsistent about where they report the LLM model a run
 * executed on: pi puts `model` / `provider` on the `AgentMessage` payload,
 * deepseek reports the model *source* object on `AgentMessage.payload.model`,
 * opencode and pi fold the id into a `Notification` message ("step started
 * (…) " / "model → provider/id"). This is the single read-side rule that
 * turns all of those spellings into one display string.
 */
const modelSelectMessagePattern = /^model\s*→\s*(.+)$/;
const stepStartedMessagePattern = /^step started \((.+)\)$/;

function normalizeModelName(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed && trimmed !== "unknown" ? trimmed : undefined;
}

/**
 * The model a prompt run executed on, read from the events that report it.
 * The most recent observation in the run wins — a mid-run model switch
 * shows the model that produced the last answer. `undefined` when nothing
 * was recorded; RUN HISTORY then shows no MODEL tag at all.
 */
export function extractRunModel(
  events: readonly TraceEvent[],
): string | undefined {
  let observed: string | undefined;
  for (const event of events) {
    const payload = event.payload;
    if (!payload) {
      continue;
    }
    let candidate: string | undefined;
    if (event.eventName === "ModelPrompt") {
      const meta = payload.modelPrompt as
        | { requestMeta?: { model?: unknown } }
        | undefined;
      const reported = meta?.requestMeta?.model;
      if (typeof reported === "string") {
        candidate = normalizeModelName(reported);
      }
    } else if (event.eventName === "AgentMessage") {
      const reported = payload.model;
      if (typeof reported === "string") {
        candidate = normalizeModelName(reported);
      } else if (reported && typeof reported === "object") {
        // deepseek reports the model as a source object
        // `{ kind: "model", provider, model }`.
        const source = reported as { provider?: unknown; model?: unknown };
        const modelId = normalizeModelName(
          typeof source.model === "string" ? source.model : "",
        );
        if (modelId) {
          candidate =
            typeof source.provider === "string" && source.provider
              ? `${source.provider}/${modelId}`
              : modelId;
        }
      }
      // pi reports the provider as a sibling key.
      if (
        candidate &&
        typeof payload.provider === "string" &&
        payload.provider.trim() &&
        !candidate.startsWith(`${payload.provider.trim()}/`)
      ) {
        candidate = `${payload.provider.trim()}/${candidate}`;
      }
    } else if (event.eventName === "Notification") {
      // Newer opencode captures carry the model as a structured key.
      const reported = payload.model;
      if (typeof reported === "string") {
        candidate = normalizeModelName(reported);
      }
      if (!candidate) {
        const message =
          typeof payload.message === "string" ? payload.message.trim() : "";
        if (payload.notification_type === "model_select") {
          const match = modelSelectMessagePattern.exec(message);
          candidate = match ? normalizeModelName(match[1]) : undefined;
        } else {
          const match = stepStartedMessagePattern.exec(message);
          candidate = match ? normalizeModelName(match[1]) : undefined;
        }
      }
    }
    if (candidate) {
      observed = candidate;
    }
  }
  return observed;
}

/**
 * ZCode only reports the model at session start:
 * `SessionStart.payload.model` (e.g. `account:bigmodel-start-plan/GLM-5.3-Flash`).
 * That is a session-level value — if the user switches models mid-session the
 * later prompts read the stale start model, but it is the only model data
 * that client persists. `buildSessionPromptRuns` uses it as the fallback for
 * runs whose own events carry no per-run observation.
 */
function extractSessionStartModel(
  events: readonly TraceEvent[],
): string | undefined {
  let observed: string | undefined;
  for (const event of events) {
    if (event.eventName !== "SessionStart") {
      continue;
    }
    const reported = event.payload?.model;
    if (typeof reported === "string") {
      observed = normalizeModelName(reported);
    }
  }
  return observed;
}

/**
 * Prompt runs are a pure function of the session object. Sessions that a
 * streaming batch did not touch keep their identity (see
 * {@link createSessionProjection}), so this cache lets every untouched row in
 * RUN HISTORY keep the exact same props — and skip re-rendering entirely.
 */
const promptRunsBySession = new WeakMap<TraceSession, TracePromptRun[]>();

/**
 * Secondary cache that survives the touched-session object churn: keyed by
 * session id (stable) it remembers the previously built prompt runs plus the
 * event signature they were computed against, so a streaming batch can carry
 * the stable closed runs forward and recompute only the open tail.
 */
type PromptRunCacheEntry = {
  runs: TracePromptRun[];
  promptCount: number;
  eventsLength: number;
  lastEventId: string;
};
const promptRunsByKey = new Map<string, PromptRunCacheEntry>();

export function buildSessionPromptRuns(
  session: TraceSession,
): TracePromptRun[] {
  const cached = promptRunsBySession.get(session);
  if (cached) {
    return cached;
  }
  const promptIndexes = session.events.flatMap((event, index) =>
    event.eventName === "UserPromptSubmit" ? [index] : [],
  );

  // ZCode reports the model only on SessionStart, which sits before every
  // prompt window — use it as the fallback for runs whose own events carry no
  // per-run observation.
  const sessionStartModel = extractSessionStartModel(session.events);

  const buildRun = (index: number): TracePromptRun => {
    const startIndex = promptIndexes[index];
    const endIndex = promptIndexes[index + 1] ?? session.events.length;
    const promptWindow = session.events.slice(startIndex, endIndex);
    const waitingEvents = getWaitingEventsForSource(session.source);
    // The *last* terminal event closes the window. A mid-turn failure that a
    // later Stop superseded must not freeze the run at the earlier event —
    // that is what left an executing prompt wearing a failed capsule. A
    // stop-level failure carrying transient waiting evidence (a network blip
    // the host retries) is recoverable, not terminal, so it must not close
    // the window either: the execution progress that follows still belongs to
    // the same running message.
    const closesWindow = (event: TraceEvent) =>
      promptTerminalEvents.has(event.eventName) &&
      !(
        event.eventName === "StopFailure" &&
        isWaitingTraceEvent(event, waitingEvents)
      );
    const terminalIndex = promptWindow.findLastIndex(closesWindow);
    const closedEvents =
      terminalIndex >= 0
        ? promptWindow.slice(0, terminalIndex + 1)
        : promptWindow;
    // A run closes at its terminal event, but a host may keep writing
    // agent-communication mirrors afterwards — the main message timed out or
    // stopped while its delegated children were still running. Those mirrors
    // are this message's own flow: extend the run with them so LOG / AGENT
    // RECORD can trace the handoffs, and keep the message alive (status
    // active, clock advancing to the newest mirror) while a spawned child has
    // not returned. Once every child returned (fan-in complete) the run
    // settles back onto its terminal state with the updated data.
    const trailingMirrors =
      terminalIndex >= 0
        ? promptWindow.slice(terminalIndex + 1).filter(isSubagentMirrorEvent)
        : [];
    const events = trailingMirrors.length
      ? [...closedEvents, ...trailingMirrors]
      : closedEvents;
    const prompt = events[0];
    if (!prompt) {
      throw new Error(`Prompt run ${session.key}:${index} has no events.`);
    }
    const start = getEventTimestamp(prompt);
    const end = getEventTimestamp(events.at(-1) || prompt);
    const observed = getTraceRunState(closedEvents, waitingEvents);
    const unreturnedSpawns = countUnreturnedSpawns(trailingMirrors);
    const childActive = unreturnedSpawns > 0;
    // A Prompt that is followed by another Prompt ended when the next one
    // began, even though it reported no terminal event of its own.
    const superseded =
      (observed.status === "active" || childActive) &&
      index < promptIndexes.length - 1;
    const status: TraceRunStatus = superseded
      ? "complete"
      : childActive
        ? "active"
        : observed.status === "active"
          ? session.status
          : observed.status;

    return {
      key: `${session.key}::prompt::${prompt.id}`,
      sessionKey: session.key,
      sessionId: session.id,
      source: session.source,
      workspaceId: session.workspaceId,
      cwd: session.cwd,
      prompt,
      events,
      title:
        getPromptInput(prompt) ||
        getEventSummary(prompt).replace(/\s+/g, " ").trim(),
      index,
      role: index === 0 ? "initial" : ("follow-up" as const),
      start,
      end,
      duration: Math.max(0, end - start),
      status,
      terminalReason: superseded
        ? "completed"
        : childActive
          ? null
          : status === "active" || status === "waiting"
            ? null
            : observed.reason,
      statusDetail: superseded
        ? null
        : childActive
          ? `${unreturnedSpawns} 个子 Agent 执行中${observed.reason ? `（原任务 ${observed.reason}）` : ""}`
          : observed.detail,
      resumedFromFailure: observed.resumedFromFailure,
      toolCount: events.filter(
        (event) => event.eventName === "PreToolUse",
      ).length,
      model: extractRunModel(events) ?? sessionStartModel,
    };
  };

  // Incremental fast path: a streaming batch only touches the tail of the
  // prompt list. Every run that is *closed* (bounded by a following prompt or
  // a terminal event) is a pure function of events that no longer change, so
  // its object can be carried over from the previous build and only the open
  // run (or the just-closed + open pair when a new prompt landed) is
  // recomputed. This keeps the 20k-event live session from re-walking all
  // of its prompt windows on every batch.
  const prior = promptRunsByKey.get(session.key);
  let reuseCount = 0;
  if (
    prior &&
    prior.promptCount <= promptIndexes.length &&
    prior.eventsLength <= session.events.length &&
    session.events[prior.eventsLength - 1]?.id === prior.lastEventId
  ) {
    const grew = promptIndexes.length > prior.promptCount;
    // Two runs can be in flux (the newly superseded one and the open one);
    // without a new prompt only the open run is.
    reuseCount = Math.max(0, promptIndexes.length - (grew ? 2 : 1));
    reuseCount = Math.min(reuseCount, prior.runs.length);
  }
  const runs =
    reuseCount > 0
      ? [
          ...prior!.runs.slice(0, reuseCount),
          ...promptIndexes
            .slice(reuseCount)
            .map((_, offset) => buildRun(reuseCount + offset)),
        ]
      : promptIndexes.map((_, index) => buildRun(index));

  promptRunsBySession.set(session, runs);
  promptRunsByKey.set(session.key, {
    runs,
    promptCount: promptIndexes.length,
    eventsLength: session.events.length,
    lastEventId: session.events.at(-1)?.id || "",
  });
  // Bound the keyed cache: it is keyed by session and would otherwise grow
  // without limit over a very long-lived service. The WeakMap above already
  // keeps the current set hot, so a clear is cheap to recover from.
  if (promptRunsByKey.size > 512) {
    promptRunsByKey.clear();
    promptRunsByKey.set(session.key, {
      runs,
      promptCount: promptIndexes.length,
      eventsLength: session.events.length,
      lastEventId: session.events.at(-1)?.id || "",
    });
  }
  return runs;
}

function compareSessionEvents(left: TraceEvent, right: TraceEvent) {
  const timeDifference = getEventTimestamp(left) - getEventTimestamp(right);
  if (timeDifference !== 0) {
    return timeDifference;
  }
  return (left.sequence ?? 0) - (right.sequence ?? 0);
}

/** Build one session from its (already grouped, sortable) events. */
function createSession(key: string, events: TraceEvent[]): TraceSession {
  // Session-local sort: the caller owns `events` (a fresh group or a fresh
  // merge), so sorting in place never touches a shared array.
  events.sort(compareSessionEvents);
  const first = events[0];
  if (!first) {
    throw new Error(`Session ${key} has no events.`);
  }
  const start = getEventTimestamp(first);
  const end = getEventTimestamp(events.at(-1) || first);
  const state = getTraceRunState(
    events,
    getWaitingEventsForSource(first.source),
  );

  return {
    key,
    id: first.sessionId,
    source: first.source,
    workspaceId: first.workspaceId,
    cwd: first.cwd,
    events,
    title: getSessionTitle(events),
    start,
    end,
    duration: Math.max(0, end - start),
    status: state.status,
    terminalReason: state.reason,
    statusDetail: state.detail,
    resumedFromFailure: state.resumedFromFailure,
    toolCount: events.filter((event) => event.eventName === "PreToolUse")
      .length,
  };
}

const bySessionStartDesc = (left: TraceSession, right: TraceSession) =>
  right.start - left.start;

export function buildSessions(
  inputEvents: Array<TraceEvent | TraceEventInput>,
): TraceSession[] {
  const grouped = new Map<string, TraceEvent[]>();
  const knownIds = new Set<string>();
  inputEvents.map(normalizeTraceEvent).forEach((event) => {
    if (knownIds.has(event.id)) return;
    knownIds.add(event.id);
    const key = getSessionKey(event);
    const events = grouped.get(key) || [];
    events.push(event);
    grouped.set(key, events);
  });

  return [...grouped.entries()]
    .map(([key, events]) => createSession(key, events))
    .sort(bySessionStartDesc);
}

/**
 * Per-session data the incremental append path carries forward so a long live
 * session is not re-walked in full on every batch: the run-state fold (where
 * the next slice resumes from) and whether the title is already fixed on a
 * prompt input.
 */
type SessionMeta = {
  fold: RunFoldState;
  titleLocked: boolean;
};

type SessionProjectionCache = {
  count: number;
  firstId: string;
  lastId: string;
  midId: string;
  sessions: TraceSession[];
  byKey: Map<string, TraceSession>;
  metaByKey: Map<string, SessionMeta>;
};

/**
 * Streaming-aware session projection.
 *
 * Live capture appends to the event list every few hundred milliseconds.
 * Rebuilding every session from scratch on each batch re-sorts all events and
 * hands every RUN HISTORY row a brand-new object, which defeats the row
 * memoization and makes long sessions feel heavy. This projection keeps the
 * previous session objects and rebuilds only the sessions the appended slice
 * actually touched, so untouched rows keep their identity (and their cached
 * Prompt runs) across batches.
 *
 * The cache is validated against the event list's boundaries — first, middle,
 * and last ids plus the length — and falls back to a full rebuild whenever the
 * list is replaced instead of appended to (an import, a reset, a clear).
 */
/** Build a session plus the carry-forward meta from scratch. */
function buildSessionMeta(
  key: string,
  events: TraceEvent[],
): { session: TraceSession; meta: SessionMeta } {
  const session = createSession(key, events);
  const fold = foldRunState(events, getWaitingEventsForSource(session.source));
  let titleLocked = false;
  for (const event of events) {
    if (event.eventName === "UserPromptSubmit" && getPromptInput(event)) {
      titleLocked = true;
      break;
    }
  }
  return { session, meta: { fold, titleLocked } };
}

/**
 * Carry a previous session forward across an appended slice in O(appended)
 * instead of re-walking the whole (possibly huge) session: the run-state fold
 * resumes from where it stopped, the title re-locks only while no prompt has
 * fixed it yet, and the tool count adds up the new `PreToolUse` events.
 */
function appendSessionMeta(
  previous: TraceSession,
  previousMeta: SessionMeta,
  appended: TraceEvent[],
): { session: TraceSession; meta: SessionMeta } {
  // The projection only reaches here for append-only updates, so the appended
  // slice is the newest part of a chronological list: no re-sort needed.
  const events = [...previous.events, ...appended];
  const fold = foldRunState(
    appended,
    getWaitingEventsForSource(previous.source),
    previousMeta.fold,
  );

  let titleLocked = previousMeta.titleLocked;
  let title = previous.title;
  if (!titleLocked) {
    for (const event of appended) {
      if (event.eventName !== "UserPromptSubmit") {
        continue;
      }
      const input = getPromptInput(event);
      if (input) {
        title = input;
        titleLocked = true;
        break;
      }
    }
  }

  let toolCount = previous.toolCount;
  for (const event of appended) {
    if (event.eventName === "PreToolUse") {
      toolCount += 1;
    }
  }

  const last = appended[appended.length - 1];
  const end = last ? getEventTimestamp(last) : previous.end;
  return {
    session: {
      key: previous.key,
      id: previous.id,
      source: previous.source,
      workspaceId: previous.workspaceId,
      cwd: previous.cwd,
      events,
      title,
      start: previous.start,
      end,
      duration: Math.max(0, end - previous.start),
      status: fold.status,
      terminalReason: fold.reason,
      statusDetail: fold.detail,
      resumedFromFailure: fold.resumedFromFailure,
      toolCount,
    },
    meta: { fold, titleLocked },
  };
}

export function createSessionProjection(): (
  events: TraceEvent[],
) => TraceSession[] {
  let cache: SessionProjectionCache | null = null;

  const snapshot = (
    events: TraceEvent[],
    sessions: TraceSession[],
    byKey: Map<string, TraceSession>,
    metaByKey: Map<string, SessionMeta>,
  ): TraceSession[] => {
    cache = {
      count: events.length,
      firstId: events[0]?.id || "",
      lastId: events.at(-1)?.id || "",
      midId: events[events.length >> 1]?.id || "",
      sessions,
      byKey,
      metaByKey,
    };
    return sessions;
  };

  const fullBuild = (events: TraceEvent[]) => {
    const grouped = new Map<string, TraceEvent[]>();
    const knownIds = new Set<string>();
    for (const event of events) {
      if (knownIds.has(event.id)) {
        continue;
      }
      knownIds.add(event.id);
      const key = getSessionKey(event);
      const bucket = grouped.get(key);
      if (bucket) {
        bucket.push(event);
      } else {
        grouped.set(key, [event]);
      }
    }
    const byKey = new Map<string, TraceSession>();
    const metaByKey = new Map<string, SessionMeta>();
    for (const [key, sessionEvents] of grouped) {
      const { session, meta } = buildSessionMeta(key, sessionEvents);
      byKey.set(key, session);
      metaByKey.set(key, meta);
    }
    return snapshot(
      events,
      [...byKey.values()].sort(bySessionStartDesc),
      byKey,
      metaByKey,
    );
  };

  return (events) => {
    if (cache === null) {
      return fullBuild(events);
    }
    const current = cache;
    if (events.length === current.count) {
      const unchanged =
        (events[0]?.id || "") === current.firstId &&
        (events.at(-1)?.id || "") === current.lastId &&
        (events[events.length >> 1]?.id || "") === current.midId;
      return unchanged ? current.sessions : fullBuild(events);
    }
    const appendedOnly =
      events.length > current.count &&
      (events[0]?.id || "") === current.firstId &&
      (events[current.count - 1]?.id || "") === current.lastId;
    if (!appendedOnly) {
      return fullBuild(events);
    }

    const touched = new Map<string, TraceEvent[]>();
    for (let index = current.count; index < events.length; index += 1) {
      const event = events[index];
      const key = getSessionKey(event);
      const bucket = touched.get(key);
      if (bucket) {
        bucket.push(event);
      } else {
        touched.set(key, [event]);
      }
    }
    for (const [key, appended] of touched) {
      const previous = current.byKey.get(key);
      const previousMeta = current.metaByKey.get(key);
      if (previous && previousMeta) {
        const next = appendSessionMeta(previous, previousMeta, appended);
        current.byKey.set(key, next.session);
        current.metaByKey.set(key, next.meta);
        continue;
      }
      // A brand-new session appearing inside an appended slice.
      const next = buildSessionMeta(key, appended);
      current.byKey.set(key, next.session);
      current.metaByKey.set(key, next.meta);
    }
    return snapshot(
      events,
      [...current.byKey.values()].sort(bySessionStartDesc),
      current.byKey,
      current.metaByKey,
    );
  };
}

/** Progress events that revive a waiting/failed run. Module-level so the hot
 * loop never allocates a fresh array per event. */
const executionProgressEvents = new Set([
  "AgentMessage",
  // A new model step (`session.step.started` → Notification) is proof the loop
  // is still running, so it revives a recoverable failed/waiting state just as
  // a streamed text snapshot does. A real terminal outcome has `runEnded` set
  // and stays terminal regardless.
  "Notification",
  "ElicitationResult",
  "PostToolUse",
  "PreToolUse",
  "Reasoning",
  "SubagentStart",
  "SubagentStop",
]);

/** Events that close a Prompt run. */
const promptTerminalEvents = new Set([
  "Stop",
  "StopFailure",
  "SessionEnd",
  "Interrupt",
]);

function isExecutionProgressEvent(event: TraceEvent) {
  return executionProgressEvents.has(event.eventName);
}

/**
 * The session key is a three-way join re-allocated on every call, and the
 * flow build asks for one per event — the WeakMap keeps it a single allocation
 * per event object (they live for the whole snapshot, which is exactly what a
 * per-event cache wants).
 */
const sessionKeys = new WeakMap<TraceEvent, string>();

function getSessionKeyForEvent(event: TraceEvent): string {
  const cached = sessionKeys.get(event);
  if (cached !== undefined) {
    return cached;
  }
  const key = getSessionKey(event);
  sessionKeys.set(event, key);
  return key;
}

/** Tool grouping key without a JSON round trip. */
const toolKeyDelimiter = "\u0001";
function toolKeyFor(event: TraceEvent): string {
  return [
    getSessionKeyForEvent(event),
    event.parentId ?? "",
    event.turnId ?? "",
    event.toolUseId ?? "",
  ].join(toolKeyDelimiter);
}

/** Tool result events that close a `PreToolUse` entry. */
const toolResultEvents = new Set(["PostToolUse", "PostToolUseFailure"]);

function getToolStatus(postEvent: TraceEvent | null) {
  if (!postEvent) {
    return "running";
  }
  return isToolFailureEvent(postEvent) ? "failed" : "complete";
}

/**
 * Flow entries are rebuilt by four derivations on every streaming batch —
 * `buildFlow`, `buildPairDurations`, `buildPairLinks` and, through those two,
 * `buildAgentView`. Captured events and their arrays are immutable references,
 * but every streamed batch rebuilds the arrays, so a per-array cache is cold
 * exactly when it matters: a 20k-event run paid a full re-walk per batch. The
 * fold therefore **resumes**: one slot per known history, its prefix verified
 * by sampled per-event content hashes (`flowPrefixMatches`), re-folds only
 * the appended slice. Entries are immutable once handed out — a pair close
 * **replaces** its entry, so an older array's cached snapshot can never
 * observe a pair that closed in a later batch. Slots are bounded — a history
 * that shrinks (a replay jump) or rewrites its content re-folds from scratch
 * in its own slot.
 */
const flowEntriesCache = new WeakMap<
  object,
  { entries: FlowEntry[]; count: number }
>();

type FlowFoldSlot = {
  count: number;
  entries: FlowEntry[];
  toolEntries: Map<string, FlowEntry[]>;
  usedIds: Set<string>;
  /**
   * One content hash per folded event, indexed by the event's position. Ids
   * alone cannot identify a prefix — synthetic arrays (and two captures with
   * deterministic id spellings) can share an id pattern while differing in
   * names, times or pairing fields, and a false match would serve one
   * history's entries for another. The match verifies evenly spaced sampled
   * hashes instead of trusting the boundary ids.
   */
  eventHashes: number[];
};

const flowFoldSlots: FlowFoldSlot[] = [];
/** Slot 0 stays the app's live derive; a replay prefix gets one slot too. */
const FLOW_FOLD_SLOT_LIMIT = 4;
/** Checkpoint density of the prefix match: ceil(count / this) positions. */
const FLOW_FOLD_CHECKPOINTS = 16;

/** Fold-relevant identity of one event, hashed for the prefix match. */
function flowEventHash(event: TraceEvent): number {
  const key = `${event.sessionId ?? ""}\u0000${event.source ?? ""}\u0000${event.id}\u0000${event.capturedAt}\u0000${event.eventName}\u0000${event.toolUseId ?? ""}\u0000${event.parentId ?? ""}\u0000${event.turnId ?? ""}`;
  return hashEventPrefixKey(key);
}

/**
 * Whether `events` carries the slot's exact prefix (first `upTo` events).
 * Ids alone cannot identify a prefix — synthetic arrays (and two captures
 * with deterministic id spellings) can share an id pattern while differing
 * in names, times or pairing fields — so evenly spaced per-event content
 * hashes are sampled, dense enough that a small history is verified whole.
 */
function flowPrefixMatches(
  slot: FlowFoldSlot,
  events: readonly TraceEvent[],
  upTo: number,
): boolean {
  return matchesEventPrefix(
    slot.eventHashes,
    events,
    upTo,
    flowEventHash,
    FLOW_FOLD_CHECKPOINTS,
  );
}

/** The two node fields a pair close can change; extracted so the incremental
 *  fold and the full rebuild derive them from one definition. */
function flowNodeStatusAndDuration(entry: FlowEntry) {
  const startTime = getEventTimestamp(entry.startEvent);
  const endTime = entry.endEvent ? getEventTimestamp(entry.endEvent) : startTime;
  const toolStatus =
    entry.eventName === "PreToolUse" ? getToolStatus(entry.endEvent) : null;
  return {
    status:
      toolStatus ||
      (["Stop", "SessionEnd"].includes(entry.eventName)
        ? "complete"
        : entry.startEvent.status || "recorded"),
    duration: entry.endEvent ? Math.max(0, endTime - startTime) : null,
  };
}

function createFlowNode(
  entry: FlowEntry,
  index: number,
  laneCounts: Map<number, number>,
): TraceNode {
  const meta = eventMeta[entry.eventName] || eventMeta.Unknown;
  const laneIndex = laneCounts.get(meta.lane) || 0;
  laneCounts.set(meta.lane, laneIndex + 1);
  return {
    id: entry.id,
    type: "trace",
    position: { x: 36 + meta.lane * 330, y: 30 + index * 142 },
    data: {
      ...entry,
      index,
      label:
        entry.startEvent.toolName ||
        entry.startEvent.payload?.notification_type ||
        meta.label,
      meta,
      ...flowNodeStatusAndDuration(entry),
    },
  };
}

function createFlowEdge(from: TraceNode, to: TraceNode): GraphEdge {
  return {
    id: `edge-${from.id}-${to.id}`,
    source: from.id,
    target: to.id,
    type: "smoothstep",
    animated: to.data.status === "running",
    style: { stroke: "var(--edge)", strokeWidth: 1.4 },
  };
}

function foldFlowRange(
  slot: FlowFoldSlot,
  events: readonly TraceEvent[],
  from: number,
  to: number,
): void {
  const { entries, toolEntries, usedIds, eventHashes } = slot;
  for (let stepIndex = from; stepIndex < to; stepIndex += 1) {
    const event = events[stepIndex];
    eventHashes[stepIndex] = flowEventHash(event);
    if (event.eventName === "UserPromptSubmit") toolEntries.clear();
    // The tool key is a four-part join; only the two tool event kinds use it,
    // and a long run is mostly messages and reasoning.
    if (event.eventName === "PreToolUse") {
      const toolKey = toolKeyFor(event);
      const baseId = `tool-${event.toolUseId || event.id}`;
      let id = baseId;
      while (usedIds.has(id)) id += `:${event.id}`;
      usedIds.add(id);
      const entry = {
        id,
        eventName: "PreToolUse",
        eventNames: ["PreToolUse"],
        startEvent: event,
        endEvent: null,
        timestamp: getEventTimestamp(event),
        stepIndex,
        endStepIndex: null,
        flowIndex: entries.length,
      };
      entries.push(entry);
      if (event.toolUseId) {
        const pending = toolEntries.get(toolKey) || [];
        pending.push(entry);
        toolEntries.set(toolKey, pending);
      }
      continue;
    }

    if (toolResultEvents.has(event.eventName) && event.toolUseId) {
      const pending = toolEntries.get(toolKeyFor(event))?.shift();
      if (pending) {
        // Entries are immutable once handed out: the close **replaces** the
        // entry at its own append position instead of mutating it, so an
        // older array's snapshot can never observe a pair that closed in a
        // later batch. `flowIndex`, not `stepIndex` — a collapsed pair makes
        // the event index drift from the entry's position in the list.
        entries[pending.flowIndex] = {
          ...pending,
          endEvent: event,
          endStepIndex: stepIndex,
          eventNames: [...pending.eventNames, event.eventName],
        };
        continue;
      }
    }

    entries.push({
      id: `event-${event.id}`,
      eventName: event.eventName,
      eventNames: [event.eventName],
      startEvent: event,
      endEvent: null,
      timestamp: getEventTimestamp(event),
      stepIndex,
      endStepIndex: null,
      flowIndex: entries.length,
    });
  }
}

/**
 * Whether `events` is the slot's exact history (`same`) or a strict append of
 * it (`appends`). The relation is decided by sampled content hashes over the
 * prefix (`flowPrefixMatches`), not by boundary ids alone — the same guard
 * `createAtomicProjection` applies, with per-event hashes because ids alone
 * cannot tell two captures with deterministic id spellings apart.
 */
function flowSlotRelation(
  slot: FlowFoldSlot,
  events: readonly TraceEvent[],
): "same" | "appends" | null {
  if (events.length === slot.count) {
    return flowPrefixMatches(slot, events, slot.count) ? "same" : null;
  }
  if (
    events.length > slot.count &&
    flowPrefixMatches(slot, events, slot.count)
  ) {
    return "appends";
  }
  return null;
}

function createFlowEntries(events: readonly TraceEvent[]): FlowEntry[] {
  // Exact-identity fast path: several consumers call per derive with the same
  // array. The stored count re-checks the match, so a grown (mutated) entries
  // array can never serve a shorter, older array.
  const identical = flowEntriesCache.get(events);
  if (identical && identical.count === events.length) {
    return identical.entries;
  }
  let slot = flowFoldSlots.find(
    (candidate) => flowSlotRelation(candidate, events) !== null,
  );
  if (!slot) {
    slot = {
      count: 0,
      entries: [],
      toolEntries: new Map(),
      usedIds: new Set(),
      eventHashes: [],
    };
    flowFoldSlots.push(slot);
    if (flowFoldSlots.length > FLOW_FOLD_SLOT_LIMIT) {
      flowFoldSlots.shift();
    }
  }
  foldFlowRange(slot, events, slot.count, events.length);
  slot.count = events.length;
  // A capture is normally written in timestamp order, so the sort is often a
  // no-op: one adjacent scan skips the O(n log n) reordering (and the array
  // churn) for the common case, and only an out-of-order tail pays for it.
  // The slot's own array stays in append order (the pair close replaces at
  // `stepIndex`); the per-array snapshot is what may be sorted. A closed pair
  // contributes one entry for two events, so the scan reads `entries.length`.
  let sorted = true;
  for (let index = 1; index < slot.entries.length; index += 1) {
    if (slot.entries[index].timestamp < slot.entries[index - 1].timestamp) {
      sorted = false;
      break;
    }
  }
  const entries = sorted
    ? slot.entries.slice()
    : slot.entries.slice().sort((left, right) => left.timestamp - right.timestamp);
  flowEntriesCache.set(events, { entries, count: events.length });
  return entries;
}

export function getFlowNodeIdForEvent(
  event?: TraceEvent | null,
  nodes?: readonly TraceNode[],
) {
  if (nodes) {
    return nodes.find((node) => node.data.startEvent.id === event?.id ||
      node.data.endEvent?.id === event?.id)?.id || "";
  }
  if (
    event?.toolUseId &&
    ["PreToolUse", "PostToolUse", "PostToolUseFailure"].includes(
      event.eventName,
    )
  ) {
    return `tool-${event.toolUseId}`;
  }
  return event ? `event-${event.id}` : "";
}

type FlowViewCacheEntry = {
  entries: FlowEntry[];
  nodes: TraceNode[];
  edges: GraphEdge[];
  laneCounts: Map<number, number>;
};
/**
 * Node/edge views are kept in a tiny pool matched by entry-id prefix. Each
 * `createFlowEntries` call hands out a fresh snapshot array, so an array-keyed
 * cache would never hit. Entry ids, by contrast, are stable across batches: a
 * pair close replaces the object at the same flow index with the same id, and
 * an appended event adds a new id. Keeping this here (not in the shared fold)
 * avoids taxing `buildPairDurations` / `buildAgentView`, which consume the same
 * entries but never render nodes.
 */
const flowViewCaches: FlowViewCacheEntry[] = [];
const FLOW_VIEW_LIMIT = 3;

function flowViewPrefixMatches(cached: FlowViewCacheEntry, entries: readonly FlowEntry[]): boolean {
  const previous = cached.entries;
  if (entries.length < previous.length) {
    return false;
  }
  if (previous.length === 0) {
    return true;
  }
  // Checking every id made each streaming batch walk the whole entry list.
  // Evenly spaced samples plus the four tail entries catch a rewritten or
  // reordered history (the only case the cache must reject) in O(1).
  const sampleCount = Math.min(16, previous.length);
  for (let step = 0; step < sampleCount; step += 1) {
    const index = Math.floor((step * (previous.length - 1)) / (sampleCount - 1 || 1));
    if (previous[index].id !== entries[index]?.id) {
      return false;
    }
  }
  const tailStart = Math.max(0, previous.length - 4);
  for (let index = tailStart; index < previous.length; index += 1) {
    if (previous[index].id !== entries[index]?.id) {
      return false;
    }
  }
  return true;
}

function buildFlowView(entries: readonly FlowEntry[]): TraceFlow {
  const snapshot = entries as FlowEntry[];
  let view = flowViewCaches.find((candidate) =>
    flowViewPrefixMatches(candidate, entries),
  );
  if (!view) {
    const laneCounts = new Map<number, number>();
    const nodes = entries.map((entry, index) =>
      createFlowNode(entry, index, laneCounts),
    );
    view = {
      entries: snapshot,
      nodes,
      edges: nodes.slice(1).map((node, index) =>
        createFlowEdge(nodes[index], node),
      ),
      laneCounts,
    };
    flowViewCaches.push(view);
    if (flowViewCaches.length > FLOW_VIEW_LIMIT) {
      flowViewCaches.shift();
    }
    return { nodes: nodes.slice(), edges: view.edges.slice() };
  }

  const previous = view.entries;
  for (let index = 0; index < previous.length; index += 1) {
    const before = previous[index];
    const after = entries[index];
    if (before === after) {
      continue;
    }
    // Same flow index and id: a pair close. Only status / duration and the
    // incoming edge's animation can change; lane and position stay put.
    const node = view.nodes[index];
    view.nodes[index] = {
      ...node,
      data: { ...node.data, ...after, ...flowNodeStatusAndDuration(after) },
    };
    const edge = view.edges[index - 1];
    if (edge) {
      // Replace the edge rather than mutating it: `buildFlowView` hands out
      // `edges.slice()`, so an in-place write here would let an earlier
      // result observe a pair that closed in a later batch. A fresh object
      // keeps every handed-out snapshot frozen at the moment it was built.
      const animated = view.nodes[index].data.status === "running";
      if (edge.animated !== animated) {
        view.edges[index - 1] = { ...edge, animated };
      }
    }
  }
  for (let index = previous.length; index < entries.length; index += 1) {
    const node = createFlowNode(entries[index], index, view.laneCounts);
    view.nodes.push(node);
    if (index > 0) {
      view.edges.push(createFlowEdge(view.nodes[index - 1], node));
    }
  }
  view.entries = snapshot;
  return { nodes: view.nodes.slice(), edges: view.edges.slice() };
}

const defaultFlowTypes = new Set(eventOrder);

export function buildFlow(
  events: TraceEvent[],
  enabledTypes: ReadonlySet<string> = defaultFlowTypes,
): TraceFlow {
  const entries = createFlowEntries(events);
  // The common path (no type filter) reuses the node/edge view and updates only
  // the appended entries and the few pair closes in this batch. Handing out
  // fresh array snapshots keeps a previous result from observing a later close.
  if (enabledTypes === defaultFlowTypes) {
    return buildFlowView(entries);
  }

  const visible = entries.filter((entry) => {
    const hasKnownEnabledType = entry.eventNames.some((name) =>
      enabledTypes.has(name),
    );
    const hasUnknownType = entry.eventNames.some((name) => !eventMeta[name]);
    return hasKnownEnabledType || (hasUnknownType && enabledTypes.has("Unknown"));
  });
  const laneCounts = new Map<number, number>();
  const nodes: TraceNode[] = visible.map((entry, index) =>
    createFlowNode(entry, index, laneCounts),
  );
  const edges = nodes.slice(1).map((node, index) =>
    createFlowEdge(nodes[index], node),
  );
  return { nodes, edges };
}

/**
 * Duration of every *paired* flow entry, by event id. The single pairing
 * source is `createFlowEntries` (the same one `buildFlow` pairs with); an entry
 * only carries a duration when a result event closed its start
 * (`entry.endEvent`), which is exactly the "成对原子事件" rule — unpaired
 * events (a lone `Reasoning`, an open `PreToolUse` with no result, …) are
 * skipped and never counted. Both the start and the end id of a pair map to
 * the same span so the LOG row on either half of the pair can show it.
 */
export function buildPairDurations(
  events: readonly TraceEvent[],
): ReadonlyMap<string, number> {
  return buildPairArtifacts(events, null).durations;
}

/**
 * Both pair projections in **one** `createFlowEntries` pass. The Agent view
 * needs the span of every step *and* the marker that names the other half;
 * computing them through the two public helpers built the whole flow twice per
 * batch (the dominant cost of a 20k-event rebuild). One walk, two maps, same
 * definitions — the public helpers below delegate here so there is still only
 * one pairing rule.
 */
export function buildPairArtifacts(
  events: readonly TraceEvent[],
  turnByEventId: ReadonlyMap<string, number> | null,
): {
  durations: ReadonlyMap<string, number>;
  links: ReadonlyMap<string, TracePairLink>;
} {
  const durations = new Map<string, number>();
  const links = new Map<string, TracePairLink>();
  const closed: Array<{ entry: ReturnType<typeof createFlowEntries>[number] }> =
    [];
  for (const entry of createFlowEntries(events)) {
    if (!entry.endEvent) {
      continue;
    }
    const duration = Math.max(
      0,
      getEventTimestamp(entry.endEvent) - getEventTimestamp(entry.startEvent),
    );
    durations.set(entry.startEvent.id, duration);
    durations.set(entry.endEvent.id, duration);
    closed.push({ entry });
  }
  if (!turnByEventId) {
    return { durations, links };
  }
  // Number pairs in LOG order (not timestamp order), so `#1` in a marker is
  // the first pair a reader meets in that turn.
  closed.sort((left, right) => left.entry.stepIndex - right.entry.stepIndex);
  const ordinalByTurn = new Map<number, number>();
  for (const { entry } of closed) {
    const endEvent = entry.endEvent;
    if (!endEvent || entry.startEvent.id === endEvent.id) {
      continue;
    }
    const pairId = entry.startEvent.id;
    const turn = turnByEventId.get(entry.startEvent.id) ?? 1;
    const ordinal = (ordinalByTurn.get(turn) ?? 0) + 1;
    ordinalByTurn.set(turn, ordinal);
    const startIndex = entry.stepIndex + 1;
    const endIndex = (entry.endStepIndex ?? entry.stepIndex) + 1;
    // The marker names the *other* half's LOG row, so from either row the
    // reader sees exactly where to look (and where a click will jump).
    const shared = {
      pairId,
      turn,
      ordinal,
      startIndex,
      endIndex,
      rows: `${formatLogSequence(startIndex)} ↔ ${formatLogSequence(endIndex)}`,
    };
    links.set(entry.startEvent.id, {
      ...shared,
      partnerId: endEvent.id,
      role: "start",
      partnerIndex: endIndex,
      label: `T${turn}·${formatLogSequence(endIndex)}`,
    });
    links.set(endEvent.id, {
      ...shared,
      partnerId: entry.startEvent.id,
      role: "end",
      partnerIndex: startIndex,
      label: `T${turn}·${formatLogSequence(startIndex)}`,
    });
  }
  return { durations, links };
}

/**
 * The LOG's 1-based row number (`#027`). LOG rows, the pair tooltip, the
 * hover card and the pair marker all read this one formatter, so the number
 * on a marker is always the exact string printed at the left of that row.
 */
export function formatLogSequence(index: number) {
  return `#${String(index).padStart(3, "0")}`;
}

/** One half of a closed pair: its partner, role, turn and readable labels. */
export type TracePairLink = {
  /** The other half's event id — the jump target for the pair marker. */
  partnerId: string;
  /** Which half of the pair this event is. */
  role: "start" | "end";
  /**
   * The pair's shared identity: its start event id. Internal and never
   * displayed; it groups both halves for the trajectory's
   * one-marker-per-pair pass and a turn's closed-pair total, without a hash
   * that could collide.
   */
  pairId: string;
  /** The turn this pair belongs to, from `buildTraceTurnIndex`. */
  turn: number;
  /** 1-based position of this pair among the closed pairs of its turn. */
  ordinal: number;
  /** 1-based LOG sequence numbers of the two halves. */
  startIndex: number;
  endIndex: number;
  /**
   * The other half's 1-based LOG sequence number. This is the number the
   * marker prints: from row `#029`, `T7·#027` names the exact row to look
   * for, and it is also the row a click jumps to.
   */
  partnerIndex: number;
  /**
   * `T<turn>·#<partnerIndex>`: the *per-half* visible marker text. The two
   * halves cross-reference each other (`T7·#029` / `T7·#027`), so nobody has
   * to guess which row is the other half of the pair.
   */
  label: string;
  /** `#<start> ↔ #<end>`: the shared pair identity for tooltip and hover. */
  rows: string;
};

/**
 * Whether a pair marker may be shown for a row in the current event window.
 *
 * Pair artifacts are computed from the full event list, but a live/replay
 * window can stop before the partner has been revealed (e.g. the window ends
 * at row #475 while the result lands at #477). Showing the partner number and
 * the closed-pair duration then spends a future node before it exists — the
 * reader sees `#477` and `15s` on a START row whose result is not on screen.
 * The marker is shown only once BOTH halves are inside the displayed window,
 * i.e. the partner's 1-based LOG row is not beyond the window length.
 */
export function isPairLinkInWindow(
  link: TracePairLink | null | undefined,
  windowEventCount: number,
): boolean {
  if (!link) return false;
  return link.partnerIndex <= windowEventCount;
}

/**
 * Marker identity of every *paired* flow entry, by event id. The pairing
 * source is the same `createFlowEntries` that backs `buildPairDurations`, so
 * a row has a marker exactly when it has a paired duration. Both halves point
 * at each other, so the LOG and trajectory can jump to the other half.
 * Unpaired events are simply absent.
 *
 * The visible label is `T<turn>·#<partner row>`: on LOG row `#029` it reads
 * `T7·#027`, i.e. turn 7 and the exact LOG row number of its partner. The two
 * halves cross-reference instead of repeating one opaque pair identity, which
 * is the direct answer to "which event is this paired with". `pairId` (the
 * start event id) groups the two halves internally. `rows`
 * (`#027 ↔ #029`) names both halves for the tooltip and the hover card. Every
 * number comes from `stepIndex` / `endStepIndex` on the flow entry — the very
 * indices the LOG prints — never from a second lookup. `ordinal` is retained
 * as tooltip context only; it is no longer printed on the marker.
 *
 * `turnByEventId` is required and comes from `buildTraceTurnIndex`, the single
 * turn-inference source. It is passed in (rather than recomputed here) because
 * that function lives in `trajectory-model.ts`, which already imports this
 * module — keeping the turn number out of this layer's own logic avoids a
 * second inference and an import cycle. A required argument also stops a new
 * caller from silently stamping every pair `T1`. Both halves of a pair share
 * the *start* event's turn, so a marker always names the turn whose LOG
 * separator / trajectory group holds it. Replaying a shorter prefix can shift
 * the LOG row numbers and renumber the ordinals; identity and jumps still come
 * from `partnerId`.
 */
export function buildPairLinks(
  events: readonly TraceEvent[],
  turnByEventId: ReadonlyMap<string, number>,
): ReadonlyMap<string, TracePairLink> {
  const links = new Map<string, TracePairLink>();
  // Number pairs in LOG order (not timestamp order), so `#1` in a marker is
  // the first pair a reader meets in that turn.
  const closed = createFlowEntries(events)
    .filter((entry) => entry.endEvent !== null)
    .sort((left, right) => left.stepIndex - right.stepIndex);
  const ordinalByTurn = new Map<number, number>();
  for (const entry of closed) {
    const endEvent = entry.endEvent;
    if (!endEvent || entry.startEvent.id === endEvent.id) {
      continue;
    }
    const pairId = entry.startEvent.id;
    const turn = turnByEventId.get(entry.startEvent.id) ?? 1;
    const ordinal = (ordinalByTurn.get(turn) ?? 0) + 1;
    ordinalByTurn.set(turn, ordinal);
    const startIndex = entry.stepIndex + 1;
    const endIndex = (entry.endStepIndex ?? entry.stepIndex) + 1;
    // The marker names the *other* half's LOG row, so from either row the
    // reader sees exactly where to look (and where a click will jump).
    const shared = {
      pairId,
      turn,
      ordinal,
      startIndex,
      endIndex,
      rows: `${formatLogSequence(startIndex)} ↔ ${formatLogSequence(endIndex)}`,
    };
    links.set(entry.startEvent.id, {
      ...shared,
      partnerId: endEvent.id,
      role: "start",
      partnerIndex: endIndex,
      label: `T${turn}·${formatLogSequence(endIndex)}`,
    });
    links.set(endEvent.id, {
      ...shared,
      partnerId: entry.startEvent.id,
      role: "end",
      partnerIndex: startIndex,
      label: `T${turn}·${formatLogSequence(startIndex)}`,
    });
  }
  return links;
}

export function buildHarnessFlow(
  inputEvents: Array<TraceEvent | TraceEventInput>,
  platformId = "chatgpt",
) {
  return buildExecutionTopology(inputEvents.map(normalizeTraceEvent), platformId);
}

type SearchField = { path: string; value: string };

function collectSearchFields(
  value: unknown,
  path = "",
  output: SearchField[] = [],
  seen = new WeakSet<object>(),
): SearchField[] {
  if (value === null || value === undefined) {
    return output;
  }
  if (typeof value === "object") {
    if (seen.has(value)) {
      return output;
    }
    seen.add(value);
    for (const [key, child] of Object.entries(value)) {
      collectSearchFields(child, path ? `${path}.${key}` : key, output, seen);
    }
    return output;
  }
  output.push({ path, value: String(value) });
  return output;
}

function createSnippet(value: string, matchIndex: number, matchLength: number) {
  const start = Math.max(0, matchIndex - 62);
  const end = Math.min(value.length, matchIndex + matchLength + 98);
  return `${start ? "..." : ""}${value.slice(start, end)}${
    end < value.length ? "..." : ""
  }`;
}

export function searchTraceEvents(
  events: Array<TraceEvent | TraceEventInput>,
  query: string,
) {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return [];
  }

  return events.flatMap((inputEvent) => {
    const event = normalizeTraceEvent(inputEvent);
    const fields = collectSearchFields({
      locator: event.locator,
      id: event.id,
      source: event.source,
      sessionId: event.sessionId,
      eventName: event.eventName,
      nativeEventName: event.nativeEventName,
      toolName: event.toolName,
      cwd: event.cwd,
      payload: event.payload,
    });
    const match = fields.find(
      ({ path, value }) =>
        path.toLowerCase().includes(needle) ||
        value.toLowerCase().includes(needle),
    );
    if (!match) {
      return [];
    }
    const searchableValue = match.path.toLowerCase().includes(needle)
      ? `${match.path}: ${match.value}`
      : match.value;
    const matchIndex = searchableValue.toLowerCase().indexOf(needle);
    return [{
      event,
      eventId: event.id,
      sessionKey: getSessionKey(event),
      locator: event.locator,
      path: match.path,
      snippet: createSnippet(searchableValue, matchIndex, needle.length),
    }];
  });
}

export const supportedEventTypes = eventOrder;
