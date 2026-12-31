/**
 * Canonical `modelPrompt` payload: types, defensive parsing, labels, summary
 * and the single Markdown renderer for one prompt state (issue #43).
 *
 * This module has no dependency on the trace model so `trace-model.ts` can
 * summarize a `ModelPrompt` event without a cycle; the version sequence and
 * the block diff live in `model-prompt.ts`.
 */

import { fenceCode } from "./payload-preview.ts";

export const MODEL_PROMPT_CHANGE_KINDS = [
  "initial",
  "system",
  "tool",
  "history",
  "memory",
] as const;

export type ModelPromptChangeKind = (typeof MODEL_PROMPT_CHANGE_KINDS)[number];

export type ModelPromptSystem = {
  readonly text: string;
  readonly source?: string;
  readonly truncated?: boolean;
  readonly truncatedBytes?: number;
};

export type ModelPromptTool = {
  readonly name: string;
  readonly description?: string;
  readonly truncated?: boolean;
};

export type ModelPromptHistoryEntry = {
  readonly role: string;
  readonly messageId: string;
  readonly contentLength?: number;
};

export type ModelPromptMemory = {
  readonly id: string;
  readonly label: string;
  readonly content?: string;
  readonly truncated?: boolean;
  readonly truncatedBytes?: number;
};

export type ModelPromptState = {
  readonly version: number;
  readonly parentVersion: number | null;
  readonly executedAt?: string;
  readonly executedAtInferred?: boolean;
  readonly change: {
    readonly kind: string;
    readonly inferred: boolean;
  };
  readonly system?: ModelPromptSystem;
  readonly tools?: readonly ModelPromptTool[];
  readonly history?: readonly ModelPromptHistoryEntry[];
  readonly memory?: readonly ModelPromptMemory[];
  readonly postCompaction?: boolean;
  readonly compactEventId?: string;
  readonly requestMeta?: {
    readonly model?: string;
    readonly requestId?: string;
  };
  readonly truncated?: boolean;
  readonly truncatedBytes?: number;
};

