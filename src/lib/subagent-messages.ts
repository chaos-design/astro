import type {
  TraceEvent,
  TracePromptRun,
  TraceRunStatus,
  TraceSession,
} from "../types/trace.ts";
import {
  buildSessionPromptRuns,
  formatLogSequence,
  getSessionKey,
  getSubagentAttribution,
  type SubagentAttribution,
} from "./trace-model.ts";
import {
  buildSubagentRunIndex,
  getSubagentSessionParent,
  type SubagentRunIndex,
} from "./subagent-runs.ts";

/**
 * One projection for the main / subagent message relationship. Every surface
 * (canvas toolbar switcher, RUN HISTORY rows, LOG rows, AGENT RECORD header
 * and step cards) reads its role marker, trigger, fan-out / fan-in grouping
 * and passed-data summary here. Inputs are only the captured session pool,
 * `getSubagentAttribution` (the single attribution reader) and the derived
 * subagent run index; no new persisted keys and no attribution by event name.
 */
export type AgentRole = "main" | "subagent";

export type AgentIdentity = {
  readonly role: AgentRole;
  /** Display name: main -> source; child -> host agent name / handle / id. */
  readonly name: string;
  /** Underlying agent id: main -> source; child -> attribution origin. */
  readonly agentId: string;
  readonly sessionKey: string;
  readonly sessionId: string;
  readonly source: string;
  readonly parentSessionKey: string | null;
  readonly parentSessionId: string | null;
  readonly subagentSessionId: string | null;
  readonly handle: string | null;
};

export type MessageDataField = {
  readonly label: string;
  readonly value: string;
};

/** One side of the message data passing between main and its child agent. */
export type MessageDataPass = {
  /** Where the captured evidence came from. */
  readonly source: "spawn" | "child-prompt" | "stop" | "child-reply";
  readonly eventId: string | null;
  /** Primary free-text payload (task prompt / reply / result), when present. */
  readonly text: string | null;
  /** Other captured fields beyond the primary text, identity keys excluded. */
  readonly fields: readonly MessageDataField[];
};

export type FanGroupPosition = {
  /** Stable grouping key: parent session + triggering parent message. */
  readonly groupKey: string;
  /** 1-based position inside the group. */
  readonly index: number;
  readonly total: number;
};

export type SubagentMessageLink = {
  /** Canonical correlation key (`SubagentAttribution.origin`). */
  readonly key: string;
  readonly name: string;
  /** Host-provided task label / spawn description, when captured. */
  readonly description: string | null;
  readonly agent: string | null;
  readonly handle: string | null;
  readonly parentSessionKey: string | null;
  readonly parentSessionId: string | null;
  readonly parentName: string | null;
  readonly childSessionKey: string | null;
  readonly childSessionId: string | null;
  readonly childSessionStatus: TraceRunStatus | null;
  /** 1-based LOG row of the spawn in the parent session, when captured. */
  readonly spawnSequence: number | null;
  readonly spawnEventId: string | null;
  readonly stopEventId: string | null;
  readonly stopSequence: number | null;
  /** Parent prompt run (message) whose window holds the spawn signal. */
  readonly parentMessageKey: string | null;
  readonly parentMessageTitle: string | null;
  readonly parentMessageIndex: number | null;
  readonly fanout: FanGroupPosition;
  readonly fanin: FanGroupPosition | null;
  /** A `SubagentStop` signal was captured for this child. */
  readonly returned: boolean;
  readonly outbound: MessageDataPass | null;
  readonly inbound: MessageDataPass | null;
  /** Every captured main → child data pass, in chronological order (multi-round). */
  readonly outboundRounds: readonly MessageDataPass[];
  /** Every captured child → main data pass, in chronological order (multi-round). */
  readonly inboundRounds: readonly MessageDataPass[];
};

export type MessageCorrelation = {
  readonly outbound: readonly SubagentMessageLink[];
  readonly inbound: readonly SubagentMessageLink[];
};

export type SubagentMessageGraph = {
  readonly links: readonly SubagentMessageLink[];
  readonly byChildSessionKey: ReadonlyMap<string, SubagentMessageLink>;
  readonly byOrigin: ReadonlyMap<string, SubagentMessageLink>;
  readonly byParentSessionKey: ReadonlyMap<string, readonly SubagentMessageLink[]>;
  readonly byParentMessageKey: ReadonlyMap<string, MessageCorrelation>;
  readonly identityBySessionKey: ReadonlyMap<string, AgentIdentity>;
};

export type AgentEventMark = {
  readonly role: AgentRole;
  /** Display name of the producing agent (main source or child name). */
  readonly name: string;
  readonly handle: string | null;
  readonly link: SubagentMessageLink | null;
};

