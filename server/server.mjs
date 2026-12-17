import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import {
  dirname,
  extname,
  isAbsolute,
  join,
  normalize,
  resolve,
  sep,
} from "node:path";
import { homedir, platform } from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import recorder from "../plugin/trace-recorder.cjs";
import runtimeConfigLoader from "../plugin/runtime-config.cjs";
import storagePaths from "../plugin/storage-paths.cjs";
import { createDemoDatasetReader } from "./demo-dataset.mjs";
import { TraceRepository } from "./trace-repository.mjs";
import {
  findExpiredSessions,
  pruneExpiredSessions,
  resolveRetentionRoot,
} from "./retention.mjs";
import { writeTraceDirectory } from "./runtime-settings.mjs";
import {
  assembleLayers,
  fetchRemoteLayer,
  mappingRulesEngine,
  readLocalLayer,
  resolveRulesFile,
  writeLocalLayer,
} from "./mapping-rules.mjs";
import {
  InteractionStoreError,
  buildInteractionNotification,
  createInteractionStore,
} from "./interaction-store.mjs";

const serverDir = dirname(fileURLToPath(import.meta.url));
const serverFile = fileURLToPath(import.meta.url);
const projectDir = resolve(serverDir, "..");
const publicDir = join(projectDir, "dist");
// Reported by /api/health so the UI can compare the running service with the
// bundle it was built from. The installed runtime ships `plugin.json` instead
// of a package manifest (scripts/install-plugins.mjs copies only the runtime
// directories), and the WorkBuddy and ZCode plugin caches keep that manifest
// one level down in `.codebuddy-plugin/` / `.zcode-plugin/`. All four
// spellings are read before reporting "unknown" — the console otherwise had
// to explain a version the service could have known.
const appBuild = (() => {
  for (const manifest of [
    "package.json",
    "plugin.json",
    join(".codebuddy-plugin", "plugin.json"),
    join(".zcode-plugin", "plugin.json"),
  ]) {
    try {
      const { version } = JSON.parse(
        readFileSync(join(projectDir, manifest), "utf8"),
      );
      if (typeof version === "string" && version.trim()) {
        return version.trim();
      }
    } catch {
      // Missing or unreadable manifest: try the next one.
    }
  }
  return "unknown";
})();
const runtimeConfig = runtimeConfigLoader.loadRuntimeConfig({
  environment: process.env,
  initialize: true,
});
for (const diagnostic of runtimeConfig.diagnostics) {
  console.error(runtimeConfigLoader.formatRuntimeConfigDiagnostic(diagnostic));
}
const environment = runtimeConfig.environment;
const host =
  environment.ASTRO_HOST ||
  environment.AGENT_TRACE_HOST ||
  environment.TRAE_TRACE_HOST ||
  "127.0.0.1";
const requestedPort = Number(
  environment.ASTRO_PORT ||
    environment.AGENT_TRACE_PORT ||
    environment.TRAE_TRACE_PORT ||
    5678,
);
const maxBodyBytes = Number(
  environment.ASTRO_MAX_BODY_BYTES ||
    environment.AGENT_TRACE_MAX_BODY_BYTES ||
    5_242_880,
);
const clients = new Set();
/**
 * The last console page leaving is a decision, not just bookkeeping: an open
 * interaction can no longer be answered (frames are never replayed), so every
 * in-flight request is cancelled here and the host's synchronous hook falls
 * back to its native prompt instead of blocking for the full window.
 * EventSource reconnects after a brief blip, so a one-second grace lets the
 * page come back before a live question is thrown away — a second is nothing
 * against a 600-second host window.
 */
let orphanGraceTimer = null;
function clearOrphanGrace() {
  if (orphanGraceTimer) {
    clearTimeout(orphanGraceTimer);
    orphanGraceTimer = null;
  }
}
function removeStreamClient(response) {
  clients.delete(response);
  if (clients.size > 0 || orphanGraceTimer) {
    return;
  }
  orphanGraceTimer = setTimeout(() => {
    orphanGraceTimer = null;
    if (clients.size === 0) {
      interactions.cancelOrphaned();
    }
  }, 1000);
  orphanGraceTimer.unref?.();
}
/**
 * Snapshot frames are written in small batches. One `JSON.stringify` of the
 * whole history (95k events / 456MB on a real install) blocked the event loop
 * for minutes: live events, `/api/health` and every other SSE client had to
 * wait behind the transfer, which read as "the page does not update while an
 * agent runs". `trace` frames are the same payload the live path already
 * sends, so the client needs no second parser.
 */
const snapshotChunkSize = 400;
/**
 * Live runs must survive a time window even when they started before its
 * cutoff, otherwise the row the console shows as running would lose its
 * events. The client's `isFreshLiveRun` uses ten minutes; fifteen leaves the
 * network round trip some room.
 */
const liveSessionWindowMs = 15 * 60_000;
/** Upper bound for a requested window: a month, in hours. */
const maxWindowHours = 24 * 31;
let dashboardUrl = "";
let boundPort = requestedPort;
const store = new TraceRepository(environment);
// The console's sample dataset is a local file (`data/demo-events.json`), read
// on demand and cached by mtime: editing it changes the next response without
// a restart, and a missing file is a 404 the console degrades from.
const demoDataset = createDemoDatasetReader({ projectDir, environment });
const { createTraceEvent } = recorder;
const { resolveAstroHome, resolveTraceDirectory } = storagePaths;
const dataRoot =
  environment.ASTRO_TRACE_DIR ||
  environment.AGENT_TRACE_DIR ||
  environment.TRAE_TRACE_DIR
    ? resolveTraceDirectory("generic", {}, environment)
    : resolveAstroHome(environment);
const pidFile =
  environment.ASTRO_PID_FILE ||
  join(resolveAstroHome(environment), `dashboard-${requestedPort}.pid`);
