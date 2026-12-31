import assert from "node:assert/strict";
import test from "node:test";
import {
  buildFlow,
  buildHarnessFlow,
  buildPairDurations,
  buildPairLinks,
  buildSessionPromptRuns,
  buildSessions,
  extractRunModel,
  formatDuration,
  formatLogSequence,
  getEventSummary,
  getExecutionInstruction,
  isPairLinkInWindow,
  getFlowNodeIdForEvent,
  getPromptInput,
  getSessionTitle,
  getSessionDisplayState,
  getSessionDuration,
  getSubagentAttribution,
  getToolCallCommand,
  getToolCallInputs,
  getToolCallInvocation,
  parseImportedTrace,
  searchTraceEvents,
} from "../src/lib/trace-model.ts";
import { buildTraceTurnIndex } from "../src/lib/trajectory-model.ts";
import { createDemoEvents } from "./helpers/demo-fixture.ts";

test("resolves subagent attribution from payload or envelope spellings", () => {
  const [event] = createDemoEvents(Date.now());
  assert.equal(getSubagentAttribution(event), null);

  const inPayload = {
    ...event,
    payload: {
      ...event.payload,
      subagentSessionId: "child-1",
      subagentAgent: "general-purpose",
      parentSessionId: "main",
    },
  };
  assert.deepEqual(getSubagentAttribution(inPayload), {
    origin: "child-1",
    name: "general-purpose",
    parentSessionId: "main",
    subagentSessionId: "child-1",
    handle: null,
  });

  const inEnvelope = Object.assign({}, event, { subagentHandle: "fork-2" });
  assert.deepEqual(getSubagentAttribution(inEnvelope), {
    origin: "fork-2",
    name: "fork-2",
    parentSessionId: null,
    subagentSessionId: null,
    handle: "fork-2",
  });

  const byParent = {
    ...event,
    parentId: "main",
    payload: { ...event.payload, subagentAgent: undefined },
  };
  assert.deepEqual(getSubagentAttribution(byParent), {
    origin: "main",
    name: null,
    parentSessionId: null,
    subagentSessionId: null,
    handle: null,
  });
});

test("immutable event helpers reuse their derived objects across batches", () => {
  const sample = createDemoEvents(Date.now());
  const event = sample.find((item) => item.eventName === "PreToolUse") ?? sample[0];
  const attributed = {
    ...event,
    payload: { ...(event.payload ?? {}), subagentSessionId: "child-cache" },
  };
  assert.equal(getSubagentAttribution(attributed), getSubagentAttribution(attributed));
  assert.equal(getToolCallCommand(event), getToolCallCommand(event));
  assert.equal(getToolCallInputs(event), getToolCallInputs(event));
  // A paired lookup stays distinct from the standalone one.
  assert.notEqual(getToolCallInputs(event, attributed), getToolCallInputs(event));
});

test("groups events by session and calculates duration", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const sessions = buildSessions(events);

  assert.equal(sessions.length, 1);
  // The sample's AskUserQuestion lifecycle is a fifth closed tool pair.
  assert.equal(sessions[0].toolCount, 5);
  assert.equal(sessions[0].status, "complete");
  assert.equal(sessions[0].duration, 9200);
});

test("only marks explicitly ended or interrupted sessions as terminated", () => {
  const base = {
    source: "trae",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
    payload: {},
  };
  const sessions = buildSessions([
    {
      ...base,
      id: "old-start",
      sessionId: "old",
      eventName: "SessionStart",
      capturedAt: "2026-09-08T08:00:00.000Z",
    },
    {
      ...base,
      id: "new-start",
      sessionId: "new",
      eventName: "SessionStart",
      capturedAt: "2026-09-08T09:00:00.000Z",
    },
    {
      ...base,
      id: "new-end",
      sessionId: "new",
      eventName: "SessionEnd",
      capturedAt: "2026-09-08T09:01:00.000Z",
    },
  ]);

  assert.equal(sessions.find((session) => session.id === "old")?.status, "active");
  assert.equal(sessions.find((session) => session.id === "new")?.status, "terminated");
});

test("classifies question and rate-limit hooks as waiting, authorization as active", () => {
  const base = {
    source: "claude",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
  };
  const session = (sessionId: string, terminal: Record<string, unknown>) => [
    {
      ...base,
      id: `${sessionId}-prompt`,
      sessionId,
      eventName: "UserPromptSubmit",
      capturedAt: "2026-09-08T08:00:00.000Z",
      payload: { prompt: "Continue" },
    },
    {
      ...base,
      id: `${sessionId}-state`,
      sessionId,
      capturedAt: "2026-09-08T08:00:01.000Z",
      ...terminal,
    },
  ];
  const sessions = buildSessions([
    ...session("permission", {
      eventName: "PermissionRequest",
      payload: {
        tool_name: "AskUserQuestion",
        tool_input: { questions: [{ question: "A or B?" }] },
      },
    }),
    ...session("authorization", {
      eventName: "PermissionRequest",
      payload: { tool_name: "Bash", tool_input: { command: "ls" } },
    }),
    ...session("rate-limit", {
      eventName: "StopFailure",
      status: "failed",
      payload: { reason: "rate_limit", retry_after: 3 },
    }),
    ...session("auth-failure", {
      eventName: "StopFailure",
      status: "failed",
      payload: { reason: "authentication_failed" },
    }),
  ]);

  assert.equal(
    sessions.find((item) => item.id === "permission")?.status,
    "waiting",
  );
  assert.equal(
    sessions.find((item) => item.id === "authorization")?.status,
    "active",
  );
  assert.equal(
    sessions.find((item) => item.id === "rate-limit")?.status,
    "waiting",
  );
  assert.equal(
    sessions.find((item) => item.id === "auth-failure")?.status,
    "failed",
  );
});

test("derives pending status from each agent's waiting-events config", () => {
  const base = {
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
  };
  const buildSession = (source: string, sessionId: string) =>
    buildSessions([
      {
        ...base,
        source,
        id: `${sessionId}-prompt`,
        sessionId,
        eventName: "UserPromptSubmit",
        capturedAt: "2026-09-08T08:00:00.000Z",
        payload: { prompt: "Continue" },
      },
      {
        ...base,
        source,
        id: `${sessionId}-wait`,
        sessionId,
        eventName: "Elicitation",
        capturedAt: "2026-09-08T08:00:01.000Z",
        payload: { message: "Choose an option" },
      },
    ])[0];

  // ZCode cannot capture Elicitation: its config only treats
  // PermissionRequest as a pending signal, so this run stays active.
  assert.equal(buildSession("zcode", "zcode-elicit").status, "active");
  // Claude uses the default waiting signals: Elicitation marks it pending.
  assert.equal(buildSession("claude", "claude-elicit").status, "waiting");
});

test("returns a waiting session to active when execution resumes", () => {
  const events = [
    {
      source: "workbuddy",
      workspaceId: "workspace",
      sessionId: "waiting-session",
      id: "prompt",
      eventName: "UserPromptSubmit",
      capturedAt: "2026-09-08T08:00:00.000Z",
      payload: { prompt: "Continue" },
    },
    {
      source: "workbuddy",
      workspaceId: "workspace",
      sessionId: "waiting-session",
      id: "waiting",
      eventName: "Elicitation",
      capturedAt: "2026-09-08T08:00:01.000Z",
      payload: { message: "Choose an option" },
    },
    {
      source: "workbuddy",
      workspaceId: "workspace",
      sessionId: "waiting-session",
      id: "resumed",
      eventName: "ElicitationResult",
      capturedAt: "2026-09-08T08:00:02.000Z",
      payload: { message: "Approved" },
    },
  ];

  assert.equal(buildSessions(events)[0].status, "active");
});