export type SessionAgentSummary = {
  readonly identity: AgentIdentity;
  readonly parent: AgentIdentity | null;
  /** The child's own link when this session is an independent child. */
  readonly link: SubagentMessageLink | null;
  /** Children spawned by this session (fan-out). */
  readonly fanout: readonly SubagentMessageLink[];
  /** Children that returned to this session (fan-in). */
  readonly fanin: readonly SubagentMessageLink[];
};

/** Identity keys are not message data; they are shown as correlation instead. */
const IDENTITY_KEYS = new Set([
  "parentSessionId",
  "subagentAgent",
  "subagentHandle",
  "subagentSessionId",
  "runtime",
  "parentId",
  /** ZCode's profileId maps to subagentAgent; listing it again as "data" is redundant. */
  "profileId",
]);

/**
 * Primary free-text preference per direction. Outbound reads what the main
 * agent handed to the child (prompt/task/description…); inbound reads what the
 * child returned (result/output/response…), so a `SubagentStop` payload that
 * carries both `description` and `result` shows the result, not the label.
 */
const PRIMARY_TEXT_KEYS: Record<MessageDataPass["source"], readonly string[]> = {
  spawn: [
    "prompt",
    "task",
    "message",
    "query",
    "instructions",
    "description",
    "content",
    "text",
    "result",
    "output",
    "response",
    "responseText",
    "responsePreview",
    "last_assistant_message",
    "summary",
  ],
  "child-prompt": [
    "prompt",
    "message",
    "task",
    "query",
    "instructions",
    "description",
    "content",
    "text",
  ],
  stop: [
    "result",
    "output",
    "response",
    "responseText",
    "responsePreview",
    "last_assistant_message",
    "message",
    "summary",
    "content",
    "text",
    "error",
  ],
  "child-reply": [
    "message",
    "content",
    "text",
    "responseText",
    "result",
  ],
};

function stringValue(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  return null;
}

function displayValue(value: unknown): string {
  if (typeof value === "string") {
    return value.trim();
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return String(value);
  }
}

function payloadOf(event: TraceEvent): Record<string, unknown> {
  const payload = event.payload;
  return payload && typeof payload === "object" && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : {};
}

/** Host task label on a spawn / child event (ZCode metadata description). */
function descriptionOf(event: TraceEvent): string | null {
  const payload = payloadOf(event);
  return (
    stringValue(payload.description) ??
    stringValue(payload.subagentDescription) ??
    null
  );
}

/**
 * Read one message-data pass from a payload: the primary human text comes
 * from the documented free-text fields, all remaining non-identity fields
 * are kept as labelled rows. Returns `null` when nothing beyond correlation
 * keys was captured, so the UI can say "not captured" instead of inventing.
 */
export function readMessageDataPass(
  payload: unknown,
  source: MessageDataPass["source"],
  eventId: string | null,
): MessageDataPass | null {
  const record =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {};
  let text: string | null = null;
  let textKey: string | null = null;
  for (const key of PRIMARY_TEXT_KEYS[source] ?? PRIMARY_TEXT_KEYS.spawn) {
    const candidate = stringValue(record[key]);
    if (candidate) {
      text = candidate;
      textKey = key;
      break;
    }
  }
  const fields: MessageDataField[] = [];
  for (const [key, value] of Object.entries(record)) {
    if (IDENTITY_KEYS.has(key) || key === textKey) {
      continue;
    }
    if (value === null || value === undefined) {
      continue;
    }
    if (typeof value === "string" && !value.trim()) {
      continue;
    }
    if (Array.isArray(value) && value.length === 0) {
      continue;
    }
    fields.push({ label: key, value: displayValue(value) });
  }
  if (!text && fields.length === 0) {
    return null;
  }
  return { source, eventId, text, fields };
}

function attributionKeys(attribution: SubagentAttribution): string[] {
  const keys: string[] = [];
  const push = (value: string | null) => {
    if (value && !keys.includes(value)) {
      keys.push(value);
    }
  };
  push(attribution.origin);
  push(attribution.subagentSessionId);
  push(attribution.handle);
  return keys;
}

function linkName(attribution: SubagentAttribution): string {
  return (
    attribution.name ?? attribution.handle ?? attribution.subagentSessionId ?? attribution.origin
  );
}

/** A child's captured reply text: last AgentMessage, else last Stop response. */
function childReplyText(session: TraceSession): { eventId: string; text: string } | null {
  for (let index = session.events.length - 1; index >= 0; index -= 1) {
    const event = session.events[index];
    if (event.eventName === "AgentMessage") {
      const payload = payloadOf(event);
      const text =
        stringValue(payload.message) ??
        stringValue(payload.text) ??
        stringValue(payload.content) ??
        stringValue(
          (payload.payload as Record<string, unknown> | undefined)?.message,
        );
      if (text) {
        return { eventId: event.id, text };
      }
    }
  }
  for (let index = session.events.length - 1; index >= 0; index -= 1) {
    const event = session.events[index];
    if (event.eventName !== "Stop") {
      continue;
    }
    const payload = payloadOf(event);
    const text =
      stringValue(payload.responsePreview) ??
      stringValue(payload.responseText) ??
      stringValue(payload.last_assistant_message);
    if (text) {
      return { eventId: event.id, text };
    }
  }
  return null;
}

