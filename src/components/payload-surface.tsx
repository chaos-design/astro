import {
  Bot,
  BotMessageSquare,
  ChevronDown,
  ChevronUp,
  Code2,
  Crosshair,
  GitFork,
  ListTodo,
  Plus,
  Radio,
  Search,
  X,
} from "lucide-react";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  memo,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type UIEvent,
} from "react";
import { createPortal } from "react-dom";
import { AgentTranscript, stepRelatedFieldsOf } from "@/components/agent-transcript";
import type { AgentView } from "@/lib/agent-view";
import { buildAgentView } from "@/lib/agent-view";
import {
  agentSplitBounds,
  payloadRailBounds,
  resolveAgentRailWidth,
  resolveAgentSplitWidth,
  storageKeys,
} from "@/config/app-config";
import {
  readStorageValue,
  writeStorageValue,
} from "@/lib/local-storage";
import { latestTodoList } from "@/lib/todo-list";
import { JsonViewer } from "@/components/json-viewer";
import { useMermaidHtml } from "@/components/mermaid-html";
import { PairLinkMarker } from "@/components/pair-link-marker";
import { hookPhaseOf } from "@/lib/trace-event-kind";
import { cn } from "@/lib/utils";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { QuestionPreview } from "@/components/question-content";
import { RelatedFields, TodoChecklist } from "@/components/related-fields";
import { findTodoListDeep, stripTodoArray, type TodoItem } from "@/lib/todo-list";
import type { PayloadViewMode } from "@/config/app-config";
import type {
  PayloadDocument,
  PayloadScope,
} from "@/lib/payload-document";
import type {
  SessionAgentSummary,
  SubagentMessageGraph,
  SubagentMessageLink,
} from "@/lib/subagent-messages";
import type {
  RunTerminalReason,
  TraceEvent,
  TraceRunStatus,
} from "@/types/trace";
import { renderMarkdownPreview } from "@/lib/markdown-preview";
import {
  contentToMarkdown,
  fallbackPayloadMarkdown,
  hasListPayload,
  orderRelated,
  payloadBodyOf,
  splitPayloadPreview,
} from "@/lib/payload-preview";
import { findPayloadFilePath } from "@/lib/numbered-code";
import { markdownWithEmbeddedImages } from "@/lib/embedded-image";
import { payloadToMarkdown } from "@/lib/payload-markdown";
import { parseUserQuestionContent } from "@/lib/user-question-content";
import type { TracePayload } from "@/types/trace";

import type { PayloadOverlayAtom } from "@/lib/payload-document";

/**
 * Which half of an atom's capture this view reads. The canvas shows one thing
 * at a time, so the Input / Output / Raw dial the inspector's tabs used to
 * turn has no home here: the payload view always reads the atom's output, and
 * the raw JSON is one Code toggle away.
 */
const PAYLOAD_VIEW_SCOPE: PayloadScope = "output";

/**
 * One controlled hover card serves the whole rail. A tooltip root per row
 * would multiply into hundreds of portals that re-render on every stream tick;
 * a single layer that follows the hovered row swaps its content in place and
 * stays open while the pointer moves onto it, so long summaries can be read.
 */
const AtomHoverCardLayer = memo(function AtomHoverCardLayer({
  anchorRef,
  card,
  cardRef,
  onCardPointerEnter,
  onCardPointerLeave,
  onSelectAtom,
}: {
  anchorRef: RefObject<HTMLElement | null>;
  card: PayloadOverlayAtom | null;
  cardRef: RefObject<HTMLDivElement | null>;
  onCardPointerEnter: () => void;
  onCardPointerLeave: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onSelectAtom: (atomId: string, eventId: string) => void;
}) {
  useLayoutEffect(() => {
    if (!card) {
      return undefined;
    }
    const element = cardRef.current;
    if (!element) {
      return undefined;
    }
    let frame = 0;
    const place = () => {
      frame = 0;
      const anchor = anchorRef.current;
      if (!anchor || !anchor.isConnected) {
        element.style.visibility = "hidden";
        return;
      }
      // Hide once the anchored row scrolls out of the rail's own viewport.
      const listBounds = anchor
        .closest(".payload-surface__atom-list")
        ?.getBoundingClientRect();
      const anchorBounds = anchor.getBoundingClientRect();
      if (
        listBounds &&
        (anchorBounds.bottom < listBounds.top ||
          anchorBounds.top > listBounds.bottom)
      ) {
        element.style.visibility = "hidden";
        return;
      }
      const cardBounds = element.getBoundingClientRect();
      const gap = 8;
      // The rail sits at the window's left edge, so always open to its right;
      // clamp vertically so a tall card never leaves the viewport.
      const left = Math.min(
        anchorBounds.right + gap,
        Math.max(gap, window.innerWidth - gap - cardBounds.width),
      );
      const top = Math.min(
        Math.max(gap, anchorBounds.top),
        Math.max(gap, window.innerHeight - gap - cardBounds.height),
      );
      element.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
      element.style.visibility = "visible";
    };
    const schedule = () => {
      if (frame) {
        return;
      }
      frame = window.requestAnimationFrame(place);
    };
    place();
    document.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) {
        window.cancelAnimationFrame(frame);
      }
      document.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, [anchorRef, card, cardRef]);

  if (!card) {
    return null;
  }
  return (
    <div
      className="payload-surface__atom-hover"
      onClick={() => onSelectAtom(card.atomId, card.id)}
      onPointerEnter={onCardPointerEnter}
      onPointerLeave={onCardPointerLeave}
      ref={cardRef}
      role="tooltip"
    >
      <div className="payload-surface__atom-hover-card">
        <div className="payload-surface__atom-hover-head">
          <span className="payload-surface__atom-hover-sequence">{card.sequence}</span>
          <span className="payload-surface__atom-hover-turn">Turn {card.turn}</span>
          <span className="payload-surface__atom-hover-event">{card.eventName}</span>
        </div>
        <dl className="payload-surface__atom-hover-fields">
          {card.type?.trim() ? (
            <div>
              <dt>TYPE</dt>
              <dd>{card.type}</dd>
            </div>
          ) : null}
          <div>
            <dt>KEY</dt>
            <dd>{card.key}</dd>
          </div>
          <div>
            <dt>STATUS</dt>
            <dd>{card.status}</dd>
          </div>
          <div>
            <dt>ACTION</dt>
            <dd>{card.action}</dd>
          </div>
          <div>
            <dt>TIME</dt>
            <dd>
              {card.dateLabel} {card.clockLabel}
            </dd>
          </div>
          {card.durationLabel !== null ? (
            <div>
              <dt>DURATION</dt>
              <dd>{card.durationLabel}</dd>
            </div>
          ) : null}
          {card.pairLink ? (
            <div>
              <dt>PAIR</dt>
              <dd>{card.pairLink.label}</dd>
            </div>
          ) : null}
        </dl>
        {card.summary ? (
          // The card sizes itself to the summary and stops at three lines: a
          // hover is a glance, not a reading session, so there is no fold to
          // open — the click lands the reader on the atom and the full text.
          // `pre-wrap` renders the source text's blank lines verbatim, so a
          // summary that opens with a newline would carve an empty band under
          // the divider; strip those leading blanks (interior spacing stays).
          <p className="payload-surface__atom-hover-summary">
            {card.summary.replace(/^[ \t]*\n/g, "")}
          </p>
        ) : null}
        <p className="payload-surface__atom-hover-hint">
          点击卡片跳转到此原子
        </p>
      </div>
    </div>
  );
});

/** A rail list item: either a turn separator or one event row. */
type PayloadOverlayRailItem =
  | { atom: PayloadOverlayAtom; kind: "atom"; row: number }
  | { kind: "turn"; turn: number };

export type PreparedPreview = {
  /** Markdown source behind `contentHtml`; exported so the inspector's Output
   *  pane can render the same content without a second extraction pipeline. */
  source: string;
  contentHtml: string;
  hasContent: boolean;
  related: ReturnType<typeof orderRelated>;
  /** Checklist extracted for the structured todo rows in the content pane. */
  todoItems: TodoItem[] | null;
  question: ReturnType<typeof parseUserQuestionContent>;
  showQuestion: boolean;
};

/**
 * One tab in the Agent reading's split content area. Every pane is scoped to
 * the currently displayed message: sub agent transcripts spawned by that
 * message, plus the message's own todos / Sub Agents / MAIN / JSON functions.
 * Transcript panes carry their own events and project an Agent view with the
 * same builder as the primary reading; a pane's selection never moves the
 * console's shared selection.
 */
export type AgentSplitPaneKind =
  | "subagent"
  | "main"
  | "todos"
  | "subagents"
  | "code";

export type AgentSplitPaneModel = {
  /** Stable tab id, e.g. `subagent:zcode::xxx` or `function:todos`. */
  id: string;
  /** Tab family: a transcript or one of the message-level functions. */
  kind: AgentSplitPaneKind;
  /** Counterpart session key — the pane's identity across renders. */
  key: string;
  /** Badge: MAIN or SUB AGENT (transcript panes only). */
  role: "main" | "subagent" | null;
  /** Short tab label. */
  title: string;
  /** Display line beside the badge (name / task description). */
  name: string;
  /** The counterpart's displayed-message events. */
  events: readonly TraceEvent[];
  /** The counterpart session's main / child identity summary. */
  summary: SessionAgentSummary | null;
  /** Live / clock / terminal state of the counterpart's displayed message. */
  live: boolean;
  runDurationMs: number | null;
  runState: {
    status: TraceRunStatus;
    reason: RunTerminalReason | null;
    detail: string | null;
  } | null;
  /** Message-scoped checklist for the `todos` function. */
  todos?: readonly TodoItem[] | null;
  /** Message-scoped sub agent links for the `subagents` function. */
  links?: readonly SubagentMessageLink[] | null;
};

/**
 * Prepare one row's preview exactly once. Markdown rendering (parsing plus a
 * DOM sanitizer pass) is the expensive part of switching rows in the payload
 * view; the cache lives in the surface instance so going back to a row is a
 * lookup, not a re-render of the same Markdown. The pane shows the payload's
 * *core* information, not its envelope: a split with prose renders as Markdown
 * (lists, fenced code — highlighted by data type), one without falls to the
 * shared core extractor (`payloadToMarkdown` — the tool result, prompt,
 * message content, a structured patch as a diff), and only a payload with
 * nothing to say falls back to highlighted JSON.
 */
