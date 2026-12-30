import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const projectDir = resolve(import.meta.dirname, "..");

function readJson(path) {
  return JSON.parse(readFileSync(join(projectDir, path), "utf8"));
}

function getHandlers(hooks) {
  return Object.values(hooks).flatMap((groups) =>
    groups.flatMap((group) => group.hooks || []),
  );
}

test("native plugin manifests and marketplaces reference local packages", () => {
  const packageMetadata = readJson("package.json");
  const chatgptManifest = readJson(
    "chatgpt-plugin/.chatgpt-plugin/plugin.json",
  );
  const claudeManifest = readJson(
    "claude-plugin/.claude-plugin/plugin.json",
  );
  const workbuddyManifest = readJson(
    "workbuddy-plugin/.codebuddy-plugin/plugin.json",
  );
  const zcodeManifest = readJson(
    "zcode-plugin/.zcode-plugin/plugin.json",
  );
  const deepseekManifest = readJson("deepseek-plugin/package.json");
  const chatgptMarketplace = readJson(".agents/plugins/marketplace.json");
  const claudeMarketplace = readJson(".claude-plugin/marketplace.json");
  const workbuddyMarketplace = readJson(
    ".codebuddy-plugin/marketplace.json",
  );
  const zcodeMarketplace = readJson("zcode-plugin/marketplace.json");

  assert.equal(chatgptManifest.name, "astro");
  assert.equal(claudeManifest.name, "astro");
  assert.equal(workbuddyManifest.name, "astro");
  assert.equal(zcodeManifest.name, "astro");
  assert.equal(deepseekManifest.name, "dsh-astro-plugin");
  assert.equal(chatgptManifest.version, packageMetadata.version);
  assert.equal(claudeManifest.version, packageMetadata.version);
  assert.equal(workbuddyManifest.version, packageMetadata.version);
  assert.equal(zcodeManifest.version, packageMetadata.version);
  assert.equal(deepseekManifest.version, packageMetadata.version);
  assert.equal(chatgptManifest.hooks, "./hooks/hooks.json");
  assert.equal(claudeManifest.hooks, "./hooks/hooks.json");
  assert.equal(workbuddyManifest.hooks, "./hooks/hooks.json");
  assert.equal(zcodeManifest.hooks, "./hooks/hooks.json");
  assert.equal(chatgptMarketplace.name, "astro-local");
  assert.equal(claudeMarketplace.name, "astro-local");
  assert.equal(workbuddyMarketplace.name, "astro-local");
  assert.equal(zcodeMarketplace.name, "astro-zcode-local");
  assert.equal(chatgptMarketplace.plugins[0].name, "astro");
  assert.equal(claudeMarketplace.plugins[0].name, "astro");
  assert.equal(workbuddyMarketplace.plugins[0].name, "astro");
  assert.equal(zcodeMarketplace.plugins[0].name, "astro");
  assert.equal(
    chatgptMarketplace.plugins[0].source.path,
    "./chatgpt-plugin",
  );
  assert.equal(claudeMarketplace.plugins[0].source, "./claude-plugin");
  assert.equal(
    workbuddyMarketplace.plugins[0].source,
    "./workbuddy-plugin",
  );
  assert.equal(zcodeMarketplace.plugins[0].source, ".");
});

test("DeepSeek plugin declares an installable Harness bundle", () => {
  const manifest = readJson("deepseek-plugin/package.json");
  const patch = readFileSync(
    join(projectDir, "deepseek-plugin", "cordis.patch.yml"),
    "utf8",
  );

  assert.equal(manifest.dsh.bundle.patch, "./cordis.patch.yml");
  assert.match(patch, /name: dsh-astro-plugin/);
});

