import assert from "node:assert/strict";
import test from "node:test";

import { buildFlow } from "../src/lib/trace-model.ts";
import { createDemoEvents } from "./helpers/demo-fixture.ts";

const events = createDemoEvents(2_000_000_000_000);

/**
 * `buildFlow` reuses a node/edge view across streamed batches. The reusable
 * part must be invisible: appending an event adds exactly one node, and a pair
 * close that lands in a later batch must not rewrite a previously handed-out
 * snapshot.
 */
test("an appended event extends the flow view by one node", () => {
  const before = buildFlow(events);
  const tail = {
    ...events[0],
    id: "appended-agent-message",
    eventName: "AgentMessage",
    capturedAt: "2099-01-01T00:00:00.000Z",
    payload: { message: "tail" },
  };
  const after = buildFlow([...events, tail]);

  assert.equal(after.nodes.length, before.nodes.length + 1);
  assert.equal(after.edges.length, after.nodes.length - 1);
  assert.equal(after.nodes.at(-1)?.data.eventName, "AgentMessage");
});

test("a pair close updates the live node but not an older snapshot", () => {
  const post = events.find((event) => event.eventName === "PostToolUse");
  assert.ok(post, "fixture needs a closed tool pair");
  const nodeId = `tool-${post.toolUseId}`;
  const open = buildFlow(events.slice(0, events.indexOf(post)));
  const closed = buildFlow(events);

  assert.equal(open.nodes.find((node) => node.id === nodeId)?.data.endEvent, null);
  const closedNode = closed.nodes.find((node) => node.id === nodeId);
  assert.ok(closedNode?.data.endEvent, "the pair is now closed");
  assert.ok(closedNode.data.duration && closedNode.data.duration > 0);
  assert.equal(
    open.nodes.find((node) => node.id === nodeId)?.data.endEvent,
    null,
    "the earlier handed-out snapshot stays as it was",
  );
});

test("a custom enabled-type set still filters the flow view", () => {
  const all = buildFlow(events).nodes.length;
  const limited = buildFlow(events, new Set(["PreToolUse"])).nodes.length;
  assert.ok(limited < all);
  assert.ok(
    buildFlow(events, new Set(["PreToolUse"])).nodes.every(
      (node) => node.data.eventName === "PreToolUse",
    ),
  );
});
