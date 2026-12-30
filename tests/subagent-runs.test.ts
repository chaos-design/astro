import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  resolveSubagentViewPreference,
  storageKeys,
} from "../src/config/app-config.ts";
import { buildExecutionTopology } from "../src/lib/execution-topology.ts";
import { collectLiveRunKeys } from "../src/lib/run-history-state.ts";
import {
  pinLiveRunHistory,
  scopeLiveRunIndex,
  selectLiveRunHistory,
  selectVisibleRunHistory,
} from "../src/lib/run-history-window.ts";
import {
  buildSubagentRunIndex,
  focusForSession,
  getSubagentRunsForParent,
  getSubagentSessionParent,
  messageSubagent,
  nextMessageAgentFocus,
} from "../src/lib/subagent-runs.ts";
import { buildSessions, getMessageCategory } from "../src/lib/trace-model.ts";
import type { TraceEvent } from "../src/types/trace.ts";
import { createDemoEvents } from "./helpers/demo-fixture.ts";

const now = 2_000_000_000_000;

/** One clean canonical event from the demo dataset's envelope, with no terminal history. */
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

test("independent child sessions index under their parent and order by newest message start", () => {
  const [base] = createDemoEvents(now);
  const main = event(base, "main-1-start", "main-1");
  const attribution = {
    parentSessionId: "main-1",
    subagentAgent: "deepseek",
    subagentSessionId: "child-1",
  };
  const spawn = event(base, "spawn-1", "main-1", {
    eventName: "SubagentStart",
    payload: attribution,
  });
  const childA = event(base, "child-a", "child-1", {
    payload: attribution,
  });
  const childB = event(base, "child-b", "child-2", {
    capturedAt: new Date(now + 10_000).toISOString(),
    payload: { ...attribution, subagentSessionId: "child-2" },
  });
  const sessions = buildSessions([main, spawn, childA, childB]);
  const index = buildSubagentRunIndex(sessions);

  assert.equal(messageSubagent(main), false);
  assert.equal(messageSubagent(spawn), true);
  assert.equal(messageSubagent(childA), true);
  assert.equal(getMessageCategory(spawn), "subagent");

  assert.equal(index.bySessionKey.size, 2);
  assert.equal(
    getSubagentSessionParent(
      sessions.find((item) => item.id === "child-1")!,
      index,
    ),
    `${base.source}::main-1`,
  );
  const runs = getSubagentRunsForParent(`${base.source}::main-1`, index);
  assert.deepEqual(
    runs.map((run) => run.sessionId),
    ["child-2", "child-1"],
  );
  assert.equal(runs[0].name, "deepseek");
});

test("write-parent subagent events mark messages without creating a child session run", () => {
  const [base] = createDemoEvents(now);
  const main = event(base, "pi-main", "main-1");
  const childEvent = event(base, "pi-child", "main-1", {
    payload: {
      parentSessionId: "main-1",
      subagentAgent: "general-purpose",
      subagentHandle: "fork-1",
      subagentSessionId: "pi-child-1",
    },
  });
  const sessions = buildSessions([main, childEvent]);
  const index = buildSubagentRunIndex(sessions);

  assert.equal(index.byParent.size, 0);
  assert.equal(index.bySessionKey.size, 0);
  assert.equal(messageSubagent(childEvent), true);
  assert.equal(messageSubagent(main), false);
});

test("orphan SubagentStart does not guess a child run or a parent session", () => {
  const [base] = createDemoEvents(now);
  const main = event(base, "orphan-main", "main-1");
  const orphan = event(base, "orphan-start", "main-1", {
    eventName: "SubagentStart",
    payload: { subagent_id: "lost-worker" },
  });
  const sessions = buildSessions([main, orphan]);
  const index = buildSubagentRunIndex(sessions);

  assert.equal(index.byParent.size, 0);
  assert.equal(messageSubagent(orphan), false);
  assert.equal(getMessageCategory(orphan), "subagent");
});

test("hosts without subagents keep an empty index and unchanged liveness", () => {
  const events = createDemoEvents(now);
  const sessions = buildSessions(events);
  const index = buildSubagentRunIndex(sessions);

  assert.equal(index.byParent.size, 0);
  assert.equal(index.bySessionKey.size, 0);
  assert.equal(events.some(messageSubagent), false);
  assert.equal(collectLiveRunKeys(sessions, new Map(), now).size, 0);
});

