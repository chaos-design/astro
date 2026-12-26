const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const {
  appendTraceEvent,
  createDashboardUrl,
  createTraceEvent,
  createWorkspaceId,
  launchDashboardForEvents,
  markPreviewOpened,
  readPreviewState,
  redactValue,
  resolveAstroHome,
  resolveTraceFile,
} = require("../plugin/hook-recorder.cjs");
const { formatSessionPath } = require("../plugin/storage-paths.cjs");

/**
 * Seed the "preview page was opened before" state. The launch flow reads it
 * from ASTRO_HOME; fixtures that exercise the quiet "already running" path
 * need it so the flow does not open a browser tab for a page the user has
 * already seen.
 */
function writePreviewState(astroHome, overrides = {}) {
  fs.writeFileSync(
    path.join(astroHome, "preview-state.json"),
    `${JSON.stringify({
      openedAt: "2026-11-01T08:00:00.000Z",
      lastOpenedAt: "2026-11-01T08:00:00.000Z",
      openCount: 1,
      ...overrides,
    })}\n`,
    "utf8",
  );
}

test("redacts sensitive keys and inline credentials", () => {
  const result = redactValue({
    apiKey: "secret-value",
    headers: { Authorization: "Bearer super-secret-token" },
    command: "curl -H 'Authorization: Bearer abcdefghijklmnop'",
  });

  assert.equal(result.apiKey, "[redacted]");
  assert.equal(result.headers.Authorization, "[redacted]");
  assert.match(result.command, /Bearer \[redacted\]/);
  assert.doesNotMatch(JSON.stringify(result), /super-secret|abcdefghijklmnop/);
});