/** First prompt of a child session: what the parent handed to the child. */
function childPromptPass(session: TraceSession): MessageDataPass | null {
  for (const event of session.events) {
    if (event.eventName !== "UserPromptSubmit") {
      continue;
    }
    const pass = readMessageDataPass(event.payload, "child-prompt", event.id);
    if (pass) {
      return pass;
    }
  }
  return null;
}

type MutableLink = {
  key: string;
  name: string;
  description: string | null;
  agent: string | null;
  handle: string | null;
  parentSessionKey: string | null;
  parentSessionId: string | null;
  parentName: string | null;
  childSessionKey: string | null;
  childSessionId: string | null;
  childSessionStatus: TraceRunStatus | null;
  spawnSequence: number | null;
  spawnEventId: string | null;
  stopEventId: string | null;
  stopSequence: number | null;
  parentMessageKey: string | null;
  parentMessageTitle: string | null;
  parentMessageIndex: number | null;
  outbound: MessageDataPass | null;
  inbound: MessageDataPass | null;
  outboundRounds: MessageDataPass[];
  inboundRounds: MessageDataPass[];
  order: number;
  stopOrder: number;
};

function promptRunsOf(
  session: TraceSession,
  promptRunsBySession?: ReadonlyMap<string, readonly TracePromptRun[]>,
): readonly TracePromptRun[] {
  const provided = promptRunsBySession?.get(session.key);
  return provided ?? buildSessionPromptRuns(session);
}

function findMessageForEvent(
  session: TraceSession,
  eventId: string,
  promptRunsBySession?: ReadonlyMap<string, readonly TracePromptRun[]>,
): TracePromptRun | null {
  const runs = promptRunsOf(session, promptRunsBySession);
  for (const run of runs) {
    if (run.events.some((event) => event.id === eventId)) {
      return run;
    }
  }
  // A prompt run closes at its terminal event, so a late SubagentStart /
  // SubagentStop mirror (written when the host reports a delegated child
  // after the run stopped) sits in `session.events` but outside `run.events`.
  // It still belongs to the prompt that launched it: attribute trailing
  // events to the latest run whose prompt precedes them.
  const eventIndex = session.events.findIndex((event) => event.id === eventId);
  if (eventIndex < 0) {
    return null;
  }
  let fallback: TracePromptRun | null = null;
  for (const run of runs) {
    const promptIndex = session.events.findIndex(
      (event) => event.id === run.prompt.id,
    );
    if (promptIndex >= 0 && promptIndex <= eventIndex) {
      fallback = run;
    }
  }
  return fallback;
}

function emptyMutableLink(
  key: string,
  attribution: SubagentAttribution,
): MutableLink {
  return {
    key,
    name: linkName(attribution),
    description: null,
    agent: attribution.name,
    handle: attribution.handle,
    parentSessionKey: null,
    parentSessionId: attribution.parentSessionId,
    parentName: null,
    childSessionKey: null,
    childSessionId: attribution.subagentSessionId,
    childSessionStatus: null,
    spawnSequence: null,
    spawnEventId: null,
    stopEventId: null,
    stopSequence: null,
    parentMessageKey: null,
    parentMessageTitle: null,
    parentMessageIndex: null,
    outbound: null,
    inbound: null,
    outboundRounds: [],
    inboundRounds: [],
    order: Number.MAX_SAFE_INTEGER,
    stopOrder: Number.MAX_SAFE_INTEGER,
  };
}

/** Append a data pass to a round list, ignoring duplicates of the same event
 *  (hosts repeat mirrors with the same stable event id). */
function pushRound(list: MessageDataPass[], pass: MessageDataPass | null) {
  if (!pass) {
    return;
  }
  if (pass.eventId && list.some((item) => item.eventId === pass.eventId)) {
    return;
  }
  const text = pass.text?.replace(/\s+/g, " ").trim() ?? "";
  if (
    text &&
    list.some(
      (item) =>
        item.source === pass.source &&
        (item.text?.replace(/\s+/g, " ").trim() ?? "") === text,
    )
  ) {
    return;
  }
  list.push(pass);
}

