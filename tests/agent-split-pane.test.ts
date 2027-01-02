import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// The Agent message mode's split pane: the counterpart MAIN / SUB AGENT
// transcript beside the active reading, with a draggable divider (persisted
// width), a collapse / expand affordance, and its own local selection so a
// pane pick never moves the console selection.
const surface = readFileSync(
  new URL("../src/components/payload-surface.tsx", import.meta.url),
  "utf8",
);
const transcript = readFileSync(
  new URL("../src/components/agent-transcript.tsx", import.meta.url),
  "utf8",
);
const app = readFileSync(new URL("../src/app.tsx", import.meta.url), "utf8");
const config = readFileSync(
  new URL("../src/config/app-config.ts", import.meta.url),
  "utf8",
);
const styles = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");

// The canvas mount hands the surface the one pane model; the app owns the
// counterpart choice, the surface owns the geometry.
const payloadViewBinding = app.slice(
  app.indexOf("<PayloadSurface"),
  app.indexOf("/>", app.indexOf("<PayloadSurface")),
);

test("the Agent reading splits the counterpart transcript beside the active reading", () => {
  // The split wraps both panes: the primary keeps the active session's
  // transcript, the secondary projects the counterpart's own Agent view.
  assert.match(surface, /payload-surface__agent-split/);
  assert.match(surface, /payload-surface__agent-pane--primary/);
  assert.match(surface, /payload-surface__agent-pane--secondary/);
  assert.match(surface, /buildAgentView\(paneEvents, document\.platform\)/);
  // The pane model arrives as one prop; without it the reading is the single
  // transcript (the primary pane is unconditional, the secondary is not).
  assert.match(surface, /agentSplitPane = null,\s*\n\}: PayloadSurfaceProps\)/);
  assert.match(payloadViewBinding, /agentSplitPane=\{agentSplitPane\}/);
});

