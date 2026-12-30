import assert from "node:assert/strict";
import test from "node:test";

import { buildExecutionTopology } from "../src/lib/execution-topology.ts";
import { createDemoEvents } from "./helpers/demo-fixture.ts";

const events = createDemoEvents(2_000_000_000_000);

/** The app derives topology from an array that grows on every batch. Comparing
 *  the incremental result with a full build of the same history (on another
 *  platform slot — this build ships identical atom configs) catches a fold that
 *  lost a count, a latest event or a subagent run. */
function shape(topology: ReturnType<typeof buildExecutionTopology>) {
  return {
    nodes: topology.nodes.map((node) => ({
      id: node.id,
      count: node.data.count,
      status: node.data.status,
      eventId: node.data.event?.id ?? null,
      endEventId: node.data.endEvent?.id ?? null,
      eventIds: node.data.eventIds,
    })),
    edgeCount: topology.edges.length,
    layerAtomIds: topology.layers.map((layer) => layer.atomIds),
    meta: topology.meta,
  };
}

test("appending a slice keeps topology state in step with a full rebuild", () => {
  const half = Math.floor(events.length / 2);
  buildExecutionTopology(events.slice(0, half));
  // This call folds only the appended half.
  const incremental = buildExecutionTopology(events, "chatgpt");
  // A different platform slot has no fold state, so it rebuilds from scratch.
  const full = buildExecutionTopology(events, "claude");

  assert.deepEqual(shape(incremental), shape(full));
});

test("a shorter history rebuilds instead of reusing a stale fold", () => {
  const full = buildExecutionTopology(events, "claude");
  // The current chatgpt slot holds the full history; a 5-event prefix cannot
  // match it, so it builds fresh state rather than reporting full-history data.
  const prefix = buildExecutionTopology(events.slice(0, 5), "chatgpt");
  assert.notDeepEqual(shape(prefix), shape(full));
  const fullNode = full.nodes.find((node) => node.data.eventIds.length > 5);
  const prefixNode = prefix.nodes.find((node) => node.id === fullNode?.id);
  assert.ok(fullNode && prefixNode);
  assert.ok(prefixNode.data.eventIds.length < fullNode.data.eventIds.length);
});
