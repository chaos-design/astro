/**
 * Model prompt change sequence (issue #43).
 *
 * One definition for grouping `ModelPrompt` versions into one agent's
 * sequence, detecting chain breaks and diffing any two versions in git-diff
 * style. The canonical payload parsing and state rendering live in
 * `model-prompt-state.ts` and are re-exported here.
 */

import type { TraceEvent } from "../types/trace.ts";
import {
  modelPromptChangeLabel,
  modelPromptStateToMarkdown,
  modelPromptSummary,
  parseChangeKinds,
  readModelPromptState,
  type ModelPromptChangeKind,
  type ModelPromptHistoryEntry,
  type ModelPromptMemory,
  type ModelPromptState,
  type ModelPromptTool,
} from "./model-prompt-state.ts";
import { fenceCode } from "./payload-preview.ts";
import { getEventTimestamp, getSubagentAttribution, type SubagentAttribution } from "./trace-model.ts";

export * from "./model-prompt-state.ts";

export type ModelPromptVersion = {
  readonly eventId: string;
  readonly event: TraceEvent;
  /** `main` for the root agent, the attribution origin for a child agent. */
  readonly agentKey: string;
  readonly agentName: string | null;
  readonly subagent: SubagentAttribution | null;
  readonly state: ModelPromptState;
  readonly version: number;
  readonly parentVersion: number | null;
  /** Resolved execution time (host `executedAt` or the event `capturedAt`). */
  readonly executedAt: string;
  readonly executedAtInferred: boolean;
  readonly changeKinds: readonly ModelPromptChangeKind[];
  readonly changeInferred: boolean;
  readonly postCompaction: boolean;
  readonly compactEventId: string | null;
  readonly chainBreakBefore: boolean;
};

export type ModelPromptGroup = {
  readonly key: string;
  readonly label: string;
  readonly subagent: SubagentAttribution | null;
  readonly versions: readonly ModelPromptVersion[];
};

export type ModelPromptSequences = {
  readonly groups: readonly ModelPromptGroup[];
  readonly totalVersions: number;
};

export type ModelPromptDiffBlockKey = "system" | "tools" | "history" | "memory";

export type ModelPromptDiffBlock = {
  readonly key: ModelPromptDiffBlockKey;
  readonly label: string;
  readonly status: "added" | "removed" | "changed" | "unchanged";
  readonly lines: readonly string[];
  readonly added: number;
  readonly removed: number;
};

export type ModelPromptDiff = {
  readonly beforeVersion: number;
  readonly afterVersion: number;
  readonly changed: boolean;
  readonly blocks: readonly ModelPromptDiffBlock[];
};

const BLOCK_LABELS: Record<ModelPromptDiffBlockKey, string> = {
  system: "System",
  tools: "Tools",
  history: "History",
  memory: "Memory",
};

const stateCache = new WeakMap<TraceEvent, ModelPromptState | null>();

/** Extract the snapshot of a `ModelPrompt` event, cached per immutable event. */
export function extractModelPromptState(event: TraceEvent): ModelPromptState | null {
  if (stateCache.has(event)) {
    return stateCache.get(event) ?? null;
  }
  const state = readModelPromptState(event.payload);
  stateCache.set(event, state);
  return state;
}

/**
 * The execution time of one version: the host's own `executedAt` when present,
 * otherwise the event's `capturedAt` with the inference marked visible.
 */
export function resolveModelPromptExecutedAt(
  state: ModelPromptState,
  event: TraceEvent,
): { at: string; inferred: boolean } {
  const explicit = state.executedAt;
  if (explicit) {
    const parsed = Date.parse(explicit);
    if (Number.isFinite(parsed)) {
      return { at: new Date(parsed).toISOString(), inferred: state.executedAtInferred === true };
    }
  }
  const fallback = getEventTimestamp(event);
  return {
    at: fallback > 0 ? new Date(fallback).toISOString() : event.capturedAt,
    inferred: true,
  };
}

function agentKeyOf(subagent: SubagentAttribution | null): string {
  return subagent?.origin ? subagent.origin : "main";
}

