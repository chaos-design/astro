import assert from "node:assert/strict";
import test from "node:test";

import {
  isTerminalEventName,
  mapOpenCodeEvent,
  opencodeEventDirectory,
} from "../opencode-plugin/mapping.ts";

const session = "ses_test";

test("session.created starts a trace session", () => {
  assert.deepEqual(mapOpenCodeEvent({ type: "session.created", data: { sessionID: session } }), [
    { eventName: "SessionStart" },
  ]);
});

test("events without a session id are ignored", () => {
  assert.deepEqual(mapOpenCodeEvent({ type: "session.tool.called", data: {} }), []);
});

test("user inbox items become prompt submissions", () => {
  assert.deepEqual(
    mapOpenCodeEvent({
      type: "session.inbox.enqueued",
      data: { sessionID: session, item: { type: "user", payload: { text: "hi" } } },
    }),
    [{ eventName: "UserPromptSubmit", prompt: "hi" }],
  );
  assert.deepEqual(
    mapOpenCodeEvent({
      type: "session.inbox.enqueued",
      data: { sessionID: session, item: { type: "synthetic", payload: { text: "x" } } },
    }),
    [],
  );
});

test("tool name comes from the caller when the event omits it", () => {
  const [payload] = mapOpenCodeEvent(
    {
      type: "session.tool.called",
      data: { sessionID: session, id: "functions.shell:0", input: { command: "ls" } },
    },
    { toolName: "shell" },
  );
  assert.equal(payload?.toolName, "shell");
  assert.equal(payload?.toolUseId, "functions.shell:0");

  // session.tool.input.started only carries the name, so it is not traceable.
  assert.deepEqual(
    mapOpenCodeEvent({
      type: "session.tool.input.started",
      data: { sessionID: session, id: "functions.shell:0", name: "shell" },
    }),
    [],
  );
});

test("tool calls carry tool identity and payload", () => {
  assert.deepEqual(
    mapOpenCodeEvent({
      type: "session.tool.called",
      data: { sessionID: session, id: "call_1", name: "shell", input: { command: "ls" } },
    }),
    [
      {
        eventName: "PreToolUse",
        toolUseId: "call_1",
        toolName: "shell",
        tool_input: { command: "ls" },
      },
    ],
  );
});

test("a failed tool call is recorded with its error payload", () => {
  const payloads = mapOpenCodeEvent({
    type: "session.tool.failed",
    data: {
      sessionID: session,
      id: "call_2",
      name: "write",
      error: { type: "aborted", message: "The user declined this tool call" },
    },
  });
  assert.equal(payloads[0]?.eventName, "PostToolUseFailure");
  assert.equal(payloads[0]?.status, "failed");
  assert.equal(payloads[0]?.toolUseId, "call_2");
  assert.deepEqual(payloads[0]?.tool_response, {
    type: "aborted",
    message: "The user declined this tool call",
  });
});

test("tool progress and unknown tool events without errors are dropped", () => {
  assert.deepEqual(
    mapOpenCodeEvent({ type: "session.tool.progress", data: { sessionID: session } }),
    [],
  );
  assert.deepEqual(
    mapOpenCodeEvent({ type: "session.tool.input.started", data: { sessionID: session } }),
    [],
  );
});

test("a tool result with a non-zero exit code is marked failed", () => {
  const failed = mapOpenCodeEvent({
    type: "session.tool.success",
    data: {
      sessionID: session,
      id: "call_3",
      name: "shell",
      metadata: { exit: 1 },
      content: [{ type: "text", text: "boom" }],
    },
  });
  assert.equal(failed[0]?.eventName, "PostToolUse");
  assert.equal(failed[0]?.status, "failed");

  const ok = mapOpenCodeEvent({
    type: "session.tool.success",
    data: { sessionID: session, id: "call_4", metadata: { exit: 0 } },
  });
  assert.equal(ok[0]?.status, undefined);
});

test("a successful tool without an exit code is not marked failed", () => {
  // read / write / grep and friends never carry metadata.exit. Their success
  // event must stay a clean PostToolUse, not a red failed step.
  for (const data of [
    { sessionID: session, id: "read_1", name: "read" },
    { sessionID: session, id: "grep_1", name: "grep", metadata: {} },
  ]) {
    const result = mapOpenCodeEvent({ type: "session.tool.success", data });
    assert.equal(result[0]?.eventName, "PostToolUse");
    assert.equal(result[0]?.status, undefined, JSON.stringify(data));
  }
  const exitZero = mapOpenCodeEvent({
    type: "session.tool.success",
    data: { sessionID: session, id: "shell_1", metadata: { exit: 0 } },
  });
  assert.equal(exitZero[0]?.status, undefined);
});

