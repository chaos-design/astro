import { getAtomIdForEvent } from "../config/atom-platforms.ts";
import type {
  RunTerminalReason,
  TraceEvent,
  TracePayload,
} from "../types/trace.ts";
import {
  getExceptionOutcome,
  type ExceptionKind,
  type ExceptionScope,
} from "./exception-events.ts";
import {
  buildPairArtifacts,
  eventMeta,
  formatLogSequence,
  getEventSummary,
  getEventTimestamp,
  getSubagentAttribution,
  getToolCallInputs,
  type SubagentAttribution,
  type ToolCallInputs,
  type TracePairLink,
} from "./trace-model.ts";
import { buildTraceTurnIndex } from "./trajectory-model.ts";
import {
  getTraceEventKey,
  isBlockingUserQuestionStartEvent,
  isUserQuestionEvent,
} from "./trace-event-kind.ts";
import type { QuestionDescriptor } from "./interaction-contract.ts";
import {
  mergeQuestionAnswers,
  parseUserQuestionContent,
  type UserQuestionAnswer,
  type UserQuestionContent,
} from "./user-question-content.ts";
import {
  hashEventPrefixKey,
  matchesEventPrefix,
} from "./event-prefix.ts";

/**
 * One event sequence, projected as the artifacts an Agent actually produces.
 *
 * This is a *derived* view: persisted TraceEvents stay immutable, and the
 * payload markdown / question parsing helpers remain the single source of
 * truth for how a payload is read. Nothing here decides run status, topology
 * or anomaly classification — those live in their own modules.
 */

export type AgentStepKind =
  | "thinking"
  | "reply"
  | "tool-result"
  | "question"
  | "event";

/**
 * A non-normal outcome recorded for one step, read from the single exception
 * classifier (`exception-events.ts`) — never a second list of failure event
 * names. `detail` is the host's own text (error message, stderr, recorded
 * reason) so a hover card can state *what* failed instead of only *that* it
 * failed.
 */
export interface AgentStepStatus {
  readonly status: "failed" | "terminated" | "waiting";
  readonly kind: ExceptionKind;
  readonly scope: ExceptionScope;
  readonly reason: RunTerminalReason | null;
  readonly detail: string | null;
}

/**
 * The host's own closing note on a `Stop` event. `response` is one OR chain —
 * preview first, then the full text, then the legacy assistant message — so a
 * producer that only writes one of the three still reads. Kept beside the
 * exception status, never instead of it: a failed Stop has both a failure and
 * a last thing the model said.
 */
export interface StopSummary {
  readonly mode: string | null;
  readonly response: string | null;
}

export interface AgentStepBase {
  /** Stable step id: bound to the event id, or `stream:<messageId>`. */
  readonly id: string;
  /** Rail anchor: the main event this step is bound to. */
  readonly eventId: string;
  readonly atomId: string;
  readonly sequence: string;
  readonly turn: number;
  readonly capturedAt: string;
  /** eventMeta tone — no second colour table. */
  readonly tone: string;
  /**
   * How long *this step* took, from the same paired-event spans the LOG
   * badges read: a streamed reply spans its first snapshot → final message, a
   * tool call its PreToolUse → result half, a closed question its two halves.
   * `null` when the capture has no measurable span — never a fabricated 0ms.
   */
  readonly durationMs: number | null;
  /** Non-normal outcome for this step's own event; `null` when it is normal. */
  readonly status: AgentStepStatus | null;
  /**
   * How the host closed a Stop turn and what it last said, read from the same
   * immutable payload. `null` for every other event, so the card opens a note
   * only when the host actually captured one.
   */
  readonly stop: StopSummary | null;
  /**
   * The event came from a subagent, never the main Agent. Derived once by
   * `getSubagentAttribution` so the badge and the reply grouping cannot drift.
   */
  readonly subagent: SubagentAttribution | null;
}

export interface ThinkingStep extends AgentStepBase {
  readonly kind: "thinking";
  readonly text: string;
  readonly source: "reasoning" | "snapshot";
}

export interface ReplyStep extends AgentStepBase {
  readonly kind: "reply";
  readonly text: string;
  /** Number of streamed snapshots folded into this reply. */
  readonly snapshotCount: number;
  readonly messageId: string | null;
  /** Every event this reply covers, so the rail can focus any snapshot. */
  readonly eventIds: readonly string[];
}

