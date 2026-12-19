#!/usr/bin/env node

/**
 * Stamp a reproducible release string into every manifest and the frontend.
 *
 * The format is `v0.0.x-<7-char commit hash>`, written without the leading
 * `v` in manifests (the header adds it): `0.0.11-e85fac4`. The semver base
 * stays readable — a pure hash loses the release line — while the hash keeps
 * every build traceable to the exact commit.
 *
 * Hash resolution order:
 *   GITHUB_SHA  (CI: the commit under test — always the right one to deploy)
 *   ASTRO_VERSION (explicit override: full semver, or a hash to append)
 *   git HEAD    (local working tree)
 *   0000000     (no git metadata — tests / vendored checkouts stay runnable)
 *
 * `pnpm build` runs this first via `prebuild`; `pnpm stamp` runs it on
 * demand. Writes are idempotent.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const packageDir = join(scriptDir, "..");

/**
 * Development base after the latest tag (`v0.0.10`). Bump this together with
 * the release tag and the version docs when the project cuts a new minor.
 */
export const RELEASE_BASE = "0.0.11";

/** Pure formatter so the version contract can be unit-tested without writes. */
export function formatVersion(base, value) {
  const cleanBase = String(base || RELEASE_BASE).trim().replace(/^v/, "");
  const cleanValue = String(value || "").trim().replace(/^v/, "");
  // An explicit full version is authoritative; a hash gets the base prefix.
  if (/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.]+)?$/.test(cleanValue)) {
    return cleanValue;
  }
  return `${cleanBase}-${cleanValue.slice(0, 7) || "0000000"}`;
}

export function resolveVersion() {
  const explicit = process.env.GITHUB_SHA || process.env.ASTRO_VERSION;
  if (explicit) {
    return formatVersion(RELEASE_BASE, explicit);
  }
  try {
    const hash = execFileSync(
      "git",
      ["rev-parse", "--short=7", "HEAD"],
      { cwd: packageDir, stdio: ["ignore", "pipe", "pipe"] },
    )
      .toString()
      .trim();
    return formatVersion(RELEASE_BASE, hash);
  } catch {
    return formatVersion(RELEASE_BASE, "0000000");
  }
}

/** Every manifest the release string shows up in. The server's health probe
 *  reads the root package.json (or an installed plugin.json), the capture
 *  adapters read their own package.json, and the console reads app-config. */
const manifestPaths = [
  "package.json",
  "opencode-plugin/package.json",
  "deepseek-plugin/package.json",
  "pi-plugin/package.json",
  "chatgpt-plugin/.chatgpt-plugin/plugin.json",
  "claude-plugin/.claude-plugin/plugin.json",
  "workbuddy-plugin/.codebuddy-plugin/plugin.json",
  "zcode-plugin/.zcode-plugin/plugin.json",
];

export function stampVersion(version) {
  const target = formatVersion(RELEASE_BASE, version);
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/.test(target)) {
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