/**
 * Build the version sequences of one prompt run (or session) grouped by agent.
 * Versions sort by `executedAt`, then by version number; a version whose
 * `parentVersion` does not match the previous displayed version starts a new
 * chain segment (`chainBreakBefore`) without inventing the missing versions.
 */
export function buildModelPromptSequences(
  events: readonly TraceEvent[],
): ModelPromptSequences {
  const groups = new Map<string, ModelPromptVersion[]>();
  let totalVersions = 0;
  for (const event of events) {
    const state = extractModelPromptState(event);
    if (!state) {
      continue;
    }
    const subagent = getSubagentAttribution(event);
    const key = agentKeyOf(subagent);
    const resolved = resolveModelPromptExecutedAt(state, event);
    const version: ModelPromptVersion = {
      eventId: event.id,
      event,
      agentKey: key,
      agentName: subagent ? subagent.name : null,
      subagent,
      state,
      version: state.version,
      parentVersion: state.parentVersion,
      executedAt: resolved.at,
      executedAtInferred: resolved.inferred,
      changeKinds: parseChangeKinds(state.change.kind),
      changeInferred: state.change.inferred,
      postCompaction: state.postCompaction === true,
      compactEventId: state.compactEventId ?? null,
      chainBreakBefore: false,
    };
    const bucket = groups.get(key);
    if (bucket) {
      bucket.push(version);
    } else {
      groups.set(key, [version]);
    }
    totalVersions += 1;
  }
  const ordered: ModelPromptGroup[] = [];
  for (const [key, versions] of groups) {
    const sorted = [...versions].sort((left, right) => {
      const delta = Date.parse(left.executedAt) - Date.parse(right.executedAt);
      if (Number.isFinite(delta) && delta !== 0) {
        return delta;
      }
      return left.version - right.version;
    });
    const withBreaks: ModelPromptVersion[] = [];
    for (let index = 0; index < sorted.length; index += 1) {
      const current = sorted[index];
      const previous = sorted[index - 1];
      const broken =
        previous !== undefined &&
        (current.parentVersion === null || current.parentVersion !== previous.version);
      withBreaks.push({ ...current, chainBreakBefore: broken });
    }
    const first = sorted[0];
    ordered.push({
      key,
      label: first?.subagent ? first.subagent.name ?? key : "MAIN",
      subagent: first?.subagent ?? null,
      versions: withBreaks,
    });
  }
  ordered.sort((left, right) => {
    if (left.key === "main") {
      return -1;
    }
    if (right.key === "main") {
      return 1;
    }
    const leftStart = Date.parse(left.versions[0]?.executedAt ?? "") || 0;
    const rightStart = Date.parse(right.versions[0]?.executedAt ?? "") || 0;
    return leftStart - rightStart;
  });
  return { groups: ordered, totalVersions };
}

// ---------------------------------------------------------------------------
// Diff
// ---------------------------------------------------------------------------

type DiffOp = { type: "same" | "add" | "del"; line: string };

/** Above this product the middle block is replaced wholesale (bounded work). */
const MAX_LCS_CELLS = 400 * 400;
const DIFF_CONTEXT_LINES = 3;

function splitTextLines(value: string | undefined): string[] {
  if (!value) {
    return [];
  }
  const normalized = value.replace(/\r\n/g, "\n").replace(/\n$/, "");
  return normalized ? normalized.split("\n") : [];
}

