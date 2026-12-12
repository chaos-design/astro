/**
 * Scroll bookkeeping for the Agent view's single scroll container.
 *
 * Keeping the bottom test here (instead of inline in the component) makes the
 * threshold a named, testable rule: a reader who is a few pixels short of the
 * last step is still "at the bottom", so a streamed batch may keep following
 * without yanking them. Whether the newest step is in the reader's viewport
 * drives the centered affordance: it stays hidden while the newest message is
 * visible and appears — as a loading pill while the run executes, as a plain
 * quick-scroll button after it ends — only once that step has left the view by
 * more than the threshold. Scroll direction is never consulted: the control
 * answers "is the newest message still on screen", not "which way did the
 * reader last wheel".
 */
export const AGENT_SCROLL_BOTTOM_EPSILON = 24;

/**
 * How far the newest step must sit *outside* the viewport before the centered
 * jump pill offers itself. A few pixels of overlap still count as "the reader
 * is looking at the newest message" (live follow keeps pinning, the pill stays
 * out of the way); once the whole step is out of view by this much, the reader
 * is reading history and the jump reads as available. It is a position rule —
 * the reader can arrive up there scrolling up, scrolling down or through an
 * explicit locate — so the pill never flickers with the last wheel direction.
 */
export const AGENT_SCROLL_HIDDEN_STEP_THRESHOLD = 64;

/**
 * A real scroll gesture is still in flight for this long. A streamed batch
 * landing inside the window must not pin the view back to the tail: the reader
 * is moving on purpose, and "the newest step is still partly visible" is not
 * proof they want to follow it.
 */
export const AGENT_SCROLL_GESTURE_QUIET_MS = 160;

export function isGestureQuiet(
  now: number,
  lastGestureAt: number,
  quietMs = AGENT_SCROLL_GESTURE_QUIET_MS,
): boolean {
  return now - lastGestureAt > quietMs;
}

export function isAgentTranscriptAtBottom(element: {
  readonly clientHeight: number;
  readonly scrollHeight: number;
  readonly scrollTop: number;
}): boolean {
  return (
    element.scrollHeight - element.scrollTop - element.clientHeight <=
    AGENT_SCROLL_BOTTOM_EPSILON
  );
}

/**
 * Whether the newest step is anywhere in the reader's viewport. Being within a
 * few pixels of the bottom is only an approximation: a tall last reply can
 * still be on screen while the scroll position is well above the bottom. Live
 * following uses this generous test so it keeps pinning while the reader is
 * reading that reply.
 */
export function isLatestStepVisible(
  viewport: { readonly top: number; readonly bottom: number },
  step: { readonly top: number; readonly bottom: number },
): boolean {
  return step.bottom > viewport.top && step.top < viewport.bottom;
}

/**
 * Whether a streamed batch may keep following the tail: the reader is within a
 * few pixels of the bottom, or the newest step is still anywhere in the
 * viewport (a tall last reply can be on screen well above the bottom edge).
 * This is the one generous rule behind live pinning — the append pin / selection
 * effects read it live from the DOM at the moment a batch lands, so a batch
 * arriving between a wheel gesture and its rAF cannot undo the reader with a
 * stale flag. The component pairs this live verdict with a snapshot taken at
 * the last *observed* scroll position so a newly appended card (which grows
 * `scrollHeight` and pushes the last step below the edge) is not mistaken for
 * a reader who scrolled away. An unmeasurable newest step keeps the optimistic
 * follow.
 */
export function isFollowingNewestStep(
  container: {
    readonly clientHeight: number;
    readonly scrollHeight: number;
    readonly scrollTop: number;
  },
  viewport: { readonly top: number; readonly bottom: number },
  lastStep: { readonly top: number; readonly bottom: number } | null,
): boolean {
  if (isAgentTranscriptAtBottom(container)) {
    return true;
  }
  if (!lastStep) {
    return true;
  }
  return isLatestStepVisible(viewport, lastStep);
}

