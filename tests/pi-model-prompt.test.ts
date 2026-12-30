import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  createPiModelPromptTracker,
  MODEL_PROMPT_SYSTEM_MAX_BYTES,
  normalizeProviderPayload,
} from "../pi-plugin/model-prompt.ts";

const fixtureDir = new URL("./fixtures/model-prompt/", import.meta.url);

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(name, fixtureDir), "utf8"));
}

test("normalizes an OpenAI chat provider payload", () => {
  const normalized = normalizeProviderPayload(fixture("pi-openai-chat-request.json"));
  assert.ok(normalized);
  assert.equal(
    normalized.system?.text,
    "You are Pi, a coding agent.\nFollow the repository AGENTS.md.",
  );
  assert.deepEqual(normalized.tools, [
    { name: "bash", description: "Run a shell command in the workspace." },
    { name: "read", description: "Read a file from disk." },
  ]);
  assert.deepEqual(
    normalized.history?.map((entry) => [entry.role, entry.contentLength > 0]),
    [
      ["user", true],
      ["assistant", true],
      ["tool", true],
    ],
  );
  assert.ok(normalized.history?.[0].messageId.startsWith("h-"));
  assert.equal(normalized.history?.[2].messageId, "call_1");
  assert.deepEqual(normalized.requestMeta, { model: "gpt-test" });
  assert.equal("memory" in normalized, false);
});

test("normalizes an Anthropic messages provider payload", () => {
  const normalized = normalizeProviderPayload(fixture("pi-anthropic-request.json"));
  assert.ok(normalized);
  assert.equal(
    normalized.system?.text,
    "You are Pi, a coding agent.\n\nFollow the repository AGENTS.md.",
  );
  assert.deepEqual(normalized.tools?.map((tool) => tool.name), ["bash", "read"]);
  assert.equal(normalized.history?.length, 3);
  assert.deepEqual(normalized.history?.map((entry) => entry.role), [
    "user",
    "assistant",
    "user",
  ]);
});

test("history entries never carry the message body", () => {
  const normalized = normalizeProviderPayload({
    model: "m",
    messages: [
      { role: "system", content: "sys" },
      { role: "user", content: "SECRET_USER_BODY" },
      { role: "assistant", content: "SECRET_ASSISTANT_BODY" },
      { role: "tool", tool_call_id: "call-1", content: "SECRET_TOOL_BODY" },
    ],
  });
  assert.ok(normalized?.history);
  const serialized = JSON.stringify(normalized.history);
  assert.doesNotMatch(serialized, /SECRET_/);
  assert.deepEqual(normalized.history[2], {
    role: "tool",
    messageId: "call-1",
    contentLength: "SECRET_TOOL_BODY".length,
  });
});

test("host context files become memory and the chained system prompt is the fallback", () => {
  const normalized = normalizeProviderPayload(
    { model: "m", messages: [{ role: "user", content: "hi" }] },
    {
      systemPrompt: "host system prompt",
      contextFiles: [{ path: "/repo/AGENTS.md", content: "rule one" }],
    },
  );
  assert.ok(normalized);
  assert.equal(normalized.system?.text, "host system prompt");
  assert.deepEqual(normalized.memory, [
    { id: "/repo/AGENTS.md", label: "AGENTS.md", content: "rule one" },
  ]);
});

test("truncation is visible and bounded", () => {
  const huge = "x".repeat(MODEL_PROMPT_SYSTEM_MAX_BYTES + 100);
  const normalized = normalizeProviderPayload({
    model: "m",
    system: huge,
    messages: [{ role: "user", content: "hi" }],
  });
  assert.ok(normalized?.system?.truncated);
  assert.equal(normalized.system.truncatedBytes, 100);
  assert.equal(normalized.truncated, true);
  assert.equal(normalized.truncatedBytes, 100);
});

test("returns null when the payload exposes nothing prompt-shaped", () => {
  assert.equal(normalizeProviderPayload(null), null);
  assert.equal(normalizeProviderPayload({ model: "m" }), null);
  assert.equal(normalizeProviderPayload({ model: "m", messages: [] }), null);
});

