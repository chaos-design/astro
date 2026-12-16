import type { AtomicFlowEvent, AtomicPhase } from "../vendor/atomic-flow/browser.ts";
import type { HarnessNode, TraceEvent } from "../types/trace.ts";
import {
  buildPairDurations,
  buildPairLinks,
  type TracePairLink,
} from "./trace-model.ts";
import {
  hashEventPrefixKey,
  matchesEventPrefix,
} from "./event-prefix.ts";

const RUN_CONTEXT_KEYS = new Set([
  "session.resume",
  "stage.start",
  "prompt.input",
  "run",
  "agent.select",
  "memory.recall",
]);

export type TrajectoryAtom = {
  atomId: string;
  count: number;
  duration: number;
  event: TraceEvent;
  id: string;
  key: string;
  kind: string;
  label: string;
  /**
   * The span of the *paired* event this atom stands for (e.g. a `PreToolUse`
   * closing on its `PostToolUse`), `null` when the event is not part of a
   * closed pair. Sourced from `buildPairDurations`, the single pairing truth.
   */
  pairDuration: number | null;
  /**
   * The marker for the closed pair this atom belongs to, `null` when the event
   * has no partner. Sourced from `buildPairLinks`; both halves carry the same
   * `pairId` so the LOG and trajectory can mark the rows as one unit and jump
   * between them.
   */
  pairLink: TracePairLink | null;
  occurredAt: string;
  sequence: number;
  status: "complete" | "failed" | "idle" | "running" | "waiting";
  summary: string;
  tone: string;
  turn: number;
};

export type TrajectoryTurn = {
  atoms: TrajectoryAtom[];
  duration: number;
  event: TraceEvent;
  occurredAt: string;
  /**
   * Number of closed pairs whose start event belongs to this turn. One tool
   * call projects into several atoms, so the atom count is not the pair count.
   */
  pairCount: number;
  /**
   * Sum of the closed-pair spans in this turn (unpaired events excluded).
   * Each pair contributes once, however many atoms it projects into.
   */
  totalPairDuration: number;
  status: TrajectoryAtom["status"];
  summary: string;
  turn: number;
};

export type TrajectoryModel = {
  context: TrajectoryAtom[];
  turns: TrajectoryTurn[];
};

export type TrajectorySegmentPosition = {
  left: number;
  width: number;
};

/**
 * The trajectory list, newest first. RUN TRAJECTORY mirrors RUN HISTORY: the
 * turn and atom that are executing right now are the first rows, so following
 * a live run never means scrolling past its own start, and an older turn can
 * simply be collapsed out of the way.
 */
export type TrajectoryDisplay = {
  /** The run preamble, newest first; it renders after every turn. */
  context: TrajectoryAtom[];
  turns: TrajectoryTurn[];
};

/**
 * Reverse the model for display. The model itself stays chronological —
 * selection lookups, the "latest atom" test, and the lane timeline all depend
 * on that order — only the rendered list flips.
 */
export function orderTrajectoryNewestFirst(
  model: TrajectoryModel,
): TrajectoryDisplay {
  return {
    context: [...model.context].reverse(),
    turns: [...model.turns].reverse().map((turn) => ({
      ...turn,
      atoms: [...turn.atoms].reverse(),
    })),
  };
}

type MutableTrajectoryAtom = TrajectoryAtom & {
  lastOccurredAt: string;
};

export function getTrajectorySegmentPosition(
  index: number,
  itemCount: number,
): TrajectorySegmentPosition {
  const slotCount = Math.max(1, itemCount);
  const slot = Math.max(0, Math.min(index, slotCount - 1));
  return {
    left: (slot / slotCount) * 100,
    width: (1 / slotCount) * 100,
  };
}

/**
 * One drawable slot on the lane overview. A long run can produce thousands of
 * flow nodes; rendering one segment per node mounts thousands of DOM elements
 * and turns every selection into a multi-hundred-millisecond paint. Slots
 * aggregate consecutive nodes of the same lane so the map stays a *timeline*
 * (a bounded number of marks) and remains clickable.
 */
export type TrajectoryMapSlot = {
  key: string;
  lane: number;
  /** First and last global node index this slot stands for. */
  start: number;
  end: number;
  count: number;
  status: "active" | "complete" | "failed" | "idle";
  tone: string;
};

