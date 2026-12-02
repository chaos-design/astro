/**
 * The single stepped-duration ladder for the console. Both the LOG row badge
 * and the global overlay's rail badge use it, so the same measured pair span
 * reads with the same unit in every surface: under 10s it is a `ms` span,
 * 10–60s a `s` span, then `m`, `h` and `d` as it grows. Each value resolves to
 * its dominant unit instead of compounding (`1m 4s`): one number per tier
 * keeps a long history scannable, and colour (not a second unit) carries the
 * "is this slow" signal.
 */
export function formatDurationMs(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) {
    return "--";
  }
  const seconds = milliseconds / 1000;
  if (seconds < 10) {
    return `${Math.round(milliseconds)}ms`;
  }
  const minutes = seconds / 60;
  if (minutes < 1) {
    return `${Math.round(seconds)}s`;
  }
  const hours = minutes / 60;
  if (hours < 1) {
    return `${Math.round(minutes)}m`;
  }
  const days = hours / 24;
  if (days < 1) {
    return `${Math.round(hours)}h`;
  }
  return `${Math.round(days)}d`;
}

/**
 * The performance panel's clock. Unlike {@link formatDurationMs} — one
 * dominant unit per tier, built for scanning a history column — the panel
 * measures *how long something took* and needs the same string to stay
 * comparable across four orders of magnitude without inventing a decimal:
 *
 * - under 10s: `ms` (`742ms`) — frame work, list renders, boot;
 * - 10–60s: `s` (`42s`) — a slow paint, a stalled fetch;
 * - 1–60min: `MMmSSs` compound with two digits (`01M01s`) — a long task or a
 *   whole load, where dropping the seconds would hide the difference between
 *   `01M01s` and `01M59s`;
 * - 60min and up: `HHhMMm` (`02H05M`) — the seconds stop mattering.
 *
 * Two digits per unit and no spaces, so the exact shape `01M01s` the panel
 * documents is what every row prints.
 */
export function formatPerfDuration(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) {
    return "--";
  }
  const pad = (value: number) => String(value).padStart(2, "0");
  if (milliseconds < 10_000) {
    return `${Math.round(milliseconds)}ms`;
  }
  const totalSeconds = Math.floor(milliseconds / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) {
    return `${pad(totalMinutes)}M${pad(totalSeconds % 60)}s`;
  }
  const hours = Math.floor(totalMinutes / 60);
  return `${pad(hours)}H${pad(totalMinutes % 60)}M`;
}

/**
 * The AGENT RECORD parent message's accumulated execution clock. Unlike the
 * stepped history ladder above, this is a compound `DHMS` reading with no
 * punctuation between units: zero-valued units are omitted, days replace hours
 * from 24h up, and an all-zero span stays legible as `0s`. Examples: `43s`,
 * `1M1s`, `21H1M1s`, `1D1H1M1s`. This is the one definition for the header
 * clock; the LOG badge and the performance panel keep their own ladders in
 * this same module.
 */
export function formatExecutionClock(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) {
    return "--";
  }
  const parts = splitExecutionClock(milliseconds).map(
    (segment) => segment.value + segment.unit,
  );
  return parts.join("");
}

/**
 * The structured form of {@link formatExecutionClock}: one `{ value, unit }`
 * segment per non-zero unit, in `DHMS` order. `formatExecutionClock` is built
 * by joining these, so the two can never disagree. A component that wants to
 * style the digits and the units differently (numbers large, units small)
 * renders this instead of the flat string — the single source of truth for the
 * clock stays the same. An all-zero span yields one `0s` segment; an
 * unmeasurable span yields an empty array so the caller can fall back to `--`.
 */
export function splitExecutionClock(milliseconds: number): {
  value: string;
  unit: string;
}[] {
  if (!Number.isFinite(milliseconds) || milliseconds < 0) {
    return [];
  }
  const totalSeconds = Math.floor(milliseconds / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  const segments: { value: string; unit: string }[] = [];
  if (days > 0) {
    segments.push({ value: String(days), unit: "D" });
  }
  if (hours > 0) {
    segments.push({ value: String(hours), unit: "H" });
  }
  if (minutes > 0) {
    segments.push({ value: String(minutes), unit: "M" });
  }
  if (seconds > 0) {
    segments.push({ value: String(seconds), unit: "s" });
  }
  return segments.length > 0 ? segments : [{ value: "0", unit: "s" }];
}

/**
 * The colour grade of a measured span — four quiet tones plus idle, no
 * wording: green for a routine span, teal for normal model work, amber for a
 * long-but-explainable step, red for one worth investigating. The thresholds
 * are span-shaped, not number-shaped: a tool call under 10s is routine, a
 * streamed reply between 10s and a minute is normal model work, one to five
 * minutes is long (a big build, a long generation), and past five minutes the
 * reader should know why. A non-measurable span stays neutral — never a
 * colour that implies a judgement. One classifier for every duration the
 * console prints (LOG badge, trajectory pair, Agent step card, run clock),
 * so the same span reads with the same colour everywhere.
 */
export type DurationHeat =
  | "idle"
  | "fast"
  | "normal"
  | "slow"
  | "very-slow";

const DURATION_HEAT = {
  /** Under 10s: routine work. */
  fast: 10_000,
  /** Under 1min: normal model work. */
  normal: 60_000,
  /** Under 5min: long but explainable. */
  slow: 300_000,
} as const;

export function durationHeatClass(milliseconds: number): DurationHeat {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) {
    return "idle";
  }
  if (milliseconds < DURATION_HEAT.fast) {
    return "fast";
  }
  if (milliseconds < DURATION_HEAT.normal) {
    return "normal";
  }
  if (milliseconds < DURATION_HEAT.slow) {
    return "slow";
  }
  return "very-slow";
}