const shouldOpenBrowser = !["", "0", "false", "no", "off"].includes(
  String(environment.ASTRO_OPEN_BROWSER || "").trim().toLowerCase(),
);
// When set, an EADDRINUSE on the requested port is retried on the SAME port
// instead of walking to the next one. A self-restart successor needs this so
// it can take over the port the current process is about to release.
const restartTakeover = String(environment.ASTRO_TAKEOVER || "").trim() === "1";
// Deployment origins (Vercel, GitHub Pages) a console page may read from.
// Empty by default: the service then talks same-origin only, exactly like
// every release before the deployed preview existed. This list is also the
// data-access boundary — traces are redacted but still private — so origins
// are enumerated explicitly; `*` is accepted only when spelled out here.
const corsOrigins = String(
  environment.ASTRO_CORS_ORIGINS ||
    environment.AGENT_TRACE_CORS_ORIGINS ||
    "",
)
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
// Process start (not module load): the health payload reports both the
// startup cost and the time this instance has been serving.
const processStartedAtMs = Date.now() - Math.round(process.uptime() * 1000);
const restartCount = Number(environment.ASTRO_RESTART_COUNT || 0) || 0;
const restartedAt = environment.ASTRO_RESTARTED_AT || null;
let listenStartedAtMs = 0;
let bootMs = 0;

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

/** Image extensions the file preview window serves, with their MIME types. */
const CAPTURED_IMAGE_EXTENSIONS = new Map([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".gif", "image/gif"],
  [".webp", "image/webp"],
  [".svg", "image/svg+xml"],
  [".avif", "image/avif"],
  [".bmp", "image/bmp"],
]);

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    ...headers,
  });
  response.end(JSON.stringify(value));
}

function sendInteractionError(response, error) {
  if (error instanceof InteractionStoreError) {
    sendJson(response, error.status, { error: error.message });
    return true;
  }
  return false;
}

/**
 * CORS headers for this request, or null when the origin is not allowed.
 *
 * A deployed console page (HTTPS) reads the service over the loopback; the
 * browser treats loopback as trustworthy, but it still requires `Access-
 * Control-Allow-Origin` for the page's origin and — Chrome — a preflight that
 * answers `Access-Control-Allow-Private-Network` for public→local requests.
 * With no allowlist configured nothing is emitted, so a default install is no
 * more readable cross-origin than it ever was.
 */
function corsHeadersFor(request) {
  if (!corsOrigins.length) {
    return null;
  }
  const origin = String(request.headers.origin || "");
  if (!origin) {
    return null;
  }
  const wildcard = corsOrigins.includes("*");
  if (!wildcard && !corsOrigins.includes(origin)) {
    return null;
  }
  return {
    "Access-Control-Allow-Origin": wildcard ? "*" : origin,
    "Access-Control-Allow-Private-Network": "true",
    Vary: "Origin",
  };
}

function sendSse(response, eventName, value) {
  response.write(`event: ${eventName}\n`);
  response.write(`data: ${JSON.stringify(value)}\n\n`);
}

function sseFrame(eventName, value) {
  return `event: ${eventName}\ndata: ${JSON.stringify(value)}\n\n`;
}

function writeSseFrame(response, eventName, value) {
  return response.write(sseFrame(eventName, value));
}

/**
 * Wait until a slow client drains the socket, or give up if it left.
 *
 * Both listeners are removed the moment either fires: the `events.once`
 * helper used here previously left the losing side's `error` listener on
 * the response forever, so every drain cycle added one — a busy console
 * crossed Node's 10-listener cap and the service logged
 * MaxListenersExceededWarning on every subsequent request.
 */
async function waitForDrain(response) {
  if (response.destroyed || response.writableEnded) {
    return false;
  }
  await new Promise((resolveWait) => {
    const onDrain = () => {
      response.removeListener("close", onClose);
      resolveWait();
    };
    const onClose = () => {
      response.removeListener("drain", onDrain);
      resolveWait();
    };
    response.once("drain", onDrain);
    response.once("close", onClose);
  });
  return !response.destroyed && !response.writableEnded;
}

/**
 * Restrict a snapshot to the requested hour window, keeping every event of a
 * session that still looks live so a running row never loses its history.
 * `truncated` tells the console that more (older) events exist, which is what
 * turns "load earlier" into a request for a wider window instead of a no-op.
 */
function selectSnapshotWindow(events, hours) {
  if (!hours) {
    return { events, hours: 0, truncated: false, anchor: "" };
  }
  const anchorMs = Date.parse(events.at(-1)?.capturedAt || "") || Date.now();
  const cutoff = anchorMs - hours * 3_600_000;
  const liveKeys = new Set(
    store
      .getSessionSummaries()
      .filter(
        (session) =>
          (session.state === "active" || session.state === "waiting") &&
          Date.now() - (Date.parse(session.lastEventAt || "") || 0) <=
            liveSessionWindowMs,
      )
      .map(
        (session) =>
          `${session.source || "generic"}::${session.sessionId || "unknown-session"}`,
      ),
  );
  const selected = events.filter((event) => {
    const at = Date.parse(event.capturedAt || "");
    if (Number.isFinite(at) && at >= cutoff) {
      return true;
    }
    return liveKeys.has(
      `${event.source || "generic"}::${event.sessionId || "unknown-session"}`,
    );
  });
  return {
    events: selected,
    hours,
    truncated: selected.length < events.length,
    anchor: new Date(anchorMs).toISOString(),
  };
}

/**
 * Send a snapshot without ever holding the whole history in one string.
 *
 * The reset frame carries the metadata and an empty list; the events follow as
 * ordinary `trace` frames in bounded batches, yielding to the event loop (and
 * therefore to live broadcasts, health checks and other clients) between
 * batches. A client that falls behind is waited on rather than buffered in
 * memory forever.
 */
