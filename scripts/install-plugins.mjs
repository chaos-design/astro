#!/usr/bin/env node

import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  migrateLegacyAotHome,
  migrateSessionPathLayout,
  migrateTraceData,
} from "./migrate-data.mjs";
import recorder from "../plugin/trace-recorder.cjs";
import runtimeConfig from "../plugin/runtime-config.cjs";
import {
  deepseekPluginPackage,
  hasDeepseekPlugin,
} from "../plugin/client-status.mjs";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const packageDir = resolve(scriptDir, "..");
const require = createRequire(import.meta.url);
const recorderFile = join(packageDir, "plugin", "trace-recorder.cjs");
// The recorder requires this module for transcript recovery; the installed
// runtime is a file-by-file copy (not the whole plugin directory), so a new
// runtime module must be added here or the copy loads without it.
const transcriptEnrichFile = join(
  packageDir,
  "plugin",
  "transcript-enrich.cjs",
);
const runtimeConfigFile = join(packageDir, "plugin", "runtime-config.cjs");
const storagePathsFile = join(packageDir, "plugin", "storage-paths.cjs");
const interactionContractFile = join(packageDir, "plugin", "interaction-contract.mjs");
const deepseekPluginSource = join(packageDir, "deepseek-plugin");
const packageMetadata = JSON.parse(
  readFileSync(join(packageDir, "package.json"), "utf8"),
);
const { launchDashboardForEvents, resolveAstroHome } = recorder;
const {
  formatRuntimeConfigDiagnostic,
  initializeRuntimeConfig,
  loadRuntimeConfig,
} = runtimeConfig;
const runtimeDependencies = ["dotenv", "yaml"];

const eventDefinitions = {
  trae: [
    ["SessionStart"],
    ["UserPromptSubmit"],
    ["PreToolUse", "*"],
    ["PostToolUse", "*"],
    ["PermissionRequest", "*"],
    ["PermissionDenied", "*"],
    ["Elicitation", "*"],
    ["ElicitationResult", "*"],
    ["Stop"],
    ["StopFailure"],
    ["Interrupt"],
    ["SessionEnd"],
    ["Notification", "*"],
  ],
  claude: [
    ["SessionStart"],
    ["UserPromptSubmit"],
    ["PreToolUse", "*"],
    ["PostToolUse", "*"],
    ["PostToolUseFailure", "*"],
    ["PermissionRequest", "*"],
    ["PermissionDenied", "*"],
    ["Notification", "*"],
    ["SubagentStart", "*"],
    ["SubagentStop", "*"],
    ["Elicitation", "*"],
    ["ElicitationResult", "*"],
    ["PreCompact", "*"],
    ["Stop"],
    ["StopFailure"],
    ["SessionEnd"],
  ],
  // WorkBuddy validates hook matchers as regular expressions; a "*" matcher
  // is an invalid regular expression that never matches. An omitted matcher
  // matches every tool instead.
  workbuddy: [
    ["SessionStart"],
    ["UserPromptSubmit"],
    ["PreToolUse"],
    ["PermissionRequest"],
    ["PermissionDenied"],
    ["PostToolUse"],
    ["PostToolUseFailure"],
    ["Notification"],
    ["SubagentStart"],
    ["SubagentStop"],
    ["TaskCreated"],
    ["TaskCompleted"],
    ["Stop"],
    ["StopFailure"],
    ["TeammateIdle"],
    ["InstructionsLoaded"],
    ["ConfigChange"],
    ["CwdChanged"],
    ["WorktreeCreate"],
    ["WorktreeRemove"],
    ["PreCompact"],
    ["PostCompact"],
    ["Elicitation"],
    ["ElicitationResult"],
    ["SessionEnd"],
  ],
  chatgpt: [
    ["SessionStart"],
    ["SessionEnd"],
    ["UserPromptSubmit"],
    ["PreToolUse", ".*"],
    ["PostToolUse", ".*"],
    ["PermissionRequest", ".*"],
    ["PreCompact", ".*"],
    ["PostCompact", ".*"],
    ["SubagentStart", ".*"],
    ["SubagentStop"],
    ["Stop"],
    ["Interrupt"],
  ],
};
const supportedClients = new Set([
  ...Object.keys(eventDefinitions),
  "deepseek",
]);

