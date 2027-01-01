import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  agentSwitchTargets,
  buildSubagentMessageGraph,
  describeMessageDataPass,
  describeSubagentFanin,
  describeSubagentFanout,
  describeSubagentTrigger,
  eventAgentMark,
  linkCorrelationFields,
  messageCorrelationForRun,
  readMessageDataPass,
  rootSessionKeyFor,
  sessionAgentSummary,
} from "../src/lib/subagent-messages.ts";
import { buildSubagentRunIndex } from "../src/lib/subagent-runs.ts";
import { buildSessionPromptRuns, buildSessions } from "../src/lib/trace-model.ts";
import type { TraceEvent } from "../src/types/trace.ts";
import { createDemoEvents } from "./helpers/demo-fixture.ts";

const now = 2_000_000_000_000;

function event(
  base: TraceEvent,
  id: string,
  sessionId: string,
  overrides: Record<string, unknown> = {},
): TraceEvent {
  return {
    ...base,
    id,
    sessionId,
    turnId: null,
    parentId: null,
    toolUseId: null,
    toolName: null,
    status: null,
    eventName: "Notification",
    nativeEventName: "Notification",
    payload: {},
    ...overrides,
  } as TraceEvent;
}

function buildGraph(events: TraceEvent[]) {
  const sessions = buildSessions(events);
  const promptRunsBySession = new Map(
    sessions.map((session) => [session.key, buildSessionPromptRuns(session)]),
  );
  const index = buildSubagentRunIndex(sessions, promptRunsBySession);
  const graph = buildSubagentMessageGraph(sessions, index, promptRunsBySession);
  return { sessions, promptRunsBySession, index, graph };
}

