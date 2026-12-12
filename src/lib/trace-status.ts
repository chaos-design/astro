import type { TraceEvent } from "../types/trace";
import {
  isBlockingUserQuestionStartEvent,
  isSystemAuthorizationEvent,
  isUserQuestionEvent,
  isUserQuestionStartEvent,
} from "./trace-event-kind.ts";

const explicitWaitingEvents: readonly string[] = [
  "Elicitation",
  "PermissionRequest",
];

/** Events whose status/payload may carry a waiting signal. */
const waitingSignalEvents = new Set(["Notification", "StopFailure"]);

/** Statuses that mark the run as waiting rather than running. */
const waitingStatuses = new Set(["waiting", "rate_limited", "rate-limit"]);

/**
 * Status/payload signals that mean the run is temporarily parked rather than
 * finished: a host waiting on us (permission / elicitation), a throttled call,
 * or a *transient* infrastructure failure the host auto-retries (a dropped
 * socket, a reset connection, a fetch that timed out). The last family matters
 * because a turn that blips on the network is not a crashed one — parking it as
 * recoverable `waiting` keeps the row live so the next progress event revives
 * it, instead of freezing it at a terminal "failed".
 */
const waitingSignalPattern =
  /waiting|awaiting|permission[_ -]?prompt|idle[_ -]?prompt|elicitation|rate[_ -]?limit|too many requests|overload|retry[_ -]?after|backoff|throttl|capacity|und_err|econnreset|econnrefused|econnaborted|epipe|other side closed|reset by peer|connection (?:closed|reset|lost|refused|terminated|aborted)|fetch failed|timed out|network error|no network|socket hang up/;

/**
 * `waitingEvents` optionally overrides the canonical events that mark a run
 * as pending, per the agent's platform configuration. Unknown events stay
 * governed by the shared payload-signal heuristics.
 */
export function isWaitingTraceEvent(
  event: TraceEvent,
  waitingEvents?: readonly string[],
) {
  const explicitEvents = waitingEvents ?? explicitWaitingEvents;
  if (explicitEvents.includes(event.eventName)) {
    // A PermissionRequest without `questions` / `plan` is the host's own
    // authorization gate, not a pending user question. The same gate applies
    // to a platform override (ZCode lists PermissionRequest explicitly).
    if (isUserQuestionEvent(event)) {
      return isBlockingUserQuestionStartEvent(event);
    }
    return true;
  }
  // An explicit per-agent configuration is authoritative: the shared
  // user-question classification only applies to the default signals.
  if (!waitingEvents && isUserQuestionStartEvent(event)) {
    return isBlockingUserQuestionStartEvent(event);
  }
  // An authorization gate that is not an answerable question must not fall
  // through to the payload pattern below: "permission_prompt" matches it and
  // would otherwise still mark the run as waiting.
  if (isSystemAuthorizationEvent(event) && !isBlockingUserQuestionStartEvent(event)) {
    return false;
  }
  if (event.eventName === "PermissionDenied" && event.payload.retry === true) {
    return true;
  }
  // Either a signal event or a waiting status opens the payload scan. The
  // name is checked first so the common event returns without lowercasing a
  // status it would not look at anyway.
  if (!waitingSignalEvents.has(event.eventName)) {
    const status = String(event.status || "").toLowerCase();
    if (!waitingStatuses.has(status)) {
      return false;
    }
  }

  const signal = [
    event.status,
    event.nativeEventName,
    event.payload.status,
    event.payload.reason,
    event.payload.message,
    event.payload.notification_type,
    event.payload.type,
    // Claude's StopFailure / PostToolUseFailure carry the cause here rather
    // than under `error` — include it so a transient network error is detected
    // as recoverable waiting, not terminal failure.
    event.payload.error_message,
    typeof event.payload.error === "string"
      ? event.payload.error
      : JSON.stringify(event.payload.error || ""),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return waitingSignalPattern.test(signal);
}
