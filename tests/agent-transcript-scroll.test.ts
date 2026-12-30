import assert from "node:assert/strict";
import test from "node:test";

import {
  AGENT_SCROLL_BOTTOM_EPSILON,
  AGENT_SCROLL_HIDDEN_STEP_THRESHOLD,
  followAfterAppend,
  isAgentTranscriptAtBottom,
  isGestureQuiet,
  isFollowingNewestStep,
  isLatestStepVisible,
  latestStepHiddenOutside,
  progressPanToNewestTick,
  progressTickLayout,
  PROGRESS_TICK_INSET,
  shouldDisarmProgressFollow,
  shouldRearmProgressFollow,
} from "../src/lib/agent-transcript-scroll.ts";

function viewport(scrollTop: number) {
  return { scrollTop, clientHeight: 300, scrollHeight: 1000 };
}

test("a reader at the end stays pinned and sees no jump affordance", () => {
  assert.equal(
    isAgentTranscriptAtBottom(viewport(700)),
    true,
    "exact bottom is the follow position",
  );
  assert.equal(
    isAgentTranscriptAtBottom(viewport(700 - AGENT_SCROLL_BOTTOM_EPSILON)),
    true,
    "a few pixels of rounding must not break live follow",
  );
});

test("scrolling back through the chain releases the follow position", () => {
  assert.equal(isAgentTranscriptAtBottom(viewport(0)), false);
  assert.equal(
    isAgentTranscriptAtBottom(viewport(700 - AGENT_SCROLL_BOTTOM_EPSILON - 1)),
    false,
    "one pixel past the threshold is no longer the bottom",
  );
});

test("content shorter than the viewport is always at the bottom", () => {
  assert.equal(
    isAgentTranscriptAtBottom({
      scrollTop: 0,
      clientHeight: 600,
      scrollHeight: 300,
    }),
    true,
  );
});

test("the newest step on screen hides the jump even above the bottom edge", () => {
  const view = { top: 100, bottom: 400 };
  // A tall last reply is visible in the viewport although the scroll
  // position is far from the end of the content.
  assert.equal(
    isLatestStepVisible(view, { top: 250, bottom: 900 }),
    true,
    "part of the newest step is on screen",
  );
  assert.equal(
    isLatestStepVisible(view, { top: 420, bottom: 900 }),
    false,
    "the newest step has scrolled below the viewport",
  );
  assert.equal(
    isLatestStepVisible(view, { top: -50, bottom: 90 }),
    false,
    "the newest step has scrolled above the viewport",
  );
});

test("the jump measures how far the newest step left the viewport, not wheel direction", () => {
  const view = { top: 100, bottom: 400 };
  assert.equal(
    latestStepHiddenOutside(view, { top: 250, bottom: 900 }),
    0,
    "a tall reply still being read never arms the pill",
  );
  assert.equal(
    latestStepHiddenOutside(view, { top: 400 + AGENT_SCROLL_HIDDEN_STEP_THRESHOLD, bottom: 900 }),
    AGENT_SCROLL_HIDDEN_STEP_THRESHOLD,
    "a step just at the threshold is still within tolerance",
  );
  assert.equal(
    latestStepHiddenOutside(view, { top: 400 + AGENT_SCROLL_HIDDEN_STEP_THRESHOLD + 1, bottom: 900 }),
    AGENT_SCROLL_HIDDEN_STEP_THRESHOLD + 1,
    "one pixel past the threshold arms it, whichever way the reader scrolled",
  );
  assert.equal(
    latestStepHiddenOutside(view, { top: -300, bottom: 100 - AGENT_SCROLL_HIDDEN_STEP_THRESHOLD - 1 }),
    AGENT_SCROLL_HIDDEN_STEP_THRESHOLD + 1,
    "the same rule applies above the viewport",
  );
  assert.ok(
    AGENT_SCROLL_HIDDEN_STEP_THRESHOLD > AGENT_SCROLL_BOTTOM_EPSILON,
    "the jump threshold sits well clear of the follow epsilon",
  );
});

/**
 * The one generous rule the append pin and the selection effects read live
 * from the DOM when a batch lands: a stale cached flag must never let a
 * programmatic pin undo a reader's in-flight wheel.
 */
test("a batch may follow at the bottom or while the newest step is on screen", () => {
  const container = viewport(700);
  const view = { top: 0, bottom: 300 };
  assert.equal(
    isFollowingNewestStep(container, view, { top: 250, bottom: 900 }),
    true,
    "the exact bottom is the follow position whatever the step rect says",
  );
  assert.equal(
    isFollowingNewestStep(viewport(300), view, { top: 250, bottom: 900 }),
    true,
    "a tall last reply still being read keeps following above the bottom edge",
  );
  assert.equal(
    isFollowingNewestStep(viewport(300), view, { top: 420, bottom: 900 }),
    false,
    "the newest step off-screen means the reader detached and the batch only counts",
  );
  assert.equal(
    isFollowingNewestStep(viewport(300), view, { top: -400, bottom: -20 }),
    false,
    "the newest step above the viewport is detached too — no gesture, no scroll",
  );
  assert.equal(
    isFollowingNewestStep(viewport(300), view, null),
    true,
    "an unmeasurable newest step keeps the optimistic follow",
  );
});

/**
 * A newly appended card grows `scrollHeight` and puts the last step just below
 * the viewport, so the raw post-append rule says "detached" for a reader who
 * never scrolled. The observed snapshot distinguishes growth from a gesture.
 */
