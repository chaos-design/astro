const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const {
  adaptZcodePayload,
} = require("../plugin/zcode-adapter.cjs");
const { createTraceEvent } = require("../plugin/trace-recorder.cjs");

function zcodePayload(overrides = {}) {
  return {
    agentName: "main",
    cwd: "/tmp/astro-zcode",
    hookEventName: "PostToolUse",
    mode: "yolo",
    sessionId: "zcode-session",
    timestamp: "2026-10-06T12:00:00.000Z",
    toolCallId: "call_001",
    toolInput: { command: "echo hi" },
    toolName: "Bash",
    toolResponse: "hi\n",
    traceId: "trace-1",
    turnId: "turn_1",
    ...overrides,
  };
}

test("normalizes ZCode camelCase fields onto canonical names", () => {
  const [adapted] = adaptZcodePayload(zcodePayload());

  assert.equal(adapted.toolUseId, "call_001");
  assert.deepEqual(adapted.tool_input, { command: "echo hi" });
  assert.equal(adapted.tool_response, "hi\n");
  // The native payload stays on the event for inspection.
  assert.equal(adapted.toolCallId, "call_001");
  assert.equal(adapted.hookEventName, "PostToolUse");
});

test("maps a Stop payload with response text to AgentMessage then Stop", () => {
  const payloads = adaptZcodePayload(
    zcodePayload({
      hookEventName: "Stop",
      responseText: "All checks passed.",
      responsePreview: "All checks passed.",
      stopHookActive: false,
      toolCallCount: 3,
    }),
  );

  assert.equal(payloads.length, 2);
  assert.equal(payloads[0].eventName, "AgentMessage");
  assert.equal(payloads[0].message, "All checks passed.");
  assert.equal(payloads[1].eventName, "Stop");
});

test("keeps a Stop without response text as a single Stop", () => {
  const payloads = adaptZcodePayload(
    zcodePayload({ hookEventName: "Stop", responseText: "" }),
  );

  assert.deepEqual(payloads.map((payload) => payload.eventName), ["Stop"]);
});

test("drops payloads that are not one of the seven ZCode events", () => {
  // ZCode has no Notification, SubagentStop, or PreCompact hooks; if one
  // ever reaches the adapter it is not a traceable lifecycle moment.
  assert.deepEqual(
    adaptZcodePayload(zcodePayload({ hookEventName: "Notification" })),
    [],
  );
  assert.deepEqual(adaptZcodePayload({}), []);
  assert.deepEqual(adaptZcodePayload(null), []);
});

test("records an adapted payload as a canonical zcode trace event", () => {
  const [adapted] = adaptZcodePayload(
    zcodePayload({ hookEventName: "PostToolUseFailure", isInterrupt: true }),
  );
  const event = createTraceEvent(adapted, { source: "zcode" });

  assert.equal(event.eventName, "PostToolUseFailure");
  assert.equal(event.nativeEventName, "PostToolUseFailure");
  assert.equal(event.source, "zcode");
  assert.equal(event.sessionId, "zcode-session");
  assert.equal(event.cwd, "/tmp/astro-zcode");
  assert.equal(event.toolName, "Bash");
  assert.equal(event.toolUseId, "call_001");
  assert.equal(event.status, "failed");
});

test("keeps the Markdown plan on an ExitPlanMode permission request", () => {
  // ZCode reports plan approval as PermissionRequest with toolName
  // ExitPlanMode. The adapter must pass toolInput.plan through untouched:
  // the capture side is not where the plan text gets lost.
  const plan = "# Plan\n\n## Step 1\n\nRun the test suite before merging.";
  const [adapted] = adaptZcodePayload(
    zcodePayload({
      hookEventName: "PermissionRequest",
      reason: "Tool ExitPlanMode requires user interaction",
      toolName: "ExitPlanMode",
      toolInput: {
        plan,
        allowedPrompts: [{ tool: "Bash", prompt: "run tests" }],
      },
      toolResponse: undefined,
    }),
  );
  const event = createTraceEvent(adapted, { source: "zcode" });

  assert.equal(event.eventName, "PermissionRequest");
  assert.equal(event.toolName, "ExitPlanMode");
  assert.equal(adapted.tool_input.plan, plan);
  assert.equal(event.payload.tool_input.plan, plan);
  assert.equal(
    event.payload.reason,
    "Tool ExitPlanMode requires user interaction",
  );
  assert.deepEqual(event.payload.tool_input.allowedPrompts, [
    { tool: "Bash", prompt: "run tests" },
  ]);
});

