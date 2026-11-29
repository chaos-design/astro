export type AstroPayload = Record<string, unknown> & { eventName: string };

/**
 * Resolve which OpenCode location an event belongs to. Durable events
 * (`session.text.*`, `session.step.*`, `session.tool.*`) carry no location
 * envelope, so the old form factors that only read `event.location.directory`
 * silently dropped them for a main session created before the plugin loaded.
 * Keep every spelling the host uses, then fall back to the directory learned
 * from an earlier event of the same session.
 */
export function opencodeEventDirectory(
  event: any,
  remembered?: string,
): string {
  return (
    event?.location?.directory ||
    event?.data?.location?.directory ||
    event?.data?.info?.location?.directory ||
    remembered ||
    ""
  );
}

type AnyEvent = {
  type?: string;
  data?: Record<string, any>;
};

// `length` / `content_filter` are finish *reasons*, not failures: the model
// stopped because of a limit or a filter, and the turn ended normally. Treating
// them as StopFailure put a red terminal row under an agent that was done.
const terminalFinish = new Set([
  "stop", "end_turn", "eog", "stop_sequence", "length", "content_filter",
]);
const failedFinish = new Set(["error", "failed"]);
// Verified against OpenCode 2.0.22 event streams and the shipped event names:
// session.step.failed / session.tool.failed / permission.asked /
// permission.replied / session.execution.interrupted.
const interruptedTypes = new Set([
  "session.execution.interrupted",
  "session.execution.aborted",
  "session.execution.cancelled",
  "session.interrupted",
]);

const terminalEventNames = new Set(["Stop", "StopFailure", "Interrupt"]);

/** Terminal events close an agent turn; duplicates of the same one are noise. */
export function isTerminalEventName(eventName: string): boolean {
  return terminalEventNames.has(eventName);
}

/**
 * Reply identity for a `session.text.delta` / `session.text.ended` event.
 *
 * OpenCode publishes `assistantMessageID` plus a per-text-part identity —
 * `ordinal` on the durable event wire, `textID` on the newer `session.next`
 * wire. A single assistant message may contain several text parts (text →
 * tool → text), so the part identity is part of the key: folding on the bare
 * message id would concatenate part 1's delta onto part 0 and break the
 * prefix check on replay. `messageID` / `partID` are internal processor
 * fields, not event payload fields, but are read as a compatibility fallback
 * for producers that did surface them.
 */
export function openCodeTextMessageId(data: unknown): string {
  const record = (data ?? {}) as Record<string, unknown>;
  const message = record.assistantMessageID ?? record.messageID;
  if (message === undefined || message === null || message === "") {
    return "";
  }
  const part = record.ordinal ?? record.textID ?? record.partID;
  const base = String(message);
  return part === undefined || part === null || part === ""
    ? base
    : `${base}:${part}`;
}

function describeError(error: unknown): Record<string, unknown> {
  if (typeof error === "string") return { message: error };
  if (error && typeof error === "object") return error as Record<string, unknown>;
  return {};
}

export type MappingContext = {
  /** Tool name learned from session.tool.input.started, which is the only
   * OpenCode event that carries it; tool.called/success omit the name. */
  toolName?: string;
};

/**
 * Maps one OpenCode server event to the ASTRO canonical event payloads it
 * produces. Returns an empty array for events that carry no traceable meaning
 * (deltas, progress, usage updates) so callers can drop them cheaply.
 */
