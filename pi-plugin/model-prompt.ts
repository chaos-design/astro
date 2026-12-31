import { createHash } from "node:crypto";

/**
 * Pi capture for the canonical `modelPrompt` payload segment (issue #43).
 *
 * Pi fires `before_provider_request` with the final serialized provider
 * payload right before a model request is sent — the exact prompt the model
 * reads. This module normalizes that host-provided payload into the canonical
 * snapshot (system / tools / history / memory), derives `change` by comparing
 * against the previous version of the same agent, and emits a new version only
 * at change points. It never reconstructs a prompt from captured events and
 * never stores result bodies in `history` (message ids and lengths only).
 */

export type PiModelPromptChange = {
  kind: string;
  inferred: boolean;
};

export type PiModelPromptSystem = {
  text: string;
  truncated?: boolean;
  truncatedBytes?: number;
};

export type PiModelPromptTool = {
  name: string;
  description?: string;
  truncated?: boolean;
};

export type PiModelPromptHistoryEntry = {
  role: string;
  messageId: string;
  contentLength: number;
};

export type PiModelPromptMemory = {
  id: string;
  label: string;
  content?: string;
  truncated?: boolean;
  truncatedBytes?: number;
};

export type PiModelPromptState = {
  version: number;
  parentVersion: number | null;
  change: PiModelPromptChange;
  system?: PiModelPromptSystem;
  tools?: PiModelPromptTool[];
  history?: PiModelPromptHistoryEntry[];
  memory?: PiModelPromptMemory[];
  postCompaction?: boolean;
  compactEventId?: string;
  requestMeta?: { model?: string };
  truncated?: boolean;
  truncatedBytes?: number;
};

export type PiModelPromptPayload = {
  eventName: "ModelPrompt";
  id: string;
  modelPrompt: PiModelPromptState;
};

export type PiHostContext = {
  systemPrompt?: string;
  contextFiles?: Array<{ path?: string; content?: string }>;
};

/** Volume caps (Q4): truncation is always marked, never silent. */
export const MODEL_PROMPT_SYSTEM_MAX_BYTES = 256 * 1024;
export const MODEL_PROMPT_TOOL_DESCRIPTION_MAX_BYTES = 8 * 1024;
export const MODEL_PROMPT_MEMORY_MAX_BYTES = 64 * 1024;

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function truncateText(
  value: string,
  maxBytes: number,
): { text: string; truncated: boolean; truncatedBytes?: number } {
  if (Buffer.byteLength(value, "utf8") <= maxBytes) {
    return { text: value, truncated: false };
  }
  // Slice on a UTF-8 boundary: encode, cut, decode with ignore.
  const buffer = Buffer.from(value, "utf8");
  const kept = buffer.subarray(0, maxBytes).toString("utf8").replace(/\uFFFD+$/, "");
  return {
    text: kept,
    truncated: true,
    truncatedBytes: buffer.length - Buffer.byteLength(kept, "utf8"),
  };
}

function hashText(value: string): string {
  return createHash("sha1").update(value).digest("hex").slice(0, 12);
}

