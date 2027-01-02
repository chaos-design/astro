import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// The Agent message mode's split workspace: multiple sub agent transcripts and
// message-level functions in the right-hand content area, behind a draggable
// divider, with a collapse/expand affordance and local per-pane selection.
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
const jsonViewer = readFileSync(
  new URL("../src/components/json-viewer.tsx", import.meta.url),
  "utf8",
);
const app = readFileSync(new URL("../src/app.tsx", import.meta.url), "utf8");
const config = readFileSync(
  new URL("../src/config/app-config.ts", import.meta.url),
  "utf8",
);
const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

const payloadViewBinding = app.slice(
  app.indexOf("<PayloadSurface"),
  app.indexOf("/>", app.indexOf("<PayloadSurface")),
);

test("the Agent reading splits a tabbed workspace beside the active reading", () => {
  assert.match(surface, /payload-surface__agent-split/);
  assert.match(surface, /payload-surface__agent-pane--primary/);
  assert.match(surface, /payload-surface__agent-pane--secondary/);
  assert.match(surface, /buildAgentView\(pane\.events, platform\)/);
  assert.match(surface, /agentSplitPanes = \[\],\s*\n\s*agentSplitMessageKey/);
  assert.match(payloadViewBinding, /agentSplitPanes=\{agentSplitPanes\}/);
  assert.match(payloadViewBinding, /agentSplitMessageKey=\{agentSplitMessageKey\}/);
});

test("the app builds all panes for the displayed message", () => {
  // Sub agent links of the active message, plus the parent MAIN when reading
  // a child, plus the message's Todos / Sub Agents / JSON functions.
  assert.match(
    app,
    /subagentMessageGraph\.byParentMessageKey\.get\(messageKey\)\?\.outbound/,
  );
  assert.match(app, /id: "function:todos"/);
  assert.match(app, /id: "function:subagents"/);
  assert.match(app, /id: "function:code"/);
  assert.match(
    app,
    /if \(activeView !== "payload" \|\| payloadViewMode !== "agent" \|\| !activeSession\)/,
  );
  assert.match(payloadViewBinding, /messageKey=\{activePromptRun\?\.key \?\? null\}/);
});