test("reactivates a session when a new prompt follows a completed turn", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const nextPrompt = {
    ...events[1],
    id: "next-prompt",
    capturedAt: new Date(2_000_000_001_000).toISOString(),
    payload: { prompt: "Continue" },
  };

  assert.equal(buildSessions([...events, nextPrompt])[0].status, "active");
});

test("classifies the first and follow-up prompts within one session", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const firstPrompt = events.find(
    (event) => event.eventName === "UserPromptSubmit",
  );
  assert.ok(firstPrompt);
  const nextPrompt = {
    ...firstPrompt,
    id: "follow-up-prompt",
    capturedAt: new Date(2_000_000_001_000).toISOString(),
    payload: { prompt: "Continue with the second request." },
  };

  const session = buildSessions([...events, nextPrompt])[0];
  const promptRuns = buildSessionPromptRuns(session);

  assert.deepEqual(
    promptRuns.map(({ prompt, index, role, title, status }) => ({
      id: prompt.id,
      index,
      role,
      title,
      status,
    })),
    [
      {
        id: firstPrompt.id,
        index: 0,
        role: "initial",
        title: "Trace this agent run and render the execution topology.",
        status: "complete",
      },
      {
        id: "follow-up-prompt",
        index: 1,
        role: "follow-up",
        title: "Continue with the second request.",
        status: "active",
      },
    ],
  );
  assert.equal(promptRuns[0].events.at(-1)?.eventName, "Stop");
  assert.deepEqual(
    promptRuns[1].events.map((event) => event.id),
    ["follow-up-prompt"],
  );
});

test("splits every prompt into an isolated full-flow event range", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const firstPrompt = events.find(
    (event) => event.eventName === "UserPromptSubmit",
  );
  const toolStart = events.find(
    (event) => event.eventName === "PreToolUse",
  );
  assert.ok(firstPrompt);
  assert.ok(toolStart);
  const followUp = {
    ...firstPrompt,
    id: "follow-up-without-stop",
    capturedAt: new Date(
      Date.parse(toolStart.capturedAt) + 1_000,
    ).toISOString(),
    payload: { prompt: "Start the next complete flow." },
  };
  const followUpResult = {
    ...events.at(-1)!,
    id: "follow-up-result",
    capturedAt: new Date(
      Date.parse(followUp.capturedAt) + 1_000,
    ).toISOString(),
    eventName: "Stop",
    payload: { last_assistant_message: "Second flow complete." },
  };
  const session = buildSessions([
    firstPrompt,
    toolStart,
    followUp,
    followUpResult,
  ])[0];

  const promptRuns = buildSessionPromptRuns(session);

  assert.deepEqual(
    promptRuns.map((run) => ({
      events: run.events.map((event) => event.id),
      status: run.status,
      toolCount: run.toolCount,
    })),
    [
      {
        events: [firstPrompt.id, toolStart.id],
        status: "complete",
        toolCount: 1,
      },
      {
        events: ["follow-up-without-stop", "follow-up-result"],
        status: "complete",
        toolCount: 0,
      },
    ],
  );
});

test("reads the run model from every client payload shape", () => {
  const base = {
    source: "pi",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
    sessionId: "model-run",
  };
  const runModel = (
    ...events: Array<{
      eventName?: string;
      payload?: Record<string, unknown>;
    }>
  ) =>
    buildSessionPromptRuns(
      buildSessions([
        {
          ...base,
          id: "model-prompt",
          eventName: "UserPromptSubmit",
          capturedAt: "2026-09-08T08:00:00.000Z",
          payload: { prompt: "Go" },
        },
        ...events.map((event, index) => ({
          ...base,
          id: `model-event-${index}`,
          eventName: "AgentMessage",
          capturedAt: `2026-09-08T08:00:0${index + 1}.000Z`,
          ...event,
        })),
        {
          ...base,
          id: "model-stop",
          eventName: "Stop",
          capturedAt: "2026-09-08T08:01:00.000Z",
          payload: {},
        },
      ])[0],
    )[0]?.model;

  // pi reports the model and provider as sibling payload keys.
  assert.equal(
    runModel({
      payload: { model: "claude-sonnet-4-5", provider: "anthropic" },
    }),
    "anthropic/claude-sonnet-4-5",
  );
  // deepseek reports the model as a source object.
  assert.equal(
    runModel({
      payload: {
        model: { kind: "model", provider: "deepseek", model: "v4" },
      },
    }),
    "deepseek/v4",
  );
  // A mid-run model switch shows the newest observation.
  assert.equal(
    runModel(
      { payload: { model: "gpt-5.1" } },
      { payload: { model: "gpt-5.2" } },
    ),
    "gpt-5.2",
  );
});

test("reads legacy model messages from notifications", () => {
  const base = {
    source: "opencode",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
    sessionId: "model-run",
  };
  const runModel = (payload: Record<string, unknown>) =>
    buildSessionPromptRuns(
      buildSessions([
        {
          ...base,
          id: "model-prompt",
          eventName: "UserPromptSubmit",
          capturedAt: "2026-09-08T08:00:00.000Z",
          payload: { prompt: "Go" },
        },
        {
          ...base,
          id: "model-notification",
          eventName: "Notification",
          capturedAt: "2026-09-08T08:00:01.000Z",
          payload,
        },
        {
          ...base,
          id: "model-stop",
          eventName: "Stop",
          capturedAt: "2026-09-08T08:01:00.000Z",
          payload: {},
        },
      ])[0],
    )[0]?.model;

  // opencode's newer captures carry the model as a structured key.
  assert.equal(runModel({ model: "gpt-5.1" }), "gpt-5.1");
  // Older captures only have the human-readable message string.
  assert.equal(runModel({ message: "step started (gpt-5.1)" }), "gpt-5.1");
  // pi reports a model switch as a `model_select` notification.
  assert.equal(
    runModel({
      message: "model → openai/gpt-5-mini",
      notification_type: "model_select",
    }),
    "openai/gpt-5-mini",
  );
});

test("reads the zcode session-start model as a per-run fallback", () => {
  const base = {
    source: "zcode",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
    sessionId: "zcode-model",
  };
  // ZCode reports the model only on SessionStart; prompt runs carry none.
  const session = buildSessions([
    {
      ...base,
      id: "zcode-start",
      eventName: "SessionStart",
      capturedAt: "2026-09-08T08:00:00.000Z",
      payload: { model: "account:bigmodel-start-plan/GLM-5.3-Flash" },
    },
    {
      ...base,
      id: "zcode-prompt",
      eventName: "UserPromptSubmit",
      capturedAt: "2026-09-08T08:00:01.000Z",
      payload: { prompt: "Go" },
    },
    {
      ...base,
      id: "zcode-message",
      eventName: "AgentMessage",
      capturedAt: "2026-09-08T08:00:02.000Z",
      payload: { message: "done" },
    },
    {
      ...base,
      id: "zcode-stop",
      eventName: "Stop",
      capturedAt: "2026-09-08T08:00:03.000Z",
      payload: {},
    },
  ])[0];
  const runs = buildSessionPromptRuns(session);
  assert.equal(runs[0]?.model, "account:bigmodel-start-plan/GLM-5.3-Flash");
});