async function streamSnapshot(response, events, meta) {
  writeSseFrame(response, "reset", {
    events: [],
    git: gitMapForEvents(events),
    streaming: events.length > 0,
    ...meta,
  });
  for (let index = 0; index < events.length; index += snapshotChunkSize) {
    const end = Math.min(index + snapshotChunkSize, events.length);
    for (let cursor = index; cursor < end; cursor += 1) {
      if (response.destroyed || response.writableEnded) {
        return false;
      }
      if (!writeSseFrame(response, "trace", events[cursor])) {
        if (!(await waitForDrain(response))) {
          return false;
        }
      }
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  return true;
}

function broadcast(eventName, value) {
  // Serialize once for the whole fleet. A subagent storm can push many events
  // per second to several open tabs; the old shape re-stringified the payload
  // for every client.
  const frame = sseFrame(eventName, value);
  for (const response of clients) {
    response.write(frame);
  }
}

/**
 * A mid-stream `reset` used to be a single frame carrying the WHOLE history:
 * one `JSON.stringify` of every captured event crossed V8's ~512 MB string
 * limit on a real install — `RangeError: Invalid string length` escaped the
 * `store.on("reset")` listener back into the poll loop's catch and was logged
 * as `[trace-store] Invalid string length`, and no client ever saw the reset,
 * so a pruned run stayed on screen until a manual reload.
 *
 * The broadcast now reuses the connect-snapshot protocol: an empty `reset`
 * metadata frame, the history in `trace` batches (the same frame type the
 * live path already sends, so the client needs no second parser), then a
 * `ready` commit marker. The console already treats an in-stream reset
 * exactly like the initial snapshot — chunked frames buffer until `ready`.
 *
 * Resets are chained, never interleaved: retention prune, a new trace-file
 * discovery and a manual clear can all fire within one poll interval, and
 * two concurrent chunked streams on one connection would interleave their
 * `trace` batches. A reset that fires while one is in flight waits its turn.
 */
let resetBroadcastChain = Promise.resolve();
function broadcastReset() {
  resetBroadcastChain = resetBroadcastChain.then(async () => {
    const events = store.getEvents();
    // No `truncated` / `hours` in the mid-stream meta: the console keeps the
    // window it asked for on connect; only `totalEventCount` and the
    // snapshot key move.
    const meta = {
      eventCount: events.length,
      totalEventCount: events.length,
      snapshot: store.getSnapshotKey(),
    };
    const git = gitMapForEvents(events);
    for (const response of clients) {
      try {
        if (response.destroyed || response.writableEnded) {
          continue;
        }
        writeSseFrame(response, "reset", {
          events: [],
          git,
          streaming: events.length > 0,
          ...meta,
        });
        for (let index = 0; index < events.length; index += snapshotChunkSize) {
          const end = Math.min(index + snapshotChunkSize, events.length);
          for (let cursor = index; cursor < end; cursor += 1) {
            if (response.destroyed || response.writableEnded) {
              break;
            }
            if (!writeSseFrame(response, "trace", events[cursor])) {
              if (!(await waitForDrain(response))) {
                break;
              }
            }
          }
          if (response.destroyed || response.writableEnded) {
            break;
          }
          // Yield to the event loop between batches, exactly like the
          // connect-time snapshot: live broadcasts and health checks must
          // not wait behind a whole-history replay.
          await new Promise((resolve) => setImmediate(resolve));
        }
        if (!response.destroyed && !response.writableEnded) {
          writeSseFrame(response, "ready", {
            ...meta,
            connectedAt: new Date().toISOString(),
          });
        }
      } catch (error) {
        // One dead client must not break the others: log and keep going.
        console.error(`[trace-store] ${error.message}`);
      }
    }
  });
  // A slow or destroyed client can make the in-flight task reject; the
  // `.catch` turns that rejection back into a fulfillment so the very next
  // reset still runs, and the service is never taken down by one bad stream.
  resetBroadcastChain = resetBroadcastChain.catch((error) => {
    console.error(`[trace-store] ${error.message}`);
  });
  return resetBroadcastChain;
}

function readJsonBody(request) {
  return new Promise((resolveBody, reject) => {
    let body = "";
    let bodyBytes = 0;

    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      bodyBytes += Buffer.byteLength(chunk);
      if (bodyBytes > maxBodyBytes) {
        reject(new RangeError("Request body is too large."));
        return;
      }
      body += chunk;
    });
    request.on("end", () => {
      try {
        resolveBody(JSON.parse(body || "{}"));
      } catch {
        reject(new SyntaxError("Request body must be valid JSON."));
      }
    });
    request.on("error", reject);
  });
}

function collectSearchFields(value, path = "", output = [], seen = new WeakSet()) {
  if (value === null || value === undefined) {
    return output;
  }
  if (typeof value === "object") {
    if (seen.has(value)) {
      return output;
    }
    seen.add(value);
    for (const [key, child] of Object.entries(value)) {
      collectSearchFields(child, path ? `${path}.${key}` : key, output, seen);
    }
    return output;
  }
  output.push({ path, value: String(value) });
  return output;
}

function createSnippet(value, index, length) {
  const start = Math.max(0, index - 72);
  const end = Math.min(value.length, index + length + 112);
  return `${start ? "..." : ""}${value.slice(start, end)}${
    end < value.length ? "..." : ""
  }`;
}

function searchEvents(events, query) {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return [];
  }

  return events.flatMap((event) => {
    const fields = collectSearchFields({
      id: event.id,
      locator: event.locator,
      source: event.source,
      sessionId: event.sessionId,
      eventName: event.eventName,
      toolName: event.toolName,
      cwd: event.cwd,
      payload: event.payload,
    });
    const match = fields.find(
      ({ path, value }) =>
        path.toLowerCase().includes(needle) ||
        value.toLowerCase().includes(needle),
    );
    if (!match) {
      return [];
    }
    const searchableValue = match.path.toLowerCase().includes(needle)
      ? `${match.path}: ${match.value}`
      : match.value;
    const matchIndex = searchableValue.toLowerCase().indexOf(needle);
    return [{
      eventId: event.id,
      sessionId: event.sessionId,
      source: event.source,
      workspaceId: event.workspaceId,
      eventName: event.eventName,
      capturedAt: event.capturedAt,
      locator: event.locator,
      path: match.path,
      snippet: createSnippet(searchableValue, matchIndex, needle.length),
    }];
  });
}

