#!/usr/bin/env node

/**
 * Stamp the current git commit hash into every release manifest and the
 * frontend's release string, so the version reflects the exact commit instead
 * of a hand-bumped `0.0.11-test`.
 *
 * The value is the short (7-char) HEAD hash: readable in the header, unique per
 * commit, stable for the life of that build. It is resolved as
 *   GITHUB_SHA  (CI: the commit under test — always the right one to deploy)
 *   ASTRO_VERSION (explicit override, e.g. a tag)
 *   git HEAD     (local working tree)
 *   "0.0.0"      (no git metadata — tests / vendored checkouts stay runnable)
 *
 * `pnpm build` runs this first via the `prebuild` hook (CI and local), and
 * `pnpm stamp` runs it on demand. The write is idempotent: files whose value
 * already matches are left untouched, so a commit that changes nothing else
 * stays clean.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const packageDir = join(scriptDir, "..");

export function resolveVersion() {
  const explicit = process.env.GITHUB_SHA || process.env.ASTRO_VERSION;
  if (explicit) {
    return String(explicit).slice(0, 7);
  }
  try {
    return execFileSync(
      "git",
      ["rev-parse", "--short=7", "HEAD"],
      { cwd: packageDir, stdio: ["ignore", "pipe", "pipe"] },
    )
      .toString()
      .trim();
  } catch {
    return "0.0.0";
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
  const target = String(version).slice(0, 7) || "0.0.0";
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