test("the workspace supports multiple tabs, plus a launcher for other functions", () => {
  assert.match(surface, /role="tablist"/);
  assert.match(surface, /role="tab"/);
  assert.match(surface, /role="tabpanel"/);
  assert.match(surface, /aria-label=\{`关闭 \$\{pane\.title\}`\}/);
  assert.match(surface, /aria-label="打开更多 Sub Agent 或功能"/);
  assert.match(surface, /payload-surface__agent-menu/);
  assert.match(surface, /openTab\(pane\.id\)/);
  assert.match(surface, /closeTab\(pane\.id\)/);
  assert.match(surface, /selectTab\(pane\.id\)/);
  // Tab state is keyed by message and resets when stepping to another message.
  assert.match(surface, /const workspaceKey = `\$\{agentSplitMessageKey\}/);
  assert.match(surface, /id\.startsWith\("subagent:"\)/);
  // Clicking SUB AGENT badges / flow blocks opens a tab, not a full navigation.
  assert.match(surface, /onOpenSubagentTab=\{openSubagentTab\}/);
  assert.match(transcript, /const openChild = onOpenSubagentTab \?\? onOpenSession;/);
});

test("each transcript pane keeps its own selection and todos", () => {
  assert.match(surface, /const AgentSplitTranscriptPane = memo/);
  assert.match(surface, /const \[selectedEventId, setSelectedEventId\]/);
  assert.match(surface, /useEffect\(\(\) => \{\s*\n\s*setSelectedEventId\(null\);/);
  assert.match(surface, /latestTodoList\(pane\.events\)/);
  assert.match(
    surface,
    /<AgentTranscript\s*\n\s*view=\{view\}\s*\n\s*selectedEventId=\{selectedEventId\}/,
  );
});

test("the divider drags to resize and the width persists", () => {
  assert.match(surface, /payload-surface__agent-divider/);
  assert.match(surface, /onPointerDown=\{handleDividerPointerDown\}/);
  assert.match(surface, /onPointerMove=\{handleDividerPointerMove\}/);
  assert.match(surface, /onPointerUp=\{handleDividerPointerUp\}/);
  assert.match(
    surface,
    /container\.getBoundingClientRect\(\)\.width -\s*\n\s*agentSplitBounds\.primaryMin,/,
  );
  assert.match(surface, /setPointerCapture\(event\.pointerId\)/);
  assert.match(surface, /persistSplitWidth\(drag\.latest\);/);
  assert.match(surface, /onKeyDown=\{handleDividerKeyDown\}/);
  assert.match(surface, /onDoubleClick=\{resetSplitWidth\}/);
  assert.match(config, /export const agentSplitBounds = \{/);
  assert.match(config, /primaryMin: 360,/);
  assert.match(config, /resolveAgentSplitWidth/);
  assert.match(config, /resolveAgentSplitCollapsed/);
});

test("the workspace collapses to a slim rail with the expand affordance", () => {
  assert.match(surface, /payload-surface__agent-collapsed-rail/);
  assert.match(surface, /aria-label="展开 SUB AGENT 分栏"/);
  assert.match(surface, /setSplitPaneCollapsed\(false\)/);
  assert.match(surface, /setSplitPaneCollapsed\(true\)/);
  assert.match(
    surface,
    /writeStorageValue\(\s*\n\s*window\.localStorage,\s*\n\s*storageKeys\.agentSplitCollapsed,/,
  );
});

test("the split and its tab bar keep their geometry readable in CSS", () => {
  assert.match(styles, /\.payload-surface__agent-split \{/);
  assert.match(styles, /\.payload-surface__agent-divider \{/);
  assert.match(styles, /cursor: col-resize;/);
  assert.match(styles, /touch-action: none;/);
  assert.match(
    styles,
    /\.payload-surface__agent-split\.is-dragging \{[\s\S]*?user-select: none;/,
  );
  assert.match(styles, /\.payload-surface__agent-collapsed-rail \{/);
  assert.match(styles, /\.payload-surface__agent-tabbar \{/);
  assert.match(styles, /\.payload-surface__agent-tab\.is-active \{/);
  assert.match(styles, /\.payload-surface__agent-menu \{/);
  assert.match(styles, /\.payload-surface__agent-pane--secondary \{[\s\S]*?max-width: calc\(100% - 360px\);/);
});

test("the event rail fold toggle lives in the top header, not a lower strip", () => {
  assert.match(app, /aria-label=\{payloadRailCollapsed \? "展开事件栏" : "折叠事件栏"\}/);
  assert.match(app, /onClick=\{togglePayloadRail\}/);
  assert.match(app, /resolveAgentRailCollapsed\(window\.localStorage\)/);
  assert.match(
    app,
    /writeStorageValue\(\s*\n\s*window\.localStorage,\s*\n\s*storageKeys\.payloadRailCollapsed,/,
  );
  assert.doesNotMatch(surface, /payload-surface__rail-collapsed/);
  assert.match(config, /payloadRailCollapsed: "ASTROX_PAYLOAD_RAIL_COLLAPSED"/);
  assert.match(config, /export function resolveAgentRailCollapsed/);
  assert.match(styles, /\.payload-surface__rail\.is-collapsed \{[\s\S]*?width: 0;/);
  assert.match(
    styles,
    /\.payload-surface__rail\.is-collapsed \.payload-surface__atom-list \{[\s\S]*?visibility: hidden;/,
  );
});

test("the SUB AGENT mark on a step opens the child in the split content area", () => {
  assert.match(
    transcript,
    /subagentLink\?\.childSessionKey && onOpenSession \? \(\s*\n\s*\/\* A real button/,
  );
  assert.match(
    transcript,
    /onClick=\{\(\) => onOpenSession\(subagentLink\.childSessionKey!\)\}/,
  );
  assert.match(transcript, /"agent-step__subagent is-actionable"/);
  assert.match(styles, /button\.agent-step__subagent\.is-actionable \{/);
  assert.match(transcript, /className="agent-step__subagent"/);
  // The full badge name wraps instead of being cut off at 132px.
  assert.match(styles, /\.agent-step__subagent \{[\s\S]*?white-space: normal;/);
  assert.doesNotMatch(styles, /\.agent-step__subagent \{[\s\S]*?max-width: 132px/);
});

test("the flow block uses highlighted JSON, structured correlation and full-width data rows", () => {
  assert.match(transcript, /agent-flow-block__cell is-wide/);
  assert.match(transcript, /agent-flow-block__correlation-row/);
  assert.match(transcript, /<JsonViewer compact value=\{structure\} \/>/);
  assert.match(jsonViewer, /compact = false/);
  assert.match(jsonViewer, /cn\("json-viewer", compact && "is-compact"\)/);
  assert.match(transcript, /<dt>DATA TO CHILD<\/dt>/);
  assert.match(
    transcript,
    /className="agent-flow-block__cell is-wide is-data">\s*\n\s*<dt>DATA TO CHILD<\/dt>/,
  );
  assert.match(
    transcript,
    /className="agent-flow-block__cell is-wide is-data">\s*\n\s*<dt>DATA FROM CHILD<\/dt>/,
  );
  assert.match(styles, /\.agent-flow-block__correlation \{/);
  assert.match(styles, /\.agent-flow-block__correlation-row \{/);
  assert.match(styles, /\.agent-flow-structure__json \{[\s\S]*?max-height: 260px;/);
  assert.match(styles, /\.agent-flow-structure__json \.json-viewer__rows \{/);
});

test("todos and Sub Agents are scoped to the displayed message", async () => {
  assert.match(communication, /filterSummaryToMessage\(/);
  assert.match(
    readFileSync(
      new URL("../src/lib/subagent-messages.ts", import.meta.url),
      "utf8",
    ),
    /export function filterSummaryToMessage\([\s\S]*?item\.parentMessageKey === messageKey/,
  );
  assert.match(transcript, /messageKey = null/);
  assert.match(transcript, /messageKey=\{messageKey\}/);

  const {
    buildSubagentMessageGraph,
    sessionAgentSummary,
    filterSummaryToMessage,
  } = await import("../src/lib/subagent-messages.ts");
  const { buildSubagentRunIndex } = await import(
    "../src/lib/subagent-runs.ts"
  );
  const { buildSessionPromptRuns, buildSessions } = await import(
    "../src/lib/trace-model.ts"
  );
  const { createDemoEvents } = await import("./helpers/demo-fixture.ts");
  const now = 2_000_000_000_000;
  const base = createDemoEvents(now)[0];
  const attribution = {
    parentSessionId: "main-1",
    subagentAgent: "researcher",
    subagentHandle: "fork-1",
    subagentSessionId: "child-1",
  };
  const mk = (
    id: string,
    sessionId: string,
    eventName: string,
    at: number,
    payload: Record<string, unknown>,
  ) => ({
    ...base,
    id,
    sessionId,
    eventName,
    nativeEventName: eventName,
    capturedAt: new Date(now + at).toISOString(),
    payload,
  });
  const events = [
    mk("prompt-1", "main-1", "UserPromptSubmit", 0, { prompt: "first" }),
    mk("spawn-1", "main-1", "SubagentStart", 1_000, attribution),
    mk("stop-1", "main-1", "SubagentStop", 5_000, attribution),
    mk("prompt-2", "main-1", "UserPromptSubmit", 10_000, { prompt: "second" }),
    mk("child-prompt", "child-1", "UserPromptSubmit", 1_100, {
      ...attribution,
      prompt: "Find the callers",
    }),
    mk("child-reply", "child-1", "AgentMessage", 4_000, {
      ...attribution,
      message: "Found two callers",
    }),
  ];
  const sessions = buildSessions(events);
  const runs = new Map(
    sessions.map((session) => [session.key, buildSessionPromptRuns(session)]),
  );
  const index = buildSubagentRunIndex(sessions, runs);
  const graph = buildSubagentMessageGraph(sessions, index, runs);
  const mainKey = sessions.find((session) => session.id === "main-1")!.key;
  const summary = sessionAgentSummary(mainKey, graph);
  assert.ok(summary);
  assert.equal(summary, sessionAgentSummary(mainKey, graph));
  assert.equal(sessionAgentSummary("missing", graph), sessionAgentSummary("missing", graph));

  const link = summary.fanout[0];
  assert.ok(link?.parentMessageKey);
  const scoped = filterSummaryToMessage(summary, link.parentMessageKey);
  assert.equal(scoped.fanout.length, 1);
  assert.equal(scoped.fanout[0].key, link.key);
  const otherMessage = filterSummaryToMessage(summary, "nonexistent-message");
  assert.equal(otherMessage.fanout.length, 0);
  assert.equal(otherMessage.fanin.length, 0);
});