type MapSlotNode = {
  id: string;
  data: {
    index: number;
    meta: { lane: number; tone: string };
    status: string;
  };
};

const MAP_SLOT_STATUS_PRIORITY: Record<TrajectoryMapSlot["status"], number> = {
  failed: 4,
  active: 3,
  idle: 2,
  complete: 1,
};

function normalizeSlotStatus(status: string): TrajectoryMapSlot["status"] {
  if (status === "failed") {
    return "failed";
  }
  // A run blocked on the user is still executing: a waiting User Question atom
  // must light up in the lane overview instead of reading as idle. This matches
  // `isLiveRunStatus`, so the trajectory, RUN HISTORY and the Live button agree
  // on what "running now" means.
  if (status === "active" || status === "running" || status === "waiting") {
    return "active";
  }
  if (status === "complete" || status === "completed") {
    return "complete";
  }
  return "idle";
}

/**
 * Bucket the lane overview down to at most `maxSlotsPerLane` marks per lane.
 * The bucket is derived from the lane's own node count, so a lane with a few
 * nodes keeps one slot each while a 10k-node lane collapses into a readable
 * sequence of ranges. Status and tone come from the bucket's most severe node
 * (failed > running/waiting > complete > idle), which keeps hot spots visible.
 */
export function buildTrajectoryMapSlots(
  nodes: readonly MapSlotNode[],
  maxSlotsPerLane = 96,
): TrajectoryMapSlot[] {
  const laneBuckets = new Map<number, MapSlotNode[]>();
  nodes.forEach((node) => {
    const lane = node.data.meta.lane;
    const bucket = laneBuckets.get(lane);
    if (bucket) {
      bucket.push(node);
    } else {
      laneBuckets.set(lane, [node]);
    }
  });

  const limit = Math.max(1, Math.floor(maxSlotsPerLane));
  const slots: TrajectoryMapSlot[] = [];
  for (const [lane, laneNodes] of laneBuckets) {
    const size = Math.ceil(laneNodes.length / limit);
    for (let start = 0; start < laneNodes.length; start += size) {
      const chunk = laneNodes.slice(start, start + size);
      const first = chunk[0];
      const last = chunk[chunk.length - 1];
      let status: TrajectoryMapSlot["status"] = "complete";
      let tone = last.data.meta.tone;
      for (const node of chunk) {
        const nodeStatus = normalizeSlotStatus(node.data.status);
        if (
          MAP_SLOT_STATUS_PRIORITY[nodeStatus] >
          MAP_SLOT_STATUS_PRIORITY[status]
        ) {
          status = nodeStatus;
          tone = node.data.meta.tone;
        }
      }
      slots.push({
        count: chunk.length,
        end: last.data.index,
        key: `${lane}:${first.data.index}-${last.data.index}`,
        lane,
        start: first.data.index,
        status,
        tone,
      });
    }
  }
  return slots;
}

/**
 * A numeric turn identity, or `null` for an opaque one.
 *
 * Numbered sources print the number themselves (DeepSeek Harness writes its
 * `data.turn` as `"5"` on the envelope and as `5` in the payload), so the two
 * spellings have to normalize to one identity — otherwise they read as two
 * different turns and the LOG splits one loop into two groups.
 */
