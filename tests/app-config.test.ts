import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  appDefaults,
  appLayout,
  appRepository,
  appTimings,
  appVersion,
  chimeStyleOptions,
  defaultChimeStyle,
  defaultHistoryRange,
  defaultPayloadViewMode,
  getHistoryRangeHours,
  getMaxSyncHours,
  getMaxSyncLabel,
  historyRangeOptions,
  isChimeStyleId,
  isDemoGateOpen,
  isHistoryRangeId,
  isMaxSyncId,
  legacyStorageKeys,
  maxSyncOptions,
  retiredStorageKeys,
  resolvePayloadViewMode,
  resolvePerfHudInitial,
  shouldShowDemo,
  storageKeys,
} from "../src/config/app-config.ts";

/** A read-only memory stand-in for localStorage (the resolver only reads). */
function createMemoryStorage(seed: Record<string, string> = {}) {
  const store = new Map(Object.entries(seed));
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key) ?? null : null),
  };
}

test("keeps user preference defaults and storage keys in app config", () => {
  assert.equal(appDefaults.platform, "claude");
  assert.equal(appDefaults.theme, "dark");
  assert.equal(appDefaults.activeView, "topology");
  assert.equal(appTimings.activeRunTimeoutMs, 24 * 60 * 60 * 1_000);
  // The ceiling of the measured Prompt thread; short threads may overshoot it
  // by 1.25x and are still shown whole (see RunHistoryItem).
  assert.equal(appLayout.historyPromptListMaxHeight, 300);
  assert.ok(appLayout.historyPromptRowEstimate > 0);
  assert.ok(
    Object.values(storageKeys).every((key) => key.startsWith("ASTROX_")),
  );
});

test("shares one persisted payload view between the docked panel and the dialog", () => {
  // The reading mode is a preference of the permanent CAPTURED PAYLOAD region,
  // not a third ActiveView and not a second state inside the enlarged dialog.
  assert.equal(appDefaults.payloadViewMode, "agent");
  assert.equal(defaultPayloadViewMode, "agent");
  assert.equal(storageKeys.payloadViewMode, "ASTROX_PAYLOAD_VIEW");
  assert.equal(
    resolvePayloadViewMode(createMemoryStorage({ ASTROX_PAYLOAD_VIEW: "code" })),
    "code",
  );
  assert.equal(
    resolvePayloadViewMode(createMemoryStorage({ ASTROX_PAYLOAD_VIEW: "banana" })),
    "agent",
  );
  assert.equal(resolvePayloadViewMode(createMemoryStorage()), "agent");
});

test("defaults the loaded message range to the last three hours", () => {
  // The preference is shared by RUN HISTORY and the search dialog, so its
  // default is asserted once, here.
  assert.equal(appDefaults.historyRange, "3h");
  assert.equal(defaultHistoryRange, "3h");
  assert.equal(getHistoryRangeHours("3h"), 3);
  assert.equal(storageKeys.historyRange, "ASTROX_HISTORY_RANGE");
});

test("opens RUN HISTORY unfiltered", () => {
  // The Live filter can legitimately match nothing, so it must not be armed
  // on first load: an empty panel would read as broken rather than as "idle".
  assert.equal(appDefaults.liveView, false);
  assert.equal(storageKeys.runHistoryLiveView, "ASTROX_RUN_HISTORY_LIVE_VIEW");
  // The old key meant "show the whole history" — the opposite of the filter —
  // so it is retired rather than migrated.
  assert.equal(
    retiredStorageKeys.runHistoryLiveFilter,
    "ASTROX_RUN_HISTORY_LIVE_FILTER",
  );
  assert.ok(!Object.values(storageKeys).includes("ASTROX_RUN_HISTORY_LIVE_FILTER"));
});

test("keeps the performance HUD off by default, migrating the legacy opt-in", () => {
  // The HUD is a diagnostic tool, not part of the console, so it stays off
  // until the Settings → 性能 switch arms it.
  assert.equal(appDefaults.perfHud, false);
  assert.equal(storageKeys.perfHud, "ASTROX_PERF_HUD");
  // The retired `?perf=1` parameter persisted its opt-in under a legacy key
  // (the string "1", not "true"); it is honoured once and removed on write.
  assert.equal(legacyStorageKeys.perfHud, "astro:perf-hud");
});

