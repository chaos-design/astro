#!/usr/bin/env node

/**
 * Stamp a reproducible release string into every manifest and the frontend.
 *
 * The format is `v0.x.y-<YYYY-MM-DD_HH:mm:ss>` (semver line: patch = fix,
 * minor = feature), written without the leading
 * `v` in manifests (the header adds it): `0.1.1-2026-12-21_21:53:49`. The
 * semver base stays readable — a bare timestamp loses the release line —
 * while the timestamp says exactly when the build was stamped. In a CI
 * deploy that is the deploy time: the page names when it was published,
 * never a commit.
 *
 * Suffix resolution order:
 *   ASTRO_VERSION (explicit override: full semver, timestamp or hash)
 *   a clean release in the root manifest (no dev suffix) — stable
 *   dev/build (a timestamped dev value) re-stamped with the build time
 *   (UTC+8 wall clock, `YYYY-MM-DD_HH:mm:ss`)
 *
 * A hash suffix is still accepted for an explicit `ASTRO_VERSION` override,
 * but the default is a build timestamp rather than a commit hash.
 *
 * `pnpm build` runs this first via `prebuild`; `pnpm stamp` runs it on
 * demand. Writes are idempotent within the same second.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const packageDir = join(scriptDir, "..");

/**
 * Development base of the current line (`v0.1.1`). Dev builds are
 * timestamp-stamped against this base; an official cut writes the clean
 * semver and stays stable. Bump together with the release tag and the
 * version docs when the project cuts a new version (patch = fix line,
 * minor = feature line, per semver).
 */
export const RELEASE_BASE = "0.1.1";

/** Fixed UTC+8 offset so CI (usually UTC) and local builds stamp the same clock. */
const UTC8_OFFSET_MS = 8 * 60 * 60 * 1000;

/** `YYYY-MM-DD_HH:mm:ss` in UTC+8 — the release suffix. */
export function buildTimestamp(date = new Date()) {
  const shifted = new Date(date.getTime() + UTC8_OFFSET_MS);
  const pad = (value) => String(value).padStart(2, "0");
  return (
    `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}` +
    `_${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}`
  );
}

/** Pure formatter so the version contract can be unit-tested without writes. */
export function formatVersion(base, value) {
  const cleanBase = String(base || RELEASE_BASE).trim().replace(/^v/, "");
  const cleanValue = String(value || "").trim().replace(/^v/, "");
  // An explicit full version is authoritative (a timestamp suffix uses `_` and
  // `:`, so the semver prerelease check must allow them too).
  if (/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z._:-]+)?$/.test(cleanValue)) {
    return cleanValue;
  }
  // A timestamp is the default suffix; a legacy 7-char hash still passes
  // through unchanged when supplied explicitly.
  if (/^\d{4}-\d{2}-\d{2}_\d{2}:\d{2}:\d{2}$/.test(cleanValue)) {
    return `${cleanBase}-${cleanValue}`;
  }
  return `${cleanBase}-${cleanValue.slice(0, 7) || "0000000"}`;
}

/**
 * The root manifest is the state marker. A clean release number (no dev
 * suffix) is the official release state and stays stable across
 * pre-commit/prebuild re-stamps; only a dev build (a timestamp-suffixed
 * value, or no version yet) re-stamps itself.
 */
function currentRootVersion() {
  try {
    const root = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
    return typeof root.version === "string" ? root.version : "";
  } catch {
    return "";
  }
}

export function resolveVersion() {
  const explicit = process.env.ASTRO_VERSION;
  if (explicit) {
    return formatVersion(RELEASE_BASE, explicit);
  }
  const current = currentRootVersion();
  if (/^\d+\.\d+\.\d+$/.test(current)) {
    return current;
  }
  return formatVersion(RELEASE_BASE, buildTimestamp());
}

/** Every manifest the release string shows up in. The server's health probe
 *  reads the root package.json (or an installed plugin.json), the capture
 *  adapters read their own package.json, and the console reads app-config. */
const manifestPaths = [
  "package.json",
  "opencode-plugin/package.json",
  "deepseek-plugin/package.json",
  "pi-plugin/package.json",
  "chatgpt-plugin/.codex-plugin/plugin.json",
  "claude-plugin/.claude-plugin/plugin.json",
  "workbuddy-plugin/.codebuddy-plugin/plugin.json",
  "zcode-plugin/.zcode-plugin/plugin.json",
];

export function stampVersion(version) {
  const target = formatVersion(RELEASE_BASE, version);
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z._:-]+)?$/.test(target)) {
    throw new Error(`Invalid release version: ${target}`);
  }
  const stamped = [];

  for (const relative of manifestPaths) {
    const file = join(packageDir, relative);
    const manifest = JSON.parse(readFileSync(file, "utf8"));
    if (manifest.version === target) {
      continue;
    }
    manifest.version = target;
    // Preserve the 2-space layout and trailing newline the repo uses.
    writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`);
    stamped.push(relative);
  }

  // The frontend release string is a source file, not JSON.
  const appConfigPath = join(packageDir, "src/config/app-config.ts");
  const appConfig = readFileSync(appConfigPath, "utf8");
  const next = appConfig.replace(
    /export const appVersion = "[^"]*";/,
    `export const appVersion = "${target}";`,
  );
  if (next !== appConfig) {
    writeFileSync(appConfigPath, next);
    stamped.push("src/config/app-config.ts");
  }

  return { version: target, stamped };
}

// Run as a script (prebuild / pnpm stamp), not when imported.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { version, stamped } = stampVersion(resolveVersion());
  if (stamped.length === 0) {
    console.log(`[stamp-version] already at ${version}; nothing to do`);
  } else {
    console.log(
      `[stamp-version] stamped ${version} into ${stamped.length} file(s)`,
    );
  }
}