export interface ToolResultStep extends AgentStepBase {
  readonly kind: "tool-result";
  readonly payload: TracePayload;
  readonly eventName: string;
  readonly toolName: string | null;
  /**
   * The tool's complete invocation, structured: a captured shell command or
   * the tool name plus each short input as its own field. The card renders
   * the fields as a list rather than flattening them into `key=value` text.
   */
  readonly inputs: ToolCallInputs | null;
  /**
   * The recorded answers when this result closes a user-question tool — the
   * answer-style read the card shows instead of a JSON body. Empty for
   * every other tool.
   */
  readonly answers: readonly UserQuestionAnswer[];
  /** The paired start event's question prompts, for the answer chips. */
  readonly answerQuestions: readonly QuestionDescriptor[];
  readonly pairLink: TracePairLink | null;
}

export interface QuestionStep extends AgentStepBase {
  readonly kind: "question";
  readonly payload: TracePayload;
  /** The one parser for question prompts, plans and answers. */
  readonly parsed: UserQuestionContent;
  /**
   * The question's recorded answers: the answers its own payload carried
   * first, then the recorded answers of the paired result event (a finished
   * question's answers usually arrive with the tool's PostToolUse). Empty
   * while the question is still open.
   */
  readonly answers: readonly UserQuestionAnswer[];
}

export interface GenericStep extends AgentStepBase {
  readonly kind: "event";
  readonly eventName: string;
  readonly key: string;
  readonly summary: string;
  readonly payload: TracePayload;
  /**
   * For a tool-call event (PreToolUse / PostToolUse) the tool's complete
   * invocation, structured — a captured shell command or the name plus each
   * short input. `null` for every other event, so the generic body only opens
   * with a call line when a call actually exists, never invents one from an
   * event name.
   */
  readonly inputs: ToolCallInputs | null;
  /** The captured tool name when this is a tool event; `null` otherwise. */
  readonly toolName: string | null;
}

export type AgentStep =
  | ThinkingStep
  | ReplyStep
  | ToolResultStep
  | QuestionStep
  | GenericStep;

export interface AgentViewDiagnostic {
  readonly id: string;
  readonly eventId: string;
  readonly messageId: string | null;
  readonly reason: "prefix-break";
  readonly message: string;
}

export interface AgentView {
  readonly steps: readonly AgentStep[];
  readonly stats: {
    readonly thinking: number;
    readonly replies: number;
    readonly questions: number;
    readonly snapshotsMerged: number;
    /** Distinct turns the run spans, from the one turn index. */
    readonly turns: number;
    /** Total captured events folded into this view. */
    readonly events: number;
  };
  readonly diagnostics: readonly AgentViewDiagnostic[];
}

/** Legacy snapshots are ms apart; beyond this they are different replies. */
const LEGACY_SNAPSHOT_GAP_MS = 10 * 60 * 1000;

const TOOL_RESULT_EVENTS = new Set(["PostToolUse", "PostToolUseFailure"]);

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function replyText(event: TraceEvent): string {
  const payload = event.payload ?? {};
  return (
    stringValue(payload.message) ||
    stringValue(payload.text) ||
    stringValue(payload.content) ||
    stringValue(payload.payload?.message) ||
    // A `Stop`-ended run (WorkBuddy's ChatGPT-style capture) delivers the
    // assistant's final reply on `last_assistant_message`; reading it here is
    // what lets that Stop project as a reply instead of a bare tool-result.
    stringValue(payload.last_assistant_message) ||
    ""
  );
}

/**
 * The Stop event's own closing fields. One OR chain for the response — a
 * preview is preferred when present, then the full text, then the long-lived
 * `last_assistant_message` spelling — so every producer reads with the same
 * rule and an empty string never shadows a later non-empty one. `mode` comes
 * straight from the host and is shown as recorded, never translated into a
 * status word.
 */
function readStopSummary(event: TraceEvent): StopSummary | null {
  if (event.eventName !== "Stop") {
    return null;
  }
  const payload = event.payload ?? {};
  const mode = stringValue(payload.mode).trim();
  const response = (
    stringValue(payload.responsePreview) ||
    stringValue(payload.responseText) ||
    stringValue(payload.last_assistant_message)
  ).trim();
  if (!mode && !response) {
    return null;
  }
  return { mode: mode || null, response: response || null };
}

