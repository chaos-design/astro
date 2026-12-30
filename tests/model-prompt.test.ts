import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  buildModelPromptSequences,
  diffModelPrompt,
  extractModelPromptState,
  modelPromptDiffToMarkdown,
  modelPromptStateToMarkdown,
  modelPromptSummary,
  parseChangeKinds,
  readModelPromptState,
  resolveModelPromptExecutedAt,
  type ModelPromptState,
} from "../src/lib/model-prompt.ts";
import { payloadToMarkdown } from "../src/lib/payload-markdown.ts";
import type { TraceEvent } from "../src/types/trace.ts";

function state(overrides: Partial<ModelPromptState> = {}): ModelPromptState {
  return {
    version: 1,
    parentVersion: null,
    change: { kind: "initial", inferred: false },
    system: { text: "You are Pi.\nFollow AGENTS.md." },
    tools: [
      { name: "bash", description: "Run a shell command." },
      { name: "read", description: "Read a file." },
    ],
    history: [
      { role: "user", messageId: "m-user-1", contentLength: 12 },
      { role: "assistant", messageId: "m-assistant-1", contentLength: 40 },
    ],
    ...overrides,
  };
}

function event(
  id: string,
  capturedAt: string,
  modelPrompt: unknown,
  extra: Record<string, unknown> = {},
): TraceEvent {
  return {
    schemaVersion: 2,
    id,
    capturedAt,
    source: "pi",
    sourceVersion: null,
    workspaceId: "w",
    sessionId: "s",
    turnId: null,
    parentId: null,
    eventName: "ModelPrompt",
    nativeEventName: "before_provider_request",
    toolUseId: null,
    toolName: null,
    cwd: null,
    status: null,
    sequence: null,
    payload: { modelPrompt, ...extra },
    locator: `trace://pi/s/${id}`,
  };
}

test("readModelPromptState parses the canonical segment and rejects unrelated payloads", () => {
  const parsed = readModelPromptState({
    modelPrompt: {
      version: 3,
      parentVersion: 2,
      executedAt: "2026-12-30T10:00:03.000Z",
      change: { kind: "system+tool", inferred: true },
      system: { text: "sys", source: "host-default" },
      tools: [{ name: "bash", description: "Run" }],
      history: [{ role: "user", messageId: "m1", contentLength: 5 }],
      memory: [{ id: "AGENTS.md", label: "AGENTS.md", content: "rules" }],
      postCompaction: true,
      compactEventId: "compact-1",
      requestMeta: { model: "gpt-test" },
      truncated: true,
      truncatedBytes: 4096,
    },
  });
  assert.ok(parsed);
  assert.equal(parsed.version, 3);
  assert.equal(parsed.parentVersion, 2);
  assert.deepEqual(parseChangeKinds(parsed.change.kind), ["system", "tool"]);
  assert.equal(parsed.change.inferred, true);
  assert.equal(parsed.postCompaction, true);
  assert.equal(parsed.compactEventId, "compact-1");
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.truncatedBytes, 4096);
  assert.equal(readModelPromptState({ prompt: "hello" }), null);
  assert.equal(readModelPromptState({ modelPrompt: { version: 1 } }), null);
  assert.equal(readModelPromptState(null), null);
});

test("executedAt falls back to capturedAt and marks the inference", () => {
  const host = state({ executedAt: "2026-12-30T10:00:01.000Z" });
  const hostEvent = event("e1", "2026-12-30T10:00:00.500Z", host);
  assert.deepEqual(resolveModelPromptExecutedAt(host, hostEvent), {
    at: "2026-12-30T10:00:01.000Z",
    inferred: false,
  });
  const inferred = state();
  const fallback = resolveModelPromptExecutedAt(inferred, hostEvent);
  assert.equal(fallback.at, "2026-12-30T10:00:00.500Z");
  assert.equal(fallback.inferred, true);
});

test("buildModelPromptSequences groups by agent and marks chain breaks", () => {
  const events = [
    event("e1", "2026-12-30T10:00:01.000Z", state({ version: 1, parentVersion: null })),
    event(
      "e2",
      "2026-12-30T10:00:02.000Z",
      state({ version: 2, parentVersion: 1, change: { kind: "history", inferred: true } }),
    ),
    event(
      "e3",
      "2026-12-30T10:00:04.000Z",
      state({ version: 4, parentVersion: 3, change: { kind: "tool", inferred: true } }),
    ),
    event(
      "e4",
      "2026-12-30T10:00:03.000Z",
      state({ version: 1, parentVersion: null }),
      { subagentSessionId: "child-1", subagentAgent: "explorer" },
    ),
  ];
  const sequences = buildModelPromptSequences(events);
  assert.equal(sequences.totalVersions, 4);
  assert.deepEqual(
    sequences.groups.map((group) => group.key),
    ["main", "child-1"],
  );
  const main = sequences.groups[0];
  assert.deepEqual(
    main.versions.map((version) => version.version),
    [1, 2, 4],
  );
  assert.equal(main.versions[0].chainBreakBefore, false);
  assert.equal(main.versions[1].chainBreakBefore, false);
  assert.equal(main.versions[2].chainBreakBefore, true);
  const child = sequences.groups[1];
  assert.equal(child.label, "explorer");
  assert.ok(child.versions[0].subagent);
});

