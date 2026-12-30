#!/usr/bin/env node
/**
 * Recover ZCode rollout entries stranded behind an old, too-small drain
 * cursor. Dry-run by default; pass `--apply` to write canonical events.
 *
 * Mirrors `scripts/backfill-transcript-tails.cjs` for the zcode-rollout
 * state files: a long session outgrows the per-hook drain budget between
 * hooks, and the tail (later model calls' thinking and replies) stays in
 * the rollout file until the next hook — which may be hours later or never
 * come. This script re-drains every stranded tail with the fixed reader and
 * appends the recovered `Reasoning` / `AgentMessage` events through the
 * canonical recorder; event ids are stable and the repository dedupes by
 * id, so re-running is safe.
 */
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {
  recoverZcodeRollout,
} = require("../plugin/zcode-rollout.cjs");
const recorder = require("../plugin/trace-recorder.cjs");

function main() {
  const apply = process.argv.includes("--apply");
  const home = recorder.resolveAstroHome(process.env);
  const stateDirectory = path.join(home, "transcript-state");
  if (!fs.existsSync(stateDirectory)) {
    console.log("No transcript-state directory.");
    return;
  }
  let sessions = 0;
  let payloadCount = 0;
  // A dry run must NOT advance the production cursors (the reader writes the
  // new offset it just consumed into the state directory it is given). So a
  // dry run copies every production state file into a throwaway directory and
  // points the reader there: it drains exactly the same stranded tail, and
  // only the copy's cursor moves. `--apply` uses the real directory.
  const workStateDirectory = apply
    ? stateDirectory
    : (() => {
        const tmp = fs.mkdtempSync(
          path.join(os.tmpdir(), "astro-zcode-rollout-backfill-"),
        );
        for (const file of fs.readdirSync(stateDirectory)) {
          if (file.startsWith("zcode-rollout-state-") && file.endsWith(".json")) {
            fs.copyFileSync(path.join(stateDirectory, file), path.join(tmp, file));
          }
        }
        return tmp;
      })();
  for (const file of fs.readdirSync(stateDirectory).sort()) {
    if (!file.startsWith("zcode-rollout-state-") || !file.endsWith(".json")) {
      continue;
    }
    const stateFile = path.join(stateDirectory, file);
    const raw = file.slice(
      "zcode-rollout-state-".length,
      "-".lastIndexOf(".") ? file.lastIndexOf(".") : file.length,
    );
    // The recorder sanitizes the session id for the file name; the original
    // id (with dashes) is not invertible from the sanitized one, so read the
    // state file's own path — it records the rollout file it belongs to.
    let state;
    try {
      state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
    } catch {
      continue;
    }
    const rolloutPath = state?.path;
    if (!rolloutPath || !fs.existsSync(rolloutPath)) {
      continue;
    }
    const size = fs.statSync(rolloutPath).size;
    const offset = Number.isFinite(state.offset) ? state.offset : 0;
    if (offset >= size) {
      continue;
    }
    const sessionId =
      path
        .basename(rolloutPath)
        .replace(/^model-io-/, "")
        .replace(/\.jsonl$/, "") || raw;
    const payloads = recoverZcodeRollout({
      sessionId,
      environment: process.env,
      source: "zcode",
      stateDirectory: workStateDirectory,
      now: new Date().toISOString(),
    });
    if (!payloads.length) {
      continue;
    }
    sessions += 1;
    payloadCount += payloads.length;
    console.log(`${sessionId}: ${payloads.length} recovered steps`);
    if (apply) {
      recorder.appendTraceEvents(payloads, process.env, {
        source: "zcode",
        cwd: null,
      });
    }
  }
  console.log(
    `${apply ? "Applied" : "Dry run"}: ${payloadCount} steps across ${sessions} sessions.`,
  );
  if (!apply && payloadCount > 0) {
    console.log("Re-run with --apply to write them.");
  }
}

if (require.main === module) {
  main();
}

module.exports = { main };
