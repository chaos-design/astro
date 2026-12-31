/**
 * The single projection behind CAPTURED PAYLOAD.
 *
 * The docked panel in the left column and the enlarged dialog are two surfaces
 * of one reading, not two features. Both consume the `PayloadDocument` built
 * here: one atom chain (the LOG's own rows), one Agent view, one event index,
 * one payload resolver and one question binding. Neither surface re-derives
 * those pieces or keeps a second copy of the reader's view mode.
 *
 * The projection deliberately takes no clock: a streamed batch appends events
 * and the app re-folds the chain, but the per-second `now` tick that advances
 * the header duration must never rebuild a 20k-event document. The clock is a
 * separate prop on the surfaces.
 */

import type { QuestionAnswerBinding } from "@/components/question-content";
import { getAtomIdForEvent } from "@/config/atom-platforms";
import type {
  AgentView,
} from "./agent-view";
import { durationHeatClass, formatDurationMs } from "./duration-label";
import { latestTodoList, type TodoItem } from "./todo-list";

export type { TodoItem };
import {
  resolveInputPayload,
  resolveOutputPayload,
} from "./inspector-payload";
import {
  eventMeta,
  formatLogSequence,
  getEventSummary,
  type TracePairLink,
} from "./trace-model";
import { buildModelPromptSequences, type ModelPromptSequences } from "./model-prompt";
import { getTraceEventKey } from "./trace-event-kind";
import { hasPlanContent } from "./user-question-content";
import type {
  HarnessNode,
  PlatformId,
  TraceEvent,
} from "@/types/trace";

/**
 * Which half of an atom's capture a reading looks at. The payload view reads
 * `output` only (the raw JSON is its Code toggle); the parameter stays explicit
 * so the resolver never has to guess from whichever component is mounted.
 */
export type PayloadScope = "input" | "output" | "raw";

/**
 * One row of the payload rail: a LOG-standard view of one trace event of the
 * current run. The fields are exactly the ones a LOG row prints — the shared
 * `formatLogSequence` number, the atom's TYPE badge, the display key, the
 * captured time, the action word and summary, the closed-pair duration and its
 * cross-reference marker — plus the turn the event belongs to. `atomId` is the
 * harness atom the canvas / LOG / inspector also commit to.
 *
 * The type lives here rather than in a UI component so the docked panel can
 * consume the chain without importing the dialog that used to own it.
 */
export type PayloadOverlayAtom = {
  /** Owning harness atom id (`getAtomIdForEvent`), for payload resolution. */
  atomId: string;
  action: string;
  clockLabel: string;
  dateLabel: string;
  /** The event's display key (`user.question`, `tool.call`, …), as LOG prints. */
  key: string;
  durationHeat: string | null;
  durationLabel: string | null;
  eventName: string;
  /** 1-based LOG row number basis; `sequence` is its shared formatting. */
  index: number;
  /** The trace event id — the row identity and the console selection key. */
  id: string;
  pairDuration: number | null;
  pairLink: TracePairLink | null;
  /** `#001` style row number from the shared LOG formatter. */
  sequence: string;
  status: string;
  summary: string;
  timestamp: string;
  tone: string;
  /** Turn of the bound event, from `buildTraceTurnIndex` — the one source. */
  turn: number;
  type: string;
  /** The primary atom's tone, so the TYPE badge matches the canvas node. */
  typeTone: string;
};

export interface PayloadDocument {
  /** Stable identity of the run being read; a change resets local scroll state. */
  readonly key: string;
  readonly label: string;
  readonly platform: PlatformId;
  /** The LOG's own chain, built once and shared by both surfaces. */
  readonly atoms: readonly PayloadOverlayAtom[];
  readonly agentView: AgentView;
  /** Model prompt version sequences of this run, grouped by agent (#43). */
  readonly modelPrompt: ModelPromptSequences;
  /** Latest captured todos checklist, including an all-completed one. */
  readonly todos: readonly TodoItem[] | null;
  readonly eventById: ReadonlyMap<string, TraceEvent>;
  /**
   * Resolve one row's payload. The scope is explicit so the dialog can inherit
   * the inspector tab while the docked panel stays independent of it.
   */
  readonly resolvePayload: (
    atomId: string,
    eventId: string,
    scope: PayloadScope,
  ) => unknown;
  readonly variantForAtom: (
    atomId: string,
    eventId: string,
    scope: PayloadScope,
  ) => "default" | "question";
  readonly questionBinding: QuestionAnswerBinding | null;
  readonly questionEventId: string | null;
  readonly searchEvent: (eventId: string, needle: string) => boolean;
  readonly runningEventId: string;
}