/** All child-session prompts, in order, one entry per distinct event. */
function childPromptPasses(session: TraceSession): MessageDataPass[] {
  const passes: MessageDataPass[] = [];
  const seen = new Set<string>();
  for (const event of session.events) {
    if (event.eventName !== "UserPromptSubmit" || seen.has(event.id)) {
      continue;
    }
    const pass = readMessageDataPass(event.payload, "child-prompt", event.id);
    if (pass) {
      seen.add(event.id);
      passes.push(pass);
    }
  }
  return passes;
}

/** Every distinct child reply (AgentMessage snapshots collapsed by messageId,
 *  then Stop responses), in chronological order. */
function childReplyPasses(session: TraceSession): MessageDataPass[] {
  const replies = new Map<string, { eventId: string; text: string }>();
  for (const event of session.events) {
    if (event.eventName !== "AgentMessage") {
      continue;
    }
    const payload = payloadOf(event);
    const text =
      stringValue(payload.message) ??
      stringValue(payload.text) ??
      stringValue(payload.content) ??
      stringValue(
        (payload.payload as Record<string, unknown> | undefined)?.message,
      );
    if (!text) {
      continue;
    }
    const key =
      stringValue(payload.messageId) ??
      stringValue(payload.transcriptKey) ??
      event.id;
    replies.set(key, { eventId: event.id, text });
  }
  const passes: MessageDataPass[] = [...replies.values()].map((reply) => ({
    source: "child-reply",
    eventId: reply.eventId,
    text: reply.text,
    fields: [],
  }));
  if (passes.length === 0) {
    for (const event of session.events) {
      if (event.eventName !== "Stop") {
        continue;
      }
      const payload = payloadOf(event);
      const text =
        stringValue(payload.responsePreview) ??
        stringValue(payload.responseText) ??
        stringValue(payload.last_assistant_message);
      if (text) {
        passes.push({
          source: "child-reply",
          eventId: event.id,
          text,
          fields: [],
        });
      }
    }
  }
  return passes;
}

function mergeAttribution(link: MutableLink, attribution: SubagentAttribution) {
  link.name = linkName(attribution);
  link.agent = attribution.name ?? link.agent;
  link.handle = attribution.handle ?? link.handle;
  link.parentSessionId = attribution.parentSessionId ?? link.parentSessionId;
  link.childSessionId =
    attribution.subagentSessionId ?? link.childSessionId;
}

/**
 * Derive the full main / child message graph from the session pool. Pure and
 * deterministic: the same captured events always produce the same links,
 * trigger messages, fan-out / fan-in groups and passed-data summaries.
 */