/**
 * Tie-breaker for a batch that appended under a reader who never scrolled.
 *
 * `isFollowingNewestStep` reads the *post-append* DOM: a new card grows
 * `scrollHeight` and pushes the last step just below the viewport edge, so the
 * raw rule reports "detached" for a reader who is still pinned to the tail.
 * The component records the posture at the last *observed* scroll position;
 * if `scrollTop` has not moved since then and the reader was following, the
 * change is content growth, not a gesture — keep following. A real wheel
 * gesture changes `scrollTop`, so this tie-breaker can never override it.
 */
export function followAfterAppend(
  following: boolean,
  scrollTop: number,
  observed: { readonly scrollTop: number; readonly following: boolean },
): boolean {
  return following || (scrollTop === observed.scrollTop && observed.following);
}

/**
 * How many pixels of the newest step are completely outside the viewport.
 * Zero while any part of it is on screen, so a reader in the middle of a tall
 * live reply is never offered a jump away from the message they are reading.
 * Only when the step has left the view does the distance grow; that is the one
 * signal the centered pill uses, independent of how the reader got there.
 */
export function latestStepHiddenOutside(
  viewport: { readonly top: number; readonly bottom: number },
  step: { readonly top: number; readonly bottom: number },
): number {
  return Math.max(0, viewport.top - step.bottom, step.top - viewport.bottom);
}

/** Half a progress tick's hit area: the first / last dot stays whole inside
 *  the track instead of being clipped by its overflow window. */
export const PROGRESS_TICK_INSET = 7;

/**
 * The floor gap between two adjacent dots, in the layer's own (un-stretched)
 * pixels. Every turn pair gets at least this much space, so a dense run can
 * never collapse into a dotted line — it overflows the track and pans instead.
 */
export const PROGRESS_TICK_MIN_GAP_PX = 11;

/**
 * Extra space a time gap between two turns buys, per unit of
 * `PROGRESS_TICK_REF_GAP_MS` of real elapsed time. This is the "spacing by
 * time" part of the minimum: the further apart two turns sat in the wall clock,
 * the more room their dots get, so a run with long idle gaps reads as a true
 * timeline rather than an even row of beads.
 */
export const PROGRESS_TICK_SPREAD_PX = 10;

/** How much real time (ms) maps to one extra spread unit between two dots. */
export const PROGRESS_TICK_REF_GAP_MS = 800;

/** Cap on the extra spread a single gap can add, so one long idle pause does
 *  not carve an absurd hole out of the strip. */
export const PROGRESS_TICK_CAP_UNITS = 6;

/**
 * Lay out the progress dots on a **time axis** instead of a uniform one.
 *
 * Each tick owns the gap to the next one. That gap is a minimum floor plus a
 * time-scaled, capped extra: two turns captured far apart in the wall clock
 * get more room, two near-instant turns get the floor. The function returns
 * (a) each dot's position as a fraction `0..1` of the *natural* layer — the
 * same coordinate space the pan maths already works in — and (b) that natural
 * width in pixels, so the caller can compare it against the visible track and
 * let the dots either fill the track (sparse run) or overflow it and pan
 * (dense run).
 *
 * Timestamps are `ms` since the epoch; a missing one is treated as `0`, which
 * degrades a run with no usable clock to even spacing (a pure minimum-floor
 * layout) rather than clumping the dots.
 */