function messageIdOf(event: TraceEvent): string | null {
  const payload = event.payload ?? {};
  const value = payload.messageId ?? payload.messageID;
  const id = typeof value === "string" ? value.trim() : "";
  // Some producers write "default" when the host omits an id. Treat it as no
  // id so snapshots and the final message take the same legacy merge path
  // instead of becoming two separate replies.
  return id && id !== "default" ? id : null;
}

function isStreamSnapshot(event: TraceEvent): boolean {
  return (event.payload ?? {}).streamed === true;
}

/**
 * Pi subagents are written under the parent session with their own origin in
 * the event envelope. Two processes can reuse a short message id, so the
 * origin must scope a reply group: otherwise a child's reply is folded into
 * the main agent's and one of them disappears.
 */
function replyScopeKey(event: TraceEvent): string {
  const origin = getSubagentAttribution(event)?.origin ?? "";
  return `${event.sessionId}\u0000${origin}\u0000`;
}

interface Placement {
  readonly index: number;
  readonly step: AgentStep;
}

/**
 * `base()` used to allocate a fresh status / attribution / sequence object for
 * every event on every batch. Events are immutable and their LOG index and
 * paired span only change when the trace actually gains a partner, so a cached
 * entry validated against those two values is safe to reuse across rebuilds.
 */
type CachedBase = {
  platformId: string;
  index: number;
  turn: number;
  durationMs: number | null;
  base: AgentStepBase;
};
const baseCache = new WeakMap<TraceEvent, CachedBase>();

/**
 * Reply text and prefix hashes are tied to immutable events, so they survive
 * the array replacement that happens on every streamed batch.
 */
const replyTextCache = new WeakMap<TraceEvent, string>();
const agentEventHashCache = new WeakMap<TraceEvent, number>();
// Unlike the flow fold, the Agent view caches whole step objects, so one
// rewritten payload must never slip through a sampled check. Verify every
// folded position; the hashes are cached per immutable event, making this a
// cheap WeakMap scan compared with re-projecting the prefix.
const AGENT_VIEW_CHECKPOINTS = Number.POSITIVE_INFINITY;

function agentEventHash(event: TraceEvent): number {
  const cached = agentEventHashCache.get(event);
  if (cached !== undefined) {
    return cached;
  }
  // The payload is part of the identity: a rewritten status, answer or reply
  // prefix must invalidate the cached prefix even when ids and times match.
  const key = `${event.sessionId ?? ""}\u0000${event.source ?? ""}\u0000${event.id}\u0000${event.capturedAt}\u0000${event.eventName}\u0000${event.toolUseId ?? ""}\u0000${event.parentId ?? ""}\u0000${event.turnId ?? ""}\u0000${event.status ?? ""}\u0000${JSON.stringify(event.payload ?? {})}`;
  const hash = hashEventPrefixKey(key);
  agentEventHashCache.set(event, hash);
  return hash;
}

type SliceProjection = {
  placements: Placement[];
  diagnostics: AgentViewDiagnostic[];
  snapshotsMerged: number;
  consumedIds: Set<string>;
  replyGroupKeys: Set<string>;
  stopReplyOrigins: Set<string>;
  hasNoIdAgentMessage: boolean;
};

/**
 * Project one slice of an event array. The full build starts at 0; a streamed
 * append starts at the cached prefix length. Cross-boundary state (pairs,
 * reply groups, turn numbering) is validated by the caller before an append
 * is allowed, so a slice can reuse the prefix's steps without rewriting them.
 */