test("normalizes hook input into a trace event", () => {
  const event = createTraceEvent(
    {
      session_id: "session-1",
      hook_event_name: "PreToolUse",
      tool_use_id: "tool-1",
      tool_name: "RunCommand",
      cwd: "/tmp/project",
    },
    {
      source: "claude",
      capturedAt: "2026-09-07T08:00:00.000Z",
    },
  );

  assert.equal(event.schemaVersion, 2);
  assert.equal(event.source, "claude");
  assert.equal(event.sessionId, "session-1");
  assert.equal(event.eventName, "PreToolUse");
  assert.equal(event.toolName, "RunCommand");
  assert.equal(event.capturedAt, "2026-09-07T08:00:00.000Z");
  assert.match(event.locator, /^trace:\/\/claude\/session-1\//);
});

test("preserves retryable StopFailure events for waiting-state detection", () => {
  const event = createTraceEvent(
    {
      session_id: "session-rate-limit",
      hook_event_name: "stop_failure",
      reason: "rate_limit",
      error: "Too many requests; retry_after=3",
      cwd: "/tmp/project",
    },
    {
      source: "Claude Code",
      capturedAt: "2026-09-07T08:00:00.000Z",
    },
  );

  assert.equal(event.eventName, "StopFailure");
  assert.equal(event.nativeEventName, "stop_failure");
  assert.equal(event.status, "failed");
});

test("infers exception status from the canonical event name without a payload", () => {
  const hookEnvironment = {
    CODEBUDDY_SESSION_ID: "wb-exception-session",
    CODEBUDDY_PROJECT_DIR: "/tmp/wb-project",
  };
  const createWorkBuddyEvent = (eventName, payload = {}) =>
    createTraceEvent(
      payload,
      {
        source: "workbuddy",
        eventName,
        capturedAt: "2026-09-07T08:00:00.000Z",
      },
      undefined,
      hookEnvironment,
    );

  const stopFailure = createWorkBuddyEvent("StopFailure");
  assert.equal(stopFailure.eventName, "StopFailure");
  assert.equal(stopFailure.status, "failed");

  const toolFailure = createWorkBuddyEvent("PostToolUseFailure");
  assert.equal(toolFailure.status, "failed");

  const interrupt = createWorkBuddyEvent("Interrupt");
  assert.equal(interrupt.status, "interrupted");

  // Non-exception hooks keep an empty status so the read model decides.
  assert.equal(createWorkBuddyEvent("Stop").status, null);
  assert.equal(createWorkBuddyEvent("PostToolUse").status, null);
});

test("keeps an explicit payload status instead of the inferred one", () => {
  const event = createTraceEvent(
    {
      session_id: "session-explicit-status",
      hook_event_name: "StopFailure",
      status: "rate_limited",
    },
    {
      source: "claude",
      capturedAt: "2026-09-07T08:00:00.000Z",
    },
  );

  assert.equal(event.eventName, "StopFailure");
  assert.equal(event.status, "rate_limited");
});

test("folds a ChatGPT turn.failed record into Stop with a failed status", () => {
  const event = createTraceEvent(
    {
      type: "turn.failed",
      thread_id: "chatgpt-thread",
      payload: { type: "turn.failed", error: "upstream failure" },
    },
    {
      source: "chatgpt",
      capturedAt: "2026-09-07T08:00:00.000Z",
    },
  );

  assert.equal(event.eventName, "Stop");
  assert.equal(event.status, "failed");
});

test("normalizes CodeBuddy input to the WorkBuddy source", () => {
  const event = createTraceEvent(
    {
      session_id: "workbuddy-session",
      hook_event_name: "UserPromptSubmit",
      prompt: "Inspect this workspace",
      cwd: "/tmp/project",
    },
    {
      source: "CodeBuddy Code",
      capturedAt: "2026-09-07T08:00:00.000Z",
    },
  );

  assert.equal(event.source, "workbuddy");
  assert.equal(event.eventName, "UserPromptSubmit");
});

test("falls back to WorkBuddy hook environment context for empty payloads", () => {
  const environment = {
    CODEBUDDY_SESSION_ID: "wb-env-session",
    CODEBUDDY_PROJECT_DIR: "/tmp/wb-project",
  };
  const event = createTraceEvent(
    {},
    {
      source: "workbuddy",
      eventName: "SessionStart",
      capturedAt: "2026-09-07T08:00:00.000Z",
    },
    undefined,
    environment,
  );

  assert.equal(event.eventName, "SessionStart");
  assert.equal(event.sessionId, "wb-env-session");
  assert.equal(event.workspaceId, createWorkspaceId("/tmp/wb-project"));
  assert.equal(event.cwd, "/tmp/wb-project");
});

test("payload session and cwd values win over hook environment context", () => {
  const event = createTraceEvent(
    {
      session_id: "payload-session",
      cwd: "/tmp/payload-project",
    },
    { source: "workbuddy", eventName: "Stop" },
    undefined,
    {
      CODEBUDDY_SESSION_ID: "env-session",
      CODEBUDDY_PROJECT_DIR: "/tmp/env-project",
    },
  );

  assert.equal(event.sessionId, "payload-session");
  assert.equal(event.cwd, "/tmp/payload-project");
});

test("appends one valid JSONL event to the configured directory", () => {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), "trae-trace-"));
  const environment = {
    TRAE_PROJECT_DIR: projectDir,
    TRAE_TRACE_DIR: "capture",
  };
  const payload = {
    session_id: "session-2",
    hook_event_name: "Stop",
    last_assistant_message: "Done",
  };

  const event = appendTraceEvent(payload, environment);
  const traceFile = resolveTraceFile(payload, environment);
  const lines = fs.readFileSync(traceFile, "utf8").trim().split("\n");

  assert.equal(lines.length, 1);
  assert.deepEqual(JSON.parse(lines[0]), event);
  fs.rmSync(projectDir, { recursive: true, force: true });
});

test("accepts a minimal generic event envelope without nesting payload", () => {
  const event = createTraceEvent(
    {
      id: "browser-event",
      sessionId: "browser-session",
      eventName: "AgentMessage",
      payload: { message: "Done" },
    },
    { source: "browser" },
  );

  assert.deepEqual(event.payload, { message: "Done" });
  assert.equal(event.source, "browser");
  assert.equal(event.sessionId, "browser-session");
});