test("per-run model observations beat the session-start fallback", () => {
  const base = {
    source: "zcode",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
    sessionId: "zcode-model",
  };
  const session = buildSessions([
    {
      ...base,
      id: "zcode-start",
      eventName: "SessionStart",
      capturedAt: "2026-09-08T08:00:00.000Z",
      payload: { model: "start-model" },
    },
    {
      ...base,
      id: "zcode-prompt",
      eventName: "UserPromptSubmit",
      capturedAt: "2026-09-08T08:00:01.000Z",
      payload: { prompt: "Go" },
    },
    {
      ...base,
      id: "zcode-message",
      eventName: "AgentMessage",
      capturedAt: "2026-09-08T08:00:02.000Z",
      payload: { model: "switched-model", message: "done" },
    },
    {
      ...base,
      id: "zcode-stop",
      eventName: "Stop",
      capturedAt: "2026-09-08T08:00:03.000Z",
      payload: {},
    },
  ])[0];
  const runs = buildSessionPromptRuns(session);
  assert.equal(runs[0]?.model, "switched-model");
});

test("prompt runs without a recorded model show none", () => {
  const base = {
    source: "claude",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
    sessionId: "model-run",
  };
  const runModel = (payload: Record<string, unknown>) =>
    buildSessionPromptRuns(
      buildSessions([
        {
          ...base,
          id: "model-prompt",
          eventName: "UserPromptSubmit",
          capturedAt: "2026-09-08T08:00:00.000Z",
          payload: { prompt: "Go" },
        },
        {
          ...base,
          id: "model-message",
          eventName: "AgentMessage",
          capturedAt: "2026-09-08T08:00:01.000Z",
          payload,
        },
        {
          ...base,
          id: "model-stop",
          eventName: "Stop",
          capturedAt: "2026-09-08T08:01:00.000Z",
          payload: {},
        },
      ])[0],
    )[0]?.model;

  // Clients that do not report a model (claude/chatgpt hooks) leave it out.
  assert.equal(runModel({ message: "done" }), undefined);
  // An "unknown" placeholder is the same as nothing recorded.
  assert.equal(runModel({ message: "step started (unknown)" }), undefined);
  assert.equal(extractRunModel([]), undefined);
});

test("formats run durations with second, minute, hour, and day precision", () => {
  // Sub-minute spans stay single-unit; from an hour up H/M/S are fixed-shape
  // (always printed, two digits) and a day tier is prefixed only at 24h+.
  assert.equal(formatDuration(8_600), "09s");
  assert.equal(formatDuration(125_000), "02m 05s");
  assert.equal(formatDuration(3_725_000), "01h 02m 05s");
  assert.equal(formatDuration(59_600), "01m 00s");
  assert.equal(formatDuration(4_379_600), "01h 13m 00s");
  assert.equal(formatDuration(24 * 3_600_000), "1D 00h 00m 00s");
  assert.equal(formatDuration(43 * 3_600_000 + 2 * 60_000 + 32_000), "1D 19h 02m 32s");
});

test("updates active and waiting session durations against the current time", () => {
  const base = {
    duration: 12_000,
    start: 1_000,
  };

  assert.equal(
    getSessionDuration({ ...base, status: "active" }, 21_000),
    20_000,
  );
  assert.equal(
    getSessionDuration({ ...base, status: "waiting" }, 21_000),
    20_000,
  );
  assert.equal(
    getSessionDuration({ ...base, status: "complete" }, 21_000),
    12_000,
  );
});

test("terminates and caps advancing runs at the configured timeout", () => {
  const timeout = 24 * 60 * 60 * 1_000;
  const active = {
    duration: 12_000,
    start: 1_000,
    status: "active",
  } as const;

  assert.deepEqual(
    getSessionDisplayState(active, active.start + timeout - 1, timeout),
    {
      duration: timeout - 1,
      status: "active",
    },
  );
  assert.deepEqual(
    getSessionDisplayState(active, active.start + timeout, timeout),
    {
      duration: timeout,
      status: "terminated",
    },
  );
  assert.deepEqual(
    getSessionDisplayState(active, active.start + timeout * 2, timeout),
    {
      duration: timeout,
      status: "terminated",
    },
  );
  assert.deepEqual(
    getSessionDisplayState(
      { ...active, duration: timeout + 1 },
      active.start,
      timeout,
    ),
    {
      duration: timeout,
      status: "terminated",
    },
  );
  assert.equal(
    getSessionDuration(active, active.start + timeout * 2, timeout),
    timeout,
  );
});

test("preserves terminal durations and supports a custom live timeout", () => {
  const complete = {
    duration: 48_000,
    start: 1_000,
    status: "complete",
  } as const;

  assert.deepEqual(getSessionDisplayState(complete, 100_000, 10_000), {
    duration: 48_000,
    status: "complete",
  });
  assert.deepEqual(
    getSessionDisplayState(
      { ...complete, duration: 1_000, status: "waiting" },
      11_000,
      10_000,
    ),
    {
      duration: 10_000,
      status: "terminated",
    },
  );
});

test("shows the complete normalized command for paired tool events", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const start = events.find(
    (event) =>
      event.eventName === "PreToolUse" && event.toolUseId === "tool-test",
  );
  const end = events.find(
    (event) =>
      event.eventName === "PostToolUse" && event.toolUseId === "tool-test",
  );

  assert.equal(
    getExecutionInstruction(end || null, start || null),
    "pnpm test && pnpm build",
  );
});

test("getToolCallCommand reports only captured commands", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const start = events.find(
    (event) =>
      event.eventName === "PreToolUse" && event.toolUseId === "tool-test",
  );
  const end = events.find(
    (event) =>
      event.eventName === "PostToolUse" && event.toolUseId === "tool-test",
  );

  assert.equal(getToolCallCommand(end || null, start || null), "pnpm test && pnpm build");
  assert.equal(getToolCallCommand(start || null), "pnpm test && pnpm build");
  assert.equal(
    getToolCallCommand(end || null),
    null,
    "a result event with no tool_input must not invent a command",
  );
  assert.equal(getToolCallCommand(null), null);

  const withArray = { ...(start as NonNullable<typeof start>), payload: { command: ["pnpm", "test"] } };
  assert.equal(getToolCallCommand(withArray), "pnpm test");
});

test("getToolCallInvocation keeps a shell command complete and builds structured invocations", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const start = events.find(
    (event) =>
      event.eventName === "PreToolUse" && event.toolUseId === "tool-test",
  );
  const end = events.find(
    (event) =>
      event.eventName === "PostToolUse" && event.toolUseId === "tool-test",
  );
  // A captured shell command is the invocation, verbatim.
  assert.equal(
    getToolCallInvocation(end || null, start || null),
    "pnpm test && pnpm build",
  );
  // A structured tool names itself and carries every short input field,
  // with the diff-carrying old/new strings kept out of the line.
  const editStart = {
    ...(start as NonNullable<typeof start>),
    toolName: "Edit",
    payload: {
      tool_input: {
        file_path: "/tmp/project/file.test.tsx",
        old_string: "const a = 1;\nconst b = 2;",
        new_string: "const a = 2;\nconst b = 3;",
        replace_all: false,
      },
    },
  };
  assert.equal(
    getToolCallInvocation(null, editStart),
    'Edit file_path=/tmp/project/file.test.tsx replace_all=false',
  );
  // A long value with no whitespace still reads as a bare assignment.
  const readStart = {
    ...(start as NonNullable<typeof start>),
    toolName: "Read",
    payload: { tool_input: { file_path: "/tmp/project/file.test.tsx", limit: 200 } },
  };
  assert.equal(
    getToolCallInvocation(null, readStart),
    "Read file_path=/tmp/project/file.test.tsx limit=200",
  );
  // No tool name and no input is no invocation, not a bare "Event".
  assert.equal(getToolCallInvocation(null, { ...(end as NonNullable<typeof end>), toolName: undefined, payload: {} }), null);
  assert.equal(getToolCallInvocation(null), null);
});

