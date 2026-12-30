import type { TraceEvent, TracePromptRun, TraceSession } from "../types/trace.ts";
import { getSubagentAttribution } from "./trace-model.ts";

/**
 * One independent child session, derived from the #36 canonical attribution
 * reader. `write-parent` hosts (Pi) keep their child events inside the parent
 * session and therefore never produce a child `SubagentRun` here; their steps
 * are already marked by `getSubagentAttribution` in the Agent view.
 */
export type SubagentRun = {
  readonly sessionKey: string;
  readonly sessionId: string;
  readonly parentSessionKey: string | null;
  readonly parentSessionId: string | null;
  readonly subagentSessionId: string | null;
  readonly origin: string;
  readonly name: string | null;
  readonly start: number;
  readonly end: number;
  /** Start of the newest prompt, matching RUN HISTORY's live pin ordering. */
  readonly orderKey: number;
};

export type SubagentRunIndex = {
  /** Child runs grouped by parent session key, newest message start first. */
  readonly byParent: ReadonlyMap<string, readonly SubagentRun[]>;
  /** Child session key -> its run. */
  readonly bySessionKey: ReadonlyMap<string, SubagentRun>;
  /** Child session key -> parent session key. */
  readonly parentKeyBySession: ReadonlyMap<string, string>;
};

const EMPTY_RUNS: readonly SubagentRun[] = [];

/**
 * Whether one event belongs to a subagent message. Reads only
 * `getSubagentAttribution`, so the LOG row marker, RUN HISTORY row marker and
 * Agent view badge cannot disagree.
 */
export function messageSubagent(event: TraceEvent): boolean {
  return getSubagentAttribution(event) !== null;
}

/** Parent session key for an independent child session, or `null`. */
export function getSubagentSessionParent(
  session: TraceSession,
  index: SubagentRunIndex,
): string | null {
  return index.parentKeyBySession.get(session.key) ?? null;
}

/** Child runs of one parent session, newest message start first. */
export function getSubagentRunsForParent(
  parentKey: string,
  index: SubagentRunIndex,
): readonly SubagentRun[] {
  return index.byParent.get(parentKey) ?? EMPTY_RUNS;
}

/** The message list's agent focus: one root field, one write per switch. */
export type MessageAgentFocus =
  | { kind: "main" }
  | { kind: "subagent"; subagentSessionId: string };

/** Focus derived from the selected session key. */
export function focusForSession(
  sessionKey: string,
  index: SubagentRunIndex,
): MessageAgentFocus {
  const run = index.bySessionKey.get(sessionKey);
  return run
    ? {
        kind: "subagent",
        subagentSessionId: run.subagentSessionId ?? run.sessionId,
      }
    : { kind: "main" };
}

/**
 * One toggle between main and its newest child run. Returns the target
 * session key to re-project existing selection, or `null` when no child run
 * exists (the toggle is disabled in that state).
 */
export function nextMessageAgentFocus(
  current: MessageAgentFocus,
  parentKey: string,
  index: SubagentRunIndex,
): { focus: MessageAgentFocus; sessionKey: string } | null {
  if (current.kind === "subagent") {
    return parentKey
      ? { focus: { kind: "main" }, sessionKey: parentKey }
      : null;
  }
  const child = getSubagentRunsForParent(parentKey, index)[0];
  return child
    ? { focus: focusForSession(child.sessionKey, index), sessionKey: child.sessionKey }
    : null;
}

/**
 * Derive the child-session index from the same session pool RUN HISTORY reads.
 * No server route, no extra live set: a child session is an ordinary session,
 * so `collectLiveRunKeys` / `scopeLiveRunIndex` / `pinLiveRunHistory` already
 * apply the single liveness rule to it.
 */
export function buildSubagentRunIndex(
  sessions: readonly TraceSession[],
  promptRunsBySession?: ReadonlyMap<string, readonly TracePromptRun[]>,
): SubagentRunIndex {
  const byId = new Map<string, TraceSession[]>();
  for (const session of sessions) {
    const list = byId.get(session.id) ?? [];
    list.push(session);
    byId.set(session.id, list);
  }
  const resolveParentKey = (parentId: string, source: string): string | null => {
    const candidates = byId.get(parentId);
    if (!candidates?.length) return null;
    return (candidates.find((item) => item.source === source) ?? candidates[0])
      .key;
  };

  const byParent = new Map<string, SubagentRun[]>();
  const bySessionKey = new Map<string, SubagentRun>();
  const parentKeyBySession = new Map<string, string>();

  for (const session of sessions) {
    let childAttribution = null;
    for (const event of session.events) {
      const attribution = getSubagentAttribution(event);
      if (
        attribution?.parentSessionId &&
        attribution.parentSessionId !== session.id
      ) {
        childAttribution = attribution;
        break;
      }
    }
    if (!childAttribution) {
      continue;
    }
    const parentSessionKey =
      resolveParentKey(childAttribution.parentSessionId!, session.source) ??
      `${session.source}::${childAttribution.parentSessionId}`;
    const orderKey =
      promptRunsBySession?.get(session.key)?.at(-1)?.start ?? session.start;
    const run: SubagentRun = {
      sessionKey: session.key,
      sessionId: session.id,
      parentSessionKey,
      parentSessionId: childAttribution.parentSessionId,
      subagentSessionId: childAttribution.subagentSessionId,
      origin: childAttribution.origin,
      name: childAttribution.name,
      start: session.start,
      end: session.end,
      orderKey,
    };
    bySessionKey.set(session.key, run);
    parentKeyBySession.set(session.key, parentSessionKey);
    const siblings = byParent.get(parentSessionKey) ?? [];
    siblings.push(run);
    byParent.set(parentSessionKey, siblings);
  }

  for (const [parentKey, siblings] of byParent) {
    siblings.sort(
      (left, right) => right.orderKey - left.orderKey || right.start - left.start,
    );
    byParent.set(parentKey, siblings);
  }

  return { byParent, bySessionKey, parentKeyBySession };
}