test("stores each agent under the configured ASTRO data root", () => {
  const astroHome = fs.mkdtempSync(path.join(os.tmpdir(), "astro-home-"));
  const environment = { ASTRO_HOME: astroHome };
  const payload = {
    session_id: "session-3",
    hook_event_name: "SessionStart",
  };

  const event = appendTraceEvent(payload, environment, {
    source: "Claude Code",
    capturedAt: "2026-09-07T08:00:00.000Z",
  });
  const traceFile = resolveTraceFile(event, environment, {
    source: "Claude Code",
  });

  assert.equal(
    traceFile,
    path.join(
      astroHome,
      "claude",
      ...formatSessionPath(
        new Date("2026-09-07T08:00:00.000Z"),
        "session-3",
      ),
      "events.jsonl",
    ),
  );
  assert.equal(fs.existsSync(traceFile), true);
  fs.rmSync(astroHome, { recursive: true, force: true });
});

test("prefers ASTRO_HOME while accepting AOT_HOME as a legacy fallback", () => {
  assert.equal(
    resolveAstroHome({
      ASTRO_HOME: "/tmp/astro-new",
      AOT_HOME: "/tmp/astro-legacy",
    }),
    "/tmp/astro-new",
  );
  assert.equal(
    resolveAstroHome({ AOT_HOME: "/tmp/astro-legacy" }),
    "/tmp/astro-legacy",
  );
  assert.equal(
    resolveAstroHome({ ASTRO_HOME: "~/.astrox" }),
    path.join(os.homedir(), ".astrox"),
  );
});

test("uses the shared user data root for Trae hooks", () => {
  assert.equal(
    resolveAstroHome({
      TRAE_PROJECT_DIR: "/tmp/trae-project",
    }),
    path.join(os.homedir(), ".astrox"),
  );
  assert.equal(
    resolveTraceFile(
      {
        capturedAt: "2026-09-07T08:00:00.000Z",
        cwd: "/tmp/trae-project",
        sessionId: "trae-session",
      },
      { TRAE_PROJECT_DIR: "/tmp/trae-project" },
      { source: "trae" },
    ),
    path.join(
      os.homedir(),
      ".astrox",
      "trae",
      ...formatSessionPath(
        new Date("2026-09-07T08:00:00.000Z"),
        "trae-session",
      ),
      "events.jsonl",
    ),
  );
});

test("keeps later events from the same session in its first time directory", () => {
  const astroHome = fs.mkdtempSync(path.join(os.tmpdir(), "astro-session-"));
  const environment = { ASTRO_HOME: astroHome };
  const first = appendTraceEvent(
    {
      session_id: "long-session",
      hook_event_name: "SessionStart",
      timestamp: "2026-09-07T08:59:59.000Z",
    },
    environment,
    { source: "trae" },
  );
  const second = appendTraceEvent(
    {
      session_id: "long-session",
      hook_event_name: "Stop",
      timestamp: "2026-09-08T09:00:01.000Z",
    },
    environment,
    { source: "trae" },
  );

  assert.equal(
    resolveTraceFile(first, environment, { source: "trae" }),
    resolveTraceFile(second, environment, { source: "trae" }),
  );
  assert.equal(
    fs.readFileSync(
      resolveTraceFile(first, environment, { source: "trae" }),
      "utf8",
    ).trim().split("\n").length,
    2,
  );
  fs.rmSync(astroHome, { recursive: true, force: true });
});

test("launches the dashboard once after a submitted prompt", () => {
  const astroHome = fs.mkdtempSync(path.join(os.tmpdir(), "astro-launch-"));
  const environment = {
    ASTRO_HOME: astroHome,
    ASTRO_PORT: "4400",
  };
  let spawnCount = 0;
  let spawnOptions;
  const dependencies = {
    dashboardFile: "/tmp/astro/server/server.mjs",
    isProcessRunning: () => false,
    probeDashboardPort: () => ({ state: "free" }),
    spawn: (_command, _arguments, options) => {
      spawnCount += 1;
      spawnOptions = options;
      return { pid: 43210, unref() {} };
    },
  };

  assert.equal(
    launchDashboardForEvents(
      [{
        eventName: "UserPromptSubmit",
        source: "trae",
        sessionId: "session-live",
      }],
      environment,
      dependencies,
    ),
    true,
  );
  assert.equal(spawnCount, 1);
  assert.equal(spawnOptions.env.ASTRO_OPEN_BROWSER, "1");
  assert.equal(spawnOptions.env.ASTRO_OPEN_SOURCE, "trae");
  assert.equal(spawnOptions.env.ASTRO_OPEN_SESSION, "session-live");
  assert.equal(
    JSON.parse(
      fs.readFileSync(path.join(astroHome, "dashboard-4400.pid"), "utf8"),
    ).pid,
    43210,
  );
  assert.equal(
    launchDashboardForEvents(
      [{
        eventName: "UserPromptSubmit",
        source: "trae",
        sessionId: "session-live",
      }],
      environment,
      {
        ...dependencies,
        isProcessRunning: (pid) => pid === 43210,
        onAlreadyRunning: (message) => assert.match(message, /already starting/),
      },
    ),
    false,
  );
  assert.equal(spawnCount, 1);
  fs.rmSync(astroHome, { recursive: true, force: true });
});