test("fan-out and fan-in groups carry the triggering parent message and positions", () => {
  const [base] = createDemoEvents(now);
  const child1 = {
    parentSessionId: "main-1",
    subagentAgent: "researcher",
    subagentHandle: "fork-1",
    subagentSessionId: "child-1",
  };
  const child2 = {
    parentSessionId: "main-1",
    subagentAgent: "reviewer",
    subagentHandle: "fork-2",
    subagentSessionId: "child-2",
  };
  const events = [
    event(base, "main-prompt", "main-1", {
      eventName: "UserPromptSubmit",
      capturedAt: new Date(now).toISOString(),
      payload: { prompt: "Research and review the change" },
    }),
    event(base, "spawn-1", "main-1", {
      eventName: "SubagentStart",
      capturedAt: new Date(now + 1_000).toISOString(),
      payload: child1,
    }),
    event(base, "spawn-2", "main-1", {
      eventName: "SubagentStart",
      capturedAt: new Date(now + 2_000).toISOString(),
      payload: child2,
    }),
    event(base, "stop-1", "main-1", {
      eventName: "SubagentStop",
      capturedAt: new Date(now + 5_000).toISOString(),
      payload: child1,
    }),
    event(base, "child-1-prompt", "child-1", {
      eventName: "UserPromptSubmit",
      capturedAt: new Date(now + 1_100).toISOString(),
      payload: { ...child1, prompt: "Find the callers" },
    }),
    event(base, "child-1-reply", "child-1", {
      eventName: "AgentMessage",
      capturedAt: new Date(now + 4_000).toISOString(),
      payload: { ...child1, message: "Found two callers" },
    }),
    event(base, "child-2-prompt", "child-2", {
      eventName: "UserPromptSubmit",
      capturedAt: new Date(now + 2_100).toISOString(),
      payload: { ...child2, prompt: "Review the diff" },
    }),
  ];
  const { sessions, promptRunsBySession, graph } = buildGraph(events);
  const main = sessions.find((session) => session.id === "main-1")!;
  const mainRun = promptRunsBySession.get(main.key)![0];

  assert.equal(graph.links.length, 2);
  const [first, second] = graph.links;
  assert.equal(first.name, "researcher");
  assert.equal(first.handle, "fork-1");
  assert.deepEqual(first.fanout, {
    groupKey: `${main.key}::${mainRun.key}`,
    index: 1,
    total: 2,
  });
  assert.deepEqual(second.fanout, {
    groupKey: `${main.key}::${mainRun.key}`,
    index: 2,
    total: 2,
  });
  assert.equal(first.parentMessageKey, mainRun.key);
  assert.equal(first.parentMessageTitle, mainRun.title);
  assert.equal(first.spawnSequence, 2);
  assert.equal(first.stopSequence, 4);
  assert.equal(first.returned, true);
  assert.deepEqual(first.fanin, {
    groupKey: `${main.key}::${mainRun.key}`,
    index: 1,
    total: 1,
  });
  assert.equal(second.returned, false);
  assert.equal(second.fanin, null);
  assert.equal(second.childSessionStatus, "active");

  // Spawn payload carried identity keys only: outbound falls back to the
  // child's own first prompt; inbound falls back to the child's reply.
  assert.equal(first.outbound?.source, "child-prompt");
  assert.equal(first.outbound?.text, "Find the callers");
  assert.equal(first.inbound?.source, "child-reply");
  assert.equal(first.inbound?.text, "Found two callers");

  assert.deepEqual(
    linkCorrelationFields(first).map((field) => field.label),
    ["parentSessionId", "subagentSessionId", "subagentHandle", "origin"],
  );

  const correlation = messageCorrelationForRun(mainRun.key, graph);
  assert.deepEqual(
    correlation.outbound.map((link) => link.key),
    [first.key, second.key],
  );
  assert.deepEqual(
    correlation.inbound.map((link) => link.key),
    [first.key],
  );

  const mainSummary = sessionAgentSummary(main.key, graph)!;
  assert.equal(mainSummary.identity.role, "main");
  assert.equal(mainSummary.identity.name, main.source);
  assert.equal(mainSummary.fanout.length, 2);
  assert.equal(mainSummary.fanin.length, 1);
  const child2Key = sessions.find((session) => session.id === "child-2")!.key;
  const child2Summary = sessionAgentSummary(child2Key, graph)!;
  assert.equal(child2Summary.identity.role, "subagent");
  assert.equal(child2Summary.identity.name, "reviewer");
  assert.equal(child2Summary.parent?.role, "main");
  assert.equal(child2Summary.parent?.name, main.source);
  assert.equal(child2Summary.link?.key, second.key);
});

test("event marks distinguish main and child names through the single attribution reader", () => {
  const [base] = createDemoEvents(now);
  const attribution = {
    parentSessionId: "main-1",
    subagentAgent: "general-purpose",
    subagentHandle: "fork-9",
    subagentSessionId: "child-9",
  };
  const events = [
    event(base, "main-event", "main-1"),
    event(base, "spawn-event", "main-1", {
      eventName: "SubagentStart",
      payload: attribution,
    }),
    event(base, "child-event", "child-9", {
      eventName: "AgentMessage",
      payload: { ...attribution, message: "done" },
    }),
  ];
  const { graph } = buildGraph(events);
  const mainMark = eventAgentMark(events[0], graph);
  assert.equal(mainMark.role, "main");
  assert.equal(mainMark.name, base.source);
  assert.equal(mainMark.link, null);

  const spawnMark = eventAgentMark(events[1], graph);
  assert.equal(spawnMark.role, "subagent");
  assert.equal(spawnMark.name, "general-purpose");
  assert.equal(spawnMark.handle, "fork-9");
  assert.equal(spawnMark.link?.spawnEventId, "spawn-event");

  const childMark = eventAgentMark(events[2], graph);
  assert.equal(childMark.role, "subagent");
  assert.equal(childMark.link?.childSessionId, "child-9");
});

