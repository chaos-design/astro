import {
  Activity,
  AlertCircle,
  ArrowDown,
  ArrowDownToLine,
  ArrowUpFromLine,
  Bot,
  CheckCircle2,
  ChevronsDown,
  ChevronRight,
  CircleStop,
  GitFork,
  GitMerge,
  HelpCircle,
  Hourglass,
  Layers,
  Lightbulb,
  ListTodo,
  LoaderCircle,
  MessageSquare,
  Repeat,
  Timer,
  ChevronLeft,
} from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { AgentCommunicationPanel } from "@/components/agent-communication";
import { MarkdownView } from "@/components/markdown-view";
import { ZoomableImage } from "@/components/image-zoom";
import { AnswerRows } from "@/components/answer-rows";
import { PairLinkMarker } from "@/components/pair-link-marker";
import { QuestionContent, QuestionPreview, type QuestionAnswerBinding } from "@/components/question-content";
import { RelatedFields, TodoChecklist } from "@/components/related-fields";
import { JsonViewer } from "@/components/json-viewer";
import { extractTodoList, type TodoItem } from "@/lib/todo-list";
import {
  AGENT_SCROLL_HIDDEN_STEP_THRESHOLD,
  followAfterAppend,
  isGestureQuiet,
  isAgentTranscriptAtBottom,
  isFollowingNewestStep,
  latestStepHiddenOutside,
  progressPanToNewestTick,
  progressTickLayout,
  PROGRESS_TICK_INSET,
  shouldDisarmProgressFollow,
  shouldRearmProgressFollow,
} from "@/lib/agent-transcript-scroll";
import { cn } from "@/lib/utils";
import type {
  AgentStep,
  AgentStepStatus,
  AgentView,
  ReplyStep,
  ThinkingStep,
  ToolResultStep,
  QuestionStep,
  GenericStep,
  StopSummary,
} from "@/lib/agent-view";
import {
  runStatusLabels,
  runTerminalReasonDescriptions,
} from "@/lib/run-history-state";
import { userQuestionSummary } from "@/lib/user-question-content";
import {
  durationHeatClass,
  formatDurationMs,
  formatExecutionClock,
  splitExecutionClock,
} from "@/lib/duration-label";
import type { RunTerminalReason, TraceRunStatus } from "@/types/trace";
import {
  collectPayloadFields,
  contentToMarkdown,
  fenceCode,
  findFirstListPayload,
  hasListPayload,
  inferCodeLanguage,
  orderRelated,
  splitPayloadPreview,
  type RelatedField,
} from "@/lib/payload-preview";
import { payloadToMarkdown } from "@/lib/payload-markdown";
import { markdownWithEmbeddedImages } from "@/lib/embedded-image";
import { classifyCapturedResource } from "@/lib/captured-image";
import { hookPhaseOf } from "@/lib/trace-event-kind";
import { findPayloadFilePath } from "@/lib/numbered-code";
import {
  describeMessageDataPass,
  describeSubagentFanin,
  describeSubagentFanout,
  describeSubagentTrigger,
  linkCorrelationFields,
  type MessageDataPass,
  type SessionAgentSummary,
  type SubagentMessageGraph,
  type SubagentMessageLink,
} from "@/lib/subagent-messages";
import {
  type ToolCallInputs,
  type ToolInputField,
} from "@/lib/trace-model";
/**
 * What a tool result's *body* should not re-print. The call frame already
 * shows the shell command, and the related-fields pane already labels the
 * metadata, so the body dump feeds from a copy of the payload with:
 *  - the `command` / `cmd` leaves dropped (input containers and top level),
 *    so the command reads once, not twice;
 *  - the top-level client identity (`client` / `version`) dropped, so a
 *    result never re-stamps the agent name and recorder version.
 * The captured event is never mutated — this returns a display copy.
 */
const BODY_INPUT_CONTAINERS = [
  "tool_input", "toolInput", "input", "payload", "arguments", "args",
];
const BODY_ROOT_DROP = new Set(["client", "version"]);

/** Keys that move the scroll container when focus is inside it. They count as
 *  a gesture so a streamed batch cannot pin the view mid keyboard navigation. */
const SCROLL_KEYS = new Set([
  "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " ",
]);
function bodyPayloadOf(payload: unknown, dropCommand: boolean): unknown {
  if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
    return payload;
  }
  const record = payload as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(record)) {
    const name = key.toLowerCase();
    if (dropCommand && (name === "command" || name === "cmd")) {
      continue;
    }
    if (BODY_ROOT_DROP.has(name)) {
      continue;
    }
    if (
      item !== null &&
      typeof item === "object" &&
      !Array.isArray(item) &&
      BODY_INPUT_CONTAINERS.includes(key)
    ) {
      out[key] = bodyPayloadOf(item, dropCommand);
      continue;
    }
    out[key] = item;
  }
  return out;
}

/**
 * The shell's *output* for a tool result, read from the host-specific shapes
 * without re-classifying the payload: a `tool_response` / `toolResponse`
 * record carries `stdout` (zcode) or an array of `text` parts, and a result
 * body may live on `tool_result` / `toolResult` / `output`. A non-empty
 * value is what the terminal frame shows; `null` means the capture had no
 * readable output and the frame stays out of the way.
 */
const SHELL_OUTPUT_CONTAINERS = [
  "tool_response", "toolResponse",
  "tool_result", "toolResult",
  "output", "result",
];
function shellOutputOf(payload: unknown): string | null {
  if (payload === null || typeof payload !== "object") {
    return null;
  }
  const record = payload as Record<string, unknown>;
  for (const key of SHELL_OUTPUT_CONTAINERS) {
    if (!(key in record)) {
      continue;
    }
    const node = record[key];
    if (typeof node === "string") {
      const text = node.trim();
      if (text) {
        return text;
      }
      break;
    }
    if (Array.isArray(node)) {
      const text = node
        .map((part) => (typeof part === "string" ? part : part && typeof part === "object" && "text" in part ? String((part as { text: unknown }).text ?? "") : ""))
        .join("\n")
        .trim();
      if (text) {
        return text;
      }
      break;
    }
    if (node !== null && typeof node === "object") {
      const text = String((node as Record<string, unknown>).stdout ?? (node as Record<string, unknown>).output ?? "").trim();
      if (text) {
        return text;
      }
    }
  }
  return null;
}

/**
 * The shell's captured *stderr*, read from the same host-specific `tool_response`
 * shapes as `shellOutputOf` (a zcode Bash result carries both streams). A
 * non-empty value renders in a red ERRORS frame under the command so a failing
 * call's error text is never lost to the stdout-only terminal.
 */
function shellErrorOf(payload: unknown): string | null {
  if (payload === null || typeof payload !== "object") {
    return null;
  }
  const record = payload as Record<string, unknown>;
  for (const key of SHELL_OUTPUT_CONTAINERS) {
    if (!(key in record)) {
      continue;
    }
    const node = record[key];
    if (node !== null && typeof node === "object" && !Array.isArray(node)) {
      const text = String((node as Record<string, unknown>).stderr ?? "").trim();
      if (text) {
        return text;
      }
    }
  }
  return null;
}

/**
 * The host's one-line summary of a tool call or result (`description` on
 * `tool_response` / `tool_result` / top level, or `toolInput.description` on a
 * call event). `null` and empty strings are ignored. One extractor feeds the
 * call-bar headline, the bare description band and the related-fields row.
 */
function resultDescriptionOf(payload: unknown): string | null {
  if (payload === null || typeof payload !== "object") {
    return null;
  }
  const record = payload as Record<string, unknown>;
  const descriptionIn = (container: unknown) => {
    if (container === null || typeof container !== "object" || Array.isArray(container)) {
      return null;
    }
    const value = (container as Record<string, unknown>).description;
    return typeof value === "string" ? value.trim() || null : null;
  };
  for (const key of [
    ...SHELL_OUTPUT_CONTAINERS,
    "tool_result",
    "toolResult",
  ]) {
    const found = descriptionIn(record[key]);
    if (found) {
      return found;
    }
  }
  const top = typeof record.description === "string" ? record.description.trim() : "";
  if (top) {
    return top;
  }
  for (const key of ["toolInput", "tool_input"]) {
    const found = descriptionIn(record[key]);
    if (found) {
      return found;
    }
  }
  return null;
}

/**
 * A captured execution line in a mac-terminal frame: a title bar with the
 * three window dots, a `$` prompt for real shell commands, and the command
 * itself. The command is rendered by the shared MarkdownView so shell tokens
 * keep their colouring; the frame only wraps it. Long commands wrap at word
 * boundaries (CSS `overflow-wrap`) instead of scrolling off — a reader sees
 * the whole command, broken at a space, not an arbitrary mid-word cut.
 */
/**
 * A structured tool call reads as arguments, not as `field=value` text. The
 * captured shell command still opens with a terminal `$` prompt; otherwise
 * the tool name is a header and each short input is its own labelled row,
 * wrapping at word boundaries. Diff-carrying fields never reach here — the
 * single extractor leaves them out so their patch keeps its own rendering.
 */

/**
 * A call field that names a resource is typed by the shared classifier, not
 * by a second image extension regex: an `image_url` renders as an image, a
 * `file_path` to a PDF as a file chip, and an ordinary `path` holding prose
 * stays plain text. The whitelist lives in `captured-image.ts` together with
 * the item blocks and the Markdown sanitizer, so one value has one meaning.
 */
const RESOURCE_FIELD_KEYS = new Set([
  "image_url", "imageUrl", "image_path", "imagePath",
  "input_image", "image", "img",
  "file", "file_path", "filePath", "attachment", "attachments",
  "url", "uri", "path",
]);

function CallFieldValue({
  apiBase,
  field,
}: {
  apiBase: string;
  field: ToolInputField;
}) {
  const resource = RESOURCE_FIELD_KEYS.has(field.key)
    ? classifyCapturedResource(field.value, apiBase)
    : ({ kind: "text" } as const);
  // Local images go through the service's read-only /api/file preview window;
  // with the real apiBase they get a usable src instead of a path chip.
  if (resource.kind === "image") {
    return (
      <span className="agent-step__call-image">
        <ZoomableImage
          alt={resource.name || field.value}
          className="agent-step__call-image__thumb"
          loading="lazy"
          referrerPolicy="no-referrer"
          src={resource.src}
        />
        <code className="agent-step__call-image__src" title={field.value}>
          {field.value}
        </code>
      </span>
    );
  }
  if (resource.kind !== "text") {
    const base = resource.name || field.value.split(/[\\/]/).pop() || field.value;
    return (
      <span className="agent-step__call-image agent-step__call-image--local">
        <span aria-hidden="true" className="agent-step__call-image__glyph">
          📎
        </span>
        <span className="agent-step__call-image__path">
          <strong>{base}</strong>
          <code title={field.value}>{field.value}</code>
        </span>
      </span>
    );
  }
  return <>{field.value}</>;
}

