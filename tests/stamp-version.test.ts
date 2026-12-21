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
  "chatgpt-plugin/.chatgpt-plugin/plugin.json",
  "claude-plugin/.claude-plugin/plugin.json",
  "workbuddy-plugin/.codebuddy-plugin/plugin.json",
  "zcode-plugin/.zcode-plugin/plugin.json",
];

const versionPattern = /^0\.0\.\d+-\d{4}-\d{2}-\d{2}_\d{2}:\d{2}:\d{2}$/;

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
    "0.0.11-2026-12-21_21:53:49",
  );
  // A legacy hash still passes through for an explicit override.
  assert.equal(formatVersion(RELEASE_BASE, "e85fac4"), "0.0.11-e85fac4");
  assert.equal(formatVersion("0.0.11", "0.0.12-abc1234"), "0.0.12-abc1234");
  assert.equal(formatVersion("0.0.11", ""), "0.0.11-0000000");
});

test("buildTimestamp renders a fixed-width local wall clock", () => {
  const stamp = buildTimestamp(new Date(2026, 11, 21, 9, 5, 7));
  assert.equal(stamp, "2026-12-21_09:05:07");
  assert.match(stamp, /^\d{4}-\d{2}-\d{2}_\d{2}:\d{2}:\d{2}$/);
});