/** Inputs the app already owns — the document never reaches into app state. */
export interface PayloadDocumentInput {
  key: string;
  label: string;
  platform: PlatformId;
  events: readonly TraceEvent[];
  /** Harness atoms, the bridge from a rail row to its start / end events. */
  nodes: readonly HarnessNode[];
  questionAtomIds: ReadonlySet<string>;
  questionBinding: QuestionAnswerBinding | null;
  questionEventId: string | null;
  runningEventId: string;
  searchEvent: (eventId: string, needle: string) => boolean;
  atoms: readonly PayloadOverlayAtom[];
  agentView: AgentView;
}

/**
 * Assemble the one document the docked panel and the dialog read. The atom
 * chain and Agent view are built by the LOG / Agent-view builders in the app's
 * single gated memo and passed in; this function owns the composition and the
 * row-first payload resolution that used to live inline in app.tsx.
 */
export function buildPayloadDocument(
  input: PayloadDocumentInput,
): PayloadDocument {
  const {
    key,
    label,
    platform,
    atoms,
    agentView,
    questionAtomIds,
    questionBinding,
    questionEventId,
    runningEventId,
    searchEvent,
  } = input;
  const eventById = new Map(input.events.map((event) => [event.id, event]));
  const nodeById = new Map(input.nodes.map((node) => [node.id, node]));

  const resolvePayload = (
    atomId: string,
    eventId: string,
    scope: PayloadScope,
  ): unknown => {
    const node = nodeById.get(atomId);
    if (!node) {
      return null;
    }
    const rowEvent = eventId ? eventById.get(eventId) ?? null : null;
    const boundEvent = rowEvent ?? node.data.event ?? node.data.startEvent;
    if (!boundEvent) {
      return null;
    }
    if (scope === "input") {
      if (
        questionAtomIds.has(atomId) ||
        getTraceEventKey(boundEvent) === "user.question" ||
        hasPlanContent(boundEvent.payload)
      ) {
        return boundEvent.payload;
      }
      if (boundEvent.eventName === "UserPromptSubmit") {
        return boundEvent.payload;
      }
      if (rowEvent) {
        return resolveInputPayload(boundEvent, node.data.startEvent);
      }
      return resolveInputPayload(node.data.startEvent, node.data.startEvent);
    }
    if (scope === "output") {
      return resolveOutputPayload(boundEvent, node.data.endEvent);
    }
    return boundEvent;
  };

  const variantForAtom = (
    atomId: string,
    eventId: string,
    scope: PayloadScope,
  ): "default" | "question" => {
    if (scope !== "input") {
      return "default";
    }
    const rowEvent = eventId ? eventById.get(eventId) : null;
    if (rowEvent) {
      return getTraceEventKey(rowEvent) === "user.question" ||
        hasPlanContent(rowEvent.payload)
        ? "question"
        : "default";
    }
    return questionAtomIds.has(atomId) ? "question" : "default";
  };

  return {
    key,
    label,
    platform,
    atoms,
    agentView,
    modelPrompt: buildModelPromptSequences(input.events),
    todos: latestTodoList(input.events),
    eventById,
    resolvePayload,
    variantForAtom,
    questionBinding,
    questionEventId,
    searchEvent,
    runningEventId,
  };
}

/**
 * Build the LOG-standard atom rows for the payload rail. The row vocabulary
 * (`formatLogSequence`, `getEventAction`, `formatDate`, `formatClock`) stays in
 * its single source; this is the one place that maps those rows onto the rail.
 */
export function buildPayloadAtoms(
  rows: readonly {
    event: TraceEvent;
    index: number;
    atomType: { label: string; tone: string } | null;
    pairDuration: number | null;
    pairLink: TracePairLink | null;
    turn: number;
  }[],
  platform: PlatformId,
  formatDate: (timestamp: string | number) => string,
  formatClock: (timestamp: string | number) => string,
  getEventAction: (event: TraceEvent) => string,
): PayloadOverlayAtom[] {
  return rows.map(
    ({ event, index, atomType, pairDuration, pairLink, turn }) => {
      const durationLabel =
        pairDuration === null ? null : formatDurationMs(pairDuration);
      return {
        id: event.id,
        atomId: getAtomIdForEvent(event, platform),
        index: index + 1,
        key: getTraceEventKey(event),
        eventName: event.eventName,
        status: event.status || "complete",
        sequence: formatLogSequence(index + 1),
        turn,
        timestamp: event.capturedAt,
        dateLabel: formatDate(event.capturedAt),
        clockLabel: formatClock(event.capturedAt),
        action: getEventAction(event),
        summary: getEventSummary(event),
        type: atomType?.label ?? "",
        typeTone: atomType?.tone ?? "unknown",
        tone: eventMeta[event.eventName]?.tone || "unknown",
        pairDuration,
        durationLabel,
        durationHeat:
          pairDuration === null ? null : durationHeatClass(pairDuration),
        pairLink,
      };
    },
  );
}