export function buildSubagentMessageGraph(
  sessions: readonly TraceSession[],
  index: SubagentRunIndex = buildSubagentRunIndex(sessions),
  promptRunsBySession?: ReadonlyMap<string, readonly TracePromptRun[]>,
): SubagentMessageGraph {
  const sessionByKey = new Map(sessions.map((session) => [session.key, session]));
  const mutableByKey = new Map<string, MutableLink>();
  const keyByAlias = new Map<string, string>();

  const linkFor = (
    attribution: SubagentAttribution,
    create = true,
  ): MutableLink | null => {
    const keys = attributionKeys(attribution);
    let existingKey: string | null = null;
    for (const key of keys) {
      const linked = keyByAlias.get(key);
      if (linked) {
        existingKey = linked;
        break;
      }
    }
    if (!existingKey) {
      if (!create) {
        return null;
      }
      existingKey = attribution.origin;
    }
    let link = mutableByKey.get(existingKey);
    if (!link) {
      if (!create) {
        return null;
      }
      link = emptyMutableLink(existingKey, attribution);
      mutableByKey.set(existingKey, link);
    } else {
      mergeAttribution(link, attribution);
    }
    for (const key of keys) {
      keyByAlias.set(key, existingKey);
    }
    return link;
  };

  // 1. Spawn / stop evidence in the parent timeline (mirrored by hosts and
  //    shared by write-parent hosts whose child events live in the parent).
  let order = 0;
  for (const session of sessions) {
    session.events.forEach((event, eventIndex) => {
      if (event.eventName !== "SubagentStart" && event.eventName !== "SubagentStop") {
        return;
      }
      const attribution = getSubagentAttribution(event);
      if (!attribution) {
        return;
      }
      const link = linkFor(attribution);
      if (!link) {
        return;
      }
      link.parentSessionKey = link.parentSessionKey ?? session.key;
      link.parentSessionId =
        link.parentSessionId ?? attribution.parentSessionId ?? session.id;
      link.parentName = link.parentName ?? session.source;
      if (event.eventName === "SubagentStart") {
        order += 1;
        if (link.spawnEventId === null) {
          link.spawnEventId = event.id;
          link.spawnSequence = eventIndex + 1;
          link.order = order;
        }
        if (!link.description) {
          link.description = descriptionOf(event);
        }
        const pass = readMessageDataPass(event.payload, "spawn", event.id);
        pushRound(link.outboundRounds, pass);
        if (!link.outbound) {
          link.outbound = pass;
        }
        const message = findMessageForEvent(session, event.id, promptRunsBySession);
        if (message) {
          link.parentMessageKey = message.key;
          link.parentMessageTitle = message.title;
          link.parentMessageIndex = message.index;
        }
      } else {
        order += 1;
        link.stopEventId = event.id;
        link.stopSequence = eventIndex + 1;
        link.stopOrder = order;
        const pass = readMessageDataPass(event.payload, "stop", event.id);
        pushRound(link.inboundRounds, pass);
        if (!link.inbound) {
          link.inbound = pass;
        }
      }
    });
  }

  // 2. Independent child sessions: join their session row to the same link
  //    through the canonical attribution; no separate parent map.
  for (const run of index.bySessionKey.values()) {
    const child = sessionByKey.get(run.sessionKey);
    if (!child || !run.parentSessionKey) {
      continue;
    }
    const parentKey = run.parentSessionKey;
    let attribution: SubagentAttribution | null = null;
    for (const event of child.events) {
      const candidate = getSubagentAttribution(event);
      if (candidate?.parentSessionId && candidate.parentSessionId !== child.id) {
        attribution = candidate;
        break;
      }
    }
    if (!attribution) {
      attribution = {
        origin: run.subagentSessionId ?? run.name ?? run.sessionKey,
        name: run.name,
        parentSessionId: run.parentSessionId,
        subagentSessionId: run.subagentSessionId,
        handle: null,
      };
    }
    const link = linkFor(attribution);
    if (!link) {
      continue;
    }
    link.childSessionKey = child.key;
    link.childSessionId = run.subagentSessionId ?? child.id;
    link.childSessionStatus = child.status;
    if (!link.description) {
      for (const event of child.events) {
        const description = descriptionOf(event);
        if (description) {
          link.description = description;
          break;
        }
      }
    }
    link.parentSessionKey = parentKey;
    link.parentSessionId = run.parentSessionId ?? link.parentSessionId;
    const parent = sessionByKey.get(parentKey);
    link.parentName = link.parentName ?? parent?.source ?? parentKey.split("::")[0] ?? null;
    link.name = link.name || run.name || link.key;
    if (!link.outbound) {
      link.outbound = childPromptPass(child);
    }
    // Extra prompt rounds beyond the spawn prompt are additional main → child
    // communications; the first prompt mirrors the spawn payload.
    const prompts = childPromptPasses(child);
    prompts.forEach((pass, index) => {
      if (link.outboundRounds.length > 0 && index === 0) {
        return;
      }
      pushRound(link.outboundRounds, pass);
    });
    // Every distinct child reply is a child → main round.
    for (const pass of childReplyPasses(child)) {
      pushRound(link.inboundRounds, pass);
    }
    if (!link.inbound) {
      const reply = childReplyText(child);
      if (reply) {
        link.inbound = {
          source: "child-reply",
          eventId: reply.eventId,
          text: reply.text,
          fields: [],
        };
      }
    }
  }

  // 3. Complete outbound fallback for write-parent children without a spawn
  //    payload: the first prompt event carrying the same origin in the parent
  //    session is the data the parent handed over.
  for (const link of mutableByKey.values()) {
    if (link.outbound || !link.parentSessionKey) {
      continue;
    }
    const parent = sessionByKey.get(link.parentSessionKey);
    if (!parent) {
      continue;
    }
    for (const event of parent.events) {
      if (event.eventName !== "UserPromptSubmit") {
        continue;
      }
      const attribution = getSubagentAttribution(event);
      if (!attribution || !attributionKeys(attribution).some((key) => keyByAlias.get(key) === link.key)) {
        continue;
      }
      const pass = readMessageDataPass(event.payload, "child-prompt", event.id);
      if (pass) {
        pushRound(link.outboundRounds, pass);
        if (!link.outbound) {
          link.outbound = pass;
        }
      }
    }
  }

  // 4. Group fan-out (spawned by the same parent message) and fan-in
  //    (returned into it) positions. A missing trigger message groups by the
  //    parent session so a host without mirrored SubagentStart still shows a
  //    stable set instead of inventing a message.
  const groupKeyOf = (link: MutableLink) =>
    `${link.parentSessionKey ?? "unknown"}::${link.parentMessageKey ?? "session"}`;
  const byGroup = new Map<string, MutableLink[]>();
  for (const link of mutableByKey.values()) {
    const groupKey = groupKeyOf(link);
    const list = byGroup.get(groupKey) ?? [];
    list.push(link);
    byGroup.set(groupKey, list);
  }

  const fanoutByKey = new Map<string, FanGroupPosition>();
  const faninByKey = new Map<string, FanGroupPosition>();
  const sortedByOrder = (left: MutableLink, right: MutableLink) =>
    left.order - right.order ||
    (left.spawnSequence ?? Number.MAX_SAFE_INTEGER) -
      (right.spawnSequence ?? Number.MAX_SAFE_INTEGER) ||
    left.key.localeCompare(right.key);
  for (const [groupKey, group] of byGroup) {
    const ordered = [...group].sort(sortedByOrder);
    ordered.forEach((link, index) => {
      fanoutByKey.set(link.key, { groupKey, index: index + 1, total: ordered.length });
    });
    const returned = ordered
      .filter((link) => link.stopEventId !== null)
      .sort(
        (left, right) =>
          (left.stopSequence ?? 0) - (right.stopSequence ?? 0) ||
          left.stopOrder - right.stopOrder,
      );
    returned.forEach((link, index) => {
      faninByKey.set(link.key, {
        groupKey,
        index: index + 1,
        total: returned.length,
      });
    });
  }

  const links: SubagentMessageLink[] = [...mutableByKey.values()]
    .sort(
      (left, right) =>
        left.order - right.order ||
        (left.spawnSequence ?? Number.MAX_SAFE_INTEGER) -
          (right.spawnSequence ?? Number.MAX_SAFE_INTEGER) ||
        left.key.localeCompare(right.key),
    )
    .map((link) => ({
      key: link.key,
      name: link.name,
      description: link.description,
      agent: link.agent,
      handle: link.handle,
      parentSessionKey: link.parentSessionKey,
      parentSessionId: link.parentSessionId,
      parentName: link.parentName,
      childSessionKey: link.childSessionKey,
      childSessionId: link.childSessionId,
      childSessionStatus: link.childSessionStatus,
      spawnSequence: link.spawnSequence,
      spawnEventId: link.spawnEventId,
      stopEventId: link.stopEventId,
      stopSequence: link.stopSequence,
      parentMessageKey: link.parentMessageKey,
      parentMessageTitle: link.parentMessageTitle,
      parentMessageIndex: link.parentMessageIndex,
      fanout: fanoutByKey.get(link.key) ?? {
        groupKey: groupKeyOf(link),
        index: 1,
        total: 1,
      },
      fanin: faninByKey.get(link.key) ?? null,
      returned: link.stopEventId !== null,
      outbound: link.outbound,
      inbound: link.inbound,
      outboundRounds: link.outboundRounds.length
        ? link.outboundRounds
        : link.outbound
          ? [link.outbound]
          : [],
      inboundRounds: link.inboundRounds.length
        ? link.inboundRounds
        : link.inbound
          ? [link.inbound]
          : [],
    }));

  const byChildSessionKey = new Map<string, SubagentMessageLink>();
  const byOrigin = new Map<string, SubagentMessageLink>();
  const byParentSessionKey = new Map<string, SubagentMessageLink[]>();
  const byParentMessageKey = new Map<
    string,
    { outbound: SubagentMessageLink[]; inbound: SubagentMessageLink[] }
  >();
  for (const link of links) {
    const alias = (key: string | null) => {
      if (key && !byOrigin.has(key)) {
        byOrigin.set(key, link);
      }
    };
    alias(link.key);
    alias(link.handle);
    alias(link.childSessionId);
    if (link.childSessionKey) {
      byChildSessionKey.set(link.childSessionKey, link);
    }
    if (link.parentSessionKey) {
      const siblings = byParentSessionKey.get(link.parentSessionKey) ?? [];
      siblings.push(link);
      byParentSessionKey.set(link.parentSessionKey, siblings);
    }
    if (link.parentMessageKey) {
      const bucket = byParentMessageKey.get(link.parentMessageKey) ?? {
        outbound: [],
        inbound: [],
      };
      bucket.outbound.push(link);
      if (link.returned) {
        bucket.inbound.push(link);
      }
      byParentMessageKey.set(link.parentMessageKey, bucket);
    }
  }

  const identityBySessionKey = new Map<string, AgentIdentity>();
  for (const session of sessions) {
    const run = index.bySessionKey.get(session.key);
    const link = byChildSessionKey.get(session.key);
    const parentKey =
      run?.parentSessionKey ?? getSubagentSessionParent(session, index);
    if (run || link) {
      identityBySessionKey.set(session.key, {
        role: "subagent",
        name: link?.name ?? run?.name ?? session.source,
        agentId: link?.key ?? run?.subagentSessionId ?? session.id,
        sessionKey: session.key,
        sessionId: session.id,
        source: session.source,
        parentSessionKey: parentKey,
        parentSessionId:
          link?.parentSessionId ?? run?.parentSessionId ?? null,
        subagentSessionId:
          link?.childSessionId ?? run?.subagentSessionId ?? session.id,
        handle: link?.handle ?? null,
      });
      continue;
    }
    identityBySessionKey.set(session.key, {
      role: "main",
      name: session.source,
      agentId: session.source,
      sessionKey: session.key,
      sessionId: session.id,
      source: session.source,
      parentSessionKey: null,
      parentSessionId: null,
      subagentSessionId: null,
      handle: null,
    });
  }

  return {
    links,
    byChildSessionKey,
    byOrigin,
    byParentSessionKey,
    byParentMessageKey,
    identityBySessionKey,
  };
}