test("only reopens an installed dashboard when explicitly requested", () => {
  const astroHome = fs.mkdtempSync(path.join(os.tmpdir(), "astro-reopen-"));
  const dashboardFile = "/tmp/astro/server/server.mjs";
  const pidFile = path.join(astroHome, "dashboard-4400.pid");
  fs.writeFileSync(
    pidFile,
    `${JSON.stringify({
      pid: 43210,
      server: dashboardFile,
      url: "http://127.0.0.1:4402",
    })}\n`,
    "utf8",
  );
  let openedUrl = "";

  assert.equal(
    launchDashboardForEvents(
      [{
        eventName: "SessionStart",
        source: "trae",
        sessionId: "session-current",
      }],
      { ASTRO_HOME: astroHome, ASTRO_PORT: "4400" },
      {
        dashboardFile,
        isProcessRunning: () => true,
        reopenExisting: true,
        openDashboard: (url) => {
          openedUrl = url;
          return true;
        },
      },
    ),
    true,
  );
  assert.equal(
    openedUrl,
    createDashboardUrl("http://127.0.0.1:4402", {
      source: "trae",
      sessionId: "session-current",
    }),
  );
  fs.rmSync(astroHome, { recursive: true, force: true });
});

test("notifies instead of opening tabs for repeated prompts and new sessions", (t) => {
  const astroHome = fs.mkdtempSync(path.join(os.tmpdir(), "astro-reuse-"));
  t.after(() => fs.rmSync(astroHome, { recursive: true, force: true }));
  const dashboardFile = "/tmp/astro/server/server.mjs";
  const pidFile = path.join(astroHome, "dashboard-4400.pid");
  const record = JSON.stringify({
    pid: 43210,
    server: dashboardFile,
    url: "http://127.0.0.1:4402",
  });
  fs.writeFileSync(pidFile, record);
  writePreviewState(astroHome);

  for (const sessionId of ["session-first", "session-next"]) {
    for (const eventName of ["SessionStart", "UserPromptSubmit"]) {
      let notice = "";
      const event = { eventName, sessionId, source: "trae" };
      const launched = launchDashboardForEvents(
        [event],
        { ASTRO_HOME: astroHome, ASTRO_PORT: "4400" },
        {
          dashboardFile,
          isProcessRunning: (pid) => pid === 43210,
          openDashboard: () => assert.fail("must not open another tab"),
          spawn: () => assert.fail("must not start another server"),
          onAlreadyRunning: (message) => { notice = message; },
        },
      );
      assert.equal(launched, false);
      assert.ok(notice.includes(createDashboardUrl("http://127.0.0.1:4402", event)));
      assert.match(notice, /Switch to the existing dashboard tab or refresh/);
      assert.equal(fs.readFileSync(pidFile, "utf8"), record);
    }
  }
});

test("disabled auto-open does not launch, reopen, or notify", () => {
  assert.equal(launchDashboardForEvents(
    [{ eventName: "SessionStart" }],
    { ASTRO_AUTO_OPEN: "0" },
    {
      dashboardFile: "/tmp/astro/server/server.mjs",
      spawn: () => assert.fail("must not launch"),
      openDashboard: () => assert.fail("must not open"),
      onAlreadyRunning: () => assert.fail("must not notify"),
    },
  ), false);
});