test("write-parent steps keep trigger and data passing without a child session", () => {
  const [base] = createDemoEvents(now);
  const attribution = {
    parentSessionId: "main-1",
    subagentAgent: "worker",
    subagentHandle: "fork-3",
    subagentSessionId: "pi-child-3",
  };
  const events = [
    event(base, "wp-prompt", "main-1", {
      eventName: "UserPromptSubmit",
      payload: { prompt: "Run the delegated task" },
    }),
    event(base, "wp-spawn", "main-1", {
      eventName: "SubagentStart",
      payload: { ...attribution, description: "Interrogate PR46: UI wiring", task: "Inspect the failing test" },
    }),
    event(base, "wp-child-step", "main-1", {
      eventName: "AgentMessage",
      payload: { ...attribution, message: "subagent progress" },
    }),
    event(base, "wp-stop", "main-1", {
      eventName: "SubagentStop",
      payload: { ...attribution, result: "fixed the test" },
    }),
  ];
  const { graph } = buildGraph(events);
  assert.equal(graph.links.length, 1);
  const [link] = graph.links;
  assert.equal(link.childSessionKey, null);
  assert.equal(link.childSessionId, "pi-child-3");
  assert.equal(link.description, "Interrogate PR46: UI wiring");
  assert.equal(link.outbound?.source, "spawn");
  assert.equal(link.outbound?.text, "Inspect the failing test");
  assert.equal(link.inbound?.source, "stop");
  assert.equal(link.inbound?.text, "fixed the test");
  assert.equal(link.returned, true);
  assert.equal(link.fanin?.index, 1);
  const mark = eventAgentMark(events[2], graph);
  assert.equal(mark.role, "subagent");
  assert.equal(mark.name, "worker");
  assert.equal(mark.link?.key, link.key);
});

test("missing spawn evidence does not invent a trigger message", () => {
  const [base] = createDemoEvents(now);
  const events = [
    event(base, "main-only", "main-1", {
      eventName: "UserPromptSubmit",
      payload: { prompt: "No children here" },
    }),
    event(base, "orphan-child", "child-x", {
      eventName: "AgentMessage",
      payload: {
        parentSessionId: "no-parent-session",
        subagentAgent: "orphan",
        subagentSessionId: "child-x",
        message: "orphan reply",
      },
    }),
  ];
  const { graph } = buildGraph(events);
  assert.equal(graph.links.length, 1);
  const [link] = graph.links;
  assert.equal(link.name, "orphan");
  assert.equal(link.spawnEventId, null);
  assert.equal(link.parentMessageKey, null);
  assert.equal(link.parentMessageTitle, null);
  assert.equal(link.outbound, null);
  assert.equal(link.inbound?.source, "child-reply");
  assert.equal(link.inbound?.text, "orphan reply");
});

test("hosts without subagents keep an empty graph and main-only marks", () => {
  const events = createDemoEvents(now);
  const { graph } = buildGraph(events);
  assert.equal(graph.links.length, 0);
  assert.equal(graph.byParentMessageKey.size, 0);
  const mark = eventAgentMark(events[0], graph);
  assert.equal(mark.role, "main");
  assert.equal(mark.link, null);
});

test("readMessageDataPass separates primary text from extra fields", () => {
  const pass = readMessageDataPass(
    {
      parentSessionId: "main-1",
      subagentSessionId: "child-1",
      task: "Do the thing",
      priority: "high",
      meta: { retries: 2 },
    },
    "spawn",
    "evt-1",
  );
  assert.equal(pass?.text, "Do the thing");
  assert.deepEqual(pass?.fields, [
    { label: "priority", value: "high" },
    { label: "meta", value: '{"retries":2}' },
  ]);
  assert.equal(
    readMessageDataPass(
      { parentSessionId: "main-1", runtime: "DeepSeek" },
      "spawn",
      null,
    ),
    null,
  );
});