function serveStatic(requestPath, response) {
  const pathname = decodeURIComponent(requestPath.split("?")[0]);
  const relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
  const candidate = normalize(join(publicDir, relativePath));
  const safePath =
    candidate === publicDir || candidate.startsWith(`${publicDir}${sep}`)
      ? candidate
      : "";
  // Clean routes: `/mapping/` is a directory holding its own index.html,
  // not a missing file that should fall back to the console root.
  const resolved =
    safePath && existsSync(safePath) && statSync(safePath).isDirectory()
      ? join(safePath, "index.html")
      : safePath;
  const filePath =
    resolved && existsSync(resolved) && statSync(resolved).isFile()
      ? resolved
      : join(publicDir, "index.html");

  if (!existsSync(filePath)) {
    sendJson(response, 503, {
      error: "Dashboard is not built. Run pnpm build first.",
    });
    return;
  }

  response.writeHead(200, {
    // Both HTML entries (the console and the standalone mapping page) must
    // revalidate; only fingerprinted assets under assets/ are immutable.
    "Cache-Control": extname(filePath) === ".html"
      ? "no-cache"
      : "public, max-age=31536000, immutable",
    "Content-Type":
      mimeTypes[extname(filePath)] || "application/octet-stream",
  });
  createReadStream(filePath).pipe(response);
}

function openDashboard(url) {
  const command =
    platform() === "darwin"
      ? ["open", [url]]
      : platform() === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
  try {
    const opener = spawn(command[0], command[1], {
      detached: true,
      stdio: "ignore",
    });
    opener.on("error", () => {});
    opener.unref();
  } catch {
    // Opening a browser must never stop the local dashboard.
  }
}

function createDashboardUrl(url) {
  const selectedUrl = new URL(url);
  const source = String(environment.ASTRO_OPEN_SOURCE || "").trim();
  const sessionId = String(environment.ASTRO_OPEN_SESSION || "").trim();
  if (source) {
    selectedUrl.searchParams.set("source", source);
  }
  if (sessionId) {
    selectedUrl.searchParams.set("session", sessionId);
  }
  return selectedUrl.toString();
}

/*
 * Git presentation for the run history: every unique working directory is
 * probed once (pure file reads — walk up to the closest `.git`, then parse
 * HEAD) so the UI can show the repository name and branch instead of a bare
 * path segment. Results are cached per cwd for the lifetime of the process.
 */
const gitInfoCache = new Map();

function resolveGitInfo(rawCwd) {
  const cwd = typeof rawCwd === "string" ? rawCwd.trim() : "";
  if (!cwd) {
    return null;
  }
  if (gitInfoCache.has(cwd)) {
    return gitInfoCache.get(cwd);
  }
  let info = null;
  try {
    let dir = resolve(cwd);
    for (;;) {
      const dotGit = join(dir, ".git");
      let gitDir = null;
      if (existsSync(dotGit)) {
        if (statSync(dotGit).isDirectory()) {
          gitDir = dotGit;
        } else {
          // Worktrees and submodules keep a `.git` file pointing at the real
          // git directory, which may be relative to the worktree.
          const match = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, "utf8"));
          const target = match ? resolve(dir, match[1].trim()) : "";
          if (target && existsSync(join(target, "HEAD"))) {
            gitDir = target;
          }
        }
      }
      if (gitDir) {
        const head = readFileSync(join(gitDir, "HEAD"), "utf8").trim();
        const ref = /^ref:\s*refs\/heads\/(.+)$/.exec(head);
        info = {
          repo: dir.split(sep).filter(Boolean).at(-1) ?? dir,
          branch: ref ? ref[1] : head.slice(0, 8),
        };
        break;
      }
      const parent = dirname(dir);
      if (parent === dir) {
        break;
      }
      dir = parent;
    }
  } catch {
    info = null;
  }
  gitInfoCache.set(cwd, info);
  return info;
}

function gitMapForEvents(events) {
  const map = {};
  for (const event of events) {
    const cwd = typeof event.cwd === "string" ? event.cwd : "";
    if (!cwd || map[cwd]) {
      continue;
    }
    const info = resolveGitInfo(cwd);
    if (info) {
      map[cwd] = info;
    }
  }
  return map;
}

await store.initialize();
store.start();
// New working directories are announced once per process: connected clients
// get a `git` message before the events that reference the cwd, and clients
// that connect later receive the full map with the reset snapshot.
const announcedGit = new Set();
store.on("event", (event) => {
  const info = event.cwd ? resolveGitInfo(event.cwd) : null;
  if (info && !announcedGit.has(event.cwd)) {
    announcedGit.add(event.cwd);
    broadcast("git", { cwd: event.cwd, ...info });
  }
  broadcast("trace", event);
});
store.on("reset", () => {
  broadcastReset();
});
store.on("error", (error) => {
  console.error(`[trace-store] ${error.message}`);
});