/** Textual signature of one provider message content block. */
function contentSignature(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (typeof block === "string") {
          return block;
        }
        if (!isRecord(block)) {
          return "";
        }
        const type = text(block.type);
        if (typeof block.text === "string") {
          return block.text;
        }
        if (type === "tool_use" || type === "toolCall") {
          return `tool_use:${text(block.id)}:${text(block.name)}:${stableJson(block.input ?? block.arguments)}`;
        }
        if (type === "tool_result") {
          return `tool_result:${text(block.tool_use_id ?? block.toolUseId)}:${contentSignature(block.content)}`;
        }
        if (type === "thinking") {
          return text(block.thinking);
        }
        return stableJson(block);
      })
      .filter(Boolean)
      .join("\n");
  }
  if (content === null || content === undefined) {
    return "";
  }
  return stableJson(content);
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "";
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  const record = value as UnknownRecord;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
    .join(",")}}`;
}

function toolCallsSignature(value: unknown): string {
  if (!Array.isArray(value)) {
    return "";
  }
  return value
    .map((call) => {
      if (!isRecord(call)) {
        return "";
      }
      const fn = isRecord(call.function) ? call.function : null;
      const name = text(fn?.name) || text(call.name);
      const args =
        typeof fn?.arguments === "string"
          ? fn.arguments
          : stableJson(fn?.arguments ?? call.arguments ?? call.input);
      return `tool_call:${text(call.id)}:${name}:${args}`;
    })
    .filter(Boolean)
    .join("\n");
}

/** Content plus OpenAI-style `tool_calls` (assistant turns carry null content). */
function messageSignature(message: UnknownRecord): string {
  return [contentSignature(message.content), toolCallsSignature(message.tool_calls ?? message.toolCalls)]
    .filter(Boolean)
    .join("\n");
}

function systemTextFrom(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") {
          return item;
        }
        if (isRecord(item) && typeof item.text === "string") {
          return item.text;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n\n");
  }
  return "";
}

function isSystemRole(role: string): boolean {
  const normalized = role.toLowerCase();
  return normalized === "system" || normalized === "developer";
}

function normalizeRole(role: string): string {
  const normalized = role.toLowerCase();
  if (normalized === "toolresult" || normalized === "tool_result") {
    return "tool";
  }
  if (normalized === "assistant" || normalized === "user" || normalized === "tool") {
    return normalized;
  }
  if (normalized === "developer" || normalized === "system") {
    return "system";
  }
  return normalized || "other";
}

function readTool(item: unknown): PiModelPromptTool | null {
  if (!isRecord(item)) {
    return null;
  }
  const fn = isRecord(item.function) ? item.function : null;
  const name = (text(fn?.name) || text(item.name)).trim();
  if (!name) {
    return null;
  }
  const description = text(fn?.description) || text(item.description);
  const trimmed = truncateText(description, MODEL_PROMPT_TOOL_DESCRIPTION_MAX_BYTES);
  return {
    name,
    ...(description ? { description: trimmed.text } : {}),
    ...(trimmed.truncated ? { truncated: true } : {}),
  };
}

export type PiNormalizedPrompt = Omit<
  PiModelPromptState,
  "version" | "parentVersion" | "change"
>;

/**
 * Normalize a Pi provider request payload (OpenAI chat completions, Anthropic
 * messages, OpenAI responses) plus the host context captured at
 * `before_agent_start` into the canonical blocks. Returns `null` when the
 * payload exposes nothing model-prompt-shaped, so no placeholder is emitted.
 */
export function normalizeProviderPayload(
  payload: unknown,
  host: PiHostContext = {},
): PiNormalizedPrompt | null {
  if (!isRecord(payload)) {
    return null;
  }
  const messages = Array.isArray(payload.messages)
    ? payload.messages
    : Array.isArray(payload.input)
      ? payload.input
      : [];

  const systemParts: string[] = [];
  const providerSystem = systemTextFrom(payload.system) || text(payload.instructions);
  if (providerSystem.trim()) {
    systemParts.push(providerSystem);
  }
  for (const message of messages) {
    if (isRecord(message) && isSystemRole(text(message.role))) {
      const body = contentSignature(message.content);
      if (body.trim()) {
        systemParts.push(body);
      }
    }
  }
  if (!systemParts.length && host.systemPrompt && host.systemPrompt.trim()) {
    systemParts.push(host.systemPrompt);
  }

  const history: PiModelPromptHistoryEntry[] = [];
  const occurrences = new Map<string, number>();
  for (const message of messages) {
    if (!isRecord(message)) {
      continue;
    }
    const role = normalizeRole(text(message.role));
    if (role === "system") {
      continue;
    }
    const signature = messageSignature(message);
    const hostId =
      text(message.id) ||
      text(message.messageId) ||
      text(message.tool_call_id) ||
      text(message.toolCallId) ||
      text(message.call_id);
    let messageId = hostId;
    if (!messageId) {
      const base = `h-${hashText(`${role}\u0000${signature}`)}`;
      const seen = occurrences.get(base) ?? 0;
      occurrences.set(base, seen + 1);
      messageId = seen === 0 ? base : `${base}-${seen + 1}`;
    }
    history.push({
      role,
      messageId,
      contentLength: signature.length,
    });
  }

  const tools = Array.isArray(payload.tools)
    ? payload.tools.map(readTool).filter((tool): tool is PiModelPromptTool => tool !== null)
    : undefined;

  const memory = Array.isArray(host.contextFiles)
    ? host.contextFiles
        .map((file): PiModelPromptMemory | null => {
          if (!isRecord(file)) {
            return null;
          }
          const id = text(file.path).trim();
          if (!id) {
            return null;
          }
          const content = text(file.content);
          const trimmed = truncateText(content, MODEL_PROMPT_MEMORY_MAX_BYTES);
          return {
            id,
            label: id.split(/[\\/]/).pop() || id,
            content: trimmed.text,
            ...(trimmed.truncated
              ? { truncated: true, truncatedBytes: trimmed.truncatedBytes }
              : {}),
          };
        })
        .filter((entry): entry is PiModelPromptMemory => entry !== null)
    : undefined;

  let truncated = false;
  let truncatedBytes = 0;
  let system: PiModelPromptSystem | undefined;
  if (systemParts.length) {
    const joined = systemParts.join("\n\n");
    const trimmed = truncateText(joined, MODEL_PROMPT_SYSTEM_MAX_BYTES);
    system = {
      text: trimmed.text,
      ...(trimmed.truncated
        ? { truncated: true, truncatedBytes: trimmed.truncatedBytes }
        : {}),
    };
    if (trimmed.truncated) {
      truncated = true;
      truncatedBytes += trimmed.truncatedBytes ?? 0;
    }
  }
  for (const entry of memory ?? []) {
    if (entry.truncated) {
      truncated = true;
      truncatedBytes += entry.truncatedBytes ?? 0;
    }
  }

  if (!system && !tools?.length && !history.length && !memory?.length) {
    return null;
  }

  const model = text(payload.model).trim();
  return {
    ...(system ? { system } : {}),
    ...(tools?.length ? { tools } : {}),
    ...(history.length ? { history } : {}),
    ...(memory?.length ? { memory } : {}),
    ...(model ? { requestMeta: { model } } : {}),
    ...(truncated ? { truncated: true, truncatedBytes } : {}),
  };
}

function snapshotFingerprint(state: PiNormalizedPrompt): string {
  return stableJson({
    system: state.system?.text ?? null,
    tools: state.tools?.map((tool) => [tool.name, tool.description ?? ""]) ?? null,
    history: state.history?.map((entry) => [entry.role, entry.messageId, entry.contentLength]) ?? null,
    memory: state.memory?.map((entry) => [entry.id, entry.content ?? ""]) ?? null,
  });
}

/** Change kinds between two normalized snapshots; empty when nothing changed. */
export function inferModelPromptChangeKinds(
  previous: PiNormalizedPrompt,
  next: PiNormalizedPrompt,
): string[] {
  const kinds: string[] = [];
  if ((previous.system?.text ?? null) !== (next.system?.text ?? null)) {
    kinds.push("system");
  }
  const toolsKey = (state: PiNormalizedPrompt) =>
    stableJson(state.tools?.map((tool) => [tool.name, tool.description ?? ""]) ?? null);
  if (toolsKey(previous) !== toolsKey(next)) {
    kinds.push("tool");
  }
  const historyKey = (state: PiNormalizedPrompt) =>
    stableJson(
      state.history?.map((entry) => [entry.role, entry.messageId, entry.contentLength]) ?? null,
    );
  if (historyKey(previous) !== historyKey(next)) {
    kinds.push("history");
  }
  const memoryKey = (state: PiNormalizedPrompt) =>
    stableJson(state.memory?.map((entry) => [entry.id, entry.content ?? ""]) ?? null);
  if (memoryKey(previous) !== memoryKey(next)) {
    kinds.push("memory");
  }
  return kinds;
}

type TrackerSlot = {
  lastState?: PiModelPromptState;
  fingerprint?: string;
  version: number;
  compacting: boolean;
  pendingCompaction: boolean;
  compactEventId?: string;
  host: PiHostContext;
};

/**
 * Per-session (origin session id, so each subagent keeps its own chain)
 * version tracker. One instance lives in the Pi extension process.
 */
export function createPiModelPromptTracker() {
  const slots = new Map<string, TrackerSlot>();

  const slotFor = (sessionId: string): TrackerSlot => {
    let slot = slots.get(sessionId);
    if (!slot) {
      slot = { version: 0, compacting: false, pendingCompaction: false, host: {} };
      slots.set(sessionId, slot);
    }
    return slot;
  };

  return {
    /** `before_agent_start` exposes the chained system prompt and context files. */
    noteHostContext(sessionId: string, event: unknown) {
      if (!isRecord(event)) {
        return;
      }
      const slot = slotFor(sessionId);
      const options = isRecord(event.systemPromptOptions) ? event.systemPromptOptions : null;
      const contextFiles = Array.isArray(options?.contextFiles)
        ? options.contextFiles
        : undefined;
      slot.host = {
        ...(typeof event.systemPrompt === "string" ? { systemPrompt: event.systemPrompt } : {}),
        ...(contextFiles ? { contextFiles: contextFiles as Array<{ path?: string; content?: string }> } : {}),
      };
    },
    /** Pi's own compaction request is not a conversation prompt version. */
    noteBeforeCompact(sessionId: string) {
      slotFor(sessionId).compacting = true;
    },
    noteCompact(sessionId: string, compactEventId?: string) {
      const slot = slotFor(sessionId);
      slot.compacting = false;
      slot.pendingCompaction = true;
      slot.compactEventId = compactEventId;
    },
    /**
     * Turn one `before_provider_request` payload into a version payload, or
     * `null` when nothing changed (change-point driven) or the payload
     * exposes nothing model-prompt-shaped.
     */
    observeProviderRequest(
      sessionId: string,
      payload: unknown,
    ): PiModelPromptPayload | null {
      const slot = slotFor(sessionId);
      if (slot.compacting) {
        return null;
      }
      const normalized = normalizeProviderPayload(payload, slot.host);
      if (!normalized) {
        return null;
      }
      const fingerprint = snapshotFingerprint(normalized);
      if (slot.lastState && slot.fingerprint === fingerprint) {
        return null;
      }
      const kinds = slot.lastState
        ? inferModelPromptChangeKinds(slot.lastState, normalized)
        : [];
      const version = slot.version + 1;
      const state: PiModelPromptState = {
        version,
        parentVersion: slot.lastState ? slot.lastState.version : null,
        change: slot.lastState
          ? { kind: kinds.join("+") || "history", inferred: true }
          : { kind: "initial", inferred: false },
        ...normalized,
        ...(slot.pendingCompaction
          ? {
              postCompaction: true,
              ...(slot.compactEventId ? { compactEventId: slot.compactEventId } : {}),
            }
          : {}),
      };
      slot.lastState = state;
      slot.fingerprint = fingerprint;
      slot.version = version;
      slot.pendingCompaction = false;
      slot.compactEventId = undefined;
      return {
        eventName: "ModelPrompt",
        id: `pi-model-prompt-${sessionId}-${version}`,
        modelPrompt: state,
      };
    },
    /** Test helper: drop all tracked sessions. */
    reset() {
      slots.clear();
    },
  };
}