/** Resolve the link behind any event through its canonical attribution only. */
export function subagentLinkForEvent(
  event: TraceEvent,
  graph: SubagentMessageGraph,
): SubagentMessageLink | null {
  const attribution = getSubagentAttribution(event);
  if (!attribution) {
    return null;
  }
  return (
    graph.byOrigin.get(attribution.origin) ??
    (attribution.subagentSessionId
      ? graph.byOrigin.get(attribution.subagentSessionId)
      : undefined) ??
    (attribution.handle ? graph.byOrigin.get(attribution.handle) : undefined) ??
    null
  );
}

/**
 * Role + display name for one event, read without a second attribution table.
 * Main-agent events keep the session source; attributed events carry the host
 * name (or handle / id) and the link to their fan-out / fan-in position.
 */
export function eventAgentMark(
  event: TraceEvent,
  graph: SubagentMessageGraph,
): AgentEventMark {
  const attribution = getSubagentAttribution(event);
  if (!attribution) {
    const sessionKey = getSessionKey(event);
    const identity = graph.identityBySessionKey.get(sessionKey);
    return {
      role: identity?.role ?? "main",
      name: identity?.name ?? event.source,
      handle: identity?.handle ?? null,
      link: null,
    };
  }
  const link = subagentLinkForEvent(event, graph);
  return {
    role: "subagent",
    name: link?.name ?? linkName(attribution),
    handle: link?.handle ?? attribution.handle,
    link,
  };
}