// Interaction requests are ephemeral (a 4.5 s hook window), so they live in
// memory and write exactly one file the synchronous hook can poll. The three
// callbacks become SSE frames on the same stream the console already reads.
//
// Closing also records one `Notification` TraceEvent — an existing event name,
// so the log and the Answers preview need no new projection. It carries counts
// and the device, never the answers, and `createTraceEvent` applies the
// protocol's recursive redaction before the row is written.
function recordInteractionNotification(request, result) {
  try {
    const notification = buildInteractionNotification(request, result);
    const event = createTraceEvent(
      {
        eventName: "Notification",
        source: request.source,
        sessionId: request.sessionId,
        toolUseId: request.toolUseId,
        payload: {
          message: notification.summary,
          notification_type: notification.kind,
          notification_id: notification.notificationId,
          interaction_request_id: notification.requestId,
          answered: notification.detail.answered,
        },
      },
      { source: request.source },
    );
    void Promise.resolve(store.append([event])).catch((error) => {
      console.error(`[interaction] notification write failed: ${error.message}`);
    });
  } catch (error) {
    // A failed notification must never turn a closed interaction into a 500:
    // the answer already reached the host through the result file.
    console.error(`[interaction] notification skipped: ${error.message}`);
  }
}

const interactions = createInteractionStore({
  astroHome: resolveAstroHome(environment),
  // Only a console attached to the stream can ever answer: SSE frames are not
  // replayed on reconnect, so a request opened with zero clients is closed at
  // once instead of blocking the host's synchronous window for nobody.
  hasStreamClients: () => clients.size > 0,
  onOpen: (request) => broadcast("interaction.open", request),
  onUpdate: (event) => broadcast("interaction.update", event),
  onClose: (result, request) => {
    broadcast("interaction.close", result);
    recordInteractionNotification(request, result);
  },
});
interactions.init();

/**
 * Spawn the successor on the same port, answer, then hand the socket over.
 * Shared by the restart button and the data-directory setting so both paths
 * keep one definition of "restart in place".
 */
function restartInPlace(response, extra = {}) {
  let child;
  try {
    child = spawn(process.execPath, [serverFile], {
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        ASTRO_PORT: String(boundPort),
        ASTRO_TAKEOVER: "1",
        ASTRO_OPEN_BROWSER: "0",
        ASTRO_RESTART_COUNT: String(restartCount + 1),
        ASTRO_RESTARTED_AT: new Date().toISOString(),
      },
    });
    child.on("error", () => {});
    child.unref();
  } catch {
    sendJson(response, 500, {
      error: "Failed to start the restart process.",
    });
    return false;
  }
  sendJson(response, 202, {
    status: "restarting",
    pid: child.pid,
    previousPid: process.pid,
    url: dashboardUrl,
    startedAt: new Date().toISOString(),
    ...extra,
  });
  // Flush the response, then release the port so the successor can take it.
  setTimeout(() => {
    console.log(
      `[restart] successor pid ${child.pid} spawned; handing off port ${boundPort}`,
    );
    shutdown();
    // Safety: SSE clients may reconnect during the hand-off and keep the
    // server from closing. The successor owns the port now, so force-exit
    // the outgoing process if it has not released in time.
    setTimeout(() => process.exit(0), 3_000).unref();
  }, 120);
  return true;
}