function computeLineOps(oldLines: readonly string[], newLines: readonly string[]): DiffOp[] {
  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) {
    start += 1;
  }
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (
    oldEnd > start &&
    newEnd > start &&
    oldLines[oldEnd - 1] === newLines[newEnd - 1]
  ) {
    oldEnd -= 1;
    newEnd -= 1;
  }
  const oldMid = oldLines.slice(start, oldEnd);
  const newMid = newLines.slice(start, newEnd);
  const ops: DiffOp[] = [];
  for (let index = 0; index < start; index += 1) {
    ops.push({ type: "same", line: oldLines[index] });
  }
  if (oldMid.length * newMid.length <= MAX_LCS_CELLS) {
    const rows = oldMid.length;
    const cols = newMid.length;
    const table: Int32Array[] = Array.from({ length: rows + 1 }, () => new Int32Array(cols + 1));
    for (let row = rows - 1; row >= 0; row -= 1) {
      for (let col = cols - 1; col >= 0; col -= 1) {
        table[row][col] =
          oldMid[row] === newMid[col]
            ? table[row + 1][col + 1] + 1
            : Math.max(table[row + 1][col], table[row][col + 1]);
      }
    }
    let row = 0;
    let col = 0;
    while (row < rows && col < cols) {
      if (oldMid[row] === newMid[col]) {
        ops.push({ type: "same", line: oldMid[row] });
        row += 1;
        col += 1;
      } else if (table[row + 1][col] >= table[row][col + 1]) {
        ops.push({ type: "del", line: oldMid[row] });
        row += 1;
      } else {
        ops.push({ type: "add", line: newMid[col] });
        col += 1;
      }
    }
    while (row < rows) {
      ops.push({ type: "del", line: oldMid[row] });
      row += 1;
    }
    while (col < cols) {
      ops.push({ type: "add", line: newMid[col] });
      col += 1;
    }
  } else {
    for (const line of oldMid) {
      ops.push({ type: "del", line });
    }
    for (const line of newMid) {
      ops.push({ type: "add", line });
    }
  }
  for (let index = oldEnd; index < oldLines.length; index += 1) {
    ops.push({ type: "same", line: oldLines[index] });
  }
  return ops;
}

/**
 * Unified diff rows for one file-like block (`--- a/<label>` / `+++ b/<label>`
 * plus context hunks). Empty when the two sides are identical.
 */
function formatHunkedDiff(
  oldLines: readonly string[],
  newLines: readonly string[],
  oldLabel: string,
  newLabel: string,
): string[] {
  const ops = computeLineOps(oldLines, newLines);
  if (!ops.some((op) => op.type !== "same")) {
    return [];
  }
  const positions: { oldLine: number; newLine: number }[] = [];
  let oldLine = 1;
  let newLine = 1;
  for (const op of ops) {
    positions.push({ oldLine, newLine });
    if (op.type !== "add") {
      oldLine += 1;
    }
    if (op.type !== "del") {
      newLine += 1;
    }
  }
  const changeIndexes = ops
    .map((op, index) => (op.type !== "same" ? index : -1))
    .filter((index) => index >= 0);
  const ranges: [number, number][] = [];
  for (const index of changeIndexes) {
    const from = Math.max(0, index - DIFF_CONTEXT_LINES);
    const to = Math.min(ops.length - 1, index + DIFF_CONTEXT_LINES);
    const last = ranges[ranges.length - 1];
    if (last && from <= last[1] + 1) {
      last[1] = Math.max(last[1], to);
    } else {
      ranges.push([from, to]);
    }
  }
  const lines = [`--- a/${oldLabel}`, `+++ b/${newLabel}`];
  for (const [from, to] of ranges) {
    const slice = ops.slice(from, to + 1);
    const oldCount = slice.filter((op) => op.type !== "add").length;
    const newCount = slice.filter((op) => op.type !== "del").length;
    const start = positions[from];
    lines.push(`@@ -${start.oldLine},${oldCount} +${start.newLine},${newCount} @@`);
    for (const op of slice) {
      lines.push(`${op.type === "same" ? " " : op.type === "add" ? "+" : "-"}${op.line}`);
    }
  }
  return lines;
}

function countRows(lines: readonly string[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.startsWith("+++") || line.startsWith("---")) {
      continue;
    }
    if (line.startsWith("+")) {
      added += 1;
    } else if (line.startsWith("-")) {
      removed += 1;
    }
  }
  return { added, removed };
}

function blockOf(
  key: ModelPromptDiffBlockKey,
  beforePresent: boolean,
  afterPresent: boolean,
  lines: string[],
): ModelPromptDiffBlock {
  const counts = countRows(lines);
  const status: ModelPromptDiffBlock["status"] =
    !beforePresent && afterPresent
      ? "added"
      : beforePresent && !afterPresent
        ? "removed"
        : lines.length
          ? "changed"
          : "unchanged";
  return {
    key,
    label: BLOCK_LABELS[key],
    status,
    lines,
    added: counts.added,
    removed: counts.removed,
  };
}