const CHANGE_LABELS: Record<ModelPromptChangeKind, string> = {
  initial: "initial",
  system: "system",
  tool: "tool",
  history: "history",
  memory: "memory",
};

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function booleanValue(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function escapeInline(value: string): string {
  return value
    .replace(/[\r\n]+/g, " ")
    .replace(/([\\`*_[\]#<>])/g, "\\$1");
}

export function parseChangeKinds(kind: string): ModelPromptChangeKind[] {
  const kinds: ModelPromptChangeKind[] = [];
  for (const part of kind.split(/[+,\s]+/)) {
    const normalized = part.trim().toLowerCase();
    if (!normalized) {
      continue;
    }
    const match = MODEL_PROMPT_CHANGE_KINDS.find((candidate) => candidate === normalized);
    if (match && !kinds.includes(match)) {
      kinds.push(match);
    }
  }
  return kinds;
}

export function modelPromptChangeLabel(kinds: readonly string[]): string {
  if (!kinds.length) {
    return "change";
  }
  return kinds.map((kind) => CHANGE_LABELS[kind as ModelPromptChangeKind] ?? kind).join("+");
}

function readSystem(value: unknown): ModelPromptSystem | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const systemText = text(value.text);
  if (systemText === undefined) {
    return undefined;
  }
  const truncated = booleanValue(value.truncated);
  const truncatedBytes = finiteNumber(value.truncatedBytes);
  return {
    text: systemText,
    ...(text(value.source) ? { source: text(value.source) } : {}),
    ...(truncated ? { truncated } : {}),
    ...(truncatedBytes !== undefined ? { truncatedBytes } : {}),
  };
}

function readTools(value: unknown): ModelPromptTool[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const tools: ModelPromptTool[] = [];
  for (const item of value) {
    if (!isRecord(item)) {
      continue;
    }
    const name = text(item.name)?.trim();
    if (!name) {
      continue;
    }
    tools.push({
      name,
      ...(text(item.description) !== undefined ? { description: text(item.description) } : {}),
      ...(booleanValue(item.truncated) ? { truncated: true } : {}),
    });
  }
  return tools;
}

function readHistory(value: unknown): ModelPromptHistoryEntry[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const history: ModelPromptHistoryEntry[] = [];
  for (const item of value) {
    if (!isRecord(item)) {
      continue;
    }
    const role = text(item.role)?.trim();
    const messageId = text(item.messageId)?.trim();
    if (!role || !messageId) {
      continue;
    }
    const contentLength = finiteNumber(item.contentLength);
    history.push({
      role,
      messageId,
      ...(contentLength !== undefined ? { contentLength } : {}),
    });
  }
  return history;
}

function readMemory(value: unknown): ModelPromptMemory[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const memory: ModelPromptMemory[] = [];
  for (const item of value) {
    if (!isRecord(item)) {
      continue;
    }
    const id = text(item.id)?.trim();
    const label = text(item.label)?.trim() || id;
    if (!id || !label) {
      continue;
    }
    memory.push({
      id,
      label,
      ...(text(item.content) !== undefined ? { content: text(item.content) } : {}),
      ...(booleanValue(item.truncated) ? { truncated: true } : {}),
      ...(finiteNumber(item.truncatedBytes) !== undefined
        ? { truncatedBytes: finiteNumber(item.truncatedBytes) }
        : {}),
    });
  }
  return memory;
}

/**
 * Read a canonical `modelPrompt` state from either an event payload
 * (`{ modelPrompt: { ... } }`) or the state object itself. Returns `null` for
 * anything that is not a versioned snapshot, so old data and unrelated
 * payloads keep their generic rendering.
 */
export function readModelPromptState(value: unknown): ModelPromptState | null {
  if (!isRecord(value)) {
    return null;
  }
  const candidate = isRecord(value.modelPrompt) ? value.modelPrompt : value;
  const version = finiteNumber(candidate.version);
  const change = candidate.change;
  if (version === undefined || !isRecord(change)) {
    return null;
  }
  const kind = text(change.kind)?.trim();
  if (!kind) {
    return null;
  }
  const parentVersion = finiteNumber(candidate.parentVersion);
  const system = readSystem(candidate.system);
  const tools = readTools(candidate.tools);
  const history = readHistory(candidate.history);
  const memory = readMemory(candidate.memory);
  const requestMeta = isRecord(candidate.requestMeta)
    ? {
        ...(text(candidate.requestMeta.model) ? { model: text(candidate.requestMeta.model) } : {}),
        ...(text(candidate.requestMeta.requestId)
          ? { requestId: text(candidate.requestMeta.requestId) }
          : {}),
      }
    : undefined;
  return {
    version,
    parentVersion: parentVersion ?? null,
    ...(text(candidate.executedAt) ? { executedAt: text(candidate.executedAt) } : {}),
    ...(booleanValue(candidate.executedAtInferred) ? { executedAtInferred: true } : {}),
    change: {
      kind,
      inferred: booleanValue(change.inferred) === true,
    },
    ...(system ? { system } : {}),
    ...(tools ? { tools } : {}),
    ...(history ? { history } : {}),
    ...(memory ? { memory } : {}),
    ...(booleanValue(candidate.postCompaction) ? { postCompaction: true } : {}),
    ...(text(candidate.compactEventId) ? { compactEventId: text(candidate.compactEventId) } : {}),
    ...(requestMeta && Object.keys(requestMeta).length ? { requestMeta } : {}),
    ...(booleanValue(candidate.truncated) ? { truncated: true } : {}),
    ...(finiteNumber(candidate.truncatedBytes) !== undefined
      ? { truncatedBytes: finiteNumber(candidate.truncatedBytes) }
      : {}),
  };
}

/** True when a payload carries a canonical model prompt snapshot. */
export function isModelPromptPayload(payload: unknown): boolean {
  return readModelPromptState(payload) !== null;
}

/** One-line summary for a LOG / Agent step row. */
export function modelPromptSummary(state: ModelPromptState): string {
  const kinds = parseChangeKinds(state.change.kind);
  const parts = [`v${state.version}`, modelPromptChangeLabel(kinds)];
  if (state.change.inferred) {
    parts.push("推导");
  }
  if (state.postCompaction) {
    parts.push("post-compaction");
  }
  return parts.join(" · ");
}

function collapseInline(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

/**
 * Render one prompt state as a Markdown document. Blocks are sections; history
 * entries stay anchored (`role · messageId · contentLength`) and never copy the
 * assistant / tool result body. Truncation is always visible.
 */
export function modelPromptStateToMarkdown(state: ModelPromptState): string {
  const kinds = parseChangeKinds(state.change.kind);
  const headerParts = [
    `**MODEL PROMPT v${state.version}**`,
    `\`${modelPromptChangeLabel(kinds)}\`${state.change.inferred ? "（推导）" : ""}`,
  ];
  if (state.parentVersion !== null) {
    headerParts.push(`parent v${state.parentVersion}`);
  }
  if (state.postCompaction) {
    headerParts.push("post-compaction");
  }
  if (state.requestMeta?.model) {
    headerParts.push(`model \`${escapeInline(state.requestMeta.model)}\``);
  }
  if (state.truncated) {
    headerParts.push(`已截断${state.truncatedBytes ? ` ${state.truncatedBytes} bytes` : ""}`);
  }
  const blocks: string[] = [headerParts.join(" · ")];

  if (state.system) {
    const source = state.system.source ? ` · source ${escapeInline(state.system.source)}` : "";
    const truncated = state.system.truncated
      ? ` · 已截断${state.system.truncatedBytes ? ` ${state.system.truncatedBytes} bytes` : ""}`
      : "";
    blocks.push(
      `**System**${source}${truncated}\n\n${fenceCode(state.system.text || "（空）", null)}`,
    );
  }

  if (state.tools) {
    const rows = state.tools.map((tool) => {
      const description = collapseInline(tool.description);
      const truncated = tool.truncated ? " · 已截断" : "";
      return `- \`${escapeInline(tool.name)}\`${description ? ` — ${escapeInline(description)}` : ""}${truncated}`;
    });
    blocks.push(
      `**Tools** · ${state.tools.length}${state.tools.length ? `\n\n${rows.join("\n")}` : " · 宿主未提供"}`,
    );
  }

  if (state.history) {
    const rows = state.history.map(
      (entry) =>
        `- ${escapeInline(entry.role)} · \`${escapeInline(entry.messageId)}\` · ${
          entry.contentLength === undefined ? "?" : entry.contentLength
        } chars`,
    );
    blocks.push(
      `**History** · ${state.history.length} 条（只锚定 messageId，正文在 Agent 视图可读）${
        rows.length ? `\n\n${rows.join("\n")}` : ""
      }`,
    );
  }

  if (state.memory) {
    const entries = state.memory.map((entry) => {
      const truncated = entry.truncated
        ? ` · 已截断${entry.truncatedBytes ? ` ${entry.truncatedBytes} bytes` : ""}`
        : "";
      const body =
        entry.content === undefined ? "" : `\n\n${fenceCode(entry.content || "（空）", null)}`;
      return `- \`${escapeInline(entry.id)}\` · ${escapeInline(entry.label)}${truncated}${body}`;
    });
    blocks.push(
      `**Memory** · ${state.memory.length}${entries.length ? `\n\n${entries.join("\n\n")}` : " · 宿主未提供"}`,
    );
  }

  return blocks.join("\n\n");
}