async function handleRequest(request, response) {
  const requestUrl = new URL(request.url || "/", `http://${host}`);

  // CORS is per-request (the origin is echoed), so it is attached once here
  // and composes with every writeHead below — including the SSE stream —
  // instead of being threaded through each API branch.
  if (requestUrl.pathname.startsWith("/api/")) {
    const cors = corsHeadersFor(request);
    if (cors) {
      for (const [name, value] of Object.entries(cors)) {
        response.setHeader(name, value);
      }
    }
  }

  if (
    request.method === "OPTIONS" &&
    requestUrl.pathname.startsWith("/api/")
  ) {
    // Preflight for a console page deployed to Vercel or GitHub Pages that
    // reads this service on the reader's machine. The recorders POST from
    // Node and never preflight; this path only matters to pages.
    const cors = corsHeadersFor(request);
    const preflight = {
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers":
        request.headers["access-control-request-headers"] ||
        "Content-Type, X-Astro-Source, X-Agent-Trace-Source",
      "Access-Control-Max-Age": "86400",
    };
    response.writeHead(204, cors ? { ...cors, ...preflight } : preflight);
    response.end();
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/api/health") {
    // Every field here is O(1): the repository caches the merged event list
    // and keeps a running session index, so this endpoint can be polled.
    sendJson(response, 200, {
      status: "ok",
      pid: process.pid,
      url: dashboardUrl,
      host,
      port: boundPort || requestedPort,
      startedAt: new Date(processStartedAtMs).toISOString(),
      restartedAt,
      restartCount,
      bootMs,
      uptimeMs: Date.now() - processStartedAtMs,
      node: process.version,
      clientCount: clients.size,
      eventCount: store.getEventCount(),
      sessionCounts: store.getSessionStateCounts(),
      captureVersions: store.getCaptureVersions(),
      dataRoot,
      traceFiles: store.getTraceFiles(),
      build: appBuild,
      // What a deployed console needs to know when its requests are refused:
      // the allowlist is the service's decision, not the page's.
      corsOrigins,
    });
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/api/sessions") {
    const sessions = store.getSessionSummaries();
    sendJson(response, 200, {
      generatedAt: new Date().toISOString(),
      eventCount: store.getEventCount(),
      counts: store.getSessionStateCounts(),
      sessions,
    });
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/api/events") {
    const sessionId = requestUrl.searchParams.get("session");
    const source = requestUrl.searchParams.get("source");
    const events = store
      .getEvents()
      .filter((event) => !sessionId || event.sessionId === sessionId)
      .filter((event) => !source || event.source === source);
    sendJson(response, 200, { events, git: gitMapForEvents(events) });
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/api/demo-events") {
    // The console's Demo dataset, read from the local resource file. The
    // document is returned verbatim; the console applies the relative offsets
    // itself, so the same file also works when it is fetched statically.
    const result = demoDataset.read();
    if (!result.ok) {
      sendJson(response, result.status, {
        error: result.error,
        path: result.path,
      });
      return;
    }
    sendJson(response, 200, {
      generatedAt: new Date().toISOString(),
      path: result.path,
      cached: result.cached,
      eventCount: result.dataset.events.length,
      dataset: result.dataset,
    });
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/api/search") {
    const query = requestUrl.searchParams.get("q") || "";
    const sessionId = requestUrl.searchParams.get("session");
    const source = requestUrl.searchParams.get("source");
    const events = store
      .getEvents()
      .filter((event) => !sessionId || event.sessionId === sessionId)
      .filter((event) => !source || event.source === source);
    sendJson(response, 200, {
      query,
      matches: searchEvents(events, query),
    });
    return;
  }

  // Interaction bridge: the synchronous hook registers a request here and
  // polls a result file; the console appends events and closes the request.
  // `GET` exposes the same record for a late console tab or a reconnect.
  if (requestUrl.pathname === "/api/interactions") {
    // GET recovers the original open request(s) for a captured question after
    // a console refresh. Interaction frames are never replayed on reconnect,
    // so without this the reloaded page can no longer answer a waiting
    // question. Search by the identity the captured event still carries.
    if (request.method === "GET") {
      const records = interactions.findOpen({
        sessionId: requestUrl.searchParams.get("sessionId") || undefined,
        toolUseId: requestUrl.searchParams.get("toolUseId") || undefined,
        toolName: requestUrl.searchParams.get("toolName") || undefined,
      });
      sendJson(response, 200, { records });
      return;
    }
    if (request.method !== "POST") {
      sendJson(response, 405, { error: "Method not allowed" });
      return;
    }
    try {
      const body = await readJsonBody(request);
      const result = interactions.create(body);
      sendJson(response, result.created ? 201 : 200, {
        requestId: result.request.requestId,
        expiresAt: result.request.expiresAt,
        ttlMs: result.request.ttlMs,
        created: result.created,
      });
    } catch (error) {
      if (!sendInteractionError(response, error)) {
        sendJson(response, 400, { error: error.message });
      }
    }
    return;
  }

  const interactionRoute =
    /^\/api\/interactions\/([^/]+)(?:\/(events|close))?$/.exec(requestUrl.pathname);
  if (interactionRoute) {
    const requestId = decodeURIComponent(interactionRoute[1]);
    const action = interactionRoute[2] || "";
    if (request.method === "GET" && !action) {
      const record = interactions.get(requestId);
      sendJson(
        response,
        record ? 200 : 404,
        record || { error: "Interaction not found" },
      );
      return;
    }
    if (request.method === "POST" && (action === "events" || action === "close")) {
      try {
        const body = await readJsonBody(request);
        const result = action === "events"
          ? interactions.append(requestId, body)
          : interactions.close(requestId, body);
        sendJson(response, action === "events" ? 202 : 200, {
          requestId,
          ...result,
        });
      } catch (error) {
        if (!sendInteractionError(response, error)) {
          sendJson(response, 400, { error: error.message });
        }
      }
      return;
    }
    sendJson(response, 405, { error: "Method not allowed" });
    return;
  }

  if (
    request.method === "GET" &&
    requestUrl.pathname.startsWith("/api/events/")
  ) {
    const eventId = decodeURIComponent(
      requestUrl.pathname.slice("/api/events/".length),
    );
    const event = store.getEvent(eventId);
    sendJson(
      response,
      event ? 200 : 404,
      event ? { event } : { error: "Event not found" },
    );
    return;
  }

  if (request.method === "POST" && requestUrl.pathname === "/api/events") {
    try {
      const body = await readJsonBody(request);
      const payloads = Array.isArray(body)
        ? body
        : Array.isArray(body.events)
          ? body.events
          : [body.event || body];
      const headerSource =
        request.headers["x-astro-source"] ||
        request.headers["x-agent-trace-source"];
      const events = payloads.map((payload) =>
        createTraceEvent(payload, {
          source: headerSource || payload.source || undefined,
        }),
      );
      const appended = await store.append(events);
      sendJson(
        response,
        202,
        {
          accepted: appended.length,
          events: appended.map(({ id, locator }) => ({ id, locator })),
        },
        { "Access-Control-Allow-Origin": "*" },
      );
    } catch (error) {
      sendJson(
        response,
        error instanceof RangeError ? 413 : 400,
        { error: error.message },
        { "Access-Control-Allow-Origin": "*" },
      );
    }
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/api/stream") {
    response.writeHead(200, {
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Content-Type": "text/event-stream",
    });
    response.write("retry: 1000\n\n");
    clearOrphanGrace();
    clients.add(response);
    request.on("close", () => removeStreamClient(response));
    // A console page attaching to the event stream is the one truthful signal
    // that the preview page was actually opened — a local tab connects here
    // right after booting, and a deployed console (which never fetches
    // index.html from this service) connects through CORS. The hook flow
    // reads this persisted state to decide whether the browser still owes
    // the user a visit, so a service that runs headless stops re-opening it.
    recorder.markPreviewOpened(resolveAstroHome(environment));
    // Keep the snapshot and later events on one ordered connection, including
    // reconnects. The browser asks for the window it is about to render, so a
    // month of history no longer blocks the first paint.
    const allEvents = store.getEvents();
    const requestedHours = Number(requestUrl.searchParams.get("hours"));
    const hours =
      Number.isFinite(requestedHours) && requestedHours > 0
        ? Math.min(requestedHours, maxWindowHours)
        : 0;
    const windowed = selectSnapshotWindow(allEvents, hours);
    const events = windowed.events;
    // A client that resumes after a suspension names the last event it has, so
    // the refresh costs only what was missed instead of the whole history. An
    // unknown cursor (cleared events, a different process) falls back to the
    // full snapshot, which keeps reconnects correct rather than fast.
    const resumeCursor = requestUrl.searchParams.get("since") || "";
    const resumeIndex = resumeCursor ? store.resumeIndex(resumeCursor) : -1;
    // A client that had to ask for the whole snapshot again (a restart, a
    // manual reload) names the snapshot it already holds. When the history on
    // disk is the one it has — the common case after restarting the service —
    // re-sending and re-parsing megabytes of JSON would produce exactly the
    // state the page is already showing. The signature covers the window too:
    // the same history at 3h and at 6h are not interchangeable.
    const snapshotKey = hours
      ? `${store.getSnapshotKey()}@${hours}:${events.length}`
      : store.getSnapshotKey();
    const clientSnapshot = requestUrl.searchParams.get("snapshot") || "";
    const meta = {
      eventCount: events.length,
      totalEventCount: allEvents.length,
      hours,
      truncated: windowed.truncated,
      anchor: windowed.anchor,
      snapshot: snapshotKey,
    };
    if (resumeIndex >= 0) {
      const missed = allEvents.slice(resumeIndex + 1);
      sendSse(response, "resume", {
        events: missed,
        git: gitMapForEvents(missed),
        ...meta,
      });
    } else if (clientSnapshot && clientSnapshot === snapshotKey) {
      sendSse(response, "reset-same", meta);
    } else {
      const delivered = await streamSnapshot(response, events, meta);
      if (!delivered) {
        removeStreamClient(response);
        return;
      }
    }
    sendSse(response, "ready", {
      ...meta,
      connectedAt: new Date().toISOString(),
    });
    return;
  }

  if (request.method === "GET" && requestUrl.pathname === "/api/git") {
    const cwd = requestUrl.searchParams.get("cwd");
    sendJson(response, 200, { git: resolveGitInfo(cwd) });
    return;
  }

  if (request.method === "DELETE" && requestUrl.pathname === "/api/events") {
    store.clear();
    sendJson(response, 200, { status: "cleared" });
    return;
  }

  // Captured image resources (a screenshot path inside a tool result, an
  // image URL the console cannot fetch cross-origin): the console renders
  // them through this read-only endpoint. Only image extensions are served,
  // the path must be absolute, and the size is capped — it is a preview
  // window over the user's own files, not a general file server.
  if (
    request.method === "GET" &&
    requestUrl.pathname === "/api/file"
  ) {
    const requested = requestUrl.searchParams.get("path") || "";
    const extension = extname(requested).toLowerCase();
    if (
      !requested.startsWith("/") ||
      !CAPTURED_IMAGE_EXTENSIONS.has(extension) ||
      !existsSync(requested) ||
      !statSync(requested).isFile()
    ) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("not a servable image");
      return;
    }
    if (statSync(requested).size > 20 * 1024 * 1024) {
      response.writeHead(413, { "content-type": "text/plain" });
      response.end("image too large to preview");
      return;
    }
    response.writeHead(200, {
      "content-type": CAPTURED_IMAGE_EXTENSIONS.get(extension) || "image/png",
      "cache-control": "private, max-age=60",
    });
    createReadStream(requested).pipe(response);
    return;
  }

  // Retention, preview first: the settings panel shows the reader exactly
  // what a prune would delete (count, bytes, oldest run) before enabling it.
  // Nothing outside the trace root is ever a candidate, and `data/demo-events.json`
  // is not under it.
  if (
    request.method === "GET" &&
    requestUrl.pathname === "/api/retention/preview"
  ) {
    try {
      const report = findExpiredSessions({
        root: resolveRetentionRoot(runtimeConfig.environment),
        days: requestUrl.searchParams.get("days") ?? undefined,
      });
      sendJson(response, 200, report);
    } catch (error) {
      sendJson(response, error.status || 500, { error: error.message });
    }
    return;
  }

  if (
    request.method === "POST" &&
    requestUrl.pathname === "/api/retention/prune"
  ) {
    let body;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return;
    }
    try {
      const result = pruneExpiredSessions({
        root: resolveRetentionRoot(runtimeConfig.environment),
        days: body?.days,
      });
      // The files are gone: drop their in-memory stores and let every open
      // console reset from the truth on disk instead of keeping the deleted
      // runs in its RUN HISTORY.
      store.forgetMissing();
      sendJson(response, 200, result);
    } catch (error) {
      sendJson(response, error.status || 500, { error: error.message });
    }
    return;
  }

  // Change the trace data directory, then restart so the new root is read.
  if (
    request.method === "POST" &&
    requestUrl.pathname === "/api/config/data-root"
  ) {
    let body;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      sendJson(response, 400, { error: error.message });
      return;
    }
    let result;
    try {
      result = writeTraceDirectory({
        envFile: runtimeConfig.paths.envFile,
        defaultRoot: resolveAstroHome(runtimeConfig.environment),
        value: body?.path,
      });
    } catch (error) {
      sendJson(response, 500, {
        error: `写入配置失败：${error.message}`,
      });
      return;
    }
    if (!result.ok) {
      sendJson(response, 400, { error: result.error });
      return;
    }
    restartInPlace(response, { dataRoot: result.dataRoot });
    return;
  }

  // Atomic mapping rules (#40). No SSE: this is a page the reader opens and
  // refreshes, not per-second telemetry. L1 is read/written here as the single
  // writer; L2 is fetched server-side only (no CORS/SSRF surface in the page).
  if (requestUrl.pathname.startsWith("/api/mapping-rules")) {
    const rulesFile = resolveRulesFile(
      runtimeConfig.environment,
      resolveAstroHome(runtimeConfig.environment),
    );

    // GET /api/mapping-rules — assembled layers + effective projection table.
    if (request.method === "GET" && requestUrl.pathname === "/api/mapping-rules") {
      try {
        const localLayer = readLocalLayer(rulesFile);
        const remoteLayer = await fetchRemoteLayer(
          runtimeConfig.config,
          runtimeConfig.environment,
        );
        const assembled = assembleLayers({ localLayer, remoteLayer });
        sendJson(response, 200, {
          generatedAt: new Date().toISOString(),
          ...assembled,
        });
      } catch (error) {
        sendJson(response, 500, { error: `读取映射规则失败：${error.message}` });
      }
      return;
    }

    // GET /api/mapping-rules/remote — remote layer source only.
    if (
      request.method === "GET" &&
      requestUrl.pathname === "/api/mapping-rules/remote"
    ) {
      try {
        const remoteLayer = await fetchRemoteLayer(
          runtimeConfig.config,
          runtimeConfig.environment,
        );
        if (!remoteLayer.ok) {
          sendJson(response, 200, {
            configured: true,
            status: "error",
            error: remoteLayer.error,
            diagnostics: remoteLayer.diagnostics || [],
          });
          return;
        }
        if (!remoteLayer.present) {
          sendJson(response, 404, {
            configured: false,
            status: remoteLayer.status || "not-configured",
            reason: remoteLayer.reason || "远程规则未配置",
          });
          return;
        }
        sendJson(response, 200, {
          configured: true,
          status: "loaded",
          source: remoteLayer.source,
          ruleCount: remoteLayer.rules.length,
          doc: remoteLayer.doc,
        });
      } catch (error) {
        sendJson(response, 500, { error: `读取远程规则失败：${error.message}` });
      }
      return;
    }

    // POST /api/mapping-rules/preview — dry-run, never writes a file.
    if (
      request.method === "POST" &&
      requestUrl.pathname === "/api/mapping-rules/preview"
    ) {
      let body;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        sendJson(response, 400, { error: error.message || "请求体不是合法 JSON" });
        return;
      }
      if (!body || typeof body !== "object") {
        sendJson(response, 400, { error: "请求体必须是对象" });
        return;
      }
      const validation = mappingRulesEngine.validateMappingRules(
        body.rules || { version: 1, rules: [] },
      );
      if (!validation.ok) {
        sendJson(response, 400, { error: "规则文档校验失败", diagnostics: validation.diagnostics });
        return;
      }
      const ruleSet = (body.rules.rules || []).map((rule) => ({ ...rule, layer: body.rules.sourceLayer || "local" }));
      const preview = mappingRulesEngine.previewEvent(
        body.event,
        ruleSet,
        body.platform,
      );
      sendJson(response, 200, preview);
      return;
    }

    // POST /api/mapping-rules — write L1 (single writer).
    if (request.method === "POST" && requestUrl.pathname === "/api/mapping-rules") {
      let body;
      try {
        body = await readJsonBody(request);
      } catch (error) {
        sendJson(response, 400, { error: error.message || "请求体不是合法 JSON" });
        return;
      }
      const doc = body?.doc ?? body;
      const result = writeLocalLayer(rulesFile, doc);
      if (!result.ok) {
        sendJson(response, 400, {
          error: result.error,
          diagnostics: result.diagnostics || [],
        });
        return;
      }
      sendJson(response, 200, { ok: true, source: result.source });
      return;
    }

    sendJson(response, 404, { error: "Not found" });
    return;
  }

  // Restart the dashboard in place: spawn a successor that re-binds the SAME
  // port (takeover mode), respond, then hand the port over by exiting. Open
  // SSE clients and the browser tab reconnect to the successor automatically,
  // so the running port is preserved instead of drifting to a new one.
  if (request.method === "POST" && requestUrl.pathname === "/api/restart") {
    restartInPlace(response);
    return;
  }

  if (request.method === "GET") {
    serveStatic(requestUrl.pathname, response);
    return;
  }

  sendJson(response, 404, { error: "Not found" });
}

