#!/usr/bin/env node
/**
 * Recover transcript entries stranded behind an old, too-small enrichment
 * cursor. Dry-run by default; pass `--apply` to write canonical events.
 *
 * Before the drain fix, `transcript-enrich.cjs` consumed at most one 256 KiB
 * window per hook. A session that appended more than that between hooks (or
 * ended without another hook) left the tail permanently unconsumed. This
 * script re-reads those tails with the fixed reader and appends the recovered
 * `Reasoning` / `AgentMessage` events via the canonical recorder; event ids
 * are stable and the repository dedupes by id, so re-running is safe.
 */
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {
  readTranscriptEvents,
  writeStateFile,
} = require("../plugin/transcript-enrich.cjs");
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
  let bytes = 0;
  for (const file of fs.readdirSync(stateDirectory).sort()) {
    if (!file.endsWith(".json") || file.startsWith("zcode-rollout-state-")) {
      continue;
    }
    const stateFile = path.join(stateDirectory, file);
    let state;
    try {
      state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
    } catch {
      continue;
    }
    const transcriptPath = state && state.path;
    if (!transcriptPath || !fs.existsSync(transcriptPath)) {
      continue;
    }
    const size = fs.statSync(transcriptPath).size;
    const offset = Number.isFinite(state.offset) ? state.offset : 0;
    if (offset >= size) {
      continue;
    }
    const source = file.split("-")[0] || "generic";
    const sessionId = file.slice(source.length + 1, -".json".length);
    const result = readTranscriptEvents({
      transcriptPath,
      state,
      sessionId,
      cwd: null,
      source,
    });
    if (!result.payloads.length) {
      continue;
    }
    sessions += 1;
    payloadCount += result.payloads.length;
    bytes += result.bytesRead;
    console.log(
      `${sessionId}: ${result.payloads.length} recovered steps (${result.bytesRead} bytes${result.truncated ? ", more remains" : ""})`,
    );
    if (apply) {
      recorder.appendTraceEvents(result.payloads, process.env, {
        source,
        cwd: null,
      });
      writeStateFile(stateFile, result.state);
    }
  }
  console.log(
    `${apply ? "Applied" : "Dry run"}: ${payloadCount} steps across ${sessions} sessions (${bytes} bytes).`,
  );
  if (!apply && payloadCount > 0) {
    console.log("Re-run with --apply to write them.");
  }
}

if (require.main === module) {
  main();
}

module.exports = { main };