test("a finished step ends the run, a tool-call step does not", () => {
  assert.deepEqual(
    mapOpenCodeEvent({
      type: "session.step.ended",
      data: { sessionID: session, finish: "stop" },
    }),
    [{ eventName: "Stop" }],
  );
  assert.deepEqual(
    mapOpenCodeEvent({
      type: "session.step.ended",
      data: { sessionID: session, finish: "tool-calls" },
    }),
    [],
  );
  assert.deepEqual(
    mapOpenCodeEvent({
      type: "session.step.ended",
      data: { sessionID: session, finish: "length" },
    }),
    [{ eventName: "Stop" }],
    "length is a finish reason, not a failed turn",
  );
});

test("durable events resolve their location from every host spelling", () => {
  // session.text.* / session.step.* carry no location envelope: losing this
  // fallback dropped the main agent's text when the plugin loaded late.
  assert.equal(
    opencodeEventDirectory({ data: { info: { location: { directory: "/work" } } } }),
    "/work",
  );
  assert.equal(
    opencodeEventDirectory(
      { data: { sessionID: session } },
      "/remembered",
    ),
    "/remembered",
  );
  assert.equal(
    opencodeEventDirectory({ location: { directory: "/envelope" } }, "/old"),
    "/envelope",
  );
  assert.equal(opencodeEventDirectory({ data: {} }), "");
});

test("stream deltas and usage updates are not traceable events", () => {
  for (const type of [
    "session.text.delta",
    "session.reasoning.delta",
    "session.usage.updated",
    "session.step.streamed",
    "server.connected",
  ]) {
    assert.deepEqual(mapOpenCodeEvent({ type, data: { sessionID: session } }), [], type);
  }
});

test("permission requests and rejections map to canonical names", () => {
  const asked = mapOpenCodeEvent({
    type: "permission.asked",
    data: {
      sessionID: session,
      id: "per_1",
      action: "external_directory",
      resources: ["/etc/*"],
      source: { type: "tool", id: "functions.write:2" },
    },
  });
  assert.equal(asked[0]?.eventName, "PermissionRequest");
  assert.equal(asked[0]?.toolUseId, "functions.write:2");

  const denied = mapOpenCodeEvent({
    type: "permission.replied",
    data: { sessionID: session, requestID: "per_1", reply: "reject" },
  });
  assert.equal(denied[0]?.eventName, "PermissionDenied");

  assert.deepEqual(
    mapOpenCodeEvent({
      type: "permission.replied",
      data: { sessionID: session, requestID: "per_1", reply: "once" },
    }),
    [],
  );
});

test("a failed step is recoverable, not a terminal turn failure", () => {
  // OpenCode keeps the loop running after a failed / declined step (a declined
  // tool even emits both step.failed and execution.interrupted). Mapping either
  // to Interrupt/StopFailure froze the prompt at that event in the console:
  // error capsule, no Live, while text kept arriving. The tool-scoped failure
  // is non-terminal; the real end comes from step.ended / session.deleted.
  for (const error of [
    { type: "aborted", message: "Step interrupted" },
    { type: "provider", message: "500" },
  ]) {
    const failure = mapOpenCodeEvent({
      type: "session.step.failed",
      data: { sessionID: session, error },
    });
    assert.equal(failure[0]?.eventName, "PostToolUseFailure");
    assert.equal(failure[0]?.status, "failed");
    assert.equal(isTerminalEventName(failure[0]?.eventName ?? ""), false);
  }
});

test("terminal event names are recognizable for deduplication", () => {
  assert.equal(isTerminalEventName("Stop"), true);
  assert.equal(isTerminalEventName("StopFailure"), true);
  assert.equal(isTerminalEventName("Interrupt"), true);
  assert.equal(isTerminalEventName("PreToolUse"), false);
});