test("UserPromptSubmit payloads keep their prompt text", () => {
  const [adapted] = adaptZcodePayload(
    zcodePayload({
      hookEventName: "UserPromptSubmit",
      prompt: "Run the test suite",
      toolCallId: undefined,
      toolInput: undefined,
      toolResponse: undefined,
    }),
  );
  const event = createTraceEvent(adapted, { source: "zcode" });

  assert.equal(event.eventName, "UserPromptSubmit");
  assert.equal(adapted.prompt, "Run the test suite");
});

test("the ZCode adapter recovers transcript thinking before the host event", () => {
  // ZCode's thinking lives in the transcript its hook names, never in the
  // hook payload. The adapter bypasses the recorder's run(), so it must call
  // the same recovery the other hook-only clients get — before writing the
  // host event, so the LOG reads in the order the model produced it. Both the
  // canonical recorder and the portable plugin mirror must carry it.
  for (const file of [
    "plugin/zcode-adapter.cjs",
    "zcode-plugin/plugin/zcode-adapter.cjs",
  ]) {
    const source = readFileSync(join(__dirname, "..", file), "utf8");
    assert.match(source, /recorder\.recoverTranscriptEvents\(/);
    const recoverAt = source.indexOf("recorder.recoverTranscriptEvents(");
    const hostWriteAt = source.indexOf("appendTraceEvents(payloads");
    assert.ok(
      recoverAt >= 0 && hostWriteAt > recoverAt,
      `${file}: recovery must precede the host event write`,
    );
  }
});

test("ZCode rollout recovery yields reasoning, dedupes, and is incremental", () => {
  const { recoverZcodeRollout, payloadsFromEntry } = require("../plugin/zcode-rollout.cjs");
  const os = require("node:os");
  const path = require("node:path");
  const fs = require("node:fs");

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "astro-rollout-"));
  const rollDir = path.join(tmp, "rollout");
  fs.mkdirSync(rollDir);
  const target = path.join(rollDir, "model-io-sess_test.jsonl");
  fs.writeFileSync(target, [
    JSON.stringify({
      type: "model_io",
      requestId: "req-1",
      attempt: 1,
      completedAt: "2026-12-06T10:00:00.000Z",
      response: { reasoningText: "thinking one", text: "reply one" },
    }),
    JSON.stringify({
      type: "model_io",
      requestId: "req-2",
      attempt: 2,
      completedAt: "2026-12-06T10:01:00.000Z",
      response: { reasoningText: "thinking two", text: "" },
    }),
    JSON.stringify({ type: "other", response: {} }),
  ].join("\n") + "\n");
  const env = { ASTRO_ZCODE_ROLLOUT_DIR: rollDir };
  const stateDir = path.join(tmp, "state");

  const first = recoverZcodeRollout({ sessionId: "sess_test", environment: env, source: "zcode", stateDirectory: stateDir });
  assert.deepEqual(first.map((p) => p.eventName), [
    "Reasoning", "AgentMessage", "Reasoning",
  ]);
  assert.equal(first[0].payload.text, "thinking one");
  assert.equal(first[1].payload.message, "reply one");
  assert.equal(first[0].payload.recoveredFrom, "zcode-rollout");
  assert.ok(first[0].payload.messageId);

  // A second read of the unchanged file adds nothing.
  assert.deepEqual(
    recoverZcodeRollout({ sessionId: "sess_test", environment: env, source: "zcode", stateDirectory: stateDir }),
    [],
  );

  // A newly appended call is picked up incrementally.
  fs.appendFileSync(target, JSON.stringify({
    type: "model_io",
    requestId: "req-3",
    attempt: 1,
    completedAt: "2026-12-06T10:02:00.000Z",
    response: { reasoningText: "thinking three", text: "" },
  }) + "\n");
  const appended = recoverZcodeRollout({ sessionId: "sess_test", environment: env, source: "zcode", stateDirectory: stateDir });
  assert.equal(appended.length, 1);
  assert.equal(appended[0].payload.text, "thinking three");

  // Two id-less calls (a capture predating request ids) key off their capture
  // time, not one shared empty key: the second must survive the seen-key ring.
  fs.appendFileSync(target, [
    JSON.stringify({ type: "model_io", completedAt: "2026-12-06T10:03:00.000Z", response: { reasoningText: "thinking id-less one", text: "" } }),
    JSON.stringify({ type: "model_io", completedAt: "2026-12-06T10:04:00.000Z", response: { reasoningText: "thinking id-less two", text: "" } }),
  ].join("\n") + "\n");
  const idLess = recoverZcodeRollout({ sessionId: "sess_test", environment: env, source: "zcode", stateDirectory: stateDir });
  assert.deepEqual(
    idLess.map((payload) => [payload.eventName, payload.id, payload.payload.text]),
    [
      ["Reasoning", "zcode-rollout:sess_test:2026-12-06T10:03:00.000Z:reasoning", "thinking id-less one"],
      ["Reasoning", "zcode-rollout:sess_test:2026-12-06T10:04:00.000Z:reasoning", "thinking id-less two"],
    ],
  );
  // ...and the id-less keys stay deduped on a re-read.
  assert.deepEqual(
    recoverZcodeRollout({ sessionId: "sess_test", environment: env, source: "zcode", stateDirectory: stateDir }),
    [],
  );

  // A non-model_io entry and one with no artifacts yield nothing.
  assert.deepEqual(payloadsFromEntry({ type: "other", response: {} }, {
    sessionId: "s", cwd: null, source: "zcode", now: new Date().toISOString(),
  }), []);
});