test("child sessions reuse the single live run judgement", () => {
  const [base] = createDemoEvents(now);
  const recent = new Date(now - 60_000).toISOString();
  const main = event(base, "live-main", "main-1", {
    capturedAt: recent,
    eventName: "Stop",
  });
  const child = event(base, "live-child", "child-live", {
    capturedAt: recent,
    status: "active",
    payload: { parentSessionId: "main-1", subagentSessionId: "child-live" },
  });
  const sessions = buildSessions([main, child]);
  const index = buildSubagentRunIndex(sessions);
  const promptRunsBySession = new Map(
    sessions.map((session) => [session.key, []]),
  );

  const childKey = sessions.find((item) => item.id === "child-live")!.key;
  const mainKey = sessions.find((item) => item.id === "main-1")!.key;
  assert.equal(index.bySessionKey.has(childKey), true);
  const live = collectLiveRunKeys(sessions, promptRunsBySession, now);
  assert.equal(live.has(childKey), true);
  assert.equal(live.has(mainKey), false);

  // The child runs through the exact same window, pin, live filter and scope
  // helpers as a main run: no second liveness rule or list.
  const scoped = scopeLiveRunIndex(sessions, live, sessions);
  assert.equal(scoped.keys.has(childKey), true);
  const visible = pinLiveRunHistory(
    selectVisibleRunHistory(sessions, now, 3, scoped.keys),
    scoped.keys,
  );
  assert.equal(visible[0]?.key, childKey);
  const liveOnly = selectLiveRunHistory(sessions, scoped.keys);
  assert.deepEqual(
    liveOnly.map((session) => session.key),
    [childKey],
  );
});