export function mapOpenCodeEvent(
  event: AnyEvent,
  context: MappingContext = {},
): AstroPayload[] {
  const type = String(event?.type || "");
  const data = event?.data ?? {};
  const sessionId = data.sessionID;

  if (!sessionId) {
    return [];
  }

  if (type === "session.created") {
    return [{ eventName: "SessionStart" }];
  }

  if (type === "session.inbox.enqueued") {
    return data?.item?.type === "user"
      ? [
          {
            eventName: "UserPromptSubmit",
            prompt: data?.item?.payload?.text,
          },
        ]
      : [];
  }

  if (type === "session.step.started") {
    // The model id is kept in the message for the human-readable log, and
    // carried as a structured key so the console can show it without
    // re-parsing the string. Older captures only have the message.
    return [
      {
        eventName: "Notification",
        message: `step started (${data?.model?.id ?? "unknown"})`,
        model: data?.model?.id,
      },
    ];
  }

  if (type === "session.tool.called") {
    return [
      {
        eventName: "PreToolUse",
        toolUseId: data?.id,
        toolName: context.toolName ?? data?.name,
        tool_input: data?.input,
      },
    ];
  }

  if (type === "session.tool.success") {
    return [
      {
        eventName: "PostToolUse",
        toolUseId: data?.id,
        toolName: context.toolName ?? data?.name,
        tool_response: data?.content,
        // Only an explicit non-zero exit is a failure. Most tools (read,
        // write, grep, …) never report an exit code at all; treating a
        // missing field as failure painted every successful non-shell call
        // red and briefly flipped the run to a failed state.
        status:
          typeof data?.metadata?.exit === "number" && data.metadata.exit !== 0
            ? "failed"
            : undefined,
      },
    ];
  }

  if (type === "session.tool.failed") {
    return [
      {
        eventName: "PostToolUseFailure",
        toolUseId: data?.id,
        toolName: context.toolName ?? data?.name,
        tool_response: describeError(data?.error),
        status: "failed",
      },
    ];
  }

  if (type === "permission.asked") {
    return [
      {
        eventName: "PermissionRequest",
        toolUseId: data?.source?.id,
        toolName: data?.action,
        permission: {
          action: data?.action,
          resources: data?.resources,
          message: data?.message,
        },
      },
    ];
  }

  if (type === "permission.replied") {
    return data?.reply === "reject"
      ? [
          {
            eventName: "PermissionDenied",
            permission: {
              requestId: data?.requestID,
              reply: data?.reply,
            },
          },
        ]
      : [];
  }

  if (type === "session.reasoning.ended") {
    return [{ eventName: "Reasoning", message: data?.text }];
  }

  if (type === "session.text.ended") {
    const messageId = openCodeTextMessageId(data);
    return [
      {
        eventName: "AgentMessage",
        message: data?.text,
        ...(messageId ? { messageId } : {}),
      },
    ];
  }

  if (type === "session.step.ended") {
    const finish = String(data?.finish || data?.rawFinish || "");
    if (terminalFinish.has(finish)) {
      return [{ eventName: "Stop" }];
    }
    if (failedFinish.has(finish)) {
      return [{ eventName: "StopFailure", status: "failed" }];
    }
    // "tool-calls" only means the agent loop continues, not that the run ended.
    return [];
  }

  // A failed/interrupted *step* is recoverable: OpenCode keeps the agent loop
  // running (a declined tool even emits both step.failed and
  // execution.interrupted). Encoding either as `Interrupt`/`StopFailure` made
  // the frontend freeze the prompt window at that event — error capsule, no
  // Live — while text kept arriving. `PostToolUseFailure` is the canonical
  // tool-scoped, non-terminal failure; the real end still comes from
  // `session.step.ended` or `session.deleted`.
  if (type === "session.step.failed" || interruptedTypes.has(type)) {
    return [
      {
        eventName: "PostToolUseFailure",
        status: "failed",
        error: describeError(data?.error ?? data?.reason ?? data),
      },
    ];
  }

  if (type === "session.execution.failed" || type === "session.error") {
    return [
      {
        eventName: "PostToolUseFailure",
        status: "failed",
        error: describeError(data?.error ?? data),
      },
    ];
  }

  if (type === "session.compaction.started") {
    return [{ eventName: "PreCompact", reason: data?.reason }];
  }

  if (type === "session.compaction.ended") {
    return [
      {
        eventName: "PostCompact",
        reason: data?.reason,
        message: data?.text,
      },
    ];
  }

  if (type === "session.compaction.failed") {
    return [
      {
        eventName: "PostCompact",
        status: "failed",
        error: describeError(data?.error),
      },
    ];
  }

  if (type === "session.deleted") {
    return [{ eventName: "SessionEnd" }];
  }

  // session.idle exists but its firing cadence is unverified: treating it as a
  // terminal event would split a long run, so it stays unmapped.
  return [];
}