test("getToolCallInputs keeps each input separate instead of flattening field=value", () => {
  const inputs = getToolCallInputs(null, {
    toolName: "TaskCreate",
    payload: {
      tool_input: {
        subject: "Hover shows data + click quick-jump",
        description: "On hover show the data; on click jump.",
        activeForm: "Adding hover data",
        old_string: "kept out",
        new_string: "kept out",
      },
    },
  } as Parameters<typeof getToolCallInputs>[0]);
  assert.ok(inputs);
  assert.equal(inputs.command, null);
  assert.equal(inputs.toolName, "TaskCreate");
  // Readable values stay unquoted for the field list; the literal keeps the
  // exact quoting the compact line needs. Diff-carrying fields never appear.
  assert.deepEqual(inputs.fields, [
    {
      key: "subject",
      value: "Hover shows data + click quick-jump",
      literal: 'subject="Hover shows data + click quick-jump"',
    },
    {
      key: "description",
      value: "On hover show the data; on click jump.",
      literal: 'description="On hover show the data; on click jump."',
    },
    { key: "activeForm", value: "Adding hover data", literal: 'activeForm="Adding hover data"' },
  ]);
  // A captured shell command stays verbatim and its raw `cmd` key is not
  // listed twice as a field.
  const shell = getToolCallInputs(null, {
    toolName: "Bash",
    payload: { tool_input: { cmd: "pnpm test", description: "run tests" } },
  } as Parameters<typeof getToolCallInputs>[0]);
  assert.equal(shell?.command, "pnpm test");
  assert.deepEqual(shell?.fields, [
    { key: "description", value: "run tests", literal: 'description="run tests"' },
  ]);
});

test("an empty tool_input placeholder does not hide the camel toolInput command", () => {
  // The recorder writes `tool_input: {}` when only the camel spelling exists;
  // `??` would treat that empty object as the input and lose the real command.
  const event = {
    toolName: "Bash",
    payload: {
      tool_input: {},
      toolInput: { command: "pnpm test", description: "run tests" },
    },
  } as Parameters<typeof getToolCallInputs>[0];
  assert.equal(getToolCallCommand(event), "pnpm test");
  const inputs = getToolCallInputs(event);
  assert.equal(inputs?.command, "pnpm test");
  assert.deepEqual(inputs?.fields, [
    { key: "description", value: "run tests", literal: 'description="run tests"' },
  ]);
});

test("reasoning summaries read the payload spellings real hooks write", () => {
  const [sample] = createDemoEvents(2_000_000_000_000);
  const reasoning = (payload: Record<string, unknown>) => ({
    ...sample,
    id: "reasoning-probe",
    eventName: "Reasoning",
    payload: { ...payload },
  });

  // opencode / pi write the thinking into `message`.
  assert.equal(
    getEventSummary(reasoning({ message: "用户让我审查一个 PR" })),
    "用户让我审查一个 PR",
  );
  // ChatGPT rollouts carry a nested array of summary objects.
  assert.equal(
    getEventSummary(reasoning({ payload: { summary: [{ text: "nested thinking" }] } })),
    "nested thinking",
  );
  // Older captures still use summary / text / content.
  assert.equal(getEventSummary(reasoning({ summary: "legacy summary" })), "legacy summary");
  assert.equal(getEventSummary(reasoning({})), "Reasoning update");
});

test("combines pre and post hook events into one tool node", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const flow = buildFlow(events);
  const toolNodes = flow.nodes.filter(
    (node) => node.data.eventName === "PreToolUse",
  );

  assert.equal(toolNodes.length, 5);
  assert.ok(toolNodes.every((node) => node.data.endEvent));
  assert.ok(toolNodes.every((node) => node.data.duration > 0));
  assert.equal(flow.edges.length, flow.nodes.length - 1);
});

test("counts only closed pairs in buildPairDurations", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const durations = buildPairDurations(events);

  // A closed tool pair maps both its start and end ids to the same span.
  const start = events.find(
    (event) =>
      event.eventName === "PreToolUse" && event.toolUseId === "tool-test",
  )!;
  const end = events.find(
    (event) =>
      event.eventName === "PostToolUse" && event.toolUseId === "tool-test",
  )!;
  const span =
    Date.parse(end.capturedAt) - Date.parse(start.capturedAt);
  assert.equal(durations.get(start.id), span);
  assert.equal(durations.get(end.id), span);

  // An unpaired event (no closing result) is absent from the map, so it is
  // never counted. A lone `Reasoning` has no pair and no entry.
  const reasoning = events.find(
    (event) => event.eventName === "Reasoning",
  );
  if (reasoning) {
    assert.equal(durations.has(reasoning.id), false);
  }

  // An open tool (start with no matching result in the dataset) is skipped.
  const openStarts = events.filter(
    (event) =>
      event.eventName === "PreToolUse" &&
      !events.some(
        (candidate) =>
          (candidate.eventName === "PostToolUse" ||
            candidate.eventName === "PostToolUseFailure") &&
          candidate.toolUseId === event.toolUseId,
      ),
  );
  for (const open of openStarts) {
    assert.equal(durations.has(open.id), false);
  }
});