test("resolves the performance HUD's initial state, migrating the legacy opt-in", () => {
  // The settings key (ASTROX_PERF_HUD, written as "true"/"false") wins.
  assert.equal(resolvePerfHudInitial(createMemoryStorage({ ASTROX_PERF_HUD: "true" })), true);
  assert.equal(
    resolvePerfHudInitial(createMemoryStorage({ ASTROX_PERF_HUD: "false" })),
    false,
  );
  // An invalid primary value falls back to the default (off), not to the
  // legacy key.
  assert.equal(
    resolvePerfHudInitial(createMemoryStorage({ ASTROX_PERF_HUD: "banana" })),
    false,
  );
  // No primary at all: the legacy `?perf=1`-era flag stored "1" — honour the
  // opt-in once.
  assert.equal(
    resolvePerfHudInitial(createMemoryStorage({ "astro:perf-hud": "1" })),
    true,
  );
  // A legacy value that is not "1" is not an opt-in.
  assert.equal(
    resolvePerfHudInitial(createMemoryStorage({ "astro:perf-hud": "0" })),
    false,
  );
  // Empty storage: default off.
  assert.equal(resolvePerfHudInitial(createMemoryStorage()), false);
});

test("arms the task-completion chime by default, with a switch to turn it off", () => {
  // The notification should work without the reader hunting for a switch;
  // Settings → 通知 is the single off switch. Browser autoplay still needs a
  // first interaction before a sound can actually play, as the dialog says.
  assert.equal(appDefaults.taskCompletionChime, true);
  assert.equal(storageKeys.taskCompletionChime, "ASTROX_TASK_COMPLETION_CHIME");
});

test("defaults the chime to the bright style with a validated option list", () => {
  // The style only changes the voice — the status contour rule lives in the
  // chime module and holds in every style. An invalid stored value falls
  // back to this default instead of muting or breaking the notification.
  assert.equal(appDefaults.chimeStyle, "bright");
  assert.equal(defaultChimeStyle, "bright");
  assert.equal(storageKeys.chimeStyle, "ASTROX_CHIME_STYLE");
  assert.deepEqual(
    chimeStyleOptions.map((option) => option.id),
    ["bright", "soft", "pulse"],
  );
  assert.ok(chimeStyleOptions.every((option) => option.label.length > 0));
  assert.equal(isChimeStyleId("soft"), true);
  assert.equal(isChimeStyleId("loud"), false);
  assert.equal(isChimeStyleId(null), false);
});

test("caps the console's sync window at eight hours by default", () => {
  // A console left open overnight must stop appending events on its own; eight
  // hours covers a working day and the setting can raise it or remove it.
  assert.equal(appDefaults.maxSync, "8h");
  assert.equal(getMaxSyncHours("8h"), 8);
  assert.equal(getMaxSyncLabel("8h"), "8 小时");
  assert.equal(storageKeys.maxSync, "ASTROX_MAX_SYNC");

  // `off` disables the limit instead of scheduling a zero-length window.
  assert.deepEqual(
    maxSyncOptions.map((option) => option.hours),
    [1, 4, 8, 12, 24, 0],
  );
  assert.equal(getMaxSyncHours("off"), 0);
  assert.equal(isMaxSyncId("8h"), true);
  assert.equal(isMaxSyncId("2h"), false);
  assert.equal(isMaxSyncId(null), false);
});

test("lists history ranges in ascending order with matching spans", () => {
  const ids = historyRangeOptions.map((option) => option.id);
  // Four per row in the settings dialog: the hour choices read as one row, the
  // day choices as the next.
  assert.deepEqual(ids, ["1h", "3h", "6h", "12h", "1d", "3d", "5d", "7d"]);

  const hours = historyRangeOptions.map((option) => option.hours);
  assert.deepEqual([...hours].sort((left, right) => left - right), hours);
  assert.ok(
    historyRangeOptions.every((option) => option.label && option.shortLabel),
  );
  assert.equal(getHistoryRangeHours("1h"), 1);
  assert.equal(getHistoryRangeHours("1d"), 24);
  assert.equal(getHistoryRangeHours("3d"), 72);
  assert.equal(getHistoryRangeHours("5d"), 120);
  assert.equal(getHistoryRangeHours("7d"), 168);

  assert.equal(isHistoryRangeId("3h"), true);
  assert.equal(isHistoryRangeId("9h"), false);
  assert.equal(isHistoryRangeId(null), false);
});