test("agent switcher targets walk from the root main session through fan-out order", () => {
  const [base] = createDemoEvents(now);
  const child1 = {
    parentSessionId: "main-1",
    subagentAgent: "researcher",
    subagentHandle: "fork-1",
    subagentSessionId: "child-1",
  };
  const child2 = {
    parentSessionId: "main-1",
    subagentAgent: "reviewer",
    subagentHandle: "fork-2",
    subagentSessionId: "child-2",
  };
  const events = [
    event(base, "t-main", "main-1", {
      eventName: "UserPromptSubmit",
      payload: { prompt: "Dispatch both children" },
    }),
    event(base, "t-s1", "main-1", {
      eventName: "SubagentStart",
      payload: child1,
    }),
    event(base, "t-s2", "main-1", {
      eventName: "SubagentStart",
      payload: child2,
    }),
    event(base, "t-c1", "child-1", {
      eventName: "UserPromptSubmit",
      payload: { ...child1, prompt: "Research" },
    }),
    event(base, "t-c2", "child-2", {
      eventName: "UserPromptSubmit",
      payload: { ...child2, prompt: "Review" },
    }),
  ];
  const { sessions, graph } = buildGraph(events);
  const mainKey = sessions.find((session) => session.id === "main-1")!.key;
  const child1Key = sessions.find((session) => session.id === "child-1")!.key;
  const child2Key = sessions.find((session) => session.id === "child-2")!.key;

  assert.equal(rootSessionKeyFor(child2Key, graph), mainKey);
  const targets = agentSwitchTargets(child2Key, graph);
  assert.deepEqual(
    targets.map((target) => [target.sessionKey, target.role, target.name, target.depth]),
    [
      [mainKey, "main", base.source, 0],
      [child1Key, "subagent", "researcher", 1],
      [child2Key, "subagent", "reviewer", 1],
    ],
  );
  assert.equal(targets[1].handle, "fork-1");
  assert.equal(targets[2].link?.parentMessageTitle, "Dispatch both children");
  // The main context with no children yields only the root target, so the
  // switcher still renders MAIN and a disabled placeholder.
  const lonely = buildGraph([
    event(base, "lonely", "main-solo", {
      eventName: "UserPromptSubmit",
      payload: { prompt: "Solo" },
    }),
  ]);
  const lonelyKey = lonely.sessions[0].key;
  assert.deepEqual(
    agentSwitchTargets(lonelyKey, lonely.graph).map((target) => target.role),
    ["main"],
  );
});