test("labels each pair half with the other half's LOG row number", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const turns = buildTraceTurnIndex(events);
  const links = buildPairLinks(events, turns);
  const start = events.find(
    (event) =>
      event.eventName === "PreToolUse" && event.toolUseId === "tool-test",
  )!;
  const end = events.find(
    (event) =>
      event.eventName === "PostToolUse" && event.toolUseId === "tool-test",
  )!;
  const startLink = links.get(start.id)!;
  const endLink = links.get(end.id)!;
  const pairTurn = turns.get(start.id);
  const startIndex = events.indexOf(start) + 1;
  const endIndex = events.indexOf(end) + 1;
  const startRow = formatLogSequence(startIndex);
  const endRow = formatLogSequence(endIndex);

  // The chip on each row names the *other* half's LOG row: from `#029` a
  // reader sees `T7·#027` and knows exactly which row belongs to this pair
  // (and where a click will jump). `rows` names both halves for the tooltip
  // and hover card; the ordinal is display context only, never the chip.
  const shared = {
    pairId: endLink.pairId,
    turn: pairTurn,
    ordinal: startLink.ordinal,
    startIndex,
    endIndex,
    rows: `${startRow} ↔ ${endRow}`,
  };
  assert.deepEqual(startLink, {
    ...shared,
    partnerId: end.id,
    role: "start",
    partnerIndex: endIndex,
    label: `T${pairTurn}·${endRow}`,
  });
  assert.deepEqual(endLink, {
    ...shared,
    partnerId: start.id,
    role: "end",
    partnerIndex: startIndex,
    label: `T${pairTurn}·${startRow}`,
  });
  // The pair's internal identity is the start event id itself: no hash to
  // collide, and both halves share it.
  assert.equal(startLink.pairId, start.id);
  assert.equal(endLink.pairId, start.id);
  assert.match(startLink.label, /^T\d+·#\d+$/);
  // The question pair opens turn 3 first, so the test pair is its second.
  assert.equal(startLink.ordinal, 2);
  assert.ok(startIndex < endIndex);
  assert.equal(startLink.partnerIndex, endIndex);
  assert.equal(endLink.partnerIndex, startIndex);
  assert.equal(startLink.rows, endLink.rows);
  assert.equal(links.get(startLink.partnerId)?.partnerIndex, startIndex);
  assert.equal(links.get(endLink.partnerId)?.partnerIndex, endIndex);

  // Ordinals run 1..n inside each turn in LOG order, and a pair in a later
  // turn names that turn — the prefix is a locator, not decoration. Both
  // halves cross-reference each other's printed LOG row number.
  const starts = [...links.entries()]
    .filter(([, link]) => link.role === "start")
    .map(([eventId, link]) => ({ eventId, link }))
    .sort(
      (left, right) =>
        left.link.turn - right.link.turn ||
        left.link.startIndex - right.link.startIndex,
    );
  const seen = new Map<number, number>();
  for (const { eventId, link } of starts) {
    const expected = (seen.get(link.turn) ?? 0) + 1;
    assert.equal(link.ordinal, expected);
    assert.equal(link.turn, turns.get(eventId));
    assert.equal(link.label, `T${link.turn}·${formatLogSequence(link.endIndex)}`);
    const partner = links.get(link.partnerId)!;
    assert.equal(
      partner.label,
      `T${link.turn}·${formatLogSequence(link.startIndex)}`,
    );
    assert.equal(partner.rows, link.rows);
    assert.equal(partner.partnerIndex, link.startIndex);
    seen.set(link.turn, expected);
  }
  assert.ok(seen.size > 1);

  // The marker set is exactly the duration set: a row never shows a link
  // marker without the paired duration badge (and vice versa).
  const durations = buildPairDurations(events);
  assert.deepEqual([...links.keys()].sort(), [...durations.keys()].sort());

  // The internal grouping key still comes from the start id, so replaying a
  // shorter prefix never changes it or the jump target. Row numbers follow the
  // LOG rows of that window, so the label always names the row actually shown.
  const prefix = events.slice(0, events.indexOf(end) + 1);
  const prefixLink = buildPairLinks(
    prefix,
    buildTraceTurnIndex(prefix),
  ).get(start.id)!;
  assert.equal(prefixLink.pairId, startLink.pairId);
  assert.equal(prefixLink.pairId, start.id);
  assert.equal(prefixLink.partnerId, end.id);
  assert.equal(prefixLink.partnerIndex, endIndex);
  assert.equal(
    prefixLink.label,
    `T${prefixLink.turn}·${formatLogSequence(prefixLink.partnerIndex)}`,
  );
});

test("pair marker withheld until the partner is inside the displayed window", () => {
  // The pair artifacts come from the full event list, but a replay/delivery
  // window can end before the result lands. #475 must not pre-spend #477.
  const start = {
    id: "s",
    eventName: "PreToolUse",
    capturedAt: "2026-12-16T16:54:18.056Z",
    toolUseId: "tu-1",
    payload: {},
  };
  const end = {
    id: "e",
    eventName: "PostToolUse",
    capturedAt: "2026-12-16T16:54:33.056Z",
    toolUseId: "tu-1",
    payload: {},
  };
  const events = [start, end];
  const turns = buildTraceTurnIndex(events);
  const link = buildPairLinks(events, turns).get(start.id)!;
  assert.equal(link.role, "start");
  assert.equal(link.partnerIndex, 2);
  // Window stops at #475 (one event): future partner #477 is not shown.
  assert.equal(isPairLinkInWindow(link, 1), false);
  // Window reaches the partner: both halves may show the marker.
  assert.equal(isPairLinkInWindow(link, 2), true);
  // No link (unpaired row) is never in window.
  assert.equal(isPairLinkInWindow(null, 2), false);
});

test("parses JSONL hook payloads and normalized trace events", () => {
  const text = [
    JSON.stringify({
      session_id: "s1",
      hook_event_name: "SessionStart",
    }),
    JSON.stringify({
      schemaVersion: 1,
      id: "e2",
      capturedAt: "2026-09-07T00:00:01.000Z",
      sessionId: "s1",
      eventName: "Stop",
      payload: { last_assistant_message: "Done" },
    }),
  ].join("\n");

  const events = parseImportedTrace(text);
  assert.equal(events.length, 2);
  assert.equal(events[0].sessionId, "s1");
  assert.equal(events[1].eventName, "Stop");
});

test("keeps identical native session IDs separate across sources", () => {
  const base = {
    capturedAt: "2026-09-07T00:00:00.000Z",
    sessionId: "shared-id",
    workspaceId: "workspace",
    eventName: "SessionStart",
    payload: {},
  };
  const sessions = buildSessions([
    { ...base, id: "claude-event", source: "claude" },
    { ...base, id: "chatgpt-event", source: "chatgpt" },
  ]);

  assert.equal(sessions.length, 2);
  assert.notEqual(sessions[0].key, sessions[1].key);
});

test("resolves the pre-rename Codex source to the ChatGPT platform", () => {
  // Traces recorded before the Codex -> ChatGPT rename still carry
  // `source: "codex"`. The read path re-normalizes every event, so that
  // legacy spelling must keep mapping to the chatgpt platform instead of
  // falling through to the generic bucket (which would strand the run in
  // "Others" and drop its platform icon / waiting-signal config).
  const legacy = buildSessions([
    {
      id: "legacy-codex",
      capturedAt: "2026-09-07T00:00:00.000Z",
      source: "codex",
      sessionId: "codex-1",
      workspaceId: "workspace",
      eventName: "SessionStart",
      payload: {},
    },
  ]);
  assert.equal(legacy[0].source, "chatgpt");
});

test("searches nested payload content and returns an atomic event match", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const results = searchTraceEvents(events, "changedLines");

  assert.equal(results.length, 1);
  assert.equal(results[0].path, "payload.tool_response.changedLines");
  assert.match(results[0].locator, /^trace:\/\/chatgpt\//);
});

test("maps a tool result back to its paired flow node", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const result = events.find(
    (event) =>
      event.eventName === "PostToolUse" && event.toolUseId === "tool-test",
  );

  assert.equal(getFlowNodeIdForEvent(result), "tool-tool-test");
  const partialFlow = buildFlow(
    events.slice(0, events.indexOf(result)),
  );
  assert.equal(
    partialFlow.nodes.find((node) => node.id === "tool-tool-test").data.status,
    "running",
  );
});