test("tracker emits one version per change point and derives change kinds", () => {
  const tracker = createPiModelPromptTracker();
  const base = fixture("pi-openai-chat-request.json") as Record<string, unknown>;

  const first = tracker.observeProviderRequest("s1", base);
  assert.ok(first);
  assert.equal(first.eventName, "ModelPrompt");
  assert.equal(first.id, "pi-model-prompt-s1-1");
  assert.equal(first.modelPrompt.version, 1);
  assert.equal(first.modelPrompt.parentVersion, null);
  assert.deepEqual(first.modelPrompt.change, { kind: "initial", inferred: false });

  // Same payload: no new version.
  assert.equal(tracker.observeProviderRequest("s1", base), null);

  // Tool description change.
  const changedTools = structuredClone(base) as { tools: Array<{ function: { description: string } }> };
  changedTools.tools[0].function.description = "Run a shell command, updated.";
  const second = tracker.observeProviderRequest("s1", changedTools);
  assert.ok(second);
  assert.equal(second.modelPrompt.version, 2);
  assert.equal(second.modelPrompt.parentVersion, 1);
  assert.deepEqual(second.modelPrompt.change, { kind: "tool", inferred: true });

  // History change.
  const changedHistory = structuredClone(changedTools) as { messages: unknown[] };
  changedHistory.messages.push({ role: "user", content: "another turn" });
  const third = tracker.observeProviderRequest("s1", changedHistory);
  assert.ok(third);
  assert.deepEqual(third.modelPrompt.change, { kind: "history", inferred: true });

  // System change.
  const changedSystem = structuredClone(changedHistory) as { messages: Array<{ role: string; content: string }> };
  changedSystem.messages[0].content = "You are Pi, updated.";
  const fourth = tracker.observeProviderRequest("s1", changedSystem);
  assert.ok(fourth);
  assert.deepEqual(fourth.modelPrompt.change, { kind: "system", inferred: true });
});

test("tracker skips Pi's own compaction request and marks the next version post-compaction", () => {
  const tracker = createPiModelPromptTracker();
  const base = fixture("pi-anthropic-request.json") as Record<string, unknown>;
  assert.ok(tracker.observeProviderRequest("s1", base));
  tracker.noteBeforeCompact("s1");
  // The summarization request while compacting is not a conversation version.
  assert.equal(
    tracker.observeProviderRequest("s1", {
      model: "claude-test",
      system: "summarize",
      messages: [{ role: "user", content: "summarize this" }],
    }),
    null,
  );
  tracker.noteCompact("s1", "compact-1");
  const compacted = structuredClone(base) as { messages: unknown[] };
  compacted.messages = [compacted.messages[0]];
  const next = tracker.observeProviderRequest("s1", compacted);
  assert.ok(next);
  assert.equal(next.modelPrompt.postCompaction, true);
  assert.equal(next.modelPrompt.compactEventId, "compact-1");
  assert.deepEqual(next.modelPrompt.change, { kind: "history", inferred: true });
  // The flag applies to the first post-compaction version only.
  const after = structuredClone(compacted) as { messages: unknown[] };
  after.messages.push({ role: "user", content: "next" });
  const following = tracker.observeProviderRequest("s1", after);
  assert.ok(following);
  assert.equal(following.modelPrompt.postCompaction, undefined);
});

test("tracker keeps one chain per origin session and attaches memory from host context", () => {
  const tracker = createPiModelPromptTracker();
  const payload = { model: "m", messages: [{ role: "user", content: "hi" }] };
  tracker.noteHostContext("child-1", {
    systemPrompt: "child system",
    systemPromptOptions: {
      contextFiles: [{ path: "/repo/CLAUDE.md", content: "child rules" }],
    },
  });
  const childFirst = tracker.observeProviderRequest("child-1", payload);
  const mainFirst = tracker.observeProviderRequest("main-1", payload);
  assert.ok(childFirst);
  assert.ok(mainFirst);
  assert.equal(childFirst.modelPrompt.version, 1);
  assert.equal(mainFirst.modelPrompt.version, 1);
  assert.equal(childFirst.modelPrompt.memory?.[0].label, "CLAUDE.md");
  assert.equal(mainFirst.modelPrompt.memory, undefined);
});