test("subagent versions keep their own chain and SUB AGENT identity", () => {
  const attribution = { subagentSessionId: "child-9", subagentAgent: "reviewer" };
  const sequences = buildModelPromptSequences([
    event("m1", "2026-12-30T10:00:01.000Z", state({ version: 1, parentVersion: null })),
    event(
      "c1",
      "2026-12-30T10:00:02.000Z",
      state({ version: 1, parentVersion: null }),
      attribution,
    ),
    event("m2", "2026-12-30T10:00:03.000Z", state({ version: 2, parentVersion: 1, change: { kind: "tool", inferred: true } })),
    event(
      "c2",
      "2026-12-30T10:00:04.000Z",
      state({ version: 2, parentVersion: 1, change: { kind: "history", inferred: true } }),
      attribution,
    ),
  ]);
  const main = sequences.groups.find((group) => group.key === "main");
  const child = sequences.groups.find((group) => group.key === "child-9");
  assert.deepEqual(main?.versions.map((version) => version.version), [1, 2]);
  assert.deepEqual(child?.versions.map((version) => version.version), [1, 2]);
  assert.equal(child?.versions.every((version) => version.subagent?.name === "reviewer"), true);
  assert.equal(main?.versions.some((version) => version.subagent), false);
  // Each chain is contiguous: no false break from the other agent's versions.
  assert.equal(main?.versions.some((version) => version.chainBreakBefore), false);
  assert.equal(child?.versions.some((version) => version.chainBreakBefore), false);
});

test("diffModelPrompt reports system, tools, history and memory changes", () => {
  const before = state({
    version: 1,
    system: { text: "line one\nline two\nline three" },
    tools: [
      { name: "bash", description: "Run a shell command." },
      { name: "read", description: "Read a file." },
    ],
    history: [
      { role: "user", messageId: "m1", contentLength: 5 },
      { role: "assistant", messageId: "m2", contentLength: 20 },
    ],
    memory: [{ id: "AGENTS.md", label: "AGENTS.md", content: "rule a\nrule b" }],
  });
  const after = state({
    version: 2,
    system: { text: "line one\nline two changed\nline three" },
    tools: [
      { name: "bash", description: "Run a shell command." },
      { name: "write", description: "Write a file." },
    ],
    history: [{ role: "user", messageId: "m1", contentLength: 5 }],
    memory: [{ id: "AGENTS.md", label: "AGENTS.md", content: "rule a\nrule c" }],
  });
  const diff = diffModelPrompt(before, after);
  assert.equal(diff.changed, true);
  const byKey = Object.fromEntries(diff.blocks.map((block) => [block.key, block]));
  assert.equal(byKey.system.status, "changed");
  assert.ok(byKey.system.lines.includes("-line two"));
  assert.ok(byKey.system.lines.includes("+line two changed"));
  assert.equal(byKey.tools.status, "changed");
  assert.ok(byKey.tools.lines.some((line) => line.startsWith("-read —")));
  assert.ok(byKey.tools.lines.some((line) => line.startsWith("+write —")));
  assert.equal(byKey.history.status, "changed");
  assert.ok(byKey.history.lines.some((line) => line.startsWith("-assistant m2")));
  assert.equal(byKey.memory.status, "changed");
  assert.ok(byKey.memory.lines.includes("-rule b"));
  assert.ok(byKey.memory.lines.includes("+rule c"));
});

test("diffModelPrompt marks identical versions unchanged and added blocks as added", () => {
  const first = state({ version: 1 });
  const same = diffModelPrompt(first, state({ version: 2 }));
  assert.equal(same.changed, false);
  const added = diffModelPrompt(state({ version: 1, memory: undefined }), state({ version: 2, memory: [{ id: "m", label: "mem", content: "x" }] }));
  const memory = added.blocks.find((block) => block.key === "memory");
  assert.equal(memory?.status, "added");
  assert.ok(memory?.lines.includes("+x"));
});

