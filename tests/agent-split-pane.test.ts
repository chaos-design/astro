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
  assert.match(surface, /aria-label="新增标签页"/);
  assert.match(surface, /payload-surface__agent-tab-add/);
  assert.match(surface, /createPortal\(/);
  assert.match(surface, /payload-surface__agent-menu is-portal/);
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

test("the workspace collapses to zero width via the header toggle and folds itself when no tab remains", () => {
  assert.doesNotMatch(surface, /payload-surface__agent-collapsed-rail/);
  assert.match(surface, /style=\{\{ width: splitCollapsed \? 0 : splitWidth \}\}/);
  assert.match(surface, /if \(tabStateRef\.current\.open\.length <= 1\)/);
  assert.match(surface, /visibleTabs\.length === 0 &&\s*\n\s*!splitCollapsed/);
  assert.match(
    app,
    /aria-label=\{\s*\n?\s*agentSplitCollapsed \? "展开右侧分栏" : "收起右侧分栏"/,
  );
  assert.match(app, /onClick=\{toggleAgentSplit\}/);
  assert.match(
    app,
    /writeStorageValue\(\s*\n\s*window\.localStorage,\s*\n\s*storageKeys\.agentSplitCollapsed,/,
  );
  assert.match(payloadViewBinding, /splitCollapsed=\{agentSplitCollapsed\}/);
  assert.match(payloadViewBinding, /onSplitCollapsedChange=\{setAgentSplitCollapsedPersisted\}/);
  // The split toggle carries an aria-label only — no native hover title.
  assert.doesNotMatch(app, /title="展开 SUB AGENT 分栏"/);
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
  assert.match(styles, /\.payload-surface__agent-pane--secondary\.is-collapsed \{[\s\S]*?max-width: 0;/);
  assert.match(styles, /\.payload-surface__agent-tabbar \{/);
  assert.match(styles, /\.payload-surface__agent-tab\.is-active \{/);
  assert.match(styles, /\.payload-surface__agent-menu \{/);
  assert.match(styles, /\.payload-surface__agent-menu\.is-portal \{[\s\S]*?position: fixed;/);
  assert.match(styles, /\.payload-surface__agent-tab-add \{[\s\S]*?position: sticky;\s*\n\s*right: 0;/);
  assert.match(styles, /\.payload-surface__agent-pane--secondary \{[\s\S]*?max-width: calc\(100% - 360px\);/);
  // Smooth width transitions on both sides, disabled while dragging.
  assert.match(styles, /\.payload-surface__rail \{[\s\S]*?transition: width 240ms/);
  assert.match(styles, /\.payload-surface__agent-pane--secondary \{[\s\S]*?transition: width 240ms/);
  assert.match(styles, /\.payload-surface__main\.is-rail-dragging \.payload-surface__rail,/);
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
  // The rail's right edge is a draggable, persisted divider.
  assert.match(surface, /payload-surface__rail-divider/);
  assert.match(surface, /onPointerDown=\{handleRailDividerPointerDown\}/);
  assert.match(surface, /onPointerMove=\{handleRailDividerPointerMove\}/);
  assert.match(surface, /onPointerUp=\{handleRailDividerPointerUp\}/);
  assert.match(surface, /persistRailWidth\(drag\.latest\)/);
  assert.match(surface, /onDoubleClick=\{resetRailWidth\}/);
  assert.match(config, /payloadRailWidth: "ASTROX_PAYLOAD_RAIL_WIDTH"/);
  assert.match(config, /export const payloadRailBounds = \{/);
  assert.match(config, /min: 300,/);
  assert.match(config, /export function resolveAgentRailWidth/);
  assert.match(styles, /\.payload-surface__rail-divider \{/);
  // Right-hand functions live in the top header, not in the Tab bar.
  assert.match(app, /aria-label="打开右侧功能"/);
  assert.match(app, /payload-surface__header-functions/);
  assert.match(app, /setPendingFunctionTab\(\{/);
  assert.match(app, /payload-surface__agent-menu is-portal is-header/);
  assert.match(app, /createPortal\(/);
  assert.match(app, /headerFunctionAnchor/);
  assert.match(payloadViewBinding, /pendingFunctionTab=\{pendingFunctionTab\}/);
  assert.match(surface, /pendingFunctionTab = null/);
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

test("the flow block groups each direction with its data and annotates labels", () => {
  assert.match(transcript, /agent-flow-block__cell is-wide/);
  assert.match(transcript, /agent-flow-block__correlation-row/);
  assert.match(transcript, /<JsonViewer compact value=\{structure\} \/>/);
  assert.match(jsonViewer, /compact = false/);
  assert.match(jsonViewer, /cn\("json-viewer", compact && "is-compact"\)/);
  // Outbound group = FAN-OUT + DATA TO CHILD; inbound = FAN-IN + DATA FROM CHILD.
  assert.match(transcript, /agent-flow-block__group is-outbound/);
  assert.match(transcript, /agent-flow-block__group is-inbound/);
  const outboundStart = transcript.indexOf("agent-flow-block__group is-outbound");
  const inboundStart = transcript.indexOf("agent-flow-block__group is-inbound");
  const toChild = transcript.indexOf("DATA TO CHILD", outboundStart);
  const fromChild = transcript.indexOf("DATA FROM CHILD", inboundStart);
  assert.ok(outboundStart < toChild && toChild < inboundStart && inboundStart < fromChild);
  // Labels carry icon + Chinese meaning.
  assert.match(transcript, /GitFork aria-hidden="true" \/>/);
  assert.match(transcript, /GitMerge aria-hidden="true" \/>/);
  assert.match(transcript, /<span>DATA TO CHILD<\/span>\s*\n\s*<em>下发数据 · 主 → 子<\/em>/);
  assert.match(transcript, /<span>DATA FROM CHILD<\/span>\s*\n\s*<em>回传数据 · 子 → 主<\/em>/);
  // Leading ordinal + "/total" removed from chips; status/role icons instead.
  assert.doesNotMatch(transcript, /agent-flow-block__chip-index/);
  assert.doesNotMatch(transcript, /agent-flow-block__chip-total/);
  assert.match(transcript, /className="agent-flow-block__chip-state"/);
  assert.match(transcript, /agent-flow-block__chip-note">待返回<\/span>/);
  assert.match(styles, /\.agent-flow-block__grid > \.agent-flow-block__group \{/);
  assert.match(styles, /\.agent-flow-block__group\.is-outbound \{/);
  assert.match(styles, /\.agent-flow-block__group\.is-inbound \{/);
  assert.match(styles, /\.agent-flow-block__chips \{[\s\S]*?flex-wrap: wrap;/);
  assert.match(styles, /\.agent-flow-block__chip\.is-flow-chip \{/);
  // JSON copy button stays pinned: frame doesn't scroll, rows do.
  assert.match(styles, /\.agent-flow-structure__json \{[\s\S]*?overflow: hidden;/);
  assert.match(styles, /\.agent-flow-structure__json \.json-viewer__rows \{[\s\S]*?max-height: 240px;[\s\S]*?overflow: auto;/);
  assert.match(styles, /\.json-viewer__copy \{[\s\S]*?position: absolute;/);
  // Event step labels use the step tone, not a flat muted grey.
  assert.match(styles, /\.agent-step--event \{[\s\S]*?--type-accent: var\(--log-tone\);/);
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

test("sub agent cards are left-aligned with roomier spacing and wrapping chips", () => {
  assert.match(styles, /\.agent-comm-card \{[\s\S]*?gap: 10px;\s*\n\s*padding: 10px 11px;/);
  assert.match(styles, /\.agent-comm-card__body \{[\s\S]*?align-items: flex-start;\s*\n\s*gap: 6px;/);
  assert.match(styles, /\.agent-comm-card__meta \{[\s\S]*?flex-wrap: wrap;/);
  assert.match(styles, /\.agent-comm-card__data \{[\s\S]*?gap: 4px;/);
});

test("a child pane keeps a bottom pill that expands its FAN-OUT / FAN-IN detail", () => {
  // Pill shows only the fan counts — no "SUB AGENT" label text.
  assert.doesNotMatch(communication, /<span>SUB AGENT<\/span>/);
  assert.match(communication, /FAN-OUT \{outboundRounds\} · FAN-IN \{inboundRounds\}/);
  assert.match(communication, /const outboundRounds =\s*\n\s*link\.outboundRounds\.length \|\| \(link\.outbound \? 1 : 0\);/);
  // The popover is the only shell: no nested .agent-flow wrapper / inner border.
  assert.match(communication, /className="agent-comm-menu is-detail"/);
  assert.doesNotMatch(
    communication,
    /className="agent-comm-menu is-detail"[\s\S]*?<div className="agent-flow">/,
  );
  assert.match(communication, /<SubagentDetail/);
  assert.match(communication, /onTabChange=\{setChildTab\}/);
  assert.match(communication, /const \[childTab, setChildTab\] = useState<PassKind>\("out"\)/);
  assert.match(styles, /\.agent-comm-menu\.is-detail \.agent-flow__detail \{[\s\S]*?border: 0;[\s\S]*?background: transparent;/);
});

test("a function is only offered when the message has data for it", () => {
  assert.match(app, /const messageTodos = latestTodoList\(activeEvents\);/);
  assert.match(app, /if \(messageTodos && messageTodos\.length > 0\) \{\s*\n\s*next\.push\(\{\s*\n\s*id: "function:todos"/);
  assert.match(app, /if \(messageLinks\.length > 0\) \{\s*\n\s*next\.push\(\{\s*\n\s*id: "function:subagents"/);
});

test("定位 jumps to the exact event inside the split tab and closes the popover", () => {
  assert.match(surface, /const focusTabEvent = useCallback/);
  assert.match(surface, /focusTabEvent\(id, eventId\)/);
  assert.match(surface, /const atom = atoms\.find\(\(item\) => item\.id === eventId\)/);
  assert.match(surface, /locateRequest=\{locateRequest\}/);
  assert.match(surface, /setLocateRequest\(\(current\) => current \+ 1\)/);
  assert.match(surface, /locateTargets\[activePane\.id\]/);
  assert.match(communication, /onClose\?\.\(\);/);
  assert.match(communication, /onClose=\{onClose\}/);
});
