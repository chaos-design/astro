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