/** Relationship summary for one session: identity, parent, fan-out / fan-in. */
const sessionSummaryCaches = new WeakMap<
  SubagentMessageGraph,
  Map<string, SessionAgentSummary | null>
>();

export function sessionAgentSummary(
  sessionKey: string,
  graph: SubagentMessageGraph,
): SessionAgentSummary | null {
  // One summary object per (graph, session): the toolbar, the header, the
  // communication panel and the split-pane model all ask for the same
  // session during one render pass, and a per-second clock re-asks while
  // nothing changed. Returning the same object keeps those consumers'
  // memo comparisons honest instead of busting them with a fresh wrapper
  // every tick. The cache dies with its graph (WeakMap), so a new batch
  // naturally rebuilds.
  let cache = sessionSummaryCaches.get(graph);
  if (!cache) {
    cache = new Map();
    sessionSummaryCaches.set(graph, cache);
  }
  const cached = cache.get(sessionKey);
  if (cached !== undefined) {
    return cached;
  }
  const identity = graph.identityBySessionKey.get(sessionKey);
  let summary: SessionAgentSummary | null = null;
  if (identity) {
    const parent = identity.parentSessionKey
      ? graph.identityBySessionKey.get(identity.parentSessionKey) ?? null
      : null;
    const link = graph.byChildSessionKey.get(sessionKey) ?? null;
    const fanout = graph.byParentSessionKey.get(sessionKey) ?? [];
    summary = {
      identity,
      parent,
      link,
      fanout,
      fanin: fanout.filter((item) => item.returned),
    };
  }
  cache.set(sessionKey, summary);
  return summary;
}

/** Scope a session's fan-out / fan-in to the displayed message. Todos and
 *  Sub Agents are per-message facts: stepping to another message must not
 *  show children spawned by a different prompt in the same session. */
export function filterSummaryToMessage(
  summary: SessionAgentSummary,
  messageKey: string | null,
): SessionAgentSummary {
  if (!messageKey) {
    return summary;
  }
  const fanout = summary.fanout.filter(
    (item) => item.parentMessageKey === messageKey,
  );
  return {
    ...summary,
    fanout,
    fanin: fanout.filter((item) => item.returned),
  };
}

/** Fan-out / fan-in links triggered by one parent prompt run (message). */
export function messageCorrelationForRun(
  runKey: string,
  graph: SubagentMessageGraph,
): MessageCorrelation {
  const bucket = graph.byParentMessageKey.get(runKey);
  return bucket ?? { outbound: [], inbound: [] };
}

/** Correlation keys shown next to a link (missing fields are simply absent). */
export function linkCorrelationFields(
  link: SubagentMessageLink,
): readonly MessageDataField[] {
  const fields: MessageDataField[] = [];
  const push = (label: string, value: string | null) => {
    if (value) {
      fields.push({ label, value });
    }
  };
  push("parentSessionId", link.parentSessionId);
  push("subagentSessionId", link.childSessionId);
  push("subagentHandle", link.handle);
  push("origin", link.key);
  return fields;
}

