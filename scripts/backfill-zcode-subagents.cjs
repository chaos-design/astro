#!/usr/bin/env node
/**
 * Backfill ZCode subagents into recorded parent sessions.
 *
 * ZCode stores each delegated child under
 *   ~/.zcode/cli/agents/<parentSessionId>/agent_<id>/metadata.json
 * and writes the child's model calls to
 *   ~/.zcode/cli/rollout/model-io-<childSessionId>.jsonl
 * Older captures only hold the parent session (the subagent recovery was
 * added later), so the console cannot show the children even though the host
 * still has their metadata and rollouts. This script runs the same recovery
 * the hook adapter uses over every captured ZCode session, appends the child
 * sessions and the parent SubagentStart / SubagentStop mirrors through the
 * canonical recorder. Event ids are stable and the repository dedupes by id,
 * so re-running is safe.
 *
 * Dry-run by default; pass `--apply` to write canonical events.
 */
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {
  recoverZcodeSubagents,
  zcodeAgentsDirectory,
} = require("../plugin/zcode-rollout.cjs");
const recorder = require("../plugin/trace-recorder.cjs");

function collectCapturedZcodeSessions(home) {
  const root = path.join(home, "zcode");
  const found = new Map();
  if (!fs.existsSync(root)) {
    return found;
  }
  const visit = (directory) => {
    let entries;
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(full);
        continue;
      }
      if (entry.name !== "events.jsonl") {
        continue;
      }
      let lines;
      try {
        lines = fs.readFileSync(full, "utf8").split("\n");
      } catch {
        continue;
      }
      for (const line of lines) {
        if (!line.includes('"source":"zcode"')) {
          continue;
        }
        try {
          const event = JSON.parse(line);
          if (event?.source !== "zcode" || !event?.sessionId) {
            continue;
          }
          const sessionId = String(event.sessionId).trim();
          if (!sessionId || found.has(sessionId)) {
            continue;
          }
          found.set(sessionId, {
            sessionId,
            cwd:
              (typeof event.cwd === "string" && event.cwd) ||
              (typeof event.payload?.cwd === "string" && event.payload.cwd) ||
              null,
          });
        } catch {
          // A corrupt line costs only that line.
        }
      }
    }
  };
  visit(root);
  return found;
}

function main() {
  const apply = process.argv.includes("--apply");
  const sessionFilterIndex = process.argv.indexOf("--session");
  const sessionFilter =
    sessionFilterIndex >= 0 ? process.argv[sessionFilterIndex + 1] : null;
  const environment = process.env;
  const home = recorder.resolveAstroHome(environment);
  const stateDirectory = path.join(home, "transcript-state");
  fs.mkdirSync(stateDirectory, { recursive: true });
  // A dry run must not advance the production cursors, so point the reader at
  // a throwaway copy of the subagent state files.
  const workStateDirectory = apply
    ? stateDirectory
    : (() => {
        const temp = fs.mkdtempSync(
          path.join(os.tmpdir(), "astro-zcode-subagent-backfill-"),
        );
        for (const file of fs.readdirSync(stateDirectory)) {
          if (
            file.startsWith("zcode-subagent-state-") &&
            file.endsWith(".json")
          ) {
            fs.copyFileSync(
              path.join(stateDirectory, file),
              path.join(temp, file),
            );
          }
        }
        return temp;
      })();
  const agentsRoot = zcodeAgentsDirectory(environment);
  const sessions = collectCapturedZcodeSessions(home);
  let sessionCount = 0;
  let eventCount = 0;
  for (const [sessionId, meta] of sessions) {
    if (sessionFilter && sessionId !== sessionFilter) {
      continue;
    }
    if (!fs.existsSync(path.join(agentsRoot, sessionId))) {
      continue;
    }
    const payloads = recoverZcodeSubagents({
      sessionId,
      environment,
      source: "zcode",
      stateDirectory: workStateDirectory,
      cwd: meta.cwd,
    });
    if (!payloads.length) {
      continue;
    }
    const children = new Set(
      payloads
        .filter((payload) => payload.sessionId !== sessionId)
        .map((payload) => payload.sessionId),
    );
    sessionCount += 1;
    eventCount += payloads.length;
    console.log(
      `${sessionId}: ${children.size} 个子 Agent，${payloads.length} 条事件`,
    );
    if (apply) {
      recorder.appendTraceEvents(payloads, environment, { source: "zcode" });
    }
  }
  console.log(
    `${apply ? "已完成" : "Dry run"}：${sessionCount} 个父会话，共 ${eventCount} 条事件。`,
  );
  if (!apply && eventCount > 0) {
    console.log("确认无误后加 --apply 写入。");
  }
}

if (require.main === module) {
  main();
}

module.exports = { collectCapturedZcodeSessions, main };