test("RUN HISTORY and LOG markers read the single attribution source", () => {
  const app = readFileSync(new URL("../src/app.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const model = readFileSync(
    new URL("../src/lib/trace-model.ts", import.meta.url),
    "utf8",
  );

  assert.match(model, /export function getSubagentAttribution/);
  assert.match(app, /eventAgentMark\(event, subagentGraph\)/);
  assert.match(app, /className="run-history__subagent-tag"/);
  assert.match(app, /className="run-history__main-tag"/);
  assert.match(app, /className="run-history__parent-link"/);
  assert.match(app, /"atomic-log__role-icon"/);
  assert.match(app, /className="toolbar-agent-badge"/);
  assert.match(styles, /\.run-history__tags \.run-history__subagent-tag/);
  assert.match(styles, /\.run-history__tags \.run-history__main-tag/);
  assert.match(styles, /\.atomic-log__role-icon \{/);
  assert.match(styles, /\.atomic-log__role-icon\.is-subagent \{/);
  assert.match(styles, /\.toolbar-agent-badge \{/);
  assert.match(styles, /\.run-history__tags \.run-history__parent-link/);
});

test("main/subagent focus switches with one field and resets on session change", () => {
  const [base] = createDemoEvents(now);
  const main = event(base, "focus-main", "main-1");
  const childA = event(base, "focus-child-a", "child-1", {
    capturedAt: new Date(now - 20_000).toISOString(),
    payload: { parentSessionId: "main-1", subagentSessionId: "child-1" },
  });
  const childB = event(base, "focus-child-b", "child-2", {
    capturedAt: new Date(now - 10_000).toISOString(),
    payload: { parentSessionId: "main-1", subagentSessionId: "child-2" },
  });
  const sessions = buildSessions([main, childA, childB]);
  const index = buildSubagentRunIndex(sessions);
  const mainKey = sessions.find((item) => item.id === "main-1")!.key;

  assert.deepEqual(focusForSession(mainKey, index), { kind: "main" });
  const toChild = nextMessageAgentFocus({ kind: "main" }, mainKey, index);
  assert.equal(toChild?.sessionKey, `${base.source}::child-2`);
  assert.deepEqual(toChild?.focus, {
    kind: "subagent",
    subagentSessionId: "child-2",
  });
  assert.deepEqual(
    focusForSession(toChild!.sessionKey, index),
    toChild!.focus,
  );
  const backToMain = nextMessageAgentFocus(toChild!.focus, mainKey, index);
  assert.deepEqual(backToMain, {
    focus: { kind: "main" },
    sessionKey: mainKey,
  });
  assert.equal(
    nextMessageAgentFocus({ kind: "main" }, "no-children", index),
    null,
  );
});

test("subagent view preference defaults to main and rejects invalid values", () => {
  assert.equal(storageKeys.subagentView, "ASTROX_SUBAGENT_VIEW");
  const storage = (value: string | null) => ({
    getItem: () => value,
  });
  assert.equal(resolveSubagentViewPreference(storage(null)), "main");
  assert.equal(resolveSubagentViewPreference(storage("bogus")), "main");
  assert.equal(
    resolveSubagentViewPreference(storage("subagent")),
    "subagent",
  );
});

test("main/subagent switching lives in the canvas toolbar, not the LOG header", () => {
  const app = readFileSync(new URL("../src/app.tsx", import.meta.url), "utf8");
  const switcher = readFileSync(
    new URL("../src/components/agent-scope-switcher.tsx", import.meta.url),
    "utf8",
  );
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  const settings = readFileSync(
    new URL("../src/components/settings-dialog.tsx", import.meta.url),
    "utf8",
  );

  assert.match(app, /useState<MessageAgentFocus>\(\{ kind: "main" \}\)/);
  assert.match(app, /storageKeys\.subagentView/);
  assert.match(app, /<AgentScopeSelect/);
  assert.match(app, /agentSwitchTargets\(activeSession\.key, subagentMessageGraph\)/);
  assert.match(switcher, /className="agent-scope-select"/);
  assert.match(switcher, /aria-haspopup="listbox"/);
  assert.match(switcher, /role="listbox"/);
  assert.match(switcher, /className="agent-switch-menu"/);
  assert.doesNotMatch(app, /atomic-log__agent-toggle/);
  assert.doesNotMatch(styles, /atomic-log__agent-toggle/);
  // The switcher sits inside the shared canvas toolbar summary line.
  const toolbar = app.slice(
    app.indexOf('className="canvas-toolbar'),
    app.indexOf('className="runtime-canvas-stack'),
  );
  assert.match(toolbar, /<AgentScopeSelect/);
  assert.match(styles, /\.agent-switch-menu \{/);
  assert.match(styles, /\.agent-switch-item \{/);
  assert.match(styles, /\.toolbar-context \{/);
  assert.match(settings, /onSubagentViewChange/);
  assert.match(settings, /画布顶栏的 MAIN \/ SUB AGENT 切换控件/);
});

test("topology subdomain and Agent view consume the canonical attribution", () => {
  const [base] = createDemoEvents(now);
  const attribution = {
    parentSessionId: "main-1",
    subagentAgent: "deepseek",
    subagentSessionId: "child-session-9",
  };
  const events = [
    event(base, "topo-main", "main-1"),
    event(base, "topo-start", "main-1", {
      eventName: "SubagentStart",
      payload: attribution,
    }),
    event(base, "topo-child", "main-1", {
      eventName: "AgentMessage",
      payload: { ...attribution, message: "child reply" },
    }),
    event(base, "topo-stop", "main-1", {
      eventName: "SubagentStop",
      payload: attribution,
    }),
  ];
  const topology = buildExecutionTopology(events, "chatgpt");
  assert.equal(topology.meta.subagentCount, 1);
  assert.ok(
    topology.layers.some((layer) => layer.id === "subagent-child-session-9"),
  );
  assert.ok(
    topology.nodes.some(
      (node) => node.data.layer === "subagent-child-session-9",
    ),
  );

  const agentView = readFileSync(
    new URL("../src/lib/agent-view.ts", import.meta.url),
    "utf8",
  );
  const app = readFileSync(new URL("../src/app.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(agentView, /getSubagentAttribution/);
  assert.match(app, /<AgentScopeSelect/);
  assert.match(styles, /\.agent-scope-select \{/);
  assert.match(styles, /\.agent-switch-item \{/);
  assert.match(styles, /\.agent-step__subagent/);
  assert.match(styles, /\.agent-context-bar/);
  assert.match(styles, /\.agent-flow-block/);
});