function shellQuote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function shellPath(value) {
  const absolutePath = resolve(value);
  const relativeHomePath = relative(homedir(), absolutePath);
  const isHomePath =
    relativeHomePath === "" ||
    (!relativeHomePath.startsWith(`..${sep}`) &&
      relativeHomePath !== ".." &&
      !isAbsolute(relativeHomePath));
  if (!isHomePath) {
    return shellQuote(absolutePath);
  }

  const portablePath = relativeHomePath
    ? `~/${relativeHomePath.split(sep).join("/")}`
    : "~";
  return /^[A-Za-z0-9_./~-]+$/.test(portablePath)
    ? portablePath
    : `"$HOME/${relativeHomePath
        .split(sep)
        .join("/")
        .replaceAll("\\", "\\\\")
        .replaceAll('"', '\\"')
        .replaceAll("$", "\\$")
        .replaceAll("`", "\\`")}"`;
}

export function getHookCommand(source, installedRecorderFile, astroHome, eventName) {
  const parts = [
    `ASTRO_HOME=${shellPath(astroHome)}`,
    "node",
    shellPath(installedRecorderFile),
    // The ChatGPT client keeps the pre-rename "codex" wire spelling: the
    // CLI's hook-trust ledger recorded the original commands, and a
    // rewritten command reopens the trust prompt while both spellings
    // normalize to the same source at record time.
    `--source=${source === "chatgpt" ? "codex" : source}`,
  ];
  if (source === "chatgpt") {
    parts.push("--quiet");
  }
  // WorkBuddy runs command hooks without piping its event payload into
  // stdin, so its hook commands name the event explicitly instead. Other
  // clients carry the event in their stdin payload and never need it.
  if (source === "workbuddy" && eventName) {
    parts.push(`--event=${eventName}`);
  }
  return parts.join(" ");
}

function readConfig(configFile) {
  if (!existsSync(configFile)) {
    return { hooks: {} };
  }
  const parsed = JSON.parse(readFileSync(configFile, "utf8"));
  return {
    ...parsed,
    hooks: parsed.hooks || {},
  };
}

// The ChatGPT source keeps the pre-rename "codex" wire spelling in every
// command a trusted install already carries; match both so a refresh never
// leaves the trusted group behind and starts an untrusted duplicate.
function sourceMatchPatterns(source) {
  return source === "chatgpt"
    ? ["--source=chatgpt", "--source=codex"]
    : [`--source=${source}`];
}

function isInstalled(group, source) {
  return group.hooks?.some(
    (hook) =>
      (hook.command?.includes("trace-recorder.cjs") ||
        hook.command?.includes("hook-recorder.cjs")) &&
      sourceMatchPatterns(source).some((pattern) =>
        hook.command.includes(pattern),
      ),
  );
}

