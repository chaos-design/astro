import assert from "node:assert/strict";
import test from "node:test";

import {
  buildSessions,
  buildSessionPromptRuns,
  normalizeTraceEvent,
} from "../src/lib/trace-model.ts";
import { collectTerminalTransitions } from "../src/lib/task-completion-chime.ts";
import type { TraceEvent } from "../src/types/trace";

function event(
  eventName: string,
  id: string,
  capturedAt: string,
  extra: Record<string, unknown> = {},
): TraceEvent {
  return normalizeTraceEvent({
    schemaVersion: 2,
    eventName,
    id,
    capturedAt,
    sessionId: "s1",
    source: "opencode",
    workspaceId: "w",
    cwd: "/work",
    ...extra,
  });
}

const times = [
  "2026-11-29T10:00:00.000Z",
  "2026-11-29T10:00:01.000Z",
  "2026-11-29T10:00:02.000Z",
  "2026-11-29T10:00:03.000Z",
];

/**
 * A recoverable tool failure belongs to the step, not the run. OpenCode emits
 * several of them while the loop keeps working; flipping the run to `failed`
 * and back on the next progress event made the row, N LIVE and the completion
 * chime flicker.
 */
test("tool failures do not flip an executing run to failed", () => {
  const events = [
    event("UserPromptSubmit", "p", times[0]),
    event("PostToolUseFailure", "f1", times[1], { status: "failed" }),
    event("Notification", "step", times[2]),
    event("PostToolUseFailure", "f2", times[3], { status: "failed" }),
  ];
  const sessions = buildSessions(events);
  assert.equal(sessions[0]?.status, "active");
  const [run] = buildSessionPromptRuns(sessions[0]);
  assert.equal(run?.status, "active");
});

test("a tool failure does not become a terminal transition for the chime", () => {
  const events = [
    event("UserPromptSubmit", "p", times[0]),
    event("PostToolUseFailure", "f", times[1], { status: "failed" }),
    event("AgentMessage", "a", times[2], { payload: { message: "still here" } }),
  ];
  const sessions = buildSessions(events);
  const runs = buildSessionPromptRuns(sessions[0]);
  const transitions = collectTerminalTransitions(
    [
      { key: sessions[0].key, status: sessions[0].status },
      { key: runs[0].key, status: runs[0].status },
    ],
    new Set([runs[0].key]),
    false,
  );
  assert.deepEqual(transitions.newlyTerminal, []);
});

test("a genuine turn failure still ends the run", () => {
  const sessions = buildSessions([
    event("UserPromptSubmit", "p", times[0]),
    event("StopFailure", "sf", times[1], { status: "failed" }),
  ]);
  assert.equal(sessions[0]?.status, "failed");
});