function collapseInline(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function toolLine(tool: ModelPromptTool): string {
  const description = collapseInline(tool.description);
  return description ? `${tool.name} — ${description}` : tool.name;
}

function historyLine(entry: ModelPromptHistoryEntry): string {
  const length = entry.contentLength === undefined ? "?" : String(entry.contentLength);
  return `${entry.role} ${entry.messageId} (${length} chars)`;
}

function memoryLines(entry: ModelPromptMemory): string[] {
  const header = `# ${entry.id} · ${entry.label}`;
  return entry.content === undefined ? [header] : [header, ...splitTextLines(entry.content)];
}

/**
 * Block-structured diff of two model prompt versions. `system`, `tools` and
 * `history` render as unified diffs of their stable identities; `memory`
 * aligns by memory id and diffs each entry's content.
 */
export function diffModelPrompt(
  before: ModelPromptState,
  after: ModelPromptState,
): ModelPromptDiff {
  const systemBefore = before.system ? splitTextLines(before.system.text) : [];
  const systemAfter = after.system ? splitTextLines(after.system.text) : [];
  const systemLines = formatHunkedDiff(systemBefore, systemAfter, "system", "system");
  const systemBlock = blockOf(
    "system",
    before.system !== undefined,
    after.system !== undefined,
    systemLines,
  );

  const toolsBefore = (before.tools ?? []).map(toolLine);
  const toolsAfter = (after.tools ?? []).map(toolLine);
  const toolsLines = formatHunkedDiff(toolsBefore, toolsAfter, "tools", "tools");
  const toolsBlock = blockOf(
    "tools",
    before.tools !== undefined,
    after.tools !== undefined,
    toolsLines,
  );

  const historyBefore = (before.history ?? []).map(historyLine);
  const historyAfter = (after.history ?? []).map(historyLine);
  const historyLines = formatHunkedDiff(historyBefore, historyAfter, "history", "history");
  const historyBlock = blockOf(
    "history",
    before.history !== undefined,
    after.history !== undefined,
    historyLines,
  );

  const memoryBefore = new Map((before.memory ?? []).map((entry) => [entry.id, entry]));
  const memoryAfter = new Map((after.memory ?? []).map((entry) => [entry.id, entry]));
  const memoryLinesOut: string[] = [];
  for (const [id, entry] of memoryAfter) {
    const previous = memoryBefore.get(id);
    const lines = formatHunkedDiff(
      previous ? memoryLines(previous) : [],
      memoryLines(entry),
      `memory/${id}`,
      `memory/${id}`,
    );
    memoryLinesOut.push(...lines);
  }
  for (const [id, entry] of memoryBefore) {
    if (memoryAfter.has(id)) {
      continue;
    }
    memoryLinesOut.push(...formatHunkedDiff(memoryLines(entry), [], `memory/${id}`, `memory/${id}`));
  }
  const memoryBlock = blockOf(
    "memory",
    before.memory !== undefined,
    after.memory !== undefined,
    memoryLinesOut,
  );

  const blocks = [systemBlock, toolsBlock, historyBlock, memoryBlock];
  return {
    beforeVersion: before.version,
    afterVersion: after.version,
    changed: blocks.some((block) => block.status !== "unchanged"),
    blocks,
  };
}

/** Render a diff as git-diff style Markdown, one `diff` fence per changed block. */
export function modelPromptDiffToMarkdown(diff: ModelPromptDiff): string {
  const changedBlocks = diff.blocks.filter((block) => block.status !== "unchanged");
  if (!changedBlocks.length) {
    return `v${diff.beforeVersion} 与 v${diff.afterVersion} 的 prompt 状态相同。`;
  }
  const sections = changedBlocks.map((block) => {
    const badge =
      block.status === "added" ? "新增" : block.status === "removed" ? "移除" : `+${block.added} -${block.removed}`;
    return `#### ${block.label} · ${badge}\n\n${fenceCode(block.lines.join("\n"), "diff")}`;
  });
  return sections.join("\n\n");
}
