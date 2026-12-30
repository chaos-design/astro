import assert from "node:assert/strict";
import test from "node:test";

import {
  durationHeatClass,
  formatDurationMs,
  formatExecutionClock,
} from "../src/lib/duration-label.ts";

// The LOG badge and the global overlay's rail badge share this one ladder, so
// the same closed pair reads with the same unit in both surfaces. Each tier
// resolves to its dominant unit — no compounding — and a long history stays
// scannable instead of printing a wall of digits.

test("short spans keep millisecond precision below ten seconds", () => {
  assert.equal(formatDurationMs(0), "0ms");
  assert.equal(formatDurationMs(1250), "1250ms");
  assert.equal(formatDurationMs(9999), "9999ms");
  assert.equal(formatDurationMs(9500), "9500ms");
});

test("seconds, minutes, hours and days each own one tier", () => {
  assert.equal(formatDurationMs(10_000), "10s");
  assert.equal(formatDurationMs(12_340), "12s");
  assert.equal(formatDurationMs(59_000), "59s");
  assert.equal(formatDurationMs(60_000), "1m");
  assert.equal(formatDurationMs(90_000), "2m");
  assert.equal(formatDurationMs(3_600_000), "1h");
  assert.equal(formatDurationMs(5_130_000), "1h");
  assert.equal(formatDurationMs(86_400_000), "1d");
  assert.equal(formatDurationMs(172_800_000), "2d");
});

test("invalid spans are not reported as zero", () => {
  assert.equal(formatDurationMs(Number.NaN), "--");
  assert.equal(formatDurationMs(Number.POSITIVE_INFINITY), "--");
  assert.equal(formatDurationMs(-1), "--");
});

test("the parent message clock is a fixed D/H/M/s reading with two-digit H/M/s", () => {
  // AGENT RECORD's header is a fixed-shape reading, not the stepped LOG ladder:
  // H/M/S are always printed, padded to two digits, and a single-count day tier
  // is prefixed only once a full 24h has elapsed.
  assert.equal(formatExecutionClock(43_000), "00H00M43s");
  assert.equal(formatExecutionClock(61_000), "00H01M01s");
  assert.equal(formatExecutionClock(3_661_000), "01H01M01s");
  assert.equal(formatExecutionClock(75_661_000), "21H01M01s");
  assert.equal(formatExecutionClock(90_061_000), "1D01H01M01s");
  assert.equal(formatExecutionClock(86_400_000), "1D00H00M00s");
  assert.equal(formatExecutionClock(90_000_000), "1D01H00M00s");
  assert.equal(formatExecutionClock(0), "00H00M00s");
  assert.equal(formatExecutionClock(999), "00H00M00s");
  assert.equal(formatExecutionClock(Number.NaN), "--");
  assert.equal(formatExecutionClock(Number.POSITIVE_INFINITY), "--");
  assert.equal(formatExecutionClock(-1), "--");
});

test("durationHeatClass grades a span without wording", () => {
  // One classifier for every duration the console prints: LOG badge,
  // trajectory pair, Agent step card and the accumulated run clock.
  assert.equal(durationHeatClass(Number.NaN), "idle");
  assert.equal(durationHeatClass(0), "idle");
  assert.equal(durationHeatClass(-1), "idle");
  assert.equal(durationHeatClass(742), "fast");
  assert.equal(durationHeatClass(9_999), "fast");
  assert.equal(durationHeatClass(10_000), "normal");
  assert.equal(durationHeatClass(59_999), "normal");
  assert.equal(durationHeatClass(60_000), "slow");
  assert.equal(durationHeatClass(299_999), "slow");
  assert.equal(durationHeatClass(300_000), "very-slow");
  assert.equal(durationHeatClass(30 * 60_000), "very-slow");
});