/** One-line summary of a captured data pass for cards and tooltips. */
export function describeMessageDataPass(pass: MessageDataPass | null): string {
  if (!pass) {
    return "未捕获";
  }
  const pieces: string[] = [];
  if (pass.text) {
    const flat = pass.text.replace(/\s+/g, " ").trim();
    pieces.push(flat.length > 140 ? `${flat.slice(0, 140)}…` : flat);
  }
  for (const field of pass.fields.slice(0, 4)) {
    const flat = field.value.replace(/\s+/g, " ").trim();
    pieces.push(
      `${field.label}: ${flat.length > 80 ? `${flat.slice(0, 80)}…` : flat}`,
    );
  }
  return `${pieces.join(" · ") || "仅捕获到归因键"}（${pass.source}）`;
}

/** Who triggered a child: parent message title + spawn LOG row, or none. */
export function describeSubagentTrigger(link: SubagentMessageLink): string {
  const parent = link.parentName ?? "主 Agent";
  if (link.parentMessageTitle || link.spawnSequence) {
    const message = link.parentMessageTitle
      ? `消息「${link.parentMessageTitle}」`
      : "消息窗口";
    const sequence = link.spawnSequence
      ? ` · SubagentStart ${formatLogSequence(link.spawnSequence)}`
      : "";
    return `${parent} · ${message}${sequence}`;
  }
  return "未捕获触发消息（无镜像 SubagentStart）";
}

export function describeSubagentFanout(link: SubagentMessageLink): string {
  return `${link.fanout.index}/${link.fanout.total}`;
}

export function describeSubagentFanin(link: SubagentMessageLink): string {
  if (!link.returned || !link.fanin) {
    return "PENDING（未捕获 SubagentStop）";
  }
  return `${link.fanin.index}/${link.fanin.total}`;
}

/** One selectable row of the canvas toolbar's main / child agent switcher. */
export type AgentSwitchTarget = {
  readonly sessionKey: string;
  readonly role: AgentRole;
  readonly name: string;
  readonly handle: string | null;
  readonly subagentSessionId: string | null;
  /** 0 for the root main session, 1 for its children, deeper for nesting. */
  readonly depth: number;
  readonly sessionStatus: TraceRunStatus | null;
  readonly link: SubagentMessageLink | null;
};

/**
 * Walk parent links to the top-level main session of the current context.
 * An orphan child (parent absent from the pool) is its own root.
 */
export function rootSessionKeyFor(
  sessionKey: string,
  graph: SubagentMessageGraph,
): string {
  let current = sessionKey;
  const seen = new Set<string>();
  while (!seen.has(current)) {
    seen.add(current);
    const parent =
      graph.identityBySessionKey.get(current)?.parentSessionKey ?? null;
    if (!parent || !graph.identityBySessionKey.has(parent)) {
      break;
    }
    current = parent;
  }
  return current;
}

/**
 * Switcher targets for the current session context: the root main agent first,
 * then every child session in fan-out order (nested children follow their
 * parent). Write-parent links have no child session and are not switch
 * targets; their steps already sit in the main session timeline.
 */
export function agentSwitchTargets(
  sessionKey: string,
  graph: SubagentMessageGraph,
): readonly AgentSwitchTarget[] {
  const rootKey = rootSessionKeyFor(sessionKey, graph);
  const rootIdentity = graph.identityBySessionKey.get(rootKey);
  if (!rootIdentity) {
    return [];
  }
  const targets: AgentSwitchTarget[] = [
    {
      sessionKey: rootKey,
      role: rootIdentity.role,
      name: rootIdentity.name,
      handle: rootIdentity.handle,
      subagentSessionId: rootIdentity.subagentSessionId,
      depth: 0,
      sessionStatus: graph.byChildSessionKey.get(rootKey)?.childSessionStatus ?? null,
      link: graph.byChildSessionKey.get(rootKey) ?? null,
    },
  ];
  const seen = new Set<string>([rootKey]);
  const visit = (parentKey: string, depth: number) => {
    for (const link of graph.byParentSessionKey.get(parentKey) ?? []) {
      const childKey = link.childSessionKey;
      if (!childKey || seen.has(childKey)) {
        continue;
      }
      const identity = graph.identityBySessionKey.get(childKey);
      if (!identity) {
        continue;
      }
      seen.add(childKey);
      targets.push({
        sessionKey: childKey,
        role: identity.role,
        name: identity.name,
        handle: identity.handle,
        subagentSessionId: identity.subagentSessionId,
        depth,
        sessionStatus: link.childSessionStatus,
        link,
      });
      visit(childKey, depth + 1);
    }
  };
  visit(rootKey, 1);
  return targets;
}