function projectSlice(
  events: readonly TraceEvent[],
  from: number,
  platformId: string,
  indexById: ReadonlyMap<string, number>,
  turnByEventId: ReadonlyMap<string, number>,
  pairDurations: ReadonlyMap<string, number>,
  pairLinks: ReadonlyMap<string, TracePairLink>,
  consumed: Set<string>,
  agentMessageOrigins: ReadonlySet<string>,
): SliceProjection {
  const replyTextOf = (event: TraceEvent): string => {
    const cached = replyTextCache.get(event);
    if (cached !== undefined) {
      return cached;
    }
    const text = replyText(event);
    replyTextCache.set(event, text);
    return text;
  };

  // One pass buckets AgentMessages by (session, subagent origin, messageId).
  // A per-event `events.filter` here was O(n²) on long streaming runs.
  const replyGroups = new Map<string, TraceEvent[]>();
  for (let index = from; index < events.length; index += 1) {
    const event = events[index];
    if (event.eventName !== "AgentMessage") {
      continue;
    }
    const messageId = messageIdOf(event);
    if (!messageId) {
      continue;
    }
    const key = `${replyScopeKey(event)}${messageId}`;
    const group = replyGroups.get(key);
    if (group) {
      group.push(event);
    } else {
      replyGroups.set(key, [event]);
    }
  }

  const placement: Placement[] = [];
  const diagnostics: AgentViewDiagnostic[] = [];
  const replyGroupKeys = new Set(replyGroups.keys());
  const stopReplyOrigins = new Set<string>();
  let hasNoIdAgentMessage = false;
  let snapshotsMerged = 0;

  /** The host's own explanation of an abnormal step, trimmed to one string. */
  const stepDetail = (event: TraceEvent): string | null => {
    const payload = event.payload ?? {};
    const response =
      payload.tool_response && typeof payload.tool_response === "object"
        ? (payload.tool_response as Record<string, unknown>)
        : {};
    const candidates = [
      payload.error_message,
      payload.error,
      payload.status_detail,
      payload.detail,
      response.error,
      response.stderr,
      // A recorded reason is only a detail when it is free text, not a code
      // the classifier already turned into a status.
      typeof payload.reason === "string" && /\s/.test(payload.reason)
        ? payload.reason
        : "",
    ];
    for (const candidate of candidates) {
      if (typeof candidate === "string" && candidate.trim()) {
        return candidate.trim();
      }
    }
    return null;
  };

  const stepStatus = (event: TraceEvent): AgentStepStatus | null => {
    const outcome = getExceptionOutcome(event);
    if (!outcome) {
      return null;
    }
    return {
      status: outcome.status,
      kind: outcome.kind,
      scope: outcome.scope,
      reason: outcome.reason,
      detail: stepDetail(event),
    };
  };

  const base = (event: TraceEvent): AgentStepBase => {
    const index = indexById.get(event.id) ?? 0;
    // Turn numbering is derived from the *whole* array: a batch that starts
    // carrying turn identities flips `buildTraceTurnIndex` from its structural
    // fallback to authoritative numbering, renumbering events whose index and
    // paired span did not change. Keep it in the validation key so a cached
    // step can never show the previous index's turn.
    const turn = turnByEventId.get(event.id) ?? 1;
    const durationMs = pairDurations.get(event.id) ?? null;
    const cached = baseCache.get(event);
    if (
      cached &&
      cached.platformId === platformId &&
      cached.index === index &&
      cached.turn === turn &&
      cached.durationMs === durationMs
    ) {
      return cached.base;
    }
    const value: AgentStepBase = {
      id: `event:${event.id}`,
      eventId: event.id,
      atomId: getAtomIdForEvent(event, platformId),
      sequence: formatLogSequence(index + 1),
      turn,
      capturedAt: event.capturedAt,
      tone: eventMeta[event.eventName]?.tone ?? "unknown",
      // The same paired span the LOG badge and the rail tooltip read: keys
      // cover both halves of a closed pair, so a start event and its result
      // report one duration.
      durationMs,
      status: stepStatus(event),
      stop: readStopSummary(event),
      subagent: getSubagentAttribution(event),
    };
    baseCache.set(event, { platformId, index, turn, durationMs, base: value });
    return value;
  };

  const singleReply = (event: TraceEvent, messageId: string | null): ReplyStep => ({
    ...base(event),
    id: messageId ? `stream:${messageId}:${event.id}` : `event:${event.id}`,
    kind: "reply",
    text: replyTextOf(event),
    snapshotCount: 0,
    messageId,
    eventIds: [event.id],
  });

  const addReplyGroup = (
    group: readonly TraceEvent[],
    messageId: string | null,
  ) => {
    if (!group.length) {
      return;
    }
    const ordered = [...group].sort(
      (left, right) =>
        getEventTimestamp(left) - getEventTimestamp(right) ||
        (indexById.get(left.id) ?? 0) - (indexById.get(right.id) ?? 0),
    );
    const breakIds = new Set<string>();
    for (let position = 1; position < ordered.length; position += 1) {
      const event = ordered[position];
      if (!replyTextOf(event).startsWith(replyTextOf(ordered[position - 1]))) {
        breakIds.add(event.id);
      }
    }
    if (breakIds.size > 0) {
      // Never silently drop a snapshot whose prefix does not line up: record
      // the mismatch and keep every event as its own reply step.
      for (const event of ordered) {
        const breakHere = breakIds.has(event.id);
        if (breakHere) {
          diagnostics.push({
            id: `prefix-break:${event.id}`,
            eventId: event.id,
            messageId,
            reason: "prefix-break",
            message: messageId
              ? `消息 ${messageId} 的流式前缀不连续，已保留为独立回复`
              : "流式前缀不连续，已保留为独立回复",
          });
        }
        placement.push({
          index: indexById.get(event.id) ?? 0,
          step: singleReply(event, messageId),
        });
      }
      return;
    }
    let final: TraceEvent | undefined;
    for (let position = ordered.length - 1; position >= 0; position -= 1) {
      if (!isStreamSnapshot(ordered[position])) {
        final = ordered[position];
        break;
      }
    }
    const anchor = final ?? ordered[ordered.length - 1];
    const streamed = ordered.filter(isStreamSnapshot);
    snapshotsMerged += streamed.length;
    // The badge sequence and the rail anchor must name the same event. Pick
    // the earliest event by *LOG position* (not timestamp), so the card always
    // points at the first line of the reply it represents.
    let firstIndex = Infinity;
    let firstEvent = ordered[0];
    for (const event of ordered) {
      const index = indexById.get(event.id) ?? 0;
      if (index < firstIndex) {
        firstIndex = index;
        firstEvent = event;
      }
    }
    const span =
      getEventTimestamp(final ?? anchor) - getEventTimestamp(firstEvent);
    placement.push({
      index: firstIndex,
      step: {
        ...base(anchor),
        eventId: firstEvent.id,
        sequence: formatLogSequence(firstIndex + 1),
        // A streamed reply's own execution time: first snapshot → final
        // message. A single (unstreamed) message keeps the paired span (or
        // null), never a fabricated zero.
        durationMs:
          span > 0 ? span : pairDurations.get(anchor.id) ?? null,
        // Two subagent origins can reuse one short message id. Their groups
        // are separate steps, so the id must name the group's own anchor too —
        // otherwise React sees duplicate keys and stepRefs overwrite each
        // other, pointing locate/scroll at the wrong card.
        id: messageId ? `stream:${messageId}:${anchor.id}` : `event:${anchor.id}`,
        kind: "reply",
        text: replyTextOf(final ?? anchor),
        snapshotCount: streamed.length,
        messageId,
        eventIds: ordered.map((event) => event.id),
      },
    });
  };

  for (let index = from; index < events.length; index += 1) {
    const event = events[index];
    if (consumed.has(event.id)) {
      continue;
    }
    if (event.eventName === "Reasoning") {
      placement.push({
        index,
        step: {
          ...base(event),
          kind: "thinking",
          text: getEventSummary(event),
          source: "reasoning",
        },
      });
      continue;
    }
    if (event.eventName === "AgentMessage") {
      const messageId = messageIdOf(event);
      if (messageId) {
        const group = replyGroups.get(`${replyScopeKey(event)}${messageId}`) ?? [
          event,
        ];
        group.forEach((member) => consumed.add(member.id));
        addReplyGroup(group, messageId);
      } else {
        // Fallback for captures written before messageId existed: only a
        // time-adjacent `startsWith` chain is one reply. Anything else stays
        // its own step rather than risking a wrong merge across messages.
        hasNoIdAgentMessage = true;
        const group = [event];
        consumed.add(event.id);
        let last = event;
        for (const candidate of events.slice(index + 1)) {
          if (consumed.has(candidate.id) || candidate.eventName !== "AgentMessage") {
            continue;
          }
          if (messageIdOf(candidate)) {
            break;
          }
          const next = replyTextOf(candidate);
          if (
            replyScopeKey(candidate) !== replyScopeKey(last) ||
            !next.startsWith(replyTextOf(last)) ||
            getEventTimestamp(candidate) - getEventTimestamp(last) >
              LEGACY_SNAPSHOT_GAP_MS
          ) {
            break;
          }
          group.push(candidate);
          consumed.add(candidate.id);
          last = candidate;
        }
        addReplyGroup(group, null);
      }
      continue;
    }
    if (isBlockingUserQuestionStartEvent(event)) {
      const parsed = parseUserQuestionContent(event.payload);
      // A finished question's recorded answers usually arrive with the
      // paired result event (the recorder's PostToolUse), not the start.
      // Project both halves through the one join so the card can highlight
      // the answer no matter which event the host wrote it on.
      const startLink = pairLinks.get(event.id);
      const startPartner = startLink?.partnerId
        ? indexById.get(startLink.partnerId)
        : undefined;
      const recorded =
        startPartner === undefined
          ? []
          : parseUserQuestionContent(events[startPartner].payload ?? {}).answers;
      placement.push({
        index,
        step: {
          ...base(event),
          kind: "question",
          payload: event.payload ?? {},
          parsed,
          answers: mergeQuestionAnswers(parsed.answers, recorded),
        },
      });
      continue;
    }
    if (event.eventName === "Stop" || TOOL_RESULT_EVENTS.has(event.eventName)) {
      const pairLink = pairLinks.get(event.id) ?? null;
      const partnerIndex = pairLink?.partnerId
        ? indexById.get(pairLink.partnerId)
        : undefined;
      const startEvent =
        partnerIndex === undefined ? null : events[partnerIndex];
      // A `Stop` that ends a run publishes no `AgentMessage`; when this origin
      // emitted none, its `last_assistant_message` is the assistant's final
      // reply, so project it as a `reply` step (not a tool-result) and the
      // 回复 counter reflects it. An origin that did emit AgentMessages keeps
      // the dedicated reply-group path above, and a bare Stop with no final
      // text stays a tool-result.
      if (
        event.eventName === "Stop" &&
        !agentMessageOrigins.has(replyScopeKey(event)) &&
        replyText(event).trim()
      ) {
        placement.push({ index, step: singleReply(event, null) });
        stopReplyOrigins.add(replyScopeKey(event));
        continue;
      }
      // A result that closes a user-question tool carries the recorded
      // answers; the option sets that build its answer chips sit on the
      // paired start event. Only question tools get the projection — the
      // single classifier keeps every other tool's payload out of the
      // extractor on each batch.
      const startParsed =
        startEvent && isUserQuestionEvent(startEvent)
          ? parseUserQuestionContent(startEvent.payload ?? {})
          : null;
      const ownAnswers = isUserQuestionEvent(event)
        ? parseUserQuestionContent(event.payload ?? {}).answers
        : [];
      // The host can write the answers on either half of the pair — a decision
      // hook injects them into the start's tool_input, a captured run records
      // them on the result. Join both through the one rule so the result card
      // highlights the selection no matter which event carried it.
      const answers = mergeQuestionAnswers(startParsed?.answers ?? [], ownAnswers);
      const answerQuestions =
        startParsed?.prompts.map((prompt) => ({
          question: prompt.question,
          options: prompt.options,
        })) ?? [];
      placement.push({
        index,
        step: {
          ...base(event),
          kind: "tool-result",
          payload: event.payload ?? {},
          eventName: event.eventName,
          toolName: event.toolName || stringValue(event.payload?.tool_name),
          inputs: getToolCallInputs(event, startEvent),
          answers,
          answerQuestions,
          durationMs: pairDurations.get(event.id) ?? null,
          pairLink,
        },
      });
      continue;
    }
    placement.push({
      index,
      step: {
        ...base(event),
        kind: "event",
        eventName: event.eventName,
        key: getTraceEventKey(event),
        summary: getEventSummary(event),
        payload: event.payload ?? {},
        // A tool-call event (PreToolUse) opens with its structured invocation
        // — the captured shell command, else the tool name plus its short
        // inputs — instead of burying the call inside the related-fields dump.
        // Non-tool events resolve to null and keep the plain body.
        inputs: getToolCallInputs(event),
        toolName: event.toolName || stringValue(event.payload?.tool_name) || null,
      },
    });
  }

  placement.sort((left, right) => left.index - right.index);
  return {
    placements: placement,
    diagnostics,
    snapshotsMerged,
    consumedIds: consumed,
    replyGroupKeys,
    stopReplyOrigins,
    hasNoIdAgentMessage,
  };
}