test("an append under a reader at the tail keeps following", () => {
  const observed = { scrollTop: 700, following: true };
  // Post-append geometry: same scrollTop, taller content, last step out of
  // view — `isFollowingNewestStep` alone would report false here.
  const grown = { scrollTop: 700, clientHeight: 300, scrollHeight: 1100 };
  assert.equal(isFollowingNewestStep(grown, { top: 700, bottom: 1000 }, {
    top: 1000,
    bottom: 1120,
  }), false);
  assert.equal(
    followAfterAppend(false, grown.scrollTop, observed),
    true,
    "content growth with no scroll move resumes the follow",
  );
});

test("a reader who scrolled away is never re-captured by an append", () => {
  const observed = { scrollTop: 700, following: true };
  // The wheel already moved scrollTop (its rAF has not run yet) or the reader
  // was detached at the last observation — neither may be overridden.
  assert.equal(followAfterAppend(false, 640, observed), false);
  assert.equal(
    followAfterAppend(false, 700, { scrollTop: 700, following: false }),
    false,
  );
  // A genuinely following reader is still followed when the live rule agrees.
  assert.equal(followAfterAppend(true, 640, observed), true);
});

test("the progress pan only moves when the tick layer actually overflows", () => {
  assert.equal(progressPanToNewestTick(1, 100, 100, 0), 0);
  assert.equal(progressPanToNewestTick(1, 96, 100, 0), 0);
  assert.equal(progressPanToNewestTick(1, 400, 100, 0), 300);
  assert.equal(progressPanToNewestTick(0, 400, 100, 50), 0);
});

test("the progress pan lands the newest dot inside the window and holds still", () => {
  const layerWidth = 400;
  const trackWidth = 100;
  const pan = progressPanToNewestTick(1, layerWidth, trackWidth, 0);
  const center = PROGRESS_TICK_INSET + (layerWidth - 2 * PROGRESS_TICK_INSET);
  assert.equal(center - pan, trackWidth - PROGRESS_TICK_INSET);
  // A sub-pixel growth must not restart the 420ms slide.
  assert.equal(progressPanToNewestTick(1, layerWidth + 0.6, trackWidth, pan), pan);
});

test("progress dots lay out on a time axis with a per-segment minimum", () => {
  const t0 = 1_000_000;
  // Three turns: near-instant between 1→2 (floor only), a big idle gap
  // 2→3 (full capped extra). The natural width must grow with that gap.
  const { fracs, natural } = progressTickLayout([t0, t0 + 200, t0 + 40_000]);
  // First and last dots always pin the layer's ends.
  assert.equal(fracs[0], 0);
  assert.equal(fracs[fracs.length - 1], 1);
  // Two near-instant turns get only the floor; the wide gap gets floor + the
  // capped spread, so the middle dot sits left of centre.
  assert.ok(fracs[1] < 0.5, `fracs[1]=${fracs[1]} should sit before the middle`);
  // The natural width exceeds the two insets by the total inner span.
  assert.ok(natural > 2 * PROGRESS_TICK_INSET);
});

test("a run with no time gaps fills the track evenly instead of piling left", () => {
  // All timestamps identical → zero wall-clock span → dots spread evenly and
  // the natural width is driven by the caller's minimum, not by a 0px total.
  const { fracs, natural } = progressTickLayout([5, 5, 5], 300);
  assert.equal(fracs[0], 0);
  assert.equal(fracs[1], 0.5);
  assert.equal(fracs[2], 1);
  assert.equal(natural, 300);
});

test("an empty run degrades to the minimum layout; a single turn sits at the far right", () => {
  assert.deepEqual(progressTickLayout([]), { fracs: [], natural: 14 });
  // A lone turn is the newest turn, so it pins the layer's right edge
  // (frac 1) — the same place the multi-turn layout gives its last tick. The
  // reader is usually at the bottom (progress 100%) when a run has one turn,
  // so a far-left dot sat on the opposite side of the bar and read as gone.
  assert.deepEqual(progressTickLayout([7], 400), { fracs: [1], natural: 400 });
});

test("the progress strip follows only at the absolute bottom of the message", () => {
  // A real scroll away from the tail disarms; batches never do.
  assert.equal(shouldDisarmProgressFollow(true, false, true), true);
  assert.equal(shouldDisarmProgressFollow(true, true, true), false);
  assert.equal(shouldDisarmProgressFollow(true, false, false), false);
  assert.equal(shouldDisarmProgressFollow(false, false, true), false);
  // Re-arming requires the rising edge of "back at the bottom" from a scroll.
  assert.equal(shouldRearmProgressFollow(false, true, true), true);
  assert.equal(shouldRearmProgressFollow(false, true, false), false);
  assert.equal(shouldRearmProgressFollow(false, false, true), false);
  assert.equal(shouldRearmProgressFollow(true, true, true), false);
});

test("a streamed batch inside a real scroll gesture cannot pin the view", () => {
  // The gesture timestamp is written by real wheel / touch / scroll events.
  // Programmatic pins are excluded, so they never look like a gesture.
  assert.equal(isGestureQuiet(1_000, 1_000 - 40), false);
  assert.equal(isGestureQuiet(1_000, 1_000 - 120), false);
  assert.equal(isGestureQuiet(1_000, 1_000 - 200), true);
  assert.equal(isGestureQuiet(1_000, 0), true);
});