export function preparePreview(
  raw: unknown,
  variant: "default" | "question",
  /**
   * The event's full payload for the related-fields inventory. The content
   * pane previews `raw` (the output-unwrapped reading), but a bare output
   * value (a shell tool's string `tool_response`) carries no keys — the
   * inventory must read the whole event payload, or the pane goes blank
   * beside the Agent step that lists every field of the same event.
   */
  relatedSource?: unknown,
): PreparedPreview {
  // The rail can hand over the whole event (an atom row whose tab resolves to
  // the raw capture). Only its `payload` is content: without this unwrap the
  // pane printed the event's `source` (the agent name) as the body and listed
  // `cwd` / `toolName` / `sequence` as related data.
  const originalPayload = payloadBodyOf(raw);
  const todoItems = findTodoListDeep(originalPayload);
  // Checklist arrays render as TodoChecklist rows, not `[x] ...` Markdown
  // lines; strip them only from the Markdown source so the related-fields
  // pane still reads the untouched original payload.
  const payload = todoItems ? stripTodoArray(originalPayload) : originalPayload;
  const split = splitPayloadPreview(payload);
  // A Read result's numbered body is rendered with a line-number gutter; the
  // captured file path selects its highlight language when one is available.
  // A todos / checklist payload carries its meaning in the list structure.
  // Let the list renderer build the rows (with status checkboxes) instead of
  // flattening its `content` leaves into loose paragraphs.
  const textSource = hasListPayload(payload)
    ? payloadToMarkdown(payload)
    : split.content.trim()
      ? contentToMarkdown(split.content, findPayloadFilePath(payload))
      : payloadToMarkdown(payload) || fallbackPayloadMarkdown(payload);
  // Inline image resources belong in the preview as images: the shared helper
  // swaps raw base64 blobs for a short label and appends the distinct sources
  // as Markdown images — the renderer's sanitizer already allows data:image
  // sources only.
  const source = markdownWithEmbeddedImages(textSource, payload);
  const rendered = renderMarkdownPreview(source);
  // Parsed for every row: a payload carrying a structured `questions` list is
  // the question list itself, whether or not the classifier named the event a
  // user question (OpenCode writes it as a plain `question` tool call). The
  // list wins over the flattened `### Questions` Markdown so the reader sees
  // the same shape the client asked. Free-form message / plan text keeps the
  // Markdown path unless the row is already question-keyed — a prompt or
  // command payload must not be swallowed by the Question heading.
  const question = parseUserQuestionContent(originalPayload as TracePayload);
  return {
    source,
    contentHtml: rendered.html,
    hasContent: rendered.valid,
    // One inventory function, shared with the Agent step's own 相关字段
    // disclosure: the canvas pane and the step read the same fields of the
    // same event, so the two surfaces can never drift apart.
    related: stepRelatedFieldsOf(
      relatedSource !== undefined ? relatedSource : originalPayload,
    ),
    todoItems,
    question,
    showQuestion: Boolean(
      question &&
        (question.prompts.length ||
          (variant === "question" &&
            (question.message.trim() || question.plan.trim()))),
    ),
  };
}

/**
 * CAPTURED PAYLOAD: the canvas's third view for one run's captured payload. It
 * is not a dialog and not a panel — it fills the cell the topology and the
 * trajectory fill, and the view switch above it is the only way in and out.
 * The toggle keeps both readings available: `Preview`
 * splits the atom into what it carried (rendered as Markdown with highlighted
 * code) and the related data around it (time, path, annotations) while `Code`
 * keeps the untouched structured payload.
 *
 * The left rail is the run's message chain in the LOG's own data standard:
 * every event of the run, newest first, split by the same turn separators the
 * LOG prints, each row carrying the LOG row number, TYPE badge, time, action /
 * summary, pair duration and pair marker. Picking a row commits through the
 * same selection the LOG / canvas use, and the payload on the right follows
 * reactively. Each row's preview is prepared once and cached by event id, so
 * switching rows is a cache lookup rather than a full Markdown parse on every
 * click.
 *
 * While the open run executes, the header's 跟随 toggle mirrors the console's
 * live following: armed, new events keep arriving and the rail keeps the
 * selected row in view; picking any row (or disarming) pins the payload so it
 * stops advancing.
 */
/**
 * One transcript tab in the split content area. Its Agent view and todos are
 * projected from the pane's own message events, and its selection is local:
 * picking a step here never moves the console's shared selection.
 */
const AgentSplitTranscriptPane = memo(function AgentSplitTranscriptPane({
  pane,
  platform,
  apiBase,
  subagentGraph,
  statusBySessionKey,
  onOpenSubagentTab,
  locateTarget = null,
}: {
  pane: AgentSplitPaneModel;
  platform: string;
  apiBase: string;
  subagentGraph: SubagentMessageGraph | null;
  statusBySessionKey?: ReadonlyMap<string, TraceRunStatus>;
  onOpenSubagentTab: (sessionKey: string, eventId?: string) => void;
  locateTarget?: { eventId: string; seq: number } | null;
}) {
  const view = useMemo<AgentView | null>(
    () => (pane.events.length ? buildAgentView(pane.events, platform) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pane.id, pane.events, platform],
  );
  const todos = useMemo(
    () => (pane.events.length ? latestTodoList(pane.events) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pane.id, pane.events],
  );
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [locateRequest, setLocateRequest] = useState(0);
  const lastLocateSeqRef = useRef(0);
  useEffect(() => {
    setSelectedEventId(null);
    lastLocateSeqRef.current = 0;
  }, [pane.id]);
  // A 定位 click names one event: select it and bump the locate token so the
  // transcript scrolls that exact step into view and marks it as reading.
  useEffect(() => {
    if (!locateTarget || locateTarget.seq === lastLocateSeqRef.current) {
      return;
    }
    lastLocateSeqRef.current = locateTarget.seq;
    setSelectedEventId(locateTarget.eventId);
    setLocateRequest((current) => current + 1);
  }, [locateTarget]);
  if (!view) {
    return <div className="payload-surface__agent-empty">当前消息无事件</div>;
  }
  return (
    <AgentTranscript
      view={view}
      selectedEventId={selectedEventId}
      onSelectEvent={setSelectedEventId}
      questionBinding={null}
      questionEventId={null}
      live={pane.live}
      apiBase={apiBase}
      locateRequest={locateRequest}
      runDurationMs={pane.runDurationMs}
      runState={pane.runState}
      todos={todos}
      agentSummary={pane.summary}
      subagentGraph={subagentGraph}
      statusBySessionKey={statusBySessionKey}
      onOpenSession={onOpenSubagentTab}
    />
  );
});

/** The body of one split tab: transcript, message todos, sub agent launcher,
 *  or the selected event's highlighted JSON. */