function installHookConfig(configFile, source, hookCommand) {
  const config = readConfig(configFile);
  if (source === "trae") {
    config.version ||= 1;
  }

  for (const [name, matcher] of eventDefinitions[source]) {
    const command =
      typeof hookCommand === "function" ? hookCommand(name) : hookCommand;
    const groups = config.hooks[name] || [];
    const installedGroup = groups.find((group) => isInstalled(group, source));
    if (installedGroup) {
      const installedHook = installedGroup.hooks.find(
        (hook) =>
          (hook.command?.includes("trace-recorder.cjs") ||
            hook.command?.includes("hook-recorder.cjs")) &&
          sourceMatchPatterns(source).some((pattern) =>
            hook.command.includes(pattern),
          ),
      );
      installedHook.command = command;
      installedHook.timeout = 5;
    } else {
      const group = {
        hooks: [
          {
            type: "command",
            command,
            timeout: 5,
          },
        ],
      };
      if (matcher) {
        group.matcher = matcher;
      }
      groups.push(group);
      config.hooks[name] = groups;
    }
  }

  mkdirSync(dirname(configFile), { recursive: true });
  writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`, "utf8");
  return configFile;
}

export function getInstalledRuntimePaths(astroHome) {
  const pluginDir = join(astroHome, "plugins", "astro");
  return {
    configFile: join(pluginDir, "config.yaml"),
    dashboardFile: join(pluginDir, "server", "server.mjs"),
    envFile: join(pluginDir, ".env"),
    pluginDir,
    recorderFile: join(pluginDir, "plugin", "trace-recorder.cjs"),
  };
}

function copyRuntimeDependencies(runtimePluginDir) {
  const vendorDir = join(runtimePluginDir, "vendor");
  rmSync(vendorDir, { recursive: true, force: true });
  mkdirSync(vendorDir, { recursive: true });
  for (const dependency of runtimeDependencies) {
    const source = dirname(require.resolve(`${dependency}/package.json`));
    cpSync(source, join(vendorDir, dependency), {
      filter: (candidate) => {
        const name = relative(source, candidate);
        if (!name) {
          return true;
        }
        if (statSync(candidate).isDirectory()) {
          return dependency === "yaml"
            ? name === "dist" || name.startsWith(`dist${sep}`)
            : name === "lib";
        }
        if (name === "package.json" || name === "LICENSE") {
          return true;
        }
        return dependency === "yaml"
          ? name.startsWith(`dist${sep}`) && name.endsWith(".js")
          : name === join("lib", "main.js");
      },
      recursive: true,
    });
  }
}

function installDeepseekPluginRuntime(runtime, astroHome) {
  const destination = join(runtime.pluginDir, "deepseek-plugin");
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(destination, { recursive: true });
  for (const file of [
    "index.js",
    "cordis.patch.yml",
    "package.json",
    "README.md",
  ]) {
    copyFileSync(join(deepseekPluginSource, file), join(destination, file));
  }
  const manifestFile = join(destination, "package.json");
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8"));
  manifest.version = packageMetadata.version;
  writeFileSync(
    manifestFile,
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );
  writeFileSync(
    join(destination, "cordis.patch.yml"),
    `- insert:\n    - id: astro-trace\n      name: dsh-astro-plugin\n      config:\n        astroHome: ${JSON.stringify(astroHome)}\n`,
    "utf8",
  );
  for (const directory of ["plugin", "dist", "server"]) {
    const source = join(packageDir, directory);
    if (existsSync(source)) {
      cpSync(source, join(destination, directory), { recursive: true });
    }
  }
  for (const file of ["config.example.yaml", ".env.example"]) {
    copyFileSync(join(packageDir, file), join(destination, file));
  }
  copyRuntimeDependencies(join(destination, "plugin"));
  return destination;
}

export function installPluginRuntime(astroHome) {
  const runtime = getInstalledRuntimePaths(astroHome);
  const runtimePluginDir = join(runtime.pluginDir, "plugin");
  mkdirSync(runtimePluginDir, { recursive: true });
  initializeRuntimeConfig({
    astroHome,
    environment: { ASTRO_HOME: astroHome },
    pluginDir: runtime.pluginDir,
    templateDir: packageDir,
  });
  copyFileSync(recorderFile, runtime.recorderFile);
  copyFileSync(
    transcriptEnrichFile,
    join(runtimePluginDir, "transcript-enrich.cjs"),
  );
  copyFileSync(runtimeConfigFile, join(runtimePluginDir, "runtime-config.cjs"));
  copyFileSync(storagePathsFile, join(runtimePluginDir, "storage-paths.cjs"));
  copyFileSync(interactionContractFile, join(runtimePluginDir, "interaction-contract.mjs"));
  copyRuntimeDependencies(runtimePluginDir);
  for (const directory of ["dist", "server"]) {
    const source = join(packageDir, directory);
    if (!existsSync(source)) {
      continue;
    }
    const destination = join(runtime.pluginDir, directory);
    rmSync(destination, { recursive: true, force: true });
    cpSync(source, destination, { recursive: true });
  }
  writeFileSync(
    join(runtime.pluginDir, "plugin.json"),
    `${JSON.stringify(
      {
        id: "astro",
        name: "ASTRO",
        fullName: "Agent State Trace & Runtime Observations",
        version: packageMetadata.version,
        config: runtime.configFile,
        entry: runtime.recorderFile,
        environment: runtime.envFile,
        dashboard: existsSync(runtime.dashboardFile)
          ? runtime.dashboardFile
          : null,
        dataRoot: astroHome,
        clients: [...supportedClients],
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  installDeepseekPluginRuntime(runtime, astroHome);
  return runtime;
}

/**
 * Refresh already-installed plugin content in place. Re-copies the runtime
 * recorder, vendor dependencies, dist/server bundles and the DeepSeek plugin
 * into the existing ASTRO_HOME, preserving user hook configs and trace data.
 * Intended for "update plugin content" after pulling a newer build: it does
 * NOT re-create hook integrations or migrate data (that is `installClients`).
 */
export function updateInstalledPlugins({
  astroHome,
  environment = process.env,
  refreshDeepseek = true,
} = {}) {
  const resolvedAstroHome = resolveAstroHome({
    ...environment,
    ASTRO_HOME: astroHome || environment.ASTRO_HOME,
  });
  const runtime = getInstalledRuntimePaths(resolvedAstroHome);
  if (!existsSync(runtime.pluginDir)) {
    throw new Error(
      `No installed ASTRO plugin found under ${runtime.pluginDir}. Run "astro-trace install" first.`,
    );
  }
  const runtimePluginDir = join(runtime.pluginDir, "plugin");
  mkdirSync(runtimePluginDir, { recursive: true });
  initializeRuntimeConfig({
    astroHome: resolvedAstroHome,
    environment: { ASTRO_HOME: resolvedAstroHome },
    pluginDir: runtime.pluginDir,
    templateDir: packageDir,
  });
  copyFileSync(recorderFile, runtime.recorderFile);
  copyFileSync(
    transcriptEnrichFile,
    join(runtimePluginDir, "transcript-enrich.cjs"),
  );
  copyFileSync(runtimeConfigFile, join(runtimePluginDir, "runtime-config.cjs"));
  copyFileSync(storagePathsFile, join(runtimePluginDir, "storage-paths.cjs"));
  copyFileSync(interactionContractFile, join(runtimePluginDir, "interaction-contract.mjs"));
  copyRuntimeDependencies(runtimePluginDir);
  for (const directory of ["dist", "server"]) {
    const source = join(packageDir, directory);
    if (!existsSync(source)) {
      continue;
    }
    const destination = join(runtime.pluginDir, directory);
    rmSync(destination, { recursive: true, force: true });
    cpSync(source, destination, { recursive: true });
  }
  writeFileSync(
    join(runtime.pluginDir, "plugin.json"),
    `${JSON.stringify(
      {
        id: "astro",
        name: "ASTRO",
        fullName: "Agent State Trace & Runtime Observations",
        version: packageMetadata.version,
        config: runtime.configFile,
        entry: runtime.recorderFile,
        environment: runtime.envFile,
        dashboard: existsSync(runtime.dashboardFile)
          ? runtime.dashboardFile
          : null,
        dataRoot: resolvedAstroHome,
        clients: [...supportedClients],
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  if (refreshDeepseek) {
    installDeepseekPluginRuntime(runtime, resolvedAstroHome);
  }
  return runtime;
}

export function resolveHomePath(value, fallback) {
  const selected = value || fallback;
  if (selected === "~") {
    return homedir();
  }
  if (selected.startsWith("~/")) {
    return resolve(homedir(), selected.slice(2));
  }
  return resolve(selected);
}

/**
 * dsh composes its plugin tree only from the bundles declared in the active
 * profile. A zero exit code from `dsh plugin add` is not proof of registration:
 * pnpm can succeed while dsh's reconcile step skips the layer (a missing
 * `dsh.bundle`, a failed platform check, or an unparsable patch), and a
 * launcher from another install can write to a different DSH_HOME. Reporting
 * success in those cases used to look exactly like "plugin installed, but no
 * execution is captured", so verify the profile manifest before returning.
 */
function verifyDeepseekProfileRegistration({
  dshHome,
  profile,
  profileFile,
  pluginDirectory,
  launcher,
  usedFallback,
}) {
  if (hasDeepseekPlugin(dshHome, profile).installed) {
    return;
  }
  const lines = [
    `DeepSeek Harness profile registration did not take effect: ${profileFile} does not list "${deepseekPluginPackage}" in both "dependencies" and "dsh.profile.bundles".`,
    `The bundle was copied to ${pluginDirectory}, but dsh loads only the bundles declared by the active profile, so no session events would be recorded.`,
    `Launcher used: ${launcher}.`,
  ];
  if (usedFallback) {
    lines.push(
      '"dsh" was not on PATH, so the installer fell back to the npm-published launcher. A harness started from a local source checkout is a different build and may use a different DSH_HOME. Point DSH_COMMAND or --deepseek-command at a wrapper that runs that checkout, for example: `exec node --import tsx/esm /path/to/deepseek-harness/apps/cli/src/bin.ts "$@"`.',
    );
  }
  lines.push(
    `Check that --deepseek-profile matches the running profile, then run \`dsh --profile ${profile} --dump-config\` and confirm an \`# == ${deepseekPluginPackage}\` layer with an \`astro-trace\` entry is present. Restart the profile after a successful registration.`,
  );
  throw new Error(lines.join("\n"));
}

export function installDeepseekPlugin({
  runtime,
  profile = "web",
  dshHome,
  command = process.env.DSH_COMMAND || "dsh",
  environment = process.env,
  run = spawnSync,
  cwd = process.cwd(),
}) {
  const pluginDirectory = join(runtime.pluginDir, "deepseek-plugin");
  const resolvedDshHome = resolveHomePath(
    dshHome || environment.DSH_HOME,
    join(homedir(), ".dsh"),
  );
  const pluginArguments = [
    "plugin",
    "--profile",
    profile,
    "add",
    `file:${pluginDirectory}`,
  ];
  const runOptions = {
    cwd,
    encoding: "utf8",
    env: {
      ...environment,
      DSH_HOME: resolvedDshHome,
    },
    stdio: "inherit",
  };
  let invokedCommand = command;
  let usedFallback = false;
  let result = run(invokedCommand, pluginArguments, runOptions);
  if (result.error?.code === "ENOENT" && command === "dsh") {
    usedFallback = true;
    invokedCommand = "npx";
    result = run(
      invokedCommand,
      ["--yes", "@deepseek-ai/dsh", ...pluginArguments],
      runOptions,
    );
  }
  if (result.error?.code === "ENOENT") {
    throw new Error(
      `DeepSeek Harness launcher "${invokedCommand}" was not found. Install @deepseek-ai/dsh or pass --deepseek-command.`,
    );
  }
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `DeepSeek Harness plugin installation failed with exit code ${result.status}.`,
    );
  }
  const profileFile = join(
    resolvedDshHome,
    "profiles",
    profile,
    "package.json",
  );
  verifyDeepseekProfileRegistration({
    dshHome: resolvedDshHome,
    profile,
    profileFile,
    pluginDirectory,
    launcher: usedFallback ? "npx --yes @deepseek-ai/dsh" : invokedCommand,
    usedFallback,
  });
  return profileFile;
}

export function installClients({
  targetDir = process.cwd(),
  clients = ["trae", "claude", "chatgpt"],
  chatgptHome,
  claudeHome,
  workbuddyHome,
  dshHome,
  deepseekProfile = "web",
  deepseekCommand,
  deepseekRun = spawnSync,
  environment = process.env,
  astroHome,
  aotHome,
  scope = "project",
} = {}) {
  const unsupportedClients = clients.filter(
    (client) => !supportedClients.has(client),
  );
  if (unsupportedClients.length) {
    throw new Error(
      `Unsupported ASTRO client(s): ${unsupportedClients.join(", ")}. Supported clients: ${[...supportedClients].join(", ")}.`,
    );
  }
  const target = resolve(targetDir);
  const resolvedAstroHome = resolveAstroHome({
    ...environment,
    ASTRO_HOME:
      astroHome ||
      aotHome ||
      environment.ASTRO_HOME,
  });
  const sharedRuntime = installPluginRuntime(resolvedAstroHome);
  const loadedConfig = loadRuntimeConfig({
    astroHome: resolvedAstroHome,
    environment: {
      ...environment,
      ASTRO_HOME: resolvedAstroHome,
    },
  });
  const effectiveEnvironment = loadedConfig.environment;
  // The ChatGPT client is served by the Codex CLI kernel, whose home is
  // $CODEX_HOME (default ~/.codex); the pre-rename CHATGPT_HOME spelling is
  // kept as a fallback only.
  const resolvedChatGPTHome =
    chatgptHome ||
    effectiveEnvironment.CODEX_HOME ||
    effectiveEnvironment.CHATGPT_HOME ||
    join(homedir(), ".codex");
  const resolvedClaudeHome =
    claudeHome ||
    effectiveEnvironment.CLAUDE_HOME ||
    join(homedir(), ".claude");
  const resolvedWorkbuddyHome =
    workbuddyHome ||
    effectiveEnvironment.CODEBUDDY_HOME ||
    join(homedir(), ".codebuddy");
  const resolvedDshHome =
    dshHome || effectiveEnvironment.DSH_HOME || join(homedir(), ".dsh");
  const resolvedDeepseekCommand =
    deepseekCommand || effectiveEnvironment.DSH_COMMAND || "dsh";
  const installed = [];

  if (clients.includes("trae")) {
    installed.push(
      installHookConfig(
        join(target, ".trae", "hooks.json"),
        "trae",
        getHookCommand(
          "trae",
          sharedRuntime.recorderFile,
          resolvedAstroHome,
        ),
      ),
    );
  }
  if (clients.includes("claude")) {
    const claudeConfig =
      scope === "user"
        ? join(
            resolveHomePath(resolvedClaudeHome, join(homedir(), ".claude")),
            "settings.json",
          )
        : join(target, ".claude", "settings.local.json");
    installed.push(
      installHookConfig(
        claudeConfig,
        "claude",
        getHookCommand(
          "claude",
          sharedRuntime.recorderFile,
          resolvedAstroHome,
        ),
      ),
    );
  }
  if (clients.includes("workbuddy")) {
    const workbuddyConfig =
      scope === "user"
        ? join(
            resolveHomePath(
              resolvedWorkbuddyHome,
              join(homedir(), ".codebuddy"),
            ),
            "settings.json",
          )
        : join(target, ".codebuddy", "settings.json");
    installed.push(
      installHookConfig(
        workbuddyConfig,
        "workbuddy",
        (eventName) =>
          getHookCommand(
            "workbuddy",
            sharedRuntime.recorderFile,
            resolvedAstroHome,
            eventName,
          ),
      ),
    );
  }
  if (clients.includes("chatgpt")) {
    installed.push(
      installHookConfig(
        join(
          resolveHomePath(resolvedChatGPTHome, join(homedir(), ".codex")),
          "hooks.json",
        ),
        "chatgpt",
        getHookCommand("chatgpt", sharedRuntime.recorderFile, resolvedAstroHome),
      ),
    );
  }
  if (clients.includes("deepseek")) {
    installed.push(
      installDeepseekPlugin({
        runtime: sharedRuntime,
        profile: deepseekProfile,
        dshHome: resolvedDshHome,
        command: resolvedDeepseekCommand,
        environment: effectiveEnvironment,
        run: deepseekRun,
        cwd: target,
      }),
    );
  }

  return installed;
}

export function openInstalledDashboard({
  clients,
  targetDir = process.cwd(),
  astroHome,
  environment = process.env,
  dependencies = {},
}) {
  const source = clients.includes("trae")
    ? "trae"
    : clients.includes("chatgpt")
      ? "chatgpt"
      : clients[0] || "generic";
  const sharedRuntimeHome = resolveAstroHome({
    ...environment,
    ASTRO_HOME:
      astroHome ||
      environment.ASTRO_HOME,
  });
  const runtime = getInstalledRuntimePaths(sharedRuntimeHome);
  if (!existsSync(runtime.dashboardFile)) {
    return false;
  }
  const effectiveEnvironment = loadRuntimeConfig({
    astroHome: sharedRuntimeHome,
    environment: {
      ...environment,
      ASTRO_HOME: sharedRuntimeHome,
    },
  }).environment;

  return launchDashboardForEvents(
    [{
      eventName: "UserPromptSubmit",
      source,
      sessionId: "unknown-session",
    }],
    {
      ...effectiveEnvironment,
      ASTRO_HOME: sharedRuntimeHome,
    },
    {
      ...dependencies,
      dashboardFile: runtime.dashboardFile,
      reopenExisting: true,
    },
  );
}

function getOption(name) {
  const inline = process.argv.find((argument) =>
    argument.startsWith(`--${name}=`),
  );
  if (inline) {
    return inline.slice(name.length + 3);
  }
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : null;
}

const invokedFile = process.argv[1] ? realpathSync(process.argv[1]) : "";
if (invokedFile === realpathSync(fileURLToPath(import.meta.url))) {
  const targetDir = getOption("target") || process.cwd();
  const clients = (getOption("clients") || "trae,claude,chatgpt")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  const chatgptHome =
    getOption("codex-home") || getOption("chatgpt-home") || undefined;
  const claudeHome = getOption("claude-home") || undefined;
  const workbuddyHome = getOption("workbuddy-home") || undefined;
  const dshHome = getOption("dsh-home") || undefined;
  const deepseekProfile = getOption("deepseek-profile") || undefined;
  const deepseekCommand = getOption("deepseek-command") || undefined;
  const astroHome =
    getOption("astro-home") || getOption("aot-home") || undefined;
  const scope = getOption("scope") === "user" ? "user" : "project";
  // The installed runtime serves its dashboard from the copied `dist/` build.
  // A missing build installs silently today (the copies just skip `dist`) and
  // the service later answers 503 "Dashboard is not built" — the classic
  // stale/missing bundle trap. Build it up front unless the user opts out.
  if (!process.argv.includes("--no-build")) {
    const distIndex = join(packageDir, "dist", "index.html");
    if (!existsSync(distIndex)) {
      console.log("Console build missing — running `pnpm build` first…");
      const result = spawnSync("pnpm", ["build"], {
        stdio: "inherit",
        cwd: packageDir,
      });
      if (result.status !== 0 || !existsSync(distIndex)) {
        throw new Error(
          "Console build failed — run `pnpm install && pnpm build` and retry (or pre-build and pass --no-build).",
        );
      }
    }
  }
  const installed = installClients({
    targetDir,
    clients,
    chatgptHome,
    claudeHome,
    workbuddyHome,
    dshHome,
    deepseekProfile,
    deepseekCommand,
    astroHome,
    environment: process.env,
    scope,
  });
  const loadedConfig = loadRuntimeConfig({
    astroHome,
    environment: process.env,
  });
  for (const diagnostic of loadedConfig.diagnostics) {
    console.error(formatRuntimeConfigDiagnostic(diagnostic));
  }
  console.log(`ASTRO configuration: ${loadedConfig.files.config.path}`);
  console.log(`ASTRO environment: ${loadedConfig.files.env.path}`);
  for (const file of installed) {
    console.log(`Installed ASTRO integration in ${file}`);
  }
  if (!process.argv.includes("--no-migrate")) {
    const sharedMigrationEnvironment = {
      ...loadedConfig.environment,
    };
    const layoutResult = migrateSessionPathLayout(
      resolveAstroHome(sharedMigrationEnvironment),
    );
    if (layoutResult.migratedDirectories) {
      console.log(
        `Migrated ${layoutResult.migratedDirectories} session directories to the HH_mm_ss layout.`,
      );
    }
    const result = migrateTraceData(
      join(resolve(targetDir), ".agent-trace"),
      sharedMigrationEnvironment,
    );
    if (result.migrated) {
      console.log(
        `Migrated ${result.migrated} events into ${result.outputs.join(", ")}`,
      );
    }
    const legacyAotResult = migrateLegacyAotHome(
      join(homedir(), ".aot"),
      sharedMigrationEnvironment,
    );
    if (legacyAotResult.migrated) {
      console.log(
        `Migrated ${legacyAotResult.migrated} legacy ~/.astrox events into ${legacyAotResult.outputs.join(", ")}`,
      );
    }
    const flatAstroResult = migrateLegacyAotHome(
      resolveAstroHome(sharedMigrationEnvironment),
      sharedMigrationEnvironment,
    );
    if (flatAstroResult.migrated) {
      console.log(
        `Split ${flatAstroResult.migrated} existing ASTRO events into ${flatAstroResult.outputs.join(", ")}`,
      );
    }
    const projectAstroResult = migrateLegacyAotHome(
      join(resolve(targetDir), ".astrox"),
      sharedMigrationEnvironment,
    );
    if (projectAstroResult.migrated) {
      console.log(
        `Migrated ${projectAstroResult.migrated} project ASTRO events into ${projectAstroResult.outputs.join(", ")}`,
      );
    }
  }
  const runtime = getInstalledRuntimePaths(
    resolveAstroHome(loadedConfig.environment),
  );
  if (existsSync(runtime.dashboardFile)) {
    const opened = openInstalledDashboard({
      clients,
      targetDir,
      astroHome,
      environment: loadedConfig.environment,
    });
    console.log(
      opened
        ? "Started or opened the ASTRO dashboard."
        : "The ASTRO dashboard is installed; automatic opening is disabled.",
    );
    console.log(`Manual start: node ${runtime.dashboardFile}`);
  }
}