test("the app picks the conversation's other side for the pane", () => {
  // Reading MAIN shows the newest child run; reading a child shows its parent.
  assert.match(
    app,
    /activeSummary\.identity\.role === "subagent"\s*\n\s*\? activeSummary\.identity\.parentSessionKey\s*\n\s*: \(activeSubagentRuns\[0\]\?\.sessionKey \?\? null\);/,
  );
  // The pane is gated on the Agent sub-mode of the payload view only — no
  // other surface pays for the counterpart projection.
  assert.match(
    app,
    /if \(activeView !== "payload" \|\| payloadViewMode !== "agent"\) \{\s*\n\s*return null;\s*\n\s*\}\s*\n\s*if \(!activeSession\) \{/,
  );
});

test("the pane keeps its own selection and never moves the console selection", () => {
  assert.match(surface, /const \[paneActiveEventId, setPaneActiveEventId\]/);
  assert.match(
    surface,
    /useEffect\(\(\) => \{\s*\n\s*setPaneActiveEventId\(null\);\s*\n\s*\}, \[paneSessionKey\]\)/,
  );
  // The secondary transcript consumes the local selection, not the shared one.
  assert.match(
    surface,
    /<AgentTranscript\s*\n\s*view=\{paneView\}\s*\n\s*selectedEventId=\{paneActiveEventId\}/,
  );
});

test("the divider drags to resize and the width persists", () => {
  // Pointer capture on the divider; the drag clamps so the active reading
  // keeps its readable minimum; the width persists on release.
  assert.match(surface, /payload-surface__agent-divider/);
  assert.match(surface, /onPointerDown=\{handleDividerPointerDown\}/);
  assert.match(surface, /onPointerMove=\{handleDividerPointerMove\}/);
  assert.match(surface, /onPointerUp=\{handleDividerPointerUp\}/);
  assert.match(
    surface,
    /container\.getBoundingClientRect\(\)\.width -\s*\n\s*agentSplitBounds\.primaryMin,/,
  );
  assert.match(surface, /setPointerCapture\(event\.pointerId\)/);
  assert.match(
    surface,
    // The drag's final width is tracked on the drag state itself: React may
    // not have committed between the last pointermove and pointerup, so the
    // persistence must never read a stale render-time ref.
    /persistSplitWidth\(drag\.latest\);/,
  );
  // The keyboard resizes by the same pane, and double-click resets.
  assert.match(surface, /onKeyDown=\{handleDividerKeyDown\}/);
  assert.match(surface, /onDoubleClick=\{resetSplitWidth\}/);
  // Geometry bounds live in the one config table.
  assert.match(config, /export const agentSplitBounds = \{/);
  assert.match(config, /primaryMin: 360,/);
  assert.match(config, /resolveAgentSplitWidth/);
  assert.match(config, /resolveAgentSplitCollapsed/);
});

test("the pane collapses to a slim rail with the expand affordance", () => {
  assert.match(surface, /payload-surface__agent-collapsed-rail/);
  assert.match(surface, /aria-expanded=\{false\}/);
  assert.match(surface, /aria-label="展开 SUB AGENT 分栏"/);
  assert.match(surface, /setSplitPaneCollapsed\(false\)/);
  assert.match(surface, /setSplitPaneCollapsed\(true\)/);
  // Both directions persist the reader's choice.
  assert.match(
    surface,
    /writeStorageValue\(\s*\n\s*window\.localStorage,\s*\n\s*storageKeys\.agentSplitCollapsed,/,
  );
});

test("the split keeps its geometry and affordances readable in CSS", () => {
  assert.match(styles, /\.payload-surface__agent-split \{/);
  assert.match(styles, /\.payload-surface__agent-divider \{/);
  // The divider is a pointer target with a grip line; dragging disables
  // text selection and pointer steering inside the transcripts.
  assert.match(styles, /cursor: col-resize;/);
  assert.match(styles, /touch-action: none;/);
  assert.match(
    styles,
    /\.payload-surface__agent-split\.is-dragging \{[\s\S]*?user-select: none;/,
  );
  assert.match(styles, /\.payload-surface__agent-collapsed-rail \{/);
  // Role badge: violet for a SUB AGENT, teal for MAIN — the toolbar badge's
  // own vocabulary, so a pane is identifiable by color before its name.
  assert.match(
    styles,
    /\.payload-surface__agent-pane-badge\[data-agent-role="main"\] \{/,
  );
});

test("the event rail folds to a persisted slim strip", () => {
  // The rail carries a collapse toggle in its head and a slim strip when
  // folded; the choice persists like the split geometry.
  assert.match(surface, /payload-surface__rail-toggle/);
  assert.match(surface, /aria-label="折叠事件栏"/);
  assert.match(surface, /aria-label="展开事件栏"/);
  assert.match(surface, /resolveAgentRailCollapsed\(window\.localStorage\)/);
  assert.match(
    surface,
    /writeStorageValue\(\s*\n\s*window\.localStorage,\s*\n\s*storageKeys\.payloadRailCollapsed,/,
  );
  assert.match(config, /payloadRailCollapsed: "ASTROX_PAYLOAD_RAIL_COLLAPSED"/);
  assert.match(config, /export function resolveAgentRailCollapsed/);
  assert.match(styles, /\.payload-surface__rail\.is-collapsed \{/);
  // The list and controls stay mounted while folded — only hidden.
  assert.match(
    styles,
    /\.payload-surface__rail\.is-collapsed \.payload-surface__atom-list \{[\s\S]*?display: none;/,
  );
});

test("the SUB AGENT mark on a step opens the child session", () => {
  // When the child session exists the badge is a real button wired to
  // onOpenSession; without one it stays the passive annotated span.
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
  // The passive span branch still exists for the no-session fallback.
  assert.match(transcript, /className="agent-step__subagent"/);
});

test("the flow block reads as a stable two-column form, not an auto-fit scatter", () => {
  // Wide rows (trigger / correlation) span both columns; the four data cells
  // pair off; the sibling lists render as wrapped chips with position, and
  // the JSON payload boxes scroll instead of being clipped.
  assert.match(transcript, /agent-flow-block__cell is-wide/);
  assert.match(transcript, /agent-flow-block__chips/);
  assert.match(transcript, /agent-flow-block__chip is-count/);
  assert.match(transcript, /agent-flow-block__chip is-returned/);
  assert.match(styles, /\.agent-flow-block__grid \{[\s\S]*?grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(styles, /\.agent-flow-block__grid > div\.is-wide \{[\s\S]*?grid-column: 1 \/ -1;/);
  assert.match(styles, /\.agent-flow-block__chips \{[\s\S]*?max-height: 132px;/);
  assert.match(styles, /\.agent-flow-block__chip \{/);
  // No more side-label squeezing: the label sits above its value.
  assert.doesNotMatch(styles, /\.agent-flow-block__grid dt \{[\s\S]*?width: 88px/);
  assert.match(styles, /\.agent-flow-structure__json \{[\s\S]*?max-height: 200px;/);
});

test("sessionAgentSummary returns one stable object per graph+session", async () => {
  const { buildSubagentMessageGraph, sessionAgentSummary } = await import(
    "../src/lib/subagent-messages.ts"
  );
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
  const mk = (id: string, sessionId: string, eventName: string, at: number, payload: Record<string, unknown>) => ({
    ...base,
    id,
    sessionId,
    eventName,
    nativeEventName: eventName,
    capturedAt: new Date(now + at).toISOString(),
    payload,
  });
  const events = [
    mk("prompt", "main-1", "UserPromptSubmit", 0, { prompt: "go" }),
    mk("spawn", "main-1", "SubagentStart", 1_000, attribution),
    mk("stop", "main-1", "SubagentStop", 5_000, attribution),
    mk("child-prompt", "child-1", "UserPromptSubmit", 1_100, { ...attribution, prompt: "Find the callers" }),
    mk("child-reply", "child-1", "AgentMessage", 4_000, { ...attribution, message: "Found two callers" }),
  ];
  const sessions = buildSessions(events);
  const runs = new Map(
    sessions.map((session) => [session.key, buildSessionPromptRuns(session)]),
  );
  const index = buildSubagentRunIndex(sessions, runs);
  const graph = buildSubagentMessageGraph(sessions, index, runs);
  const mainKey = sessions.find((session) => session.id === "main-1")!.key;
  const first = sessionAgentSummary(mainKey, graph);
  const second = sessionAgentSummary(mainKey, graph);
  assert.ok(first);
  assert.equal(first, second);
  // A miss is cached too — repeated misses return the same null without
  // rebuilding.
  assert.equal(sessionAgentSummary("missing", graph), sessionAgentSummary("missing", graph));
});
