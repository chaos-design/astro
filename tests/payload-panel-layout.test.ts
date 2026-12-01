import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const styles = readFileSync(
  path.resolve(import.meta.dirname, "../src/styles.css"),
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
 * CAPTURED PAYLOAD is a permanent peer of RUN HISTORY in the left column:
 * the column is a two-row grid, each row one independently scrolling pane, so
 * the two never fight over one scroll. The split is vertical, keeping the
 * 240px track and leaving the canvas untouched.
 */
test("splits the left column into two equal, independently scrolling panes", () => {
  // The base rule: two rows of equal, unclamped height.
  assert.match(
    styles,
    /\.history-column \{\s*\n\s*grid-column: 1;\s*\n\s*display: grid;[\s\S]*?grid-template-rows: minmax\(0, 1fr\) minmax\(0, 1fr\);/,
  );
  // Each pane owns its scroll (min-height 0 lets the grid row shrink,
  // overflow hidden moves scrolling onto the pane's own content).
  assert.match(
    styles,
    /\.history-column > \.history-pane \{\s*\n\s*min-width: 0;\s*\n\s*min-height: 0;\s*\n\s*overflow: hidden;/,
  );
  // The two panes divide with one hairline; the lower pane is CAPTURED PAYLOAD.
  assert.match(
    styles,
    /\.history-column > \.history-pane \+ \.history-pane \{\s*\n\s*border-top: 1px solid var\(--line\);/,
  );
});

test("collapsing the left column back to one row unmounts the payload pane", () => {
  // With the panel toggle collapsed there is a single row and both panes are
  // unmounted by the app, so no derivation runs for a closed column.
  assert.match(
    styles,
    /\.studio-workspace\.is-left-collapsed \.history-column \{\s*\n\s*grid-template-rows: minmax\(0, 1fr\);/,
  );
});

test("keeps the 240px left track (220px on narrow viewports)", () => {
  assert.match(styles, /--left-panel-width: 240px;/);
  // The narrow breakpoint shrinks the column, not the split.
  assert.match(mediaBlock(1180), /--left-panel-width: 220px;/);
});

test("the docked region stacks its Preview to one column instead of two", () => {
  // 240px cannot host the dialog's two-column Preview grid: the docked shell
  // stacks content above the related data, each scrolling on its own.
  assert.match(
    styles,
    /\.captured-payload \.payload-overlay__preview-grid \{\s*\n\s*grid-template-columns: minmax\(0, 1fr\);[\s\S]*?grid-template-rows: minmax\(0, 1fr\) minmax\(0, 1fr\);/,
  );
});

test("the panel owns its own loading / empty states, never a zero-run flash", () => {
  assert.match(styles, /\.captured-payload-panel__body \{/);
  assert.match(styles, /\.captured-payload-panel__skeleton \{/);
  assert.match(styles, /\.captured-payload-panel__empty \{[\s\S]*?color: var\(--muted\)/);
});