type AgentViewSlot = {
  platformId: string;
  count: number;
  hashes: number[];
  view: AgentView;
  indexById: Map<string, number>;
  turnByEventId: ReadonlyMap<string, number>;
  pairDurations: ReadonlyMap<string, number>;
  pairLinks: ReadonlyMap<string, TracePairLink>;
  consumedIds: Set<string>;
  replyGroupKeys: Set<string>;
  stopReplyOrigins: Set<string>;
  agentMessageOrigins: Set<string>;
  turnValues: Set<number>;
  hasNoIdAgentMessage: boolean;
};

const AGENT_VIEW_SLOT_LIMIT = 4;
const agentViewSlots: AgentViewSlot[] = [];
const agentViewExactCache = new WeakMap<
  object,
  { count: number; view: AgentView }
>();

function stepCounts(steps: readonly AgentStep[]) {
  let thinking = 0;
  let replies = 0;
  let questions = 0;
  for (const step of steps) {
    if (step.kind === "thinking") {
      thinking += 1;
    } else if (step.kind === "reply") {
      replies += 1;
    } else if (step.kind === "question") {
      questions += 1;
    }
  }
  return { thinking, replies, questions };
}

function assembleView(
  steps: AgentStep[],
  diagnostics: AgentViewDiagnostic[],
  counts: ReturnType<typeof stepCounts>,
  snapshotsMerged: number,
  turnValues: ReadonlySet<number>,
  events: number,
): AgentView {
  return {
    steps,
    stats: {
      ...counts,
      snapshotsMerged,
      turns: turnValues.size,
      events,
    },
    diagnostics,
  };
}