test("builds an agent execute chain without a standalone COT atom", () => {
  const flow = buildHarnessFlow(createDemoEvents(2_000_000_000_000));
  const keys = new Set(flow.nodes.map((node) => node.data.key));

  assert.equal(flow.nodes.length, 27);
  assert.equal(flow.edges.length, 28);
  assert.ok(keys.has("prompt.input"));
  assert.ok(keys.has("run"));
  assert.ok(keys.has("agent.select"));
  assert.ok(keys.has("model.invoke"));
  assert.ok(keys.has("action.gate"));
  assert.ok(keys.has("tool.call"));
  assert.ok(keys.has("tool.result"));
  assert.ok(keys.has("observation"));
  assert.ok(keys.has("reply.final"));
  assert.ok(keys.has("output.commit"));
  assert.ok(!keys.has("cot.reason"));

  const reasoningEdges = flow.edges.filter((edge) =>
    edge.className.includes("--reasoning"),
  );
  assert.ok(
    reasoningEdges.some(
      (edge) =>
        edge.source === "harness-model-invoke" &&
        edge.target === "harness-action-gate",
    ),
  );
  assert.equal(flow.layers.length, 6);
  assert.equal(
    flow.layers.find((layer) => layer.id === "agent-execute").label,
    "Agent Execute",
  );
  assert.ok(flow.nodes.every((node) => node.data.layer));
  assert.ok(flow.edges.every((edge) => edge.type === "signal"));
  assert.ok(
    flow.edges.every((edge) => Array.isArray(edge.data.waypoints)),
  );
});

test("creates a complete execution layer for each observed subagent", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const start = {
    ...events[0],
    id: "subagent-start",
    capturedAt: new Date(2_000_000_000_500).toISOString(),
    eventName: "SubagentStart",
    parentId: "worker-17",
    payload: { agent_id: "worker-17" },
  };
  const stop = {
    ...start,
    id: "subagent-stop",
    capturedAt: new Date(2_000_000_001_500).toISOString(),
    eventName: "SubagentStop",
  };
  const flow = buildHarnessFlow([...events, start, stop]);
  const subagentLayer = flow.layers.find(
    (layer) => layer.id === "subagent-worker-17",
  );
  const subagentNodes = flow.nodes.filter(
    (node) => node.data.subagentId === "worker-17",
  );

  assert.ok(subagentLayer);
  assert.equal(flow.meta.subagentCount, 1);
  assert.deepEqual(
    subagentNodes.map((node) => node.data.label),
    [
      "Subagent Spawn",
      "Run",
      "Agent Select",
      "Model Invoke",
      "Action Gate",
      "Tool Call",
      "Observation",
      "Agent Result",
    ],
  );
});

test("does not count child tool events as main-agent tool calls", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const start = {
    ...events[0],
    id: "subagent-start-tools",
    eventName: "SubagentStart",
    parentId: "worker-tools",
    payload: { agent_id: "worker-tools" },
  };
  const childTool = {
    ...events[2],
    id: "subagent-tool",
    parentId: "worker-tools",
    toolUseId: "child-tool",
    payload: { ...events[2].payload, agent_id: "worker-tools" },
  };
  const flow = buildHarnessFlow([...events, start, childTool]);
  const mainTool = flow.nodes.find((node) => node.data.key === "tool.call");

  // AskUserQuestion binds to the user.question atom, not the tool.call atom,
  // but it is still a captured tool lifecycle in the session's tool count.
  assert.equal(mainTool.data.count, 4);
  assert.equal(flow.meta.toolCount, 5);
});

test("keeps atom semantics stable across platform configurations", () => {
  const events = createDemoEvents(2_000_000_000_000);
  const chatgpt = buildHarnessFlow(events, "chatgpt");
  const claude = buildHarnessFlow(events, "claude");
  const deepseek = buildHarnessFlow(events, "deepseek");
  const trae = buildHarnessFlow(events, "trae");
  const workbuddy = buildHarnessFlow(events, "workbuddy");
  const labels = (flow) => flow.nodes.map((node) => node.data.label);

  assert.deepEqual(labels(chatgpt), labels(claude));
  assert.deepEqual(labels(chatgpt), labels(deepseek));
  assert.deepEqual(labels(chatgpt), labels(trae));
  assert.deepEqual(labels(chatgpt), labels(workbuddy));
  assert.equal(chatgpt.platform.id, "chatgpt");
  assert.equal(claude.platform.id, "claude");
  assert.equal(deepseek.platform.id, "deepseek");
  assert.equal(trae.platform.id, "trae");
  assert.equal(workbuddy.platform.id, "workbuddy");
  assert.ok(chatgpt.edges.every((edge) => edge.data.active === false));
  assert.ok(claude.nodes.every((node) => node.data.platform === "claude"));
  assert.ok(
    deepseek.nodes.every((node) => node.data.platform === "deepseek"),
  );
});

test("a stop-level failure stays failed when progress noise follows it", () => {
  const base = {
    source: "workbuddy",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
    payload: {},
  };
  const events = [
    {
      ...base,
      id: "prompt",
      sessionId: "s1",
      eventName: "UserPromptSubmit",
      capturedAt: "2026-09-08T08:00:00.000Z",
      payload: { prompt: "Run the task" },
    },
    {
      ...base,
      id: "fail",
      sessionId: "s1",
      eventName: "StopFailure",
      capturedAt: "2026-09-08T08:00:10.000Z",
    },
    // Progress noise emitted after the run already failed must not
    // resurrect the run history status back to "active".
    {
      ...base,
      id: "noise",
      sessionId: "s1",
      eventName: "SubagentStop",
      capturedAt: "2026-09-08T08:00:12.000Z",
    },
  ];
  const sessions = buildSessions(events);

  assert.equal(sessions[0].status, "failed");

  const [promptRun] = buildSessionPromptRuns(sessions[0]);
  assert.equal(promptRun.status, "failed");
  // The prompt window truncates at the stop-level failure event for run
  // *state*, but a trailing agent mirror still joins the run as flow data
  // (it cannot resurrect the failed status — no unreturned spawn).
  assert.equal(promptRun.status, "failed");
  assert.equal(promptRun.events.at(-1)?.eventName, "SubagentStop");
});

test("late subagent mirrors revive a finished message until fan-in lands", () => {
  const base = {
    source: "zcode",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
    payload: {},
  };
  const attribution = {
    parentSessionId: "s-late",
    subagentAgent: "worker",
    subagentHandle: "w1",
    subagentSessionId: "child-late",
  };
  const build = (withStop: boolean) => {
    const list = [
      {
        ...base,
        id: "prompt",
        sessionId: "s-late",
        eventName: "UserPromptSubmit",
        capturedAt: "2026-09-08T08:00:00.000Z",
        payload: { prompt: "Run the task" },
      },
      {
        ...base,
        id: "stop",
        sessionId: "s-late",
        eventName: "Stop",
        capturedAt: "2026-09-08T08:00:10.000Z",
        payload: { reason: "timeout" },
      },
      {
        ...base,
        id: "spawn",
        sessionId: "s-late",
        eventName: "SubagentStart",
        capturedAt: "2026-09-08T08:00:12.000Z",
        payload: { ...attribution, prompt: "delegated work" },
      },
    ];
    if (withStop) {
      list.push({
        ...base,
        id: "collect",
        sessionId: "s-late",
        eventName: "SubagentStop",
        capturedAt: "2026-09-08T08:00:20.000Z",
        payload: { ...attribution, result: "child report" },
      });
    }
    return buildSessionPromptRuns(buildSessions(list)[0])[0];
  };

  // While a spawned child has not returned, the message is not really over:
  // it runs again (clock advancing to the newest mirror) with the original
  // timeout kept as context.
  const running = build(false);
  assert.equal(running.status, "active");
  assert.equal(running.terminalReason, null);
  assert.match(running.statusDetail ?? "", /1 个子 Agent 执行中/);
  assert.match(running.statusDetail ?? "", /原任务 completed/);
  assert.equal(running.events.at(-1)?.eventName, "SubagentStart");

  // Once the child returned, the fan-in data is in and the run settles back
  // onto its terminal state.
  const settled = build(true);
  assert.equal(settled.status, "complete");
  assert.equal(settled.terminalReason, "completed");
  assert.equal(settled.events.at(-1)?.eventName, "SubagentStop");
});