test("native plugin hooks use portable plugin-root paths", () => {
  const chatgptHooks = readJson("chatgpt-plugin/hooks/hooks.json").hooks;
  const claudeHooks = readJson("claude-plugin/hooks/hooks.json").hooks;
  const workbuddyHooks = readJson("workbuddy-plugin/hooks/hooks.json").hooks;
  const chatgptHandlers = getHandlers(chatgptHooks);
  const claudeHandlers = getHandlers(claudeHooks);

  assert.deepEqual(
    Object.keys(chatgptHooks),
    [
      "SessionStart",
      "SessionEnd",
      "UserPromptSubmit",
      "PreToolUse",
      "PostToolUse",
      "PermissionRequest",
      "PreCompact",
      "PostCompact",
      "SubagentStart",
      "SubagentStop",
      "Stop",
      "Interrupt",
    ],
  );
  assert.ok(
    chatgptHandlers.every(
      (handler) =>
        handler.command.includes("${PLUGIN_ROOT}") &&
        handler.command.includes("--source=chatgpt") &&
        handler.command.includes("--quiet"),
    ),
  );
  assert.ok(
    claudeHandlers.every(
      (handler) =>
        handler.command.includes("${CLAUDE_PLUGIN_ROOT}") &&
        handler.command.includes("--source=claude") &&
        !handler.command.includes("--quiet"),
    ),
  );
  assert.ok(workbuddyHooks.StopFailure);
  assert.ok(workbuddyHooks.PermissionRequest);
  assert.ok(workbuddyHooks.Elicitation);
  for (const [eventName, groups] of Object.entries(workbuddyHooks)) {
    for (const group of groups) {
      for (const handler of group.hooks) {
        // WorkBuddy validates hook matchers as regular expressions; a "*"
        // matcher is an invalid regular expression that never matches. An
        // omitted matcher matches everything instead.
        assert.equal(group.matcher, undefined);
        // WorkBuddy never pipes its hook payload into the command's stdin,
        // so each command names the event explicitly via --event.
        assert.ok(
          handler.command.includes("${CODEBUDDY_PLUGIN_ROOT}") &&
            handler.command.includes("--source=workbuddy") &&
            handler.command.includes(`--event=${eventName}`) &&
            !handler.command.includes("--quiet"),
        );
      }
    }
  }
});

test("exception hooks are registered only where the capture contract claims", () => {
  const claudeHooks = readJson("claude-plugin/hooks/hooks.json").hooks;
  const chatgptHooks = readJson("chatgpt-plugin/hooks/hooks.json").hooks;
  const workbuddyHooks = readJson("workbuddy-plugin/hooks/hooks.json").hooks;
  const zcodeHooks = readJson("zcode-plugin/hooks/hooks.json").hooks;

  // Claude Code exposes tool-, turn- and rejection-level failure hooks. It
  // has no interrupt hook: a cancelled turn only surfaces as Stop or
  // StopFailure.
  assert.ok(claudeHooks.PostToolUseFailure);
  assert.ok(claudeHooks.StopFailure);
  assert.ok(claudeHooks.PermissionDenied);
  assert.equal(claudeHooks.Interrupt, undefined);

  // StopFailure matches on error type, so the packaged plugin omits the
  // matcher instead of relying on "*" being a valid error-type pattern.
  assert.equal(claudeHooks.StopFailure[0].matcher, undefined);

  // ChatGPT folds tool and turn failures into PostToolUse / Stop with
  // status=failed, and exposes an explicit Interrupt hook instead.
  assert.equal(chatgptHooks.PostToolUseFailure, undefined);
  assert.equal(chatgptHooks.StopFailure, undefined);
  assert.ok(chatgptHooks.Interrupt);

  // WorkBuddy reports the rejection decision as its own hook.
  assert.ok(workbuddyHooks.PostToolUseFailure);
  assert.ok(workbuddyHooks.StopFailure);
  assert.ok(workbuddyHooks.PermissionDenied);
  assert.equal(workbuddyHooks.Interrupt, undefined);

  // ZCode fires exactly seven hooks; PostToolUseFailure is the only
  // exception hook among them.
  assert.ok(zcodeHooks.PostToolUseFailure);
  assert.equal(zcodeHooks.StopFailure, undefined);
  assert.equal(zcodeHooks.Interrupt, undefined);
});

test("ZCode plugin registers only the events ZCode supports", () => {
  const hooks = readJson("zcode-plugin/hooks/hooks.json").hooks;
  const zcode = readJson("zcode-plugin/.zcode-plugin/plugin.json");

  // ZCode fires exactly seven hook events; anything else never triggers.
  assert.deepEqual(Object.keys(hooks).sort(), [
    "PermissionRequest",
    "PostToolUse",
    "PostToolUseFailure",
    "PreToolUse",
    "SessionStart",
    "Stop",
    "UserPromptSubmit",
  ]);
  const handlers = getHandlers(hooks);
  assert.equal(handlers.length, 7);
  for (const groups of Object.values(hooks)) {
    for (const group of groups) {
      // A "*" matcher is an invalid regular expression in ZCode and never
      // matches; an omitted matcher matches everything instead.
      assert.equal(group.matcher, undefined);
    }
  }
  assert.ok(
    handlers.every(
      (handler) =>
        handler.command.includes("${CLAUDE_PLUGIN_ROOT}") &&
        handler.command.includes("zcode-adapter.cjs") &&
        handler.command.includes("--source=zcode") &&
        // ZCode validates hook stdout against a strict JSON schema, so the
        // adapter must not print hook control output.
        handler.command.includes("--quiet"),
    ),
  );
  assert.equal(zcode.hooks, "./hooks/hooks.json");
});