function rememberAgentViewSlot(slot: AgentViewSlot) {
  const existing = agentViewSlots.indexOf(slot);
  if (existing >= 0) {
    agentViewSlots.splice(existing, 1);
  }
  agentViewSlots.push(slot);
  if (agentViewSlots.length > AGENT_VIEW_SLOT_LIMIT) {
    agentViewSlots.shift();
  }
}

function buildFullAgentView(
  events: readonly TraceEvent[],
  platformId: string,
): AgentView {
  const turnByEventId = buildTraceTurnIndex(events);
  // One flow walk produces both the per-step span and the pair marker; the
  // separate helpers would rebuild the same flow twice per batch.
  const { durations, links } = buildPairArtifacts(events, turnByEventId);
  const indexById = new Map<string, number>();
  events.forEach((event, index) => indexById.set(event.id, index));
  const origins = new Set<string>();
  for (const event of events) {
    if (event.eventName === "AgentMessage") {
      origins.add(replyScopeKey(event));
    }
  }
  const slice = projectSlice(
    events,
    0,
    platformId,
    indexById,
    turnByEventId,
    durations,
    links,
    new Set(),
    origins,
  );
  const turnValues = new Set<number>();
  for (const event of events) {
    turnValues.add(turnByEventId.get(event.id) ?? 1);
  }
  const view = assembleView(
    slice.placements.map((entry) => entry.step),
    slice.diagnostics,
    stepCounts(slice.placements.map((entry) => entry.step)),
    slice.snapshotsMerged,
    turnValues,
    events.length,
  );
  const slot: AgentViewSlot = {
    platformId,
    count: events.length,
    hashes: events.map(agentEventHash),
    view,
    indexById,
    turnByEventId,
    pairDurations: durations,
    pairLinks: links,
    consumedIds: slice.consumedIds,
    replyGroupKeys: slice.replyGroupKeys,
    stopReplyOrigins: slice.stopReplyOrigins,
    agentMessageOrigins: origins,
    turnValues,
    hasNoIdAgentMessage: slice.hasNoIdAgentMessage,
  };
  rememberAgentViewSlot(slot);
  agentViewExactCache.set(events, { count: events.length, view });
  return view;
}