test("hook output reports the reused page and preserves quiet-mode stdout", (t) => {
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), "astro-hook-output-"));
  t.after(() => fs.rmSync(runtime, { recursive: true, force: true }));
  for (const directory of ["plugin", "server", "dist"]) {
    fs.mkdirSync(path.join(runtime, directory));
  }
  for (const file of [
    "runtime-config.cjs",
    "trace-recorder.cjs",
    "transcript-enrich.cjs",
    "storage-paths.cjs",
  ]) {
    fs.copyFileSync(
      path.join(__dirname, "..", "plugin", file),
      path.join(runtime, "plugin", file),
    );
  }
  for (const file of ["config.example.yaml", ".env.example"]) {
    fs.copyFileSync(
      path.join(__dirname, "..", file),
      path.join(runtime, file),
    );
  }
  fs.cpSync(
    path.join(__dirname, "..", "chatgpt-plugin", "plugin", "vendor"),
    path.join(runtime, "plugin", "vendor"),
    { recursive: true },
  );
  const dashboardFile = path.join(runtime, "server", "server.mjs");
  fs.writeFileSync(dashboardFile, "");
  fs.writeFileSync(path.join(runtime, "dist", "index.html"), "");
  fs.writeFileSync(path.join(runtime, "dashboard-4400.pid"), JSON.stringify({
    pid: process.pid,
    server: dashboardFile,
    url: "http://127.0.0.1:4402",
  }));
  writePreviewState(runtime);

  for (const quiet of [false, true]) {
    const result = spawnSync(
      process.execPath,
      [
        path.join(runtime, "plugin", "trace-recorder.cjs"),
        "--source=trae",
        ...(quiet ? ["--quiet"] : []),
      ],
      {
        encoding: "utf8",
        env: { ...process.env, ASTRO_HOME: runtime, ASTRO_PORT: "4400", ASTRO_AUTO_OPEN: "1" },
        input: JSON.stringify({ hook_event_name: "SessionStart", session_id: "output-session" }),
        timeout: 5_000,
      },
    );
    assert.equal(result.status, 0);
    if (quiet) {
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /ASTRO is already running/);
    } else {
      const output = JSON.parse(result.stdout);
      assert.equal(output.continue, true);
      assert.match(output.systemMessage, /ASTRO is already running/);
      assert.match(output.systemMessage, /session=output-session/);
      assert.equal(result.stderr, "");
    }
  }
});

test("reuses a compatible dashboard from another ASTRO installation", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "astro-compatible-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const createRuntime = (name) => {
    const runtime = path.join(root, name);
    for (const directory of ["dist", "plugin", "server"]) {
      fs.mkdirSync(path.join(runtime, directory), { recursive: true });
    }
    fs.writeFileSync(path.join(runtime, "dist", "index.html"), "");
    fs.writeFileSync(
      path.join(runtime, "plugin", "trace-recorder.cjs"),
      "",
    );
    const dashboardFile = path.join(runtime, "server", "server.mjs");
    fs.writeFileSync(dashboardFile, "");
    return dashboardFile;
  };
  const existingDashboard = createRuntime("native-plugin");
  const requestedDashboard = createRuntime("shared-runtime");
  const astroHome = path.join(root, "data");
  fs.mkdirSync(astroHome);
  fs.writeFileSync(
    path.join(astroHome, "dashboard-4401.pid"),
    `${JSON.stringify({
      pid: 12345,
      server: existingDashboard,
      url: "http://127.0.0.1:4401",
    })}\n`,
  );
  writePreviewState(astroHome);
  let notice = "";

  assert.equal(
    launchDashboardForEvents(
      [{ eventName: "SessionStart", source: "chatgpt" }],
      { ASTRO_HOME: astroHome, ASTRO_PORT: "4401" },
      {
        dashboardFile: requestedDashboard,
        isProcessRunning: (pid) => pid === 12345,
        spawn: () => assert.fail("must not start another ASTRO server"),
        onAlreadyRunning: (message) => {
          notice = message;
        },
      },
    ),
    false,
  );
  assert.match(notice, /ASTRO is already running/);
});