test("ZCode rollout drains a tail larger than the old 8 MiB window", () => {
  const { recoverZcodeRollout } = require("../plugin/zcode-rollout.cjs");
  const os = require("node:os");
  const fsSync = require("node:fs");
  const path = require("node:path");
  const tmp = fsSync.mkdtempSync(path.join(os.tmpdir(), "astro-rollout-big-"));
  const rollDir = path.join(tmp, "rollout");
  fsSync.mkdirSync(rollDir);
  const target = path.join(rollDir, "model-io-sess_big.jsonl");
  // 10 MiB across ~20 calls: the old 8 MiB read stranded the final calls.
  const filler = "x".repeat(512 * 1024);
  const lines = Array.from({ length: 20 }, (_, index) => JSON.stringify({
    type: "model_io",
    requestId: `req-${index}`,
    attempt: 1,
    completedAt: `2026-12-06T10:${String(index).padStart(2, "0")}:00.000Z`,
    response: { reasoningText: `thinking ${index}:${filler}`, text: "" },
  }));
  fsSync.writeFileSync(target, lines.join("\n") + "\n");
  const payloads = recoverZcodeRollout({
    sessionId: "sess_big",
    environment: { ASTRO_ZCODE_ROLLOUT_DIR: rollDir },
    source: "zcode",
    stateDirectory: path.join(tmp, "state"),
  });
  assert.equal(payloads.length, 20);
  assert.equal(payloads.at(-1).payload.text, `thinking 19:${filler}`);
});