test("points the header link at the project repository", () => {
  assert.equal(appRepository.url, "https://github.com/chaos-design/astro");
  assert.match(appRepository.url, /^https:\/\/github\.com\/[^/]+\/[^/]+$/);
  assert.ok(appRepository.title.length > 0);
});

test("keeps the header version in sync with the release version", () => {
  const rootPackage = JSON.parse(
    readFileSync(path.resolve(import.meta.dirname, "../package.json"), "utf8"),
  ) as { version: string };
  // Either the clean official release number or a dev/build timestamp stamp.
  assert.match(
    rootPackage.version,
    /^0\.\d+\.\d+(?:-\d{4}-\d{2}-\d{2}_\d{2}:\d{2}:\d{2})?$/,
  );
  assert.equal(appVersion, rootPackage.version);
});

test("keeps the collapsed header breakpoint in sync with the stylesheet", () => {
  const styles = readFileSync(
    path.resolve(import.meta.dirname, "../src/styles.css"),
    "utf8",
  );
  const { headerNavCollapseMaxWidth } = appLayout;
  const block = new RegExp(
    `@media \\(max-width: ${headerNavCollapseMaxWidth}px\\) \\{([\\s\\S]*?)\\n\\}`,
  ).exec(styles);
  assert.ok(
    block,
    `src/styles.css must declare a @media (max-width: ${headerNavCollapseMaxWidth}px) block`,
  );
  // The same breakpoint drives the JS media query, so the header rules that
  // collapse the nav must live in that block.
  assert.match(block[1], /\.studio-header__nav-toggle/);
  assert.match(block[1], /\.studio-header__actions\[data-open="true"\]/);
});

test("both header action menus dismiss on blur and outside focus", () => {
  const app = readFileSync(
    path.resolve(import.meta.dirname, "../src/app.tsx"),
    "utf8",
  );
  const brandMenu = app.slice(
    app.indexOf('<div className="menu-control"'),
    app.indexOf("<input\n          ref={fileInputRef}"),
  );
  assert.match(brandMenu, /ref={menuControlRef}/);
  assert.match(brandMenu, /ref={menuToggleRef}/);
  assert.match(brandMenu, /onSelect=\{\(\) => closeMenu\(\)\}/);
  // The shared dismissal effect is mounted for menuOpen, just like the
  // collapsed nav menu: pointerdown, Escape, window blur, tab hide, focusout.
  const dismissal = app.slice(
    app.indexOf("const closeMenu = useCallback"),
    app.indexOf("// A viewport that grows past the breakpoint"),
  );
  for (const listener of [
    '"pointerdown", handlePointerDown',
    '"keydown", handleKeyDown',
    '"visibilitychange", handleVisibilityChange',
    '"blur", handleWindowBlur',
    '"focusout", handleFocusOut',
  ]) {
    assert.ok(dismissal.includes(listener), `missing dismissal: ${listener}`);
  }
  assert.match(dismissal, /\[closeMenu, menuOpen\]/);
});

test("shows demo data only in development or test environments", () => {
  assert.equal(shouldShowDemo(0, { DEV: true, MODE: "development" }), true);
  assert.equal(shouldShowDemo(0, { DEV: false, MODE: "test" }), true);
  assert.equal(shouldShowDemo(0, { DEV: false, MODE: "production" }), false);
  assert.equal(shouldShowDemo(1, { DEV: true, MODE: "development" }), false);
});

test("isDemoGateOpen: dev/test needs no opt-in; production needs ?demo=1", () => {
  const dev = { DEV: true, MODE: "development" };
  const prod = { DEV: false, MODE: "production" };
  // Development permits the sample automatically, with or without the flag.
  assert.equal(isDemoGateOpen(0, dev, false), true);
  assert.equal(isDemoGateOpen(0, dev, true), true);
  // Production stays empty unless the reader explicitly opts in.
  assert.equal(isDemoGateOpen(0, prod, false), false);
  assert.equal(isDemoGateOpen(0, prod, true), true);
  // The flag never overrides real data: captured events always win.
  assert.equal(isDemoGateOpen(5, prod, true), false);
  assert.equal(isDemoGateOpen(5, dev, true), false);
});