test("restarts the dashboard when a stale pid belongs to another server", () => {
  const astroHome = fs.mkdtempSync(path.join(os.tmpdir(), "astro-stale-"));
  const pidFile = path.join(astroHome, "dashboard-4401.pid");
  fs.writeFileSync(
    pidFile,
    `${JSON.stringify({
      pid: 12345,
      server: "/tmp/old-astro/server/server.mjs",
    })}\n`,
    "utf8",
  );
  let spawnCount = 0;
  const dependencies = {
    dashboardFile: "/tmp/new-astro/server/server.mjs",
    isProcessRunning: (pid) => pid === 12345,
    probeDashboardPort: () => ({ state: "free" }),
    spawn: () => {
      spawnCount += 1;
      return { pid: 54321, unref() {} };
    },
  };

  assert.equal(
    launchDashboardForEvents(
      [{ eventName: "UserPromptSubmit" }],
      { ASTRO_HOME: astroHome, ASTRO_PORT: "4401" },
      dependencies,
    ),
    true,
  );

  const updatedPid = JSON.parse(fs.readFileSync(pidFile, "utf8"));
  assert.equal(spawnCount, 1);
  assert.equal(updatedPid.pid, 54321);
  assert.equal(updatedPid.server, dependencies.dashboardFile);
  fs.rmSync(astroHome, { recursive: true, force: true });
});

test("skips launching when an ASTRO instance already owns the port", (t) => {
  const astroHome = fs.mkdtempSync(path.join(os.tmpdir(), "astro-port-"));
  t.after(() => fs.rmSync(astroHome, { recursive: true, force: true }));
  const pidFile = path.join(astroHome, "dashboard-4400.pid");
  writePreviewState(astroHome);
  let notice = "";

  assert.equal(
    launchDashboardForEvents(
      [{
        eventName: "UserPromptSubmit",
        source: "trae",
        sessionId: "session-port",
      }],
      { ASTRO_HOME: astroHome, ASTRO_PORT: "4400" },
      {
        dashboardFile: "/tmp/astro/server/server.mjs",
        probeDashboardPort: () => ({
          state: "astro",
          pid: 999,
          url: "http://127.0.0.1:4400",
        }),
        spawn: () => assert.fail("must not start another server"),
        onAlreadyRunning: (message) => {
          notice = message;
        },
      },
    ),
    false,
  );
  assert.match(notice, /ASTRO is already running/);
  assert.match(notice, /session=session-port/);
  // The stale pid record is refreshed from the health probe payload.
  assert.deepEqual(JSON.parse(fs.readFileSync(pidFile, "utf8")), {
    pid: 999,
    server: "",
    url: "http://127.0.0.1:4400",
  });
});

test("skips launching when an unknown process occupies the port", (t) => {
  const astroHome = fs.mkdtempSync(path.join(os.tmpdir(), "astro-port-"));
  t.after(() => fs.rmSync(astroHome, { recursive: true, force: true }));
  let notice = "";

  assert.equal(
    launchDashboardForEvents(
      [{ eventName: "SessionStart", source: "trae" }],
      { ASTRO_HOME: astroHome, ASTRO_PORT: "4400" },
      {
        dashboardFile: "/tmp/astro/server/server.mjs",
        probeDashboardPort: () => ({ state: "occupied" }),
        spawn: () => assert.fail("must not start another server"),
        onAlreadyRunning: (message) => {
          notice = message;
        },
      },
    ),
    false,
  );
  assert.match(notice, /Port 4400 is already in use/);
  assert.equal(
    fs.existsSync(path.join(astroHome, "dashboard-4400.pid")),
    false,
  );
});