test("compaction maps to the canonical compact events", () => {
  assert.deepEqual(
    mapOpenCodeEvent({
      type: "session.compaction.started",
      data: { sessionID: session, reason: "manual", inputID: "msg_1" },
    }),
    [{ eventName: "PreCompact", reason: "manual" }],
  );
  const ended = mapOpenCodeEvent({
    type: "session.compaction.ended",
    data: { sessionID: session, reason: "manual", text: "## Objective" },
  });
  assert.equal(ended[0]?.eventName, "PostCompact");
  assert.equal(ended[0]?.message, "## Objective");

  const failed = mapOpenCodeEvent({
    type: "session.compaction.failed",
    data: { sessionID: session, error: { type: "provider", message: "500" } },
  });
  assert.equal(failed[0]?.eventName, "PostCompact");
  assert.equal(failed[0]?.status, "failed");

  // Streaming deltas carry no trajectory meaning.
  assert.deepEqual(
    mapOpenCodeEvent({
      type: "session.compaction.delta",
      data: { sessionID: session, text: "##" },
    }),
    [],
  );
});

test("events with unverified payloads stay unmapped", () => {
  for (const type of [
    "session.idle",
    "session.instructions.updated",
    "session.inbox.delivered",
    "session.message.content.updated",
  ]) {
    assert.deepEqual(mapOpenCodeEvent({ type, data: { sessionID: session } }), [], type);
  }
});

test("a step start records the model it begins on", () => {
  const [payload] = mapOpenCodeEvent({
    type: "session.step.started",
    data: { sessionID: session, model: { id: "gpt-5.1" } },
  });
  assert.equal(payload?.eventName, "Notification");
  assert.equal(payload?.message, "step started (gpt-5.1)");
  // The structured key is what the console reads; the message stays for logs.
  assert.equal(payload?.model, "gpt-5.1");
});

test("a step start without a model falls back to the unknown marker", () => {
  const [payload] = mapOpenCodeEvent({
    type: "session.step.started",
    data: { sessionID: session },
  });
  assert.equal(payload?.message, "step started (unknown)");
  assert.equal(payload?.model, undefined);
});

test("terminal lifecycle events map to canonical names", () => {
  assert.deepEqual(
    mapOpenCodeEvent({ type: "session.reasoning.ended", data: { sessionID: session, text: "why" } }),
    [{ eventName: "Reasoning", message: "why" }],
  );
  assert.deepEqual(
    mapOpenCodeEvent({ type: "session.text.ended", data: { sessionID: session, text: "done" } }),
    [{ eventName: "AgentMessage", message: "done" }],
  );
  // Real OpenCode text events carry assistantMessageID + ordinal (a text
  // part identity), not the internal messageID/partID processor fields.
  assert.deepEqual(
    mapOpenCodeEvent({
      type: "session.text.ended",
      data: {
        sessionID: session,
        assistantMessageID: "m1",
        ordinal: 0,
        text: "done",
      },
    }),
    [{ eventName: "AgentMessage", message: "done", messageId: "m1:0" }],
  );
  assert.deepEqual(
    mapOpenCodeEvent({
      type: "session.execution.interrupted",
      data: { sessionID: session, reason: "user" },
    }),
    [
      {
        eventName: "PostToolUseFailure",
        status: "failed",
        error: { message: "user" },
      },
    ],
    "an interrupted execution is still recoverable while the loop continues",
  );
  assert.deepEqual(
    mapOpenCodeEvent({ type: "session.deleted", data: { sessionID: session } }),
    [{ eventName: "SessionEnd" }],
  );
});
test("a recoverable step failure cannot terminate a still-running prompt", () => {
  // The exact sequence OpenCode emits when a tool is declined: step.failed,
  // execution.interrupted, then the loop keeps going and ends with a normal
  // step.ended. The console must never show a terminal error capsule for it.
  const events = [
    { type: "session.step.failed", data: { sessionID: session, error: { type: "declined", message: "user declined" } } },
    { type: "session.execution.interrupted", data: { sessionID: session, reason: "user" } },
    { type: "session.text.ended", data: { sessionID: session, text: "继续", assistantMessageID: "m1", ordinal: 0 } },
    { type: "session.step.ended", data: { sessionID: session, finish: "stop" } },
  ];
  const mapped = events.flatMap((event) => mapOpenCodeEvent(event));
  assert.deepEqual(mapped.at(-1)?.eventName, "Stop");
  for (const event of mapped.slice(0, -1)) {
    assert.notEqual(event.eventName, "Interrupt");
    assert.notEqual(event.eventName, "StopFailure");
  }
});
