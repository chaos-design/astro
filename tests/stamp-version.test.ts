import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildTimestamp,
  formatVersion,
  RELEASE_BASE,
} from "../scripts/stamp-version.mjs";

const manifests = [
  "package.json",
  "opencode-plugin/package.json",
  "deepseek-plugin/package.json",
  "pi-plugin/package.json",
  "chatgpt-plugin/.codex-plugin/plugin.json",
  "claude-plugin/.claude-plugin/plugin.json",
  "workbuddy-plugin/.codebuddy-plugin/plugin.json",
  "zcode-plugin/.zcode-plugin/plugin.json",
];

// A manifest carries either the clean release number (official state,
// stable across re-stamps) or a dev build's timestamp suffix.
const versionPattern =
  /^0\.\d+\.\d+(?:-\d{4}-\d{2}-\d{2}_\d{2}:\d{2}:\d{2})?$/;

test("all release manifests and the frontend share one semver+timestamp version", async () => {
  const root = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as { version: string };
  assert.match(root.version, versionPattern);

  for (const relative of manifests) {
    const manifest = JSON.parse(
      readFileSync(new URL(`../${relative}`, import.meta.url), "utf8"),
    ) as { version: string };
    assert.equal(manifest.version, root.version, relative);
  }

  const { appVersion } = await import("../src/config/app-config.ts");
  assert.equal(appVersion, root.version);
});

test("formatVersion prefixes a timestamp but keeps explicit full versions", () => {
  assert.equal(
    formatVersion(RELEASE_BASE, "2026-12-21_21:53:49"),
    "0.1.0-2026-12-21_21:53:49",
  );
  // A legacy hash still passes through for an explicit override.
  assert.equal(formatVersion(RELEASE_BASE, "e85fac4"), "0.1.0-e85fac4");
  assert.equal(formatVersion("0.1.0", "0.1.1-abc1234"), "0.1.1-abc1234");
  assert.equal(formatVersion("0.1.0", ""), "0.1.0-0000000");
  // A clean release resolves to itself, so an official version is stable
  // across pre-commit / prebuild re-stamps.
  assert.equal(formatVersion("0.1.0", "0.1.0"), "0.1.0");
});

test("buildTimestamp renders a fixed-width UTC+8 wall clock regardless of host TZ", () => {
  // 01:05 UTC is 09:05 UTC+8; 20:05 UTC rolls the date to the next day.
  assert.equal(buildTimestamp(new Date("2026-12-21T01:05:07Z")), "2026-12-21_09:05:07");
  assert.equal(buildTimestamp(new Date("2026-12-21T20:05:07Z")), "2026-12-22_04:05:07");
  assert.match(
    buildTimestamp(new Date("2026-12-21T01:05:07Z")),
    /^\d{4}-\d{2}-\d{2}_\d{2}:\d{2}:\d{2}$/,
  );
});
