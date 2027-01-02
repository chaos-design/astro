import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { adaptDeepseekEvent, apply } from "../deepseek-plugin/index.js";

function session(id, parentSession) {
  return {
    id,
    header: {
      id,
      createdAt: Date.parse("2026-12-30T08:00:00.000Z"),
      cwd: "/tmp/deepseek-project",
      ...(parentSession ? { parentSession } : {}),
    },
  };
}

const expectedAttribution = {
  parentSessionId: "deepseek-main",
  subagentAgent: "deepseek",
  subagentSessionId: "deepseek-child",
};

test("stamps canonical attribution on every child event and none on main events", () => {
  const child = session("deepseek-child", "deepseek-main");
  const samples = [
    {
      type: "user/message",
      seq: 1,
      time: Date.parse("2026-12-30T08:00:01.000Z"),
      data: { content: [{ type: "text", text: "hi" }], source: { kind: "user" } },
    },
    {
      type: "assistant/message",
      seq: 2,
      time: Date.parse("2026-12-30T08:00:02.000Z"),
      data: { message: { content: [{ type: "text", text: "ok" }] } },
    },
    { type: "turn/end", seq: 3, time: Date.parse("2026-12-30T08:00:03.000Z"), data: {} },
    { type: "other", seq: 4, time: Date.parse("2026-12-30T08:00:04.000Z"), data: {} },
  ];
  for (const sample of samples) {
    const adapted = adaptDeepseekEvent(child, sample);
    assert.equal(adapted.parentId, "deepseek-main");
    for (const [key, value] of Object.entries(expectedAttribution)) {
      assert.equal(adapted.payload[key], value, `${sample.type} ${key}`);
    }
  }

  const main = adaptDeepseekEvent(session("deepseek-main"), samples[0]);
  assert.equal(main.parentId, null);
  assert.equal(main.payload.parentSessionId, undefined);
  assert.equal(main.payload.subagentSessionId, undefined);
});

test("records parent SubagentStart/SubagentStop mirroring the child attribution", (t) => {
  const astroHome = mkdtempSync(join(tmpdir(), "astro-deepseek-subagent-"));
  t.after(() => rmSync(astroHome, { recursive: true, force: true }));
  const handlers = new Map();
  apply(
    {
      on(name, handler) {
        handlers.set(name, handler);
      },
    },
    { astroHome, autoOpen: false },
  );

  handlers.get("session/created")(session("deepseek-main"));
  handlers.get("session/created")(session("deepseek-child", "deepseek-main"));
  handlers.get("session/disposed")(session("deepseek-child", "deepseek-main"));

  const files = readdirSync(astroHome, { recursive: true })
    .map((entry) => join(astroHome, entry))
    .filter((entry) => entry.endsWith("events.jsonl"));
  const events = files.flatMap((file) =>
    readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line)),
  );

  const spawn = events.find(
    (event) => event.eventName === "SubagentStart" && event.sessionId === "deepseek-main",
  );
  const stop = events.find(
    (event) => event.eventName === "SubagentStop" && event.sessionId === "deepseek-main",
  );
  const childStart = events.find(
    (event) => event.eventName === "SessionStart" && event.sessionId === "deepseek-child",
  );
  assert.ok(spawn);
  assert.ok(stop);
  assert.ok(childStart);
  for (const event of [spawn, stop, childStart]) {
    for (const [key, value] of Object.entries(expectedAttribution)) {
      assert.equal(event.payload[key], value, `${event.eventName} ${key}`);
    }
  }
});