/**
 * An append can reuse the prefix only when nothing crossing the boundary can
 * rewrite an already-emitted step: a pair closing on an older start, a reply
 * group growing across the cut, a no-id snapshot chain continuing, a later
 * AgentMessage changing an earlier Stop from reply to tool-result, or a turn
 * index that no longer agrees for the prefix.
 */
function canAppendAgentView(
  slot: AgentViewSlot,
  events: readonly TraceEvent[],
  from: number,
  turnByEventId: ReadonlyMap<string, number>,
  pairLinks: ReadonlyMap<string, TracePairLink>,
): boolean {
  // A true append never renumbers the prefix; a history rewrite changes ids,
  // timestamps or payloads and is rejected by the content guard above. Sample
  // the turn map as a cheap second guard for the authoritative-path flip.
  const spacing = Math.max(1, Math.ceil(from / 16));
  for (let index = 0; index < from; index += spacing) {
    const event = events[index];
    if (turnByEventId.get(event.id) !== slot.turnByEventId.get(event.id)) {
      return false;
    }
  }
  if (from > 0) {
    const last = events[from - 1];
    if (turnByEventId.get(last.id) !== slot.turnByEventId.get(last.id)) {
      return false;
    }
  }
  for (let index = from; index < events.length; index += 1) {
    const event = events[index];
    const link = pairLinks.get(event.id);
    if (link && link.startIndex - 1 < from) {
      return false;
    }
    if (event.eventName !== "AgentMessage") {
      continue;
    }
    const origin = replyScopeKey(event);
    const messageId = messageIdOf(event);
    if (!messageId && slot.hasNoIdAgentMessage) {
      return false;
    }
    if (messageId && slot.replyGroupKeys.has(`${origin}${messageId}`)) {
      return false;
    }
    if (slot.stopReplyOrigins.has(origin)) {
      return false;
    }
  }
  return true;
}