test("display helpers state trigger, fan positions and data pass status", () => {
  const [base] = createDemoEvents(now);
  const attribution = {
    parentSessionId: "main-1",
    subagentAgent: "worker",
    subagentHandle: "fork-7",
    subagentSessionId: "child-7",
  };
  const { graph } = buildGraph([
    event(base, "h-prompt", "main-1", {
      eventName: "UserPromptSubmit",
      payload: { prompt: "Trigger the worker" },
    }),
    event(base, "h-start", "main-1", {
      eventName: "SubagentStart",
      payload: attribution,
    }),
    event(base, "h-child", "child-7", {
      eventName: "AgentMessage",
      payload: { ...attribution, message: "worker result" },
    }),
  ]);
  const [link] = graph.links;
  assert.match(describeSubagentTrigger(link), /消息「Trigger the worker」/);
  assert.match(describeSubagentTrigger(link), /SubagentStart #002/);
  assert.equal(describeSubagentFanout(link), "1/1");
  assert.match(describeSubagentFanin(link), /PENDING/);
  assert.match(describeMessageDataPass(link.inbound), /worker result/);
  assert.equal(describeMessageDataPass(null), "未捕获");
});

test("toolbar, message rows and AGENT RECORD consume the one message graph", () => {
  const app = readFileSync(new URL("../src/app.tsx", import.meta.url), "utf8");
  const transcript = readFileSync(
    new URL("../src/components/agent-transcript.tsx", import.meta.url),
    "utf8",
  );
  const surface = readFileSync(
    new URL("../src/components/payload-surface.tsx", import.meta.url),
    "utf8",
  );
  const switcher = readFileSync(
    new URL("../src/components/agent-scope-switcher.tsx", import.meta.url),
    "utf8",
  );
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

  assert.match(app, /buildSubagentMessageGraph\(/);
  assert.match(app, /const subagentMessageGraph = useMemo/);
  assert.match(app, /<AgentScopeSelect/);
  // The agent header block (with the MAIN / SUB AGENT switcher) is mounted in
  // the trajectory header only: topology keeps its single title row.
  assert.match(app, /className="trajectory-header__agent"/);
  assert.match(app, /className="agent-header-block"/);
  assert.match(app, /agent-header-block"[\s\S]{0,3200}<AgentContextBar/);
  assert.match(app, /className="run-history__subagent-tag"[\s\S]{0,900}SUB AGENT ·/);
  assert.match(app, /className="run-history__main-tag"[\s\S]{0,900}MAIN ·/);
  assert.match(app, /className="toolbar-agent-badge"/);
  assert.match(app, /className="toolbar-summary__stream-text"/);
  assert.doesNotMatch(app, /atomic-log__role-icon/);
  assert.doesNotMatch(app, /atomic-log__subagent-tag/);
  assert.doesNotMatch(app, /atomic-log__main-tag/);
  assert.match(app, /TRIGGERED BY/);
  assert.match(app, /CORRELATION/);
  assert.match(app, /DATA TO CHILD/);
  assert.match(app, /DATA FROM CHILD/);
  assert.match(app, /FAN-OUT/);
  assert.match(app, /FAN-IN/);
  assert.match(app, /data-flow="fanout"/);
  assert.match(switcher, /aria-label="切换主 \/ 子 Agent"/);
  assert.match(switcher, /data-agent-role=\{active\.role\}/);
  assert.match(switcher, /SUB AGENT/);
  assert.match(switcher, /if \(children\.length === 0\) \{\s*\n\s*return null;/);
  assert.match(switcher, /GitFork/);
  assert.match(switcher, /Bot/);
  assert.match(switcher, /role="listbox"/);
  assert.match(switcher, /"agent-switch-item"/);
  assert.match(switcher, /AgentScopeSelect/);
  assert.match(switcher, /export function AgentContextBar/);
  assert.match(switcher, /function ContextCell/);
  assert.match(switcher, /agent-context-grid/);
  assert.match(switcher, /agent-context-cell/);
  assert.match(switcher, /export function agentReturnState/);
  assert.match(switcher, /export function AgentScopeSelect/);
  assert.match(switcher, /className="agent-switch-menu"/);
  assert.match(switcher, /className="agent-switch-item__avatar"/);
  assert.match(switcher, /describeSubagentFanin/);
  assert.match(switcher, /describeMessageDataPass/);
  assert.match(switcher, /link\?\.description \|\| target\.name/);
  assert.match(switcher, /data-role=\{target\.role\}/);
  assert.match(switcher, /className="agent-scope-select__meta"/);
  assert.match(switcher, /agent-context-cell__tip/);
  assert.match(switcher, /agent-switch-item__tip/);
  assert.match(switcher, /agent-switch-item__tip-title/);
  assert.match(switcher, /agent-switch-item__tip-row/);
  assert.match(switcher, /className="agent-switch-item__state"/);
  assert.match(switcher, /agent-switch-item__spinner/);
  assert.match(styles, /\.agent-switch-item__state\[data-state="running"\]/);
  assert.match(styles, /\.agent-switch-item__tip-row/);
  assert.match(styles, /@keyframes agent-switch-spin/);
  assert.doesNotMatch(switcher, /if \(!isChild && fanout\.length === 0\)/);
  assert.match(app, /GitFork/);
  assert.match(app, /hostDiffers/);
  assert.match(app, /role === "subagent" && hostDiffers/);

  assert.match(surface, /agentSummary=\{agentSummary\}/);
  assert.match(surface, /subagentGraph=\{subagentGraph\}/);
  assert.match(surface, /onOpenSession=\{onOpenSession\}/);
  assert.doesNotMatch(transcript, /AgentIdentityCard/);
  assert.doesNotMatch(transcript, /agent-step__main/);
  assert.match(transcript, /showsChildMessage/);
  assert.match(transcript, /showCrossAgentMarks/);
  assert.match(transcript, /step\.kind === "reply" \|\|/);
  assert.match(transcript, /className="agent-step__subagent"/);
  assert.match(transcript, /Agent to Agent/);
  assert.match(transcript, /<SubagentFlowBlock/);
  assert.match(transcript, /"agent-flow-block"/);
  assert.match(transcript, /DATA TO CHILD/);
  assert.match(transcript, /DATA FROM CHILD/);
  assert.match(transcript, /TRIGGERED BY/);
  assert.match(styles, /\.agent-context-bar \{/);
  assert.match(styles, /\.toolbar-agent-badge \{/);
  assert.match(styles, /\.agent-context-grid \{/);
  assert.match(styles, /\.agent-context-cell \{/);
  assert.match(styles, /\.toolbar-agent-status,/);
  assert.match(styles, /\.agent-transcript__subagent-pill \{/);
  assert.match(styles, /\.agent-comm-menu \{/);
  assert.doesNotMatch(styles, /\.atomic-log__role-icon \{/);
  assert.match(styles, /\.atomic-log__row \{[\s\S]*?grid-template-columns: 27px 6px/);
  assert.match(styles, /\.agent-scope-select \{/);
  assert.match(styles, /\.agent-switch-menu \{/);
  assert.match(styles, /\.agent-switch-item \{/);
  assert.match(styles, /\.agent-switch-item__avatar\[data-role="subagent"\]/);
  assert.match(styles, /\.agent-context-bar \{[\s\S]*?flex: 0 1 auto/);
  assert.doesNotMatch(styles, /\.agent-identity-card/);
  assert.match(styles, /\.agent-flow-block \{/);
  assert.match(transcript, /isAgentTool/);
  assert.match(transcript, /"agent-step--agent-tool"/);
  assert.match(styles, /\.agent-step\.agent-step--agent-tool \{/);
  assert.match(styles, /\.agent-step__call-bar-desc \{[\s\S]*?text-align: left/);
  assert.match(styles, /\.agent-step__call-name \{[\s\S]*?flex: 0 0 auto/);
});

test("late SubagentStart/Stop mirrors after the run terminal still bind to the trigger message", () => {
  const [base] = createDemoEvents(now);
  const child = {
    parentSessionId: "main-1",
    subagentAgent: "general-purpose",
    subagentHandle: "agent_a1",
    subagentSessionId: "child-1",
  };
  const events = [
    event(base, "p1", "main-1", {
      eventName: "UserPromptSubmit",
      capturedAt: new Date(now).toISOString(),
      payload: { prompt: "Launch a child" },
    }),
    event(base, "done", "main-1", {
      eventName: "Stop",
      capturedAt: new Date(now + 1_000).toISOString(),
      payload: { responseText: "done" },
    }),
    event(base, "spawn", "main-1", {
      eventName: "SubagentStart",
      capturedAt: new Date(now + 2_000).toISOString(),
      payload: { ...child, prompt: "do work", description: "Worker task" },
    }),
    event(base, "end", "main-1", {
      eventName: "SubagentStop",
      capturedAt: new Date(now + 3_000).toISOString(),
      payload: { ...child, description: "Worker task", result: "Child report" },
    }),
    event(base, "child-prompt", "child-1", {
      eventName: "UserPromptSubmit",
      capturedAt: new Date(now + 2_100).toISOString(),
      payload: { ...child, prompt: "do work" },
    }),
  ];
  const { sessions, promptRunsBySession, graph } = buildGraph(events);
  const main = sessions.find((session) => session.id === "main-1")!;
  const mainRun = promptRunsBySession.get(main.key)![0];
  const [link] = graph.links;

  // The late mirrors join the run that launched them (traceable in LOG /
  // AGENT RECORD) instead of reading 未捕获; both spawned and returned, so
  // the run settles back onto its terminal state.
  assert.equal(mainRun.events.length, 4);
  assert.equal(mainRun.status, "complete");
  assert.equal(mainRun.events.at(-1)?.eventName, "SubagentStop");
  assert.equal(link.parentMessageKey, mainRun.key);
  assert.equal(link.parentMessageTitle, "Launch a child");
  assert.equal(link.spawnSequence, 3);
  assert.equal(link.description, "Worker task");
  assert.equal(link.returned, true);
  assert.equal(link.inbound?.source, "stop");
  assert.equal(link.inbound?.text, "Child report");
  assert.equal(link.outbound?.source, "spawn");
  assert.equal(link.outbound?.text, "do work");
});

test("inbound data pass prefers the child's result over the task description", () => {
  const pass = readMessageDataPass(
    {
      parentSessionId: "main-1",
      subagentSessionId: "child-1",
      description: "Worker task",
      result: "Final child report",
    },
    "stop",
    "evt-2",
  );
  assert.equal(pass?.text, "Final child report");
  assert.deepEqual(pass?.fields, [{ label: "description", value: "Worker task" }]);
});

test("AGENT RECORD renders the communication panel and one unified header block", () => {
  const app = readFileSync(new URL("../src/app.tsx", import.meta.url), "utf8");
  const surface = readFileSync(
    new URL("../src/components/payload-surface.tsx", import.meta.url),
    "utf8",
  );
  const transcript = readFileSync(
    new URL("../src/components/agent-transcript.tsx", import.meta.url),
    "utf8",
  );
  const communication = readFileSync(
    new URL("../src/components/agent-communication.tsx", import.meta.url),
    "utf8",
  );
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

  assert.match(app, /className="agent-header-block"/);
  assert.match(app, /className="toolbar-agent-status"/);
  assert.match(app, /agentReturnState/);
  assert.match(app, /className="agent-header-block"[\s\S]{0,2600}<AgentContextBar/);
  assert.match(transcript, /<AgentCommunicationPanel/);
  // The child navigator no longer renders inside the transcript: the status
  // bar only carries the pill, the navigator lives in the AGENT FLOW panel.
  assert.doesNotMatch(surface, /<AgentCommunicationPanel/);
  assert.doesNotMatch(communication, /agent-comm-panel is-child/);
  assert.match(communication, /agent-transcript__subagent-pill/);
  assert.match(communication, /agent-comm-menu/);
  // The panel's header caption is gone; the pills read "SUB AGENTS" uniformly.
  assert.match(communication, /<span>SUB AGENTS<\/span>/);
  assert.doesNotMatch(communication, /agent-comm-menu__head/);
  assert.doesNotMatch(communication, /AGENT FLOW/);
  assert.doesNotMatch(communication, /SUB AGENT TASKS/);
  assert.match(communication, /<PopoverTrigger/);
  assert.match(transcript, /graph=\{subagentGraph\}/);
  assert.match(transcript, /summary=\{agentSummary\}/);
  assert.match(communication, /export function AgentCommunicationPanel/);
  assert.match(communication, /Sub Agent/);
  assert.match(communication, /查看子 Agent 消息/);
  // The card itself is the action: the old right-hand arrow button and the
  // "查看消息 →" copy are both gone, as is the in-panel child navigator.
  assert.doesNotMatch(communication, /查看消息 →/);
  assert.doesNotMatch(communication, /agent-comm-card__open/);
  assert.doesNotMatch(communication, /<ChildNavigator/);
  assert.doesNotMatch(communication, /返回 MAIN ·/);
  assert.doesNotMatch(communication, /上一个子 Agent/);
  assert.doesNotMatch(communication, /下一个子 Agent/);
  // The main card is the "back to MAIN" click target and the active child is
  // highlighted in the list; tag chips carry the sub-agent type and its id.
  assert.match(communication, /回到 MAIN/);
  assert.match(communication, /agent-comm-card", active && "is-active"/);
  // The old hover card and bottom-pinned detail are gone; clicking a 下发 /
  // 回传 line expands an inline FAN-OUT / FAN-IN accordion branch under that
  // card (non-exclusive — several cards may stay open at once).
  assert.doesNotMatch(communication, /<PassHoverCard/);
  assert.doesNotMatch(communication, /onMouseEnter/);
  assert.match(communication, /agent-comm-item__branch/);
  assert.match(communication, /<SubagentDetail/);
  assert.match(communication, /agent-flow__detail-tabs/);
  assert.match(communication, /role="tab"/);
  assert.match(communication, /useState<ReadonlyMap<string, PassKind>>/);
  assert.match(communication, /agent-flow-tag is-type/);
  assert.match(communication, /agent-flow-tag is-id/);
  // The adaptive form lays out 4 / 2 / 1 cells per row by content length and
  // shows every cell directly (no folding); the core payload gets a roomier
  // reading area.
  assert.match(communication, /agent-flow__detail-grid/);
  assert.match(communication, /function cellSpan/);
  assert.match(communication, /is-core/);
  assert.doesNotMatch(communication, /agent-flow__cell-toggle/);
  assert.doesNotMatch(communication, /展开全部|收起全部/);
  // Header is a left-right row: MAIN card left, close button right.
  assert.match(communication, /agent-flow__header-row/);
  assert.match(communication, /agent-comm-card__parent/);
  assert.match(communication, /PASS_SOURCE_LABEL/);
  assert.match(communication, /childSessionId/);
  assert.match(communication, /parentSessionId/);
  assert.match(communication, /触发消息/);
  assert.doesNotMatch(communication, /SUB AGENT · /);
  assert.match(communication, /下发 · 主 → 子/);
  assert.match(communication, /回传 · 子 → 主/);
  assert.match(communication, /describeSubagentFanout/);
  assert.match(communication, /没有子 Agent 任务/);
  // Every card stays clickable (including running children) with a fallback to
  // the parent session when there is no independent child session row.
  assert.match(communication, /childKey \?\? item\.parentSessionKey \?\? fallbackSessionKey/);
  assert.match(communication, /const SubagentCard = memo\(/);
  // Status wording and state come from the same runStatusLabels / display
  // status the external messages read.
  assert.match(communication, /statusBySessionKey/);
  assert.match(
    readFileSync(
      new URL("../src/components/agent-scope-switcher.tsx", import.meta.url),
      "utf8",
    ),
    /runStatusLabels\[status\]/,
  );
  assert.match(app, /subagentStatusByKey/);
  assert.match(communication, /agent-flow__fixed/);
  assert.match(styles, /\.agent-header-block \{/);
  assert.match(styles, /\.agent-comm-card \{/);
  assert.match(styles, /\.agent-flow__detail \{/);
  assert.match(styles, /\.agent-flow__detail-grid \{/);
  assert.match(styles, /\.agent-flow__cell\.is-span-2 \{/);
  assert.match(styles, /\.agent-flow__cell-value \{/);
  assert.match(styles, /\.agent-comm-card__state \{/);
  assert.match(styles, /\.agent-flow-tag \{/);
});

test("a failed child surfaces the host error instead of the task label", () => {
  const pass = readMessageDataPass(
    {
      parentSessionId: "main-1",
      subagentSessionId: "child-1",
      description: "Worker task",
      subagentStatus: "failed",
      error: "quota exhausted",
    },
    "stop",
    "evt-3",
  );
  assert.equal(pass?.text, "quota exhausted");
  assert.deepEqual(
    pass?.fields.map((field) => field.label),
    ["description", "subagentStatus"],
  );
});