test("opens the preview page once while the service runs without a recorded view", (t) => {
  const astroHome = fs.mkdtempSync(path.join(os.tmpdir(), "astro-preview-"));
  t.after(() => fs.rmSync(astroHome, { recursive: true, force: true }));
  const dashboardFile = "/tmp/astro/server/server.mjs";
  fs.writeFileSync(
    path.join(astroHome, "dashboard-4400.pid"),
    `${JSON.stringify({
      pid: 43210,
      server: dashboardFile,
      url: "http://127.0.0.1:4402",
    })}\n`,
    "utf8",
  );
  const openedUrls = [];
  const notices = [];

  const event = {
    eventName: "UserPromptSubmit",
    source: "trae",
    sessionId: "session-preview",
  };
  assert.equal(
    launchDashboardForEvents(
      [event],
      { ASTRO_HOME: astroHome, ASTRO_PORT: "4400" },
      {
        dashboardFile,
        isProcessRunning: (pid) => pid === 43210,
        openDashboard: (url) => {
          openedUrls.push(url);
          return true;
        },
        onNotice: (message) => notices.push(message),
      },
    ),
    true,
  );
  assert.deepEqual(openedUrls, [
    createDashboardUrl("http://127.0.0.1:4402", event),
  ]);
  assert.match(notices[0], /preview page had not been opened yet/);
  assert.match(notices[0], /session=session-preview/);

  // The service persists the state as soon as a page attaches to the stream;
  // the next message therefore finds it "opened" and stays quiet.
  writePreviewState(astroHome);
  const quietNotices = [];
  assert.equal(
    launchDashboardForEvents(
      [event],
      { ASTRO_HOME: astroHome, ASTRO_PORT: "4400" },
      {
        dashboardFile,
        isProcessRunning: (pid) => pid === 43210,
        openDashboard: () => assert.fail("must not open another tab"),
        onNotice: (message) => quietNotices.push(message),
      },
    ),
    false,
  );
  assert.match(quietNotices[0], /ASTRO is already running/);
});

test("reports the URL when the automatic preview open fails", (t) => {
  const astroHome = fs.mkdtempSync(path.join(os.tmpdir(), "astro-preview-"));
  t.after(() => fs.rmSync(astroHome, { recursive: true, force: true }));
  const dashboardFile = "/tmp/astro/server/server.mjs";
  fs.writeFileSync(
    path.join(astroHome, "dashboard-4400.pid"),
    `${JSON.stringify({
      pid: 43210,
      server: dashboardFile,
      url: "http://127.0.0.1:4402",
    })}\n`,
    "utf8",
  );
  const notices = [];
  const event = { eventName: "SessionStart", source: "claude" };

  assert.equal(
    launchDashboardForEvents(
      [event],
      { ASTRO_HOME: astroHome, ASTRO_PORT: "4400" },
      {
        dashboardFile,
        isProcessRunning: (pid) => pid === 43210,
        openDashboard: () => false,
        onNotice: (message) => notices.push(message),
      },
    ),
    false,
  );
  assert.match(notices[0], /could not be opened automatically/);
  assert.match(notices[0], /Visit http:\/\/127\.0\.0\.1:4402/);
});

test("starts the service headless when the preview page was opened before", (t) => {
  const astroHome = fs.mkdtempSync(path.join(os.tmpdir(), "astro-headless-"));
  t.after(() => fs.rmSync(astroHome, { recursive: true, force: true }));
  writePreviewState(astroHome);
  let spawnOptions;
  const notices = [];

  assert.equal(
    launchDashboardForEvents(
      [{
        eventName: "UserPromptSubmit",
        source: "trae",
        sessionId: "session-headless",
      }],
      { ASTRO_HOME: astroHome, ASTRO_PORT: "4400" },
      {
        dashboardFile: "/tmp/astro/server/server.mjs",
        isProcessRunning: () => false,
        probeDashboardPort: () => ({ state: "free" }),
        spawn: (_command, _arguments, options) => {
          spawnOptions = options;
          return { pid: 43211, unref() {} };
        },
        onNotice: (message) => notices.push(message),
      },
    ),
    true,
  );
  assert.equal(spawnOptions.env.ASTRO_OPEN_BROWSER, "0");
  assert.match(notices[0], /started in the background/);
  assert.match(notices[0], /no new browser tab/);
});

test("preview state round-trips and tolerates a corrupt file", (t) => {
  const astroHome = fs.mkdtempSync(path.join(os.tmpdir(), "astro-state-"));
  t.after(() => fs.rmSync(astroHome, { recursive: true, force: true }));

  assert.deepEqual(readPreviewState(astroHome), {
    opened: false,
    openedAt: null,
    lastOpenedAt: null,
    openCount: 0,
  });

  const first = markPreviewOpened(astroHome);
  assert.equal(first.persisted, true);
  assert.equal(first.openCount, 1);
  const second = markPreviewOpened(astroHome);
  assert.equal(second.openCount, 2);
  assert.equal(second.openedAt, first.openedAt);

  const stored = JSON.parse(
    fs.readFileSync(path.join(astroHome, "preview-state.json"), "utf8"),
  );
  assert.equal(stored.openedAt, first.openedAt);
  assert.equal(stored.openCount, 2);

  fs.writeFileSync(
    path.join(astroHome, "preview-state.json"),
    "{not json",
    "utf8",
  );
  assert.deepEqual(readPreviewState(astroHome), {
    opened: false,
    openedAt: null,
    lastOpenedAt: null,
    openCount: 0,
  });
});