export function progressTickLayout(
  timestamps: readonly number[],
  minNatural = 0,
): {
  /** One 0..1 position per tick, in time order; `fracs[0]` is 0, last is 1. */
  fracs: number[];
  /** The natural (un-stretched) layer width in px, incl. both insets. */
  natural: number;
} {
  const n = timestamps.length;
  if (n === 0) {
    return { fracs: [], natural: Math.max(minNatural, 2 * PROGRESS_TICK_INSET) };
  }
  if (n === 1) {
    // A lone turn is the newest turn: it sits at the far right (frac 1), the
    // same edge the multi-turn layout gives its last tick. The reader is
    // almost always at the bottom (progress 100%) when a run has just one
    // turn, so a far-left dot sat on the opposite side of the bar from where
    // the fill had reached and read as "the dot vanished". As turns
    // accumulate, the earlier ones spread left from this edge.
    return { fracs: [1], natural: Math.max(minNatural, 2 * PROGRESS_TICK_INSET) };
  }
  // Per-segment gap: floor + capped, time-scaled extra.
  const gaps: number[] = [];
  let totalGaps = 0;
  for (let i = 0; i < n - 1; i += 1) {
    const from = Number.isFinite(timestamps[i]) ? (timestamps[i] as number) : 0;
    const to = Number.isFinite(timestamps[i + 1]) ? (timestamps[i + 1] as number) : 0;
    const deltaMs = Math.max(0, to - from);
    const units = Math.min(deltaMs / PROGRESS_TICK_REF_GAP_MS, PROGRESS_TICK_CAP_UNITS);
    const gap = PROGRESS_TICK_MIN_GAP_PX + PROGRESS_TICK_SPREAD_PX * units;
    gaps.push(gap);
    totalGaps += gap;
  }
  const minInner = Math.max(0, minNatural - 2 * PROGRESS_TICK_INSET);
  // Two regimes. When the time gaps already overflow the visible track, the
  // layer is as wide as the timeline asks and the dots sit at their true
  // cumulative time positions — a long idle gap visibly carves a wide hole.
  // When they do not, the layer is stretched to the caller's minimum and the
  // dots fill it evenly: not enough real time has passed to justify panning,
  // so the strip just spreads across the space it has.
  const timeDrives = totalGaps > minInner;
  const natural = 2 * PROGRESS_TICK_INSET + (timeDrives ? totalGaps : minInner);
  const fracs: number[] = [0];
  if (timeDrives) {
    let cum = 0;
    for (let i = 0; i < n - 1; i += 1) {
      cum += gaps[i];
      fracs.push(cum / totalGaps);
    }
  } else {
    for (let i = 0; i < n - 1; i += 1) {
      fracs.push((i + 1) / (n - 1));
    }
  }
  return { fracs, natural };
}

/**
 * Where the tick layer's pan window has to sit for the newest turn to remain
 * visible. The dot is positioned from the *target* layer width, so the maths
 * uses that width rather than a width still easing in a CSS transition. The
 * dot lands one inset short of the right edge; a pan within a pixel of the
 * current one is left alone so easing and repeated streamed batches do not
 * restart the slide. Once the run ends the caller simply stops asking, which
 * leaves the reader's last window untouched.
 */
export function progressPanToNewestTick(
  newestRatio: number,
  layerWidth: number,
  trackWidth: number,
  currentPan: number,
): number {
  const maxPan = layerWidth - trackWidth;
  if (maxPan <= 0) {
    return currentPan;
  }
  const center =
    PROGRESS_TICK_INSET +
    newestRatio * (layerWidth - 2 * PROGRESS_TICK_INSET);
  const next = Math.min(
    maxPan,
    Math.max(0, center - trackWidth + PROGRESS_TICK_INSET),
  );
  return Math.abs(currentPan - next) < 1 ? currentPan : next;
}

/**
 * The progress strip's follow rule: automatic panning is only meaningful while
 * the message is at its tail. Scrolling away hands the window back to the
 * reader even without a manual pan; a batch's geometry re-check never runs
 * with `fromScrollEvent`, so a streamed append cannot disarm a reader who is
 * still pinned to the tail.
 */
export function shouldDisarmProgressFollow(
  armed: boolean,
  atBottom: boolean,
  fromScrollEvent: boolean,
): boolean {
  return armed && !atBottom && fromScrollEvent;
}

/**
 * Follow is re-armed only on the rising edge of "reader is back at the very
 * bottom" from a real scroll event (or an explicit jump, which arms directly).
 * A partially visible newest step is not enough: a long reply can fill the
 * viewport while the reader is well above its tail.
 */
export function shouldRearmProgressFollow(
  armed: boolean,
  atBottom: boolean,
  returnedToBottom: boolean,
): boolean {
  return !armed && atBottom && returnedToBottom;
}
