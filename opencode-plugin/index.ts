import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { claimSession } from "./claim.ts";
import {
  isTerminalEventName,
  mapOpenCodeEvent,
  openCodeTextMessageId,
  opencodeEventDirectory,
  type AstroPayload,
} from "./mapping.ts";

type AstroRecorder = {
  resolveAstroHome?: (environment?: NodeJS.ProcessEnv) => string;
  appendTraceEvents?: (
    payloads: unknown[],
    environment?: NodeJS.ProcessEnv,
    options?: { source?: string },
  ) => unknown[];
  launchDashboardForEvents?: (
    events: unknown[],
    environment?: NodeJS.ProcessEnv,
  ) => unknown;
};

// The plugin ships next to the canonical recorder in the ASTRO repository, so
// the recorder is loaded in-process when present and the CLI is the fallback for
// installed copies that keep it one level deeper.
const recorderCandidates = [
  join(dirname(fileURLToPath(import.meta.url)), "..", "plugin", "trace-recorder.cjs"),
  join(dirname(fileURLToPath(import.meta.url)), "plugin", "trace-recorder.cjs"),
];

const source = "opencode";
const flushIntervalMs = 150;

// The installed adapter's own manifest is the single source of truth for which
// capture code wrote an event. Stamping it lets the console see a stale process
// still emitting an old version after a reinstall (the restart gap that made
// an outdated plugin look like "messages not syncing").
const pluginRequire = createRequire(import.meta.url);
const captureVersion = (() => {
  try {
    return String(pluginRequire("./package.json").version || "");
  } catch {
    return "";
  }
})();

/**
 * A session is recorded by exactly one plugin instance. OpenCode can keep an
 * event subscription alive per location across configuration reloads, so the
 * same session can reach several instances; the first instance to create the
 * claim file owns recording for that session.
 */
function resolveAstroHome(): string {
  const fromRecorder = loaded?.module.resolveAstroHome?.(process.env);
  if (fromRecorder) {
    return fromRecorder;
  }
  // Mirrors plugin/storage-paths.cjs so claims still work when the recorder
  // module cannot be required in-process and recording falls back to the CLI.
  const configured = process.env.ASTRO_HOME || process.env.AOT_HOME;
  if (configured) {
    return configured.startsWith("~/")
      ? join(homedir(), configured.slice(2))
      : resolve(configured);
  }
  return join(homedir(), ".astrox");
}

function loadRecorder(): { module: AstroRecorder; file: string } | null {
  const requireModule = createRequire(import.meta.url);
  for (const file of recorderCandidates) {
    try {
      return { module: requireModule(file), file };
    } catch {
      // Try the next layout.
    }
  }
  return null;
}

const loaded = loadRecorder();

function spawnRecord(file: string, payloads: AstroPayload[]) {
  for (const payload of payloads) {
    try {
      const child = spawn("node", [file, `--source=${source}`, "--quiet"], {
        stdio: ["pipe", "ignore", "pipe"],
      });
      child.stdin.on("error", () => {});
      child.stderr.on("data", () => {});
      child.stdin.end(JSON.stringify(payload));
    } catch {
      // Observability must never interrupt the agent execution path.
    }
  }
}