test("native plugin recorders stay synchronized with the shared runtime", () => {
  for (const directory of [
    "chatgpt-plugin",
    "claude-plugin",
    "workbuddy-plugin",
    "zcode-plugin",
    "deepseek-plugin",
  ]) {
    for (const file of [
      "runtime-config.cjs",
      "storage-paths.cjs",
      "trace-recorder.cjs",
      "interaction-contract.mjs",
    ]) {
      assert.equal(
        readFileSync(join(projectDir, directory, "plugin", file), "utf8"),
        readFileSync(join(projectDir, "plugin", file), "utf8"),
      );
    }
    assert.equal(
      readFileSync(
        join(projectDir, directory, "config.example.yaml"),
        "utf8",
      ),
      readFileSync(join(projectDir, "config.example.yaml"), "utf8"),
    );
    assert.equal(
      readFileSync(join(projectDir, directory, ".env.example"), "utf8"),
      readFileSync(join(projectDir, ".env.example"), "utf8"),
    );
    assert.equal(
      existsSync(
        join(projectDir, directory, "plugin", "vendor", "yaml", "dist"),
      ),
      true,
    );
    assert.equal(
      existsSync(
        join(projectDir, directory, "plugin", "vendor", "dotenv", "lib"),
      ),
      true,
    );
  }
  // ZCode's adapter carries its own recovery modules; they must stay copies
  // of the shared sources, not hand-synced drift.
  for (const file of ["zcode-adapter.cjs", "zcode-rollout.cjs"]) {
    assert.equal(
      readFileSync(join(projectDir, "zcode-plugin", "plugin", file), "utf8"),
      readFileSync(join(projectDir, "plugin", file), "utf8"),
    );
  }
});

test("ChatGPT quiet mode records without emitting hook control output", () => {
  const astroHome = mkdtempSync(join(tmpdir(), "astro-plugin-"));
  const result = spawnSync(
    process.execPath,
    [
      join(projectDir, "chatgpt-plugin", "plugin", "trace-recorder.cjs"),
      "--source=chatgpt",
      "--quiet",
    ],
    {
      encoding: "utf8",
      env: { ...process.env, ASTRO_HOME: astroHome },
      input: JSON.stringify({
        session_id: "native-plugin-session",
        hook_event_name: "PreToolUse",
        tool_name: "Bash",
        tool_input: { command: "pwd" },
        cwd: projectDir,
      }),
    },
  );

  assert.equal(result.status, 0);
  assert.equal(result.stdout, "");
  const traceRoot = join(astroHome, "chatgpt");
  const traceFile = readdirSync(traceRoot, {
    recursive: true,
  })
    .map((entry) => join(traceRoot, entry))
    .find((entry) => entry.endsWith("events.jsonl"));
  const trace = readFileSync(
    traceFile,
    "utf8",
  ).trim();
  assert.equal(JSON.parse(trace).sessionId, "native-plugin-session");
  rmSync(astroHome, { recursive: true, force: true });
});

test("WorkBuddy plugin records CodeBuddy hook input under its own source", () => {
  const astroHome = mkdtempSync(join(tmpdir(), "astro-workbuddy-plugin-"));
  const result = spawnSync(
    process.execPath,
    [
      join(
        projectDir,
        "workbuddy-plugin",
        "plugin",
        "trace-recorder.cjs",
      ),
      "--source=workbuddy",
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        ASTRO_AUTO_OPEN: "0",
        ASTRO_HOME: astroHome,
      },
      input: JSON.stringify({
        session_id: "workbuddy-plugin-session",
        hook_event_name: "PermissionRequest",
        tool_name: "Bash",
        cwd: projectDir,
      }),
    },
  );

  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), { continue: true });
  const traceRoot = join(astroHome, "workbuddy");
  const traceFile = readdirSync(traceRoot, {
    recursive: true,
  })
    .map((entry) => join(traceRoot, entry))
    .find((entry) => entry.endsWith("events.jsonl"));
  const event = JSON.parse(readFileSync(traceFile, "utf8").trim());
  assert.equal(event.source, "workbuddy");
  assert.equal(event.eventName, "PermissionRequest");
  rmSync(astroHome, { recursive: true, force: true });
});
