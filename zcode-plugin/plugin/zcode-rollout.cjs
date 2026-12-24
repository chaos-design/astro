const fs = require("node:fs");
const path = require("node:path");

/**
 * Recover ZCode's model thinking from its persistent rollout file.
 *
 * ZCode names a `transcript_path` on every hook, but that path is a short-lived
 * temp file that is already gone by the time a reader looks at the captured
 * event — so the generic transcript enrichment cannot recover anything for it.
 * The durable record is instead `~/.zcode/cli/rollout/model-io-<session>.jsonl`,
 * one line per model call, with `response.reasoningText` and `response.text`.
 *
 * Like transcript-enrich, reads are incremental (a persisted byte offset per
 * session), bounded, idempotent (a bounded ring of seen call keys) and
 * fail-open: an absent file, a corrupt line or a read-only state directory
 * yields no events, never a failed hook.
 */

const REASONING_EVENT = "Reasoning";
const MESSAGE_EVENT = "AgentMessage";
/**
 * One hook drains the whole rollout tail up to this budget. The old 8 MiB
 * window stranded later model calls whenever a session wrote more than 8 MiB
 * between hooks or stopped before another hook arrived — those reasoning and
 * reply steps never reached the LOG.
 */
const MAX_DRAIN_BYTES = 32 * 1024 * 1024;
const MAX_LINE_READ_BYTES = 8 * 1024 * 1024;
const MAX_SEEN_KEYS = 20000;
const STATE_FILE = "zcode-rollout-state.json";

function stringValue(value) {
  return typeof value === "string" ? value : "";
}

function rolloutPathFor(sessionId, environment = {}) {
  const session = stringValue(sessionId).trim();
  if (!session) {
    return "";
  }
  const configured = stringValue(environment.ASTRO_ZCODE_ROLLOUT_DIR).trim();
  const directory =
    configured ||
    path.join(require("node:os").homedir(), ".zcode", "cli", "rollout");
  return path.join(directory, `model-io-${session}.jsonl`);
}

/** Payloads for one rollout line; empty when the call carries no artifact. */
function payloadsFromEntry(entry, options) {
  if (!entry || typeof entry !== "object" || entry.type !== "model_io") {
    return [];
  }
  const { sessionId, cwd, source, now } = options;
  const response = entry.response && typeof entry.response === "object"
    ? entry.response
    : {};
  const reasoning = stringValue(response.reasoningText).trim();
  const reply = stringValue(response.text).trim();
  if (!reasoning && !reply) {
    return [];
  }
  const callId = stringValue(entry.requestId).trim();
  const attempt = String(entry.attempt ?? "");
  const messageId = callId ? `zcode-${callId}` : "";
  const capturedAt = stringValue(entry.completedAt) ||
    stringValue(entry.startedAt) || now;
  // One model call can be written more than once (a resumed stream); the
  // request id + attempt is its identity, so a re-read never duplicates it.
  // A capture without an id falls back to its capture time: a re-write of the
  // same call carries the same time, while two distinct calls never share one.
  // An empty key is the one key a session shares, so it must never be written
  // — the second id-less call would be dropped by the seen-key ring.
  const base = callId ? `${callId}:${attempt}` : `${capturedAt}`;
  const payloads = [];
  for (const [kind, body] of [
    ["reasoning", reasoning],
    ["message", reply],
  ]) {
    if (!body) {
      continue;
    }
    payloads.push({
      eventName: kind === "reasoning" ? REASONING_EVENT : MESSAGE_EVENT,
      id: `zcode-rollout:${sessionId}:${base}:${kind}`,
      sessionId,
      cwd,
      source,
      capturedAt,
      nativeEventName: "zcode-rollout",
      payload: {
        client: source,
        recoveredFrom: "zcode-rollout",
        transcriptKey: `${base}:${kind}`,
        ...(messageId ? { messageId } : {}),
        ...(kind === "reasoning" ? { text: body } : { message: body, streamed: false }),
      },
    });
  }
  return payloads;
}

function readStateFile(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeStateFile(file, state) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, `${JSON.stringify(state)}\n`, "utf8");
    fs.renameSync(temporary, file);
  } catch {
    // A read-only state dir costs repeated reads, not a failed hook.
  }
}

function sanitize(value) {
  return stringValue(value).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 96);
}

/**
 * Read the rollout's new tail and return canonical payloads to write before
 * the host event. All failures are swallowed: enrichment is a bonus.
 */
function recoverZcodeRollout(options) {
  const {
    sessionId,
    environment = process.env,
    source = "zcode",
    stateDirectory,
    now = new Date().toISOString(),
  } = options;
  if (!stateDirectory) {
    return [];
  }
  const rolloutPath = rolloutPathFor(sessionId, environment);
  if (!rolloutPath) {
    return [];
  }
  let stats;
  try {
    stats = fs.statSync(rolloutPath);
  } catch {
    return [];
  }
  const stateFile = path.join(
    stateDirectory,
    `${STATE_FILE.replace(".json", "")}-${sanitize(sessionId) || "session"}.json`,
  );
  const state = readStateFile(stateFile);
  const sameFile = Boolean(state && state.path === rolloutPath);
  const previous = {
    path: rolloutPath,
    offset: sameFile && Number.isFinite(state.offset) ? state.offset : 0,
    keys: Array.isArray(state?.keys) ? state.keys : [],
  };
  const start = stats.size >= previous.offset ? previous.offset : 0;
  if (start >= stats.size) {
    return [];
  }
  // Drain the tail in one bounded read so every model call written before the
  // hook arrives in the LOG, even on the final hook of a session. The 8MiB line
  // ceiling still bounds a pathological record.
  let readSize = Math.min(stats.size - start, MAX_DRAIN_BYTES);
  let bytesRead = 0;
  let chunk = "";
  for (;;) {
    const buffer = Buffer.alloc(readSize);
    try {
      const fd = fs.openSync(rolloutPath, "r");
      try {
        bytesRead = fs.readSync(fd, buffer, 0, readSize, start);
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      return [];
    }
    chunk = buffer.subarray(0, bytesRead).toString("utf8");
    if (
      chunk.lastIndexOf("\n") >= 0 ||
      bytesRead < readSize ||
      start + readSize >= stats.size
    ) {
      break;
    }
    const grown = Math.min(readSize * 2, stats.size - start);
    if (grown <= readSize || readSize >= MAX_LINE_READ_BYTES) {
      break;
    }
    readSize = grown;
  }
  const lastNewline = chunk.lastIndexOf("\n");
  const complete = lastNewline >= 0 ? chunk.slice(0, lastNewline + 1) : "";
  const nextOffset = lastNewline < 0 && bytesRead === readSize &&
    readSize >= MAX_LINE_READ_BYTES
    ? start + bytesRead
    : start + Buffer.byteLength(complete, "utf8");
  const seen = new Set(previous.keys);
  const payloads = [];
  for (const line of complete.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    let entry;
    try {
      entry = JSON.parse(trimmed);
    } catch {
      continue;
    }
    for (const payload of payloadsFromEntry(entry, {
      sessionId,
      cwd: null,
      source,
      now,
    })) {
      const key = payload.payload.transcriptKey;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      payloads.push(payload);
    }
  }
  writeStateFile(stateFile, {
    path: rolloutPath,
    offset: nextOffset,
    keys: [...seen].slice(-MAX_SEEN_KEYS),
  });
  return payloads;
}

module.exports = {
  MAX_DRAIN_BYTES,
  MESSAGE_EVENT,
  REASONING_EVENT,
  STATE_FILE,
  payloadsFromEntry,
  recoverZcodeRollout,
  rolloutPathFor,
};