test("both ZCode adapter copies recover from the durable rollout", () => {
  for (const file of [
    "plugin/zcode-adapter.cjs",
    "zcode-plugin/plugin/zcode-adapter.cjs",
  ]) {
    const source = readFileSync(join(__dirname, "..", file), "utf8");
    assert.match(source, /recoverZcodeRollout\(/);
  }
});

test("ZCode subagent metadata and rollouts become attributed child sessions", () => {
  const { recoverZcodeSubagents } = require("../plugin/zcode-rollout.cjs");
  const os = require("node:os");
  const fs = require("node:fs");
  const path = require("node:path");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "astro-zcode-subagent-"));
  const agentsRoot = path.join(tmp, "agents");
  const rolloutDir = path.join(tmp, "rollout");
  const stateDir = path.join(tmp, "state");
  const parentId = "sess_parent";
  const childId = "sess_subagent_agent_child1";
  const agentDir = path.join(agentsRoot, parentId, "agent_child1");
  fs.mkdirSync(agentDir, { recursive: true });
  fs.mkdirSync(rolloutDir, { recursive: true });
  const outputFile = path.join(agentDir, "output.txt");
  const metadata = {
    agentId: "agent_child1",
    childSessionId: childId,
    parentSessionId: parentId,
    parentToolUseId: "call_agent_1",
    profileId: "general-purpose",
    description: "Interrogate PR46: DeepSeek capture",
    prompt: "Inspect the DeepSeek capture path",
    cwd: "/tmp/astro-zcode",
    status: "running",
    createdAt: "2026-12-30T13:08:38.283Z",
    updatedAt: "2026-12-30T13:08:38.283Z",
    outputFile,
  };
  fs.writeFileSync(
    path.join(agentDir, "metadata.json"),
    JSON.stringify(metadata),
  );
  fs.writeFileSync(
    path.join(rolloutDir, `model-io-${childId}.jsonl`),
    JSON.stringify({
      type: "model_io",
      requestId: "req-sub-1",
      attempt: 1,
      querySource: "subagent",
      sessionId: childId,
      completedAt: "2026-12-30T13:08:48.000Z",
      response: { reasoningText: "checking capture", text: "interim report" },
    }) + "\n",
  );
  const env = {
    ASTRO_ZCODE_AGENTS_DIR: agentsRoot,
    ASTRO_ZCODE_ROLLOUT_DIR: rolloutDir,
  };

  const first = recoverZcodeSubagents({
    sessionId: parentId,
    environment: env,
    source: "zcode",
    stateDirectory: stateDir,
  });
  const parentStart = first.find(
    (payload) => payload.eventName === "SubagentStart",
  );
  assert.equal(parentStart.sessionId, parentId);
  assert.equal(parentStart.payload.parentSessionId, parentId);
  assert.equal(parentStart.payload.subagentAgent, "general-purpose");
  assert.equal(parentStart.payload.subagentHandle, "agent_child1");
  assert.equal(parentStart.payload.subagentSessionId, childId);
  assert.equal(parentStart.payload.description, "Interrogate PR46: DeepSeek capture");
  assert.equal(parentStart.payload.prompt, "Inspect the DeepSeek capture path");

  const childEvents = first.filter((payload) => payload.sessionId === childId);
  assert.deepEqual(
    childEvents.map((payload) => payload.eventName),
    ["SessionStart", "UserPromptSubmit", "Reasoning", "AgentMessage"],
  );
  for (const event of childEvents) {
    assert.equal(event.payload.parentSessionId, parentId);
    assert.equal(event.payload.subagentSessionId, childId);
    assert.equal(event.parentId, parentId);
  }
  const childPrompt = childEvents.find((event) => event.eventName === "UserPromptSubmit");
  assert.equal(childPrompt.payload.prompt, "Interrogate PR46: DeepSeek capture");
  assert.equal(first.some((payload) => payload.eventName === "SubagentStop"), false);

  // A second read of unchanged metadata/rollout adds nothing.
  assert.deepEqual(
    recoverZcodeSubagents({
      sessionId: parentId,
      environment: env,
      source: "zcode",
      stateDirectory: stateDir,
    }),
    [],
  );

  // A terminal metadata status emits the parent SubagentStop mirror (with
  // the output file result) and closes the child session exactly once.
  fs.writeFileSync(outputFile, "Final child report");
  fs.writeFileSync(
    path.join(agentDir, "metadata.json"),
    JSON.stringify({
      ...metadata,
      status: "completed",
      completedAt: "2026-12-30T13:10:00.000Z",
      updatedAt: "2026-12-30T13:10:00.000Z",
    }),
  );
  const terminal = recoverZcodeSubagents({
    sessionId: parentId,
    environment: env,
    source: "zcode",
    stateDirectory: stateDir,
  });
  const parentStop = terminal.find(
    (payload) => payload.eventName === "SubagentStop",
  );
  assert.equal(parentStop.sessionId, parentId);
  assert.equal(parentStop.payload.result, "Final child report");
  assert.equal(parentStop.payload.subagentStatus, "completed");
  assert.equal(parentStop.payload.subagentSessionId, childId);
  const childStop = terminal.find(
    (payload) => payload.sessionId === childId && payload.eventName === "Stop",
  );
  assert.equal(childStop.payload.responseText, "Final child report");
  assert.deepEqual(
    recoverZcodeSubagents({
      sessionId: parentId,
      environment: env,
      source: "zcode",
      stateDirectory: stateDir,
    }),
    [],
  );

  // Failed metadata closes with StopFailure and the host error text.
  const failedDir = path.join(agentsRoot, parentId, "agent_failed");
  fs.mkdirSync(failedDir, { recursive: true });
  fs.writeFileSync(
    path.join(failedDir, "metadata.json"),
    JSON.stringify({
      ...metadata,
      agentId: "agent_failed",
      childSessionId: "sess_subagent_agent_failed",
      description: "Broken child",
      prompt: "Run broken task",
      status: "failed",
      error: "provider quota exhausted",
      outputFile: "",
      createdAt: "2026-12-30T13:11:00.000Z",
      completedAt: "2026-12-30T13:11:05.000Z",
    }),
  );
  const failed = recoverZcodeSubagents({
    sessionId: parentId,
    environment: env,
    source: "zcode",
    stateDirectory: stateDir,
  });
  const failedStop = failed.find(
    (payload) => payload.eventName === "StopFailure",
  );
  assert.equal(failedStop.sessionId, "sess_subagent_agent_failed");
  assert.equal(failedStop.payload.error, "provider quota exhausted");
  const failedParentStop = failed.find(
    (payload) =>
      payload.eventName === "SubagentStop" &&
      payload.sessionId === parentId &&
      payload.payload.subagentSessionId === "sess_subagent_agent_failed",
  );
  assert.equal(failedParentStop.payload.subagentStatus, "failed");
});

test("both ZCode adapter copies recover subagents from host metadata", () => {
  for (const file of [
    "plugin/zcode-adapter.cjs",
    "zcode-plugin/plugin/zcode-adapter.cjs",
  ]) {
    const source = readFileSync(join(__dirname, "..", file), "utf8");
    assert.match(source, /recoverZcodeSubagents\(/);
  }
});