function numericTurn(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

/**
 * The turn a source reports for an event, or `null` when it names no turn.
 *
 * Some sources carry a stable native turn identity — DeepSeek Harness sets
 * `event.turnId` (its `data.turn`) on every event inside one loop, and a few
 * adapters surface a numeric `payload.turn` / `payload.iteration`. When a
 * batch has *any* of that, the source is authoritative and we must group by
 * it: mixing it with a separate prompt/loop counter is exactly what made the
 * LOG pane fragment a single turn into many near-empty separators.
 */
function turnKeyFor(event: TraceEvent): string | number | null {
  const native = numericTurn(event.turnId);
  if (native !== null) {
    return native;
  }
  if (event.turnId) {
    return event.turnId;
  }
  return numericTurn(event.payload?.turn ?? event.payload?.iteration);
}

/** Whether this event names a source turn rather than needing inference. */
export function hasTurnIdentity(event: TraceEvent): boolean {
  return turnKeyFor(event) !== null;
}

type TurnIndexFoldSlot = {
  count: number;
  hashes: number[];
  /** Authoritative sources read turn ids; hook sources infer from structure. */
  authoritative: boolean;
  turnByEventId: Map<string, number>;
  // Authoritative fold state.
  numberByTurnKey: Map<string | number, number>;
  usedTurnNumbers: Set<number>;
  nextOrdinal: number;
  highestTurn: number;
  /** Events before the first named turn, assigned once that turn appears. */
  pendingTurnIds: string[];
  currentTurn: number;
  // Structural fold state.
  hasSeenPrompt: boolean;
  loopClosed: boolean;
};

const TURN_FOLD_SLOT_LIMIT = 4;
// Turn numbering is order-sensitive: one rewritten identity can renumber every
// later event, so verify every folded position (hashes are cached per event).
const TURN_FOLD_CHECKPOINTS = Number.POSITIVE_INFINITY;
const turnFoldSlots: TurnIndexFoldSlot[] = [];
const turnIndexCache = new WeakMap<
  object,
  { count: number; map: ReadonlyMap<string, number> }
>();
const turnEventHashCache = new WeakMap<TraceEvent, number>();

function turnEventHash(event: TraceEvent): number {
  const cached = turnEventHashCache.get(event);
  if (cached !== undefined) {
    return cached;
  }
  const hash = hashEventPrefixKey(
    `${event.id}\u0000${event.capturedAt}\u0000${event.eventName}\u0000${turnKeyFor(event) ?? ""}`,
  );
  turnEventHashCache.set(event, hash);
  return hash;
}

function newTurnFoldSlot(authoritative: boolean): TurnIndexFoldSlot {
  return {
    count: 0,
    hashes: [],
    authoritative,
    turnByEventId: new Map(),
    numberByTurnKey: new Map(),
    usedTurnNumbers: new Set(),
    nextOrdinal: 1,
    highestTurn: 0,
    pendingTurnIds: [],
    currentTurn: authoritative ? 0 : 1,
    hasSeenPrompt: false,
    loopClosed: false,
  };
}

function hasTurnIdentityAfter(
  events: readonly TraceEvent[],
  from: number,
): boolean {
  for (let index = from; index < events.length; index += 1) {
    if (hasTurnIdentity(events[index])) {
      return true;
    }
  }
  return false;
}

/**
 * Fold a slice into an existing slot. The authoritative branch preserves the
 * original two-pass semantics: an event before the first named turn belongs to
 * that first turn, a native number larger than any seen keeps its value, and an
 * opaque or regressed identity takes the next unused ordinal. The structural
 * branch carries only its three counters forward.
 */
function foldTurnRange(
  slot: TurnIndexFoldSlot,
  events: readonly TraceEvent[],
  from: number,
  to: number,
): void {
  for (let index = from; index < to; index += 1) {
    const event = events[index];
    slot.hashes[index] = turnEventHash(event);
    if (slot.authoritative) {
      const key = turnKeyFor(event);
      if (key === null) {
        if (slot.currentTurn > 0) {
          slot.turnByEventId.set(event.id, slot.currentTurn);
        } else {
          slot.pendingTurnIds.push(event.id);
        }
        continue;
      }
      let assigned = slot.numberByTurnKey.get(key);
      if (assigned === undefined) {
        const native = typeof key === "number" ? key : null;
        if (native !== null && native > slot.highestTurn) {
          assigned = native;
        } else {
          while (slot.usedTurnNumbers.has(slot.nextOrdinal)) {
            slot.nextOrdinal += 1;
          }
          assigned = slot.nextOrdinal;
        }
        slot.numberByTurnKey.set(key, assigned);
        slot.usedTurnNumbers.add(assigned);
        slot.highestTurn = Math.max(slot.highestTurn, assigned);
        if (assigned >= slot.nextOrdinal) {
          slot.nextOrdinal = assigned + 1;
        }
        for (const pendingId of slot.pendingTurnIds) {
          slot.turnByEventId.set(pendingId, assigned);
        }
        slot.pendingTurnIds.length = 0;
      }
      slot.currentTurn = assigned;
      slot.turnByEventId.set(event.id, assigned);
      continue;
    }

    if (event.eventName === "UserPromptSubmit") {
      if (slot.hasSeenPrompt) {
        slot.currentTurn += 1;
      }
      slot.hasSeenPrompt = true;
      slot.loopClosed = false;
    } else if (
      slot.loopClosed &&
      ["Reasoning", "PreToolUse", "AgentMessage"].includes(event.eventName)
    ) {
      slot.currentTurn += 1;
      slot.loopClosed = false;
    }
    slot.turnByEventId.set(event.id, slot.currentTurn);
    if (["PostToolUse", "PostToolUseFailure"].includes(event.eventName)) {
      slot.loopClosed = true;
    }
  }
}

/**
 * One turn index per event array, folded across streaming batches. A per-array
 * WeakMap alone is cold on every batch (each array is new), so matched prefixes
 * are folded forward in a bounded slot pool. An append only adds new ids and
 * never renumbers the prefix, so callers may retain the map across batches;
 * a rewritten prefix always gets a fresh slot and a fresh map. An appended
 * event that introduces the first named turn flips inference to authoritative
 * numbering and starts that fresh slot too.
 */
export function buildTraceTurnIndex(
  events: readonly TraceEvent[],
): ReadonlyMap<string, number> {
  const exact = turnIndexCache.get(events);
  if (exact && exact.count === events.length) {
    return exact.map;
  }
  let slot = turnFoldSlots.find(
    (candidate) =>
      matchesEventPrefix(
        candidate.hashes,
        events,
        candidate.count,
        turnEventHash,
        TURN_FOLD_CHECKPOINTS,
      ) &&
      (candidate.authoritative || !hasTurnIdentityAfter(events, candidate.count)),
  );
  if (!slot) {
    slot = newTurnFoldSlot(hasTurnIdentityAfter(events, 0));
    turnFoldSlots.push(slot);
    if (turnFoldSlots.length > TURN_FOLD_SLOT_LIMIT) {
      turnFoldSlots.shift();
    }
  }
  foldTurnRange(slot, events, slot.count, events.length);
  slot.count = events.length;
  turnIndexCache.set(events, { count: events.length, map: slot.turnByEventId });
  return slot.turnByEventId;
}

export function buildTrajectoryModel(
  events: readonly TraceEvent[],
  atomicEvents: readonly AtomicFlowEvent[],
  nodes: readonly HarnessNode[],
): TrajectoryModel {
  const traceEventById = new Map(events.map((event) => [event.id, event]));
  const turnByEventId = buildTraceTurnIndex(events);
  const nodeByKey = new Map(nodes.map((node) => [node.data.key, node]));
  // Single pairing truth: closed start→end spans by trace-event id. Unpaired
  // events are absent, so an atom reads `null` and the UI omits its badge.
  const pairDurations = buildPairDurations(events);
  // The partner of each event (the other half of its closed pair); `null`
  // when the event has no partner, so the link marker is omitted.
  // Same turn index the atoms use, so a pair marker's turn prefix always
  // agrees with the trajectory group that contains the atom.
  const pairLinks = buildPairLinks(events, turnByEventId);
  const aggregated = new Map<string, MutableTrajectoryAtom>();

  for (const atomicEvent of atomicEvents) {
    if (atomicEvent.atom.key === "loop.turn") {
      continue;
    }
    const traceEventId = atomicEvent.payload?.values?.traceEventId;
    if (typeof traceEventId !== "string") {
      continue;
    }
    const traceEvent = traceEventById.get(traceEventId);
    if (!traceEvent) {
      continue;
    }

    const isContext = RUN_CONTEXT_KEYS.has(atomicEvent.atom.key);
    const turn = turnByEventId.get(traceEvent.id) ?? 1;
    const aggregateKey = `${isContext ? "context" : turn}:${atomicEvent.atom.key}:${atomicEvent.instance.id}`;
    const existing = aggregated.get(aggregateKey);
    const node = nodeByKey.get(atomicEvent.atom.key);
    const nextStatus = statusForPhase(atomicEvent.phase);
    const pairDuration = pairDurations.get(traceEvent.id) ?? null;
    const pairLink = pairLinks.get(traceEvent.id) ?? null;

    if (existing) {
      existing.count += 1;
      existing.duration = Math.max(
        0,
        Date.parse(atomicEvent.occurredAt) - Date.parse(existing.occurredAt),
      );
      existing.event = traceEvent;
      existing.lastOccurredAt = atomicEvent.occurredAt;
      existing.pairDuration = pairDuration;
      existing.pairLink = pairLink;
      existing.status =
        existing.status === "failed" ? "failed" : nextStatus;
      existing.summary =
        atomicEvent.payload?.summary ||
        atomicEvent.payload?.title ||
        existing.summary;
      continue;
    }

    aggregated.set(aggregateKey, {
      atomId: node?.id ?? "",
      count: 1,
      duration: 0,
      event: traceEvent,
      id: aggregateKey,
      key: atomicEvent.atom.key,
      kind: atomicEvent.atom.kind,
      label: atomicEvent.atom.label,
      lastOccurredAt: atomicEvent.occurredAt,
      occurredAt: atomicEvent.occurredAt,
      pairDuration,
      pairLink,
      sequence: atomicEvent.sequence,
      status: nextStatus,
      summary:
        atomicEvent.payload?.summary ||
        atomicEvent.payload?.title ||
        atomicEvent.atom.label,
      tone: node?.data.tone ?? toneForKind(atomicEvent.atom.kind),
      turn,
    });
  }

  const atoms = [...aggregated.values()].sort(
    (left, right) => left.sequence - right.sequence,
  );
  const context = atoms.filter((atom) => atom.id.startsWith("context:"));
  const turnNumbers = [
    ...new Set(
      atoms
        .filter((atom) => !atom.id.startsWith("context:"))
        .map((atom) => atom.turn),
    ),
  ].toSorted((left, right) => left - right);

  return {
    context,
    turns: turnNumbers.map((turn) => {
      const turnAtoms = atoms.filter(
        (atom) => atom.turn === turn && !atom.id.startsWith("context:"),
      );
      const first = turnAtoms[0];
      const last = turnAtoms.at(-1) ?? first;
      const hasFailure = turnAtoms.some((atom) => atom.status === "failed");
      const hasWaiting = turnAtoms.some((atom) => atom.status === "waiting");
      const hasRunning = turnAtoms.some((atom) => atom.status === "running");
      // Only closed pairs contribute; an open tool call or a lone reasoning
      // atom has no span to add and is excluded from the total. One closed
      // pair projects into several atoms (and both halves carry the same
      // span), so group by pair identity before summing — a plain atom sum
      // multiplied every pair by its atom count. `pairLink.turn` is the start
      // event's turn, so a pair is counted in exactly one turn even when its
      // result lands in a later one.
      const pairDurationsByPair = new Map<string, number>();
      for (const atom of turnAtoms) {
        const link = atom.pairLink;
        if (!link || link.turn !== turn || atom.pairDuration === null) {
          continue;
        }
        pairDurationsByPair.set(link.pairId, atom.pairDuration);
      }
      const totalPairDuration = [...pairDurationsByPair.values()].reduce(
        (total, duration) => total + duration,
        0,
      );
      return {
        atoms: turnAtoms,
        duration: Math.max(
          0,
          Date.parse(last.lastOccurredAt) - Date.parse(first.occurredAt),
        ),
        event: last.event,
        occurredAt: first.occurredAt,
        status: hasFailure
          ? "failed"
          : hasWaiting
            ? "waiting"
            : hasRunning
              ? "running"
              : "complete",
        summary: last.summary,
        pairCount: pairDurationsByPair.size,
        totalPairDuration,
        turn,
      };
    }),
  };
}

function statusForPhase(
  phase: AtomicPhase,
): TrajectoryAtom["status"] {
  if (phase === "error") {
    return "failed";
  }
  if (phase === "end" || phase === "skipped") {
    return "complete";
  }
  if (phase === "scheduled") {
    return "idle";
  }
  if (phase === "waiting") {
    return "waiting";
  }
  return "running";
}

function toneForKind(kind: string): string {
  if (["tool", "store"].includes(kind)) {
    return "tool";
  }
  if (["model", "loop", "action", "eval"].includes(kind)) {
    return "reasoning";
  }
  if (["reply", "release"].includes(kind)) {
    return "complete";
  }
  if (["input", "hook"].includes(kind)) {
    return "prompt";
  }
  if (["trace", "trajectory", "usage", "handoff"].includes(kind)) {
    return "signal";
  }
  return "agent";
}