test("a transient network failure revives the run when progress resumes", () => {
  const base = {
    source: "workbuddy",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
    payload: {},
  };
  const prompt = {
    ...base,
    id: "prompt",
    sessionId: "s-transient",
    eventName: "UserPromptSubmit",
    capturedAt: "2026-09-08T08:00:00.000Z",
    payload: { prompt: "Run the task" },
  };
  // A transient socket drop reports a *recoverable* waiting, not a terminal
  // failure, so the very next execution-progress event revives the run and the
  // marker records that it had earlier failed.
  const events = [
    prompt,
    {
      ...base,
      id: "blip",
      sessionId: "s-transient",
      eventName: "StopFailure",
      capturedAt: "2026-09-08T08:00:10.000Z",
      payload: { error_message: "Connection error.: other side closed (UND_ERR_SOCKET)" },
    },
    {
      ...base,
      id: "progress",
      sessionId: "s-transient",
      eventName: "AgentMessage",
      capturedAt: "2026-09-08T08:00:14.000Z",
      payload: { message: "Resuming after the connection blip" },
    },
  ];
  const [session] = buildSessions(events);
  assert.equal(session.status, "active");
  // A transient network blip is a recoverable `waiting` revival, not a failed
  // recovery, so it does not carry the RESUMED marker (same treatment as a
  // throttled run) — the point is the run is no longer frozen at `failed`.
  assert.equal(session.resumedFromFailure, false);

  const [promptRun] = buildSessionPromptRuns(session);
  // The transient failure must not truncate the prompt window — the later
  // progress is still part of the same running message.
  assert.equal(promptRun.status, "active");
  assert.equal(promptRun.events.at(-1)?.eventName, "AgentMessage");
  assert.equal(promptRun.resumedFromFailure, false);

  // A normal Stop after the blip closes the run cleanly as complete.
  const completed = buildSessions([
    ...events,
    {
      ...base,
      id: "stop",
      sessionId: "s-transient",
      eventName: "Stop",
      capturedAt: "2026-09-08T08:00:30.000Z",
    },
  ])[0];
  assert.equal(completed.status, "complete");
});

test("waiting signals from in-flight sub-agents do not revive a failed run", () => {
  const base = {
    source: "workbuddy",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
    payload: {},
  };
  const mk = (waitingEvent: Record<string, unknown>) =>
    buildSessions(
      [
        {
          ...base,
          id: "prompt",
          sessionId: "s-wait",
          eventName: "UserPromptSubmit",
          capturedAt: "2026-09-08T08:00:00.000Z",
          payload: { prompt: "Run the task" },
        },
        {
          ...base,
          id: "fail",
          sessionId: "s-wait",
          eventName: "StopFailure",
          capturedAt: "2026-09-08T08:00:10.000Z",
        },
        {
          ...base,
          sessionId: "s-wait",
          capturedAt: "2026-09-08T08:00:12.000Z",
          ...waitingEvent,
        },
      ],
    )[0];

  // A sub-agent that was already in flight answers its own waiting signal
  // (a retried request, a permission prompt) after the turn failed. Those
  // signals describe the sub-agent, not the dead run: the status must stay
  // `failed` instead of flipping back to a live `waiting` row.
  const retried = mk({
    id: "retry",
    eventName: "Notification",
    payload: {
      notification_type: "retry",
      message: "rate limited, retrying in 30s",
    },
  });
  assert.equal(retried.status, "failed");

  const prompted = mk({
    id: "sub-prompt",
    eventName: "PermissionRequest",
    payload: { questions: [{ question: "may I continue?" }] },
  });
  assert.equal(prompted.status, "failed");

  // The folded Stop variant (ChatGPT) is equally terminal.
  const folded = buildSessions(
    [
      {
        ...base,
        id: "prompt-2",
        sessionId: "s-wait-2",
        eventName: "UserPromptSubmit",
        capturedAt: "2026-09-08T08:00:00.000Z",
        payload: { prompt: "Run the task" },
      },
      {
        ...base,
        id: "fail-2",
        sessionId: "s-wait-2",
        eventName: "Stop",
        status: "failed",
        payload: { reason: "server_error" },
        capturedAt: "2026-09-08T08:00:10.000Z",
      },
      {
        ...base,
        id: "retry-2",
        sessionId: "s-wait-2",
        eventName: "Notification",
        payload: { notification_type: "retry", message: "backoff" },
        capturedAt: "2026-09-08T08:00:12.000Z",
      },
    ],
  )[0];
  assert.equal(folded.status, "failed");
});

test("a recoverable failure or a live run still revives on waiting signals", () => {
  const base = {
    source: "workbuddy",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
    payload: {},
  };
  const prompt = {
    ...base,
    id: "prompt",
    sessionId: "s-wait-live",
    eventName: "UserPromptSubmit",
    capturedAt: "2026-09-08T08:00:00.000Z",
    payload: { prompt: "Run the task" },
  };
  // An in-flight run that hits a blocking prompt waits — the gate is only
  // meaningful once a terminal failure froze the run.
  const liveWaiting = buildSessions([
    prompt,
    {
      ...base,
      id: "prompt-req",
      sessionId: "s-wait-live",
      eventName: "PermissionRequest",
      payload: { questions: [{ question: "proceed?" }] },
      capturedAt: "2026-09-08T08:00:05.000Z",
    },
  ])[0];
  assert.equal(liveWaiting.status, "waiting");

  // A tool-scoped failure never ends the run, so a later waiting signal
  // still parks it in `waiting`.
  const recoverable = buildSessions([
    { ...prompt, sessionId: "s-wait-recover", id: "prompt-r" },
    {
      ...base,
      id: "tool-fail",
      sessionId: "s-wait-recover",
      eventName: "PostToolUseFailure",
      payload: { tool_response: { error: "boom" } },
      capturedAt: "2026-09-08T08:00:05.000Z",
    },
    {
      ...base,
      id: "retry-sig",
      sessionId: "s-wait-recover",
      eventName: "Notification",
      payload: { notification_type: "retry", message: "rate limit, backoff" },
      capturedAt: "2026-09-08T08:00:06.000Z",
    },
  ])[0];
  assert.equal(recoverable.status, "waiting");
});