test("diff markdown renders git-diff fences and never copies history bodies", () => {
  const diff = diffModelPrompt(
    state({ version: 1, history: [{ role: "assistant", messageId: "m1", contentLength: 10 }] }),
    state({ version: 2, history: [] }),
  );
  const markdown = modelPromptDiffToMarkdown(diff);
  assert.match(markdown, /```diff/);
  assert.match(markdown, /--- a\/history/);
  assert.match(markdown, /-assistant m1/);
  assert.doesNotMatch(markdown, /SECRET_RESULT_BODY/);
  const unchanged = modelPromptDiffToMarkdown(diffModelPrompt(state({ version: 1 }), state({ version: 2 })));
  assert.match(unchanged, /状态相同/);
});

test("state markdown keeps history anchored and shows truncation", () => {
  const markdown = modelPromptStateToMarkdown(
    state({
      version: 2,
      parentVersion: 1,
      change: { kind: "tool", inferred: true },
      postCompaction: true,
      truncated: true,
      truncatedBytes: 2048,
      system: { text: "system body", source: "host-default", truncated: true, truncatedBytes: 1024 },
      memory: [{ id: "AGENTS.md", label: "AGENTS.md", content: "rules" }],
      requestMeta: { model: "gpt-test" },
    }),
  );
  assert.match(markdown, /MODEL PROMPT v2/);
  assert.match(markdown, /parent v1/);
  assert.match(markdown, /post-compaction/);
  assert.match(markdown, /已截断/);
  assert.match(markdown, /\*\*System\*\* · source host-default/);
  assert.match(markdown, /\*\*Tools\*\* · 2/);
  assert.match(markdown, /\*\*History\*\* · 2 条（只锚定 messageId，正文在 Agent 视图可读）/);
  assert.match(markdown, /- user · `m-user-1` · 12 chars/);
  assert.match(markdown, /\*\*Memory\*\* · 1/);
  assert.doesNotMatch(markdown, /SECRET_RESULT_BODY/);
  assert.equal(modelPromptSummary(state({ version: 3, change: { kind: "system", inferred: true } })), "v3 · system · 推导");
});

test("extractModelPromptState only reads ModelPrompt payloads", () => {
  const promptEvent = event("e1", "2026-12-30T10:00:00.000Z", state());
  assert.ok(extractModelPromptState(promptEvent));
  const other: TraceEvent = { ...promptEvent, eventName: "AgentMessage", payload: { message: "hi" } };
  assert.equal(extractModelPromptState(other), null);
});

test("payloadToMarkdown renders the canonical modelPrompt segment as blocks", () => {
  const markdown = payloadToMarkdown({
    modelPrompt: state({
      version: 2,
      parentVersion: 1,
      change: { kind: "history", inferred: true },
      history: [{ role: "assistant", messageId: "m-assistant-1", contentLength: 40 }],
    }),
  });
  assert.match(markdown, /MODEL PROMPT v2/);
  assert.match(markdown, /\*\*System\*\*/);
  assert.match(markdown, /\*\*Tools\*\* · 2/);
  assert.match(markdown, /- `bash` — Run a shell command\./);
  assert.match(markdown, /\*\*History\*\* · 1 条/);
  assert.match(markdown, /- assistant · `m-assistant-1` · 40 chars/);
  assert.doesNotMatch(markdown, /SECRET_RESULT_BODY/);
  // Wrapped the way the inspector passes an atom tab's payload.
  const wrapped = payloadToMarkdown({ contract: { key: "x" }, captured: { modelPrompt: state() } });
  assert.match(wrapped, /MODEL PROMPT v1/);
  // An unrelated payload is not claimed as a snapshot.
  assert.doesNotMatch(
    payloadToMarkdown({ modelPrompt: { note: "not a snapshot" } }),
    /MODEL PROMPT/,
  );
});

test("real Pi capture fixture yields a two-version history change without result bodies", () => {
  const raw = JSON.parse(
    readFileSync(new URL("./fixtures/model-prompt/pi-real-capture-events.json", import.meta.url), "utf8"),
  ) as Array<{ id: string; capturedAt: string; payload: { modelPrompt: unknown } }>;
  const events = raw.map((item) => ({
    ...event(item.id, item.capturedAt, item.payload.modelPrompt),
    payload: item.payload,
  }));
  const sequences = buildModelPromptSequences(events);
  assert.equal(sequences.totalVersions, 2);
  const versions = sequences.groups[0].versions;
  assert.equal(versions[0].version, 1);
  assert.deepEqual(versions[0].changeKinds, ["initial"]);
  assert.equal(versions[1].version, 2);
  assert.deepEqual(versions[1].changeKinds, ["history"]);
  const diff = diffModelPrompt(versions[0].state, versions[1].state);
  const history = diff.blocks.find((block) => block.key === "history");
  assert.ok(history?.lines.some((line) => line.startsWith("+assistant h-")));
  assert.ok(history?.lines.some((line) => line.startsWith("+tool call_1")));
  assert.equal(diff.blocks.find((block) => block.key === "system")?.status, "unchanged");
  const markdown = modelPromptDiffToMarkdown(diff);
  assert.doesNotMatch(markdown, /SECRET_RESULT_BODY/);
  // The trimmed fixture marks truncation visibly.
  assert.match(modelPromptStateToMarkdown(versions[0].state), /已截断/);
});
