import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const styles = readFileSync(
  path.resolve(import.meta.dirname, "../src/styles.css"),
  "utf8",
);
const app = readFileSync(
  path.resolve(import.meta.dirname, "../src/app.tsx"),
  "utf8",
);
const surface = readFileSync(
  path.resolve(import.meta.dirname, "../src/components/payload-surface.tsx"),
  "utf8",
);

function mediaBlock(maxWidth: number): string {
  const block = new RegExp(
    `@media \\(max-width: ${maxWidth}px\\) \\{([\\s\\S]*?)\\n\\}`,
  ).exec(styles);
  assert.ok(block, `src/styles.css must declare @media (max-width: ${maxWidth}px)`);
  return block[1];
}

/**
 * CAPTURED PAYLOAD is the canvas's third view, not a pane and not a dialog.
 * These rules are what makes that true visually: RUN HISTORY keeps the whole
 * left track, the payload owns the canvas cell the topology/trajectory use, and
 * the EVENTS column plus the playback bar step aside while it is on screen.
 */
test("RUN HISTORY owns the whole left track again", () => {
  // One row: the payload pane that used to share the column is gone, so the
  // run list keeps its full height at the same 240px width.
  assert.match(
    styles,
    /\.history-column \{\s*\n\s*grid-column: 1;\s*\n\s*display: grid;[\s\S]*?grid-template-rows: minmax\(0, 1fr\);/,
  );
  assert.doesNotMatch(
    styles,
    /\.history-column > \.history-pane \+ \.history-pane/,
  );
  assert.doesNotMatch(styles, /\.captured-payload \{/);
});

test("keeps the 240px left track (220px on narrow viewports)", () => {
  assert.match(styles, /--left-panel-width: 240px;/);
  assert.match(mediaBlock(1180), /--left-panel-width: 220px;/);
});

test("the payload view fills the canvas cell it replaces", () => {
  // It is a view, not a floating layer: no fixed size, no border, no shadow —
  // the same cell the topology and the trajectory fill.
  assert.match(
    styles,
    /\.payload-surface \{\s*\n\s*display: flex;\s*\n\s*width: 100%;\s*\n\s*height: 100%;/,
  );
  assert.doesNotMatch(styles, /\.payload-surface \{\s*\n\s*display: flex;\s*\n\s*width: min\(1440px/);
  // Header and mode switch stay put; only the body scrolls.
  assert.match(
    styles,
    /\.payload-surface \{[\s\S]*?flex-direction: column;[\s\S]*?overflow: hidden;/,
  );
  assert.match(styles, /\.payload-surface__main \{\s*\n\s*display: flex;\s*\n\s*flex: 1;/);
});

test("the payload view hides the EVENTS column and the playback bar", () => {
  // Two classes beat the single-class rules the layout uses elsewhere, so the
  // workspace drops to two tracks and the log column leaves the flow.
  assert.match(
    styles,
    /\.studio-workspace\.is-payload-view \{\s*\n\s*grid-template-columns: var\(--left-panel-width\) minmax\(0, 1fr\);/,
  );
  assert.match(
    styles,
    /\.studio-workspace\.is-payload-view \.log-column \{\s*\n\s*display: none;/,
  );
  // The canvas keeps the toolbar row and gives the footer's row to the
  // payload. The 48px header lines up with the RUN HISTORY header beside it.
  assert.match(
    styles,
    /\.canvas-column\.is-payload-view \{\s*\n\s*grid-template-rows: 48px minmax\(0, 1fr\);/,
  );
  // The app applies it, and stops rendering the footer at all.
  assert.match(app, /payloadView && "is-payload-view"/);
  assert.match(app, /const payloadView = activeView === "payload";/);
  // The fourth (mapping) view also hides the playback bar, so the guard may
  // carry an extra `&& !mappingView`; the payload guard stays first.
  assert.match(app, /\{!payloadView(?: && !mappingView)? \? \(\s*\n\s*<ReplayFooter/);
});

test("the payload head keeps one balanced row", () => {
  // The agent badge, message stepper and view switch live in the one canvas
  // toolbar above: the title block hugs the left edge (same 48px row as the
  // RUN HISTORY header) and this group takes only the width its content
  // needs, pinned right. The reading surface has no second header of its own;
  // the chain's search stays in the rail head.
  assert.match(styles, /\.canvas-toolbar:has\(\.toolbar-payload-head\) \{/);
  assert.match(
    styles,
    /\.canvas-column\.is-payload-view \.canvas-toolbar \{[\s\S]*?justify-content: flex-start;/,
  );
  assert.match(
    styles,
    /\.canvas-column\.is-payload-view \.toolbar-payload-head \{\s*\n\s*margin-left: auto;/,
  );
  assert.match(app, /className="toolbar-payload-head"/);
  assert.match(app, /<MessageStepper/);
  assert.match(app, /<ToggleGroup/);
  assert.doesNotMatch(surface, /className="payload-surface__head"/);
  assert.match(surface, /className="payload-surface__rail-search"/);
});

test("the empty state speaks from the canvas, never a second panel", () => {
  // One shell draws both states; the copy lives with the surface that shows it.
  assert.match(styles, /\.payload-surface__empty \{/);
  assert.match(surface, /payload-surface__empty/);
  assert.match(surface, /选择一条运行查看 Agent 记录/);
  assert.match(surface, /正在载入捕获事件…/);
});

test("the canvas switch names all three views, record first", () => {
  // Record · topology · trajectory, in one group, each with an aria label. The
  // record leads because reading what the agent did is the first question.
  assert.match(app, /label="Agent 记录视图"/);
  assert.match(app, /label="拓扑视图"/);
  assert.match(app, /label="轨迹视图"/);
  const group = app.slice(
    app.indexOf('className="canvas-view-switch"'),
    app.indexOf('label="轨迹视图"'),
  );
  assert.ok(group.includes("<Bot />"), "record icon");
  assert.ok(group.includes("<Network />"), "topology icon");
  const recordAt = group.indexOf("Agent 记录视图");
  const topologyAt = group.indexOf("拓扑视图");
  assert.ok(recordAt >= 0 && recordAt < topologyAt, "the record switch sits first");
  // Settings reads the same ordering from one table.
  assert.match(
    readFileSync(
      path.resolve(import.meta.dirname, "../src/config/app-config.ts"),
      "utf8",
    ),
    /\{ id: "payload", label: "Agent 记录" \},\s*\n\s*\{ id: "topology"/,
  );
});

test("a one-line field row stays a line, not a band", () => {
  // The related-data rows and the tool-call field rows are single-line most of
  // the time: their height comes from the text plus a small inset instead of a
  // fixed band, and a wrapped value still breathes.
  assert.match(styles, /\.payload-surface__field \{[\s\S]*?padding: 5px 8px;/);
  assert.match(styles, /\.payload-item__field \{[\s\S]*?padding: 3px 8px;/);
});

test("switching the reading fades in once, without a remount", () => {
  // The Agent transcript keeps its scroll position: the fade is a class on the
  // content wrapper, never a `key={viewMode}` remount.
  assert.match(surface, /entering && "is-entering"/);
  assert.match(styles, /\.payload-surface__content\.is-entering \{\s*\n\s*animation: payload-surface-enter/);
  assert.match(styles, /@keyframes payload-surface-enter/);
  assert.match(styles, /prefers-reduced-motion: reduce[\s\S]*?animation: none/);
  assert.doesNotMatch(surface, /<[^>]*\bkey=\{viewMode\}/);
});