test("marks a run that failed and was re-awoken as resumed-from-failure", () => {
  const base = {
    source: "workbuddy",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
    payload: {},
  };
  const reviveTo = (terminal: boolean) =>
    buildSessions([
      {
        ...base,
        id: "prompt",
        sessionId: "s-resume",
        eventName: "UserPromptSubmit",
        capturedAt: "2026-09-08T08:00:00.000Z",
        payload: { prompt: "Run" },
      },
      {
        ...base,
        id: "denied",
        sessionId: "s-resume",
        eventName: "PermissionDenied",
        capturedAt: "2026-09-08T08:00:05.000Z",
      },
      // Progress revives the recoverable failure.
      {
        ...base,
        id: "progress",
        sessionId: "s-resume",
        eventName: "PostToolUse",
        capturedAt: "2026-09-08T08:00:08.000Z",
      },
      ...(terminal
        ? [
            {
              ...base,
              id: "stop",
              sessionId: "s-resume",
              eventName: "Stop",
              capturedAt: "2026-09-08T08:00:10.000Z",
            },
          ]
        : []),
    ])[0];

  // A run that failed (rejection) and was re-awoken, then completed, carries
  // the sticky marker so it is not mistaken for a clean run.
  const revived = reviveTo(true);
  assert.equal(revived.status, "complete");
  assert.equal(revived.resumedFromFailure, true);
  const [revivedRun] = buildSessionPromptRuns(revived);
  assert.equal(revivedRun?.resumedFromFailure, true);

  // Same history, still live (no terminal event yet): the marker is set even
  // though the status reads `active` again.
  const stillLive = buildSessions([
    {
      ...base,
      id: "prompt-2",
      sessionId: "s-resume-live",
      eventName: "UserPromptSubmit",
      capturedAt: "2026-09-08T08:00:00.000Z",
      payload: { prompt: "Run" },
    },
    {
      ...base,
      id: "denied-2",
      sessionId: "s-resume-live",
      eventName: "PermissionDenied",
      capturedAt: "2026-09-08T08:00:05.000Z",
    },
    {
      ...base,
      id: "progress-2",
      sessionId: "s-resume-live",
      eventName: "AgentMessage",
      capturedAt: "2026-09-08T08:00:08.000Z",
    },
  ])[0];
  assert.equal(stillLive.status, "active");
  assert.equal(stillLive.resumedFromFailure, true);
});

test("a clean or terminally-failed run does not mark resumed-from-failure", () => {
  const base = {
    source: "workbuddy",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
    payload: {},
  };
  const mk = (sessionId: string, events: Array<Record<string, unknown>>) =>
    buildSessions(
      [
        {
          ...base,
          id: `${sessionId}-prompt`,
          sessionId,
          eventName: "UserPromptSubmit",
          capturedAt: "2026-09-08T08:00:00.000Z",
          payload: { prompt: "Run" },
        },
        ...events.map((event, index) => ({
          ...base,
          sessionId,
          ...event,
          capturedAt: `2026-09-08T08:00:0${index + 1}.000Z`,
        })),
      ],
    )[0];

  // A clean run never failed: no marker.
  const clean = mk("s-clean", [{ id: "stop", eventName: "Stop" }]);
  assert.equal(clean.status, "complete");
  assert.equal(clean.resumedFromFailure, false);

  // A terminal turn failure stays failed; it was never re-awoken, so no marker.
  const failed = mk("s-fail", [{ id: "stop-failure", eventName: "StopFailure" }]);
  assert.equal(failed.status, "failed");
  assert.equal(failed.resumedFromFailure, false);

  // A pure waiting revival (the user just answered) is not a failure recovery.
  const waiting = mk("s-wait", [
    { id: "elicit", eventName: "Elicitation" },
    { id: "answer", eventName: "ElicitationResult" },
  ]);
  assert.equal(waiting.status, "active");
  assert.equal(waiting.resumedFromFailure, false);
});

test("a mid-run tool failure still recovers to complete after progress", () => {
  const base = {
    source: "claude",
    workspaceId: "workspace",
    cwd: "/tmp/workspace",
    payload: {},
  };
  const events = [
    {
      ...base,
      id: "prompt",
      sessionId: "s1",
      eventName: "UserPromptSubmit",
      capturedAt: "2026-09-08T08:00:00.000Z",
      payload: { prompt: "Run the task" },
    },
    {
      ...base,
      id: "tool-fail",
      sessionId: "s1",
      eventName: "PostToolUseFailure",
      capturedAt: "2026-09-08T08:00:05.000Z",
    },
    {
      ...base,
      id: "progress",
      sessionId: "s1",
      eventName: "PostToolUse",
      capturedAt: "2026-09-08T08:00:08.000Z",
    },
    {
      ...base,
      id: "stop",
      sessionId: "s1",
      eventName: "Stop",
      capturedAt: "2026-09-08T08:00:10.000Z",
    },
  ];
  const sessions = buildSessions(events);

  assert.equal(sessions[0].status, "complete");

  const [promptRun] = buildSessionPromptRuns(sessions[0]);
  assert.equal(promptRun.status, "complete");
});

test("reads prompt text from every common payload shape", () => {
  const event = (payload: Record<string, unknown>) =>
    ({ eventName: "UserPromptSubmit", payload }) as never;

  assert.equal(getPromptInput(event({ prompt: "Direct prompt" })), "Direct prompt");
  assert.equal(getPromptInput(event({ message: "Message prompt" })), "Message prompt");
  assert.equal(
    getPromptInput(event({ payload: { message: "Nested prompt" } })),
    "Nested prompt",
  );
  assert.equal(
    getPromptInput(event({ content: [{ text: "Content prompt" }] })),
    "Content prompt",
  );
  assert.equal(getPromptInput(event({ prompt: "   " })), "");
  assert.equal(getPromptInput(event({})), "");
});

test("the session title uses the first prompt that carries input", () => {
  const base = {
    source: "workbuddy",
    workspaceId: "workspace",
    cwd: "/tmp/astro-workspace",
  };
  const events = [
    {
      ...base,
      id: "prompt-empty",
      sessionId: "s1",
      eventName: "UserPromptSubmit",
      capturedAt: "2026-09-08T08:00:00.000Z",
      payload: {},
    },
    {
      ...base,
      id: "prompt-real",
      sessionId: "s1",
      eventName: "UserPromptSubmit",
      capturedAt: "2026-09-08T08:00:02.000Z",
      payload: { prompt: "  Add the astrox CLI  " },
    },
  ] as never[];

  assert.equal(getSessionTitle(events), "Add the astrox CLI");

  const session = buildSessions(events)[0];
  assert.equal(session.title, "Add the astrox CLI");
  assert.deepEqual(
    buildSessionPromptRuns(session).map((run) => run.title),
    ["Prompt submitted", "Add the astrox CLI"],
  );
});

test("the session title falls back to the workspace when no prompt has input", () => {
  const events = [
    {
      source: "workbuddy",
      workspaceId: "workspace",
      cwd: "/tmp/astro-workspace",
      id: "start",
      sessionId: "s1",
      eventName: "SessionStart",
      capturedAt: "2026-09-08T08:00:00.000Z",
      payload: {},
    },
    {
      source: "workbuddy",
      workspaceId: "workspace",
      cwd: "/tmp/astro-workspace",
      id: "prompt-empty",
      sessionId: "s1",
      eventName: "UserPromptSubmit",
      capturedAt: "2026-09-08T08:00:01.000Z",
      payload: {},
    },
  ] as never[];

  assert.equal(getSessionTitle(events), "astro-workspace");
  assert.equal(buildSessions(events)[0].title, "astro-workspace");
});

test("closing a pair does not mutate edges handed out by an earlier flow result", () => {
  const events = createDemoEvents(Date.parse("2026-11-23T10:00:00.000Z"));
  // At index 16 the tool-test pair closes; before it the start is still running
  // and its incoming edge is animated.
  const open = buildFlow(events.slice(0, 16));
  const frozen = open.edges.map((edge) => ({
    ...edge,
    style: { ...edge.style },
  }));
  const animatedCount = frozen.filter((edge) => edge.animated).length;
  assert.ok(animatedCount > 0, "the open pair's incoming edge should animate");

  buildFlow(events.slice(0, 17));
  assert.deepEqual(
    open.edges,
    frozen,
    "a later pair close must not rewrite an earlier result's edges",
  );
});
