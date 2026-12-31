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
      ...(options.attribution?.parentId
        ? { parentId: options.attribution.parentId }
        : {}),
      nativeEventName: "zcode-rollout",
      payload: {
        ...(options.attribution && typeof options.attribution === "object"
          ? options.attribution
          : {}),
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
    attribution = null,
    cwd = null,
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
      cwd,
      source,
      attribution,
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

const SUBAGENT_STATE_FILE = "zcode-subagent-state.json";
const TERMINAL_SUBAGENT_STATUSES = new Set([
  "completed",
  "failed",
  "stopped",
  "cancelled",
  "canceled",
  "error",
  "interrupted",
]);
const MAX_OUTPUT_BYTES = 256 * 1024;

function zcodeAgentsDirectory(environment = {}) {
  const configured = stringValue(environment.ASTRO_ZCODE_AGENTS_DIR).trim();
  return (
    configured ||
    path.join(require("node:os").homedir(), ".zcode", "cli", "agents")
  );
}

function isoOr(value, fallback) {
  const parsed = Date.parse(stringValue(value));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback;
}

function readJsonFile(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function readOutputText(metadata) {
  const file = stringValue(metadata?.outputFile).trim();
  if (!file) {
    return "";
  }
  try {
    const stats = fs.statSync(file);
    if (!stats.isFile() || stats.size <= 0) {
      return "";
    }
    const length = Math.min(stats.size, MAX_OUTPUT_BYTES);
    const buffer = Buffer.alloc(length);
    const fd = fs.openSync(file, "r");
    try {
      fs.readSync(fd, buffer, 0, length, 0);
    } finally {
      fs.closeSync(fd);
    }
    return buffer.toString("utf8").trim();
  } catch {
    return "";
  }
}

/**
 * ZCode persists every message/part of each (child) session in its local
 * SQLite database (~/.zcode/cli/db/db.sqlite) — the durable record the
 * rollout file only mirrors for main turns. Child sessions never fire hooks,
 * so their model replies / tool calls are read from here when the parent
 * hook runs. Read-only, fail-open: a missing DB, an unavailable sqlite module
 * or a schema change yields no events, never a failed hook.
 */
function zcodeDbPath(environment = {}) {
  const configured = stringValue(environment.ASTRO_ZCODE_DB_PATH).trim();
  if (configured) {
    return configured;
  }
  return path.join(path.dirname(zcodeAgentsDirectory(environment)), "db", "db.sqlite");
}

let sqliteModule;
function loadSqlite() {
  if (sqliteModule !== undefined) {
    return sqliteModule;
  }
  try {
    const originalEmit = process.emitWarning;
    process.emitWarning = () => {};
    try {
      sqliteModule = require("node:sqlite");
    } finally {
      process.emitWarning = originalEmit;
    }
  } catch {
    sqliteModule = null;
  }
  return sqliteModule;
}

const DB_PART_LIMIT = 600;

function dbRowsForSession(dbPath, sessionId) {
  const sqlite = loadSqlite();
  if (!sqlite || typeof sqlite.DatabaseSync !== "function") {
    return [];
  }
  if (!dbPath || !fs.existsSync(dbPath)) {
    return [];
  }
  let db;
  try {
    db = new sqlite.DatabaseSync(dbPath, { readOnly: true });
  } catch {
    return [];
  }
  try {
    const statement = db.prepare(
      `select p.id as partId, p.message_id as messageId, p.time_created as created,
              p.data as partData, m.data as msgData
         from part p join message m on m.id = p.message_id
        where p.session_id = ?
        order by p.time_created, p.sequence, p.id`,
    );
    const rows = statement.all(sessionId) || [];
    return rows.length > DB_PART_LIMIT
      ? rows.slice(rows.length - DB_PART_LIMIT)
      : rows;
  } catch {
    return [];
  } finally {
    try {
      db.close();
    } catch {
      // Closing a short-lived read handle must never fail the hook.
    }
  }
}

function isoFromMs(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0
    ? new Date(parsed).toISOString()
    : fallback;
}

/**
 * Canonical events for one child session recovered from ZCode's message store:
 * assistant replies -> AgentMessage, reasoning -> Reasoning, tool parts ->
 * PreToolUse + PostToolUse / PostToolUseFailure. Ids are stable per part, so
 * repeated hook drains dedupe in the repository.
 */
function recoverZcodeChildMessages(options) {
  const {
    childSessionId,
    parent,
    environment = {},
    source = "zcode",
    attribution = {},
    cwd = null,
    now = new Date().toISOString(),
  } = options;
  const base = `zcode-subagent-db:${childSessionId}`;
  const rows = dbRowsForSession(zcodeDbPath(environment), childSessionId);
  const events = [];
  for (const row of rows) {
    let part;
    let message;
    try {
      part = JSON.parse(row.partData);
      message = JSON.parse(row.msgData);
    } catch {
      continue;
    }
    if (!part || typeof part !== "object") {
      continue;
    }
    const role = stringValue(message && message.role);
    const created = isoFromMs(row.created, now);
    const common = {
      sessionId: childSessionId,
      parentId: parent,
      cwd,
      source,
      nativeEventName: "zcode-subagent",
      payload: {
        ...attribution,
        client: source,
        recoveredFrom: "zcode-db",
      },
    };
    if (part.type === "reasoning") {
      const text = stringValue(part.text).trim();
      if (text) {
        events.push({
          ...common,
          eventName: REASONING_EVENT,
          id: `${base}:${row.partId}:reasoning`,
          capturedAt: isoFromMs(part.time && part.time.end, created),
          payload: {
            ...common.payload,
            transcriptKey: `${row.partId}:reasoning`,
            messageId: `zcode-db-${row.messageId}`,
            text,
          },
        });
      }
      continue;
    }
    if (part.type === "text") {
      if (role !== "assistant") {
        continue;
      }
      const text = stringValue(part.text).trim();
      if (!text) {
        continue;
      }
      events.push({
        ...common,
        eventName: MESSAGE_EVENT,
        id: `${base}:${row.partId}:message`,
        capturedAt: isoFromMs(part.time && part.time.end, created),
        payload: {
          ...common.payload,
          transcriptKey: `${row.partId}:message`,
          messageId: `zcode-db-${row.messageId}`,
          message: text,
          streamed: false,
        },
      });
      continue;
    }
    if (part.type === "tool") {
      const state = part.state && typeof part.state === "object" ? part.state : {};
      const status = stringValue(state.status);
      const tool = stringValue(part.tool) || stringValue(state.title);
      const callId =
        stringValue(part.callID).trim() ||
        stringValue(state.callID).trim() ||
        stringValue(part.id).trim() ||
        String(row.partId || "");
      if (!tool || !callId) {
        continue;
      }
      const input = state.input === undefined ? {} : state.input;
      const startedAt = isoFromMs(state.time && state.time.start, created);
      const finishedAt = isoFromMs(state.time && state.time.end, created);
      const toolCommon = {
        sessionId: childSessionId,
        parentId: parent,
        cwd,
        source,
        toolName: tool,
        toolUseId: callId,
        nativeEventName: "zcode-subagent",
      };
      if (status === "completed" || status === "error") {
        events.push({
          ...toolCommon,
          eventName: "PreToolUse",
          id: `${base}:${row.partId}:pre`,
          capturedAt: startedAt,
          payload: {
            ...common.payload,
            hook_event_name: "PreToolUse",
            tool_name: tool,
            tool_input: input,
            toolUseId: callId,
            tool_use_id: callId,
          },
        });
      }
      if (status === "completed") {
        events.push({
          ...toolCommon,
          eventName: "PostToolUse",
          id: `${base}:${row.partId}:post`,
          capturedAt: finishedAt,
          payload: {
            ...common.payload,
            hook_event_name: "PostToolUse",
            tool_name: tool,
            tool_input: input,
            tool_response: state.output === undefined ? "" : state.output,
            toolUseId: callId,
            tool_use_id: callId,
          },
        });
      } else if (status === "error") {
        events.push({
          ...toolCommon,
          status: "failed",
          eventName: "PostToolUseFailure",
          id: `${base}:${row.partId}:post`,
          capturedAt: finishedAt,
          payload: {
            ...common.payload,
            hook_event_name: "PostToolUseFailure",
            tool_name: tool,
            tool_input: input,
            error: stringValue(state.error) || stringValue(state.output),
            tool_response: state.output === undefined ? "" : state.output,
            toolUseId: callId,
            tool_use_id: callId,
          },
        });
      }
    }
  }
  return events;
}

/**
 * Recover ZCode subagents from the host's durable per-child metadata plus each
 * child's own rollout file.
 *
 * ZCode stores an independent child session per delegated agent:
 *   ~/.zcode/cli/agents/<parentSessionId>/agent_<id>/metadata.json
 * with childSessionId / profileId / description / prompt / status /
 * parentToolUseId, and writes the child's model calls to
 *   ~/.zcode/cli/rollout/model-io-<childSessionId>.jsonl
 * whose entries carry querySource "subagent".
 *
 * Each child becomes an ordinary session (its SessionStart / prompt / recovered
 * reasoning+replies / terminal event) with the canonical #36 attribution keys,
 * while the parent timeline mirrors SubagentStart / SubagentStop like every
 * other independent-mode host. Reads are incremental, deduplicated through a
 * state file and fail-open: missing/corrupt metadata or rollouts yield nothing.
 */
function recoverZcodeSubagents(options) {
  const {
    sessionId,
    environment = process.env,
    source = "zcode",
    stateDirectory,
    cwd: parentCwd = null,
    now = new Date().toISOString(),
  } = options;
  const parent = stringValue(sessionId).trim();
  if (!stateDirectory || !parent) {
    return [];
  }
  const directory = path.join(zcodeAgentsDirectory(environment), parent);
  let entries;
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  const stateFile = path.join(
    stateDirectory,
    `${SUBAGENT_STATE_FILE.replace(".json", "")}-${sanitize(parent) || "session"}.json`,
  );
  const previous = readStateFile(stateFile);
  const children =
    previous && previous.children && typeof previous.children === "object"
      ? { ...previous.children }
      : {};
  const payloads = [];
  let changed = false;

  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith("agent_")) {
      continue;
    }
    const metadata = readJsonFile(path.join(directory, entry.name, "metadata.json"));
    if (!metadata) {
      continue;
    }
    const metadataParent = stringValue(metadata.parentSessionId).trim();
    if (metadataParent && metadataParent !== parent) {
      continue;
    }
    const childSessionId =
      stringValue(metadata.childSessionId).trim() ||
      `sess_subagent_${stringValue(metadata.agentId).trim() || entry.name}`;
    const agentId =
      stringValue(metadata.agentId).trim() || entry.name.replace(/^agent_/, "");
    const profileId =
      stringValue(metadata.profileId).trim() ||
      stringValue(metadata.profileSnapshot?.name).trim() ||
      "zcode";
    const description = stringValue(metadata.description).trim();
    const prompt = stringValue(metadata.prompt);
    const metaCwd =
      stringValue(metadata.cwd).trim() || stringValue(parentCwd).trim() || null;
    const createdAt =
      isoOr(metadata.createdAt, isoOr(metadata.updatedAt, now));
    const attribution = {
      parentSessionId: parent,
      subagentAgent: profileId,
      subagentHandle: agentId,
      subagentSessionId: childSessionId,
    };
    const childAttribution = { ...attribution, parentId: parent };
    const state = children[childSessionId] || {};
    const status = stringValue(metadata.status).trim().toLowerCase();
    const terminal = TERMINAL_SUBAGENT_STATUSES.has(status);

    if (!state.started) {
      payloads.push({
        eventName: "SubagentStart",
        id: `zcode-subagent-start:${parent}:${childSessionId}`,
        sessionId: parent,
        cwd: metaCwd,
        source,
        capturedAt: createdAt,
        nativeEventName: "zcode-subagent",
        payload: {
          ...attribution,
          ...(prompt ? { prompt } : {}),
          ...(description ? { description } : {}),
          profileId,
          ...(metadata.parentToolUseId
            ? { parentToolUseId: metadata.parentToolUseId }
            : {}),
        },
      });
      payloads.push({
        eventName: "SessionStart",
        id: `zcode-subagent-session-start:${childSessionId}`,
        sessionId: childSessionId,
        parentId: parent,
        cwd: metaCwd,
        source,
        capturedAt: createdAt,
        nativeEventName: "zcode-subagent",
        payload: {
          ...childAttribution,
          client: source,
          runtime: "ZCode",
          ...(description ? { description } : {}),
          profileId,
        },
      });
      if (prompt.trim() || description) {
        payloads.push({
          eventName: "UserPromptSubmit",
          id: `zcode-subagent-prompt:${childSessionId}`,
          sessionId: childSessionId,
        parentId: parent,
          cwd: metaCwd,
          source,
          capturedAt: createdAt,
          nativeEventName: "zcode-subagent",
          payload: {
            ...childAttribution,
            client: source,
            // The host's task label is what distinguishes the child row in
            // RUN HISTORY; the full prompt stays on the parent SubagentStart.
            prompt: description || prompt.trim(),
            ...(description ? { description } : {}),
            profileId,
          },
        });
      }
      state.started = true;
      changed = true;
    }

    payloads.push(
      ...recoverZcodeRollout({
        sessionId: childSessionId,
        environment,
        source,
        stateDirectory,
        attribution: childAttribution,
        cwd: metaCwd,
        now,
      }),
    );
    // Child sessions never fire hooks themselves: their replies, reasoning
    // and tool calls live in ZCode's message store and are drained here.
    payloads.push(
      ...recoverZcodeChildMessages({
        childSessionId,
        parent,
        environment,
        source,
        attribution: childAttribution,
        cwd: metaCwd,
        now,
      }),
    );

    if (terminal && !state.terminal) {
      const result = readOutputText(metadata);
      const completedAt = isoOr(
        metadata.completedAt,
        isoOr(metadata.updatedAt, now),
      );
      const error = stringValue(metadata.error).trim();
      if (!state.parentStopped) {
        payloads.push({
          eventName: "SubagentStop",
          id: `zcode-subagent-stop:${parent}:${childSessionId}`,
          sessionId: parent,
          cwd: metaCwd,
          source,
          capturedAt: completedAt,
          nativeEventName: "zcode-subagent",
          payload: {
            ...attribution,
            ...(description ? { description } : {}),
            ...(result ? { result } : {}),
            subagentStatus: status,
            ...(error ? { error } : {}),
            profileId,
          },
        });
        state.parentStopped = true;
      }
      const childStopEvent =
        status === "failed"
          ? "StopFailure"
          : status === "stopped" || status === "interrupted"
            ? "Interrupt"
            : "Stop";
      payloads.push({
        eventName: childStopEvent,
        id: `zcode-subagent-end:${childSessionId}`,
        sessionId: childSessionId,
        parentId: parent,
        cwd: metaCwd,
        source,
        capturedAt: completedAt,
        nativeEventName: "zcode-subagent",
        payload: {
          ...childAttribution,
          client: source,
          ...(result ? { responseText: result } : {}),
          ...(error ? { error } : {}),
        },
      });
      state.terminal = status;
      changed = true;
    }

    children[childSessionId] = state;
  }

  if (changed) {
    writeStateFile(stateFile, { path: directory, children });
  }
  return payloads;
}

module.exports = {
  MAX_DRAIN_BYTES,
  MESSAGE_EVENT,
  REASONING_EVENT,
  STATE_FILE,
  SUBAGENT_STATE_FILE,
  payloadsFromEntry,
  recoverZcodeChildMessages,
  recoverZcodeRollout,
  recoverZcodeSubagents,
  rolloutPathFor,
  zcodeAgentsDirectory,
};