function buildAppendedAgentView(
  slot: AgentViewSlot,
  events: readonly TraceEvent[],
  platformId: string,
  turnByEventId: ReadonlyMap<string, number>,
  durations: ReadonlyMap<string, number>,
  links: ReadonlyMap<string, TracePairLink>,
): AgentView {
  const from = slot.count;
  const indexById = new Map<string, number>();
  const origins = new Set(slot.agentMessageOrigins);
  const turnValues = new Set(slot.turnValues);
  for (let index = from; index < events.length; index += 1) {
    const event = events[index];
    indexById.set(event.id, index);
    if (event.eventName === "AgentMessage") {
      origins.add(replyScopeKey(event));
    }
    turnValues.add(turnByEventId.get(event.id) ?? 1);
  }
  const slice = projectSlice(
    events,
    from,
    platformId,
    indexById,
    turnByEventId,
    durations,
    links,
    new Set(slot.consumedIds),
    origins,
  );
  const appendedSteps = slice.placements.map((entry) => entry.step);
  const steps = slot.view.steps.concat(appendedSteps);
  const counts = stepCounts(appendedSteps);
  const view = assembleView(
    steps,
    slot.view.diagnostics.concat(slice.diagnostics),
    {
      thinking: slot.view.stats.thinking + counts.thinking,
      replies: slot.view.stats.replies + counts.replies,
      questions: slot.view.stats.questions + counts.questions,
    },
    slot.view.stats.snapshotsMerged + slice.snapshotsMerged,
    turnValues,
    events.length,
  );
  const hashes = slot.hashes.slice();
  for (let index = from; index < events.length; index += 1) {
    hashes[index] = agentEventHash(events[index]);
  }
  const next: AgentViewSlot = {
    ...slot,
    count: events.length,
    hashes,
    view,
    indexById,
    turnByEventId,
    pairDurations: durations,
    pairLinks: links,
    consumedIds: slice.consumedIds,
    replyGroupKeys: new Set([...slot.replyGroupKeys, ...slice.replyGroupKeys]),
    stopReplyOrigins: new Set([
      ...slot.stopReplyOrigins,
      ...slice.stopReplyOrigins,
    ]),
    agentMessageOrigins: origins,
    turnValues,
    hasNoIdAgentMessage:
      slot.hasNoIdAgentMessage || slice.hasNoIdAgentMessage,
  };
  rememberAgentViewSlot(next);
  agentViewExactCache.set(events, { count: events.length, view });
  return view;
}

/**
 * Project a run into thinking / reply / tool-result / question / event steps.
 *
 * The full build is O(n); a streamed append normally projects only the new
 * tail and concatenates it onto the cached steps. The prefix guard is content
 * based (ids, times, turn field and payload), so a rewritten history or a
 * replay window with the same ids falls back to a full rebuild instead of
 * serving a stale view.
 */
export function buildAgentView(
  events: readonly TraceEvent[],
  platformId = "chatgpt",
): AgentView {
  const exact = agentViewExactCache.get(events);
  if (exact && exact.count === events.length) {
    return exact.view;
  }
  const turnByEventId = buildTraceTurnIndex(events);
  const { durations, links } = buildPairArtifacts(events, turnByEventId);
  const slot = agentViewSlots.find(
    (candidate) =>
      candidate.platformId === platformId &&
      matchesEventPrefix(
        candidate.hashes,
        events,
        candidate.count,
        agentEventHash,
        AGENT_VIEW_CHECKPOINTS,
      ),
  );
  if (
    slot &&
    canAppendAgentView(slot, events, slot.count, turnByEventId, links)
  ) {
    return buildAppendedAgentView(
      slot,
      events,
      platformId,
      turnByEventId,
      durations,
      links,
    );
  }
  return buildFullAgentView(events, platformId);
}