const server = createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    console.error(`[http] ${error.message}`);
    if (response.headersSent) {
      response.destroy();
      return;
    }
    const invalidRequest = error instanceof URIError || error instanceof TypeError;
    sendJson(response, invalidRequest ? 400 : 500, {
      error: invalidRequest ? "Invalid request URL." : "Request failed.",
    });
  });
});

function handleListening(port) {
  const url = `http://${host}:${port}`;
  dashboardUrl = url;
  boundPort = port;
  listenStartedAtMs = Date.now();
  // Startup cost = process start → the moment this instance accepted the
  // port. It includes reading every trace file, which is the part that
  // actually grows with the data set.
  bootMs = listenStartedAtMs - processStartedAtMs;
  mkdirSync(dirname(pidFile), { recursive: true });
  writeFileSync(
    pidFile,
    `${JSON.stringify({
      pid: process.pid,
      server: serverFile,
      url,
    })}\n`,
    "utf8",
  );
  console.log(`ASTRO: ${url}`);
  console.log(`Trace data root: ${dataRoot}`);
  if (shouldOpenBrowser) {
    openDashboard(createDashboardUrl(url));
  }
}

function listen(port, takeoverRetries = 0) {
  const onListening = () => {
    server.off("error", onError);
    handleListening(port);
  };
  const onError = (error) => {
    if (error.code === "EADDRINUSE") {
      // A restart successor retries the SAME port so a single shared port
      // never drifts to a new one; give the outgoing process a moment to
      // release the socket before re-binding it. Cap the retries so a port
      // held by a foreign process surfaces an error instead of spinning.
      if (restartTakeover) {
        if (takeoverRetries >= 20) {
          throw error;
        }
        setTimeout(() => listen(port, takeoverRetries + 1), 250);
        return;
      }
      if (port < requestedPort + 20) {
        listen(port + 1, 0);
        return;
      }
    }
    throw error;
  };
  server.once("listening", onListening);
  server.once("error", onError);
  server.listen(port, host);
}

listen(requestedPort);

function removePidFile() {
  if (!pidFile || !existsSync(pidFile)) {
    return;
  }
  try {
    const record = JSON.parse(readFileSync(pidFile, "utf8"));
    if (Number(record.pid) === process.pid) {
      rmSync(pidFile, { force: true });
    }
  } catch {
    // A stale or externally managed PID file is handled by the next launch.
  }
}

function shutdown() {
  store.stop();
  interactions.stop();
  for (const response of clients) {
    response.end();
  }
  server.close(() => {
    removePidFile();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