test("reopens the dashboard found by the port probe when requested", (t) => {
  const astroHome = fs.mkdtempSync(path.join(os.tmpdir(), "astro-port-"));
  t.after(() => fs.rmSync(astroHome, { recursive: true, force: true }));
  let openedUrl = "";

  assert.equal(
    launchDashboardForEvents(
      [{
        eventName: "UserPromptSubmit",
        source: "trae",
        sessionId: "session-reopen",
      }],
      { ASTRO_HOME: astroHome, ASTRO_PORT: "4400" },
      {
        dashboardFile: "/tmp/astro/server/server.mjs",
        reopenExisting: true,
        probeDashboardPort: () => ({
          state: "astro",
          pid: 999,
          url: "http://127.0.0.1:4400",
        }),
        openDashboard: (url) => {
          openedUrl = url;
          return true;
        },
        spawn: () => assert.fail("must not start another server"),
      },
    ),
    true,
  );
  assert.equal(
    openedUrl,
    createDashboardUrl("http://127.0.0.1:4400", {
      source: "trae",
      sessionId: "session-reopen",
    }),
  );
});

test("records WorkBuddy hooks that carry no stdin payload", () => {
  const astroHome = fs.mkdtempSync(path.join(os.tmpdir(), "astro-workbuddy-cli-"));
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), "astro-workbuddy-cwd-"));
  const result = spawnSync(
    process.execPath,
    [
      path.join(__dirname, "..", "plugin", "trace-recorder.cjs"),
      "--source=workbuddy",
      "--event=PermissionRequest",
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        ASTRO_HOME: astroHome,
        ASTRO_AUTO_OPEN: "0",
        CODEBUDDY_SESSION_ID: "wb-cli-session",
        CODEBUDDY_PROJECT_DIR: projectDir,
      },
      input: "",
      timeout: 10_000,
    },
  );

  assert.equal(result.status, 0, result.stderr);
  const traceFile = fs
    .readdirSync(path.join(astroHome, "workbuddy"), { recursive: true })
    .map((entry) => path.join(astroHome, "workbuddy", entry))
    .find((entry) => entry.endsWith("events.jsonl"));
  assert.ok(traceFile, "WorkBuddy hook without a stdin payload must record");
  assert.match(traceFile, /wb-cli-session/);
  const event = JSON.parse(fs.readFileSync(traceFile, "utf8").trim());
  assert.equal(event.source, "workbuddy");
  assert.equal(event.eventName, "PermissionRequest");
  assert.equal(event.sessionId, "wb-cli-session");
  assert.equal(event.workspaceId, createWorkspaceId(projectDir));
  fs.rmSync(astroHome, { recursive: true, force: true });
  fs.rmSync(projectDir, { recursive: true, force: true });
});

test("recovered steps inherit the host workspace so a resumed session stays one row", () => {
  const host = createTraceEvent(
    {
      session_id: "resumed-session",
      hook_event_name: "Stop",
      cwd: "/tmp/project-a",
    },
    { source: "zcode", capturedAt: "2026-12-19T08:00:00.000Z" },
  );
  // The transcript was written while the agent worked in another directory.
  const recovered = createTraceEvent(
    {
      id: "transcript:resumed-session:1",
      session_id: "resumed-session",
      eventName: "Reasoning",
      cwd: "/tmp/project-b",
      recoveredFrom: "transcript",
    },
    {
      source: "zcode",
      capturedAt: "2026-12-19T07:59:00.000Z",
      workspaceId: host.workspaceId,
    },
  );
  assert.equal(recovered.sessionId, host.sessionId);
  assert.equal(recovered.workspaceId, host.workspaceId);
  assert.notEqual(createWorkspaceId("/tmp/project-b"), host.workspaceId);
});