const AgentSplitTabBody = memo(function AgentSplitTabBody({
  pane,
  platform,
  apiBase,
  subagentGraph,
  statusBySessionKey,
  onOpenSubagentTab,
  codeValue,
  locateTarget = null,
}: {
  pane: AgentSplitPaneModel;
  platform: string;
  apiBase: string;
  subagentGraph: SubagentMessageGraph | null;
  statusBySessionKey?: ReadonlyMap<string, TraceRunStatus>;
  onOpenSubagentTab: (sessionKey: string, eventId?: string) => void;
  codeValue: unknown;
  locateTarget?: { eventId: string; seq: number } | null;
}) {
  if (pane.kind === "subagent" || pane.kind === "main") {
    return (
      <AgentSplitTranscriptPane
        pane={pane}
        platform={platform}
        apiBase={apiBase}
        subagentGraph={subagentGraph}
        statusBySessionKey={statusBySessionKey}
        onOpenSubagentTab={onOpenSubagentTab}
        locateTarget={locateTarget}
      />
    );
  }
  if (pane.kind === "todos") {
    return (
      <div className="payload-surface__agent-function">
        <header className="payload-surface__agent-function-head">
          <ListTodo aria-hidden="true" />
          <span>待办 · 当前消息</span>
          <em>
            {pane.todos?.length
              ? `${pane.todos.filter((item) => item.status === "completed").length}/${pane.todos.length} 已完成`
              : "无待办"}
          </em>
        </header>
        {pane.todos?.length ? (
          <TodoChecklist items={pane.todos} />
        ) : (
          <p className="payload-surface__agent-empty">
            这条消息尚未捕获 TodoWrite 清单
          </p>
        )}
      </div>
    );
  }
  if (pane.kind === "subagents") {
    const links = pane.links ?? [];
    return (
      <div className="payload-surface__agent-function">
        <header className="payload-surface__agent-function-head">
          <GitFork aria-hidden="true" />
          <span>SUB AGENTS · 当前消息</span>
          <em>{links.length} 个</em>
        </header>
        {links.length ? (
          <ul className="payload-surface__agent-links">
            {links.map((link) => {
              const status = link.childSessionKey
                ? statusBySessionKey?.get(link.childSessionKey)
                : undefined;
              return (
                <li key={link.key}>
                  <button
                    className="payload-surface__agent-link"
                    disabled={!link.childSessionKey}
                    onClick={() => {
                      if (link.childSessionKey) {
                        onOpenSubagentTab(link.childSessionKey);
                      }
                    }}
                    title={link.description ?? link.name}
                    type="button"
                  >
                    <span className="payload-surface__agent-link-name">
                      {link.name}({link.fanout.index}/{link.fanout.total})
                      {link.handle ? ` · ${link.handle}` : ""}
                    </span>
                    <span className="payload-surface__agent-link-meta">
                      {link.description || "子 Agent"}
                    </span>
                    <span
                      className={cn(
                        "payload-surface__agent-link-state",
                        link.returned && "is-returned",
                        status && "is-live",
                      )}
                    >
                      {status === "active" || status === "waiting"
                        ? "执行中"
                        : status === "failed"
                          ? "失败"
                          : link.returned
                            ? "已返回"
                            : "待返回"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="payload-surface__agent-empty">
            这条消息没有派生 Sub Agent
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="payload-surface__agent-function">
      <header className="payload-surface__agent-function-head">
        <Code2 aria-hidden="true" />
        <span>JSON · 当前选中事件</span>
      </header>
      <div className="payload-surface__agent-code">
        <JsonViewer value={codeValue ?? null} />
      </div>
    </div>
  );
});

export type PayloadSurfaceProps = {
  /** What the canvas is showing, for the region's accessible name. */
  label: string;
  /** The one projection this view reads — never a second derivation. */
  document: PayloadDocument;
  /** Controlled from the app: the Agent / Preview / Code reading. */
  viewMode: PayloadViewMode;
  onViewModeChange: (mode: PayloadViewMode) => void;
  /**
   * The displayed message's execution time for the Agent view's header:
   * advancing while the message executes, settled once it ends. A separate
   * prop from the document: the per-second clock must not rebuild the chain.
   */
  agentRunDurationMs?: number | null;
  agentRunState?: {
    status: TraceRunStatus;
    reason: RunTerminalReason | null;
    detail: string | null;
  } | null;
  /** The service base, for the image preview window's file endpoint. */
  apiBase: string;
  agentRunExecuting?: boolean;
  followAvailable?: boolean;
  following?: boolean;
  onFollowingChange?: (following: boolean) => void;
  onReturnToBottom?: () => void;
  onSelectAtom: (atomId: string, eventId: string) => void;
  selectedEventId: string;
  /** First snapshot still in flight: a placeholder, never "0 runs". */
  loading?: boolean;
  /**
   * Bumped when something outside the view picks an event (the global search,
   * the inspector): the rail, the reading line and the Agent transcript all
   * jump to it once, exactly like an in-view pick.
   */
  locateRequest?: number;
  /** Active session's main / child identity summary (message correlation). */
  agentSummary?: SessionAgentSummary | null;
  /** The one message graph for step badges and fan-out / fan-in blocks. */
  subagentGraph?: SubagentMessageGraph | null;
  /** Display status of each session, shared with the Sub Agents panel. */
  statusBySessionKey?: ReadonlyMap<string, TraceRunStatus>;
  /** Switch to another session from a child link in the transcript. */
  onOpenSession?: (sessionKey: string, eventId?: string) => void;
  /** Message-scoped panes available in the Agent reading's split content area. */
  agentSplitPanes?: readonly AgentSplitPaneModel[];
  /** Active message key; tab state resets when the reader steps messages. */
  agentSplitMessageKey?: string;
  /** Pane opened by default for a newly selected message. */
  agentSplitDefaultPaneId?: string | null;
  /** Active message key for the status bar's todos / Sub Agents pills. */
  messageKey?: string | null;
  /** Left event rail fold, controlled by the top header toggle. */
  railCollapsed?: boolean;
  /** Right split pane collapsed flag, controlled by the header's right toggle. */
  splitCollapsed?: boolean;
  onSplitCollapsedChange?: (collapsed: boolean) => void;
  /** Header-launched function tab (待办 / SUB AGENTS / JSON). */
  pendingFunctionTab?: { id: string; seq: number } | null;
};

export function PayloadSurface({
  label,
  document,
  viewMode,
  onViewModeChange,
  agentRunDurationMs = null,
  agentRunExecuting = false,
  agentRunState = null,
  apiBase,
  followAvailable = false,
  following = false,
  onFollowingChange,
  onReturnToBottom,
  onSelectAtom,
  selectedEventId,
  loading = false,
  locateRequest = 0,
  agentSummary = null,
  subagentGraph = null,
  statusBySessionKey,
  onOpenSession,
  agentSplitPanes = [],
  agentSplitMessageKey = "",
  agentSplitDefaultPaneId = null,
  messageKey = null,
  railCollapsed = false,
  splitCollapsed = false,
  onSplitCollapsedChange,
  pendingFunctionTab = null,
}: PayloadSurfaceProps) {
  const {
    atoms,
    agentView,
    questionBinding,
    questionEventId,
    searchEvent,
    runningEventId,
    resolvePayload,
    variantForAtom,
  } = document;
  // The Agent view reports the event at its reading line. The rail marks that
  // atom (and scrolls it into view) so a reader can see which captured atom
  // produced the card they are on — the two panes stay in step while reading.
  const [contentActiveEventId, setContentActiveEventId] = useState<string | null>(null);
  const contentActiveRowRef = useRef<HTMLButtonElement | null>(null);
  // Bumped when the reader clicks an Agent step so the rail reveal runs even
  // if the selected id did not change (clicking the already-selected card).
  const [railRevealRequest, setRailRevealRequest] = useState(0);
  // Only an explicit rail / step / pair pick locates the Agent transcript.
  // Live follow changes the selected event without bumping this, so a reader
  // who scrolled back through the chain is not yanked to the newest step.
  const [agentLocateRequest, setAgentLocateRequest] = useState(0);
  // Bumped by the Preview / Code "locate source" affordance: it reveals the
  // atom the pane is showing in the rail and, like the step pick, wins over
  // Live follow for one pass so the reader always sees the source land.
  const [railLocateRequest, setRailLocateRequest] = useState(0);
  // An external pick (global search / inspector) reaches the same three
  // reveals through one prop bump; the first render mounts at the current
  // value, so arriving in the view never animates.
  const mountedLocateRef = useRef(locateRequest);
  useEffect(() => {
    if (mountedLocateRef.current === locateRequest) {
      return;
    }
    mountedLocateRef.current = locateRequest;
    setRailRevealRequest((value) => value + 1);
    setAgentLocateRequest((value) => value + 1);
    setRailLocateRequest((value) => value + 1);
  }, [locateRequest]);
  // A mode switch swaps the whole reading. The fade is armed by the change and
  // disarmed once it has played, so returning to a mode animates again without
  // any remount: the Agent transcript keeps its scroll position, which a
  // `key={viewMode}` crossfade would throw away.
  const [entering, setEntering] = useState(false);
  useEffect(() => {
    setEntering(true);
    const timer = window.setTimeout(() => setEntering(false), 200);
    return () => window.clearTimeout(timer);
  }, [viewMode]);
  // The rail's search box is rail-local state (the LOG's own search pattern):
  // a keystroke re-renders only the rail, not the studio. The needle matches
  // the rows' display fields AND the row event's payload content (the caller
  // resolves the shared per-event haystacks); a surviving row keeps its turn
  // separator, and a turn whose rows all miss simply disappears.
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  // Reverse execution order: the newest / last event sits at the top so the
  // first step of the run is at the bottom, like RUN HISTORY and the LOG.
  // Turn separators split the flat list wherever the turn changes — newest
  // first means the separators run high-to-low, mirroring the LOG's groups.
  const railItems = useMemo<PayloadOverlayRailItem[]>(() => {
    const needle = deferredQuery.trim().toLowerCase();
    const source = needle
      ? atoms.filter(
          (atom) =>
            `${atom.sequence} T${atom.turn} ${atom.key} ${atom.eventName} ${atom.action} ${atom.summary}`
              .toLowerCase()
              .includes(needle) ||
            (searchEvent?.(atom.id, needle) ?? false),
        )
      : atoms;
    const items: PayloadOverlayRailItem[] = [];
    let previousTurn: number | null = null;
    let row = 0;
    for (const atom of [...source].reverse()) {
      if (atom.turn !== previousTurn) {
        previousTurn = atom.turn;
        items.push({ kind: "turn", turn: atom.turn });
      }
      items.push({ atom, kind: "atom", row });
      row += 1;
    }
    return items;
  }, [atoms, deferredQuery, searchEvent]);
  // Jump-to-edge controls for the chain, mounted beside the rail's search box.
  // Both stay mounted with the width reserved so the search box never resizes
  // while the list scrolls; an unreachable edge is disabled, not unmounted.
  const railListRef = useRef<HTMLUListElement | null>(null);
  const [railEdges, setRailEdges] = useState({
    canScrollDown: false,
    canScrollUp: false,
  });
  const railEdgesRef = useRef(railEdges);
  railEdgesRef.current = railEdges;
  // The rail's one hover card: the anchor follows the hovered row and the card
  // holds that row's atom. A debounce timer lets the pointer travel from the
  // row onto the card itself without the card vanishing mid-read.
  const [hoveredAtom, setHoveredAtom] = useState<PayloadOverlayAtom | null>(null);
  const atomAnchorRef = useRef<HTMLElement | null>(null);
  const atomCardRef = useRef<HTMLDivElement | null>(null);
  const atomHoverTimerRef = useRef<number | null>(null);
  const openAtomHover = useCallback((atom: PayloadOverlayAtom, anchor: HTMLElement) => {
    if (atomHoverTimerRef.current !== null) {
      window.clearTimeout(atomHoverTimerRef.current);
      atomHoverTimerRef.current = null;
    }
    atomAnchorRef.current = anchor;
    setHoveredAtom((current) => (current?.id === atom.id ? current : atom));
  }, []);
  const closeAtomHover = useCallback(() => {
    if (atomHoverTimerRef.current !== null) {
      window.clearTimeout(atomHoverTimerRef.current);
    }
    atomHoverTimerRef.current = window.setTimeout(() => {
      atomHoverTimerRef.current = null;
      setHoveredAtom(null);
    }, 180);
  }, []);
  const cancelAtomHoverClose = useCallback(() => {
    if (atomHoverTimerRef.current !== null) {
      window.clearTimeout(atomHoverTimerRef.current);
      atomHoverTimerRef.current = null;
    }
  }, []);
  useEffect(
    () => () => {
      if (atomHoverTimerRef.current !== null) {
        window.clearTimeout(atomHoverTimerRef.current);
      }
    },
    [],
  );
  // Switching views unmounts the surface while the pointer is over a rail row,
  // so no pointerleave fires and the 120ms close timer never runs. Clear the
  // hover on unmount: otherwise the fixed card stays over the console, still
  // anchored to a row that no longer exists.
  useEffect(() => {
    if (!atoms.length) {
      if (atomHoverTimerRef.current !== null) {
        window.clearTimeout(atomHoverTimerRef.current);
        atomHoverTimerRef.current = null;
      }
      setHoveredAtom(null);
      return;
    }
    // Filtering (or a stream reset) can unmount the hovered row while the
    // pointer sits still — no pointerleave fires, so the fixed card would stay
    // anchored to a row that is no longer in the rail.
    if (hoveredAtom && !atoms.some((atom) => atom.id === hoveredAtom.id)) {
      setHoveredAtom(null);
    }
  }, [atoms, hoveredAtom]);
  const syncRailEdges = useCallback(() => {
    const list = railListRef.current;
    if (!list) {
      return;
    }
    const next = {
      canScrollDown:
        list.scrollHeight - list.clientHeight - list.scrollTop > 2,
      canScrollUp: list.scrollTop > 2,
    };
    const current = railEdgesRef.current;
    if (
      next.canScrollDown === current.canScrollDown &&
      next.canScrollUp === current.canScrollUp
    ) {
      return;
    }
    railEdgesRef.current = next;
    setRailEdges(next);
  }, []);
  // Filtering the chain (or a new live event) changes the list's scrollable
  // height without a scroll gesture, so re-check the edges after the commit.
  useEffect(() => {
    const frame = window.requestAnimationFrame(syncRailEdges);
    return () => window.cancelAnimationFrame(frame);
  }, [railItems, syncRailEdges]);
  const scrollRailToEdge = (edge: "top" | "bottom") => {
    const list = railListRef.current;
    if (!list) {
      return;
    }
    list.scrollTo({
      behavior: "smooth",
      top: edge === "top" ? 0 : list.scrollHeight,
    });
  };
  // Preview cache keyed by the selected event id. Switching rows in the rail
  // reuses an already-prepared preview. The cache is scoped to this view's
  // instance; payloads are immutable, so a captured row's preview never goes
  // stale within an open run.
  const cacheRef = useRef<Map<string, PreparedPreview>>(new Map());
  // A new run is a new document: the rail search, the hover card, the reading
  // line and the per-row preview cache all belong to the old run and must not
  // leak into the next one. The document key changes only on a real switch,
  // not on every streamed event.
  useEffect(() => {
    cacheRef.current = new Map();
    setQuery("");
    setHoveredAtom(null);
    setContentActiveEventId(null);
    setRailRevealRequest((value) => value + 1);
    setAgentLocateRequest((value) => value + 1);
    setRailLocateRequest((value) => value + 1);
  }, [document.key]);
  const activeRow = atoms.find((atom) => atom.id === selectedEventId) || null;
  // The canvas view always reads the atom's output payload: the inspector's
  // Input / Raw tabs were the other reading's dial, and they went with it.
  const activePayload = activeRow
    ? resolvePayload(activeRow.atomId, activeRow.id, PAYLOAD_VIEW_SCOPE)
    : null;
  // The related-field inventory reads the event's full payload — the same
  // source the Agent step's own disclosure lists (`event.payload ?? {}`).
  // The output-unwrapped value above has no keys of its own (a shell tool's
  // bare string `tool_response`), so collecting fields from it left the
  // canvas pane blank beside a step that named every field of the event.
  const activeRelatedSource = activeRow
    ? document.eventById.get(activeRow.id)?.payload ?? null
    : null;
  const activeVariant = activeRow
    ? variantForAtom(activeRow.atomId, activeRow.id, PAYLOAD_VIEW_SCOPE)
    : "default";
  const getPreview = (
    rowKey: string,
    rowPayload: unknown,
    rowVariant: "default" | "question",
    rowRelatedSource: unknown,
  ): PreparedPreview => {
    const cache = cacheRef.current;
    const cached = cache.get(rowKey);
    if (cached) {
      return cached;
    }
    const prepared = preparePreview(rowPayload, rowVariant, rowRelatedSource);
    cache.set(rowKey, prepared);
    return prepared;
  };
  // The selected row's cached preview, scoped by the caller's tab so a tab
  // switch re-resolves instead of serving the previous tab's Markdown. A
  // selection that is not in the rail (nothing selected yet) falls back to the
  // caller-provided payload.
  const preview = getPreview(
    `${PAYLOAD_VIEW_SCOPE}:${activeRow?.id || "current"}`,
    activePayload,
    activeVariant,
    activeRelatedSource,
  );
  // The wrapper object must be as stable as the html string: React compares
  // `dangerouslySetInnerHTML` by object identity, not by the string inside,
  // so an inline literal re-set the same markup on every app tick (the
  // console re-renders each second while the view is open) and every
  // rewrite recreated the children — a reader's horizontal scroll inside a
  // wide code block, or a fenced block's badge row, snapped back to 0 about
  // once a second. Memoizing on the string lets React skip identical markup.
  const renderedHtml = useMermaidHtml(preview.contentHtml);
  const previewHtml = useMemo(
    () => ({ __html: renderedHtml }),
    [renderedHtml],
  );
  // While following, keep the selected row in view: a live batch selects the
  // newest event, which sits at (or near) the top of this newest-first list,
  // so the reader watching the chain sees each step land without scrolling.
  // Deliberately scroll-only — never a selection change, that is the reader's.
  // Scroll the rail list directly rather than asking the browser to reveal the
  // row: that walks every scrollable ancestor, so a live batch yanked the
  // content pane's horizontal (and vertical) scroll back to the start while
  // the reader was reading a long wrapped line. Only the rail's own scrollTop
  // may move here.
  const selectedRowRef = useRef<HTMLButtonElement | null>(null);
  // The locate token's last observed value, so the reveal effect can tell an
  // explicit 定位 (animate) apart from a live/stream follow (instant).
  const lastLocateRequestRef = useRef(0);
  // The same observation from the content-active follow effect's side, so it
  // can yield to the animated locate reveal for one pass instead of racing it.
  const lastFollowLocateRef = useRef(0);
  // Bring a rail row into the visible band of the atom list. Returns the
  // target scrollTop, or null when the row is already comfortably in view.
  const revealTarget = (
    list: HTMLElement,
    rowTop: number,
    rowBottom: number,
    pad: number,
  ): number | null => {
    if (rowTop < list.scrollTop + pad) {
      return Math.max(0, rowTop - pad);
    }
    if (rowBottom > list.scrollTop + list.clientHeight - pad) {
      return rowBottom - list.clientHeight + pad;
    }
    return null;
  };
  // A rail row is `position: relative`, so its `offsetTop` is measured from the
  // nearest positioned ancestor (the canvas layer), not from the list that
  // actually scrolls — the rail itself establishes no containing block. Using
  // it directly here scrolled the list by roughly the header height. Convert
  // through viewport rects so the value shares `list.scrollTop`'s origin.
  const railRowTop = (list: HTMLElement, row: HTMLElement): number =>
    row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
  // A short, eased tween over the list's own scrollTop. Only the rail list
  // may move — revealing the row by hand keeps a content-paned horizontal
  // scroll from being dragged along by a walk up the scrollable ancestors.
  const railTweenRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (railTweenRef.current !== null) {
        cancelAnimationFrame(railTweenRef.current);
      }
    },
    [],
  );
  const animateRailTo = (list: HTMLElement, target: number) => {
    // A second locate before the first tween finishes must replace it, not
    // race it: concurrent rAF loops write the same scrollTop each frame.
    if (railTweenRef.current !== null) {
      cancelAnimationFrame(railTweenRef.current);
      railTweenRef.current = null;
    }
    const start = list.scrollTop;
    const delta = target - start;
    if (Math.abs(delta) < 1) {
      list.scrollTop = target;
      return;
    }
    const duration = 320;
    const begin = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - begin) / duration);
      const eased = 1 - (1 - t) * (1 - t) * (1 - t);
      list.scrollTop = start + delta * eased;
      if (t < 1) {
        railTweenRef.current = requestAnimationFrame(step);
      } else {
        railTweenRef.current = null;
      }
    };
    railTweenRef.current = requestAnimationFrame(step);
  };
  useEffect(() => {
    // In the Agent pane the rail follows the *reading line* instead (the
    // effect below): the reader scrolls the transcript, not the rail, so the
    // newest-event selection is not where their eyes are. Preview / Code keep
    // this selection-driven reveal — there the selected row is the content.
    if (viewMode === "agent") {
      return;
    }
    const row = selectedRowRef.current;
    const list = row?.closest<HTMLElement>(".payload-surface__atom-list");
    if (!row || !list) {
      return;
    }
    const rowTop = railRowTop(list, row);
    const target = revealTarget(list, rowTop, rowTop + row.offsetHeight, 0);
    if (target === null) {
      return;
    }
    // A bump to the locate token is the only explicit "show me the source"
    // signal — animate it. Live follow / stream batches jump instantly.
    const animate = railLocateRequest !== lastLocateRequestRef.current;
    lastLocateRequestRef.current = railLocateRequest;
    if (animate) {
      animateRailTo(list, target);
    } else {
      list.scrollTop = target;
    }
  }, [atoms.length, following, railRevealRequest, selectedEventId, railLocateRequest, viewMode]);
  // The Agent pane's reading line moves through the chain as the reader
  // scrolls; the rail follows it: when the reading line lands on an atom that
  // drifted out of the rail's visible band, that row is scrolled back in —
  // even when it is the selected one, because reading the selected step by
  // scrolling is still a scroll move, not a pick. This runs while Live follow
  // is armed too: following advances the *selection* to the newest event, but
  // a reader who scrolled up through the transcript is looking at an older
  // card, and the rail must show the atom behind that card. An explicit
  // locate just fired is animated by the reveal above, so it is yielded to
  // here instead of raced.
  useEffect(() => {
    if (!contentActiveEventId) {
      return;
    }
    if (railLocateRequest !== lastFollowLocateRef.current) {
      lastFollowLocateRef.current = railLocateRequest;
      return;
    }
    const row = contentActiveRowRef.current;
    const list = row?.closest<HTMLElement>(".payload-surface__atom-list");
    if (!row || !list) {
      return;
    }
    const rowTop = railRowTop(list, row);
    const target = revealTarget(list, rowTop, rowTop + row.offsetHeight, 8);
    if (target === null) {
      return;
    }
    list.scrollTop = target;
  }, [contentActiveEventId, railLocateRequest, viewMode]);
  const atomRefs = useRef<Array<HTMLButtonElement | null>>([]);
  // The reader's scroll position in the two preview panes, written by their
  // onScroll handlers (ref writes only — a streamed batch must not re-render).
  // While a live run executes, following advances the selection to every new
  // event, and a streamed message arrives as a new event every ~800ms: the
  // preview switches content under the reader, and replacing the rendered HTML
  // clamps the panes' scroll back to the start whenever the new content is
  // narrower or shorter. The memo restores the position, so the line the
  // reader was on stays put while the message grows underneath it.
  const readerScrollRef = useRef({
    contentTop: 0,
    contentLeft: 0,
    relatedTop: 0,
    relatedLeft: 0,
  });
  // The rail row the reader picked themselves. That switch opens the payload
  // from its top; every other selection change (the follow advance, a LOG /
  // canvas pick while the layer is open) preserves the memo instead — the
  // reader's position belongs to the reader.
  const railPickedEventRef = useRef("");
  const contentBodyRef = useRef<HTMLDivElement | null>(null);
  const relatedBodyRef = useRef<HTMLDivElement | null>(null);
  const handleContentScroll = (event: UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    readerScrollRef.current.contentTop = el.scrollTop;
    readerScrollRef.current.contentLeft = el.scrollLeft;
  };
  const handleRelatedScroll = (event: UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    readerScrollRef.current.relatedTop = el.scrollTop;
    readerScrollRef.current.relatedLeft = el.scrollLeft;
  };
  // The Preview / Code panes show one atom at a time (the selected event). A
  // reader who has scrolled the pane away from where it was opened can bring
  // the source atom back into the rail with this: it marks the atom the pane
  // is showing and forces the selected-row reveal to run over the rail.
  const handleLocateAtom = () => {
    if (selectedEventId) {
      setContentActiveEventId(selectedEventId);
    }
    setRailLocateRequest((value) => value + 1);
  };
  // Runs after each preview change commits. An explicit rail pick anchors the
  // panes to the top; anything else restores the memo (the browser clamps
  // whatever the new content cannot honour, so a shorter payload never leaves
  // the reader stranded past its end). The pick mark is consumed on every run,
  // and a switch into the Code view unmounts both panes and starts the memo
  // over, so coming back opens from the top.
  useLayoutEffect(() => {
    const picked = railPickedEventRef.current;
    railPickedEventRef.current = "";
    const content = contentBodyRef.current;
    const related = relatedBodyRef.current;
    if (!content) {
      readerScrollRef.current = { contentTop: 0, contentLeft: 0, relatedTop: 0, relatedLeft: 0 };
      return;
    }
    if (picked && picked === selectedEventId) {
      readerScrollRef.current = { contentTop: 0, contentLeft: 0, relatedTop: 0, relatedLeft: 0 };
      content.scrollTop = 0;
      content.scrollLeft = 0;
      if (related) {
        related.scrollTop = 0;
        related.scrollLeft = 0;
      }
      return;
    }
    const memo = readerScrollRef.current;
    content.scrollTop = memo.contentTop;
    content.scrollLeft = memo.contentLeft;
    if (related) {
      related.scrollTop = memo.relatedTop;
      related.scrollLeft = memo.relatedLeft;
    }
  }, [preview.contentHtml, selectedEventId, viewMode]);
  const rowCount = useMemo(
    () => railItems.reduce((total, item) => total + (item.kind === "atom" ? 1 : 0), 0),
    [railItems],
  );
  // Stable per batch ( rowCount moves only with the chain ): the memoized rail
  // rows below key on these identities, so a per-second re-render reuses the
  // same row elements and React bails out of re-diffing the whole rail.
  const handleAtomKeyDown = useCallback(
    (keyEvent: KeyboardEvent<HTMLButtonElement>, position: number) => {
      const step =
        keyEvent.key === "ArrowDown" ? 1 : keyEvent.key === "ArrowUp" ? -1 : 0;
      if (!step && keyEvent.key !== "Home" && keyEvent.key !== "End") {
        return;
      }
      keyEvent.preventDefault();
      const target =
        keyEvent.key === "Home"
          ? 0
          : keyEvent.key === "End"
            ? rowCount - 1
            : (position + step + rowCount) % rowCount;
      atomRefs.current[target]?.focus();
    },
    [rowCount],
  );
  // Refs are filled in render order; reset the stale tail when the run's row
  // count shrinks (a session switch) so End cannot focus a detached button.
  atomRefs.current.length = rowCount;
  const selectAtom = useCallback(
    (atomId: string, eventId: string) => {
      onSelectAtom(atomId, eventId);
      setAgentLocateRequest((current) => current + 1);
    },
    [onSelectAtom],
  );
  const handleLocatePartner = useCallback(
    (partnerId: string) => {
      const partner = atoms.find((atom) => atom.id === partnerId);
      if (partner) {
        selectAtom(partner.atomId, partner.id);
      }
    },
    [atoms, selectAtom],
  );
  // Agent steps and the rail commit through the same selection state: a step
  // only knows an event id and resolves its atom here, never a second store.
  const handleAgentSelectEvent = useCallback(
    (eventId: string) => {
      handleLocatePartner(eventId);
      setRailRevealRequest((current) => current + 1);
    },
    [handleLocatePartner],
  );

  // ── Agent message mode's split workspace ────────────────────────────────
  // The right-hand content area is a tabbed workspace beside the active
  // reading behind a draggable divider. Every pane is scoped to the current
  // message: multiple sub agent transcripts, plus Todos / Sub Agents / MAIN /
  // JSON functions. The width and collapsed flag persist as preferences.
  const [splitWidth, setSplitWidth] = useState(() =>
    resolveAgentSplitWidth(window.localStorage),
  );
  const [splitDragging, setSplitDragging] = useState(false);
  // One-shot locate target per tab: clicking 定位 on a communication record
  // opens the target session's tab AND scrolls its transcript to that exact
  // event, instead of merely switching tabs.
  const [locateTargets, setLocateTargets] = useState<
    Record<string, { eventId: string; seq: number }>
  >({});
  const locateSeqRef = useRef(0);
  const focusTabEvent = useCallback((tabId: string, eventId: string) => {
    locateSeqRef.current += 1;
    setLocateTargets((previous) => ({
      ...previous,
      [tabId]: { eventId, seq: locateSeqRef.current },
    }));
  }, []);
  const setSplitPaneCollapsed = useCallback(
    (collapsed: boolean) => {
      onSplitCollapsedChange?.(collapsed);
    },
    [onSplitCollapsedChange],
  );
  const [menuAnchor, setMenuAnchor] = useState<{ x: number; y: number } | null>(
    null,
  );
  // The add-tab menu is portaled to the body: the Tab strip scrolls
  // horizontally and the transcript's progress strip paints at z-index 30,
  // so an in-flow dropdown would be clipped / crossed by that hairline.
  useEffect(() => {
    if (!menuAnchor) {
      return undefined;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        !target?.closest(
          ".payload-surface__agent-menu, .payload-surface__agent-tab-add",
        )
      ) {
        setMenuAnchor(null);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuAnchor(null);
      }
    };
    globalThis.document.addEventListener("pointerdown", onPointerDown);
    globalThis.document.addEventListener("keydown", onKeyDown);
    return () => {
      globalThis.document.removeEventListener("pointerdown", onPointerDown);
      globalThis.document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuAnchor]);
  // The left event rail is also user-resizable: dragging its right edge hands
  // width to the transcript (and the split workspace) and persists the choice.
  const [railWidth, setRailWidth] = useState<number | null>(() =>
    resolveAgentRailWidth(window.localStorage),
  );
  const [railDragging, setRailDragging] = useState(false);
  const railDragRef = useRef<{
    startX: number;
    startWidth: number;
    maxWidth: number;
    latest: number;
  } | null>(null);
  const splitWidthRef = useRef(splitWidth);
  splitWidthRef.current = splitWidth;
  const splitRef = useRef<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLDivElement | null>(null);
  const dividerDragRef = useRef<{
    startX: number;
    startWidth: number;
    maxWidth: number;
    /** Last computed width — React state may not have committed between the
     *  final pointermove and pointerup, so persistence reads this, never the
     *  possibly-stale render-time ref. */
    latest: number;
  } | null>(null);

  // Tab state is keyed by message: stepping to another message resets the
  // tabs to that message's default pane without any effect-driven flicker.
  const paneIds = useMemo(
    () => agentSplitPanes.map((pane) => pane.id),
    [agentSplitPanes],
  );
  const paneIdsKey = paneIds.join("|");
  const workspaceKey = `${agentSplitMessageKey}::${agentSplitDefaultPaneId ?? ""}`;
  const [tabState, setTabState] = useState<{
    workspaceKey: string;
    open: string[];
    closed: string[];
    active: string | null;
  }>({ workspaceKey: "", open: [], closed: [], active: null });
  const initialPaneId = agentSplitDefaultPaneId ?? paneIds[0] ?? null;
  const currentTabState =
    tabState.workspaceKey === workspaceKey
      ? tabState
      : {
          workspaceKey,
          open: initialPaneId ? [initialPaneId] : [],
          closed: [],
          active: initialPaneId,
        };
  const tabStateRef = useRef(currentTabState);
  tabStateRef.current = currentTabState;

  // A sub agent spawned while the message is live opens itself in the split
  // content area; explicitly closed tabs stay closed.
  useEffect(() => {
    const base = tabStateRef.current;
    const fresh = paneIds.filter(
      (id) =>
        id.startsWith("subagent:") &&
        !base.open.includes(id) &&
        !base.closed.includes(id),
    );
    if (!fresh.length) {
      return;
    }
    setTabState({
      workspaceKey,
      open: [...base.open, ...fresh],
      closed: base.closed,
      active: fresh[fresh.length - 1] ?? base.active,
    });
    setSplitPaneCollapsed(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paneIdsKey, workspaceKey]);

  const openTab = useCallback(
    (id: string, eventId?: string) => {
      setTabState((previous) => {
        const base =
          previous.workspaceKey === workspaceKey
            ? previous
            : tabStateRef.current;
        return {
          workspaceKey,
          open: base.open.includes(id) ? base.open : [...base.open, id],
          closed: base.closed.filter((item) => item !== id),
          active: id,
        };
      });
      setSplitPaneCollapsed(false);
      setMenuAnchor(null);
      if (eventId) {
        focusTabEvent(id, eventId);
      }
    },
    [workspaceKey, setSplitPaneCollapsed, focusTabEvent],
  );
  const closeTab = useCallback(
    (id: string) => {
      // With no tab left selected the split content area has nothing to show:
      // fold the pane away instead of leaving an empty workbench behind.
      if (tabStateRef.current.open.length <= 1) {
        setSplitPaneCollapsed(true);
      }
      setTabState((previous) => {
        const base =
          previous.workspaceKey === workspaceKey
            ? previous
            : tabStateRef.current;
        const open = base.open.filter((item) => item !== id);
        return {
          workspaceKey,
          open,
          closed: base.closed.includes(id)
            ? base.closed
            : [...base.closed, id],
          active: base.active === id ? open[open.length - 1] ?? null : base.active,
        };
      });
    },
    [workspaceKey, setSplitPaneCollapsed],
  );
  const selectTab = useCallback(
    (id: string) => {
      setTabState((previous) => {
        const base =
          previous.workspaceKey === workspaceKey
            ? previous
            : tabStateRef.current;
        return { ...base, workspaceKey, active: id };
      });
      setMenuAnchor(null);
    },
    [workspaceKey],
  );
  const openSubagentTab = useCallback(
    (sessionKey: string, eventId?: string) => {
      const match = agentSplitPanes.find(
        (pane) =>
          (pane.kind === "subagent" || pane.kind === "main") &&
          pane.key === sessionKey,
      );
      if (match) {
        openTab(match.id, eventId);
        return;
      }
      // A communication record whose event lives in the primary reading (for
      // example the parent's SubagentStart): locate it there rather than
      // navigating the console away.
      if (eventId) {
        const atom = atoms.find((item) => item.id === eventId);
        if (atom) {
          selectAtom(atom.atomId, eventId);
          return;
        }
      }
      onOpenSession?.(sessionKey, eventId);
    },
    [agentSplitPanes, atoms, onOpenSession, openTab, selectAtom],
  );
  const activePane =
    agentSplitPanes.find((pane) => pane.id === currentTabState.active) ?? null;
  const visibleTabs = useMemo(
    () =>
      currentTabState.open
        .map((id) => agentSplitPanes.find((pane) => pane.id === id))
        .filter((pane): pane is AgentSplitPaneModel => Boolean(pane)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agentSplitPanes, currentTabState.open],
  );
  const selectedCodeValue = useMemo(() => {
    const atom = atoms.find((item) => item.id === selectedEventId);
    if (atom) {
      const payload = resolvePayload(atom.atomId, atom.id, "raw");
      if (payload !== null && payload !== undefined) {
        return payload;
      }
    }
    const fallbackId = atoms.at(-1)?.id;
    return fallbackId
      ? (document.eventById.get(fallbackId)?.payload ?? null)
      : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atoms, document.eventById, resolvePayload, selectedEventId]);
  const clampSplitWidth = useCallback((width: number): number => {
    const container = splitRef.current;
    const available = container
      ? container.getBoundingClientRect().width
      : width + agentSplitBounds.primaryMin;
    const maxWidth = Math.max(
      agentSplitBounds.min,
      available - agentSplitBounds.primaryMin,
    );
    return Math.min(
      maxWidth,
      Math.max(agentSplitBounds.min, Math.round(width)),
    );
  }, []);
  const persistSplitWidth = useCallback((width: number) => {
    writeStorageValue(
      window.localStorage,
      storageKeys.agentSplitWidth,
      String(width),
    );
  }, []);
  const handleDividerPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) {
        return;
      }
      const container = splitRef.current;
      if (!container) {
        return;
      }
      const secondary = container.querySelector<HTMLElement>(
        ".payload-surface__agent-pane--secondary",
      );
      const startWidth =
        secondary?.getBoundingClientRect().width ?? splitWidthRef.current;
      dividerDragRef.current = {
        startX: event.clientX,
        startWidth,
        latest: startWidth,
        maxWidth: Math.max(
          agentSplitBounds.min,
          container.getBoundingClientRect().width -
            agentSplitBounds.primaryMin,
        ),
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      setSplitDragging(true);
    },
    [],
  );
  const handleDividerPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dividerDragRef.current;
      if (!drag) {
        return;
      }
      const next = drag.startWidth + (drag.startX - event.clientX);
      drag.latest = Math.min(
        drag.maxWidth,
        Math.max(agentSplitBounds.min, Math.round(next)),
      );
      setSplitWidth(drag.latest);
    },
    [],
  );
  const handleDividerPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dividerDragRef.current;
      if (!drag) {
        return;
      }
      dividerDragRef.current = null;
      // The browser releases pointer capture implicitly on pointerup; the
      // explicit release only runs when the capture is still held.
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      setSplitDragging(false);
      persistSplitWidth(drag.latest);
    },
    [persistSplitWidth],
  );
  const handleDividerKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const step =
        event.key === "ArrowLeft"
          ? 24
          : event.key === "ArrowRight"
            ? -24
            : 0;
      if (!step) {
        return;
      }
      event.preventDefault();
      setSplitWidth((current) => {
        const next = clampSplitWidth(current + step);
        persistSplitWidth(next);
        return next;
      });
    },
    [clampSplitWidth, persistSplitWidth],
  );
  const resetSplitWidth = useCallback(() => {
    const next = clampSplitWidth(agentSplitBounds.default);
    setSplitWidth(next);
    persistSplitWidth(next);
  }, [clampSplitWidth, persistSplitWidth]);
  useEffect(() => {
    if (
      viewMode === "agent" &&
      agentSplitPanes.length > 0 &&
      visibleTabs.length === 0 &&
      !splitCollapsed
    ) {
      setSplitPaneCollapsed(true);
    }
  }, [
    viewMode,
    agentSplitPanes.length,
    visibleTabs.length,
    splitCollapsed,
    setSplitPaneCollapsed,
  ]);
  const lastFunctionSeqRef = useRef(0);
  useEffect(() => {
    if (
      !pendingFunctionTab ||
      pendingFunctionTab.seq === lastFunctionSeqRef.current
    ) {
      return;
    }
    lastFunctionSeqRef.current = pendingFunctionTab.seq;
    openTab(pendingFunctionTab.id);
  }, [pendingFunctionTab, openTab]);

  // ── Left event rail width drag ─────────────────────────────────────────
  const persistRailWidth = useCallback((width: number) => {
    writeStorageValue(
      window.localStorage,
      storageKeys.payloadRailWidth,
      String(width),
    );
  }, []);
  const handleRailDividerPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) {
        return;
      }
      const rail = mainRef.current?.querySelector<HTMLElement>(
        ".payload-surface__rail",
      );
      const container = mainRef.current;
      if (!rail || !container) {
        return;
      }
      const startWidth = rail.getBoundingClientRect().width;
      const available = container.getBoundingClientRect().width;
      const reserved = splitCollapsed ? 0 : splitWidthRef.current;
      railDragRef.current = {
        startX: event.clientX,
        startWidth,
        maxWidth: Math.max(
          payloadRailBounds.min,
          Math.min(payloadRailBounds.max, available - reserved - 360),
        ),
        latest: Math.round(startWidth),
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      setRailDragging(true);
    },
    [splitCollapsed],
  );
  const handleRailDividerPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = railDragRef.current;
      if (!drag) {
        return;
      }
      drag.latest = Math.min(
        drag.maxWidth,
        Math.max(payloadRailBounds.min, Math.round(drag.startWidth + event.clientX - drag.startX)),
      );
      setRailWidth(drag.latest);
    },
    [],
  );
  const handleRailDividerPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = railDragRef.current;
      if (!drag) {
        return;
      }
      railDragRef.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      setRailDragging(false);
      persistRailWidth(drag.latest);
    },
    [persistRailWidth],
  );
  const handleRailDividerKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const step =
        event.key === "ArrowRight"
          ? 24
          : event.key === "ArrowLeft"
            ? -24
            : 0;
      if (!step) {
        return;
      }
      event.preventDefault();
      const next = Math.min(
        payloadRailBounds.max,
        Math.max(payloadRailBounds.min, (railWidth ?? payloadRailBounds.default) + step),
      );
      setRailWidth(next);
      persistRailWidth(next);
    },
    [persistRailWidth, railWidth],
  );
  const resetRailWidth = useCallback(() => {
    setRailWidth(null);
    writeStorageValue(window.localStorage, storageKeys.payloadRailWidth, "");
  }, []);

  // Switching from the Agent pane into Preview / Code must carry the atom the
  // reader was on: otherwise those panes keep showing an older selection and
  // the rail cannot say which atom a preview belongs to. Commit the reading
  // line as the selection, then the single shared selection drives all views.
  const committedViewRef = useRef<PayloadViewMode>(viewMode);
  useEffect(() => {
    const previous = committedViewRef.current;
    committedViewRef.current = viewMode;
    if (previous !== "agent" || viewMode === "agent") {
      return;
    }
    if (!contentActiveEventId || contentActiveEventId === selectedEventId) {
      return;
    }
    const atom = atoms.find((item) => item.id === contentActiveEventId);
    if (atom) {
      onSelectAtom(atom.atomId, atom.id);
    }
  }, [atoms, contentActiveEventId, onSelectAtom, selectedEventId, viewMode]);

  // Outside the Agent pane nothing reports a reading line, so the inspected
  // event is the one the reader picked in the rail (or carried over above).
  useEffect(() => {
    if (viewMode === "agent") {
      return;
    }
    setContentActiveEventId(selectedEventId || null);
  }, [selectedEventId, viewMode]);

  // The rail is one element per run event — with a 20k-event run that is the
  // largest DOM subtree in the console, and a per-second root re-render used
  // to re-diff all of it while nothing had changed. Memoize the element array
  // on its batch-stable inputs: the root's `now` tick then re-renders the
  // wrapper, React sees identical child elements and bails out per row. The
  // bodies carry no per-tick state — timestamps and durations are recorded
  // values, and the clock chip lives in the transcript head.
  const railRows = useMemo(
    () =>
      railItems.map((item, railIndex) => {
        if (item.kind === "turn") {
          // Key by position, never by the turn value: two groups can
          // legitimately repeat a number (a source that restarts its
          // counter), and duplicate keys leave orphaned chips behind.
          return (
            <div
              aria-label={`Turn ${item.turn}`}
              className="atomic-log__turn payload-surface__turn"
              key={`rail-turn-${railIndex}`}
            >
              <span>{String(item.turn).padStart(2, "0")}</span>
            </div>
          );
        }
        const atom = item.atom;
        const hookPhase = hookPhaseOf(atom.eventName);
        const selected = atom.id === selectedEventId;
        const contentActive = atom.id === contentActiveEventId;
        const running = atom.id === runningEventId;
        const partnerSelected =
          atom.pairLink?.partnerId === selectedEventId;
        const rowPosition = item.row;
        return (
          <li key={atom.id}>
            <button
              aria-current={selected ? "true" : undefined}
              aria-label={`${atom.sequence} 第 ${atom.turn} 轮 ${atom.key} ${atom.action} ${atom.summary}`}
              className={cn(
                "atomic-log__row payload-surface__atom",
                `tone-${atom.tone || "unknown"}`,
                hookPhase && `hook-${hookPhase}`,
                running && "is-running",
                selected && !running && "is-selected",
                !selected && contentActive && "is-content-active",
                partnerSelected && !selected && "is-pair-partner",
              )}
              onClick={() => {
                railPickedEventRef.current = atom.id;
                selectAtom(atom.atomId, atom.id);
              }}
              onKeyDown={(keyEvent) =>
                handleAtomKeyDown(keyEvent, rowPosition)
              }
              onPointerEnter={(pointerEvent) =>
                openAtomHover(atom, pointerEvent.currentTarget)
              }
              onPointerLeave={closeAtomHover}
              ref={(node) => {
                if (selected) {
                  selectedRowRef.current = node;
                }
                if (contentActive) {
                  contentActiveRowRef.current = node;
                } else if (contentActiveRowRef.current === node) {
                  // The reading line moved on: drop the stale anchor so
                  // the follow effect can never scroll to a row that no
                  // longer represents the card on screen.
                  contentActiveRowRef.current = null;
                }
                atomRefs.current[rowPosition] = node;
              }}
              type="button"
            >
              <span className="log-sequence">{atom.sequence}</span>
              <i aria-hidden="true" className="phase-dot" />
              <strong className="atomic-log__name">
                {atom.type?.trim() ? (
                  <span
                    className={cn(
                      "atomic-log__type",
                      "payload-surface__atom-type",
                      `tone-${atom.typeTone}`,
                    )}
                  >
                    {atom.type}
                  </span>
                ) : null}
                <span className="atomic-log__key">{atom.key}</span>
              </strong>
              <time dateTime={atom.timestamp}>
                <span>{atom.dateLabel}</span>
                {atom.clockLabel}
              </time>
              <small>
                <span>{atom.action}</span>
                <span className="atomic-log__summary">
                  {atom.summary}
                </span>
                {atom.durationLabel !== null || atom.pairLink ? (
                  <span className="atomic-log__tail">
                    {atom.durationLabel !== null ? (
                      <span
                        className={`atomic-log__duration heat-${atom.durationHeat}`}
                      >
                        {atom.durationLabel}
                      </span>
                    ) : null}
                    {atom.pairLink ? (
                      <PairLinkMarker
                        link={atom.pairLink}
                        onLocate={handleLocatePartner}
                      />
                    ) : null}
                  </span>
                ) : null}
              </small>
            </button>
          </li>
        );
      }),
    [
      railItems,
      selectedEventId,
      contentActiveEventId,
      runningEventId,
      selectAtom,
      handleAtomKeyDown,
      openAtomHover,
      closeAtomHover,
      handleLocatePartner,
    ],
  );

  // No run open (or no snapshot yet): the canvas view says so in place instead
  // of drawing an empty rail beside an empty reading.
  if (!atoms.length) {
    return (
      <section aria-label={label} className="payload-surface">
        <div
          aria-busy={loading || undefined}
          className="payload-surface__empty"
          role="status"
        >
          {/* A first snapshot in flight: only the staggered skeleton of the
              step chain — the same phased pulse the topology and RUN HISTORY
              loaders use. No badge, eyebrow or caption: the pulse alone says
              "loading". */}
          {loading ? (
            <>
              <span className="sr-only">正在载入捕获事件…</span>
              <div
                aria-hidden="true"
                className="payload-surface__empty-skeleton"
              >
                {[0, 1, 2].map((index) => (
                  <span
                    className="payload-surface__empty-skeleton-row"
                    key={index}
                    style={{ "--skeleton-index": index } as CSSProperties}
                  >
                    <i className="payload-surface__empty-skeleton-dot" />
                    <span className="payload-surface__empty-skeleton-lines">
                      <i />
                      <i />
                    </span>
                  </span>
                ))}
              </div>
            </>
          ) : (
            <>
              {/* A large AI-message glyph gives the empty canvas a focal
                  point: the icon reads as "no Agent messages yet" before the
                  caption. */}
              <span className="payload-surface__empty-icon" aria-hidden="true">
                <BotMessageSquare />
              </span>
              <span className="eyebrow">AGENT RECORD</span>
              <p>选择一条运行查看 Agent 记录</p>
            </>
          )}
        </div>
      </section>
    );
  }

  // One content tree, one shell: the canvas view. The shared reading keeps its
  // own head (which run, which message, which of Agent / Preview / Code) while
  // the canvas toolbar keeps the app chrome around it.
  return (
    <section aria-label={label} className="payload-surface">
      {/* The agent badge, message stepper and Agent / Preview / Code switch all
          live in the one canvas toolbar above; the reading surface starts at
          its chain, with no second header of its own. */}
      <div
        className={cn(
          "payload-surface__main",
          railDragging && "is-rail-dragging",
        )}
        ref={mainRef}
      >
        <nav
          aria-label="运行的消息链路"
          className={cn(
            "payload-surface__rail",
            railCollapsed && "is-collapsed",
          )}
          style={
            railCollapsed || railWidth === null
              ? undefined
              : { width: railWidth }
          }
        >
            {/* Folded via the top header's toggle. The head and chain stay
                mounted — CSS hides them — so the rail's scroll position
                survives a fold/unfold round-trip. */}
            <header className="payload-surface__rail-head">
              <InputGroup
                className="payload-surface__rail-search"
                aria-label="搜索消息链路"
              >
                <InputGroupInput
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="搜索事件或内容"
                  value={query}
                />
                <InputGroupAddon align="inline-start">
                  <Search aria-hidden="true" />
                </InputGroupAddon>
                {query ? (
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton
                      aria-label="清空搜索"
                      onClick={() => setQuery("")}
                    >
                      <X aria-hidden="true" />
                    </InputGroupButton>
                  </InputGroupAddon>
                ) : null}
              </InputGroup>
              {/* Jump to either end of the chain without arming Live. These
                  live in the header, never over the list where a chevron
                  would cover a row; both stay mounted with their width
                  reserved so the search box beside them never shifts. */}
              <div className="payload-surface__rail-scroll-controls">
                <button
                  aria-label="滚动到顶部"
                  className="payload-surface__rail-scroll-button"
                  disabled={!railEdges.canScrollUp}
                  onClick={() => scrollRailToEdge("top")}
                  title="滚动到顶部"
                  type="button"
                >
                  <ChevronUp aria-hidden="true" />
                </button>
                <button
                  aria-label="滚动到底部"
                  className="payload-surface__rail-scroll-button"
                  disabled={!railEdges.canScrollDown}
                  onClick={() => scrollRailToEdge("bottom")}
                  title="滚动到底部"
                  type="button"
                >
                  <ChevronDown aria-hidden="true" />
                </button>
              </div>
              {onFollowingChange ? (
                <button
                  aria-pressed={following}
                  className={cn(
                    "payload-surface__follow",
                    following && "is-armed",
                  )}
                  disabled={!followAvailable}
                  onClick={() => {
                    onFollowingChange(!following);
                    // 在 Agent 子视图下，从关到开 Live 时把读者带回当前 live
                    // 子消息：arm 会让 app 把选中事件切到最新一条，bump locate
                    // token 让 Agent 转录显式定位到那个子消息。不这样做的话
                    // Live 只静默改选中，读历史的人留在原地——点了 Live 却没
                    // 跳过去。disarm（开→关）是"钉住当前"，不需要跳转。
                    if (viewMode === "agent" && !following) {
                      setAgentLocateRequest((value) => value + 1);
                    }
                  }}
                  title={
                    following
                      ? "正在实时跟随执行中的消息，点击暂停跟随"
                      : followAvailable
                        ? "跳到最新事件并跟随执行中的消息"
                        : "运行结束后无可跟随的实时消息"
                  }
                  type="button"
                >
                  <Radio aria-hidden="true" />
                  Live
                </button>
              ) : null}
            </header>
            <ul
              className="payload-surface__atom-list"
              onScroll={syncRailEdges}
              ref={railListRef}
            >
              {railItems.length === 0 ? (
                <output className="payload-surface__rail-empty">
                  没有匹配的事件
                </output>
              ) : null}
              {railRows}
            </ul>
        </nav>
        {railCollapsed ? null : (
          <div
            aria-label="拖拽调整事件栏宽度"
            aria-orientation="vertical"
            aria-valuenow={Math.round(railWidth ?? payloadRailBounds.default)}
            aria-valuemin={payloadRailBounds.min}
            className="payload-surface__rail-divider"
            onDoubleClick={resetRailWidth}
            onKeyDown={handleRailDividerKeyDown}
            onPointerDown={handleRailDividerPointerDown}
            onPointerMove={handleRailDividerPointerMove}
            onPointerUp={handleRailDividerPointerUp}
            role="separator"
            tabIndex={0}
            title="拖拽调整事件栏宽度 · 双击复位"
          >
            <i aria-hidden="true" />
          </div>
        )}
        <div
          className={cn(
            "payload-surface__content",
            entering && "is-entering",
          )}
        >
          {viewMode === "agent" ? (
            <div
              className={cn(
                "payload-surface__agent-split",
                splitDragging && "is-dragging",
                splitCollapsed && agentSplitPanes.length > 0 && "is-pane-collapsed",
              )}
              ref={splitRef}
            >
              <div className="payload-surface__agent-pane payload-surface__agent-pane--primary">
                <AgentTranscript
                  view={agentView}
                  selectedEventId={selectedEventId || null}
                  onSelectEvent={handleAgentSelectEvent}
                  questionBinding={questionBinding}
                  questionEventId={questionEventId}
                  live={agentRunExecuting}
                  apiBase={apiBase}
                  locateRequest={agentLocateRequest}
                  runDurationMs={agentRunDurationMs}
                  runState={agentRunState}
                  onActiveEventChange={setContentActiveEventId}
                  onReturnToBottom={onReturnToBottom}
                  todos={document.todos}
                  agentSummary={agentSummary}
                  subagentGraph={subagentGraph}
                  statusBySessionKey={statusBySessionKey}
                  onOpenSession={onOpenSession}
                  onOpenSubagentTab={openSubagentTab}
                  messageKey={messageKey}
                />
              </div>
              {agentSplitPanes.length > 0 ? (
                <>
                    {splitCollapsed ? null : (
                      <div
                        aria-label="拖拽调整分栏宽度"
                        aria-orientation="vertical"
                        aria-valuenow={Math.round(splitWidth)}
                        aria-valuemin={agentSplitBounds.min}
                        className="payload-surface__agent-divider"
                        onDoubleClick={resetSplitWidth}
                        onKeyDown={handleDividerKeyDown}
                        onPointerDown={handleDividerPointerDown}
                        onPointerMove={handleDividerPointerMove}
                        onPointerUp={handleDividerPointerUp}
                        role="separator"
                        tabIndex={0}
                        title="拖拽调整宽度 · 双击复位"
                      >
                        <i aria-hidden="true" />
                      </div>
                    )}
                    {/* One persistent element across collapse / expand so the
                        width transition animates instead of swapping nodes. */}
                    <aside
                      className={cn(
                        "payload-surface__agent-pane payload-surface__agent-pane--secondary",
                        splitCollapsed && "is-collapsed",
                      )}
                      style={{ width: splitCollapsed ? 0 : splitWidth }}
                    >
                      {splitCollapsed ? null : (
                        <>
                      <header className="payload-surface__agent-tabbar">
                        <div
                          aria-label="分栏内容 Tab"
                          className="payload-surface__agent-tabs"
                          role="tablist"
                        >
                          {visibleTabs.map((pane) => {
                            const isActive = pane.id === activePane?.id;
                            return (
                              <div
                                className={cn(
                                  "payload-surface__agent-tab",
                                  isActive && "is-active",
                                )}
                                key={pane.id}
                                role="presentation"
                              >
                                <button
                                  aria-selected={isActive}
                                  className="payload-surface__agent-tab-select"
                                  onClick={() => selectTab(pane.id)}
                                  role="tab"
                                  title={pane.name || pane.title}
                                  type="button"
                                >
                                  {pane.kind === "subagent" ? (
                                    <GitFork aria-hidden="true" />
                                  ) : pane.kind === "main" ? (
                                    <Bot aria-hidden="true" />
                                  ) : pane.kind === "todos" ? (
                                    <ListTodo aria-hidden="true" />
                                  ) : pane.kind === "subagents" ? (
                                    <BotMessageSquare aria-hidden="true" />
                                  ) : (
                                    <Code2 aria-hidden="true" />
                                  )}
                                  <span>{pane.title}</span>
                                </button>
                                <button
                                  aria-label={`关闭 ${pane.title}`}
                                  className="payload-surface__agent-tab-close"
                                  onClick={() => closeTab(pane.id)}
                                  title="关闭"
                                  type="button"
                                >
                                  <X aria-hidden="true" />
                                </button>
                              </div>
                            );
                          })}
                          {/* The "+" sits immediately after the last tab, not
                              pinned to the far right. `position: sticky; right: 0`
                              inside the scroll container keeps it reachable at
                              the end when the tabs overflow the split width. */}
                          <div className="payload-surface__agent-tab-add">
                            <button
                              aria-expanded={Boolean(menuAnchor)}
                              aria-label="新增标签页"
                              className={cn(
                                "payload-surface__agent-rail-toggle",
                                menuAnchor && "is-active",
                              )}
                              onClick={(event) => {
                                if (menuAnchor) {
                                  setMenuAnchor(null);
                                } else {
                                  const rect = event.currentTarget.getBoundingClientRect();
                                  setMenuAnchor({ x: rect.left, y: rect.bottom + 4 });
                                }
                              }}
                              type="button"
                            >
                              <Plus aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </header>
                      <div
                        aria-label="分栏内容"
                        className="payload-surface__agent-pane-body"
                        role="tabpanel"
                      >
                        {activePane ? (
                          <AgentSplitTabBody
                            pane={activePane}
                            platform={document.platform}
                            apiBase={apiBase}
                            subagentGraph={subagentGraph}
                            statusBySessionKey={statusBySessionKey}
                            onOpenSubagentTab={openSubagentTab}
                            codeValue={selectedCodeValue}
                            locateTarget={
                              activePane
                                ? locateTargets[activePane.id] ?? null
                                : null
                            }
                          />
                        ) : (
                          <div className="payload-surface__agent-empty">
                            点击「+」打开 Sub Agent 或功能
                          </div>
                        )}
                      </div>
                        </>
                      )}
                    </aside>
                </>
              ) : null}
            </div>
          ) : viewMode === "preview" ? (
            <div className="payload-surface__preview-grid">
              {preview.showQuestion ? (
                <section className="payload-surface__pane payload-surface__pane--content">
                  <h4 className="payload-surface__pane-title">原子内容</h4>
                  <div className="preview-mac-frame">
                    <div className="preview-mac-frame__bar">
                      <span className="preview-mac-frame__dots" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                      <span className="preview-mac-frame__label">
                        {activeRow?.eventName || activeRow?.key || "Preview"}
                      </span>
                      <button
                        className="preview-mac-frame__locate"
                        onClick={handleLocateAtom}
                        type="button"
                      >
                        <Crosshair data-icon="inline-start" />
                        定位
                      </button>
                    </div>
                    <div
                      className="preview-mac-frame__scroll"
                      onScroll={handleContentScroll}
                      ref={contentBodyRef}
                    >
                      <QuestionPreview
                        payload={payloadBodyOf(activePayload) as TracePayload}
                      />
                    </div>
                  </div>
                </section>
              ) : (
                <section className="payload-surface__pane payload-surface__pane--content">
                  <h4 className="payload-surface__pane-title">原子内容</h4>
                  <div className="preview-mac-frame">
                    <div className="preview-mac-frame__bar">
                      <span className="preview-mac-frame__dots" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                      <span className="preview-mac-frame__label">
                        {activeRow?.eventName || activeRow?.key || "Preview"}
                      </span>
                      <button
                        className="preview-mac-frame__locate"
                        onClick={handleLocateAtom}
                        type="button"
                      >
                        <Crosshair data-icon="inline-start" />
                        定位
                      </button>
                    </div>
                    <div
                      className="preview-mac-frame__scroll"
                      onScroll={handleContentScroll}
                      ref={contentBodyRef}
                    >
                      {preview.hasContent ? (
                        <div
                          className="markdown-preview"
                          dangerouslySetInnerHTML={previewHtml}
                        />
                      ) : !preview.todoItems ? (
                        <p className="payload-surface__empty">
                          没有可预览的文本。切到 Code 查看原始载荷。
                        </p>
                      ) : null}
                      {preview.todoItems ? (
                        <div className="payload-surface__todo-checklist">
                          <TodoChecklist items={preview.todoItems} />
                        </div>
                      ) : null}
                    </div>
                  </div>
                </section>
              )}
              <section className="payload-surface__pane payload-surface__pane--related">
                <div className="payload-surface__pane-head">
                  <h4 className="payload-surface__pane-title">相关字段</h4>
                </div>
                <div
                  className="payload-surface__body payload-surface__related-body"
                  onScroll={handleRelatedScroll}
                  ref={relatedBodyRef}
                >
                  <RelatedFields fields={preview.related} resetToken={selectedEventId} />
                </div>
              </section>
            </div>
          ) : (
            <div className="payload-surface__body payload-surface__body--code">
              <div className="preview-mac-frame preview-mac-frame--code">
                <div className="preview-mac-frame__bar">
                  <span className="preview-mac-frame__dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="preview-mac-frame__label">
                    {activeRow?.eventName || activeRow?.key || "原始载荷"}
                  </span>
                  <button
                    className="preview-mac-frame__locate"
                    onClick={handleLocateAtom}
                    type="button"
                  >
                    <Crosshair data-icon="inline-start" />
                    定位
                  </button>
                </div>
                <div className="preview-mac-frame__scroll">
                  <JsonViewer value={activePayload} />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      <AtomHoverCardLayer
        anchorRef={atomAnchorRef}
        card={hoveredAtom}
        cardRef={atomCardRef}
        onCardPointerEnter={cancelAtomHoverClose}
        onCardPointerLeave={closeAtomHover}
        onSelectAtom={onSelectAtom}
      />
      {menuAnchor
        ? createPortal(
            <div
              className="payload-surface__agent-menu is-portal"
              style={{
                top: menuAnchor.y,
                left: Math.max(
                  8,
                  Math.min(menuAnchor.x, window.innerWidth - 230),
                ),
              }}
            >
              <div className="payload-surface__agent-menu-title">
                新增标签页
              </div>
              {agentSplitPanes
                .filter((pane) => !currentTabState.open.includes(pane.id))
                .map((pane) => (
                  <button
                    className="payload-surface__agent-menu-item"
                    key={pane.id}
                    onClick={() => openTab(pane.id)}
                    title={pane.name}
                    type="button"
                  >
                    {pane.kind === "subagent" ? (
                      <GitFork aria-hidden="true" />
                    ) : pane.kind === "todos" ? (
                      <ListTodo aria-hidden="true" />
                    ) : pane.kind === "subagents" ? (
                      <BotMessageSquare aria-hidden="true" />
                    ) : (
                      <Code2 aria-hidden="true" />
                    )}
                    <span>{pane.title}</span>
                    {pane.name && pane.name !== pane.title ? (
                      <em>{pane.name}</em>
                    ) : null}
                  </button>
                ))}
              {currentTabState.open.length >= agentSplitPanes.length ? (
                <div className="payload-surface__agent-menu-empty">
                  全部已打开
                </div>
              ) : null}
            </div>,
            globalThis.document.body,
          )
        : null}
    </section>
  );
}