export default {
  id: "astro-capture",
  async setup(ctx: any) {
    const location = ctx?.location?.directory || process.cwd();
    const ownedSessions = new Set<string>();
    const foreignSessions = new Set<string>();
    const startedSessions = new Set<string>();
    const sessionDirs = new Map<string, string>();
    // A declined tool reports both session.step.failed and
    // session.execution.interrupted; only the first terminal event is kept.
    const lastTerminal = new Map<string, string>();
    // session.tool.input.started is the only event carrying the tool name.
    const toolNames = new Map<string, string>();
    let queue: AstroPayload[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    const flush = () => {
      timer = undefined;
      if (!queue.length) {
        return;
      }
      const batch = queue;
      queue = [];
      if (loaded?.module.appendTraceEvents) {
        try {
          const events = loaded.module.appendTraceEvents(batch, process.env, {
            source,
          });
          loaded.module.launchDashboardForEvents?.(events, process.env);
          return;
        } catch {
          // Fall through to the CLI path when in-process recording fails.
        }
      }
      if (loaded) {
        spawnRecord(loaded.file, batch);
      }
    };

    const enqueue = (payload: AstroPayload) => {
      queue.push(captureVersion ? { ...payload, captureVersion } : payload);
      timer ??= setTimeout(flush, flushIntervalMs);
    };

    // `session.text.delta` is the only live carrier of assistant text; the
    // complete value arrives later in `session.text.ended`. Accumulate the
    // deltas per message so the console can show content while the main agent
    // is still executing instead of waiting for the final part boundary.
    const liveText = new Map<
      string,
      { text: string; lastAt: number; lastWritten: string }
    >();
    // A host can redeliver `session.text.ended`. Remember the last final text
    // per reply so an exact replay is dropped, but a new delta for the same key
    // clears it — two legitimate replies may legitimately read the same text.
    const lastEndedText = new Map<string, string>();
    const liveTextIntervalMs = 800;

    const claimIfNeeded = (sessionId: string): boolean => {
      if (ownedSessions.has(sessionId)) {
        return true;
      }
      if (foreignSessions.has(sessionId)) {
        return false;
      }
      if (claimSession(sessionId, { home: resolveAstroHome(), source })) {
        ownedSessions.add(sessionId);
        return true;
      }
      // Another live instance owns this session.
      foreignSessions.add(sessionId);
      return false;
    };

    const emit = (event: any) => {
      const sessionId = event?.data?.sessionID;
      if (!sessionId) {
        return;
      }
      // Durable `session.text.*` events carry no location envelope: a session
      // created before this plugin loaded has no `session.created` to learn
      // from. Falling back to this instance's location lets those messages
      // through; the claim below still guarantees one recorder per session.
      const eventDirectory = opencodeEventDirectory(
        event,
        sessionDirs.get(sessionId) ?? location,
      );
      // Never remember a foreign directory: one mislabelled event would
      // otherwise poison every later envelope-less event in the session.
      if (eventDirectory === location) {
        sessionDirs.set(sessionId, eventDirectory);
      }
      // The event stream is global and every location runs a plugin instance,
      // so only the instance that owns this session may record it.
      if (!eventDirectory || eventDirectory !== location) {
        return;
      }

      // Use the same reply identity as the final `session.text.ended` event:
      // `assistantMessageID` + the per-part `ordinal` / `textID`, so a streamed
      // snapshot and its final message share one id and multi-part replies do
      // not merge into one.
      const messageId = openCodeTextMessageId(event?.data) || null;
      // Keep the accumulator keyed when the host omits an id, but never write
      // "default" into the trace: the console treats a missing id as absent
      // and merges the snapshots with the final message through its fallback.
      const textKey = `${sessionId}:${messageId ?? "default"}`;
      if (event?.type === "session.text.delta") {
        const delta = event?.data?.delta;
        if (typeof delta === "string" && delta) {
          lastEndedText.delete(textKey);
          const state = liveText.get(textKey) ?? {
            text: "",
            lastAt: 0,
            lastWritten: "",
          };
          state.text += delta;
          const now = Date.now();
          if (
            now - state.lastAt >= liveTextIntervalMs &&
            claimIfNeeded(sessionId)
          ) {
            state.lastAt = now;
            state.lastWritten = state.text;
            enqueue({
              eventName: "AgentMessage",
              sessionId,
              cwd: eventDirectory,
              message: state.text,
              streamed: true,
              // Snapshots and the final message share one id so the console
              // can merge the accumulated prefixes into a single reply.
              ...(messageId ? { messageId } : {}),
            });
          }
          liveText.set(textKey, state);
        }
        return;
      }
      if (event?.type === "session.text.ended") {
        const state = liveText.get(textKey);
        const finalText = String(event?.data?.text ?? "");
        if (lastEndedText.get(textKey) === finalText) {
          return;
        }
        lastEndedText.set(textKey, finalText);
        // A throttled snapshot can already carry the complete message (a short
        // reply, or no delta after the last snapshot). Writing `session.text.ended`
        // again produced a second, identical AgentMessage row in the LOG. The
        // streamed snapshot is already the full content — keep only that one.
        const alreadyWritten = Boolean(state && state.lastWritten === finalText);
        liveText.delete(textKey);
        if (alreadyWritten) {
          return;
        }
      }

      const callId = event?.data?.id;
      const toolKey = callId ? `${sessionId}:${callId}` : "";
      if (event?.type === "session.tool.input.started" && callId) {
        toolNames.set(toolKey, String(event?.data?.name || ""));
      }
      const payloads = mapOpenCodeEvent(event, {
        toolName: toolKey ? toolNames.get(toolKey) : undefined,
      });
      if (!payloads.length) {
        return;
      }
      // Claim only once there is something to record. An unmapped event must
      // not hand a session to an instance that will never write any trace.
      if (!claimIfNeeded(sessionId)) {
        return;
      }
      if (!startedSessions.has(sessionId)) {
        startedSessions.add(sessionId);
        enqueue({
          eventName: "SessionStart",
          sessionId,
          cwd: eventDirectory,
        });
      }
      for (const payload of payloads) {
        if (payload.eventName === "SessionStart") {
          continue;
        }
        if (isTerminalEventName(payload.eventName)) {
          if (lastTerminal.get(sessionId) === payload.eventName) {
            continue;
          }
          lastTerminal.set(sessionId, payload.eventName);
        } else if (
          payload.eventName === "Notification" ||
          payload.eventName === "UserPromptSubmit"
        ) {
          // A new model step or a new prompt makes the previous terminal
          // stale; without the prompt case every turn after the first loses
          // its Stop and the run never reaches a terminal state.
          lastTerminal.delete(sessionId);
        }
        enqueue({ sessionId, cwd: eventDirectory, ...payload });
        if (
          toolKey &&
          (payload.eventName === "PostToolUse" ||
            payload.eventName === "PostToolUseFailure")
        ) {
          toolNames.delete(toolKey);
        }
      }
    };

    const controller = new AbortController();
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({
          signal: controller.signal,
        }) as AsyncIterable<any>) {
          emit(event);
        }
      } catch {
        // Stream closed or plugin unloaded.
      }
    })();

    return () => {
      controller.abort();
      if (timer) {
        clearTimeout(timer);
      }
      flush();
    };
  },
};