function CallBlock({
  apiBase,
  inputs,
  output,
  error,
  description,
}: {
  apiBase: string;
  inputs: ToolCallInputs;
  /** The shell's captured stdout, when a host provides it — rendered in a
   * terminal frame below the command. Omitted for a call with no output. */
  output?: string | null;
  /** The shell's captured stderr, when a host provides it — rendered in a
   * red ERRORS frame so a failing call's error text stays readable. */
  error?: string | null;
  /** The host's one-line summary of the result, shown under the card head. */
  description?: string | null;
}) {
  if (inputs.command) {
    // The far-right badge reads the language, not the tool name: the reader
    // wants to know *what runs*, and a captured shell line is `bash` even
    // when the host labelled the tool `Bash`. Fall back to the tool name
    // when the language cannot be inferred.
    const inferred = inferCodeLanguage(inputs.command);
    // The badge and the body read one inference: a command that looks like
    // bash must render as a fenced bash block, not a paragraph under a "BASH"
    // badge.
  const language = inferred?.toUpperCase() || inputs.toolName || "BASH";
  return (
    <div className="agent-step__call agent-step__call--shell">
        <div className="agent-step__call-bar">
          <span className="agent-step__command-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="agent-step__command-label">COMMAND</span>
          {description ? (
            <span
              className="agent-step__call-bar-desc"
              title={description}
            >
              {description}
            </span>
          ) : null}
          <span className="agent-step__call-lang">{language}</span>
        </div>
        <div className="agent-step__command-line">
          <MarkdownView
            source={contentToMarkdown(inputs.command, null, inferred)}
          />
        </div>
        {output ? (
          <div className="agent-step__terminal">
            <div className="agent-step__terminal-bar" aria-hidden="true">
              <span className="agent-step__command-label">OUTPUT</span>
            </div>
            <div className="agent-step__terminal-body">
              <MarkdownView
                source={fenceCode(output, inferCodeLanguage(output))}
              />
            </div>
          </div>
        ) : null}
        {error ? (
          <div className="agent-step__terminal agent-step__terminal--error">
            <div className="agent-step__terminal-bar" aria-hidden="true">
              <span className="agent-step__command-label">ERRORS</span>
            </div>
            <pre className="agent-step__terminal-stderr">{error}</pre>
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <div className="agent-step__call agent-step__call--fields">
      <div className="agent-step__call-bar">
        <span className="agent-step__command-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="agent-step__call-name">{inputs.toolName}</span>
        {description ? (
          <span className="agent-step__call-bar-desc" title={description}>
            {description}
          </span>
        ) : null}
        <span className="agent-step__command-label">CALL</span>
      </div>
      {inputs.fields.length ? (
        <dl className="agent-step__call-fields">
          {inputs.fields.map((field) => (
            <div className="agent-step__call-field" key={field.key}>
              <dt>{field.key}</dt>
              <dd>
                <CallFieldValue apiBase={apiBase} field={field} />
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="agent-step__call-empty">无入参</div>
      )}
    </div>
  );
}

/**
 * A header count that reads as both a summary and a jump target. Hover opens
 * a card naming the steps behind the count (no native `title` — those cannot
 * be read by keyboard or carry a jump); clicking lands on the first step.
 * The whole list lives in one popup per chip, scoped to this header.
 */
/**
 * The kind label one hover-card row shows: the two semantic kinds keep their
 * own name; a tool-result names its tool; a plain event keeps the captured
 * event name. One place decides the row text so the list and the card never
 * drift.
 */
function statCardRowLabel(step: AgentStep): string {
  switch (step.kind) {
    case "reply":
      return "REPLY";
    case "thinking":
      return "THINKING";
    case "question":
      return "QUESTION";
    case "tool-result":
      return step.toolName || step.eventName;
    default:
      return step.eventName;
  }
}

/**
 * A one-line preview that makes a hover-card row readable without jumping in:
 * a tool call shows its captured shell command (or first input field), a
 * thinking / reply step shows the head of its text, and a plain event shows
 * its summary. Empty for a row that has nothing useful to preview, so the
 * card keeps one calm column instead of a blank second line.
 */
function statCardRowHint(step: AgentStep): string {
  const collapse = (value: string): string =>
    value.replace(/\s+/g, " ").trim().slice(0, 72);
  switch (step.kind) {
    case "thinking":
    case "reply":
      return collapse(step.text);
    case "tool-result": {
      // Folded, the reader wants the *result's* own first line — the inputs'
      // key/value pairs (a Read's file_path, a Bash's command) are already
      // visible in the call block header, and a teaser that repeats them
      // made a folded card look like it had no content at all.
      if (step.inputs?.command) {
        const output = shellOutputOf(step.payload);
        const teaser = collapse(output || "");
        if (teaser) {
          return teaser;
        }
        return collapse(step.inputs.command);
      }
      const content = splitPayloadPreview(step.payload).content;
      const teaser = collapse(content || "");
      if (teaser) {
        return teaser;
      }
      if (step.inputs?.fields?.length) {
        return collapse(
          step.inputs.fields
            .map((field) => `${field.key}: ${String(field.value)}`)
            .join("  "),
        );
      }
      return "";
    }
    case "question":
      // A question's text is its own prompt, not a command; leave the row's
      // preview to the name so the card stays one calm line.
      return "";
    case "event":
      if (step.inputs?.command) {
        return collapse(step.inputs.command);
      }
      return collapse(step.summary || "");
  }
}

function StatChip({
  name,
  label,
  icon,
  steps,
  open,
  onOpen,
  onLeave,
  onJump,
}: {
  name: string;
  label: string;
  /** A small leading glyph so the count reads as an icon-tagged stat, not a
   * bare number. Rendered inside the button, before the label text. */
  icon: ReactNode;
  steps: readonly AgentStep[];
  open: boolean;
  /** Opening cancels any pending close — including another chip's. */
  onOpen: (name: string) => void;
  /** Leaving schedules the close on the one shared timer. */
  onLeave: () => void;
  onJump: (eventId: string) => void;
}) {
  return (
    <span
      className={cn("agent-transcript__stat-wrap", open && "is-open")}
      onPointerEnter={() => onOpen(name)}
      onPointerLeave={onLeave}
    >
      <button
        className="agent-transcript__stat agent-transcript__stat-button"
        onClick={() => {
          if (steps[0]) {
            onJump(steps[0].eventId);
          }
        }}
        type="button"
      >
        {icon}
        <span className="agent-transcript__stat-text">{label}</span>
      </button>
      {open && steps.length ? (
        <span className="agent-transcript__stat-card" role="tooltip">
          <span className="agent-transcript__stat-card-title">{label}</span>
          <span className="agent-transcript__stat-card-list">
            {steps.map((step) => {
              const hint = statCardRowHint(step);
              return (
                <button
                  className={cn(
                    "agent-transcript__stat-card-row",
                    hint && "has-hint",
                  )}
                  key={step.id}
                  onClick={() => onJump(step.eventId)}
                  type="button"
                >
                  <span>{step.sequence}</span>
                  <span className="agent-transcript__stat-card-name">
                    <strong>{statCardRowLabel(step)}</strong>
                    {hint ? (
                      <em title={hint}>{hint}</em>
                    ) : null}
                  </span>
                  <span>T{step.turn}</span>
                </button>
              );
            })}
          </span>
        </span>
      ) : null}
    </span>
  );
}

/**
 * The main message's accumulated execution clock. This is a run-level timer,
 * not an atom badge: it has exactly two readings — 执行 while the run is
 * still receiving events, 结束 once it stopped. The host's finer outcome
 * stays in the step badges; hovering here only explains the timer itself.
 */
/**
 * The hero clock, rendered with the digits large and the unit letters small
 * (`1M 28s`). Built from `splitExecutionClock` — the same source of truth
 * `formatExecutionClock` joins — so the number never drifts from the flat
 * string the tooltip foot and the LOG badge print. The segments carry their
 * own spacing: a gap between segments and a tighter value→unit gap.
 */
function ClockDigits({ ms }: { ms: number }) {
  const segments = splitExecutionClock(ms);
  if (segments.length === 0) {
    return <span className="agent-transcript__clock">--</span>;
  }
  return (
    <span className="agent-transcript__clock">
      {segments.map((segment, index) => (
        <span className="agent-transcript__clock-part" key={index}>
          <span className="agent-transcript__clock-value">
            {segment.value}
          </span>
          <span className="agent-transcript__clock-unit">{segment.unit}</span>
        </span>
      ))}
    </span>
  );
}

function RunClockChip({
  durationMs,
  live,
  state,
}: {
  durationMs: number;
  live: boolean;
  state: {
    status: TraceRunStatus;
    reason: RunTerminalReason | null;
    detail: string | null;
  } | null;
}) {
  const reasonText = live
    ? "执行中：仍在接收事件，计时每秒推进"
    : state?.reason
      ? runTerminalReasonDescriptions[state.reason]
      : "已结束：计时停在记录的总时长，不再推进";
  // CSS-hover driven like the step badges: a live run re-renders every second,
  // and a stateful hover card would flash off on each of those renders.
  return (
    <span className="agent-transcript__stat-wrap">
      <span
        aria-label={`本条消息的累计执行时间 ${formatExecutionClock(durationMs)}`}
        className={cn(
          "agent-transcript__stat",
          "agent-transcript__duration",
          live ? "is-live" : "is-ended",
        )}
        tabIndex={0}
      >
        <Timer aria-hidden="true" className="agent-transcript__stat-icon" />
        <span className="agent-transcript__stat-text">
          {live ? "执行" : "结束"} <ClockDigits ms={durationMs} />
        </span>
      </span>
      <span className="agent-transcript__stat-card" role="tooltip">
        <span className="agent-transcript__stat-card-title">
          本条消息 · {live ? "执行中" : "已结束"}
        </span>
        <span className="agent-transcript__status-reason">{reasonText}</span>
        {!live && state?.detail ? (
          <code className="agent-transcript__status-detail">
            {state.detail}
          </code>
        ) : null}
        <span className="agent-transcript__status-foot">
          累计执行 {formatExecutionClock(durationMs)} · 含本条消息内所有子步骤
        </span>
      </span>
    </span>
  );
}

/**
 * The step's own clock and outcome, as one hover target. A step card answers
 * two questions a bare number cannot: *how long did this step take* (its own
 * span, not the run's accumulated total) and, when it ended abnormally, *why*
 * — a status word plus the classifier's reason sentence plus the host's own
 * detail text. Nothing here invents a cause: the reason comes from
 * `run-history-state`'s one table and the detail from the captured payload.
 */
function StepStatusBadge({
  durationMs,
  label,
  sequence,
  status,
}: {
  durationMs: number | null;
  /** The badge prefix: this step's LOG row number. */
  label: string;
  sequence: string;
  status: AgentStepStatus | null;
}) {
  if (durationMs === null && !status) {
    return null;
  }
  const statusWord = status ? runStatusLabels[status.status] : null;
  const reasonText = status?.reason
    ? runTerminalReasonDescriptions[status.reason]
    : status?.status === "waiting"
      ? "等待：宿主在等待输入或限流，不是失败"
      : status
        ? "异常：宿主报告了非正常结束，未附带更具体的原因"
        : null;
  // The card is CSS-hover driven, not state driven: a React re-render while
  // the pointer rests on the badge replaces the element, and a stateful
  // `mouseenter` never re-fires on the replacement — the card flashed once
  // (moving from a thinking badge onto a reply badge re-renders the list)
  // and then never came back. CSS `:hover` survives every re-render.
  return (
    <span className="agent-step__status-wrap">
      <span
        aria-label={`${label} 耗时与状态`}
        className={cn(
          "agent-step__status",
          status && `is-${status.status}`,
          // The grade colours the whole badge — icon included — so the icon
          // never stays grey inside a coloured chip.
          status ? null : `heat-${durationHeatClass(durationMs ?? 0)}`,
        )}
        tabIndex={0}
      >
        {status ? (
          status.status === "waiting" ? (
            <LoaderCircle aria-hidden="true" className="animate-spin" />
          ) : (
            <CircleStop aria-hidden="true" />
          )
        ) : (
          <Timer aria-hidden="true" />
        )}
        {durationMs !== null ? (
          <span className="atomic-log__duration">
            {formatDurationMs(durationMs)}
          </span>
        ) : null}
        {statusWord ? <span>{statusWord}</span> : null}
      </span>
      <span className="agent-step__status-card" role="tooltip">
        <strong>
          {sequence} · {statusWord ?? "耗时"}
        </strong>
        {reasonText ? <em>{reasonText}</em> : null}
        {status?.detail ? (
          <code className="agent-step__status-detail">{status.detail}</code>
        ) : null}
        <span className="agent-step__status-foot">
          {durationMs !== null
            ? `本步耗时 ${formatDurationMs(durationMs)}`
            : "本步没有可测量的起止跨度"}
          {status ? ` · 范围 ${status.scope}` : ""}
        </span>
      </span>
    </span>
  );
}

/** Keep the pan highlight up for the whole slide, not just the click frame.
 *  Matches the 560ms transform glide on the tick layer. */
const PROGRESS_PAN_FEEDBACK_MS = 560;

/**
 * One edge-button click slides the tick window by this fraction of the
 * *visible* track width, not of the total overflow. The old step was
 * `0.6 * max` (max = layerWidth − trackWidth), so a long run leapt 60% of the
 * whole timeline in a single click — a jump — while a barely-overflowing strip
 * moved almost nothing. A steady page-per-click keeps every slide the same
 * readable distance, so the dots visibly glide across the window one page at
 * a time instead of teleporting. The step is clamped to `max` so the last
 * click simply lands on the end without overshooting.
 */
const PROGRESS_PAN_PAGE_RATIO = 0.7;

type ProgressTick = {
  /** The turn's first step, for the click-to-jump. */
  firstStepId: string;
  /**
   * The turn's position on the **scroll** axis (0..1 down the list). Drives
   * which dot is "the one the reader is reading" — a vertical question.
   */
  ratio: number;
  /**
   * The turn's position on the **time** axis (0..1 of the layer's natural
   * width). Drives where the dot sits on the strip — a chronological
   * question. The two only agree by luck: a long idle turn sits far to the
   * right in time even while the reader is near the top of the list.
   */
  frac: number;
  /** Steps in this turn. */
  count: number;
  /** The turn's first LOG row, so a hover names where it starts. */
  sequence: string;
  /** The turn's first step's wall-clock time (ms), for the time axis. */
  at: number;
  turn: number;
};

function sameTicks(
  previous: readonly ProgressTick[],
  next: readonly ProgressTick[],
): boolean {
  return (
    previous.length === next.length &&
    previous.every((tick, index) => {
      const other = next[index];
      return (
        tick.turn === other.turn &&
        tick.count === other.count &&
        tick.firstStepId === other.firstStepId &&
        Math.abs(tick.ratio - other.ratio) < 0.002 &&
        Math.abs(tick.frac - other.frac) < 0.002 &&
        tick.at === other.at
      );
    })
  );
}

/**
 * The Agent chain's scroll progress: a thin bar under the message list whose
 * fill is the scroll completion, with one tick per turn. Hovering a tick
 * states the turn (number, step count, where it starts in the LOG); clicking
 * one scrolls that turn's first card into view. The fill is written straight
 * to the element — a progress state would re-render the whole chain once per
 * scroll frame, exactly the cost the list's memoization exists to avoid.
 */
function ChainProgress({
  scrollRef,
  steps,
  stepRefs,
  live,
  armed,
  onManualNavigate,
}: {
  scrollRef: RefObject<HTMLDivElement | null>;
  steps: readonly AgentStep[];
  stepRefs: Map<string, HTMLElement>;
  /** The message is still executing — auto-follow is meaningful only then. */
  live: boolean;
  /** The reader is at the newest message; a manual pan has disarmed this. */
  armed: boolean;
  /** A pan button or a tick pick: the reader takes over the window. */
  onManualNavigate: () => void;
}) {
  const fillRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<number | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const progressRef = useRef(1);
  // The tick area pans with the two edge buttons when turns are dense enough
  // to overflow; the strip itself never shows a scrollbar. The layer widens
  // only past a comfortable per-tick spacing, and the pan clamps to it.
  const ticksLayerRef = useRef<HTMLDivElement | null>(null);
  const [canShift, setCanShift] = useState(false);
  const [pan, setPan] = useState(0);
  const panRef = useRef(0);
  // The tick layer is at least as wide as the track and widens to one
  // comfortable slot per turn; the pan window slides over it.
  const [layerWidth, setLayerWidth] = useState(0);
  // The overflow the edge buttons can slide across: the chip whose edge the
  // window has already reached has nothing to move and must read as
  // unreachable, not merely quiet.
  const [maxOverflow, setMaxOverflow] = useState(0);
  // Nothing to report until the chain actually overflows: the strip is hidden
  // on first render and only appears once a turn can be placed on it.
  const [visible, setVisible] = useState(false);
  // A brief lit state while the layer slides makes the edge buttons read as
  // a real switch between windows instead of a no-op on a static bar.
  const [panning, setPanning] = useState(false);
  const panTimerRef = useRef<number | null>(null);
  // The pan window belongs to one chain's geometry. Switching messages or
  // agents swaps `steps` for a shorter (or longer) chain; a stale offset would
  // slide the new chain's dots off the left edge and, with the new overflow
  // smaller, leave the idle edge buttons unable to correct it. Reset to the
  // left edge on every switch — the first step's id names the chain.
  const chainId = steps[0]?.id ?? "";
  const chainIdRef = useRef(chainId);
  useEffect(() => {
    if (chainIdRef.current === chainId) {
      return;
    }
    chainIdRef.current = chainId;
    panRef.current = 0;
    setPan(0);
    setPanning(false);
    if (panTimerRef.current !== null) {
      window.clearTimeout(panTimerRef.current);
      panTimerRef.current = null;
    }
    setHoveredTick(null);
  }, [chainId]);
  // One tooltip lives on the strip, outside the track's overflow window: a
  // tooltip nested in a tick used to be clipped away before it could be read.
  const [hoveredTick, setHoveredTick] = useState<{
    tick: ProgressTick;
    left: number;
  } | null>(null);
  const showTickTip = useCallback((tick: ProgressTick, anchor: HTMLElement) => {
    const strip = stripRef.current;
    if (!strip) {
      return;
    }
    const bounds = anchor.getBoundingClientRect();
    const stripBounds = strip.getBoundingClientRect();
    const center = bounds.left + bounds.width / 2 - stripBounds.left;
    setHoveredTick({
      tick,
      left: Math.min(
        Math.max(0, stripBounds.width - 148),
        Math.max(0, center - 74),
      ),
    });
  }, []);
  const shiftTicks = useCallback((direction: 1 | -1) => {
    const layer = ticksLayerRef.current;
    if (!layer) {
      return;
    }
    const parentWidth = layer.parentElement?.clientWidth ?? layer.clientWidth;
    const max = layer.offsetWidth - parentWidth;
    if (max <= 0) {
      return;
    }
    // One steady page of the *visible* track per click, not a fraction of the
    // whole overflow. The old `0.6 * max` leapt 60% of the timeline on a long
    // run (a jump) or barely moved on a tight strip; a fixed page-per-click
    // makes every slide the same readable distance, so the dots glide across
    // the window one page at a time. Clamped to `max` so the last click lands
    // on the end without overshooting.
    const next = Math.min(max, Math.max(0, panRef.current + direction * parentWidth * PROGRESS_PAN_PAGE_RATIO));
    // A window already at this edge has nothing to slide: skip the handover
    // and the feedback, so a press that cannot move the bar never flashes the
    // pan highlight over a static strip.
    if (next === panRef.current) {
      return;
    }
    onManualNavigate();
    panRef.current = next;
    setPan(next);
    setHoveredTick(null);
    setPanning(true);
    if (panTimerRef.current !== null) {
      window.clearTimeout(panTimerRef.current);
    }
    panTimerRef.current = window.setTimeout(() => {
      panTimerRef.current = null;
      setPanning(false);
    }, PROGRESS_PAN_FEEDBACK_MS);
  }, [onManualNavigate]);
  useEffect(
    () => () => {
      if (panTimerRef.current !== null) {
        window.clearTimeout(panTimerRef.current);
      }
    },
    [],
  );
  const [ticks, setTicks] = useState<ProgressTick[]>([]);
  // The last measured geometry, readable from the scroll frame without going
  // through React state or touching the DOM again.
  const ticksRef = useRef<ProgressTick[]>([]);
  // The tick the reader's position has just passed (or sits on) breathes —
  // a rounded state so the animation re-renders once per step, never per
  // scroll frame.
  const [activeTurn, setActiveTurn] = useState<number | null>(null);

  /** A live message keeps opening turns past the pan window. Slide the layer
   *  until the newest tick sits at the right edge of the track — but only while
   *  the reader is at the newest message and has not taken the window over.
   *  Once the run ends (or they pan by hand) the last window stays put. This is
   *  the same `pan` the edge buttons write, never a second scroll state. */
  const followLatestTick = useCallback(() => {
    if (!live || !armed || !canShift) {
      return;
    }
    const newest = ticks.at(-1);
    const trackWidth = trackRef.current?.clientWidth ?? 0;
    if (!newest) {
      return;
    }
    const next = progressPanToNewestTick(
      newest.frac,
      layerWidth,
      trackWidth,
      panRef.current,
    );
    if (next === panRef.current) {
      return;
    }
    panRef.current = next;
    setPan(next);
    setHoveredTick(null);
  }, [armed, canShift, layerWidth, live, ticks]);

  useEffect(() => {
    followLatestTick();
  }, [followLatestTick]);

  /** Cheap, per-frame work: one scroll read, one style write, one comparison
   *  against the cached ticks. No step geometry is measured here. */
  const updateReading = useCallback(() => {
    const container = scrollRef.current;
    if (!container) {
      return;
    }
    const range = container.scrollHeight - container.clientHeight;
    const progress = range <= 4 ? 1 : Math.min(1, Math.max(0, container.scrollTop / range));
    progressRef.current = progress;
    if (fillRef.current) {
      fillRef.current.style.width = `${progress * 100}%`;
    }
    if (range <= 4) {
      setActiveTurn((previous) => (previous === null ? previous : null));
      return;
    }
    const ticksNow = ticksRef.current;
    let nearest: ProgressTick | null = null;
    for (const tick of ticksNow) {
      if (tick.ratio <= progress + 0.0005 && (!nearest || tick.ratio > nearest.ratio)) {
        nearest = tick;
      }
    }
    // Compared against the rounded position so the state flips once per tick,
    // not once per scroll frame.
    setActiveTurn((previous) =>
      (previous === null ? -1 : previous) === (nearest ? nearest.turn : -1)
        ? previous
        : nearest
          ? nearest.turn
          : null,
    );
  }, [scrollRef]);

  /** Expensive, structural work: one `getBoundingClientRect` per step. Only a
   *  new step, a resize or a live append can change these positions, so it is
   *  deliberately kept off the scroll path. */
  const measureTicks = useCallback(() => {
    const container = scrollRef.current;
    if (!container) {
      return;
    }
    const range = container.scrollHeight - container.clientHeight;
    if (range <= 4) {
      // Everything is on screen: no progress to report, so the whole strip
      // (buttons included) steps aside instead of showing an idle bed.
      ticksRef.current = [];
      setTicks((previous) => (previous.length ? [] : previous));
      setVisible(false);
      setCanShift(false);
      return;
    }
    setVisible(true);
    const containerTop = container.getBoundingClientRect().top;
    const firstByTurn = new Map<number, ProgressTick>();
    for (const step of steps) {
      if (firstByTurn.has(step.turn)) {
        const existing = firstByTurn.get(step.turn);
        if (existing) {
          existing.count += 1;
        }
        continue;
      }
      const element = stepRefs.get(step.id);
      if (!element) {
        continue;
      }
      const top =
        element.getBoundingClientRect().top - containerTop + container.scrollTop;
      firstByTurn.set(step.turn, {
        firstStepId: step.id,
        count: 1,
        ratio: Math.min(1, Math.max(0, top / range)),
        frac: 0,
        sequence: step.sequence,
        // The turn's first step's wall-clock time drives the dot's position on
        // the strip; a capture without a usable clock falls back to 0, which
        // degrades that run to even spacing rather than clumping the dots.
        at: Date.parse(step.capturedAt) || 0,
        turn: step.turn,
      });
    }
    const next = [...firstByTurn.values()].sort(
      (left, right) => left.ratio - right.ratio,
    );
    // Position the dots on a time axis: each gap to the next dot is a minimum
    // floor plus a capped, time-scaled extra, so the further apart two turns
    // sat in the wall clock the more room their dots get. The visible track is
    // the floor under the natural width, so a sparse run still fills it and a
    // dense one overflows it and pans.
    const trackWidth = trackRef.current?.clientWidth ?? 0;
    const { fracs, natural } = progressTickLayout(
      next.map((tick) => tick.at),
      trackWidth,
    );
    next.forEach((tick, index) => {
      tick.frac = fracs[index];
    });
    ticksRef.current = next;
    setTicks((previous) => (sameTicks(previous, next) ? previous : next));
    // The two pan buttons own fixed slots at the ends; the track takes all
    // the room between them. A dense run widens the tick layer past that
    // track, and its width eases there instead of snapping.
    setLayerWidth((previous) => (previous === natural ? previous : natural));
    setCanShift(natural > trackWidth + 4);
    // The pan window may never reach past the layer: on a chain switch the
    // offset is reset to 0, but clamp it too so a stale value can never slide
    // the dots off the left edge of the track.
    const maxPan = natural > trackWidth ? natural - trackWidth : 0;
    setMaxOverflow((previous) => (previous === maxPan ? previous : maxPan));
    if (panRef.current > maxPan) {
      panRef.current = maxPan;
      setPan(maxPan);
    }
    updateReading();
  }, [scrollRef, steps, stepRefs, updateReading]);

  // A live append or a new step changes the tick geometry without a scroll
  // event; re-measure on the chain's own growth. The last step *object* (not
  // just its id) is a dependency: a streamed snapshot merges into the existing
  // reply step, so the count and the id hold still while the body — and the
  // geometry below it — grows.
  const lastChainStep = steps.at(-1);
  useEffect(() => {
    measureTicks();
  }, [measureTicks, steps.length, lastChainStep]);

  // Streaming changes `measureTicks` on every batch. The listeners must be
  // registered once for the scroller, not torn down and rebuilt each time;
  // refs let a stable effect always call the current measurement.
  const measureTicksRef = useRef(measureTicks);
  measureTicksRef.current = measureTicks;
  const updateReadingRef = useRef(updateReading);
  updateReadingRef.current = updateReading;

  // A chain can settle taller than the frame in which `measureTicks` first
  // ran (streamed bodies, late images, fonts), and the scroll box's own size
  // is fixed so its ResizeObserver never sees the `scrollHeight` growth. Watch
  // the step cards: any height change re-measures, so a strip hidden by a
  // transient zero-overflow layout comes back once the chain really overflows.
  // The observer belongs to the chain's card *set*, not to one batch: keying
  // it on `steps` tore the observer down and re-observed every mounted card
  // on every streamed batch (O(cards) of bookkeeping per batch). Cards mount
  // only on a chain switch or a step append; a merged snapshot grows an
  // already-observed card, which the standing observer keeps catching. Refs
  // register in the same commit the cards mount, so a length-keyed effect
  // still sees every element.
  useEffect(() => {
    const elements = steps
      .map((step) => stepRefs.get(step.id))
      .filter((element): element is HTMLElement => Boolean(element));
    if (!elements.length) {
      return;
    }
    let frame: number | null = null;
    const observer = new ResizeObserver(() => {
      if (frame !== null) {
        return;
      }
      frame = window.requestAnimationFrame(() => {
        frame = null;
        measureTicksRef.current();
      });
    });
    elements.forEach((element) => observer.observe(element));
    return () => {
      observer.disconnect();
      if (frame !== null) {
        window.cancelAnimationFrame(frame);
      }
    };
    // Intentionally keyed on the card set, not the batch's array identity.
  }, [chainId, steps.length]);

  useEffect(() => {
    const container = scrollRef.current;
    if (!container) {
      return;
    }
    const onScroll = () => {
      if (frameRef.current !== null) {
        return;
      }
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = null;
        updateReadingRef.current();
      });
    };
    // A resize changes geometry, not just the reading line: it gets its own
    // rAF budget so a scroll frame cannot starve it (or vice versa).
    let resizeFrame: number | null = null;
    const onResize = () => {
      if (resizeFrame !== null) {
        return;
      }
      resizeFrame = window.requestAnimationFrame(() => {
        resizeFrame = null;
        measureTicksRef.current();
      });
    };
    container.addEventListener("scroll", onScroll, { passive: true });
    const observer = new ResizeObserver(onResize);
    observer.observe(container);
    return () => {
      container.removeEventListener("scroll", onScroll);
      observer.disconnect();
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      if (resizeFrame !== null) {
        window.cancelAnimationFrame(resizeFrame);
      }
    };
  }, [scrollRef]);

  // Per-direction reachability: the left chip has nothing to slide once the
  // window sits on the left edge, the right chip at the far edge; below the
  // overflow threshold (or within a pixel of it) neither moves a visible
  // distance. An unreachable chip stays mounted — the strip keeps its grid —
  // but disabled and idle, so a press that would not slide the bar cannot
  // flash the pan feedback.
  const canShiftLeft = canShift && pan > 1;
  const canShiftRight = canShift && maxOverflow - pan > 1;

  return (
    <div
      aria-hidden={visible ? "false" : "true"}
      className={cn(
        "agent-transcript__progress",
        !visible && "is-hidden",
        panning && "is-panning",
      )}
      ref={stripRef}
    >
      {/* The pan buttons sit at the two outer edges and the track fills the
          space between them; dense turns widen the tick layer underneath. */}
      <button
        aria-label="向左平移刻度"
        className={cn(
          "agent-transcript__progress-edge",
          !canShiftLeft && "is-idle",
        )}
        disabled={!canShiftLeft}
        onClick={() => shiftTicks(-1)}
        type="button"
      >
        <ChevronLeft aria-hidden="true" />
      </button>
      <div className="agent-transcript__progress-track" ref={trackRef}>
        <div
          className="agent-transcript__progress-ticks"
          ref={ticksLayerRef}
          style={{
            transform: `translateX(${-pan}px)`,
            width: layerWidth > 0 ? `${layerWidth}px` : undefined,
          }}
        >
          {ticks.map((tick) => (
            <button
              aria-label={`跳到第 ${tick.turn} 轮（${tick.count} 步，从第 ${tick.sequence} 行开始）`}
              className={cn(
                "agent-transcript__progress-tick",
                activeTurn !== null && tick.turn < activeTurn && "is-passed",
                tick.turn === activeTurn && "is-active",
              )}
              key={tick.turn}
              onClick={() => {
                // Picking a turn is the reader choosing where to read; auto
                // follow must not yank the window back on the next batch.
                onManualNavigate();
                const element = stepRefs.get(tick.firstStepId);
                element?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
              onBlur={() => setHoveredTick(null)}
              onFocus={(event) => showTickTip(tick, event.currentTarget)}
              onPointerEnter={(event) => showTickTip(tick, event.currentTarget)}
              onPointerLeave={() => setHoveredTick(null)}
              style={{
                left:
                  layerWidth > 0
                    ? `${PROGRESS_TICK_INSET + tick.frac * (layerWidth - 2 * PROGRESS_TICK_INSET)}px`
                    : undefined,
              }}
              type="button"
            />
          ))}
        </div>
        <div className="agent-transcript__progress-fill" ref={fillRef} />
      </div>
      <button
        aria-label="向右平移刻度"
        className={cn(
          "agent-transcript__progress-edge",
          !canShiftRight && "is-idle",
        )}
        disabled={!canShiftRight}
        onClick={() => shiftTicks(1)}
        type="button"
      >
        <ChevronRight aria-hidden="true" />
      </button>
      {hoveredTick ? (
        <div
          className="agent-transcript__progress-tip"
          role="tooltip"
          style={{ left: `${hoveredTick.left}px` }}
        >
          <strong>第 {hoveredTick.tick.turn} 轮</strong>
          <span>
            {hoveredTick.tick.count} 步 · 从 {hoveredTick.tick.sequence} 行开始
          </span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The Agent view of one run: the captured sequence rendered as the artifacts
 * an Agent produces — thinking, replies, tool results and user questions.
 * It is a pure consumer of `AgentView`; every payload still goes through the
 * shared markdown / question / related-field renderers.
 */
function AgentTranscriptView({
  view,
  selectedEventId,
  onSelectEvent,
  questionBinding,
  questionEventId,
  live,
  locateRequest,
  runDurationMs,
  runState = null,
  apiBase,
  onActiveEventChange,
  onReturnToBottom,
  todos = null,
  agentSummary = null,
  subagentGraph = null,
  statusBySessionKey,
  onOpenSession,
  onOpenSubagentTab,
  messageKey = null,
}: {
  view: AgentView;
  /** Latest captured checklist, appended after the execution steps. */
  selectedEventId: string | null;
  onSelectEvent: (eventId: string) => void;
  questionBinding: QuestionAnswerBinding | null;
  questionEventId: string | null;
  /** The run is still executing: a loading state follows the newest step. */
  live: boolean;
  /** Bumped by an explicit rail / step / pair pick, never by live follow. */
  locateRequest: number;
  /** The service base, for the image preview window's file endpoint. */
  apiBase: string;
  /** The displayed message's execution time: advancing while the run
   * executes, the recorded total once it ended; `null` when the message has
   * no clock of its own. */
  runDurationMs: number | null;
  /**
   * Why the displayed message ended the way it did. The header clock answers
   * "how long did this message run"; hovering it answers "and why did it
   * stop" — including the derived `timeout`, which no captured event records.
   */
  runState?: {
    status: TraceRunStatus;
    reason: RunTerminalReason | null;
    detail: string | null;
  } | null;
  /** This session's main / child identity, trigger, fan-out and fan-in. */
  agentSummary?: SessionAgentSummary | null;
  /** The one message graph used for step badges and fan-out/fan-in blocks. */
  subagentGraph?: SubagentMessageGraph | null;
  /** Switch to another session (child card / sibling links). */
  onOpenSession?: (sessionKey: string, eventId?: string) => void;
  /** Open a child session in the split content area's Tab instead of
   *  navigating the whole console. Falls back to `onOpenSession`. */
  onOpenSubagentTab?: (sessionKey: string, eventId?: string) => void;
  /** Active message key: scopes the status bar's Sub Agents pill to this
   *  message's spawned children. */
  messageKey?: string | null;
  /** Display status of each session, shared with the Sub Agents panel. */
  statusBySessionKey?: ReadonlyMap<string, TraceRunStatus>;
  /** The event whose card is currently at the reading line. The caller marks
   * the matching rail atom so the reader can see which atom produced what
   * they are reading. Reported only when it changes — never on every tick. */
  onActiveEventChange?: (eventId: string | null) => void;
  /**
   * Fires on the rising edge of "reader is back at the tail" — after they
   * scrolled away, then returned. This is a gesture edge, not a follow input:
   * scroll pinning still reads the live DOM via `followAfterAppend`. The parent
   * uses it to re-arm the rail's Live toggle, which is otherwise disarmed by an
   * explicit pick.
   */
  onReturnToBottom?: () => void;
  todos?: readonly TodoItem[] | null;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stepRefs = useRef(new Map<string, HTMLElement>());
  // With the floating card gone in AGENT RECORD, the question step is the
  // answer surface. A new open question is revealed once on its rising edge;
  // the ref keeps a per-second tick or a settled result from re-scrolling.
  const revealedQuestionRef = useRef<string | null>(null);
  const stepCountRef = useRef(view.steps.length);
  const chainId = view.steps[0]?.id ?? "";
  const initializedChainRef = useRef<string | null>(null);
  // The chain whose anchor has already been revealed. A message / run switch
  // reveals its anchor instantly (the whole chain is new — animating across
  // the old position is a long pointless tween); later picks in the same chain
  // keep the smooth locate.
  const locatedChainRef = useRef<string | null>(null);
  const lastLocateRef = useRef(locateRequest);
  const scrollFrameRef = useRef<number | null>(null);
  // The last *user-observed* follow posture: the scrollTop and the follow
  // verdict at the moment a real scroll event settled or a programmatic pin
  // landed. It is deliberately NOT a cached at-bottom flag: `isFollowingNewestStep`
  // reads the live DOM on every batch, but a newly appended card grows
  // `scrollHeight` and pushes the last step just below the viewport — reading
  // that post-append geometry alone makes a reader who never scrolled look
  // detached. Pairing the live verdict with "did scrollTop change since the
  // last observation?" tells an append apart from a wheel gesture without
  // latching direction. Written only from scroll events and our own pins,
  // never from a batch's re-check (which would pollute it with the very
  // geometry the guard is meant to discount).
  const followSnapshotRef = useRef({ scrollTop: 0, following: true });
  // Steps use `content-visibility: auto` with an intrinsic-size estimate; the
  // real heights only land over the frames after a message switch. One pin
  // reads the estimate and the view drifts above the tail (or leaves the
  // quick-scroll pill stuck), so a short settle loop keeps the tail pinned
  // while the reader has not taken over, then re-reads the pill.
  const settleFrameRef = useRef<number | null>(null);
  const settlingRef = useRef(false);
  // Rising-edge detector for the *gesture* of returning to the tail. Unlike a
  // cached at-bottom flag this never drives a scroll decision — it only reports
  // "the reader just came back", so the parent can re-arm its Live toggle. Starts
  // true because the first paint is pinned to the tail, not a return.
  const tailReturnRef = useRef(true);
  const onReturnToBottomRef = useRef(onReturnToBottom);
  onReturnToBottomRef.current = onReturnToBottom;
  // An explicit pick of an older step animates to a target. Until that scroll
  // settles, neither the tie-breaker nor a scroll rAF may re-arm following —
  // otherwise a streamed batch that pushes the newest step out of view yanks
  // the reader back to the tail and loses the pick.
  const explicitLocateTargetRef = useRef<number | null>(null);
  const suppressNextScrollRecordRef = useRef(false);
  // Last time the reader actually moved the scroll container. A scroll event
  // from our own pin is excluded, so it cannot masquerade as a gesture.
  const lastGestureAtRef = useRef(0);
  // The progress strip follows the newest turn only while the reader is at the
  // newest message. Panning the ticks or picking a turn hands the window back
  // to them; a real scroll to the tail (or the jump control) arms it again.
  // The ref mirrors the state so a scroll rAF reads the current posture.
  const [progressArmed, setProgressArmed] = useState(true);
  const progressArmedRef = useRef(true);
  const armProgress = useCallback(() => {
    if (progressArmedRef.current) {
      return;
    }
    progressArmedRef.current = true;
    setProgressArmed(true);
  }, []);
  const disarmProgress = useCallback(() => {
    if (!progressArmedRef.current) {
      return;
    }
    progressArmedRef.current = false;
    setProgressArmed(false);
  }, []);
  // The scroll rAF must read the current batch, not the `view.steps` captured
  // when the rAF was scheduled; a batch landing in between would otherwise
  // write a snapshot from stale geometry.
  const stepsRef = useRef(view.steps);
  stepsRef.current = view.steps;
  const liveRef = useRef(live);
  liveRef.current = live;
  // The centered pill is a position read, not a gesture latch: it answers
  // whether the newest step has left the viewport, however the reader got
  // there (wheel, programmatic locate or an explicit atom pick).
  const [showJump, setShowJump] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  // The last event reported as the reading line. Comparing before calling
  // keeps the parent's rail highlight stable across the app's one-second
  // ticks and across every scroll frame within the same step.
  const reportedActiveRef = useRef<string | null>(null);

  // Programmatic positioning: the centered affordance is derived from whether
  // the newest step is still on screen, so a programmatic scroll (pin, locate,
  // jump) is judged by the same position rule as a wheel gesture.
  const scrollToTop = useCallback(
    (element: HTMLElement, top: number, smooth = false) => {
      if (smooth) {
        // An explicit pick animates so the reader keeps their place in the
        // chain. Live pinning and streamed appends stay instant — a smooth
        // animation there would fight the re-renders of a running message.
        element.scrollTo({ top, behavior: "smooth" });
      } else {
        element.scrollTop = top;
      }
    },
    [],
  );

  const gestureQuiet = useCallback(
    () => isGestureQuiet(performance.now(), lastGestureAtRef.current),
    [],
  );

  // Record the posture after *our own* programmatic positioning. Without this
  // the next appended card sees a stale scrollTop and fails the append guard.
  const recordPinnedFollow = useCallback((following: boolean) => {
    const container = scrollRef.current;
    if (container) {
      followSnapshotRef.current = { scrollTop: container.scrollTop, following };
      // `scrollTop =` dispatches a scroll event; its rAF must not overwrite the
      // just-recorded posture with post-append geometry.
      suppressNextScrollRecordRef.current = true;
    }
  }, []);

  // The scroll handler reads layout at most once per frame: a live stream can
  // append several events a second, but a wheel gesture must not turn every
  // event into a layout read plus a render.
  const syncScrollState = useCallback((recordFollow = false) => {
    const container = scrollRef.current;
    if (!container) {
      return;
    }
    // Which atom produced the text at the reading line? Steps are in DOM
    // order, so a binary search over their tops finds the last card above the
    // line in O(log n) layout reads instead of one read per step on every
    // scroll frame of a long run.
    const readingLine = container.getBoundingClientRect().top + 28;
    const steps = stepsRef.current;
    let low = 0;
    let high = steps.length - 1;
    let activeIndex = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const element = stepRefs.current.get(steps[middle].id);
      if (!element) {
        high = middle - 1;
        continue;
      }
      if (element.getBoundingClientRect().top <= readingLine) {
        activeIndex = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    const activeEventId =
      steps[activeIndex >= 0 ? activeIndex : 0]?.eventId ?? null;
    if (activeEventId !== reportedActiveRef.current) {
      reportedActiveRef.current = activeEventId;
      onActiveEventChange?.(activeEventId);
    }
    const absoluteBottom = isAgentTranscriptAtBottom(container);
    const viewport = container.getBoundingClientRect();
    const lastStep = steps.at(-1);
    const lastElement = lastStep ? stepRefs.current.get(lastStep.id) : null;
    const stepRect = lastElement?.getBoundingClientRect() ?? null;
    const newestVisible = isFollowingNewestStep(container, viewport, stepRect);
    // Only real scroll events change the follow posture: a batch's geometry
    // re-check sees the same DOM state and would otherwise disarm / re-arm a
    // reader who never moved. Scrolling away also hands the window back, and
    // only the rising edge of "back at the absolute bottom" arms it again.
    if (
      shouldDisarmProgressFollow(
        progressArmedRef.current,
        absoluteBottom,
        recordFollow,
      )
    ) {
      disarmProgress();
    }
    if (
      shouldRearmProgressFollow(
        progressArmedRef.current,
        absoluteBottom,
        recordFollow && !tailReturnRef.current,
      )
    ) {
      armProgress();
    }
    if (recordFollow) {
      // A batch's re-check calls this with `false`, so only scroll events write
      // the snapshot. While an explicit locate animates, hold the detached
      // posture; once the target is reached, resume the live geometry verdict.
      const pendingTarget = explicitLocateTargetRef.current;
      let following = newestVisible;
      if (pendingTarget !== null) {
        if (Math.abs(container.scrollTop - pendingTarget) <= 2) {
          explicitLocateTargetRef.current = null;
        } else {
          following = false;
        }
      }
      followSnapshotRef.current = {
        scrollTop: container.scrollTop,
        following,
      };
    }
    if (absoluteBottom && !tailReturnRef.current) {
      // The reader chose to come back to the tail: report the edge once so the
      // parent can re-arm its Live toggle. A programmatic pin also lands here,
      // but the ref was already true while following, so it stays quiet.
      onReturnToBottomRef.current?.();
    }
    tailReturnRef.current = absoluteBottom;
    if (absoluteBottom) {
      // Back at the very bottom: disarm the pill and resume live pinning.
      setShowJump(false);
      setPendingCount(0);
      return;
    }
    // The pill answers one question: is the newest message still on screen?
    // Direction is irrelevant — an explicit locate to an older step, a wheel
    // down past the tail and a wheel up past it all arrive at the same state.
    // Measuring the step (not the scroll distance) keeps a tall live reply's
    // reader from being offered a jump away from the text they are reading.
    if (settlingRef.current) {
      // A chain-switch pin is still settling layout: keep the pill out of the
      // way until the settle loop re-reads the final geometry.
      setShowJump(false);
      return;
    }
    const scrollable = container.scrollHeight > container.clientHeight + 40;
    const hidden = stepRect ? latestStepHiddenOutside(viewport, stepRect) : 0;
    setShowJump(
      hidden > AGENT_SCROLL_HIDDEN_STEP_THRESHOLD &&
        (liveRef.current || scrollable),
    );
  }, [armProgress, disarmProgress, onActiveEventChange]);

  // Keep the tail pinned across the frames where content-visibility cards
  // swap their estimated height for the real one. One pin reads the estimate;
  // the browser would leave the newest step below the fold (or, with scroll
  // anchoring, even drift to the top). The loop stops as soon as the reader
  // scrolls (gesture), an explicit locate runs, or the height is stable for a
  // few frames — then the pill is re-evaluated from the final geometry.
  const settleTail = useCallback(() => {
    if (settleFrameRef.current !== null) {
      window.cancelAnimationFrame(settleFrameRef.current);
    }
    settlingRef.current = true;
    let frame = 0;
    let stable = 0;
    let lastHeight = -1;
    const tick = () => {
      settleFrameRef.current = null;
      const container = scrollRef.current;
      if (!container) {
        settlingRef.current = false;
        return;
      }
      if (explicitLocateTargetRef.current !== null || !gestureQuiet()) {
        settlingRef.current = false;
        syncScrollState();
        return;
      }
      const height = container.scrollHeight;
      if (height === lastHeight) {
        stable += 1;
      } else {
        stable = 0;
        lastHeight = height;
      }
      if (
        followSnapshotRef.current.following &&
        height - container.scrollTop - container.clientHeight > 1
      ) {
        scrollToTop(container, height);
        recordPinnedFollow(true);
      }
      frame += 1;
      if (stable >= 6 || frame >= 90) {
        settlingRef.current = false;
        syncScrollState();
        return;
      }
      settleFrameRef.current = window.requestAnimationFrame(tick);
    };
    settleFrameRef.current = window.requestAnimationFrame(tick);
  }, [gestureQuiet, recordPinnedFollow, scrollToTop, syncScrollState]);

  // One stable registration callback for every card: an inline closure per
  // row would defeat the memo above on every render.
  const registerStep = useCallback(
    (stepId: string, element: HTMLElement | null) => {
      if (element) {
        stepRefs.current.set(stepId, element);
      } else {
        stepRefs.current.delete(stepId);
      }
    },
    [],
  );

  const handleScroll = useCallback(() => {
    if (scrollFrameRef.current !== null) {
      return;
    }
    scrollFrameRef.current = window.requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      // A pin we just wrote owns this scroll event; recording it would replace
      // the pin's posture with geometry we deliberately discounted.
      const record = !suppressNextScrollRecordRef.current;
      suppressNextScrollRecordRef.current = false;
      if (record) {
        lastGestureAtRef.current = performance.now();
      }
      syncScrollState(record);
    });
  }, [syncScrollState]);

  useEffect(
    () => () => {
      if (scrollFrameRef.current !== null) {
        window.cancelAnimationFrame(scrollFrameRef.current);
      }
      if (settleFrameRef.current !== null) {
        window.cancelAnimationFrame(settleFrameRef.current);
        settleFrameRef.current = null;
      }
      settlingRef.current = false;
    },
    [],
  );

  // Memoized: the selection lookup walks every step on each call, and the
  // root's once-per-second `now` tick re-renders this component while a run
  // executes — a silent long run must not pay the walk per tick.
  const targetStep = useMemo(
    () =>
      view.steps.find(
        (step) =>
          (step.kind === "reply"
            ? step.eventIds.includes(selectedEventId ?? "")
            : false) || step.eventId === selectedEventId,
      ),
    [view.steps, selectedEventId],
  );

  // Opening the overlay (or switching to another run's chain) must land on the
  // newest step, not the oldest line. Without a real scroll a long thread
  // opens at the top while the follow rule would claim the reader is at the
  // bottom — new steps would then be appended below the fold and the "no pill
  // while at the bottom" rule would describe a position the reader never saw.
  // Pin before paint so the first frame already shows the tail.
  useLayoutEffect(() => {
    if (initializedChainRef.current === chainId) {
      return;
    }
    initializedChainRef.current = chainId;
    const container = scrollRef.current;
    if (container) {
      scrollToTop(container, container.scrollHeight);
    }
    recordPinnedFollow(true);
    explicitLocateTargetRef.current = null;
    // A new chain starts at the tail; do not report a return edge from a chain
    // the reader had scrolled away from.
    tailReturnRef.current = true;
    stepCountRef.current = view.steps.length;
    armProgress();
    setShowJump(false);
    setPendingCount(0);
    // The first pin reads estimated card heights; keep the tail pinned while
    // the new chain lays out, then decide the quick-scroll pill from reality.
    settleTail();
  }, [armProgress, chainId, scrollToTop, recordPinnedFollow, settleTail]);

  // New steps while reading history are counted, never inserted under the
  // reader's scroll position. At the bottom the view stays pinned to the end.
  // A shorter chain (replay cursor back, a prefix break folding snapshots
  // into fewer steps) invalidates the count: the pill must not keep offering
  // "N new messages" that no longer exist.
  //
  // The pin re-runs on every batch while following, even when the step count
  // is unchanged: a streamed snapshot merges into the existing reply step, so
  // the content grows below the fold with no new step to count it. The follow
  // decision is read live from the DOM (`isFollowingNewestStep`), never from a
  // cached flag — a batch landing between a wheel gesture and its rAF must not
  // undo the reader's in-flight scroll. The snapshot is only a tie-breaker for
  // the *other* direction: a newly appended card grows the content and moves
  // the last step below the edge, which is growth, not a reader who scrolled.
  useLayoutEffect(() => {
    const count = view.steps.length;
    const previous = stepCountRef.current;
    stepCountRef.current = count;
    if (count < previous) {
      setPendingCount(0);
      return;
    }
    const container = scrollRef.current;
    if (!container) {
      return;
    }
    const viewport = container.getBoundingClientRect();
    const lastStep = view.steps.at(-1);
    const lastElement = lastStep ? stepRefs.current.get(lastStep.id) : null;
    const following = isFollowingNewestStep(
      container,
      viewport,
      lastElement?.getBoundingClientRect() ?? null,
    );
    // A reader scrolling through history must keep their place: a batch only
    // pins the view to the tail when the reader is actually at the bottom.
    // `isFollowingNewestStep` is generous for a tall last reply (its tail can
    // sit in the viewport while the reader is well above the content's end),
    // so gate on the strict bottom test; the tie-breaker still covers content
    // growth under a reader who never scrolled.
    const atBottom = isAgentTranscriptAtBottom(container);
    const shouldFollow =
      explicitLocateTargetRef.current === null &&
      gestureQuiet() &&
      (atBottom ||
        followAfterAppend(
          following && atBottom,
          container.scrollTop,
          followSnapshotRef.current,
        ));
    if (!shouldFollow) {
      if (count > previous) {
        setPendingCount((current) => current + (count - previous));
      }
      return;
    }
    scrollToTop(container, container.scrollHeight);
    recordPinnedFollow(true);
    // Reset synchronously instead of waiting for the scroll event's rAF:
    // the pill must never flash between the new step landing and the pin.
    syncScrollState();
  }, [view.steps, scrollToTop, syncScrollState, recordPinnedFollow, gestureQuiet]);

  // Re-evaluate the affordance after the append pin above, never before it:
  // a newly appended step sits below the viewport until that pin runs, so a
  // layout read here first would read a mid-chain position and turn a live
  // follow into a "N new messages" pill on every streamed batch. The run can
  // also finish while the reader is up the chain; this covers that case too.
  // The append pin above is a layout effect too: re-reading the position in a
  // passive effect let one frame paint the new step below the fold with the
  // pill already armed. Now the pin and this check commit before paint.
  useLayoutEffect(() => {
    syncScrollState();
  }, [live, syncScrollState]);

  useEffect(() => {
    if (!selectedEventId || !targetStep) {
      return;
    }
    const explicit = locateRequest !== lastLocateRef.current;
    lastLocateRef.current = locateRequest;
    const container = scrollRef.current;
    if (!container) {
      return;
    }
    // Live follow advances the selection on every event. An explicit pick
    // always locates; a follow advance must not steal a reader who scrolled
    // back through the chain — the follow decision is read live from the DOM
    // (`isFollowingNewestStep`), not from the cached flag, so a batch landing
    // between a wheel gesture and its rAF cannot undo the reader's scroll.
    const viewport = container.getBoundingClientRect();
    const lastStep = view.steps.at(-1);
    const lastElement = lastStep ? stepRefs.current.get(lastStep.id) : null;
    const live = isFollowingNewestStep(
      container,
      viewport,
      lastElement?.getBoundingClientRect() ?? null,
    );
    const following =
      explicitLocateTargetRef.current === null &&
      gestureQuiet() &&
      followAfterAppend(
        live,
        container.scrollTop,
        followSnapshotRef.current,
      );
    if (!explicit && !following) {
      return;
    }
    const element = stepRefs.current.get(targetStep.id);
    // Locating the *newest* step is the same as jumping to the bottom: the
    // reader wants the tail on screen, and pinning the step's top 12px down
    // would leave a blank gap under it while the run keeps appending. Scroll
    // to the absolute bottom instead so the newest message lands flush with
    // the bottom edge and live follow can resume from there.
    const isLastStep =
      view.steps.length > 0 && view.steps.at(-1)?.id === targetStep.id;
    if (!explicit && !isLastStep) {
      // A live advance whose newest event resolves into an older (merged)
      // step must never move the view: scrolling up to it disarmed follow
      // with no gesture and stranded the reader mid-list. The append pin
      // owns the bottom; only an explicit pick locates an older step.
      return;
    }
    if (isLastStep || !element) {
      // A live advance (not an explicit pick) to the newest step must not
      // yank the reader to the tail unless they are actually at the bottom.
      // `isFollowingNewestStep` is generous for a tall last reply: its tail
      // can sit in the viewport while the reader is far above the content's
      // end, so a small down-scroll that brings the step's top edge into
      // view would otherwise re-arm follow and the very next batch would
      // jump the view to the tail. Gate on the strict bottom test so a
      // reader scrolling through history keeps their place; only an
      // explicit jump re-arms.
      if (!explicit && !isAgentTranscriptAtBottom(container)) {
        explicitLocateTargetRef.current = null;
        return;
      }
      // Only an *explicit* jump to the newest message re-arms the progress
      // strip: the pin is programmatic, but the reader chose the tail. A
      // silent live advance must never re-arm here — this effect re-runs on
      // every streamed batch while the reader stays pinned, so an
      // unconditional armProgress() would yank the tick window back to the
      // newest tick the moment the reader panned it left by hand (the left
      // pan read as a no-slide). A real scroll back to the bottom re-arms
      // through shouldRearmProgressFollow; a batch's geometry re-check never
      // changes the posture.
      if (explicit && isLastStep) {
        armProgress();
      }
      explicitLocateTargetRef.current = null;
      const instant = locatedChainRef.current !== chainId;
      locatedChainRef.current = chainId;
      scrollToTop(container, container.scrollHeight, explicit && !instant);
      recordPinnedFollow(true);
      if (!explicit) {
        syncScrollState();
      }
      return;
    }
    // An older step (always an explicit pick here): align its top near the
    // container top so the reader sees it in context. The pick animates and
    // disarms follow — the reader chose a place in history, and the next
    // syncScrollState read reports the detached position to the pill.
    const top =
      element.getBoundingClientRect().top -
      container.getBoundingClientRect().top +
      container.scrollTop;
    const target = Math.max(0, top - 12);
    // Hold the detached posture until this animated target is reached: a
    // streamed batch during the tween must not be read as "still following".
    explicitLocateTargetRef.current = target;
    const instant = locatedChainRef.current !== chainId;
    locatedChainRef.current = chainId;
    scrollToTop(container, target, explicit && !instant);
    recordPinnedFollow(false);
    if (!explicit) {
      syncScrollState();
    }
  }, [
    selectedEventId,
    targetStep?.id,
    view.steps,
    chainId,
    locateRequest,
    scrollToTop,
    syncScrollState,
    recordPinnedFollow,
    gestureQuiet,
    armProgress,
  ]);

  // A live question is the one thing here that demands the reader's hand:
  // topology / trajectory float its card, AGENT RECORD answers inline. Reveal
  // the matching step once when a new open question appears, so it is never
  // left below the fold while the run waits for an answer. A reader who has
  // scrolled away keeps their place — this only runs on the rising edge of a
  // genuinely new, answerable question.
  const questionIsLive = Boolean(
    questionEventId && questionBinding && !questionBinding.result && !questionBinding.readOnly,
  );
  useEffect(() => {
    if (!questionIsLive || !questionEventId) {
      revealedQuestionRef.current = null;
      return;
    }
    if (revealedQuestionRef.current === questionEventId) {
      return;
    }
    const step = view.steps.find(
      (candidate) => candidate.kind === "question" && candidate.eventId === questionEventId,
    );
    const element = step ? stepRefs.current.get(step.id) : null;
    const container = scrollRef.current;
    if (!element || !container) {
      return;
    }
    revealedQuestionRef.current = questionEventId;
    // Let a reader who scrolled back through history stay there; only a
    // reader already near the tail is brought to the new question.
    if (!isAgentTranscriptAtBottom(container) && !isFollowingNewestStep(
      container,
      container.getBoundingClientRect(),
      stepRefs.current.get(view.steps.at(-1)?.id ?? "")?.getBoundingClientRect() ?? null,
    )) {
      return;
    }
    const top =
      element.getBoundingClientRect().top -
      container.getBoundingClientRect().top +
      container.scrollTop;
    explicitLocateTargetRef.current = Math.max(0, top - 12);
    scrollToTop(container, explicitLocateTargetRef.current, true);
    recordPinnedFollow(false);
  }, [
    questionIsLive,
    questionEventId,
    view.steps,
    scrollToTop,
    recordPinnedFollow,
  ]);

  // The head chip is a compact status, not a transcript: the full question
  // already lives on the step card one click away. Keep it short — a long
  // summary made the head overflow and pushed the stat chips off the row.
  // The verbatim text stays on `title`, so a hover still reveals what is
  // being asked without widening the chip.
  const questionSummary = useMemo(() => {
    const step = view.steps.find(
      (candidate) =>
        candidate.kind === "question" && candidate.eventId === questionEventId,
    );
    const text =
      step?.kind === "question" ? userQuestionSummary(step.payload) : "";
    return text.length > 14 ? `${text.slice(0, 14)}…` : text || "有提问等待回答";
  }, [view.steps, questionEventId]);

  // Unlike the one-shot reveal above, the chip is an explicit reader pick:
  // select the live question through the same path a step card uses. The
  // parent bumps the locate token, so the existing explicit-locate effect
  // lands on the question and the strict inspector binding follows it — no
  // second scroll rule and no chance of answering a different question.
  const locateQuestion = useCallback(() => {
    if (questionEventId) {
      onSelectEvent(questionEventId);
    }
  }, [questionEventId, onSelectEvent]);

  const jumpToLatest = useCallback(() => {
    const container = scrollRef.current;
    if (!container) {
      return;
    }
    armProgress();
    explicitLocateTargetRef.current = null;
    // An explicit jump owns the tail even if a wheel gesture just happened.
    lastGestureAtRef.current = 0;
    scrollToTop(container, container.scrollHeight);
    recordPinnedFollow(true);
    setShowJump(false);
    setPendingCount(0);
    settleTail();
  }, [armProgress, scrollToTop, recordPinnedFollow, settleTail]);

  // The transcript renders one card per run event — with a 20k-event run the
  // per-second root re-render used to re-diff the whole list while nothing
  // had changed. Memoize the element array on its batch-stable inputs: the
  // tick's re-render then reuses identical child elements and React bails
  // out per card (each card's content is recorded data; the advancing clock
  // lives in the head's RunClockChip, outside this list).
  // Message cards are not stamped with their own agent role; only a step
  // that crosses agents (a delegated child message or a SubagentStart/Stop
  // handoff inside the main timeline) carries the communicating-agent mark.
  const readingAsMain = (agentSummary?.identity.role ?? "main") === "main";
  const openChild = onOpenSubagentTab ?? onOpenSession;
  const stepCards = useMemo(
    () =>
      view.steps.map((step) => (
        <StepCard
          key={step.id}
          step={step}
          selected={step.id === targetStep?.id}
          apiBase={apiBase}
          onSelectEvent={onSelectEvent}
          onLocate={onSelectEvent}
          questionBinding={questionBinding}
          questionIsCurrent={
            step.kind === "question" && step.eventId === questionEventId
          }
          registerStep={registerStep}
          showCrossAgentMarks={readingAsMain}
          subagentGraph={subagentGraph}
          onOpenSession={openChild}
        />
      )),
    [
      view.steps,
      targetStep?.id,
      apiBase,
      onSelectEvent,
      questionBinding,
      questionEventId,
      registerStep,
      readingAsMain,
      subagentGraph,
      openChild,
    ],
  );

  // Header stat chips double as jump affordances: hovering names the steps
  // behind the count, clicking lands on the first of them. Derived from the
  // one projection — no second classification of the step kinds.
  const statGroups = useMemo(() => {
    const groups: Record<
      "thinking" | "reply" | "question" | "event",
      readonly AgentStep[]
    > = {
      thinking: view.steps.filter((step) => step.kind === "thinking"),
      reply: view.steps.filter((step) => step.kind === "reply"),
      question: view.steps.filter((step) => step.kind === "question"),
      event: view.steps.filter((step) => step.kind === "event"),
    };
    const turnSteps = [...view.steps].sort(
      (left, right) => left.turn - right.turn,
    );
    return { ...groups, turn: turnSteps };
  }, [view.steps]);
  const [openStat, setOpenStat] = useState<string | null>(null);
  // One close timer for every chip: a per-instance timer cannot be cancelled
  // by the chip the pointer moved onto, and DOM fires pointerenter(next)
  // before pointerleave(previous) — the previous chip's timer then closed the
  // card the next chip had just opened (the flash-then-dead hover). Opening
  // any chip cancels the shared timer; leaving schedules it again, so the
  // 140ms gap stays reachable but can never close a newer card.
  const statCloseTimerRef = useRef<number | null>(null);
  const openStatChip = useCallback((name: string) => {
    if (statCloseTimerRef.current !== null) {
      window.clearTimeout(statCloseTimerRef.current);
      statCloseTimerRef.current = null;
    }
    setOpenStat(name);
  }, []);
  const scheduleStatChipClose = useCallback(() => {
    if (statCloseTimerRef.current !== null) {
      window.clearTimeout(statCloseTimerRef.current);
    }
    statCloseTimerRef.current = window.setTimeout(() => {
      statCloseTimerRef.current = null;
      setOpenStat(null);
    }, 140);
  }, []);
  useEffect(
    () => () => {
      if (statCloseTimerRef.current !== null) {
        window.clearTimeout(statCloseTimerRef.current);
      }
    },
    [],
  );

  return (
    <div className="agent-transcript">
      <div className="agent-transcript__head">
        {runDurationMs !== null ? (
          <RunClockChip
            durationMs={runDurationMs}
            live={live}
            state={runState}
          />
        ) : null}
        {/* The head is the one piece of the Agent view that stays put while
            the chain scrolls. A live question therefore announces itself here
            with its own text: a reader in collapsed history sees the question
            immediately, and one click lands on its answer surface. */}
        {questionIsLive ? (
          <button
            className={cn(
              "agent-transcript__question-chip",
              questionBinding?.pending && "is-pending",
            )}
            onClick={locateQuestion}
            title={`${questionBinding?.pending ? "回答提交中" : "定位到待回答的提问"}：${questionSummary}`}
            type="button"
          >
            {questionBinding?.pending ? (
              <LoaderCircle aria-hidden="true" className="animate-spin" />
            ) : (
              <HelpCircle aria-hidden="true" />
            )}
            <span className="agent-transcript__question-chip-label">
              {questionBinding?.pending ? "提交中" : "待回答"}
            </span>
            <span className="agent-transcript__question-chip-text">
              {questionSummary}
            </span>
          </button>
        ) : null}
        <StatChip
          icon={<Lightbulb aria-hidden="true" className="agent-transcript__stat-icon" />}
          name="thinking"
          label={`${view.stats.thinking} 思考`}
          steps={statGroups.thinking}
          open={openStat === "thinking"}
          onOpen={openStatChip}
          onLeave={scheduleStatChipClose}
          onJump={onSelectEvent}
        />
        <StatChip
          icon={<MessageSquare aria-hidden="true" className="agent-transcript__stat-icon" />}
          name="reply"
          label={`${view.stats.replies} 回复`}
          steps={statGroups.reply}
          open={openStat === "reply"}
          onOpen={openStatChip}
          onLeave={scheduleStatChipClose}
          onJump={onSelectEvent}
        />
        <StatChip
          icon={<HelpCircle aria-hidden="true" className="agent-transcript__stat-icon" />}
          name="question"
          label={`${view.stats.questions} 提问`}
          steps={statGroups.question}
          open={openStat === "question"}
          onOpen={openStatChip}
          onLeave={scheduleStatChipClose}
          onJump={onSelectEvent}
        />
        <StatChip
          icon={<Repeat aria-hidden="true" className="agent-transcript__stat-icon" />}
          name="turn"
          label={`${view.stats.turns} 轮`}
          steps={statGroups.turn}
          open={openStat === "turn"}
          onOpen={openStatChip}
          onLeave={scheduleStatChipClose}
          onJump={onSelectEvent}
        />
        <StatChip
          icon={<Activity aria-hidden="true" className="agent-transcript__stat-icon" />}
          name="event"
          label={`${view.stats.events} 事件`}
          steps={statGroups.event}
          open={openStat === "event"}
          onOpen={openStatChip}
          onLeave={scheduleStatChipClose}
          onJump={onSelectEvent}
        />
        {view.stats.snapshotsMerged > 0 ? (
          <span className="agent-transcript__stat is-merged">
            <Layers aria-hidden="true" className="agent-transcript__stat-icon" />
            <span className="agent-transcript__stat-text">
              {view.stats.snapshotsMerged} 个流式快照已合并
            </span>
          </span>
        ) : null}
      </div>
      {view.diagnostics.length ? (
        <div className="agent-transcript__diagnostics" role="status">
          {view.diagnostics.map((diagnostic) => (
            <p key={diagnostic.id}>
              <AlertCircle aria-hidden="true" />
              {diagnostic.message}
            </p>
          ))}
        </div>
      ) : null}
      {/* The progress strip sits directly under the header — it reads as part
          of the view's chrome, not as a floating bar over the list's end. */}
      <ChainProgress
        armed={progressArmed}
        live={live}
        onManualNavigate={disarmProgress}
        scrollRef={scrollRef}
        stepRefs={stepRefs.current}
        steps={view.steps}
      />
      <div className="agent-transcript__surface">
        <div
          className="agent-transcript__scroll"
          onScroll={handleScroll}
          // Wheel / touch land before the scroll event's rAF, so the gate sees
          // the gesture even when a streamed batch commits in that same frame.
          onWheel={() => { lastGestureAtRef.current = performance.now(); }}
          onTouchStart={() => { lastGestureAtRef.current = performance.now(); }}
          onKeyDown={(event) => {
            if (SCROLL_KEYS.has(event.key)) {
              lastGestureAtRef.current = performance.now();
            }
          }}
          ref={scrollRef}
        >
          {view.steps.length ? (
            stepCards
          ) : (
            <p className="payload-surface__empty">这次运行还没有可呈现的事件。</p>
          )}
        </div>
        <div className="agent-transcript__status-bar">
          {/* Fixed vertical stack: the jump / quick-scroll control on top,
              the todos pill underneath. Exactly two controls — nothing
              else — and both stay pinned to the surface while the step
              list scrolls. */}
          <div className="agent-transcript__status-bar-row">
            {live && !showJump ? (
              <div
                aria-live="polite"
                className="agent-transcript__pending"
                role="status"
              >
                <LoaderCircle aria-hidden="true" className="animate-spin" />
                <span>正在等待新消息…</span>
              </div>
            ) : showJump ? (
              <button
                className={cn("agent-transcript__jump", !live && "is-settled")}
                onClick={jumpToLatest}
                type="button"
              >
                {live ? (
                  <>
                    <LoaderCircle aria-hidden="true" className="animate-spin" />
                    <span>
                      {pendingCount > 0
                        ? `回到最新 · ${pendingCount} 条新消息`
                        : "回到最新消息"}
                    </span>
                    <ArrowDown aria-hidden="true" />
                  </>
                ) : (
                  <>
                    <ChevronsDown aria-hidden="true" />
                    <span>快速滚动到底部</span>
                  </>
                )}
              </button>
            ) : null}
          </div>
          <div className="agent-transcript__status-bar-row">
            <AgentTodoPanel items={todos} executing={live} />
            {agentSummary && subagentGraph ? (
              <AgentCommunicationPanel
                graph={subagentGraph}
                messageKey={messageKey}
                onOpenSession={openChild}
                statusBySessionKey={statusBySessionKey}
                summary={agentSummary}
              />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * A Stop step keeps the host's own closing note beside the exception badge.
 * `mode` reads as the recorded token (never a translated status) and the
 * response is one OR chain — preview, full text, legacy message — so a failed
 * Stop still shows what the model last said. Rendered in the card itself: the
 * reader should not need a LOG row or the inspector to see why a turn ended.
 */
function StopSummaryBlock({
  stop,
  showResponse,
}: {
  stop: StopSummary;
  /** A reply step already renders this text as its body — don't repeat it. */
  showResponse: boolean;
}) {
  if (!stop.mode && !(showResponse && stop.response)) {
    return null;
  }
  return (
    <div className="agent-step__stop-summary">
      {stop.mode ? (
        <span className="agent-step__stop-field">
          <b>MODE</b>
          <code>{stop.mode}</code>
        </span>
      ) : null}
      {showResponse && stop.response ? (
        <span className="agent-step__stop-field">
          <b>RESPONSE</b>
          <span className="agent-step__stop-response">{stop.response}</span>
        </span>
      ) : null}
    </div>
  );
}

/**
 * The run's current todo checklist as a compact pill beside the message-status
 * pill, with a floating panel holding the full checklist. Clicking outside
 * closes it; scrolling the page never does. The button text follows the todo
 * execution state (待办 / 处理中 / 已完成) and stays on historical messages too.
 */
/**
 * The TODOS popover body: sticky header with the completion count plus the
 * checklist. Shared by the AGENT RECORD status-bar pill and the bottom Agent
 * tray popover so both surfaces read and behave identically.
 */
export function TodoPopoverBody({
  items,
}: {
  items: readonly TodoItem[];
}) {
  const total = items.length;
  const completed = items.filter((item) => item.status === "completed").length;
  return (
    <>
      <div className="agent-transcript__todos-head">
        <span className="agent-transcript__todos-title">TODOS</span>
        <span className="agent-transcript__todos-count">
          {completed}/{total} 已完成
        </span>
      </div>
      <TodoChecklist items={items} />
    </>
  );
}

function AgentTodoPanel({
  items,
  executing,
}: {
  items: readonly TodoItem[] | null;
  executing: boolean;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const total = items?.length ?? 0;
  const completed = items?.filter((item) => item.status === "completed").length ?? 0;
  const inProgress = items?.filter((item) => item.status === "in_progress").length ?? 0;
  const allDone = total > 0 && completed === total;

  useEffect(() => {
    if (!open) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!anchorRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!total || !items) {
    return null;
  }
  const label = allDone
    ? `已完成 ${completed}/${total}`
    : inProgress > 0
      ? `处理中 ${completed}/${total}`
      : `待办 ${total - completed}/${total}`;
  return (
    <div className="agent-transcript__todos-anchor" ref={anchorRef}>
      <button
        aria-expanded={open}
        className={cn("agent-transcript__todos-pill", allDone && "is-done")}
        onClick={() => setOpen((current) => !current)}
        title={executing ? "查看当前待办清单" : "查看本条消息的待办清单"}
        type="button"
      >
        {allDone ? (
          <CheckCircle2 aria-hidden="true" />
        ) : inProgress > 0 ? (
          <LoaderCircle aria-hidden="true" className="animate-spin" />
        ) : (
          <ListTodo aria-hidden="true" />
        )}
        <span>{label}</span>
      </button>
      {open ? (
        <section className="agent-transcript__todos-popover" aria-label="当前任务清单">
          <TodoPopoverBody items={items} />
        </section>
      ) : null}
    </div>
  );
}

/**
 * Memoized: the transcript is the most expensive subtree in the console (one
 * card per captured step). Its props come from the payload document, which is
 * rebuilt per stream batch but never on the per-second clock or a hover — so a
 * shallow compare keeps every unrelated tick out of this tree.
 */
export const AgentTranscript = memo(AgentTranscriptView);

function MessagePassView({
  pass,
  pending = false,
}: {
  pass: MessageDataPass | null;
  pending?: boolean;
}) {
  if (!pass) {
    return (
      <span className="agent-flow-pass is-empty">
        {pending ? "等待返回（未捕获 SubagentStop）" : "未捕获"}
      </span>
    );
  }
  return (
    <span className="agent-flow-pass" data-pass-source={pass.source}>
      {pass.text ? (
        <span className="agent-flow-pass__text">{pass.text}</span>
      ) : null}
      {pass.fields.map((field) => (
        <span className="agent-flow-pass__field" key={field.label}>
          <em>{field.label}</em>
          <span>{field.value}</span>
        </span>
      ))}
      {!pass.text && pass.fields.length === 0 ? (
        <span>仅捕获到归因键</span>
      ) : null}
      <span className="agent-flow-pass__source">{pass.source}</span>
    </span>
  );
}

/** The communication data as a structured JSON payload — what was actually
 *  handed between main and child, keys and values, not a prose summary. */
function MessageStructureView({
  link,
  pass,
  rounds,
  pending = false,
}: {
  link: SubagentMessageLink;
  pass: MessageDataPass | null;
  rounds: readonly MessageDataPass[];
  pending?: boolean;
}) {
  const list = rounds.length > 0 ? rounds : pass ? [pass] : [];
  if (list.length === 0) {
    return (
      <span className="agent-flow-pass is-empty">
        {pending ? "等待返回（未捕获 SubagentStop）" : "未捕获"}
      </span>
    );
  }
  return (
    <span className="agent-flow-structure-list">
      {list.map((item, index) => {
        const structure: Record<string, string> = {};
        if (link.parentSessionId) {
          structure.parentSessionId = link.parentSessionId;
        }
        if (link.childSessionId) {
          structure.subagentSessionId = link.childSessionId;
        }
        if (link.name) {
          structure.subagentAgent = link.name;
        }
        if (link.handle) {
          structure.subagentHandle = link.handle;
        }
        if (item.text) {
          const key =
            item.source === "spawn" || item.source === "child-prompt"
              ? "prompt"
              : "result";
          structure[key] = item.text;
        }
        for (const field of item.fields) {
          structure[field.label] = field.value;
        }
        return (
          <span className="agent-flow-structure" key={item.eventId ?? index}>
            {list.length > 1 ? (
              <em className="agent-flow-structure__index">#{index + 1}</em>
            ) : null}
            <div className="agent-flow-structure__json">
              <JsonViewer compact value={structure} />
            </div>
          </span>
        );
      })}
    </span>
  );
}

function SubagentFlowBlock({
  graph,
  kind,
  link,
  onOpenSession,
}: {
  graph: SubagentMessageGraph;
  kind: "fanout" | "fanin";
  link: SubagentMessageLink;
  onOpenSession: ((sessionKey: string, eventId?: string) => void) | undefined;
}) {
  const siblings = (
    link.parentMessageKey
      ? graph.byParentMessageKey.get(link.parentMessageKey)?.outbound
      : graph.byParentSessionKey.get(link.parentSessionKey ?? "")
  ) ?? [link];
  const returned = siblings.filter((item) => item.returned);
  const correlationFields = linkCorrelationFields(link);
  const childKey = link.childSessionKey;
  return (
    <section
      aria-label={kind === "fanout" ? "FAN-OUT 派发关系" : "FAN-IN 回收关系"}
      className={cn("agent-flow-block", `is-${kind}`)}
      data-flow-kind={kind}
    >
      <header className="agent-flow-block__head">
        <span className="agent-flow-block__badge">
          {kind === "fanout"
            ? `FAN-OUT ${describeSubagentFanout(link)}`
            : `FAN-IN ${describeSubagentFanin(link)}`}
        </span>
        <span className="agent-flow-block__route">
          <b>MAIN · {link.parentName ?? "主 Agent"}</b>
          <span aria-hidden="true">{kind === "fanout" ? "→" : "←"}</span>
          <b>
            SUB AGENT · {link.name}
            {link.handle ? ` · ${link.handle}` : ""}
          </b>
        </span>
        {childKey && onOpenSession ? (
          <button
            className="agent-flow-block__open"
            onClick={() => onOpenSession(childKey)}
            type="button"
          >
            打开子会话
          </button>
        ) : null}
      </header>
      <dl className="agent-flow-block__grid">
        {/* Wide rows first: the trigger and the identity correlation read as
            sentences; the four data cells then pair off in stable two-column
            rows (never the old auto-fit layout that scattered the tall JSON
            cells into whatever column was left over). */}
        <div className="agent-flow-block__cell is-wide">
          <dt>TRIGGERED BY</dt>
          <dd>{describeSubagentTrigger(link)}</dd>
        </div>
        <div className="agent-flow-block__cell is-wide">
          <dt>CORRELATION</dt>
          <dd>
            {correlationFields.length ? (
              <dl className="agent-flow-block__correlation">
                {correlationFields.map((field) => (
                  <div className="agent-flow-block__correlation-row" key={field.label}>
                    <dt>{field.label}</dt>
                    <dd>{field.value}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <span className="agent-flow-pass is-empty">未记录</span>
            )}
          </dd>
        </div>
        {/* FAN-OUT / FAN-IN read as full-width rows: an icon + label + what
            it means + count, then one consistently-numbered chip per child
            (same fan-out index on both rows) with its state glyph. */}
        <div className="agent-flow-block__cell is-wide is-flow">
          <dt
            className="agent-flow-block__label"
            title="FAN-OUT：主 Agent 派发给子 Agent 的批次与子任务位置"
          >
            <GitFork aria-hidden="true" />
            <span>FAN-OUT</span>
            <em>派发 · 主 → 子</em>
            <b className="agent-flow-block__count">
              {siblings.length} 个子 Agent
            </b>
          </dt>
          <dd className="agent-flow-block__chips">
            {siblings.map((item) => (
              <span
                className={cn(
                  "agent-flow-block__chip is-flow-chip",
                  item.returned ? "is-returned" : "is-pending",
                )}
                key={item.key}
                title={`${item.description || item.name} · ${item.name}${
                  item.handle ? ` · ${item.handle}` : ""
                } · FAN-OUT ${describeSubagentFanout(item)}`}
              >
                <b className="agent-flow-block__chip-index">
                  {item.fanout.index}
                </b>
                <span className="agent-flow-block__chip-name">
                  {item.name}
                </span>
                <em className="agent-flow-block__chip-total">
                  /{item.fanout.total}
                </em>
              </span>
            ))}
          </dd>
        </div>
        <div className="agent-flow-block__cell is-wide is-flow">
          <dt
            className="agent-flow-block__label"
            title="FAN-IN：子 Agent 回传结果的回收情况（已返回 / 待返回）"
          >
            <GitMerge aria-hidden="true" />
            <span>FAN-IN</span>
            <em>回收 · 子 → 主</em>
            <b className="agent-flow-block__count">
              {returned.length}/{siblings.length} 已返回
            </b>
          </dt>
          <dd className="agent-flow-block__chips">
            {siblings.map((item) =>
              item.returned ? (
                <span
                  className="agent-flow-block__chip is-returned is-flow-chip"
                  key={item.key}
                  title={`${item.description || item.name} · FAN-IN ${describeSubagentFanin(item)}`}
                >
                  <CheckCircle2
                    aria-hidden="true"
                    className="agent-flow-block__chip-state"
                  />
                  <b className="agent-flow-block__chip-index">
                    {item.fanout.index}
                  </b>
                  <span className="agent-flow-block__chip-name">
                    {item.name}
                  </span>
                  <em className="agent-flow-block__chip-total">
                    /{item.fanout.total}
                  </em>
                </span>
              ) : (
                <span
                  className="agent-flow-block__chip is-pending is-flow-chip"
                  key={item.key}
                  title={`${item.description || item.name} · 未捕获 SubagentStop（待返回）`}
                >
                  <Hourglass
                    aria-hidden="true"
                    className="agent-flow-block__chip-state"
                  />
                  <b className="agent-flow-block__chip-index">
                    {item.fanout.index}
                  </b>
                  <span className="agent-flow-block__chip-name">
                    {item.name}
                  </span>
                  <em className="agent-flow-block__chip-total">
                    /{item.fanout.total}
                  </em>
                  <span className="agent-flow-block__chip-note">待返回</span>
                </span>
              ),
            )}
          </dd>
        </div>
        <div className="agent-flow-block__cell is-wide is-data">
          <dt
            className="agent-flow-block__label"
            title="DATA TO CHILD：主 Agent 下发给子 Agent 的输入数据（prompt / 触发载荷）"
          >
            <ArrowDownToLine aria-hidden="true" />
            <span>DATA TO CHILD</span>
            <em>下发数据 · 主 → 子</em>
          </dt>
          <dd>
            <MessageStructureView
              link={link}
              pass={link.outbound}
              rounds={link.outboundRounds}
            />
          </dd>
        </div>
        <div className="agent-flow-block__cell is-wide is-data">
          <dt
            className="agent-flow-block__label"
            title="DATA FROM CHILD：子 Agent 回传给主 Agent 的输出数据（result）"
          >
            <ArrowUpFromLine aria-hidden="true" />
            <span>DATA FROM CHILD</span>
            <em>回传数据 · 子 → 主</em>
          </dt>
          <dd>
            <MessageStructureView
              link={link}
              pass={link.inbound}
              pending={!link.returned}
              rounds={link.inboundRounds}
            />
          </dd>
        </div>
      </dl>
    </section>
  );
}

const StepCard = memo(function StepCard({
  step,
  selected,
  apiBase,
  onSelectEvent,
  onLocate,
  questionBinding,
  questionIsCurrent,
  registerStep,
  showCrossAgentMarks,
  subagentGraph,
  onOpenSession,
}: {
  step: AgentStep;
  selected: boolean;
  apiBase: string;
  onSelectEvent: (eventId: string) => void;
  onLocate: (eventId: string) => void;
  questionBinding: QuestionAnswerBinding | null;
  questionIsCurrent: boolean;
  registerStep: (stepId: string, element: HTMLElement | null) => void;
  /** Reading the main timeline: cross-agent messages carry the child mark. */
  showCrossAgentMarks: boolean;
  subagentGraph: SubagentMessageGraph | null;
  onOpenSession: ((sessionKey: string, eventId?: string) => void) | undefined;
}) {
  const onSelect = () => onSelectEvent(step.eventId);
  const register = (element: HTMLElement | null) =>
    registerStep(step.id, element);
  const subagentLink =
    step.subagent && subagentGraph
      ? subagentGraph.byOrigin.get(step.subagent.origin) ??
        (step.subagent.subagentSessionId
          ? subagentGraph.byOrigin.get(step.subagent.subagentSessionId)
          : undefined) ??
        (step.subagent.handle
          ? subagentGraph.byOrigin.get(step.subagent.handle)
          : undefined) ??
        null
      : null;
  const toolName =
    step.kind === "tool-result"
      ? step.toolName
      : step.kind === "event"
        ? step.toolName
        : null;
  const isAgentTool =
    toolName != null && /^(agent|task)$/i.test(toolName.trim());
  const flowKind =
    step.kind === "event" && step.eventName === "SubagentStart"
      ? "fanout"
      : step.kind === "event" && step.eventName === "SubagentStop"
        ? "fanin"
        : null;
  // Only agent-to-agent communication inside the main timeline is marked:
  // a delegated child's message (reply) or a SubagentStart/Stop handoff.
  // Ordinary main steps and a child session's own steps stay unmarked.
  const showsChildMessage =
    Boolean(step.subagent) &&
    showCrossAgentMarks &&
    (step.kind === "reply" ||
      (step.kind === "event" &&
        (step.eventName === "SubagentStart" ||
          step.eventName === "SubagentStop")));
  const header = (() => {
    switch (step.kind) {
      case "thinking":
        return { icon: <Lightbulb aria-hidden="true" />, label: "THINKING", tool: null, meta: "推理摘要" };
      case "reply":
        return { icon: <MessageSquare aria-hidden="true" />, label: "REPLY", tool: null, meta: "助手回复" };
      case "tool-result":
        return {
          icon: <Bot aria-hidden="true" />,
          label: "TOOL.RESULT",
          tool: step.toolName,
          meta: step.eventName,
        };
      case "question":
        return {
          icon: <MessageSquare aria-hidden="true" />,
          label: "QUESTION",
          tool: null,
          meta: `${step.parsed.prompts.length || 1} 个问题`,
        };
      default:
        // A tool-call event (PreToolUse) reads as a TOOL.CALL step: the kind
        // is a badge, the tool name its own chip, the event name quiet meta —
        // the three reads the screenshot asks to tell apart at a glance.
        const toolCall = step.toolName ? "TOOL.CALL" : step.key.toUpperCase();
        return {
          icon: <Bot aria-hidden="true" />,
          label: toolCall,
          tool: step.toolName,
          meta: step.toolName ? step.eventName : "",
        };
    }
  })();

  // Pre / Post tool hooks share the `tool` tone but are different moments of
  // the same call. The step keeps its tone and gains a phase class so the
  // rail and the chain colour a call and its result the same way.
  const hookPhase = hookPhaseOf(
    "eventName" in step ? step.eventName : null,
  );

  return (
    <section
      className={cn(
        "agent-step",
        `agent-step--${step.kind}`,
        `tone-${step.tone}`,
        hookPhase && `hook-${hookPhase}`,
        isAgentTool && "agent-step--agent-tool",
        selected && "is-selected",
      )}
      data-step-id={step.id}
      data-event-id={step.eventId}
      ref={register}
    >
      <div className="agent-step__head-row">
        <button
          className="agent-step__head"
          onClick={onSelect}
          aria-label={`定位到 LOG ${step.sequence}`}
          type="button"
        >
          {header.icon}
          <span className="agent-step__label">{header.label}</span>
          {header.tool ? (
            <span className="agent-step__tool">{header.tool}</span>
          ) : null}
          <span
            className={cn(
              "agent-step__meta",
              hookPhase && `agent-step__meta--hook is-${hookPhase}`,
            )}
          >
            {header.meta}
          </span>
        </button>
        <span className="agent-step__head-badges">
          <StepStatusBadge
            durationMs={step.durationMs}
            label={`第 ${step.sequence} 行的耗时与状态`}
            sequence={step.sequence}
            status={step.status}
          />
          {step.kind === "tool-result" && step.pairLink ? (
            <PairLinkMarker link={step.pairLink} onLocate={onLocate} />
          ) : null}
          {showsChildMessage && step.subagent ? (
            subagentLink?.childSessionKey && onOpenSession ? (
              /* A real button: the mark is the one affordance on the card
                 that answers "whose message is this" — clicking it lands in
                 the child session instead of requiring the hunt for the flow
                 block's 打开子会话 or a RUN HISTORY row. */
              <button
                aria-label={`打开子 Agent 会话${step.subagent.name ? `：${step.subagent.name}` : ""}`}
                className="agent-step__subagent is-actionable"
                data-agent-role="subagent"
                onClick={() => onOpenSession(subagentLink.childSessionKey!)}
                title={
                  subagentLink
                    ? `打开子会话 · Agent to Agent · ${subagentLink.name}${subagentLink.handle ? ` · handle ${subagentLink.handle}` : ""} · 触发：${describeSubagentTrigger(subagentLink)} · FAN-OUT ${describeSubagentFanout(subagentLink)} · FAN-IN ${describeSubagentFanin(subagentLink)}`
                    : undefined
                }
                type="button"
              >
                SUB AGENT
                {step.subagent.name ? ` · ${step.subagent.name}` : ""}
              </button>
            ) : (
              <span
                aria-label={`Agent to Agent 消息 · 来自子 Agent${step.subagent.name ? `：${step.subagent.name}` : ""}`}
                className="agent-step__subagent"
                data-agent-role="subagent"
                title={
                  subagentLink
                    ? `Agent to Agent · 子 Agent · ${subagentLink.name}${subagentLink.handle ? ` · handle ${subagentLink.handle}` : ""} · 触发：${describeSubagentTrigger(subagentLink)} · FAN-OUT ${describeSubagentFanout(subagentLink)} · FAN-IN ${describeSubagentFanin(subagentLink)} · ${linkCorrelationFields(subagentLink)
                        .map((field) => `${field.label}=${field.value}`)
                        .join(" · ")}`
                    : `Agent to Agent · 子 Agent${step.subagent.name ? ` · ${step.subagent.name}` : ""}`
                }
              >
                SUB AGENT
                {step.subagent.name ? ` · ${step.subagent.name}` : ""}
              </span>
            )
          ) : null}
          {/* The sequence / turn is the card's anchor and always sits at the
             row's far right, so it never jumps between a mid-row slot and the
             edge depending on whether a duration badge is present. */}
          <span className="agent-step__code">{step.sequence}</span>
          <span className="agent-step__turn">T{step.turn}</span>
        </span>
      </div>
      <div className="agent-step__body">
        {step.stop ? (
          <StopSummaryBlock
            showResponse={step.kind !== "reply"}
            stop={step.stop}
          />
        ) : null}
        {flowKind && subagentLink && subagentGraph ? (
          <SubagentFlowBlock
            graph={subagentGraph}
            kind={flowKind}
            link={subagentLink}
            onOpenSession={onOpenSession}
          />
        ) : null}
        {step.kind === "thinking" ? (
          <ThinkingBody step={step} />
        ) : step.kind === "reply" ? (
          <ReplyBody step={step} />
        ) : step.kind === "tool-result" ? (
          <ToolResultBody apiBase={apiBase} step={step} />
        ) : step.kind === "question" ? (
          <QuestionBody
            step={step}
            answer={questionIsCurrent ? questionBinding : null}
          />
        ) : (
          <GenericBody apiBase={apiBase} step={step} />
        )}
      </div>
    </section>
  );
}, stepCardPropsEqual);

/**
 * A long run renders every step, and reading it scrolls the pane: a scroll
 * frame changes the reading-line highlight, not the projection. Without this
 * comparison every card re-rendered on every frame — each one re-running its
 * header and Markdown decisions — which is what made scrolling a long Agent
 * message list feel heavy. `step` is the projection's own object (a new one
 * only when the view is rebuilt), and the question binding only matters to the
 * one card that is the current question.
 */
function stepCardPropsEqual(
  previous: {
    step: AgentStep;
    selected: boolean;
    onSelectEvent: (eventId: string) => void;
    registerStep: (stepId: string, element: HTMLElement | null) => void;
    questionBinding: QuestionAnswerBinding | null;
    questionIsCurrent: boolean;
    showCrossAgentMarks: boolean;
    subagentGraph: SubagentMessageGraph | null;
    onOpenSession: ((sessionKey: string, eventId?: string) => void) | undefined;
  },
  next: {
    step: AgentStep;
    selected: boolean;
    onSelectEvent: (eventId: string) => void;
    registerStep: (stepId: string, element: HTMLElement | null) => void;
    questionBinding: QuestionAnswerBinding | null;
    questionIsCurrent: boolean;
    showCrossAgentMarks: boolean;
    subagentGraph: SubagentMessageGraph | null;
    onOpenSession: ((sessionKey: string, eventId?: string) => void) | undefined;
  },
) {
  return (
    previous.step === next.step &&
    previous.selected === next.selected &&
    previous.onSelectEvent === next.onSelectEvent &&
    previous.registerStep === next.registerStep &&
    previous.questionIsCurrent === next.questionIsCurrent &&
    previous.showCrossAgentMarks === next.showCrossAgentMarks &&
    previous.subagentGraph === next.subagentGraph &&
    previous.onOpenSession === next.onOpenSession &&
    (previous.questionBinding === next.questionBinding ||
      !next.questionIsCurrent)
  );
}

function ThinkingBody({ step }: { step: ThinkingStep }) {
  // Step bodies are always shown in full — a captured result is the reason the
  // reader opened this chain. Only the related-fields inventory folds long
  // values, each on its own row. Inline image resources render as images.
  // Thinking is the model's own reasoning prose, not a captured code result:
  // skip language inference so a quoted CSS selector or command inside the
  // reasoning does not fence the whole card into a monospace code block. The
  // document's own fenced code still highlights inside it.
  const source = useMemo(
    () => markdownWithEmbeddedImages(contentToMarkdown(step.text, null, null, true)),
    [step.text],
  );
  return <MarkdownView source={source} />;
}

function ReplyBody({ step }: { step: ReplyStep }) {
  const source = useMemo(
    () => markdownWithEmbeddedImages(contentToMarkdown(step.text)),
    [step.text],
  );
  return (
    <>
      {step.snapshotCount > 0 ? (
        <p className="agent-step__badge">
          {step.snapshotCount} 个流式快照已合并
        </p>
      ) : null}
      <MarkdownView source={source} fallback="这条消息没有正文。" />
    </>
  );
}

function ToolResultBody({
  apiBase,
  step,
}: {
  apiBase: string;
  step: ToolResultStep;
}) {
  // A result that closes a user-question tool shows its recorded answers in
  // the shared answer-rows rendering (highlighted option chips, Markdown
  // free text) instead of the generic JSON body.
  const hasAnswers = step.answers.length > 0;
  const split = useMemo(() => splitPayloadPreview(step.payload), [step.payload]);
  // The shell command is already shown by the CallBlock frame, and the
  // related-fields pane already labels the client identity — so the body dump
  // runs over a display copy that drops the command leaves (when a call
  // carries one) and the top-level client / version, while the captured event
  // stays immutable. The description and the real result still read.
  const bodyPayload = useMemo(
    () => bodyPayloadOf(step.payload, Boolean(step.inputs?.command)),
    [step.inputs?.command, step.payload],
  );
  // A shell call's captured stdout renders in the call frame's terminal
  // block; when it is there the body must not dump the same text a second
  // time (the `split.content` for a bash result is that very output).
  const shellOutput = useMemo(
    () =>
      step.inputs?.command ? shellOutputOf(step.payload) : null,
    [step.inputs?.command, step.payload],
  );
  // The shell's stderr renders in a red ERRORS frame; the host's one-line
  // description (e.g. a subagent's title) renders under the card head. Both
  // read the same `tool_response` the stdout frame already uses.
  const shellError = useMemo(
    () => (step.inputs?.command ? shellErrorOf(step.payload) : null),
    [step.inputs?.command, step.payload],
  );
  const description = useMemo(
    () => resultDescriptionOf(step.payload),
    [step.payload],
  );
  // A TodoWrite result's default display is the checklist itself; the raw
  // `todos` / `oldTodos` strings stay intact in the 相关字段 disclosure below.
  const todoItems = useMemo(
    () => extractTodoList(step.payload),
    [step.payload],
  );
  const listPayload = hasListPayload(step.payload);
  // A top-level array payload renders as item blocks — one bordered record
  // per entry, code fenced inside — not as a markdown wall. The blocks read
  // the display copy (the command's leaves are already in the call block).
  const arrayItems = useMemo(() => {
    if (!listPayload || hasAnswers || shellOutput) {
      return null;
    }
    const candidate = bodyPayload;
    if (Array.isArray(candidate) && candidate.length) {
      return candidate;
    }
    // A tool result wraps its array one level down (`toolResponse.content`);
    // reading only the root found nothing and printed the record as fields.
    return findFirstListPayload(candidate);
  }, [bodyPayload, hasAnswers, listPayload, shellOutput]);
  const source = useMemo(
    () => {
      const raw =
        hasAnswers || shellOutput
          ? ""
          : listPayload
            ? ""
            : split.content.trim()
              ? contentToMarkdown(split.content, findPayloadFilePath(step.payload))
              : payloadToMarkdown(bodyPayload);
      // Inline image resources in the result render as images, not base64 walls.
      return markdownWithEmbeddedImages(raw, step.payload);
    },
    [
      hasAnswers,
      shellOutput,
      listPayload,
      split.content,
      bodyPayload,
      step.payload,
    ],
  );
  if (todoItems) {
    return (
      <>
        <div className="agent-step__todo-checklist">
          <TodoChecklist items={todoItems} />
        </div>
        <StepRelated payload={step.payload} resetToken={step.id} />
      </>
    );
  }
  // The one structured extractor drives the call block: a captured shell
  // command is a terminal line, every other tool is a list of named inputs —
  // never a flattened `field=value` string.
  return (
    <>
      {step.inputs ? (
        <CallBlock
          apiBase={apiBase}
          inputs={step.inputs}
          output={shellOutput}
          error={shellError}
          description={description}
        />
      ) : description ? (
        <div className="agent-step__result-description">
          <span className="agent-step__command-label">DESCRIPTION</span>
          <span className="agent-step__result-description__text">{description}</span>
        </div>
      ) : null}
      {hasAnswers ? (
        <div className="agent-step__answers">
          <span className="agent-step__answers-label">ANSWERS</span>
          <AnswerRows questions={step.answerQuestions} rows={step.answers} />
        </div>
      ) : arrayItems ? (
        // List-shaped payloads used to render as violet item blocks while the
        // same field values sat in a separate 相关字段 disclosure. Show the
        // field inventory itself in that body area instead — one source of
        // truth, no duplicated dump.
        <StepRelated payload={step.payload} resetToken={step.id} inline />
      ) : source.trim() ? (
        <MarkdownView source={source} />
      ) : null}
      {arrayItems ? null : (
        <StepRelated payload={step.payload} resetToken={step.id} />
      )}
    </>
  );
}

function QuestionBody({
  step,
  answer,
}: {
  step: QuestionStep;
  answer: QuestionAnswerBinding | null;
}) {
  // Inline in AGENT RECORD there is no floating card to announce itself, so
  // the step card carries the "host is waiting" cue and the numbered prompt
  // list above the answer surface. The binding is the same one the topology /
  // trajectory floating card uses — no second answer path.
  // The wait cue, answer box, view switch and submit now share one compact
  // row inside QuestionContent; the standalone <p> used to stack above them
  // and push the controls into the next band.
  return answer ? (
    <QuestionContent answer={answer} compact payload={step.payload} />
  ) : (
    <QuestionPreview answers={step.answers} payload={step.payload} />
  );
}

function GenericBody({ apiBase, step }: { apiBase: string; step: GenericStep }) {
  const source = useMemo(
    () => markdownWithEmbeddedImages(contentToMarkdown(step.summary), step.payload),
    [step.summary, step.payload],
  );
  // A tool-call event opens with its structured invocation so the reader sees
  // what ran before the related-fields dump. The CallBlock frame already shows
  // the tool name in its bar and the command / fields in its body, so the
  // bare summary ("Bash") underneath it is pure duplication — drop it whenever
  // a call frame is present and keep the summary line only for the plain
  // (non-tool) events where it is the whole body.
  const inputs = step.inputs;
  const description = useMemo(
    () => resultDescriptionOf(step.payload),
    [step.payload],
  );
  const todoItems = useMemo(
    () => extractTodoList(step.payload),
    [step.payload],
  );
  if (todoItems) {
    return (
      <>
        <div className="agent-step__todo-checklist">
          <TodoChecklist items={todoItems} />
        </div>
        <StepRelated payload={step.payload} resetToken={step.id} />
      </>
    );
  }
  return (
    <>
      {inputs ? (
        <CallBlock
          apiBase={apiBase}
          inputs={inputs}
          description={description}
        />
      ) : description ? (
        <div className="agent-step__result-description">
          <span className="agent-step__command-label">DESCRIPTION</span>
          <span className="agent-step__result-description__text">{description}</span>
        </div>
      ) : null}
      {inputs ? null : description ? null : <MarkdownView source={source} />}
      <StepRelated payload={step.payload} resetToken={step.id} />
    </>
  );
}

export function stepRelatedFieldsOf(payload: unknown): RelatedField[] {
  const collected = orderRelated(collectPayloadFields(payload));
  // A tool result may carry its own non-null `description` (e.g. a
  // subagent's title). Show it in the `description` row of the related
  // fields inventory — the same content the card head reads, extracted once
  // by `resultDescriptionOf`. Never overwrite a captured description with
  // `null` or an empty string.
  const description = resultDescriptionOf(payload);
  if (!description) {
    return collected;
  }
  const existing = collected.findIndex(
    (field) => field.label === "description",
  );
  if (existing < 0) {
    return orderRelated([
      ...collected,
      {
        annotation: true,
        key: "description",
        label: "description",
        value: description,
      },
    ]);
  }
  if (collected[existing].value === description) {
    return collected;
  }
  const next = [...collected];
  next[existing] = {
    ...next[existing],
    annotation: true,
    value: description,
  };
  return orderRelated(next);
}

function StepRelated({
  payload,
  resetToken,
  inline = false,
}: {
  payload: unknown;
  resetToken: string;
  /** Replace the body's framed list area instead of hiding in a disclosure. */
  inline?: boolean;
}) {
  const fields = useMemo(() => stepRelatedFieldsOf(payload), [payload]);
  if (!fields.length) {
    return null;
  }
  if (inline) {
    return (
      <div className="agent-step__related-inline">
        <RelatedFields fields={fields} resetToken={resetToken} />
      </div>
    );
  }
  return (
    <details className="agent-step__related">
      <summary>相关字段 · {fields.length}</summary>
      <RelatedFields fields={fields} resetToken={resetToken} />
    </details>
  );
}
