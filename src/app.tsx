import {
  Activity,
  Bot,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleHelp,
  CircleStop,
  CircleX,
  Clock3,
  Code2,
  CornerUpRight,
  Download,
  Eye,
  File,
  FileInput,
  Focus,
  Folder,
  GitFork,
  Grid2X2,
  History,
  ListTodo,
  ListTree,
  LocateFixed,
  Loader2,
  Maximize2,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  SlidersHorizontal,
  Network,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  Sparkles,
  TerminalSquare,
  Timer,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { createPortal } from "react-dom";
import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  startTransition,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  ComponentProps,
  CSSProperties,
  FormEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  RefObject,
} from "react";
import { JsonViewer } from "./components/json-viewer";
import { AgentSelect } from "./components/agent-select";
import { AgentFlowPopoverBody } from "./components/agent-communication";
import { TodoPopoverBody } from "./components/agent-transcript";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AgentContextBar,
  AgentScopeSelect,
  agentReturnState,
} from "./components/agent-scope-switcher";
import {
  ConsoleNotices,
  type Notice,
  type NoticeTone,
} from "./components/console-notices";
import { PromptContent } from "./components/prompt-content";
import {
  QuestionContent,
  type QuestionAnswerBinding,
} from "./components/question-content";
import { InteractionPanel } from "./components/interaction-panel";
import { PairLinkMarker } from "./components/pair-link-marker";
import {
  PayloadSurface,
  preparePreview,
  type AgentSplitPaneModel,
} from "./components/payload-surface";
import { MarkdownView } from "./components/markdown-view";
import { MessageStepper } from "./components/message-stepper";
import { RepositoryLink } from "./components/repo-link";
import { ThemeSwitcher } from "./components/theme-switcher";
import { RuntimeCanvas } from "./components/runtime-canvas";
import { MappingRulesView } from "./components/mapping-rules-view";
import { SettingsDialog } from "./components/settings-dialog";
import { PlatformIcon } from "@/components/platform-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import {
  guideAtomCopy,
  guideHighlightItems,
  guideHistoryStatusDescription,
  guideHistoryStatusItems,
  guideKindItems,
  guideLayerCopy,
  guideLineItems,
  guideObservabilityItems,
  guideReadSteps,
  guideSectionCopy,
  guideStatusItems,
} from "./config/atom-guide-copy";
import {
  appDefaults,
  appLayout,
  appTimings,
  appVersion,
  getHistoryRangeHours,
  getHistoryRangeOption,
  getMaxSyncHours,
  getMaxSyncLabel,
  isChimeStyleId,
  isHistoryRangeId,
  isMaxSyncId,
  legacyStorageKeys,
  maxStreamWindowHours,
  panelHeaderClass,
  panelHeaderCopyClass,
  retiredStorageKeys,
  resolvePerfHudInitial,
  resolveRetentionPreference,
  resolveAgentRailCollapsed,
  resolveAgentSplitCollapsed,
  resolvePayloadViewMode,
  resolveSubagentViewPreference,
  activeViewEyebrows,
  isActiveView,
  isDemoGateOpen,
  shouldShowDemo,
  storageKeys,
  trajectoryLanes,
  type ActiveView,
  type ChimeStyleId,
  type HistoryRangeId,
  type MaxSyncId,
  type PayloadViewMode,
  type QuestionPanelMode,
  type RetentionPreference,
  type Theme,
} from "./config/app-config";
import {
  agentOptions,
  atomPlatformOptions,
  getAtomIdForEvent,
  getAtomPlatformConfig,
  setEffectiveEventAtomMap,
} from "./config/atom-platforms";
import {
  buildSessionPromptRuns,
  buildFlow,
  buildHarnessFlow,
  buildPairDurations,
  buildPairLinks,
  isPairLinkInWindow,
  createSessionProjection,
  eventMeta,
  formatDuration,
  formatLogSequence,
  getEventSummary,
  getEventTimestamp,
  getExecutionInstruction,
  getFlowNodeIdForEvent,
  normalizeTraceEvent,
  parseImportedTrace,
  type TracePairLink,
} from "./lib/trace-model";
import {
  loadDemoEvents,
  isDemoPreviewEnabled,
  staticDemoDatasetEndpoint,
  type DemoLoadResult,
} from "./lib/demo-events";
import {
  joinApi,
  resolveApiBase,
} from "./lib/api-base";
import {
  readStorageBoolean,
  readStorageValue,
  writeStorageValue,
} from "./lib/local-storage";
import type { HistorySearchEntry } from "./lib/history-search";
import {
  matchesEventQuery,
  warmEventSearchCache,
} from "./lib/event-search";
import {
  type LogRowMetrics,
  LOG_ROW_ESTIMATE,
  LOG_ROW_GAP,
  LOG_TURN_ESTIMATE,
  buildLogLayout,
  findVisibleRange,
  includeTurnRow,
  resolveScrollTopForRow,
  shouldScrollLogToSelection,
} from "./lib/log-window";
import {
  describeWorkspacePath,
} from "./lib/workspace-path";
import {
  durationHeatClass,
  formatDurationMs,
  type DurationHeat,
} from "./lib/duration-label";
import { buildAgentView, type AgentView } from "./lib/agent-view";
import {
  buildSubagentRunIndex,
  focusForSession,
  getSubagentRunsForParent,
  getSubagentSessionParent,
  type MessageAgentFocus,
} from "./lib/subagent-runs";
import {
  agentSwitchTargets,
  buildSubagentMessageGraph,
  describeMessageDataPass,
  describeSubagentFanin,
  describeSubagentFanout,
  describeSubagentTrigger,
  linkCorrelationFields,
  messageCorrelationForRun,
  sessionAgentSummary,
  type MessageCorrelation,
  type MessageDataPass,
  type SessionAgentSummary,
  type SubagentMessageGraph,
  type SubagentMessageLink,
} from "./lib/subagent-messages";
import {
  buildPayloadAtoms,
  buildPayloadDocument,
  type PayloadDocument,
  type TodoItem,
} from "./lib/payload-document";
import { latestTodoList } from "./lib/todo-list";
import {
  OTHERS_AGENT_ID,
  canLoadMoreRunHistory,
  filterSessionsByAgent,
  nextRunHistoryVisibleHours,
  pinLiveRunHistory,
  scopeLiveRunIndex,
  selectLiveRunHistory,
  selectScopeFallbackRun,
  selectVisibleRunHistory,
} from "./lib/run-history-window";
import {
  applyUptimePause,
  getSyncStopDelay,
  resetUptimePause,
  resolveDisplayedUptime,
  type UptimePause,
} from "./lib/sync-budget";
import { atomLevel, createAtomicProjection, projectTraceEvents } from "./lib/atomic-projection";
import {
  atomTypeLabel,
  eventAtomType,
  type EventAtomType,
} from "./lib/atom-types";
import {
  buildTraceTurnIndex,
  buildTrajectoryMapSlots,
  buildTrajectoryModel,
  getTrajectorySegmentPosition,
  orderTrajectoryNewestFirst,
  type TrajectoryAtom,
  type TrajectoryMapSlot,
  type TrajectoryTurn,
} from "./lib/trajectory-model";
import {
  getPageVisibilitySnapshot,
  getServerPageVisibilitySnapshot,
  subscribePageVisibility,
} from "./lib/page-visibility";
import {
  type AtomSelection,
  isFollowingLive,
  isLiveFollowingLatest,
  isPromptExecuting,
  resolveLocateAtomId,
  resolveSelectedAtomId,
} from "./lib/atom-selection";
import { isSameEventSequence } from "./lib/event-snapshot";
import {
  answerInteractionQuestions,
  cancelInteraction,
  consoleDeviceId,
  fetchOpenInteractions,
  type InteractionSendResult,
} from "./lib/interaction-client";
import {
  autoQuestionPanelMode,
  isDockedQuestionPanelMode,
  isQuestionPanelMode,
  normalizeQuestionPanelMode,
} from "./lib/question-panel-model";
import {
  interactionIdentityFromEvent,
  isQuestionActionable,
  matchQuestionInteraction,
  questionMatchesCurrentView,
  shouldLocateInteractionRequest,
  type MatchedQuestionInteraction,
} from "./lib/question-interaction";
import {
  initialInteractionState,
  interactionReducer,
  type InteractionDraft,
} from "./lib/interaction-reducer";
import type {
  InteractionEvent,
  InteractionRequest,
  InteractionResult,
} from "./lib/interaction-contract";
import {
  collectLiveRunKeys,
  ensureExpandedRun,
  getPromptAtomSelection,
  getRunDisplayState,
  getRunFreshness,
  getRunHistoryDisplayState,
  getRunHistoryDisplayStatus,
  getRunHistoryParentDuration,
  getRunHistoryTerminalInfo,
  getRunStatusTone,
  isLiveRunStatus,
  isSparseRunHistoryList,
  isUserQuestionWaitingRun,
  RUN_HISTORY_COARSE_REFRESH_MS,
  runTerminalReasonLabels,
  RUN_RESUMED_MARKER,
  RUN_RESUMED_MARKER_TITLE,
  quantizeTimestamp,
  toggleExpandedRun,
} from "./lib/run-history-state";
import {
  collectTerminalTransitions,
  playTaskCompletionChime,
  resolveChimeStatus,
} from "./lib/task-completion-chime";
import { fetchRetentionPreview, pruneRetention } from "./lib/retention";
import {
  attachScrollFpsTracker,
  getPerfSnapshot,
  markAppReady,
  mountPerfHud,
  recordListRender,
} from "./lib/perf-metrics";
import {
  getTraceEventKey,
  isUserQuestionEvent,
  isUserQuestionStartEvent,
} from "./lib/trace-event-kind";
import { hasPlanContent, userQuestionSummary } from "./lib/user-question-content";
import {
  payloadField,
  resolveInputPayload,
  resolveOutputPayload,
} from "./lib/inspector-payload";
import { buildConsoleLocationSearch } from "./lib/console-location";
import {
  captureRestartCommand,
  captureRestartNotice,
} from "./lib/capture-restart-command";
import {
  buildServiceCliCommands,
  offlineRestartNotice,
  serviceCardHint,
} from "./lib/service-cli-command";
import type {
  HarnessNode,
  HarnessNodeData,
  PlatformId,
  RunTerminalReason,
  SignalEdge,
  TraceEvent,
  TraceNode as TraceNodeType,
  TracePromptRun,
  TraceRunStatus,
  TraceSession,
} from "@/types/trace";

type InspectorTab = "input" | "output" | "raw";

/**
 * The history search dialog is ⌘K-only. Its chunk carries the calendar, the
 * filter menus and the index UI — none of which the first frame needs — so it
 * is loaded after the console paints instead of blocking it. The preload below
 * makes the first open immediate in practice.
 */
const LazyHistorySearch = lazy(() =>
  import("./components/history-search").then((module) => ({
    default: module.HistorySearch,
  })),
);

function preloadHistorySearch() {
  return import("./components/history-search");
}

/**
 * Shared empty collections. Reusing one instance keeps memoized children from
 * re-rendering on every parent render when there is nothing to show.
 */
/**
 * The retention sweep runs at most once a day. Kept browser-local and out of
 * `storageKeys` on purpose: it is a bookkeeping marker, not a preference the
 * settings dialog reads or the reset restores.
 */
const RETENTION_LAST_PRUNE_KEY = "astro:retention-last-prune";
const RETENTION_PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;

const EMPTY_EVENTS: TraceEvent[] = [];
/**
 * The Agent view while the overlay is closed. One frozen empty view (not a
 * fresh object) so the dialog's props stay referentially stable and a closed
 * overlay costs nothing to re-render.
 */
const EMPTY_AGENT_VIEW: AgentView = {
  steps: [],
  stats: {
    thinking: 0,
    replies: 0,
    questions: 0,
    snapshotsMerged: 0,
    turns: 0,
    events: 0,
  },
  diagnostics: [],
};
/**
 * The AGENT RECORD document while the canvas is showing another view — the same
 * frozen-empty idea as `EMPTY_AGENT_VIEW`: the chain projection is gated on
 * `historyOpen`, and the stable empty reference keeps the closed panel's props
 * unchanged without re-deriving the run.
 */
const EMPTY_PAYLOAD_DOCUMENT: PayloadDocument = buildPayloadDocument({
  key: "",
  label: "AGENT RECORD",
  platform: "claude",
  events: EMPTY_EVENTS,
  nodes: [],
  questionAtomIds: new Set(),
  questionBinding: null,
  questionEventId: null,
  runningEventId: "",
  searchEvent: () => false,
  atoms: [],
  agentView: EMPTY_AGENT_VIEW,
});
/**
 * Minimum horizontal slot per node in the trajectory lane overview. Below
 * roughly this width the segments stop being distinguishable (and clickable),
 * so the track scrolls instead of compressing further. Sized with the mark
 * itself: a 22px minimum keeps the blocks apart once they get short, and a
 * 52px slot leaves every single-atom mark clearly wide.
 */
const TRAJECTORY_MIN_SLOT_PX = 52;
/**
 * Upper bound on lane-overview marks per lane. A 10k-node run otherwise draws
 * 10k segments, which is both unreadable and expensive to paint; slots
 * aggregate consecutive nodes so the map stays a bounded timeline.
 */
const TRAJECTORY_MAP_MAX_SLOTS = 96;
type ActiveTransition = {
  fromId: string;
  toId: string;
  key: string;
};

function scrollRowWithinContainer(
  container: HTMLElement | null,
  row: HTMLElement | null,
  center: boolean,
  smooth = false,
) {
  if (!container || !row) {
    return;
  }
  if (!center) {
    row.scrollIntoView({ behavior: "smooth", block: "nearest" });
    return;
  }
  const containerBounds = container.getBoundingClientRect();
  const rowBounds = row.getBoundingClientRect();
  const top =
    container.scrollTop +
    rowBounds.top -
    containerBounds.top -
    (container.clientHeight - rowBounds.height) / 2;
  // An explicit locate (e.g. clicking an atom) animates the window so the
  // travel reads as a slide. Live jumps keep the instant assignment — a
  // streamed batch must not fight an in-flight animation.
  if (smooth) {
    container.scrollTo({ top, behavior: "smooth" });
  } else {
    container.scrollTop = top;
  }
}

/**
 * Id shared by the mobile nav toggle and the header actions it discloses. The
 * same element is the horizontal desktop nav, so it is never aria-hidden.
 */
const headerNavMenuId = "studio-header-nav-menu";

/**
 * How long the floating interaction card stays readable after its request
 * closes (ANSWERED / CANCELLED / TIMED OUT) before it slides away. Aligned
 * with `.interaction-panel--settling` in styles.css: the CSS leave animation
 * starts at 2100ms and runs 260ms, so this unmounts just after the card has
 * gone invisible.
 */
const INTERACTION_SETTLE_MS = 2400;

// Reused Intl formatters: constructing one per call is expensive, and these
// run for every log/trajectory row on every render.
const clockFormatter = new Intl.DateTimeFormat(undefined, {
  hour12: false,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  fractionalSecondDigits: 3,
});
const runTimeFormatter = new Intl.DateTimeFormat(undefined, {
  hour12: false,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function formatClock(timestamp: string | number) {
  return clockFormatter.format(new Date(timestamp));
}

function formatDate(timestamp: string | number) {
  const date = new Date(timestamp);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function formatRunDate(timestamp: string | number) {
  return `${formatDate(timestamp)} ${runTimeFormatter.format(new Date(timestamp))}`;
}

/**
 * The duration colour spec, a single source for how a span's magnitude is
 * coloured. It is a heat scale, not a status colour: a fast tool call reads
 * calm (completed), a slow one warms to amber, and a long one reads failed-red
 * so a hot spot is visible at a glance. The tiers track the stepped units —
 * <10s, <1m, <10m, beyond — so the colour answers "is this slow" at a glance.
 * Applied to the trajectory's wall-time and pair badges; the badge keeps its
 * shape but lets the colour encode speed.
 */
/**
 * The trajectory legend: the status markers (what each dot colour means) and
 * the duration heat tiers (what each duration colour means). The user reported
 * the colour + marker codes as unclear, so the view carries this key — the
 * same variables the dots and badges use, so the legend can never drift from
 * the marks it explains.
 */
const STATUS_LEGEND: ReadonlyArray<{ label: string; tone: string }> = [
  { label: "complete", tone: "complete" },
  { label: "running", tone: "running" },
  { label: "waiting", tone: "waiting" },
  { label: "failed", tone: "failed" },
];

/**
 * The duration heat tiers, labelled by the threshold that opens the tier (one
 * number, matching the stepped units the row prints: <10s, <1m, <5m, ≥5m).
 */
const DURATION_LEGEND: ReadonlyArray<{ label: string; heat: DurationHeat }> = [
  { heat: "fast", label: "<10s" },
  { heat: "normal", label: "<1m" },
  { heat: "slow", label: "<5m" },
  { heat: "very-slow", label: "≥5m" },
];

function getEventAction(event: TraceEvent) {
  if (isUserQuestionStartEvent(event)) {
    return "WAITING";
  }
  if (isUserQuestionEvent(event)) {
    return event.eventName === "PostToolUseFailure" ||
      event.eventName === "PermissionDenied"
      ? "FAILED"
      : "ANSWERED";
  }
  if (["Interrupt", "SessionEnd"].includes(event.eventName)) {
    return "TERMINATED";
  }
  if (["PreToolUse", "SessionStart", "SubagentStart"].includes(event.eventName)) {
    return "START";
  }
  if (
    ["PostToolUse", "Stop", "SubagentStop"].includes(
      event.eventName,
    )
  ) {
    return "END";
  }
  if (event.eventName === "PostToolUseFailure") {
    return "FAILED";
  }
  return "CAPTURED";
}

function getShortId(id: unknown) {
  const value = String(id || "");
  return value.length > 16
    ? `${value.slice(0, 7)}...${value.slice(-5)}`
    : value;
}

function buildLogEntries(
  events: TraceEvent[],
  platformId: string,
  visibleEventCount: number = events.length,
) {
  const turnByEventId = buildTraceTurnIndex(events);
  // The paired duration map is the single place a LOG row learns how long a
  // closed pair took; unpaired events get `null` and show no badge.
  const pairDurations = buildPairDurations(events);
  // Same pairing truth, for the marker: both halves of a pair carry a shared
  // pairId and each other's id, so a click can locate the other half. `T<n>`
  // names the LOG separator above the row and `#<row>` names the partner's
  // LOG row — both come from the same indices this row is printed with.
  const pairLinks = buildPairLinks(events, turnByEventId);
  return events.map((event, index) => {
    // Issue: a replay/delivery window can end before the result of a pair has
    // been revealed. The pair artifacts are computed from the full event list,
    // so without this gate a START row would pre-spend the future partner's row
    // number and duration before that node exists on screen. Withhold BOTH
    // badges until the partner is inside the displayed window.
    const link = pairLinks.get(event.id) ?? null;
    const inWindow = isPairLinkInWindow(link, visibleEventCount);
    return {
      event,
      index,
      // The TYPE badge reads the primary atom's key/kind, the same atom data
      // the trajectory badge and hover card use — never the event name.
      atomType: eventAtomType(event, platformId),
      pairDuration: inWindow ? (pairDurations.get(event.id) ?? null) : null,
      pairLink: inWindow ? link : null,
      turn: turnByEventId.get(event.id) ?? 1,
    };
  });
}

/**
 * Which payload the inspector's Input / Output tabs preview has one definition
 * in `src/lib/inspector-payload.ts` — the same resolver the global overlay
 * dialog reads, so a row cannot preview `{message: null}` in one surface while
 * the Agent view renders the real text from the same payload.
 */
function getPayloadForTab(
  node: TraceNodeType | null,
  event: TraceEvent | null,
  tab: InspectorTab,
) {
  if (!node || !event) {
    return null;
  }

  const start = node.data.startEvent;
  const end = node.data.endEvent;

  if (tab === "input") {
    return resolveInputPayload(start, start);
  }

  if (tab === "output") {
    return resolveOutputPayload(event, end);
  }

  return event;
}

function findTransitionEdges(
  edges: SignalEdge[],
  fromId: string,
  toId: string,
): Set<string> {
  if (!fromId || !toId || fromId === toId) {
    return new Set<string>();
  }

  const walk = (directed: boolean): Set<string> | null => {
    const queue: Array<{ nodeId: string; path: string[] }> = [
      { nodeId: fromId, path: [] },
    ];
    const visited = new Set([fromId]);

    while (queue.length) {
      const current = queue.shift();
      if (!current) {
        break;
      }
      const neighbors = edges.flatMap((edge) => {
        if (edge.source === current.nodeId) {
          return [{ nodeId: edge.target, edgeId: edge.id }];
        }
        if (!directed && edge.target === current.nodeId) {
          return [{ nodeId: edge.source, edgeId: edge.id }];
        }
        return [];
      });

      for (const neighbor of neighbors) {
        if (visited.has(neighbor.nodeId)) {
          continue;
        }
        const path = [...current.path, neighbor.edgeId];
        if (neighbor.nodeId === toId) {
          return new Set(path);
        }
        visited.add(neighbor.nodeId);
        queue.push({ nodeId: neighbor.nodeId, path });
      }
    }
    return null;
  };

  return (
    walk(true) ||
    walk(false) ||
    new Set(
      edges
        .filter((edge) => edge.target === toId || edge.source === toId)
        .map((edge) => edge.id),
    )
  );
}

/**
 * Subscribes to a CSS media query so the header can drop its mobile-only
 * disclosure state as soon as the viewport grows past the breakpoint.
 */
function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);

  useEffect(() => {
    const media = window.matchMedia(query);
    const sync = () => setMatches(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [query]);

  return matches;
}

/**
 * One trace-level action (import / export / clear). The desktop brand menu and
 * the collapsed mobile header menu share the same list so both stay in step.
 */
type HeaderNavAction = {
  id: string;
  label: string;
  icon: typeof Menu;
  disabled?: boolean;
  danger?: boolean;
  run: () => void;
};

function HeaderNavActions({
  actions,
  onSelect,
}: {
  actions: ReadonlyArray<HeaderNavAction>;
  onSelect: () => void;
}) {
  return (
    <>
      {actions.map(({ id, label, icon: Icon, disabled, danger, run }) => (
        <button
          key={id}
          type="button"
          className={cn(
            "nav-menu__action",
            danger ? "action-menu__danger is-danger" : "",
          )}
          disabled={disabled}
          onClick={() => {
            run();
            onSelect();
          }}
        >
          <Icon />
          {label}
        </button>
      ))}
    </>
  );
}

function IconAction({
  label,
  children,
  className,
  side = "bottom",
  ...props
}: Omit<ComponentProps<typeof Button>, "children"> & {
  label: string;
  children: ReactNode;
  side?: ComponentProps<typeof TooltipContent>["side"];
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="console"
          size="console-icon"
          className={className}
          aria-label={label}
          {...props}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The row's status icon follows the *outcome*, not the raw status word: a
 * terminated run that ended normally (host closed the session) reads as a
 * success, a timeout as a warning, and aborted / interrupted / error as a
 * failure. `getRunStatusTone` owns that classification; this only picks glyphs.
 */
function StatusIcon({
  status,
  tone,
}: {
  status?: string;
  tone?: string;
}) {
  // A tone is the reason-aware outcome; when absent, derive one from the raw
  // status so simple callers (the history filter chips) keep their old glyph.
  const effective =
    tone ??
    (status === "active"
      ? "running"
      : status === "waiting"
        ? "waiting"
        : status === "failed"
          ? "abnormal"
          : status === "terminated"
            ? "idle"
            : status === "complete"
              ? "normal"
              : "idle");
  if (effective === "abnormal") {
    return <CircleX className="status-failure" aria-hidden="true" />;
  }
  if (effective === "running") {
    return <Activity className="status-running" aria-hidden="true" />;
  }
  if (effective === "waiting") {
    return <Clock3 className="status-waiting" aria-hidden="true" />;
  }
  if (effective === "warning") {
    return <TriangleAlert className="status-warning" aria-hidden="true" />;
  }
  if (effective === "normal") {
    return <CheckCircle2 className="status-success" aria-hidden="true" />;
  }
  return <CircleStop className="status-terminated" aria-hidden="true" />;
}

function PanelToggle({
  expanded,
  onToggle,
  side,
}: {
  expanded: boolean;
  onToggle: () => void;
  side: "left" | "right";
}) {
  const pointsLeft = side === "left" ? expanded : !expanded;
  const label = `${expanded ? "收起" : "展开"}${
    side === "left" ? "运行记录" : "事件面板"
  }`;

  return (
    <IconAction
      label={label}
      className={cn(
        "panel-toggle",
        `panel-toggle--${side}`,
        !expanded && "is-collapsed",
      )}
      onClick={onToggle}
      side={side === "left" ? "right" : "left"}
    >
      {pointsLeft ? <ChevronLeft /> : <ChevronRight />}
    </IconAction>
  );
}

/**
 * Snapshot of `/api/health`: process identity, startup cost, uptime and the
 * capture-side session summary. Everything here is O(1) on the server, so the
 * card can poll while the studio is open.
 */
type ServiceHealth = {
  pid: number;
  url: string;
  host: string;
  port: number;
  startedAt: string;
  restartedAt: string | null;
  restartCount: number;
  /** Process start → listening. Grows with the amount of stored history. */
  bootMs: number;
  uptimeMs: number;
  node: string;
  clientCount: number;
  eventCount: number;
  sessionCounts: Record<string, number>;
  /** Per-source capture generations: stamped versions + an unstamped bucket. */
  captureVersions: Record<
    string,
    {
      versions: Array<{ version: string; lastSeenAt: number }>;
      unversionedAt: number | null;
      stale: boolean;
    }
  >;
  dataRoot: string;
  traceFiles: string[];
  build: string;
  /** Client-side receipt time, used to advance the uptime locally. */
  fetchedAt: number;
};

function formatBootDuration(milliseconds: number) {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) {
    return "--";
  }
  if (milliseconds < 1_000) {
    return `${Math.round(milliseconds)} ms`;
  }
  // Sub-10s boots are the common case after a warm start; rounding them to
  // whole seconds lost the difference between 1.2s and 4.4s.
  if (milliseconds < 10_000) {
    return `${(milliseconds / 1_000).toFixed(1)} s`;
  }
  return formatDuration(milliseconds);
}

/**
 * One subscription for the whole console. `suspended` turns on only after the
 * tab has been hidden long enough to matter, so switching tabs for a moment
 * never costs a reconnect.
 */
function usePageVisibility() {
  return useSyncExternalStore(
    subscribePageVisibility,
    getPageVisibilitySnapshot,
    getServerPageVisibilitySnapshot,
  );
}

/**
 * Local service card: uptime, startup cost, process details, and the restart
 * control. The uptime advances locally between polls so it reads as a clock
 * instead of a value that jumps every few seconds.
 */
function ServiceStatus({
  connected,
  error,
  onChangeDataRoot,
  onRestart,
  restarting,
  service,
  syncPaused,
}: {
  connected: boolean;
  error: string;
  onChangeDataRoot: (path: string) => Promise<boolean>;
  onRestart: () => void;
  restarting: boolean;
  service: ServiceHealth | null;
  /** The sync budget is spent: the stream is closed on purpose, not dropped. */
  syncPaused: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [editingRoot, setEditingRoot] = useState(false);
  const [rootDraft, setRootDraft] = useState("");
  const [savingRoot, setSavingRoot] = useState(false);
  const [copiedCapture, setCopiedCapture] = useState("");
  const copyCaptureRestart = async (source: string) => {
    const command = captureRestartCommand(source);
    if (!command) {
      return;
    }
    let copied = false;
    try {
      await navigator.clipboard?.writeText(command);
      copied = Boolean(navigator.clipboard);
    } catch {
      // Clipboard permission is optional; the notice still names the command.
    }
    setCopiedCapture(captureRestartNotice(source, copied));
  };
  const submitRoot = async (event: FormEvent) => {
    event.preventDefault();
    if (savingRoot) {
      return;
    }
    setSavingRoot(true);
    const saved = await onChangeDataRoot(rootDraft);
    setSavingRoot(false);
    if (saved) {
      setEditingRoot(false);
    }
  };
  // The uptime reads as a clock, but a suspended tab has nothing to advance:
  // the value is recomputed from `fetchedAt` the moment the console resumes.
  // A spent sync budget is the same kind of stop — the clock must hold at the
  // frozen value instead of ticking on, so the interval runs only while the
  // tab is visible AND the stream has not been stopped by the cap. It restarts
  // on a service restart / fresh load, which lift `syncPaused` again.
  const { suspended } = usePageVisibility();
  const clockFrozen = suspended || syncPaused;
  useEffect(() => {
    if (clockFrozen) {
      return undefined;
    }
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [clockFrozen]);

  const rawUptime = service
    ? Math.max(0, service.uptimeMs + (now - service.fetchedAt))
    : 0;
  // A spent sync budget pauses the stream on purpose, so the clock stops
  // counting with it: the pause never displays again once it lifts, and a new
  // service process recounts from its own start. The policy lives in
  // `sync-budget` next to the other pause rules.
  const [uptimePause, setUptimePause] = useState<UptimePause>(resetUptimePause);
  const uptimePauseRef = useRef(uptimePause);
  const rawUptimeRef = useRef(rawUptime);
  rawUptimeRef.current = rawUptime;
  const servicePidRef = useRef<number | null>(null);
  const servicePid = service?.pid ?? null;
  useEffect(() => {
    let next = uptimePauseRef.current;
    if (servicePid !== servicePidRef.current) {
      // A new process owns a fresh clock: pause history belongs to the old one.
      servicePidRef.current = servicePid;
      next = resetUptimePause();
    }
    next = applyUptimePause(next, rawUptimeRef.current, syncPaused);
    uptimePauseRef.current = next;
    setUptimePause(next);
  }, [servicePid, syncPaused]);
  const uptime = service ? resolveDisplayedUptime(uptimePause, rawUptime) : 0;
  const health = error
    ? "error"
    : !service
      ? "pending"
      : connected
        ? "online"
        : "degraded";
  const counts = service?.sessionCounts ?? {};
  // `build` is the service's own release string. `unknown` is its honest
  // answer when neither package.json nor the installed runtime's plugin.json
  // could be read — the card names that case instead of printing a bare
  // "unknown" next to the Node runtime.
  const reportedVersion = service?.build ?? "";
  const versionKnown = Boolean(reportedVersion) && reportedVersion !== "unknown";
  const versionMatches = versionKnown && reportedVersion === appVersion;
  // Every recorded status, not a single "live" number: the server counts what
  // the recorders wrote, while RUN HISTORY's `N LIVE` additionally requires
  // recent activity, so folding active + waiting into "live" made the card
  // disagree with the panel beside it.
  const sessionCounts = [
    { label: "active", tone: "running", value: counts.active ?? 0 },
    { label: "waiting", tone: "waiting", value: counts.waiting ?? 0 },
    { label: "complete", tone: "completed", value: counts.complete ?? 0 },
    { label: "failed", tone: "failed", value: counts.failed ?? 0 },
    { label: "terminated", tone: "terminated", value: counts.terminated ?? 0 },
  ] as const;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="service-status"
          data-health={health}
          aria-label="本地服务状态与运行时长"
          title={
            service
              ? `本地服务 PID ${service.pid} · 已运行 ${formatDuration(uptime)}`
              : "本地服务状态"
          }
        >
          <i aria-hidden="true" />
          <Timer aria-hidden="true" />
          <span>
            {restarting
              ? "RESTARTING"
              : service
                ? formatDuration(uptime)
                : error
                  ? "OFFLINE"
                  : "…"}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="service-card"
        // The card is a status readout: taking focus would outline the restart
        // button the moment the popover opens and read as a call to action.
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <header className="service-card__head">
          <div className="service-card__identity" data-health={health}>
            <i aria-hidden="true" />
            <div>
              <span className="eyebrow">LOCAL SERVICE</span>
              <strong>
                {error
                  ? "服务不可达"
                  : syncPaused
                    ? "运行中 · 同步已按上限停止"
                    : connected
                      ? "运行中 · 事件流已连接"
                      : "运行中 · 事件流未连接"}
              </strong>
            </div>
          </div>
          <span className="service-card__clock" title="已运行时长">
            {service ? formatDuration(uptime) : "--"}
          </span>
        </header>
        <p className="service-card__endpoint">
          <code>
            {service ? `${service.host}:${service.port}` : "127.0.0.1:5678"}
          </code>
          <span>PID {service ? service.pid : "--"}</span>
          <span>node {service ? service.node : "--"}</span>
        </p>

        <section className="service-card__group">
          <h4>版本</h4>
          <div className="service-card__versions">
            <div>
              <span>控制台</span>
              <strong>v{appVersion}</strong>
              <em>当前页面构建</em>
            </div>
            <div data-mismatch={versionKnown && !versionMatches}>
              <span>服务</span>
              <strong>{versionKnown ? `v${reportedVersion}` : "未上报"}</strong>
              <em>
                {!service
                  ? "等待服务响应"
                  : versionKnown
                    ? versionMatches
                      ? "与控制台一致"
                      : "与控制台不一致"
                    : "未读到清单文件"}
              </em>
            </div>
          </div>
          {service && versionKnown && !versionMatches ? (
            <p className="service-card__notice">
              控制台与服务版本不一致：刷新页面以加载新构建，或重启服务让两侧对齐。
            </p>
          ) : null}
          {service && !versionKnown ? (
            <p className="service-card__notice">
              服务未上报版本号：它从源码目录或缺少清单文件的旧安装启动。重启服务会重新
              读取 package.json / plugin.json。
            </p>
          ) : null}
        </section>

        <section className="service-card__group">
          <h4>采集插件版本</h4>
          {service && Object.keys(service.captureVersions || {}).length ? (
            <dl className="service-card__capture-versions">
              {Object.entries(service.captureVersions).map(([source, state]) => (
                <div key={source} data-stale={state.stale}>
                  <dt>{source}</dt>
                  <dd>
                    {state.versions.map((entry) => `v${entry.version}`).join(" / ")}
                    {state.unversionedAt ? " / v旧(未标记)" : ""}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="service-card__empty">暂无采集版本信息。</p>
          )}
          {service && Object.entries(service.captureVersions || {}).some(
            ([, state]) => state.stale,
          ) ? (
            <>
              <p className="service-card__notice">
                同一客户端出现多个采集版本：重装后仍有旧进程在写入，需重启对应会话。
              </p>
              <div className="service-card__capture-restarts">
                {Object.entries(service.captureVersions)
                  .filter(([, state]) => state.stale)
                  .map(([source]) =>
                    captureRestartCommand(source) ? (
                      <button
                        className="service-card__capture-restart"
                        key={source}
                        onClick={() => copyCaptureRestart(source)}
                        type="button"
                      >
                        复制 {source} 重启指令
                      </button>
                    ) : null,
                  )}
              </div>
              {copiedCapture ? (
                <p className="service-card__notice">{copiedCapture}</p>
              ) : null}
            </>
          ) : null}
        </section>

        <section className="service-card__group">
          <h4>进程</h4>
          <dl>
            <div>
              <dt>启动于</dt>
              <dd>{service ? formatRunDate(service.startedAt) : "--"}</dd>
            </div>
            <div>
              <dt>启动耗时</dt>
              <dd>{service ? formatBootDuration(service.bootMs) : "--"}</dd>
            </div>
            <div>
              <dt>重启</dt>
              <dd>{service ? `${service.restartCount} 次` : "--"}</dd>
            </div>
            <div>
              <dt>客户端</dt>
              <dd>{service ? service.clientCount : "--"}</dd>
            </div>
          </dl>
        </section>

        <section className="service-card__group">
          <h4>数据</h4>
          <dl>
            <div>
              <dt>事件</dt>
              <dd>{service ? service.eventCount.toLocaleString() : "--"}</dd>
            </div>
            <div>
              <dt>轨迹文件</dt>
              <dd>{service ? service.traceFiles.length : "--"}</dd>
            </div>
          </dl>
          <div className="service-card__path">
            <div className="service-card__path-head">
              <span className="service-card__path-label">数据目录</span>
              {service ? (
                <button
                  type="button"
                  className="service-card__path-edit"
                  onClick={() => {
                    setRootDraft(service.dataRoot || "");
                    setEditingRoot((current) => !current);
                  }}
                >
                  {editingRoot ? "取消" : "更改"}
                </button>
              ) : null}
            </div>
            {editingRoot ? (
              <form className="service-card__root-form" onSubmit={submitRoot}>
                <input
                  aria-label="数据目录路径"
                  className="service-card__root-input"
                  onChange={(event) => setRootDraft(event.currentTarget.value)}
                  placeholder="/Users/you/.astrox"
                  spellCheck={false}
                  value={rootDraft}
                />
                <Button
                  className="service-card__root-save"
                  disabled={savingRoot || restarting}
                  size="sm"
                  type="submit"
                  variant="outline"
                >
                  {savingRoot || restarting ? "保存中…" : "保存并重启"}
                </Button>
              </form>
            ) : (
              <code title={service?.dataRoot}>{service?.dataRoot || "--"}</code>
            )}
            <em>
              各采集客户端（录制器）写入的会话事件 JSONL 保存在这里；轨迹文件按客户端与
              会话分目录存放，是控制台全部读数的来源。更改后服务会重启并重新读取该目录。
            </em>
          </div>
        </section>

        <section
          className="service-card__group"
          title="录制器上报的会话状态；RUN HISTORY 的 N LIVE 还要求最近有活动"
        >
          <h4>会话</h4>
          <div className="service-card__counts">
            {sessionCounts.map((entry) => (
              <div key={entry.label} data-tone={entry.tone}>
                <strong>{service ? entry.value : "--"}</strong>
                <span>{entry.label}</span>
              </div>
            ))}
          </div>
        </section>

        <div className="service-card__footer">
          {error ? <p className="service-card__error">{error}</p> : null}
          <p className="service-card__hint">
            {serviceCardHint(syncPaused, Boolean(error) || !service)}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="service-card__restart"
            disabled={restarting}
            onClick={onRestart}
          >
            <RefreshCw
              data-icon="inline-start"
              className={restarting ? "animate-spin" : ""}
            />
            {restarting
              ? "正在重启…"
              : error || !service
                ? "复制启动命令"
                : "重启本地服务"}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

type RunHistoryRowDetails = {
  code: string;
  duration: number;
  cwd: string | null;
  extraLabel: string;
  extraValue: string | number;
  /** Unabbreviated id, shown in the hover card only. */
  fullCode: string;
  /** Git presentation of the working directory, when one was resolved. */
  git: { repo: string; branch: string } | null;
  /** Executing or waiting: the row carries the live affordances. */
  live?: boolean;
  /** Recorded cause of a terminal state (`interrupted`, `error`, …). */
  reason?: string | null;
  /**
   * The run failed (recoverably) and was later re-awoken before it ended. The
   * row carries the RESUMED chip so that history is not hidden behind the live
   * status.
   */
  resumedFromFailure?: boolean;
  /** Milliseconds of silence for an executing run, when it looks dead. */
  staleFor?: number;
  source: string;
  start: number;
  status: "demo" | TraceSession["status"];
  /**
   * Status presented in the capsule / STATUS field. A run blocked on a user
   * question reads as `active` (RUNNING) even though its recorded `status`
   * stays `waiting` for the long freshness window.
   */
  runningStatus?: "demo" | TraceSession["status"];
  /** Outcome tone (normal / abnormal / warning / running / waiting) for the
   * status icon; a terminated run is classified by its recorded reason. */
  tone: string;
  title: string;
  /** LLM model the prompt ran on, when a client recorded one. */
  model?: string;
  /** True when this row comes from a subagent session (#36 single reader). */
  subagent?: boolean;
  /** Parent session key, for the one-click jump back to the main Agent. */
  parentKey?: string | null;
  /** Stable selection callback used by the parent jump button. */
  onSelectParent?: (key: string) => void;
  /** Message-level role marker, explicit for both main and child rows. */
  agentRole?: "main" | "subagent";
  /** Display name of the producing agent (main source or child name). */
  agentName?: string;
  /** Child run correlation link when this row is a child message. */
  agentLink?: SubagentMessageLink | null;
  /** Fan-out / fan-in links of this message (or of the whole session row). */
  flow?: MessageCorrelation | null;
};

/**
 * A live run keeps a `RUNNING` / `WAITING` capsule in its tag row so the
 * executing message is identifiable from the list itself, without opening it
 * or hunting for the breathing status icon.
 */
function RunHistoryLiveTag({
  status,
}: {
  status: "demo" | TraceSession["status"];
}) {
  if (status !== "active" && status !== "waiting") {
    return null;
  }
  return (
    <span className="run-history__live-tag" data-live-status={status}>
      <span className="run-history__live-pulse" aria-hidden="true" />
      {status === "waiting" ? "WAITING" : "RUNNING"}
    </span>
  );
}

/**
 * An `active` row whose stream went silent keeps its live status but says so
 * out loud: the status alone would otherwise read as "still working" long
 * after the agent died. A `waiting` row uses the same affordance with a much
 * longer threshold and its own wording — an unanswered permission prompt is
 * "idle", not "stale".
 */
function RunHistoryStaleTag({
  staleFor,
  waiting = false,
}: {
  staleFor: number;
  waiting?: boolean;
}) {
  return (
    <span
      className="run-history__stale-tag"
      data-kind={waiting ? "waiting" : "active"}
      title={
        waiting
          ? `已 ${formatDuration(staleFor)} 没有新事件，等待可能已无人处理`
          : `已 ${formatDuration(staleFor)} 没有新事件，可能已中断或进程已退出`
      }
    >
      <TriangleAlert aria-hidden="true" />
      {waiting ? "IDLE" : "STALE"} {formatDuration(staleFor)}
    </span>
  );
}

const workspacePathIcons = {
  directory: Folder,
  error: TriangleAlert,
  file: File,
} as const;

/**
 * The run's working directory. When git information was resolved for the
 * directory, the label becomes the repository name and a branch badge rides
 * next to it (ellipsized, with the full branch name on hover); otherwise the
 * last path segment stands in. The full path lives in the row's hover card.
 */
function RunHistoryPath({
  cwd,
  git,
}: {
  cwd: string | null;
  git?: { repo: string; branch: string } | null;
}) {
  const path = useMemo(() => describeWorkspacePath(cwd), [cwd]);
  const Icon = workspacePathIcons[path.kind];
  return (
    <span
      className={cn(
        "run-history__path",
        path.kind === "error" && "is-unknown",
      )}
    >
      <Icon aria-hidden="true" />
      <span className="run-history__path-name">{git?.repo || path.name}</span>
      {git?.branch ? (
        <span className="run-history__branch" title={git.branch}>
          {git.branch}
        </span>
      ) : null}
    </span>
  );
}

function RunHistoryRowContent({
  agentLink,
  agentName,
  agentRole,
  code,
  cwd,
  duration,
  extraLabel,
  extraValue,
  flow,
  git,
  live = false,
  model,
  onSelectParent,
  parentKey,
  reason,
  resumedFromFailure,
  runningStatus,
  staleFor,
  source,
  start,
  status,
  subagent,
  tone,
  title,
}: RunHistoryRowDetails) {
  const presentedStatus = runningStatus ?? status;
  const role = agentRole ?? (subagent ? "subagent" : "main");
  const fanoutCount = flow?.outbound.length ?? 0;
  const faninCount = flow?.inbound.length ?? 0;
  const link = agentLink ?? null;
  const shownName = agentName ?? link?.name ?? source;
  const hostDiffers =
    shownName.trim().toLowerCase() !== source.trim().toLowerCase();
  return (
    <>
      <StatusIcon tone={tone} />
      <span className="run-history__copy">
        <strong>{title}</strong>
        <RunHistoryPath cwd={cwd} git={git} />
        <small>{formatRunDate(start)}</small>
        <span className="run-history__tags">
          {live ? (
            staleFor ? (
              <RunHistoryStaleTag
                staleFor={staleFor}
                waiting={status === "waiting"}
              />
            ) : (
              <RunHistoryLiveTag status={presentedStatus} />
            )
          ) : null}
          {resumedFromFailure ? (
            <span
              className="run-history__resumed-tag"
              title={RUN_RESUMED_MARKER_TITLE}
            >
              <History aria-hidden="true" />
              {RUN_RESUMED_MARKER}
            </span>
          ) : null}
          {role === "subagent" ? (
            <span
              className="run-history__subagent-tag"
              data-agent-role="subagent"
              title={
                link
                  ? `子 Agent ${agentName ?? link.name}${link.handle ? ` · handle ${link.handle}` : ""} · 触发：${describeSubagentTrigger(link)}`
                  : `子 Agent ${agentName ?? source}`
              }
            >
              SUB AGENT · {shownName}
            </span>
          ) : (
            <span
              className="run-history__main-tag"
              data-agent-role="main"
              title={`主 Agent · ${shownName}`}
            >
              MAIN · {shownName}
            </span>
          )}
          {role === "subagent" && hostDiffers ? (
            <span>
              AGENT <b>{source}</b>
            </span>
          ) : null}
          {role === "subagent" && link && parentKey && onSelectParent ? (
            <button
              type="button"
              className="run-history__parent-link"
              title={`跳转到主 Agent 会话${link.parentName ? ` · ${link.parentName}` : ""}${
                link.parentSessionId
                  ? ` · parent session_id ${link.parentSessionId}`
                  : ""
              }`}
              onClick={(event) => {
                event.stopPropagation();
                onSelectParent(parentKey);
              }}
            >
              PARENT{link.parentName ? ` · ${link.parentName}` : ""}
              {link.parentSessionId ? (
                <b className="run-history__parent-session">
                  {getShortId(link.parentSessionId)}
                </b>
              ) : null}
            </button>
          ) : null}
          {role === "subagent" && link ? (
            <>
              <span
                className="run-history__flow-tag"
                data-flow="fanout"
                title={`FAN-OUT ${describeSubagentFanout(link)}`}
              >
                FAN-OUT <b>{link.fanout.index}/{link.fanout.total}</b>
              </span>
              <span
                className="run-history__flow-tag"
                data-flow="fanin"
                data-returned={link.returned ? "true" : "false"}
                title={`FAN-IN ${describeSubagentFanin(link)}`}
              >
                FAN-IN <b>{link.fanin ? `${link.fanin.index}/${link.fanin.total}` : "PENDING"}</b>
              </span>
            </>
          ) : fanoutCount > 0 ? (
            <>
              <span
                className="run-history__flow-tag"
                data-flow="fanout"
                title={`本消息 FAN-OUT ${fanoutCount} 个子 Agent：${flow?.outbound
                  .map((item) => item.name)
                  .join("、")}`}
              >
                FAN-OUT <b>{fanoutCount}</b>
              </span>
              <span
                className="run-history__flow-tag"
                data-flow="fanin"
                data-returned={faninCount === fanoutCount ? "true" : "false"}
                title={`本消息 FAN-IN ${faninCount}/${fanoutCount} 个已返回`}
              >
                FAN-IN <b>{faninCount}/{fanoutCount}</b>
              </span>
            </>
          ) : null}
          {model ? (
            <span>
              MODEL <b>{model}</b>
            </span>
          ) : null}
          <span>
            STATUS <b>{presentedStatus}</b>
            {reason ? <em className="run-history__reason"> · {reason}</em> : null}
          </span>
          <span>
            DURATION <b>{formatDuration(duration)}</b>
          </span>
          <span>
            {extraLabel} <b>{extraValue}</b>
          </span>
        </span>
        <code>{code}</code>
      </span>
    </>
  );
}

function RunHistoryDetailsCard({
  agentLink,
  agentName,
  agentRole,
  cwd,
  duration,
  extraLabel,
  extraValue,
  flow,
  fullCode,
  git,
  model,
  reason,
  resumedFromFailure,
  runningStatus,
  source,
  staleFor,
  start,
  status,
  subagent,
  title,
}: RunHistoryRowDetails) {
  const path = useMemo(() => describeWorkspacePath(cwd), [cwd]);
  const titleRef = useRef<HTMLElement | null>(null);
  // Long titles clamp at six lines; the toggle only appears when the text
  // actually overflows the clamp.
  const [titleExpanded, setTitleExpanded] = useState(false);
  const [titleOverflows, setTitleOverflows] = useState(false);
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (!el) {
      return;
    }
    setTitleOverflows(el.scrollHeight > el.clientHeight + 1);
  }, [title, titleExpanded]);
  const toggleable = titleOverflows || titleExpanded;
  const presentedStatus = runningStatus ?? status;
  const role = agentRole ?? (subagent ? "subagent" : "main");
  const link = agentLink ?? null;
  const shownName = agentName ?? link?.name ?? source;
  const hostDiffers =
    shownName.trim().toLowerCase() !== source.trim().toLowerCase();
  const lines: Array<[string, string]> = [
    [
      "ROLE",
      role === "subagent"
        ? `SUB AGENT · ${shownName}`
        : `MAIN · ${shownName}`,
    ],
  ];
  // The role line already names the producing agent; only echo the host
  // source when it differs (a child named after another agent), never twice.
  if (role === "subagent" && hostDiffers) {
    lines.push(["AGENT", source]);
  }
  if (model) {
    lines.push(["MODEL", model]);
  }
  lines.push(
    ["STATUS", reason ? `${presentedStatus} · ${reason}` : presentedStatus],
  );
  if (staleFor) {
    lines.push(["SILENT FOR", `${formatDuration(staleFor)} · 无新事件`]);
  }
  if (resumedFromFailure) {
    lines.push(["NOTE", RUN_RESUMED_MARKER_TITLE]);
  }
  lines.push(["DURATION", formatDuration(duration)]);
  if (git?.branch) {
    lines.push(["BRANCH", git.branch]);
  }
  lines.push(
    [extraLabel, String(extraValue)],
    ["WORKING DIR", path.full || "not recorded"],
  );
  if (link) {
    lines.push(
      ["TRIGGERED BY", describeSubagentTrigger(link)],
      [
        "CORRELATION",
        linkCorrelationFields(link)
          .map((field) => `${field.label}=${field.value}`)
          .join(" · ") || "未记录",
      ],
      ["FAN-OUT", describeSubagentFanout(link)],
      ["FAN-IN", describeSubagentFanin(link)],
      ["DATA TO CHILD", describeMessageDataPass(link.outbound)],
      ["DATA FROM CHILD", describeMessageDataPass(link.inbound)],
    );
  } else if (flow && flow.outbound.length > 0) {
    lines.push(
      [
        "FAN-OUT",
        `${flow.outbound.length} 个子 Agent · ${flow.outbound
          .map((item) => `${item.name}(${item.fanout.index}/${item.fanout.total})`)
          .join("、")}`,
      ],
      [
        "FAN-IN",
        `${flow.inbound.length}/${flow.outbound.length} 个已返回${
          flow.inbound.length
            ? ` · ${flow.inbound.map((item) => item.name).join("、")}`
            : ""
        }`,
      ],
    );
  }
  return (
    <div className="run-history__tooltip">
      <strong
        className={cn(
          "run-history__title",
          titleExpanded && "is-expanded",
          toggleable && "is-toggleable",
        )}
        onClick={
          toggleable
            ? () => setTitleExpanded((current) => !current)
            : undefined
        }
        onKeyDown={
          toggleable
            ? (event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setTitleExpanded((current) => !current);
                }
              }
            : undefined
        }
        ref={titleRef}
        role={toggleable ? "button" : undefined}
        tabIndex={toggleable ? 0 : undefined}
        title={toggleable ? (titleExpanded ? "点击折叠" : "点击展开") : undefined}
      >
        {title}
      </strong>
      <span>{formatRunDate(start)}</span>
      <span>{fullCode}</span>
      {lines.map(([label, value]) => (
        <span
          className={label === "STATUS" ? "run-history__tooltip-status" : undefined}
          key={label}
          title={label === "STATUS" ? value : undefined}
        >
          <b className="run-history__tooltip-label">{label}</b> · {value}
        </span>
      ))}
    </div>
  );
}

type RunHistoryHoverCard = {
  details: RunHistoryRowDetails;
  key: string;
};

/**
 * One hover card serves the whole list. A tooltip root per row multiplies into
 * hundreds of roots that re-render on every clock tick, and while the pointer
 * sweeps the list fast the previous row's card can outlive its row and stay on
 * screen. A single layer that follows the hovered row cannot go stale: another
 * row swaps the content in place, and the card stays open while the pointer
 * moves onto it, so long content can be read and scrolled.
 */
const RunHistoryHoverCardLayer = memo(function RunHistoryHoverCardLayer({
  anchorRef,
  card,
  cardRef,
  onCardPointerLeave,
}: {
  anchorRef: RefObject<HTMLElement | null>;
  card: RunHistoryHoverCard | null;
  cardRef: RefObject<HTMLDivElement | null>;
  onCardPointerLeave: (event: ReactPointerEvent<HTMLDivElement>) => void;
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
      const listBounds = anchor
        .closest(".run-history__list")
        ?.getBoundingClientRect();
      const anchorBounds = anchor.getBoundingClientRect();
      // Scrolled past its row: hide instead of pinning the card to the edge of
      // the window, and restore it when the row scrolls back into the list.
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
      // To the right of the row, vertically aligned with it; flip to the left
      // side when the right edge has no room. Both axes are clamped to the
      // window so the card never lands half outside the viewport.
      const onRight = anchorBounds.right + gap;
      const onLeft = anchorBounds.left - gap - cardBounds.width;
      const left =
        onRight + cardBounds.width <= window.innerWidth - gap
          ? onRight
          : Math.max(
              gap,
              Math.min(onLeft, window.innerWidth - gap - cardBounds.width),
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
    // Capture phase: the prompt thread scrolls inside its own viewport, and the
    // card has to keep tracking its row there as well.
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
      className="run-history__hovercard"
      onPointerLeave={onCardPointerLeave}
      ref={cardRef}
      role="tooltip"
    >
      <div className="run-history__card">
        <RunHistoryDetailsCard key={card.key} {...card.details} />
      </div>
    </div>
  );
});

/**
 * One RUN HISTORY group: the session row plus its expandable prompt thread.
 * Memoized on primitives and stable references so the 1s duration tick only
 * reaches rows that can actually change: a live row receives the exact clock
 * (its duration advances every second), a finished row a 30s-quantized one —
 * its status and duration never depend on `now`. The parent pass derives
 * status/duration once and hands them over as primitives, so a tick that
 * changes nothing about a row skips that row's render entirely.
 */
/**
 * The suffix shown next to `STATUS`: a finished run states *why* it ended
 * (`interrupted`, `timeout`, the recorded error text), a live one shows
 * nothing. This is what keeps `terminated` from being a dead end.
 */
function describeRunReason(
  status: TraceRunStatus,
  terminalReason: RunTerminalReason | null | undefined,
  detail: string | null | undefined,
): string | null {
  if (isLiveRunStatus(status)) {
    return null;
  }
  if (status === "terminated") {
    return terminalReason ? runTerminalReasonLabels[terminalReason] : "terminated";
  }
  if (status === "failed") {
    return detail || (terminalReason ? runTerminalReasonLabels[terminalReason] : "error");
  }
  return null;
}

const RunHistoryItem = memo(function RunHistoryItem({
  activeKey,
  activePromptRunKey,
  activePromptRunRef,
  duration,
  expanded,
  gitInfo,
  isDemo,
  isLiveAnchor,
  liveItemRef,
  now,
  onHoverRow,
  onSelect,
  onSelectParent,
  onToggleRun,
  promptRuns,
  session,
  sessionFlow,
  status,
  subagentGraph,
  subagentLink,
}: {
  activeKey: string;
  activePromptRunKey: string;
  activePromptRunRef: RefObject<HTMLDivElement | null>;
  duration: number;
  expanded: boolean;
  gitInfo: Record<string, { repo: string; branch: string } | null>;
  isDemo: boolean;
  /** Session row of the first live run: the `N LIVE` jump target. */
  isLiveAnchor: boolean;
  liveItemRef: RefObject<HTMLElement | null>;
  now: number;
  onHoverRow: (
    event: ReactPointerEvent<HTMLDivElement>,
    rowKey: string,
    details: RunHistoryRowDetails,
  ) => void;
  onSelect: (sessionKey: string, promptRunKey?: string) => void;
  onSelectParent: (sessionKey: string) => void;
  onToggleRun: (key: string) => void;
  promptRuns: TracePromptRun[];
  session: TraceSession;
  /** Fan-out / fan-in of the whole session row. */
  sessionFlow: MessageCorrelation;
  status: TraceRunStatus;
  subagentGraph: SubagentMessageGraph;
  /** Child-session link when this row is an independent child session. */
  subagentLink: SubagentMessageLink | null;
}) {
  // Newest prompt on top: the thread renders in reverse chronological
  // order while selection, live marking, and labels keep using the
  // original index order. The executing prompt outranks chronology — a
  // resumed thread can leave an older prompt running while later ones already
  // finished — so the message being watched is always the first row.
  const promptRows = promptRuns.map((promptRun) => {
    // Freshness-aware: a historical message whose recorder died mid-run must
    // not keep wearing the RUNNING capsule (nor light the footer Live) —
    // only the message still producing events counts as live.
    const displayState = getRunDisplayState(
      promptRun,
      now,
      appTimings.activeRunTimeoutMs,
    );
    return {
      displayState,
      promptLive: !isDemo && isLiveRunStatus(displayState.status),
      promptRun,
    };
  });
  const reversedPromptRows = [...promptRows].reverse();
  const displayPromptRows = [
    ...reversedPromptRows.filter((row) => row.promptLive),
    ...reversedPromptRows.filter((row) => !row.promptLive),
  ];
  // The thread is sized to its measured content, capped at the configured
  // maximum. A fixed `rows × estimate` height clipped the last row whenever a
  // title wrapped (short threads are exactly the case where one clipped row is
  // the whole second message), so the estimate is now only the first-paint
  // fallback until the ResizeObserver reports the real height.
  const promptListRef = useRef<HTMLOListElement | null>(null);
  const [measuredThreadHeight, setMeasuredThreadHeight] = useState(0);
  useLayoutEffect(() => {
    if (!expanded) {
      setMeasuredThreadHeight(0);
      return undefined;
    }
    const node = promptListRef.current;
    if (!node) {
      return undefined;
    }
    const measure = () => setMeasuredThreadHeight(node.scrollHeight);
    measure();
    // A wrapped title, a new prompt, or a width change moves the content
    // height; observing the list keeps the cap exact without polling.
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [expanded, promptRuns.length]);
  const estimatedThreadHeight =
    promptRuns.length * appLayout.historyPromptRowEstimate + 8;
  // A short thread that overshoots the ceiling by less than a quarter is shown
  // whole: at two or three messages, one clipped row and a scrollbar is a
  // worse answer than a slightly taller panel. Longer threads keep the cap so
  // the rest of RUN HISTORY stays on screen.
  const threadHeight = measuredThreadHeight
    ? measuredThreadHeight <=
      appLayout.historyPromptListMaxHeight * 1.25
      ? measuredThreadHeight
      : appLayout.historyPromptListMaxHeight
    : Math.min(appLayout.historyPromptListMaxHeight, estimatedThreadHeight);
  const firstPromptRun = promptRuns[0];
  const hasPromptThread = promptRuns.length > 1;
  const parentSelected = session.key === activeKey && !hasPromptThread;
  const activeGroup = session.key === activeKey && hasPromptThread;
  const live = !isDemo && isLiveRunStatus(status);
  // A question-blocked run is presented as RUNNING everywhere on the row:
  // capsule, icon, STATUS field and the live accent. The recorded status still
  // drives freshness (IDLE) and the 60-minute live window.
  const presentedStatus: TraceSession["status"] =
    isUserQuestionWaitingRun(status, session.events) ? "active" : status;
  const liveStatus = live ? presentedStatus : undefined;
  const promptListId = `run-prompts-${session.key.replace(
    /[^a-zA-Z0-9_-]+/g,
    "-",
  )}`;
  const git = session.cwd ? gitInfo[session.cwd] ?? null : null;
  // Silence and end cause are derived from the same numbers the parent pass
  // already computed, so this stays O(1) per row.
  const lastPromptRun = promptRuns.at(-1);
  const parentFreshness = getRunFreshness(
    isDemo ? undefined : status,
    lastPromptRun?.end ?? session.end,
    now,
  );
  const parentTerminal = getRunHistoryTerminalInfo(
    session,
    promptRuns,
    now,
    appTimings.activeRunTimeoutMs,
  );
  const parentDetails: RunHistoryRowDetails = {
    code: getShortId(session.id),
    cwd: session.cwd,
    duration,
    extraLabel: "PROMPTS",
    extraValue: promptRuns.length,
    fullCode: session.id,
    git,
    live,
    reason: describeRunReason(
      status,
      parentTerminal.reason,
      parentTerminal.detail,
    ),
    resumedFromFailure: parentTerminal.resumedFromFailure,
    staleFor: parentFreshness.stale ? parentFreshness.idleFor : undefined,
    source: session.source,
    start: firstPromptRun?.start ?? session.start,
    status: isDemo ? "demo" : status,
    runningStatus: isDemo ? "demo" : presentedStatus,
    tone: isDemo
      ? "demo"
      : getRunStatusTone(presentedStatus, parentTerminal.reason),
    title: session.title,
    // The session row is the only row for single-prompt runs, so it carries
    // the newest prompt's model; multi-prompt rows show it per sub-row.
    model: lastPromptRun?.model,
    subagent: Boolean(subagentLink),
    parentKey: subagentLink?.parentSessionKey ?? null,
    onSelectParent,
    agentRole: subagentLink ? "subagent" : "main",
    agentName: subagentLink?.name ?? session.source,
    agentLink: subagentLink,
    flow: sessionFlow,
  };

  return (
    <article
      className={cn(
        "run-history__item",
        activeGroup && "is-active-group",
        // A lone run only fills the panel while its sub-message thread is open;
        // a collapsed thread keeps the compact card.
        hasPromptThread && expanded && "is-thread-open",
        live && "is-live",
      )}
      data-live-status={liveStatus}
      ref={isLiveAnchor ? liveItemRef : undefined}
    >
      <div
        role="button"
        tabIndex={0}
        aria-pressed={parentSelected}
        data-live-status={liveStatus}
        data-stale={parentDetails.staleFor ? "true" : undefined}
        className={cn(
          "run-history__row",
          hasPromptThread && "has-prompt-thread",
          parentSelected && "is-selected",
          live && "is-live",
        )}
        onClick={() => onSelect(session.key, promptRuns.at(-1)?.key)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onSelect(session.key, promptRuns.at(-1)?.key);
          }
        }}
        onPointerOver={(event) =>
          onHoverRow(event, session.key, parentDetails)
        }
      >
        <RunHistoryRowContent {...parentDetails} />
      </div>
      {hasPromptThread ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-controls={promptListId}
          aria-expanded={expanded}
          aria-label={`${expanded ? "收起" : "展开"} Prompt 层级`}
          className="run-history__expand"
          onClick={() => onToggleRun(session.key)}
        >
          <ChevronRight />
        </Button>
      ) : null}
      {/* The thread stays mounted for every multi-prompt row and animates
          between its measured height and 0. Unmounting it on collapse made
          every expand a teleport: the executing row grew by hundreds of
          pixels in one commit and shoved the whole list (the N LIVE jumping).
          A collapsed thread is visibility-hidden, so it neither paints nor
          participates in a11y or focus, and its margins collapse with it. */}
      {hasPromptThread ? (
        <ScrollArea
          id={promptListId}
          className={cn(
            "run-history__prompt-scroll",
            !expanded && "is-collapsed",
          )}
          style={{ height: expanded ? threadHeight : 0 }}
          aria-hidden={!expanded}
        >
          <ol className="run-history__prompts" ref={promptListRef}>
            {displayPromptRows.map(({ displayState, promptLive, promptRun }) => {
              const promptSelected = promptRun.key === activePromptRunKey;
              const roleLabel =
                promptRun.role === "initial"
                  ? "INITIAL"
                  : `FOLLOW-UP ${String(promptRun.index).padStart(2, "0")}`;
              const promptCode = `${roleLabel} · ${promptRun.prompt.id}`;
              const presentedPromptStatus: TraceSession["status"] =
                isUserQuestionWaitingRun(
                  displayState.status,
                  promptRun.events,
                )
                  ? "active"
                  : displayState.status;
              const promptLiveStatus = promptLive
                ? presentedPromptStatus
                : undefined;
              const promptFreshness = getRunFreshness(
                isDemo ? undefined : displayState.status,
                promptRun.end,
                now,
              );
              const promptTerminal = getRunHistoryTerminalInfo(
                promptRun,
                [promptRun],
                now,
                appTimings.activeRunTimeoutMs,
              );
              const promptDetails: RunHistoryRowDetails = {
                code: promptCode,
                cwd: promptRun.cwd,
                duration: displayState.duration,
                extraLabel: "EVENTS",
                extraValue: promptRun.events.length,
                fullCode: promptCode,
                git: promptRun.cwd
                  ? gitInfo[promptRun.cwd] ?? null
                  : null,
                live: promptLive,
                reason: describeRunReason(
                  displayState.status,
                  promptTerminal.reason,
                  promptTerminal.detail,
                ),
                resumedFromFailure: promptTerminal.resumedFromFailure,
                staleFor: promptFreshness.stale
                  ? promptFreshness.idleFor
                  : undefined,
                source: promptRun.source,
                start: promptRun.start,
                status: isDemo ? "demo" : displayState.status,
                runningStatus: isDemo ? "demo" : presentedPromptStatus,
                tone: isDemo
                  ? "demo"
                  : getRunStatusTone(
                      presentedPromptStatus,
                      promptTerminal.reason,
                    ),
                title: promptRun.title,
                model: promptRun.model,
                subagent: Boolean(subagentLink),
                parentKey: subagentLink?.parentSessionKey ?? null,
                onSelectParent,
                agentRole: subagentLink ? "subagent" : "main",
                agentName: subagentLink?.name ?? promptRun.source,
                agentLink: subagentLink,
                flow: messageCorrelationForRun(promptRun.key, subagentGraph),
              };
              return (
                <li key={promptRun.key}>
                  <div
                    ref={promptSelected ? activePromptRunRef : undefined}
                    role="button"
                    tabIndex={0}
                    aria-pressed={promptSelected}
                    data-live-status={promptLiveStatus}
                    data-stale={promptDetails.staleFor ? "true" : undefined}
                    className={cn(
                      "run-history__row",
                      "run-history__prompt-run",
                      promptSelected && "is-selected",
                      promptLive && "is-live",
                    )}
                    onClick={() => onSelect(session.key, promptRun.key)}
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" ||
                        event.key === " "
                      ) {
                        event.preventDefault();
                        onSelect(session.key, promptRun.key);
                      }
                    }}
                    onPointerOver={(event) =>
                      onHoverRow(event, promptRun.key, promptDetails)
                    }
                  >
                    <RunHistoryRowContent {...promptDetails} />
                  </div>
                </li>
              );
            })}
          </ol>
        </ScrollArea>
      ) : null}
    </article>
  );
});

/**
 * The rows themselves. Memoized apart from the hover card so moving the pointer
 * across the list only re-renders the card layer instead of every row. The 1s
 * duration tick still reaches this thin map — it hands live rows the fresh
 * clock and derives each row's status/duration once — while
 * {@link RunHistoryItem} memoization keeps every row that cannot have changed
 * from re-rendering at all.
 */
const RunHistoryRows = memo(function RunHistoryRows({
  activeKey,
  activePromptRunKey,
  activePromptRunRef,
  expandedRuns,
  firstLiveKey,
  gitInfo,
  isDemo,
  liveItemRef,
  now,
  onHoverRow,
  onSelect,
  onToggleRun,
  promptRunsBySession,
  sessions,
  subagentMessageGraph,
}: {
  activeKey: string;
  activePromptRunKey: string;
  activePromptRunRef: RefObject<HTMLDivElement | null>;
  expandedRuns: ReadonlySet<string>;
  /** Session key of the first live row: the `N LIVE` jump target. */
  firstLiveKey: string;
  gitInfo: Record<string, { repo: string; branch: string } | null>;
  isDemo: boolean;
  liveItemRef: RefObject<HTMLElement | null>;
  now: number;
  onHoverRow: (
    event: ReactPointerEvent<HTMLDivElement>,
    rowKey: string,
    details: RunHistoryRowDetails,
  ) => void;
  onSelect: (sessionKey: string, promptRunKey?: string) => void;
  onToggleRun: (key: string) => void;
  promptRunsBySession: ReadonlyMap<string, TracePromptRun[]>;
  sessions: TraceSession[];
  subagentMessageGraph: SubagentMessageGraph;
}) {
  // Finished rows re-render from a coarse clock; only live rows get the 1s one.
  const coarseNow = quantizeTimestamp(now, RUN_HISTORY_COARSE_REFRESH_MS);
  return (
    <>
      {sessions.map((session) => {
        const promptRuns = promptRunsBySession.get(session.key) ?? [];
        const { status } = getRunHistoryDisplayState(
          session,
          promptRuns,
          now,
          appTimings.activeRunTimeoutMs,
        );
        // The parent row reports the session span — first message to last —
        // with no 24h cap; each Prompt child keeps its own live duration.
        // Status / liveness still come from the newest message above.
        const duration = getRunHistoryParentDuration(
          session,
          promptRuns,
          now,
          appTimings.activeRunTimeoutMs,
        );
        const childLinks =
          subagentMessageGraph.byParentSessionKey.get(session.key) ?? [];
        const sessionFlow: MessageCorrelation = {
          outbound: childLinks,
          inbound: childLinks.filter((link) => link.returned),
        };
        return (
          <RunHistoryItem
            activeKey={activeKey}
            activePromptRunKey={activePromptRunKey}
            activePromptRunRef={activePromptRunRef}
            duration={duration}
            expanded={expandedRuns.has(session.key)}
            gitInfo={gitInfo}
            isDemo={isDemo}
            isLiveAnchor={session.key === firstLiveKey}
            key={session.key}
            liveItemRef={liveItemRef}
            now={!isDemo && isLiveRunStatus(status) ? now : coarseNow}
            onHoverRow={onHoverRow}
            onSelect={onSelect}
            onSelectParent={onSelect}
            onToggleRun={onToggleRun}
            promptRuns={promptRuns}
            session={session}
            sessionFlow={sessionFlow}
            status={status}
            subagentGraph={subagentMessageGraph}
            subagentLink={
              subagentMessageGraph.byChildSessionKey.get(session.key) ?? null
            }
          />
        );
      })}
    </>
  );
});

const RunHistory = memo(function RunHistory({
  sessions,
  activeKey,
  activePromptRunKey,
  canLoadMore,
  demoError,
  gitInfo,
  initialLoading,
  isDemo,
  liveFilter,
  liveKeys,
  now,
  promptRunsBySession,
  rangeLabel,
  onLoadMore,
  onReloadLatest,
  onToggleLiveFilter,
  reloading,
  onSelect,
  subagentMessageGraph,
}: {
  sessions: TraceSession[];
  activeKey: string;
  activePromptRunKey: string;
  isDemo: boolean;
  /**
   * Why the sample dataset could not be loaded, when this console was supposed
   * to show it. The empty state names the reason, because an empty list with no
   * explanation reads as "this agent never ran anything".
   */
  demoError: string | null;
  /**
   * Armed live filter: the rows are the messages that are executing right
   * now, filtered out of the selected agent's *whole* history (the parent
   * drops the time window) and pinned, expanded and located. Persisted by the
   * parent, so the chip, the settings dialog and the list agree.
   */
  liveFilter: boolean;
  /** Keys of the executing runs; these rows are pinned to the top. */
  liveKeys: ReadonlySet<string>;
  now: number;
  promptRunsBySession: ReadonlyMap<string, TracePromptRun[]>;
  canLoadMore: boolean;
  gitInfo: Record<string, { repo: string; branch: string } | null>;
  initialLoading: boolean;
  onLoadMore: () => void;
  /** Drop the client's loaded history and pull a fresh snapshot. */
  onReloadLatest: () => void;
  onToggleLiveFilter: () => void;
  /** True while the fresh snapshot has been requested but not delivered. */
  reloading: boolean;
  /** Human label of the configured default range, for the empty state. */
  rangeLabel: string;
  onSelect: (sessionKey: string, promptRunKey?: string) => void;
  subagentMessageGraph: SubagentMessageGraph;
}) {
  const [expandedRuns, setExpandedRuns] = useState<Set<string>>(
    () => new Set(),
  );
  const [hoverCard, setHoverCard] = useState<RunHistoryHoverCard | null>(null);
  // Sparse/dense is a whole-list re-clamp (every title changes its line
  // ceiling), so the decision carries hysteresis: a count hovering at the
  // threshold — sessions aging out of the window while a re-run enters it —
  // must not re-clamp the list on each crossing.
  const sparseRef = useRef(false);
  const sparseList = isSparseRunHistoryList(
    sessions.length,
    sparseRef.current,
    appLayout.runHistorySparseListRows,
  );
  sparseRef.current = sparseList;
  const activePromptRunRef = useRef<HTMLDivElement | null>(null);
  const hoverCardRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  // Widening the window ("load earlier") re-subscribes for a superset of the
  // current list. The reader is mid-scroll when they ask for it, so remember
  // where they were and restore that offset when the snapshot lands — jumping
  // to the live row or the top would yank them out of the history they were
  // reading. An explicit "reload latest" clears this and keeps the old
  // point-at-newest behaviour.
  const loadMoreScrollRef = useRef<number | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const hoverAnchorRef = useRef<HTMLElement | null>(null);
  const liveItemRef = useRef<HTMLElement | null>(null);
  // Loading earlier messages is only ever armed by a real scroll gesture. A
  // list that does not fill the panel keeps its bottom sentinel in view
  // forever, and an always-on observer would then widen the window again and
  // again without the user asking for it. The explicit footer button covers the
  // same need.
  const loadArmedRef = useRef(false);
  const [loadArmed, setLoadArmed] = useState(false);
  // `onSelect` comes from the app shell and changes identity whenever the
  // selected events move; dispatching through a latest ref keeps the row
  // callback stable so RunHistoryItem memoization survives live batches.
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const handleRunSelect = useCallback((key: string, promptRunKey?: string) => {
    onSelectRef.current(key, promptRunKey);
  }, []);
  const [liveJumpRequest, setLiveJumpRequest] = useState(0);
  const activePromptCount =
    promptRunsBySession.get(activeKey)?.length ?? 0;

  // Live summary for the header chip, derived from the same key set the app
  // uses to keep executing runs inside the window and pin them on top — one
  // definition of "executing" for the list, the chip, and the Live filter.
  // Narrowed to the rows actually rendered, so the chip can never point at a
  // row that is not in this list, and ordered like the list (pinned run first).
  const liveSummary = useMemo(() => {
    if (isDemo || liveKeys.size === 0) {
      return { count: 0, firstLiveKey: "", liveKeys: [] as string[] };
    }
    const live = sessions
      .filter((session) => liveKeys.has(session.key))
      .map((session) => session.key);
    return {
      count: live.length,
      firstLiveKey: live[0] ?? "",
      liveKeys: live,
    };
  }, [isDemo, liveKeys, sessions]);

  // Arming the filter means "show me only what is executing, starting with the
  // message that is running": the parent drops the time window for the armed
  // list so a resumed session still qualifies, and the rows below are the live
  // ones only. Demo traces are synthetic and never live, so the demo list
  // ignores the arm.
  const liveFiltering = liveFilter && !isDemo;

  useEffect(() => {
    if (liveJumpRequest === 0) {
      return;
    }
    scrollRowWithinContainer(listRef.current, liveItemRef.current, true);
  }, [liveJumpRequest]);

  const jumpToLiveRun = useCallback(() => {
    if (!liveSummary.firstLiveKey) {
      return;
    }
    // A live Prompt inside a collapsed thread would otherwise jump to a row
    // that is still hidden, so the target group is expanded first.
    setExpandedRuns((current) =>
      ensureExpandedRun(current, liveSummary.firstLiveKey, true),
    );
    setLiveJumpRequest((current) => current + 1);
  }, [liveSummary.firstLiveKey]);

  /*
   * "A message was just sent" is visible here as a *new* key entering the live
   * set: the run that was executing a second ago is still in the set, so only
   * an addition means someone sent something. While the filter is armed the
   * panel answers it the way the sender expects — the message is expanded and
   * scrolled into view, whatever its age and wherever it sits in the agent's
   * history — instead of leaving the user to hunt for the new row.
   *
   * The comparison lives in a ref rather than in state: it is bookkeeping for
   * this effect alone, and storing it in state would schedule a second render
   * on every live batch.
   */
  const previousLiveKeysRef = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const previous = previousLiveKeysRef.current;
    previousLiveKeysRef.current = liveKeys;
    if (!liveFiltering || liveKeys.size === 0) {
      return;
    }
    const justStarted = [...liveKeys].some((key) => !previous.has(key));
    if (!justStarted) {
      return;
    }
    jumpToLiveRun();
  }, [jumpToLiveRun, liveFiltering, liveKeys]);

  // The armed list is a live index: every live thread renders expanded, so
  // the executing Prompt — the message the user just sent — is a row of its
  // own instead of a hidden child. This is what makes "the message I am
  // waiting on" reachable without a second click. It only fills in missing
  // keys, so a manual collapse afterwards is left alone until the live set
  // changes again.
  useEffect(() => {
    if (!liveFiltering) {
      return;
    }
    setExpandedRuns((current) => {
      const missing = liveSummary.liveKeys.filter((key) => !current.has(key));
      if (!missing.length) {
        return current;
      }
      const next = new Set(current);
      for (const key of missing) {
        next.add(key);
      }
      return next;
    });
  }, [liveFiltering, liveSummary.liveKeys]);

  // Zero live rows must NOT clear the arm. The armed view is a filter, so an
  // empty list is its honest answer — the panel says "nothing is executing"
  // and re-locates a run on its own the moment one starts. Auto-clearing here
  // would silently turn the filter into "show everything" and overwrite the
  // user's persisted choice on every idle visit.

  // A manual reload exists to reveal what the loaded history was missing, so
  // when the fresh snapshot lands the list must point at it: the executing
  // run when one is live, otherwise the top of the list — both are the
  // newest state the reload promised. `reloading` flips false inside the
  // same transition that swapped in the snapshot, so this effect always
  // reads the fresh summary.
  const wasReloadingRef = useRef(reloading);
  useEffect(() => {
    const finished = wasReloadingRef.current && !reloading;
    wasReloadingRef.current = reloading;
    if (!finished) {
      return;
    }
    // A widened window is a superset of what was on screen: put the reader
    // back at the offset they were reading instead of yanking them to the
    // live row / top. Only an explicit "reload latest" points at the newest.
    if (loadMoreScrollRef.current !== null) {
      const offset = loadMoreScrollRef.current;
      loadMoreScrollRef.current = null;
      listRef.current?.scrollTo({ top: offset });
      return;
    }
    if (liveSummary.firstLiveKey) {
      jumpToLiveRun();
    } else {
      listRef.current?.scrollTo({ top: 0 });
    }
  }, [jumpToLiveRun, liveSummary.firstLiveKey, reloading]);

  useEffect(() => {
    if (!activeKey) {
      return;
    }
    setExpandedRuns((current) =>
      ensureExpandedRun(current, activeKey, activePromptCount >= 2),
    );
  }, [activeKey, activePromptCount]);

  useEffect(() => {
    activePromptRunRef.current?.scrollIntoView({
      block: "nearest",
    });
  }, [activePromptRunKey]);

  // On-demand loading: widen the window when the sentinel near the bottom of
  // the list scrolls into view — but only after the user has actually scrolled
  // this list. Two guards keep a short list from loading on its own: the
  // sentinel is always visible when the content does not overflow, and the
  // observer re-arms only on the next scroll gesture.
  // The armed Live filter reads the whole history (no window), so widening stays
  // off there until the filter is switched back.
  useEffect(() => {
    const sentinel = sentinelRef.current;
    const list = listRef.current;
    if (!canLoadMore || !loadArmed || liveFiltering || !sentinel || !list) {
      return undefined;
    }
    if (typeof IntersectionObserver === "undefined") {
      return undefined;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || !loadArmedRef.current) {
          return;
        }
        // One day per gesture: the sentinel stays in view right after the
        // load, so a still-armed observer would immediately load the next.
        loadArmedRef.current = false;
        setLoadArmed(false);
        loadMoreScrollRef.current = list.scrollTop;
        onLoadMore();
      },
      { root: list, rootMargin: "120px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [canLoadMore, liveFiltering, loadArmed, onLoadMore, sessions.length]);

  const handleListScroll = useCallback(() => {
    const list = listRef.current;
    if (!list || loadArmedRef.current) {
      return;
    }
    // A real scroll gesture (not the programmatic scroll of a live jump).
    if (list.scrollTop <= 0) {
      return;
    }
    loadArmedRef.current = true;
    setLoadArmed(true);
  }, []);

  const requestMore = useCallback(() => {
    loadArmedRef.current = false;
    setLoadArmed(false);
    loadMoreScrollRef.current = listRef.current?.scrollTop ?? 0;
    onLoadMore();
  }, [onLoadMore]);

  const toggleRun = useCallback((key: string) => {
    setExpandedRuns((current) => toggleExpandedRun(current, key));
  }, []);

  const closeHoverCard = useCallback(() => {
    hoverAnchorRef.current = null;
    setHoverCard((current) => (current === null ? current : null));
  }, []);

  /*
   * The card must disappear as soon as the pointer is no longer on its row or
   * on the card itself. Relying on `pointerleave` alone misses the cases where
   * the pointer leaves through a gap, the row scrolls away under it, or the
   * window loses focus — the card then stayed on screen until another row was
   * hovered ("needs a second trigger to hide"). A capture-phase pointermove
   * watchdog answers the question directly: is the pointer over either
   * element right now?
   */
  const hasHoverCard = hoverCard !== null;
  useEffect(() => {
    if (!hasHoverCard) {
      return undefined;
    }
    const handlePointerMove = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (
        hoverCardRef.current?.contains(target) ||
        hoverAnchorRef.current?.contains(target)
      ) {
        return;
      }
      closeHoverCard();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeHoverCard();
      }
    };
    window.addEventListener("pointermove", handlePointerMove, true);
    window.addEventListener("blur", closeHoverCard);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove, true);
      window.removeEventListener("blur", closeHoverCard);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [closeHoverCard, hasHoverCard]);

  // Anything that changes which rows exist — another agent, another range,
  // another prompt, a collapsed thread, a switched live filter — invalidates
  // a card anchored to one of them. The list is re-derived on every clock
  // tick with a fresh array identity, so the effect keys off the row
  // signature instead of the array.
  const rowSignature = sessions
    .map(
      (session) =>
        `${session.key}:${promptRunsBySession.get(session.key)?.length ?? 0}`,
    )
    .join("|");
  // A lone run should not float as one small card above an empty panel: with
  // exactly one row shown it stretches to fill the remaining panel height, and
  // the moment a second run lands the list reverts to the compact card stack
  // (the `is-sparse` clamp). Zero rows (loading/empty) never carry the class.
  const isSingleRun = sessions.length === 1;
  useEffect(() => {
    closeHoverCard();
  }, [closeHoverCard, expandedRuns, rowSignature]);

  /**
   * One handler covers entering a row, whatever part of it the pointer is on
   * (the working-directory chip included — it is plain text now). The state
   * update is skipped when nothing changed, which keeps a fast sweep across
   * the list from re-rendering at pointer-event rate.
   */
  const handleRowHover = useCallback(
    (
      event: ReactPointerEvent<HTMLDivElement>,
      rowKey: string,
      details: RunHistoryRowDetails,
    ) => {
      hoverAnchorRef.current = event.currentTarget;
      setHoverCard((current) =>
        current !== null && current.key === rowKey
          ? current
          : { details, key: rowKey },
      );
    },
    [],
  );

  // The card is hoverable on purpose: it has to stay open while the pointer
  // moves onto it so long content can be read and scrolled. Leaving the list is
  // therefore only a dismissal when the pointer did not move onto the card, and
  // leaving the card is only a dismissal when it did not move back onto a row.
  const handleListPointerLeave = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const card = hoverCardRef.current;
      if (
        card &&
        event.relatedTarget instanceof Node &&
        card.contains(event.relatedTarget)
      ) {
        return;
      }
      closeHoverCard();
    },
    [closeHoverCard],
  );

  const handleCardPointerLeave = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const list = listRef.current;
      if (
        list &&
        event.relatedTarget instanceof Node &&
        list.contains(event.relatedTarget)
      ) {
        return;
      }
      closeHoverCard();
    },
    [closeHoverCard],
  );

  return (
    <section className="run-history grid size-full min-h-0 grid-rows-[48px_minmax(0,1fr)]">
      <header className={panelHeaderClass}>
        <div className={panelHeaderCopyClass}>
          <span className="eyebrow">RUN HISTORY</span>
          {/* Armed, the second line carries the scope instead of a count: the
              chip already says how many are live, and "全部历史" is the part
              that is easy to get wrong — the filter reads the agent's whole
              history, so the range in Settings no longer applies. */}
          {liveFiltering ? (
            <strong
              className="run-history__scope"
              title="Live 筛选读取该智能体的全部历史，不受时间范围限制"
            >
              All
            </strong>
          ) : (
            <strong>
              {/* Before the first snapshot there is no count to report; "0
                  runs" would state a fact that is only true for half a second
                  and reads as "nothing was captured". */}
              {initialLoading
                ? "loading…"
                : `${sessions.length} ${sessions.length === 1 ? "run" : "runs"}`}
            </strong>
          )}
        </div>
        <div className="run-history__header-meta">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className={cn(
                  "run-history__live-jump",
                  liveSummary.count === 0 && "is-idle",
                  liveFiltering && "is-filtering",
                )}
                aria-pressed={liveFiltering}
                aria-label={
                  liveFiltering
                    ? `关闭 Live 筛选（当前显示 ${liveSummary.count} 条正在执行的消息）`
                    : `打开 Live 筛选：只看正在执行的消息（${liveSummary.count} 条）`
                }
                onClick={() => {
                  const arming = !liveFilter;
                  onToggleLiveFilter();
                  // Arming doubles as the jump: the executing message is the
                  // reason to open this view, so it must not need a second
                  // click to become visible.
                  if (arming) {
                    jumpToLiveRun();
                  }
                }}
              >
                <Radio aria-hidden="true" />
                <span>{liveSummary.count} LIVE</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start" className="run-history__live-hint">
              {liveFiltering
                ? `关闭 Live 筛选，回到按 ${rangeLabel}窗口加载的消息`
                : `${liveSummary.count} 条消息正在执行。判定：该消息最新一次运行仍处于 running / waiting，且最近有活动（running 要求 10 分钟内、waiting 要求 60 分钟内），崩溃残留的会话不计入。计数覆盖全部客户端，不受时间范围限制。点击开启 Live 筛选，仅显示这 ${liveSummary.count} 条。`}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className={cn(
                  "run-history__reload",
                  reloading && "is-reloading",
                )}
                disabled={reloading || isDemo}
                aria-label="重新加载最新消息列表"
                onClick={() => {
                  loadMoreScrollRef.current = null;
                  onReloadLatest();
                }}
              >
                <RefreshCw aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {reloading ? "正在加载最新消息…" : "重新加载最新消息列表"}
            </TooltipContent>
          </Tooltip>
        </div>
      </header>
      <div
        className={cn(
          "run-history__list min-h-0 overflow-auto p-1.5",
          // A sparse list has the vertical room to show each message whole, so
          // the cards grow taller instead of cutting every title at two lines;
          // a dense list keeps the compact clamp for scannability. The
          // decision is hysteresis-stable (see `sparseList`).
          sparseList && "is-sparse",
          // A lone run stretches to fill the panel instead of floating as one
          // small card; with two or more rows the compact stack returns.
          isSingleRun && "is-single",
        )}
        ref={listRef}
        onPointerLeave={handleListPointerLeave}
        onScroll={handleListScroll}
      >
        <RunHistoryRows
          activeKey={activeKey}
          activePromptRunKey={activePromptRunKey}
          activePromptRunRef={activePromptRunRef}
          expandedRuns={expandedRuns}
          firstLiveKey={liveSummary.firstLiveKey}
          isDemo={isDemo}
          liveItemRef={liveItemRef}
          now={now}
          onHoverRow={handleRowHover}
          onSelect={handleRunSelect}
          onToggleRun={toggleRun}
          gitInfo={gitInfo}
          promptRunsBySession={promptRunsBySession}
          sessions={sessions}
          subagentMessageGraph={subagentMessageGraph}
        />
        {initialLoading ? (
          // A skeleton carries the shape of the list that is about to land, so
          // the panel does not read as "0 runs" for the half second (or, on a
          // large history, the few seconds) the snapshot takes to arrive.
          <div className="run-history__skeleton" role="status" aria-busy="true">
            <span className="sr-only">正在载入运行记录…</span>
            {[0, 1, 2, 3].map((index) => (
              <span
                aria-hidden="true"
                className="run-history__skeleton-row"
                key={index}
                style={
                  {
                    "--skeleton-index": index,
                  } as CSSProperties
                }
              >
                <i className="run-history__skeleton-dot" />
                <span className="run-history__skeleton-lines">
                  <i />
                  <i />
                </span>
              </span>
            ))}
          </div>
        ) : sessions.length === 0 ? (
          <output className="run-history__empty">
            {liveFiltering ? (
              <>
                <strong>当前没有正在执行的消息</strong>
                <span>关闭 Live 筛选可回到最近 {rangeLabel}内的消息</span>
              </>
            ) : demoError ? (
              <>
                <strong>最近 {rangeLabel}内没有消息</strong>
                <span>示例数据不可用：{demoError}</span>
              </>
            ) : (
              `最近 ${rangeLabel}内没有消息`
            )}
          </output>
        ) : null}
        {/* Loading earlier messages is meaningful against the windowed list
            even when the window is empty: with no rows the session-derived
            check has nothing to compare, but the service still has room to
            widen. The armed Live filter already reads the whole history, so
            a wider window could not add a row there. `initialLoading` keeps
            the button out while the skeleton is still on screen. */}
        {canLoadMore && !liveFiltering && !initialLoading ? (
          <>
            <div
              aria-hidden="true"
              className="run-history__more"
              ref={sentinelRef}
            />
            {/* Explicit control so a list that does not fill the panel never
                loads history on its own. Auto-load stays scroll-armed. */}
            <button
              aria-busy={reloading || undefined}
              className={cn(
                "run-history__load-earlier",
                reloading && "is-loading",
              )}
              disabled={reloading}
              onClick={requestMore}
              title="滚动到底部或点击可加载更早的消息"
              type="button"
            >
              {reloading ? (
                <>
                  <Loader2 aria-hidden="true" className="run-history__load-spinner" />
                  LOADING…
                  <span className="sr-only">正在加载更早的消息…</span>
                </>
              ) : (
                "LOAD EARLIER"
              )}
            </button>
          </>
        ) : null}
      </div>
      <RunHistoryHoverCardLayer
        anchorRef={hoverAnchorRef}
        card={hoverCard}
        cardRef={hoverCardRef}
        onCardPointerLeave={handleCardPointerLeave}
      />
    </section>
  );
});

/**
 * `buildLogEntries` rebuilds every pair link when a streamed batch appends an
 * event, so the row memo cannot compare links by identity. Compare the fields
 * the row and its tooltip render instead: a batch that leaves a pair unchanged
 * then leaves both of its rows memoized.
 */
function isSamePairLink(
  before: TracePairLink | null,
  after: TracePairLink | null,
) {
  if (before === after) {
    return true;
  }
  if (!before || !after) {
    return false;
  }
  return (
    before.pairId === after.pairId &&
    before.partnerId === after.partnerId &&
    before.role === after.role &&
    before.turn === after.turn &&
    before.ordinal === after.ordinal &&
    before.startIndex === after.startIndex &&
    before.endIndex === after.endIndex &&
    before.partnerIndex === after.partnerIndex &&
    before.label === after.label &&
    before.rows === after.rows
  );
}

/**
 * One virtualized log row. Memoized on (event, index, selected, running): a
 * streaming batch, a selection change, or a running-marker move then only
 * re-renders the rows whose own state moved instead of re-reconciling every
 * visible row. The `onSelect` dispatch reaches the row through a latest ref
 * so the memo comparator can ignore its identity, and the derived strings
 * (event key, action, summary, formatted time) are computed once per mount —
 * `getEventSummary` additionally caches per event across re-mounts.
 */
const AtomicLogRow = memo(function AtomicLogRow({
  atomType,
  event,
  index,
  onLocatePartner,
  onSelect,
  pairDuration,
  pairLink,
  partnerSelected,
  running,
  selected,
  subagentGraph,
}: {
  atomType: EventAtomType | null;
  event: TraceEvent;
  index: number;
  onLocatePartner: (eventId: string) => void;
  onSelect: (eventId: string) => void;
  pairDuration: number | null;
  pairLink: TracePairLink | null;
  partnerSelected: boolean;
  running: boolean;
  selected: boolean;
  subagentGraph: SubagentMessageGraph;
}) {
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const meta = eventMeta[event.eventName] || eventMeta.Unknown;
  const dateLabel = useMemo(
    () => formatDate(event.capturedAt),
    [event.capturedAt],
  );
  const clockLabel = useMemo(
    () => formatClock(event.capturedAt),
    [event.capturedAt],
  );
  const durationLabel = useMemo(
    () => (pairDuration === null ? null : formatDurationMs(pairDuration)),
    [pairDuration],
  );
  return (
    <div
      data-event-id={event.id}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      className={cn(
        "atomic-log__row",
        `tone-${meta.tone}`,
        running && "is-running",
        selected && !running && "is-selected",
        partnerSelected && !selected && "is-pair-partner",
      )}
      onClick={() => onSelectRef.current(event.id)}
      onKeyDown={(keyEvent) => {
        if (keyEvent.key === "Enter" || keyEvent.key === " ") {
          keyEvent.preventDefault();
          onSelectRef.current(event.id);
        }
      }}
    >
      <span className="log-sequence">{formatLogSequence(index + 1)}</span>
      <i className="phase-dot" />
      <strong className="atomic-log__name">
        {atomType?.label.trim() ? (
          <span
            className={cn("atomic-log__type", `tone-${atomType.tone}`)}
            title={`原子类型 ${atomType.label} · ${atomType.key} / ${atomType.kind}`}
          >
            {atomType.label}
          </span>
        ) : null}
        <span className="atomic-log__key">{getTraceEventKey(event)}</span>
      </strong>
      <time dateTime={event.capturedAt} title={event.capturedAt}>
        <span>{dateLabel}</span>
        {clockLabel}
      </time>
      <small>
        <span>{getEventAction(event)}</span>
        <span className="atomic-log__summary">
          {getEventSummary(event)}
        </span>
        {durationLabel !== null || pairLink ? (
          <span className="atomic-log__tail">
            {durationLabel !== null ? (
              <span
                className={`atomic-log__duration heat-${durationHeatClass(
                  pairDuration as number,
                )}`}
                title={`成对耗时 ${durationLabel}`}
              >
                {durationLabel}
              </span>
            ) : null}
            {pairLink ? (
              <PairLinkMarker link={pairLink} onLocate={onLocatePartner} />
            ) : null}
          </span>
        ) : null}
      </small>
    </div>
  );
}, (before, after) =>
  before.atomType === after.atomType &&
  before.event === after.event &&
  before.index === after.index &&
  before.onLocatePartner === after.onLocatePartner &&
  before.pairDuration === after.pairDuration &&
  isSamePairLink(before.pairLink, after.pairLink) &&
  before.partnerSelected === after.partnerSelected &&
  before.running === after.running &&
  before.selected === after.selected &&
  before.subagentGraph === after.subagentGraph,
);

/**
 * The event log mounts only the rows intersecting the viewport, so a session
 * with tens of thousands of events stays responsive while streaming.
 */
const AtomicLog = memo(function AtomicLog({
  events,
  platformId,
  visibleEventCount,
  runningEventId,
  selectedEventId,
  locateRequest,
  queryResetToken,
  onSelect,
  onLocatePartner,
  onLocateSelectedAtom,
  canLocateSelectedAtom,
  live,
  subagentMessageGraph,
}: {
  events: TraceEvent[];
  platformId: string;
  visibleEventCount: number;
  runningEventId: string;
  selectedEventId: string;
  locateRequest: number;
  queryResetToken: number;
  onSelect: (eventId: string) => void;
  onLocatePartner: (eventId: string) => void;
  onLocateSelectedAtom: () => void;
  canLocateSelectedAtom: boolean;
  live: boolean;
  subagentMessageGraph: SubagentMessageGraph;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const locateRequestRef = useRef(locateRequest);
  // Tracks the last selection the locate effect acted on so a streamed batch
  // (which only changes rowTops / visibleEntries) can be told apart from a
  // fresh selection by the reader.
  const locatedEventRef = useRef(selectedEventId);
  const scrollFrameRef = useRef(0);
  // Render-cost instrumentation: the body stamps its start time, and the
  // no-deps layout effect below closes the measurement after commit. The
  // samples feed `window.__astroPerf` (and the Settings → 性能 HUD) so list
  // render cost is comparable before and after a change.
  const renderStartRef = useRef(0);
  renderStartRef.current = performance.now();
  const [metrics, setMetrics] = useState<LogRowMetrics>({
    gap: LOG_ROW_GAP,
    row: LOG_ROW_ESTIMATE,
    turn: LOG_TURN_ESTIMATE,
  });
  // The measurement effect reads the latest metrics without depending on them.
  // Depending on `metrics` made every `setMetrics` re-run the measurement; when
  // the newly mounted slice started with a different row, its height differed
  // and the loop repeated until React threw "Maximum update depth exceeded".
  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;
  const [viewport, setViewport] = useState({ height: 0, top: 0 });
  const [scrollPosition, setScrollPosition] = useState({
    canScrollDown: false,
    canScrollUp: false,
  });
  // The search text is log-local state: a keystroke re-renders only this
  // panel, not the studio around it. Filtering reads a deferred copy of the
  // text, so typing stays immediate while the re-filter runs behind it, and
  // app-root flows that need an empty box bump `queryResetToken`.
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  useEffect(() => {
    setQuery("");
  }, [queryResetToken]);
  // Mirror of `scrollPosition` used by the scroll handler: the up chevron
  // only appears once the reader has actually scrolled into older events, and
  // it stays until they are back near the newest ones. The gap between the
  // two thresholds is the hysteresis that stops it from flickering at the
  // boundary.
  const scrollStateRef = useRef({
    canScrollDown: false,
    canScrollUp: false,
  });
  // Entries are built once per events change; the deferred needle only
  // re-runs the (cached-haystack) filter, so a keystroke never pays for
  // rebuilding every turn separator.
  const entries = useMemo(
    () => buildLogEntries(events, platformId, visibleEventCount),
    [events, platformId, visibleEventCount],
  );
  const visibleEntries = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    const matched = needle
      ? entries.filter(({ event }) => matchesEventQuery(event, needle))
      : entries;
    return [...matched].reverse();
  }, [entries, deferredQuery]);

  // Warm the search haystacks in idle slices: the first keystroke stays fast
  // without making the selection of a long run pay for serializing every
  // event up front.
  useEffect(() => warmEventSearchCache(events), [events]);
  const layout = useMemo(
    () => buildLogLayout(visibleEntries, metrics),
    [metrics, visibleEntries],
  );
  const range = useMemo(
    () => findVisibleRange(layout.offsets, viewport.top, viewport.height),
    [layout.offsets, viewport.height, viewport.top],
  );
  // Never mount a window that ends on a turn separator: its row would sit just
  // outside the window and the chip would label an empty slot at the bottom.
  const mountedRange = includeTurnRow(layout.items, range);
  const slice = layout.items.slice(mountedRange.start, mountedRange.end);

  const syncScrollPosition = useCallback(() => {
    const list = listRef.current;
    if (!list) {
      return;
    }
    const remaining = list.scrollHeight - list.clientHeight - list.scrollTop;
    const current = scrollStateRef.current;
    const canScrollDown = remaining > 2;
    const canScrollUp = current.canScrollUp
      ? list.scrollTop > 24
      : list.scrollTop > 96;
    if (
      canScrollDown === current.canScrollDown &&
      canScrollUp === current.canScrollUp
    ) {
      return;
    }
    scrollStateRef.current = { canScrollDown, canScrollUp };
    setScrollPosition(scrollStateRef.current);
  }, []);

  useLayoutEffect(() => {
    recordListRender(performance.now() - renderStartRef.current, slice.length);
  });

  // Track the viewport before paint so the first visible slice mounts without
  // an empty frame.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) {
      return undefined;
    }
    const syncViewport = () => {
      setViewport({ height: list.clientHeight, top: list.scrollTop });
    };
    syncViewport();
    // Scroll FPS sampling: runs only while the list actually scrolls.
    const disconnectFps = attachScrollFpsTracker(list);
    if (typeof ResizeObserver === "undefined") {
      return disconnectFps;
    }
    const observer = new ResizeObserver(syncViewport);
    observer.observe(list);
    return () => {
      observer.disconnect();
      disconnectFps();
    };
  }, []);

  // Measure real row and separator heights once they are in the DOM. Take the
  // tallest mounted item of each kind: the layout assumes one uniform height,
  // so an estimate that clips a wrapped row is worse than one that over-shots,
  // and the maximum stays stable as the mounted window slides.
  //
  // `metrics` is deliberately NOT a dependency. It is read from a ref so a
  // measurement only follows a change in the entries, never its own result —
  // reporting the new height as state re-renders the slice, which would mount
  // a different first row and start a feedback loop (React error #185).
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) {
      return;
    }
    const current = metricsRef.current;
    const tallest = (selector: string) =>
      [...list.querySelectorAll<HTMLElement>(selector)].reduce(
        (max, element) => Math.max(max, element.offsetHeight),
        0,
      );
    const next = {
      gap: current.gap,
      row: tallest(".atomic-log__row") || current.row,
      turn: tallest(".atomic-log__turn") || current.turn,
    };
    if (next.row !== current.row || next.turn !== current.turn) {
      setMetrics(next);
    }
  }, [visibleEntries]);

  const handleScroll = useCallback(() => {
    if (scrollFrameRef.current) {
      return;
    }
    scrollFrameRef.current = window.requestAnimationFrame(() => {
      scrollFrameRef.current = 0;
      const list = listRef.current;
      if (!list) {
        return;
      }
      setViewport((current) =>
        current.top === list.scrollTop
          ? current
          : { height: current.height, top: list.scrollTop },
      );
      syncScrollPosition();
    });
  }, [syncScrollPosition]);

  useEffect(
    () => () => {
      if (scrollFrameRef.current) {
        window.cancelAnimationFrame(scrollFrameRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    const explicitLocate = locateRequestRef.current !== locateRequest;
    const selectionChanged = locatedEventRef.current !== selectedEventId;
    locatedEventRef.current = selectedEventId;
    const list = listRef.current;
    if (!list || !selectedEventId) {
      return;
    }
    // A finished message keeps its selection while new atoms stream in. The
    // prepended rows shift every `rowTops` entry, so the reveal below would
    // keep dragging a reader who scrolled back to inspect older events. Only
    // a Live message, an explicit locate or a fresh selection may scroll.
    if (
      !shouldScrollLogToSelection({ explicitLocate, live, selectionChanged })
    ) {
      return;
    }
    const entryIndex = visibleEntries.findIndex(
      (entry) => entry.event.id === selectedEventId,
    );
    if (entryIndex < 0) {
      // The row is not in the visible list (e.g. a search filter hides it):
      // keep the locate request *pending* — the ref advances only once the
      // row is findable, so the request flushes the moment the row returns
      // (filter cleared, session switched) instead of being silently lost.
      return;
    }
    locateRequestRef.current = locateRequest;
    const nextTop = resolveScrollTopForRow({
      center: explicitLocate,
      rowHeight: metrics.row,
      scrollTop: list.scrollTop,
      top: layout.rowTops[entryIndex],
      viewportHeight: list.clientHeight,
    });
    if (nextTop === null) {
      return;
    }
    // An explicit locate centers the row *instantly*, matching the
    // trajectory's locate (scrollRowWithinContainer): a smooth animation
    // here would run against the virtualized slice re-renders and could be
    // canceled mid-flight, so the feedback must not depend on it.
    list.scrollTop = nextTop;
  }, [
    layout.rowTops,
    live,
    locateRequest,
    metrics.row,
    selectedEventId,
    visibleEntries,
  ]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(syncScrollPosition);
    return () => window.cancelAnimationFrame(frame);
  }, [syncScrollPosition, visibleEntries]);

  const scrollToEdge = (edge: "top" | "bottom") => {
    listRef.current?.scrollTo({
      behavior: "smooth",
      top: edge === "top" ? 0 : listRef.current.scrollHeight,
    });
  };

  return (
    <section className="atomic-log grid min-h-0 grid-rows-[48px_minmax(0,1fr)]">
      <header
        className={cn(
          panelHeaderClass,
          "atomic-log__header justify-start gap-2 pl-9",
        )}
      >
        <div className="atomic-log__title">
          <span className="eyebrow">LOG</span>
          <IconAction
            label={
              canLocateSelectedAtom
                ? "定位当前执行原子"
                : "请先选择一个执行原子或事件"
            }
            onClick={onLocateSelectedAtom}
            className="locate-button"
            disabled={!canLocateSelectedAtom}
          >
            <LocateFixed />
          </IconAction>
        </div>
        <InputGroup className="atomic-log__search">
          <InputGroupInput
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search tools or text"
            aria-label="搜索事件日志"
          />
          <InputGroupAddon align="inline-start">
            <Search aria-hidden="true" />
          </InputGroupAddon>
        </InputGroup>
        {/* Scroll controls live in the header, not floating over the list: an
            overlay chevron sat on top of the first visible atom, so the row a
            reader had just scrolled to was half hidden behind a button. In the
            header both edges stay reachable and no row is ever covered. Both
            buttons stay visible at all times — the container reserves the
            two-button width — and the unreachable edge is expressed with a
            disabled state instead of unmounting, so the header layout never
            shifts as the list scrolls. */}
        <div className="atomic-log__scroll-controls">
          <button
            type="button"
            className="atomic-log__scroll-button atomic-log__scroll-button--top"
            aria-label={live ? "回到最新事件" : "滚动到顶部"}
            title={live ? "回到最新事件" : "滚动到顶部"}
            disabled={!scrollPosition.canScrollUp}
            onClick={() => scrollToEdge("top")}
          >
            <ChevronUp aria-hidden="true" />
          </button>
          <button
            type="button"
            className="atomic-log__scroll-button atomic-log__scroll-button--bottom"
            aria-label="滚动到底部"
            title="滚动到底部"
            disabled={!scrollPosition.canScrollDown}
            onClick={() => scrollToEdge("bottom")}
          >
            <ChevronDown aria-hidden="true" />
          </button>
        </div>
      </header>
      <div className="atomic-log__body relative min-h-0 overflow-hidden">
        <div
          ref={listRef}
          className="atomic-log__list size-full min-h-0 overflow-auto px-2 py-1.5 outline-none [scroll-padding-block:38px]"
          aria-label="事件日志，可使用方向键或 Page Up、Page Down 滚动"
          onScroll={handleScroll}
          tabIndex={0}
        >
          {visibleEntries.length ? (
            <div
              className="atomic-log__viewport"
              style={{ height: layout.total }}
            >
              <div
                className="atomic-log__slice"
                style={{ transform: `translateY(${slice[0]?.top ?? 0}px)` }}
              >
                {slice.map((item) => {
                  if (item.kind === "turn") {
                    // Key by position, never by the turn value: two groups can
                    // legitimately repeat a number (a source that restarts its
                    // counter), and duplicate keys left React with orphaned
                    // chips that survived the next agent switch.
                    return (
                      <div
                        className="atomic-log__turn"
                        aria-label={`Turn ${item.turn}`}
                        key={`turn-${item.entryIndex}`}
                      >
                        <span>{String(item.turn).padStart(2, "0")}</span>
                      </div>
                    );
                  }
                  const { atomType, event, index, pairDuration, pairLink } =
                    visibleEntries[item.index];
                  return (
                    <AtomicLogRow
                      atomType={atomType}
                      event={event}
                      index={index}
                      key={event.id}
                      onLocatePartner={onLocatePartner}
                      onSelect={onSelect}
                      pairDuration={pairDuration}
                      pairLink={pairLink}
                      partnerSelected={
                        pairLink?.partnerId === selectedEventId
                      }
                      running={event.id === runningEventId}
                      selected={event.id === selectedEventId}
                      subagentGraph={subagentMessageGraph}
                    />
                  );
                })}
              </div>
            </div>
          ) : (
            <output className="atomic-log__empty grid h-full place-items-center">
              No matching events
            </output>
          )}
        </div>
      </div>
    </section>
  );
});

function InspectorOverview({
  node,
  atom,
  event,
}: {
  node: TraceNodeType | null;
  atom: HarnessNodeData | null;
  event: TraceEvent | null;
}) {
  const data = node?.data;
  const tone = atom?.tone || data?.meta?.tone || "unknown";
  const status = atom?.status || data?.status || "idle";
  const title = atom?.label || event?.eventName || "Event";
  // A question atom's overview describes the question the reader was asked,
  // not the atom's static harness description. One text source keeps the LOG,
  // projection and inspector in agreement.
  const questionText =
    event &&
    (atom?.key === "user.question" || getTraceEventKey(event) === "user.question")
      ? userQuestionSummary(event.payload)
      : "";
  const details = atom
    ? [
        ["Section", atom.section],
        ["Kind", atom.kind],
        ["State", status],
        ["Gate", atom.gateState || "--"],
        ["Loop turns", atom.iterations ?? "--"],
        ["Bound event", event?.eventName || "--"],
        ["Input ports", atom.input.length],
        ["Output ports", atom.output.length],
      ]
    : [
        ["Source", event?.source || "--"],
        ["Event", event?.eventName || "--"],
        ["Native event", event?.nativeEventName || "--"],
        ["State", status],
        ["Captured", event ? formatClock(event.capturedAt) : "--"],
        [
          "Duration",
          data?.duration === null || data?.duration === undefined
            ? "--"
            : formatDuration(data.duration),
        ],
        ["Tool", event?.toolName || data?.startEvent?.toolName || "--"],
        ["Call ID", event?.toolUseId || data?.startEvent?.toolUseId || "--"],
        ["Turn", event?.turnId || "--"],
      ];

  return (
    <div className="inspector-overview">
      <div className="event-signature">
        <span className={`event-signature__icon tone-${tone}`}>
          {atom?.kind === "tool" || data?.eventName === "PreToolUse" ? (
            <TerminalSquare />
          ) : (
            <Activity />
          )}
        </span>
        <div>
          <strong>{title}</strong>
          <code title={event?.id || atom?.key || undefined}>
            {event?.id || atom?.key || "--"}
          </code>
        </div>
        <span className={`status-pill status-${status}`}>
          <i />
          {status}
        </span>
      </div>
      <p className="inspector-overview__summary">
        {questionText ||
          atom?.description ||
          (event ? getEventSummary(event) : "No event is bound to this atom yet.")}
      </p>
      <dl className="detail-list">
        {details.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd title={String(value)}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function TraceInspector({
  activeTab,
  atom,
  event,
  index,
  node,
  onActiveTabChange,
  apiBase,
  matchedQuestion,
  answerDrafts,
  onAnswerDraftChange,
  onAnswerQuestion,
  onCancelQuestion,
  questionActionable,
  questionPanelMode,
  onQuestionPanelModeChange,
  questionDocked,
  settledQuestion,
  onOpenPayloadView,
}: {
  activeTab: string;
  /** Switch the canvas to AGENT RECORD — the record's only home. */
  onOpenPayloadView: () => void;
  atom: HarnessNodeData | null;
  event: TraceEvent | null;
  index: number;
  node: TraceNodeType | null;
  onActiveTabChange: (tab: string) => void;
  /** The service base, for the image preview window's file endpoint. */
  apiBase: string;
  matchedQuestion: MatchedQuestionInteraction | null;
  answerDrafts: Readonly<Record<string, string>>;
  onAnswerDraftChange: (question: string, text: string) => void;
  onAnswerQuestion: (
    matched: MatchedQuestionInteraction,
    answers: Record<string, string>,
  ) => void;
  onCancelQuestion: (requestId: string) => void;
  /** Live answer affordance: false for a finished run or a replayed preview. */
  questionActionable: boolean;
  questionPanelMode: QuestionPanelMode;
  onQuestionPanelModeChange: (mode: QuestionPanelMode) => void;
  /**
   * Whether the question surface is docked below these tabs instead of
   * floating over the canvas. Resolved by the app: the dock needs the EVENTS
   * column, so a collapsed column falls back to the floating card.
   */
  questionDocked: boolean;
  /** The request that just closed, kept for the settle window. */
  settledQuestion: InteractionDraft | null;
}) {
  // The Output tab shows the same prepared content the wide layer previews:
  // one extraction pipeline for both surfaces, with the raw JSON still one
  // Code toggle away. Computed before the empty-state return so hooks stay
  // unconditional.
  const capturedOutput =
    node && event
      ? getPayloadForTab(node, event, "output")
      : payloadField(event?.payload?.tool_response);
  const [outputView, setOutputView] = useState<"preview" | "code">("preview");
  const outputPreview = useMemo(
    () => preparePreview(capturedOutput, "default"),
    [capturedOutput],
  );
  if ((!node || !event) && !atom) {
    return (
      <section className="message-inspector message-inspector--empty flex min-h-0 flex-col items-center justify-center gap-[7px] p-[22px] text-center">
        <div className="message-inspector__guide" aria-hidden="true">
          <span>
            <Network />
          </span>
          <i />
          <span>
            <ListTree />
          </span>
          <i />
          <span>
            <Focus />
          </span>
        </div>
        <strong>NO EVENT SELECTED</strong>
        <small>Select an atom or log entry to inspect its captured data.</small>
      </section>
    );
  }

  const capturedInput =
    node && event
      ? getPayloadForTab(node, event, "input")
      : payloadField(event?.payload?.tool_input, event?.payload);
  const promptEvent = event?.eventName === "UserPromptSubmit"
    ? event
    : node?.data.startEvent.eventName === "UserPromptSubmit"
      ? node.data.startEvent
      : null;
  // A user.question event gets the same preview treatment as a prompt: its
  // question renders as the rich text the reader's client showed, while the
  // raw payload stays one Code toggle away. The decision rides the same
  // display key the log row shows (`user.question`, Notification included),
  // not the run-state predicate — the inspector preview is presentation, and
  // widening the run-state set here would rewrite run classification.
  // Plan approval tool rows (Pre/PostToolUse for ExitPlanMode) are labelled
  // tool.call / tool.result, so a content-based fallback makes their Markdown
  // plan previewable too. That fallback is display only: it deliberately does
  // not add ExitPlanMode to the user-question classifier, which would change
  // projection, waiting state and topology counts.
  const questionEvent = event && getTraceEventKey(event) === "user.question"
    ? event
    : event && hasPlanContent(event.payload)
      ? event
      : node && getTraceEventKey(node.data.startEvent) === "user.question"
        ? node.data.startEvent
        : node && hasPlanContent(node.data.startEvent.payload)
          ? node.data.startEvent
          : null;
  const payloadByTab: Record<InspectorTab, unknown> = {
    input: atom
      ? { contract: atom.input, captured: capturedInput }
      : capturedInput,
    output: atom
      ? { contract: atom.output, captured: capturedOutput }
      : capturedOutput,
    raw: atom
      ? {
          atom: {
            key: atom.key,
            label: atom.label,
            section: atom.section,
            kind: atom.kind,
            status: atom.status,
            gate: atom.gateState,
            iterations: atom.iterations,
            input: atom.input,
            output: atom.output,
          },
          event,
        }
      : event,
  };
  const inspectorTitle = atom
    ? atom.label
    : event
      ? eventMeta[event.eventName]?.label || event.eventName
      : "Event";
  const inspectorSequence =
    event?.sequence ?? (index >= 0 ? index + 1 : (atom?.index ?? 0) + 1);
  const executionInstruction = event
    ? getExecutionInstruction(event, node?.data.startEvent)
    : atom?.label || inspectorTitle;
  // The question surface answers the open request, and keeps the just-closed
  // one for the settle window so a submit does not make the form vanish.
  const questionDraft = matchedQuestion?.draft ?? settledQuestion;
  const questionBinding: QuestionAnswerBinding | null = questionDraft
    ? {
        questions: questionDraft.request.questions,
        drafts: answerDrafts,
        onDraftChange: onAnswerDraftChange,
        onSend: (answers) => {
          if (matchedQuestion) {
            onAnswerQuestion(matchedQuestion, answers);
          }
        },
        onCancel: () => onCancelQuestion(questionDraft.request.requestId),
        pending: Boolean(questionDraft.pending),
        readOnly:
          !questionActionable ||
          Boolean(questionDraft.result) ||
          Boolean(
            questionDraft.lockedBy && questionDraft.lockedBy !== consoleDeviceId,
          ),
        result: questionDraft.result,
      }
    : null;
  // Docked layouts move the question surface out of the Input tab and give it
  // the bottom of the detail area — half of it, or all of it. The tab then
  // shows the raw payload, so one question is never rendered twice.
  const dockedQuestion = questionDocked ? questionEvent : null;

  return (
    <section className="message-inspector grid min-h-0 grid-rows-[minmax(56px,auto)_minmax(0,1fr)]">
      <header
        className={cn(
          panelHeaderClass,
          "inspector-header min-h-14 border-b-[var(--line-bright)] border-t-2 border-t-[var(--selection-border)] px-3 py-2",
        )}
      >
        <div className={cn(panelHeaderCopyClass, "gap-px")}>
          <span className="eyebrow">
            EVENT INSPECTOR · #{inspectorSequence}
          </span>
          <code
            className="inspector-header__instruction"
            title={executionInstruction}
          >
            {executionInstruction}
          </code>
        </div>
        <Badge
          variant="outline"
          className="inspector-header__focus h-6 max-w-[58%] rounded-full px-2"
          title={event?.locator || atom?.key || inspectorTitle}
        >
          <CornerUpRight data-icon="inline-start" />
          <span className="min-w-0 truncate">{inspectorTitle}</span>
        </Badge>
        {activeTab !== "overview" ? (
          <Button
            aria-label="在画布中查看 Agent 记录"
            className="inspector-header__expand"
            onClick={onOpenPayloadView}
            size="console-icon"
            type="button"
            variant="console"
          >
            <Maximize2 />
          </Button>
        ) : null}
      </header>
      <Tabs
        value={activeTab}
        onValueChange={onActiveTabChange}
        className="inspector-tabs min-h-0 gap-0"
      >
        <TabsList variant="line" aria-label="检查器数据">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="input">Input</TabsTrigger>
          <TabsTrigger value="output">Output</TabsTrigger>
          <TabsTrigger value="raw">Raw</TabsTrigger>
        </TabsList>
        <div
          className={cn(
            "inspector-detail",
            dockedQuestion && "is-question-docked",
          )}
        >
          <div className="inspector-detail__content">
            <TabsContent
              value="overview"
              className="inspector-tabs__content m-0 min-h-0 overflow-auto"
            >
              <InspectorOverview atom={atom} event={event} node={node} />
            </TabsContent>
            {(["input", "output", "raw"] as InspectorTab[]).map((tab) => (
              <TabsContent
                key={tab}
                value={tab}
                className={cn(
                  "inspector-tabs__content m-0 min-h-0",
                  tab === "input" && (promptEvent || questionEvent)
                    ? "inspector-tabs__content--prompt overflow-hidden"
                    : "inspector-tabs__content--json overflow-hidden",
                )}
              >
                {tab === "input" && promptEvent ? (
                  <PromptContent
                    key={promptEvent.id}
                    payload={promptEvent.payload}
                  />
                ) : tab === "input" && questionEvent && !dockedQuestion ? (
                  <div
                    className="inspector-question-stack"
                    data-mode={questionPanelMode}
                  >
                    <QuestionContent
                      answer={questionBinding}
                      key={questionEvent.id}
                      panelMode={questionPanelMode}
                      onPanelModeChange={onQuestionPanelModeChange}
                      payload={questionEvent.payload}
                    />
                  </div>
                ) : tab === "output" ? (
                  <div className="inspector-output">
                    <div className="inspector-output__bar">
                      {/* The same pill switch the canvas and prompt panes use:
                          one segmented control, not two loose buttons. */}
                      <ToggleGroup
                        aria-label="Output view"
                        className="prompt-input__mode prompt-input__mode--compact"
                        onValueChange={(value) => {
                          if (value) {
                            setOutputView(value as "preview" | "code");
                          }
                        }}
                        spacing={0}
                        type="single"
                        value={outputView}
                        variant="outline"
                      >
                        <ToggleGroupItem aria-label="Preview output" value="preview">
                          <Eye data-icon="inline-start" />
                          Preview
                        </ToggleGroupItem>
                        <ToggleGroupItem aria-label="View output code" value="code">
                          <Code2 data-icon="inline-start" />
                          Code
                        </ToggleGroupItem>
                      </ToggleGroup>
                    </div>
                    {outputView === "preview" ? (
                      <MarkdownView source={outputPreview.source} />
                    ) : (
                      <JsonViewer value={payloadByTab.output} />
                    )}
                  </div>
                ) : (
                  <JsonViewer value={payloadByTab[tab]} />
                )}
              </TabsContent>
            ))}
          </div>
          {dockedQuestion ? (
            // The dock is the one question surface in these layouts: preview,
            // mode switch and (when a request is still open) the answer box.
            <div aria-label="Question dock" className="inspector-question-dock">
              <QuestionContent
                answer={questionBinding}
                key={dockedQuestion.id}
                panelMode={questionPanelMode}
                onPanelModeChange={onQuestionPanelModeChange}
                payload={dockedQuestion.payload}
              />
            </div>
          ) : null}
        </div>
      </Tabs>
    </section>
  );
}

type TrajectoryDisplayRow = Pick<
  TrajectoryAtom,
  | "count"
  | "duration"
  | "id"
  | "key"
  | "kind"
  | "label"
  | "pairDuration"
  | "pairLink"
  | "occurredAt"
  | "status"
  | "summary"
  | "tone"
  | "turn"
>;

function TrajectoryRow({
  depth,
  expandable = false,
  expanded = false,
  locating = false,
  onActivate,
  onLocatePartner,
  onToggle,
  partnerSelected = false,
  row,
  selected,
  showPairMarker = true,
  showTurn = true,
}: {
  depth: number;
  expandable?: boolean;
  expanded?: boolean;
  /** Brief flash while this row is the target of an explicit locate. */
  locating?: boolean;
  onActivate: () => void;
  onLocatePartner?: (eventId: string) => void;
  onToggle?: () => void;
  partnerSelected?: boolean;
  row: TrajectoryDisplayRow;
  selected: boolean;
  /** One trace event projects into several atoms; only the pair's owner draws the marker. */
  showPairMarker?: boolean;
  showTurn?: boolean;
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-expanded={expandable ? expanded : undefined}
      className={cn(
        "trajectory-row",
        expandable && "is-loop",
        selected && "is-selected",
        locating && "is-locating",
        partnerSelected && !selected && "is-pair-partner",
      )}
      style={{ "--depth": depth } as CSSProperties}
      onClick={onActivate}
      onKeyDown={(keyEvent) => {
        if (keyEvent.key === "Enter" || keyEvent.key === " ") {
          keyEvent.preventDefault();
          onActivate();
        } else if (
          expandable &&
          ((keyEvent.key === "ArrowRight" && !expanded) ||
            (keyEvent.key === "ArrowLeft" && expanded))
        ) {
          keyEvent.preventDefault();
          onToggle?.();
        }
      }}
    >
      <span
        aria-hidden={!expandable}
        className={cn(
          "trajectory-row__toggle",
          !expandable && "is-leaf",
        )}
        onClick={(clickEvent) => {
          if (!expandable) {
            return;
          }
          clickEvent.stopPropagation();
          onToggle?.();
        }}
      >
        {expandable ? (
          <ChevronRight className={expanded ? "is-expanded" : ""} />
        ) : null}
      </span>
      <span className={`trajectory-row__badge tone-${row.tone}`}>
        {atomTypeLabel(row.key, row.kind)}
      </span>
      <span className="trajectory-row__identity">
        <strong>{row.label}</strong>
        <small>
          {row.key}
          {showTurn ? ` · turn ${row.turn}` : ""}
        </small>
      </span>
      <span className="trajectory-row__count">x{row.count}</span>
      <span className="trajectory-row__summary">{row.summary}</span>
      <time dateTime={row.occurredAt}>
        <span>{formatDate(row.occurredAt)}</span>
        <span>{formatClock(row.occurredAt)}</span>
        {row.pairDuration !== null ? (
          /* The closed pair is the meaningful span; printing the wall-time
             next to it shows two numbers for one duration (a 6s wall and a
             6s pair). The pair badge and its link marker share one line. */
          <span className="trajectory-row__pair-line">
            <small
              className={`trajectory-row__pair heat-${durationHeatClass(
                row.pairDuration,
              )}`}
              title="成对耗时"
            >
              {formatDurationMs(row.pairDuration)}
            </small>
            {row.pairLink && showPairMarker && onLocatePartner ? (
              <PairLinkMarker
                link={row.pairLink}
                onLocate={onLocatePartner}
              />
            ) : null}
          </span>
        ) : (
          <small
            className={`trajectory-row__duration heat-${durationHeatClass(
              row.duration,
            )}`}
          >
            {formatDurationMs(row.duration)}
          </small>
        )}
      </time>
      <i className={`trajectory-row__status status-${row.status}`} />
    </div>
  );
}

function loopRowForTurn(turn: TrajectoryTurn): TrajectoryDisplayRow {
  return {
    count: turn.atoms.length,
    duration: turn.duration,
    id: `loop-turn-${turn.turn}`,
    key: "loop.turn",
    kind: "loop",
    label: "Loop Turn",
    // A turn block is not itself a paired event, so it carries no pair span
    // and no link marker; its closed-pair total surfaces through the hover
    // card instead.
    pairDuration: null,
    pairLink: null,
    occurredAt: turn.occurredAt,
    status: turn.status,
    summary: turn.summary,
    tone: "reasoning",
    turn: turn.turn,
  };
}

const TrajectoryView = memo(function TrajectoryView({
  atomNodes,
  atomicEvents,
  nodes,
  events,
  locateRequest,
  selectedAtomId,
  selectedEventId,
  selectedNodeId,
  canLocateSelection,
  onLocateSelection,
  onLocatePartner,
  onSelect,
  agentLine,
  agentInfo,
}: {
  atomNodes: HarnessNode[];
  atomicEvents: ReturnType<typeof projectTraceEvents>["events"];
  nodes: TraceNodeType[];
  events: TraceEvent[];
  locateRequest: number;
  selectedAtomId: string;
  selectedEventId: string;
  selectedNodeId: string;
  canLocateSelection: boolean;
  onLocateSelection: () => void;
  onLocatePartner: (eventId: string) => void;
  onSelect: (eventId: string, atomId?: string) => void;
  /** "icon AgentName n events" caption shown under the header's title. */
  agentLine?: ReactNode;
  /** Sub-agent / main-agent marker and switcher shown on the right. */
  agentInfo?: ReactNode;
}) {
  const model = useMemo(
    () => buildTrajectoryModel(events, atomicEvents, atomNodes),
    [atomNodes, atomicEvents, events],
  );
  const turnKey = model.turns.map((turn) => turn.turn).join("|");
  // Newest first, like RUN HISTORY: the turn and the atom that are executing
  // right now are the first rows, so following a live run never means scrolling
  // past its start. The lane overview above stays a left-to-right timeline.
  const display = useMemo(() => orderTrajectoryNewestFirst(model), [model]);
  // A turn that is executing (`running`) or blocked on a question (`waiting`)
  // must read open the moment it appears — the reader came here to see the
  // atom that needs attention, not to expand it by hand. `defaultExpandedTurns`
  // is derived from the model on every rebuild (including a fresh snapshot
  // after refresh), so the open state survives a reload without persisting a
  // UI-only Set to storage. Manual toggles still work: they live in the
  // overlay `expandedTurns` seeded by the effect below.
  const liveTurnsKey = model.turns
    .filter((turn) => turn.status === "running" || turn.status === "waiting")
    .map((turn) => turn.turn)
    .join("|");
  const defaultExpandedTurns = useMemo(
    () => new Set(liveTurnsKey ? liveTurnsKey.split("|").map(Number) : []),
    [liveTurnsKey],
  );
  const [expandedTurns, setExpandedTurns] = useState<Set<number>>(
    () =>
      new Set(
        model.turns.at(-1) ? [model.turns.at(-1)!.turn] : [],
      ),
  );
  const listRef = useRef<HTMLDivElement | null>(null);
  const locateRequestRef = useRef(locateRequest);
  // A locate briefly lights the target row so a smooth scroll that lands in a
  // dense list still says *which* atom was picked. Cleared on a timer so a
  // later selection re-arms the flash even for the same atom.
  const [locatingAtomId, setLocatingAtomId] = useState("");
  const locateFlashTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (locateFlashTimerRef.current !== null) {
        window.clearTimeout(locateFlashTimerRef.current);
      }
    },
    [],
  );
  const allAtoms = useMemo(
    () => [
      ...model.context,
      ...model.turns.flatMap((turn) => turn.atoms),
    ],
    [model],
  );
  /**
   * A single tool event fans out into several atoms (a `PreToolUse` projects
   * five, its `PostToolUse` six). Stamping the shared pair id on every one of
   * them would print the same marker half a dozen times for one tool call.
   * Exactly one atom owns the marker: the aggregated `tool.call` step that
   * spans start→result, or the first atom of the pair when a platform has no
   * such step. The data (pairLink) stays on every atom, so the hover card can
   * still identify the pair from any atom.
   */
  const pairMarkerOwnerIds = useMemo(() => {
    const byPair = new Map<string, { id: string; isToolStep: boolean }>();
    for (const atom of allAtoms) {
      if (!atom.pairLink) {
        continue;
      }
      const pairId = atom.pairLink.pairId;
      const isToolStep = atom.key === "tool.call";
      const owner = byPair.get(pairId);
      if (!owner || (isToolStep && !owner.isToolStep)) {
        byPair.set(pairId, { id: atom.id, isToolStep });
      }
    }
    return new Set([...byPair.values()].map((entry) => entry.id));
  }, [allAtoms]);
  const selectedTrajectoryAtom = useMemo(
    () =>
      allAtoms.find(
        (atom) =>
          atom.atomId === selectedAtomId &&
          atom.event.id === selectedEventId,
      ) ||
      allAtoms.find((atom) => atom.event.id === selectedEventId) ||
      allAtoms.findLast((atom) => atom.atomId === selectedAtomId),
    [allAtoms, selectedAtomId, selectedEventId],
  );
  const selectedTurn =
    selectedTrajectoryAtom &&
    !selectedTrajectoryAtom.id.startsWith("context:")
      ? selectedTrajectoryAtom.turn
      : undefined;
  const selectedTrajectoryAtomId = selectedTrajectoryAtom?.id ?? "";
  const selectedTurnExpanded =
    selectedTurn === undefined || expandedTurns.has(selectedTurn);
  const failures = allAtoms.filter((atom) => atom.status === "failed").length;
  const completed = allAtoms.filter(
    (atom) => atom.status === "complete",
  ).length;

  useEffect(() => {
    const latestTurn = model.turns.at(-1)?.turn;
    const next = new Set<number>(defaultExpandedTurns);
    if (latestTurn !== undefined) {
      next.add(latestTurn);
    }
    setExpandedTurns(next);
    // Reset on a new session / turn set: a fresh run starts from the honest
    // default (open the executing and blocked turns) rather than inheriting a
    // previous run's manual collapses. The stable key means a waiting atom
    // that appears mid-stream opens its turn without re-running on every batch.
  }, [events[0]?.sessionId, turnKey, liveTurnsKey]);

  useEffect(() => {
    if (!selectedTrajectoryAtomId) {
      return undefined;
    }
    if (selectedTurn !== undefined && !selectedTurnExpanded) {
      setExpandedTurns((current) => new Set(current).add(selectedTurn));
      return undefined;
    }
    const explicitLocate = locateRequestRef.current !== locateRequest;
    locateRequestRef.current = locateRequest;
    const list = listRef.current;
    scrollRowWithinContainer(
      list,
      list?.querySelector<HTMLElement>(".trajectory-row.is-selected") ?? null,
      explicitLocate,
      true,
    );
    // Flash the row we just brought into view; the timer re-arms on every
    // locate, so picking the same atom twice still lights it up.
    setLocatingAtomId(selectedTrajectoryAtomId);
    if (locateFlashTimerRef.current !== null) {
      window.clearTimeout(locateFlashTimerRef.current);
    }
    locateFlashTimerRef.current = window.setTimeout(() => {
      locateFlashTimerRef.current = null;
      setLocatingAtomId("");
    }, 900);
    return undefined;
  }, [
    locateRequest,
    selectedAtomId,
    selectedEventId,
    selectedTrajectoryAtomId,
    selectedTurn,
    selectedTurnExpanded,
  ]);

  const toggleTurn = (turn: number) => {
    setExpandedTurns((current) => {
      const next = new Set(current);
      if (next.has(turn)) {
        next.delete(turn);
      } else {
        next.add(turn);
      }
      return next;
    });
  };
  /*
   * The lane overview is a timeline. A long run produces thousands of flow
   * nodes; drawing one <b> per node mounted thousands of elements and made
   * every selection re-paint the whole map. Slots aggregate consecutive nodes
   * of a lane, so the map keeps a bounded number of marks (and stays a
   * timeline) no matter how long the run is.
   */
  const mapSlots = useMemo(
    () => buildTrajectoryMapSlots(nodes, TRAJECTORY_MAP_MAX_SLOTS),
    [nodes],
  );
  // Width comes from the *busiest* lane: every slot then has room for at least
  // TRAJECTORY_MIN_SLOT_PX and the track scrolls instead of compressing.
  const maxLaneSlotCount = useMemo(() => {
    const counts = new Map<number, number>();
    for (const slot of mapSlots) {
      counts.set(slot.lane, (counts.get(slot.lane) ?? 0) + 1);
    }
    return Math.max(1, ...counts.values());
  }, [mapSlots]);
  const mapMinWidth = Math.max(320, maxLaneSlotCount * TRAJECTORY_MIN_SLOT_PX);
  const selectedIndex = nodes.findIndex((node) => node.id === selectedNodeId);
  const activeIndex = nodes.findIndex((node) => node.data.status === "active");
  const cursorIndex = selectedIndex >= 0 ? selectedIndex : activeIndex;
  const cursorNode = cursorIndex >= 0 ? nodes[cursorIndex] : null;
  const tracksRef = useRef<HTMLDivElement | null>(null);

  // Keep the cursor slot inside the visible slice of the track as the
  // selection or the executing atom moves.
  useEffect(() => {
    const tracks = tracksRef.current;
    if (!tracks || !cursorNode) {
      return;
    }
    const segment = tracks.querySelector<HTMLElement>(
      '[data-cursor="true"]',
    );
    if (!segment) {
      return;
    }
    const bounds = tracks.getBoundingClientRect();
    const box = segment.getBoundingClientRect();
    const margin = 24;
    if (box.left >= bounds.left + margin && box.right <= bounds.right - margin) {
      return;
    }
    tracks.scrollTo({
      behavior: "smooth",
      left:
        tracks.scrollLeft +
        (box.left - bounds.left) -
        bounds.width / 2 +
        box.width / 2,
    });
  }, [cursorIndex, cursorNode, mapMinWidth]);

  return (
    <section className="trajectory-view">
      <header className="trajectory-header">
        <div className="trajectory-header__lead">
          <hgroup>
            <span className="eyebrow">RUN TRAJECTORY</span>
            <strong>
              {cursorNode
                ? `ATOM ${cursorIndex + 1}/${nodes.length} · ${cursorNode.data.label}`
                : "Loop-aware atomic execution"}
            </strong>
            <IconAction
              label="定位选中或正在执行的原子"
              className="trajectory-locate"
              disabled={!canLocateSelection}
              onClick={onLocateSelection}
            >
              <LocateFixed />
            </IconAction>
          </hgroup>
          {agentLine}
        </div>
        {agentInfo ? (
          <div className="trajectory-header__agent">{agentInfo}</div>
        ) : null}
        <ul className="trajectory-summary" aria-label="轨迹统计">
          <li>{model.turns.length || 1} TURNS</li>
          <li>{allAtoms.length} ATOMS</li>
          <li>{completed} COMPLETE</li>
          <li className={failures ? "has-failures" : ""}>{failures} FAILED</li>
        </ul>
        <div className="trajectory-legend" aria-label="图例：状态标记与时长色阶">
          <span className="trajectory-legend__group">
            <span className="trajectory-legend__group-label">状态</span>
            {STATUS_LEGEND.map(({ label, tone }) => (
              <i
                className={`trajectory-legend__dot status-${tone}`}
                key={label}
                title={label}
              />
            ))}
          </span>
          <span className="trajectory-legend__group">
            <span className="trajectory-legend__group-label">时长</span>
            {DURATION_LEGEND.map(({ heat, label }) => (
              <span
                className={`trajectory-legend__heat heat-${heat}`}
                key={heat}
                title={`时长 ${label}`}
              >
                {label}
              </span>
            ))}
          </span>
        </div>
      </header>
      <div className="trajectory-map" aria-label="执行泳道概览">
        <div className="trajectory-map__labels" aria-hidden="true">
          {trajectoryLanes.map(({ id, label }) => (
            <span className={`trajectory-map__label tone-${id}`} key={label}>
              {label}
            </span>
          ))}
        </div>
        <div className="trajectory-map__tracks" ref={tracksRef}>
          <div
            className="trajectory-map__track-content"
            style={{ minWidth: mapMinWidth }}
          >
            {cursorNode ? (
              <span
                aria-hidden="true"
                className="trajectory-map__cursor"
                style={{
                  left: `${
                    ((cursorIndex + 0.5) / Math.max(1, nodes.length)) * 100
                  }%`,
                }}
              >
                <span className="trajectory-map__cursor-label">
                  {cursorIndex + 1}/{nodes.length}
                </span>
              </span>
            ) : null}
            {trajectoryLanes.map(({ id, label, lane }) => (
              <i className={`trajectory-map__lane trajectory-map__lane--${id}`} key={label}>
                {mapSlots.map((slot) => {
                  if (slot.lane !== lane) {
                    return null;
                  }
                  const total = Math.max(1, nodes.length);
                  const position = getTrajectorySegmentPosition(
                    slot.start,
                    total,
                  );
                  const width =
                    ((slot.end - slot.start + 1) / total) * 100;
                  const isCursor =
                    cursorIndex >= slot.start && cursorIndex <= slot.end;
                  // The slot stands for a node range; selecting it picks the
                  // newest node in that range.
                  const target = nodes[slot.end];
                  if (!target) {
                    return null;
                  }
                  return (
                    <b
                      key={slot.key}
                      role="button"
                      tabIndex={0}
                      data-cursor={isCursor ? "true" : undefined}
                      aria-label={`选择第 ${slot.start + 1}-${slot.end + 1} 个原子（${slot.count} 个事件）`}
                      aria-pressed={isCursor}
                      className={cn(
                        `tone-bg-${slot.tone}`,
                        isCursor && "is-selected",
                        slot.status === "active" && "is-running",
                        slot.status === "failed" && "is-failed",
                        slot.count > 1 && "is-aggregate",
                      )}
                      onClick={() =>
                        onSelect(
                          (target.data.endEvent || target.data.startEvent).id,
                        )
                      }
                      onKeyDown={(keyEvent) => {
                        if (
                          keyEvent.key === "Enter" ||
                          keyEvent.key === " "
                        ) {
                          keyEvent.preventDefault();
                          onSelect(
                            (target.data.endEvent || target.data.startEvent).id,
                          );
                        }
                      }}
                      style={
                        {
                          "--segment-left": `${position.left}%`,
                          "--segment-width": `${width}%`,
                        } as CSSProperties
                      }
                    />
                  );
                })}
              </i>
            ))}
          </div>
        </div>
      </div>
      <div
        className="trajectory-list"
        ref={listRef}
      >
        {display.turns.map((turn) => {
          const isExpanded = expandedTurns.has(turn.turn);
          const loopRow = loopRowForTurn(turn);
          return (
            <section
              key={turn.turn}
              className="trajectory-turn"
              aria-label={`Turn ${turn.turn}`}
            >
              <header>
                <strong>TURN {turn.turn}</strong>
                <span>{turn.atoms.length} atoms</span>
              </header>
              <TrajectoryRow
                depth={0}
                expandable
                expanded={isExpanded}
                onActivate={() => onSelect(turn.event.id)}
                onToggle={() => toggleTurn(turn.turn)}
                row={loopRow}
                selected={false}
              />
              {isExpanded ? (
                <div className="trajectory-turn__atoms">
                  {turn.atoms.map((atom) => (
                    <TrajectoryRow
                      depth={1}
                      key={atom.id}
                      locating={atom.id === locatingAtomId}
                      onActivate={() => onSelect(atom.event.id, atom.atomId)}
                      onLocatePartner={onLocatePartner}
                      partnerSelected={
                        pairMarkerOwnerIds.has(atom.id) &&
                        atom.pairLink?.partnerId === selectedEventId
                      }
                      row={atom}
                      selected={atom.id === selectedTrajectoryAtomId}
                      showPairMarker={pairMarkerOwnerIds.has(atom.id)}
                    />
                  ))}
                </div>
              ) : null}
            </section>
          );
        })}
        {/* Oldest block last: the context atoms are the run's preamble. */}
        {display.context.length ? (
          <section className="trajectory-turn trajectory-context">
            <header>
              <strong>RUN CONTEXT</strong>
              <span>{display.context.length} atoms</span>
            </header>
            {display.context.map((atom) => (
              <TrajectoryRow
                depth={0}
                key={atom.id}
                locating={atom.id === locatingAtomId}
                onActivate={() => onSelect(atom.event.id, atom.atomId)}
                onLocatePartner={onLocatePartner}
                partnerSelected={
                  pairMarkerOwnerIds.has(atom.id) &&
                  atom.pairLink?.partnerId === selectedEventId
                }
                row={atom}
                selected={atom.id === selectedTrajectoryAtomId}
                showPairMarker={pairMarkerOwnerIds.has(atom.id)}
                showTurn={false}
              />
            ))}
          </section>
        ) : null}
      </div>
    </section>
  );
});

const ReplayFooter = memo(function ReplayFooter({
  events,
  cursor,
  live,
  liveRun,
  playing,
  speed,
  onSeek,
  onRestart,
  onTogglePlay,
  onSpeedChange,
  onExit,
  todos,
  agentFlowSummary,
  activeAgentSummary,
  subagentStatusByKey,
  onOpenAgentSession,
}: {
  events: TraceEvent[];
  cursor: number;
  live: boolean;
  /** Whether any run is executing, i.e. whether Live has somewhere to go. */
  liveRun: boolean;
  playing: boolean;
  speed: number;
  onSeek: (cursor: number) => void;
  onRestart: () => void;
  onTogglePlay: () => void;
  onSpeedChange: (speed: number) => void;
  onExit: () => void;
  /** The current todo list (null when the run has none) — drives the TODOS button. */
  todos: readonly TodoItem[] | null;
  /** Main-agent flow summary (fan-out / fan-in) — drives the Sub Agent tray popover. */
  agentFlowSummary: SessionAgentSummary | null;
  /** The currently open session summary — highlights the main card / active
   *  child card in the flow popover. */
  activeAgentSummary: SessionAgentSummary | null;
  /** Switch to the session behind the main card or a child card. */
  onOpenAgentSession: (sessionKey: string, eventId?: string) => void;
  /** Display status of each session, shared with the Agent view's status. */
  subagentStatusByKey?: ReadonlyMap<string, TraceRunStatus>;
}) {
  // The tray's expanded / collapsed state survives reloads and view switches —
  // the same way other console preferences persist, so the Agent button keeps
  // the state the reader left it in.
  const [agentTrayOpen, setAgentTrayOpen] = useState<boolean>(() =>
    readStorageBoolean(window.localStorage, storageKeys.agentTrayOpen, false),
  );
  useEffect(() => {
    writeStorageValue(window.localStorage, storageKeys.agentTrayOpen, agentTrayOpen);
  }, [agentTrayOpen]);
  const [trayPanel, setTrayPanel] = useState<"todos" | "subagent" | null>(null);
  const agentMenuRef = useRef<HTMLDivElement>(null);
  const move = (nextCursor: number) => {
    onSeek(Math.max(0, Math.min(events.length - 1, nextCursor)));
  };
  const progress =
    events.length > 1 ? (cursor / (events.length - 1)) * 100 : events.length ? 100 : 0;
  const hasTodos = (todos?.length ?? 0) > 0;
  const hasSubagents = (agentFlowSummary?.fanout.length ?? 0) > 0;
  const hasAgentData = hasTodos || hasSubagents;
  // The Agent button is the ONLY owner of the tray: it is the one control
  // that raises / lowers the tray, and lowering it drops the open panel with
  // it. Everything INSIDE the tray — picking the todos panel, picking the
  // sub-agent panel, opening a row, clicking away — only swaps or dismisses
  // the panel; the raised tray and the Agent button's highlight stay exactly
  // as the reader left them.
  const closeTrayPanel = () => setTrayPanel(null);
  // Click-away / Escape dismisses the open panel but keeps the tray raised:
  // the tray belongs to the Agent button, not to the panel.
  useEffect(() => {
    if (!trayPanel) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      // Switching between topology and trajectory must keep the tray (and its
      // open panel) exactly as the reader left it: the view switch is a view
      // change, not a dismissal.
      if (target?.closest(".canvas-view-switch")) {
        return;
      }
      if (!agentMenuRef.current?.contains(event.target as Node)) {
        closeTrayPanel();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeTrayPanel();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [trayPanel]);

  return (
    <footer className="timeline-footer grid min-w-0 grid-cols-[max-content_minmax(100px,1fr)] items-center gap-5 border-t border-[var(--line)] px-3 py-2">
      <div className="replay-controls flex min-w-0 items-center gap-1.5">
        <IconAction label="从头开始回放" variant="playback" size="playback-icon" side="top" onClick={onRestart} disabled={!events.length}>
          <RotateCcw />
        </IconAction>
        <IconAction
          label="上一个事件"
          variant="playback"
          size="playback-icon"
          disabled={!events.length || cursor <= 0}
          side="top"
          onClick={() => move(cursor - 1)}
        >
          <SkipBack />
        </IconAction>
        <IconAction
          label={playing ? "暂停回放" : "开始回放"}
          disabled={!events.length}
          variant="playback"
          size="playback-icon"
          aria-pressed={playing}
          side="top"
          onClick={onTogglePlay}
        >
          {playing ? <Pause /> : <Play />}
        </IconAction>
        <IconAction
          label="下一个事件"
          variant="playback"
          size="playback-icon"
          disabled={cursor >= events.length - 1}
          side="top"
          onClick={() => move(cursor + 1)}
        >
          <SkipForward />
        </IconAction>
        <Select
          value={String(speed)}
          onValueChange={(value) => onSpeedChange(Number(value))}
        >
          <SelectTrigger
            size="playback"
            className="speed-select"
            aria-label="回放速度"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent
            position="popper"
            align="start"
            className="speed-select__content"
          >
            <SelectGroup>
              {[0.5, 1, 2, 4].map((value) => (
                <SelectItem key={value} value={String(value)}>
                  {value}x
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="playback"
          size="playback"
          className={cn("live-button", live && "is-live")}
          aria-label={
            live
              ? "跟随实时事件"
              : liveRun
                ? "跳到正在执行的运行"
                : "回到最新运行"
          }
          title={
            live
              ? "正在跟随执行中的消息"
              : liveRun
                ? "跳转并跟随正在执行的消息"
                : "没有正在执行的消息，回到最新运行"
          }
          aria-pressed={live}
          onClick={onExit}
        >
          <Radio data-icon="inline-start" />
          Live
        </Button>
        {/* Compact Agent button beside Live: raises the TODOS + Sub Agent
            pills above the strip; each pill opens its own upward popover in
            place — the same interaction as AGENT RECORD's status-bar pills,
            never a view jump. The button itself is PERMANENT chrome: it
            always renders, breathes when the run carries agent data, and is
            click-locked when there is nothing to show. */}
        <div className="timeline-footer__agent-menu" ref={agentMenuRef}>
          {hasAgentData ? (
            <div
              aria-hidden={!agentTrayOpen}
              className={cn(
                "timeline-footer__agent-tray",
                agentTrayOpen && "is-open",
              )}
            >
              <div
                aria-label="Agent 功能"
                className="timeline-footer__fn-group"
                role="group"
              >
                {hasTodos ? (
                  <button
                    aria-expanded={trayPanel === "todos"}
                    className={cn(
                      "timeline-footer__fn-btn",
                      "is-todos",
                      "has-items",
                    )}
                    onClick={() =>
                      setTrayPanel((current) =>
                        current === "todos" ? null : "todos",
                      )
                    }
                    type="button"
                  >
                    <ListTodo />
                    <span>待办</span>
                    {todos ? (
                      <span className="timeline-footer__fn-badge">
                        {todos.filter((item) => item.status === "completed").length}/
                        {todos.length}
                      </span>
                    ) : null}
                  </button>
                ) : null}
                {hasSubagents ? (
                  <button
                    aria-expanded={trayPanel === "subagent"}
                    className={cn(
                      "timeline-footer__fn-btn",
                      "is-subagent",
                      "has-items",
                    )}
                    onClick={() =>
                      setTrayPanel((current) =>
                        current === "subagent" ? null : "subagent",
                      )
                    }
                    type="button"
                  >
                    <GitFork />
                    <span>SUB AGENTS</span>
                  </button>
                ) : null}
              </div>
              {/* Upward pull-up panels anchored above the pills. */}
              {trayPanel === "todos" && hasTodos && todos ? (
                <section
                  aria-label="当前任务清单"
                  className="agent-transcript__todos-popover"
                >
                  <TodoPopoverBody items={todos} />
                </section>
              ) : null}
              {trayPanel === "subagent" &&
              hasSubagents &&
              agentFlowSummary ? (
                <div
                  aria-label="Sub Agents"
                  className="agent-comm-menu timeline-footer__agent-popover"
                  role="dialog"
                >
                  <AgentFlowPopoverBody
                    active={activeAgentSummary}
                    onClose={closeTrayPanel}
                    onOpenSession={onOpenAgentSession}
                    statusBySessionKey={subagentStatusByKey}
                    summary={agentFlowSummary}
                  />
                </div>
              ) : null}
            </div>
          ) : null}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                aria-expanded={agentTrayOpen}
                aria-label="Agent"
                className={cn(
                  "timeline-footer__fn-btn",
                  "is-agent",
                  agentTrayOpen && "is-open",
                )}
                disabled={!hasAgentData}
                type="button"
                onClick={() => {
                  // The one and only close control for the tray: it lowers
                  // the raised pills and drops the open panel with them.
                  if (agentTrayOpen) {
                    setTrayPanel(null);
                    setAgentTrayOpen(false);
                    return;
                  }
                  setAgentTrayOpen(true);
                }}
              >
                <Bot />
                {/* The breathing dot is the "there is agent data" signal: it
                    only breathes while the tray carries something to open. */}
                {!agentTrayOpen && hasAgentData ? (
                  <span
                    aria-hidden="true"
                    className="timeline-footer__fn-dot"
                  />
                ) : null}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              {hasAgentData ? "Agent" : "Agent（暂无待办 / 子 Agent 数据）"}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
      <div className="timeline-footer__middle flex min-w-0 flex-1 items-center gap-3">
        <div className="timeline-footer__timeline-group flex min-w-0 flex-1 items-center gap-3">
          <label className="replay-timeline min-w-0 flex-1">
            <output>
              Event {events.length ? cursor + 1 : 0} / {events.length}
            </output>
            <input
              type="range"
              disabled={!events.length}
              min="0"
              max={Math.max(0, events.length - 1)}
              value={cursor}
              onChange={(event) => onSeek(Number(event.target.value))}
              aria-label="回放位置"
            />
            <i style={{ width: `${progress}%` }} />
          </label>
        </div>
      </div>
    </footer>
  );
});

/**
 * Flow Guide drawer. Memoized because the shell re-renders every second (the
 * live duration clock) and on every capture batch; without the memo the open
 * drawer re-rendered its whole catalog on each tick, which is what made it
 * feel laggy. Its props are stable: the open setter, a `useCallback` locator,
 * and a platform id.
 */
const AtomGuide = memo(function AtomGuide({
  open,
  onOpenChange,
  platformId,
  onLocate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  platformId: PlatformId;
  onLocate: (atomId: string) => void;
}) {
  const config = getAtomPlatformConfig(platformId);
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredAtoms = config.atoms.filter((atom) =>
    [
      atom.label,
      atom.key,
      atom.kind,
      atom.section,
      atom.layer,
      guideAtomCopy[atom.id]?.label,
      guideAtomCopy[atom.id]?.description,
    ]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase()
      .includes(normalizedQuery),
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className="atom-guide"
        // A full-viewport backdrop blur over a live-updating canvas has to be
        // re-blurred on every repaint; a deeper scrim instead reads the same,
        // keeps the drawer smooth, and still separates the drawer from the
        // console underneath.
        overlayClassName="atom-guide__overlay backdrop-blur-none"
      >
        <SheetHeader className="atom-guide__header">
          <span className="eyebrow">ATOMIC RUNTIME REFERENCE</span>
          <SheetTitle>Flow Guide</SheetTitle>
          <SheetDescription>
            {config.label} 原子语义、领域、路径、状态与观测规则。
          </SheetDescription>
        </SheetHeader>
        <Tabs defaultValue="overview" className="atom-guide__tabs">
          <TabsList variant="line" aria-label="指南分类">
            <TabsTrigger value="overview">概览</TabsTrigger>
            <TabsTrigger value="atoms">原子目录</TabsTrigger>
            <TabsTrigger value="observability">观测</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="atom-guide__content">
            <GuideSection
              title="如何阅读流程"
              description="从 Prompt 进入 Session，经 Agent、Capability 与 Memory 生成回复，最后写入 Quality 和 Telemetry。"
            >
              <ol className="atom-guide__steps atom-guide__steps--ordered">
                {guideReadSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <p className="atom-guide__note">
                当前平台包含 {config.atoms.length} 个固定原子和{" "}
                {config.edges.length} 条固定路径。Deep View 会额外显示内部执行原子。
              </p>
            </GuideSection>

            <GuideSection
              title="Runtime Domains"
              description="画布按稳定职责划分为六个领域，边界和标题颜色与运行时保持一致。"
            >
              <div className="atom-guide__domain-grid">
                {config.layers.map((layer) => (
                  <article
                    className={`atom-guide__domain atom-guide__domain--${layer.id}`}
                    key={layer.id}
                  >
                    <code>
                      {layer.index} · {layer.label.toUpperCase()}
                    </code>
                    <strong>{guideLayerCopy[layer.id]?.label}</strong>
                    <p>
                      {guideLayerCopy[layer.id]?.description ||
                        layer.description}
                    </p>
                  </article>
                ))}
              </div>
            </GuideSection>

            <GuideSection
              title="Atom Types"
              description="Kind 描述原子的职责类型；Level 决定默认视图是否展示。"
            >
              <div className="atom-guide__definition-list">
                {guideKindItems.map((item) => (
                  <div key={item.id}>
                    <code>{item.label}</code>
                    <span>{item.description}</span>
                  </div>
                ))}
              </div>
              <div className="atom-guide__levels">
                <p>
                  <strong>runtime</strong>
                  默认显示，表达主要执行路径。
                </p>
                <p>
                  <strong>deep</strong>
                  仅在 Deep View 显示，表达内部解析与执行细节。
                </p>
              </div>
            </GuideSection>

            <GuideSection
              title="路径颜色与线型"
              description="路径类型始终决定颜色和线型；运行状态仅叠加线宽、透明度与流光。"
            >
              <GuideLegend items={guideLineItems} type="route" />
            </GuideSection>

            <GuideSection
              title="运行状态颜色"
              description="原子左上角状态点表示当前事件位置下的最新生命周期状态。"
            >
              <GuideLegend items={guideStatusItems} type="status" />
            </GuideSection>

            <GuideSection
              title="History 状态图标"
              description={guideHistoryStatusDescription}
            >
              <GuideLegend items={guideHistoryStatusItems} type="history" />
            </GuideSection>

            <GuideSection
              title="状态与交互高亮"
              description="Active 和 Complete 保留路径类型色；Hover 和 Selected 使用主题高亮色。"
            >
              <GuideLegend items={guideHighlightItems} type="highlight" />
            </GuideSection>
          </TabsContent>

          <TabsContent value="atoms" className="atom-guide__content">
            <GuideSection
              title="Atom Catalog"
              description="固定原子按领域分组；选择条目可定位到拓扑中的对应原子。"
            >
              <InputGroup className="atom-guide__search">
                <InputGroupAddon align="inline-start">
                  <Search aria-hidden="true" />
                </InputGroupAddon>
                <InputGroupInput
                  aria-label="搜索原子"
                  onChange={(event) => setQuery(event.currentTarget.value)}
                  placeholder="搜索名称、Key、类型或职责"
                  type="search"
                  value={query}
                />
              </InputGroup>
              <p aria-live="polite" className="atom-guide__search-result">
                显示 {filteredAtoms.length} / {config.atoms.length} 个原子
              </p>
              {filteredAtoms.length === 0 ? (
                <output className="atom-guide__empty">
                  没有匹配“{query.trim()}”的原子
                </output>
              ) : (
                config.layers.map((layer) => {
                  const layerAtoms = filteredAtoms.filter(
                    (atom) => atom.layer === layer.id,
                  );
                  return layerAtoms.length ? (
                    <section
                      className={`atom-guide__atom-group atom-guide__atom-group--${layer.id}`}
                      key={layer.id}
                    >
                      <h3>
                        {layer.index} ·{" "}
                        {guideLayerCopy[layer.id]?.label || layer.label}
                      </h3>
                      {layerAtoms.map((atom) => (
                        <button
                          type="button"
                          key={atom.id}
                          className={`atom-guide__atom tone-${atom.tone}`}
                          onClick={() => {
                            onLocate(`harness-${atom.id}`);
                            onOpenChange(false);
                          }}
                        >
                          <span>
                            <strong>
                              {guideAtomCopy[atom.id]?.label || atom.label}
                            </strong>
                            <code>{atom.key}</code>
                          </span>
                          <p>
                            {guideAtomCopy[atom.id]?.description ||
                              atom.description}
                          </p>
                          <small>
                            <span>{atom.kind}</span>
                            <span>{atomLevel(atom.key)}</span>
                            <span>
                              {guideSectionCopy[atom.section] || atom.section}
                            </span>
                          </small>
                        </button>
                      ))}
                    </section>
                  ) : null;
                })
              )}
            </GuideSection>
          </TabsContent>

          <TabsContent value="observability" className="atom-guide__content">
            <GuideSection
              title="Replay & Observability"
              description="Replay、LOG 与 Inspector 从同一事件序列派生，不会修改源 Session。"
            >
              <ul className="atom-guide__steps atom-guide__steps--plain">
                {guideObservabilityItems.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </GuideSection>
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
});

function GuideSection({
  children,
  description,
  title,
}: {
  children: ReactNode;
  description: string;
  title: string;
}) {
  return (
    <section className="atom-guide__section">
      <header>
        <h3>{title}</h3>
        <p>{description}</p>
      </header>
      {children}
    </section>
  );
}

function GuideLegend({
  items,
  type,
}: {
  items: ReadonlyArray<{
    id: string;
    label: string;
    description: string;
    visual?: string;
  }>;
  type: "highlight" | "history" | "route" | "status";
}) {
  return (
    <div className="atom-guide__definition-list atom-guide__color-list">
      {items.map((item) => (
        <div key={item.id}>
          <span className={`atom-guide__sample atom-guide__sample--${type}`}>
            {type === "history" ? (
              <StatusIcon status={item.id} />
            ) : (
              <i data-guide-value={item.id} />
            )}
          </span>
          <span className="atom-guide__color-copy">
            <strong>
              {item.label}
              {item.visual ? ` · ${item.visual}` : ""}
            </strong>
            <small>{item.description}</small>
          </span>
        </div>
      ))}
    </div>
  );
}

function getInitialLocation() {
  const params = new URLSearchParams(window.location.search);
  // A Live reader follows the newest event: on reload the `?event=` stamped
  // by the last live tick must not pin them to that frozen event. A pinned
  // selection has no Live posture and keeps its exact URL event.
  const liveFollow =
    readStorageValue(window.localStorage, storageKeys.liveFollow, "") === "1";
  return {
    // `agent` names the dropdown filter (a configured agent id or "others").
    // `source` is the legacy deep-link parameter, still read so old shared
    // links keep working; new links are written with `agent` only.
    agent: params.get("agent") ?? params.get("source"),
    sessionId: params.get("session"),
    eventId: liveFollow ? null : params.get("event"),
  };
}

function getPlatformForSource(source: string | null | undefined) {
  return atomPlatformOptions.find((platform) => platform.source === source)?.id;
}

/**
 * Demo lifecycle as the console sees it: `off` when this build never asks for
 * sample data, `loading` while the request is in flight, and the loader's own
 * `ready` / `empty` / `error` / `canceled` outcome afterwards.
 */
type DemoDatasetState =
  | { status: "off" | "loading"; events: TraceEvent[] }
  | DemoLoadResult;

export default function App() {
  // A hidden tab must not keep the SSE stream, the duration clock, or the
  // health poll running. Suspension only starts after a long hidden period;
  // becoming visible again re-runs the affected effects, which reconnect the
  // stream from the last event we hold and reset the clock.
  const pageVisibility = usePageVisibility();
  const pageSuspended = pageVisibility.suspended;
  /*
   * Where the data comes from. The local service answers same-origin; a
   * deployed console (Vercel, GitHub Pages) names the service on the reader's
   * machine instead — `?api=` wins and persists, then the stored override,
   * then the same-origin/local-service heuristic. Resolved once per mount:
   * mid-session changes would strand the open stream on the old base.
   */
  const apiBase = useMemo(() => {
    const resolution = resolveApiBase({
      search: window.location.search,
      origin: window.location.origin,
      stored: readStorageValue(window.localStorage, storageKeys.apiBase, ""),
    });
    // `?api=` is the user naming the service for this browser, not just this
    // page view: keep it, including the explicit same-origin reset (`?api=`).
    if (resolution.source === "param") {
      writeStorageValue(window.localStorage, storageKeys.apiBase, resolution.base);
    }
    return resolution.base;
  }, []);
  /*
   * The sample run is a local resource file (`data/demo-events.json`), read by
   * the service and fetched here — the bundle no longer carries synthetic
   * events. Two gates decide whether it loads at all:
   *
   *  - dev/test builds: automatic when there are no captured events (the classic
   *    Demo). Production builds keep their honest empty state unless the reader
   *    explicitly opts in with `?demo=1` — the sample is an opt-in preview on a
   *    deployment, never a silent fallback to captured data.
   */
  const buildDemo = shouldShowDemo(0, import.meta.env);
  const demoOptIn = useMemo(
    () => isDemoPreviewEnabled(window.location.search),
    [],
  );
  const demoAllowed = buildDemo || demoOptIn;
  const [demoDataset, setDemoDataset] = useState<DemoDatasetState>(() => ({
    status: demoAllowed ? "loading" : "off",
    events: [],
  }));
  useEffect(() => {
    if (!demoAllowed) {
      return undefined;
    }
    const controller = new AbortController();
    setDemoDataset({ status: "loading", events: [] });
    void loadDemoEvents({
      // The service on the configured base first; the static copy next to the
      // page itself (base-relative, so a `/console/` mount finds its own copy)
      // is the fallback for a deployment whose service will not answer.
      endpoints: [
        joinApi(apiBase, "/api/demo-events"),
        staticDemoDatasetEndpoint(),
      ],
      signal: controller.signal,
      timeoutMs: appTimings.demoFetchTimeoutMs,
    }).then((result) => {
      // Unmounting aborts the request; that is not a state to render.
      if (controller.signal.aborted) {
        return;
      }
      setDemoDataset(result);
    });
    return () => controller.abort();
  }, [apiBase, demoAllowed]);
  const [initialLocation, setInitialLocation] = useState<ReturnType<typeof getInitialLocation> | null>(
    getInitialLocation,
  );
  const [liveEvents, setLiveEvents] = useState<TraceEvent[]>([]);
  /**
   * Mirror of {@link liveEvents} for the stream effect. The effect must not
   * re-subscribe when the event list changes (it would tear down the
   * connection on every batch), so the snapshot handler reads the list it has
   * to compare against through this ref instead of through a stale closure.
   */
  const liveEventsRef = useRef<TraceEvent[]>([]);
  liveEventsRef.current = liveEvents;
  /**
   * Whether the stream has ever connected, mirrored for the stream effect:
   * the remote-service hint must fire only when a deployed page never managed
   * to connect, not on every transient drop of an established stream.
   */
  const everConnectedRef = useRef(false);
  // The same hint is announced once per page load, not once per retry.
  const remoteConnectHintedRef = useRef(false);
  // Working directory → git presentation (repo name + branch), resolved by the
  // server from the closest `.git` and delivered with the snapshot plus one
  // `git` message per newly seen directory.
  const [gitInfo, setGitInfo] = useState<
    Record<string, { repo: string; branch: string } | null>
  >({});
  const [eventsLoaded, setEventsLoaded] = useState(false);
  // The server only ships the requested time window, so an older run may
  // exist outside it. `truncated` is what keeps "load earlier" actionable:
  // the list itself no longer contains the sessions that would prove it.
  const [historyTruncated, setHistoryTruncated] = useState(false);
  // Every event the service holds, not just the ones inside the current
  // window. The demo gate must not treat a narrow window as "no captured
  // events" and replace a real history with the sample.
  const [capturedEventCount, setCapturedEventCount] = useState(0);
  const [importedEvents, setImportedEvents] = useState<TraceEvent[]>([]);
  // Transient action feedback (import, clear, reload). Replaces the blocking
  // `window.alert` calls, which could not be styled, dismissed or ignored.
  const [notices, setNotices] = useState<Notice[]>([]);
  const noticeSeqRef = useRef(0);
  const dismissNotice = useCallback((id: number) => {
    setNotices((current) => current.filter((notice) => notice.id !== id));
  }, []);
  const pushNotice = useCallback(
    (tone: NoticeTone, message: string, detail?: string) => {
      noticeSeqRef.current += 1;
      const notice = { detail, id: noticeSeqRef.current, message, tone };
      // Three at a time is enough to explain what happened without stacking a
      // wall of toasts over the console.
      setNotices((current) => [...current.slice(-2), notice]);
    },
    [],
  );
  /*
   * Interaction fast path (AskUserQuestion / ExitPlanMode). The host hook that
   * asked the question is blocked for at most 4.5 s, so every click is applied
   * optimistically and rolled back when the service rejects it. The service
   * does not replay interactions on a reconnect: an open request is only
   * meaningful inside that window, and the run log is the durable record.
   */
  const [interactions, dispatchInteraction] = useReducer(
    interactionReducer,
    initialInteractionState,
  );
  const interactionsRef = useRef(interactions);
  interactionsRef.current = interactions;
  // The stream effect registers once per connection; reading these through
  // refs keeps an interaction frame from re-subscribing the whole stream.
  const activeSessionRef = useRef<{ id: string; source: string } | null>(null);
  const followingLiveRef = useRef(false);
  // The Flow atom inspector keeps one draft per question of the matched
  // request. AskUserQuestion can carry several descriptors, all answered with
  // a single submit; drafts survive tab switches and reset with the question.
  const [questionAnswerDrafts, setQuestionAnswerDrafts] = useState<
    Record<string, string>
  >({});
  const reportInteractionResult = useCallback(
    (result: InteractionSendResult) => {
      if (result.ok || result.blocked) {
        return;
      }
      pushNotice("error", "交互提交失败", result.error);
    },
    [pushNotice],
  );
  const handleInteractionAnswers = useCallback(
    (requestId: string, answers: Record<string, string>) => {
      const draft = interactionsRef.current.requests[requestId];
      if (!draft) {
        return;
      }
      void answerInteractionQuestions(
        draft,
        answers,
        dispatchInteraction,
        { apiBase },
      ).then(reportInteractionResult);
    },
    [apiBase, reportInteractionResult],
  );
  const handleInteractionCancel = useCallback(
    (requestId: string) => {
      const draft = interactionsRef.current.requests[requestId];
      if (!draft) {
        return;
      }
      void cancelInteraction(draft, dispatchInteraction, { apiBase }).then(
        reportInteractionResult,
      );
    },
    [apiBase, reportInteractionResult],
  );
  // The inspector's one-click answer: text + submit are sent as one chain
  // against the snapshot matched to the atom's question, never against a
  // possibly stale React render of the floating panel.
  const handleQuestionAnswer = useCallback(
    (matched: MatchedQuestionInteraction, answers: Record<string, string>) => {
      void answerInteractionQuestions(
        matched.draft,
        answers,
        dispatchInteraction,
        { apiBase },
      ).then((result) => {
        reportInteractionResult(result);
        if (result.ok) {
          setQuestionAnswerDrafts({});
        } else if (result.blocked) {
          // A guard rejected the click (busy, closed, answered elsewhere).
          // Keep what was typed and say why — silently dropping the draft
          // makes a failed answer look like it was sent.
          pushNotice("error", "回答未发送", result.error || "该提问已不可作答");
        }
      });
    },
    [apiBase, pushNotice, reportInteractionResult],
  );
  const [connected, setConnected] = useState(false);
  /**
   * Whether the stream has ever reported `ready`. Until it has, "not
   * connected" means "still connecting" — the very first load used to paint
   * the header as `offline`, which reads as a failure while the snapshot is
   * still on its way.
   */
  const [everConnected, setEverConnected] = useState(false);
  // Capture time of the newest event the stream has delivered. Drives the
  // "are we already up to date?" indicator in RUN HISTORY.
  const [lastEventAt, setLastEventAt] = useState(0);
  // Bumped after an in-place service restart to re-subscribe the SSE stream.
  const [streamEpoch, setStreamEpoch] = useState(0);
  // A manual "load latest" drops the resume cursor and re-subscribes the
  // stream, so the server answers with a fresh full snapshot instead of a
  // tail replay. It is the escape hatch for a client whose loaded history
  // went stale — e.g. a historical session resumed execution but its new
  // events never arrived over a broken stream. The flag only spans the
  // re-subscribe: the snapshot handlers clear it once fresh data landed.
  const [reloadingEvents, setReloadingEvents] = useState(false);
  // Mirrors `reloadingEvents` for the stream effect, which must not
  // re-subscribe just because a reload started.
  const reloadingRef = useRef(false);
  // Set together with the reload above and consumed once by the stream
  // effect: a trace message landing between the click and the re-subscribe
  // would otherwise re-fill the resume cursor and silently downgrade the
  // full-snapshot reload into a tail replay.
  const forceSnapshotRef = useRef(false);
  // Last event the live stream delivered. A reconnect names it so the server
  // replays only the missed tail instead of re-sending the whole history.
  const resumeCursorRef = useRef("");
  // Identity of the history on screen, as reported by the stream (`ready` /
  // `reset`). A forced snapshot names it so a restart with unchanged data is
  // answered by `reset-same` instead of megabytes of JSON.
  const snapshotKeyRef = useRef("");
  const [service, setService] = useState<ServiceHealth | null>(null);
  const [serviceError, setServiceError] = useState("");
  const [restarting, setRestarting] = useState(false);
  // The restart confirmation is a styled modal (the in-app dialog), never a
  // native alert / confirm: the console's dismissals are all in-app chrome.
  const [restartConfirmOpen, setRestartConfirmOpen] = useState(false);
  // The LOG search box owns its text inside AtomicLog: a keystroke must not
  // re-render the whole studio. Flows that need an empty box (selection jumps,
  // history search) bump this token instead of holding the string here.
  const [logQueryResetToken, setLogQueryResetToken] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [activeSessionKey, setActiveSessionKey] = useState("");
  const [activePromptRunKey, setActivePromptRunKey] = useState("");
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [selectedAtomId, setSelectedAtomId] =
    useState<AtomSelection>(undefined);
  /**
   * The message list's agent focus: one field, one write per switch. Only the
   * *preference* (`ASTROX_SUBAGENT_VIEW`) is persisted; focus itself resets
   * when the session changes. No second selection state or second view.
   */
  const [messageAgentFocus, setMessageAgentFocus] =
    useState<MessageAgentFocus>({ kind: "main" });
  const [subagentView, setSubagentView] = useState(() =>
    resolveSubagentViewPreference(window.localStorage),
  );
  // AGENT RECORD's Agent / Preview / Code reading. A browser preference:
  // it persists across reloads so the payload view reopens the way it was left,
  // and an invalid stored value falls back to the default without a legacy key
  // to migrate.
  const [payloadViewMode, setPayloadViewMode] = useState<PayloadViewMode>(
    () => resolvePayloadViewMode(window.localStorage),
  );
  // AGENT RECORD's left event rail fold lives in the top toolbar (the header),
  // not as a standalone strip below it. Persisted like the other reading prefs.
  const [payloadRailCollapsed, setPayloadRailCollapsed] = useState(() =>
    resolveAgentRailCollapsed(window.localStorage),
  );
  // The right-hand split pane's collapsed flag also lives in the top header
  // (its toggle sits on the header's right): collapsed means zero width below.
  const [agentSplitCollapsed, setAgentSplitCollapsed] = useState(() =>
    resolveAgentSplitCollapsed(window.localStorage),
  );
  const setAgentSplitCollapsedPersisted = useCallback((collapsed: boolean) => {
    setAgentSplitCollapsed(collapsed);
    writeStorageValue(
      window.localStorage,
      storageKeys.agentSplitCollapsed,
      collapsed,
    );
  }, []);
  const toggleAgentSplit = useCallback(() => {
    setAgentSplitCollapsedPersisted(!agentSplitCollapsed);
  }, [agentSplitCollapsed, setAgentSplitCollapsedPersisted]);
  // The right-hand workbench's functions (待办 / SUB AGENTS / JSON) open from
  // the top header, leaving the Tab bar to tabs plus the "+" launcher.
  const [headerFunctionAnchor, setHeaderFunctionAnchor] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [pendingFunctionTab, setPendingFunctionTab] = useState<{
    id: string;
    seq: number;
  } | null>(null);
  const functionTabSeqRef = useRef(0);
  useEffect(() => {
    if (!headerFunctionAnchor) {
      return undefined;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        !target?.closest(
          ".payload-surface__agent-menu.is-header, .payload-surface__header-functions",
        )
      ) {
        setHeaderFunctionAnchor(null);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setHeaderFunctionAnchor(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [headerFunctionAnchor]);
  const togglePayloadRail = useCallback(() => {
    setPayloadRailCollapsed((current) => {
      const next = !current;
      writeStorageValue(
        window.localStorage,
        storageKeys.payloadRailCollapsed,
        next,
      );
      return next;
    });
  }, []);
  // The canvas view and the runtime-atom filter are user preferences, not
  // session state: both survive a reload through localStorage so the studio
  // reopens the way it was left.
  const [activeView, setActiveView] = useState<ActiveView>(() => {
    const stored = readStorageValue(
      window.localStorage,
      storageKeys.activeView,
      appDefaults.activeView,
    );
    // The mapping rules editor now lives on its own page (`/mapping/`).
    // A stale stored `mapping` would reopen this console into a cramped
    // side-column view the reader cannot use, so fall back to the default.
    if (!isActiveView(stored) || stored === "mapping") {
      return appDefaults.activeView;
    }
    return stored;
  });
  // AGENT RECORD reads like a page, not a canvas: the EVENTS column and the
  // playback bar are graph-view chrome, and keeping them would squeeze a tool
  // result into 700px. Both step aside while this view is on screen.
  const payloadView = activeView === "payload";
  // Atomic mapping rules are a global page: they take over the workspace like
  // the payload view, but do not depend on an open session.
  const mappingView = activeView === "mapping";
  const mappingNotice = useCallback(
    (message: string, tone: "info" | "error" = "info") => {
      pushNotice(tone, "原子化规则", message);
    },
    [pushNotice],
  );
  // The trajectory view builds its turn model from every event and atom. That
  // is real work for a long run, so the view is mounted on first use instead
  // of on every session selection while the topology is what is on screen.
  const [trajectoryMounted, setTrajectoryMounted] = useState(
    activeView === "trajectory",
  );
  const [deepView, setDeepView] = useState<boolean>(() =>
    readStorageBoolean(
      window.localStorage,
      storageKeys.deepView,
      appDefaults.deepView,
    ),
  );
  // The performance HUD is a diagnostic tool, off by default: the Settings →
  // 性能 toggle arms it. A reader who opted in with the retired `?perf=1`
  // parameter still has the legacy flag honoured once; the first write
  // removes it, after which the settings key is the only source of truth.
  const [perfHud, setPerfHud] = useState<boolean>(() =>
    resolvePerfHudInitial(window.localStorage),
  );
  // Task-completion chime: a switch in Settings → 通知, on by default so the
  // notification works without hunting for a switch. One preference drives
  // both the persisted value and the terminal-transition effect below. The
  // style picks the timbre; the status contour rule holds in every style.
  // Retention of captured runs. The preference is the reader's; the service
  // does the deleting, and only after the settings panel showed a preview.
  const [retention, setRetention] = useState<RetentionPreference>(() =>
    resolveRetentionPreference(window.localStorage),
  );
  const [taskCompletionChime, setTaskCompletionChime] = useState<boolean>(() =>
    readStorageBoolean(
      window.localStorage,
      storageKeys.taskCompletionChime,
      appDefaults.taskCompletionChime,
    ),
  );
  const [chimeStyle, setChimeStyle] = useState<ChimeStyleId>(() => {
    const stored = readStorageValue(
      window.localStorage,
      storageKeys.chimeStyle,
      appDefaults.chimeStyle,
    );
    return isChimeStyleId(stored) ? stored : appDefaults.chimeStyle;
  });
  const [guideOpen, setGuideOpen] = useState<boolean>(appDefaults.guideOpen);
  const [historySearchOpen, setHistorySearchOpen] = useState(false);
  // The dialog chunk is requested on idle; the component is mounted the first
  // time the dialog is opened, so its state survives close/reopen afterwards.
  const [historySearchMounted, setHistorySearchMounted] = useState(false);
  const [menuOpen, setMenuOpen] = useState<boolean>(appDefaults.menuOpen);
  // Mobile-only: the header nav collapses into a disclosure below the same
  // breakpoint the stylesheet uses, so this state is meaningless on desktop.
  const [navMenuOpen, setNavMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(
    () =>
      readStorageBoolean(
        window.localStorage,
        storageKeys.historyOpen,
        window.innerWidth >= appDefaults.historyOpenMinWidth,
      ),
  );
  const [consoleOpen, setConsoleOpen] = useState(
    () =>
      readStorageBoolean(
        window.localStorage,
        storageKeys.consoleOpen,
        window.innerWidth >= appDefaults.consoleOpenMinWidth,
      ),
  );
  // The default agent is the first dropdown option unless a deep link or a
  // stored preference names an agent that is still offered.
  const [platformId, setPlatformId] = useState<PlatformId>(() => {
    const fromUrl = getPlatformForSource(initialLocation?.agent);
    if (fromUrl) {
      return fromUrl;
    }
    const stored = readStorageValue(
      window.localStorage,
      storageKeys.platform,
      appDefaults.platform,
      legacyStorageKeys.platform,
    );
    return agentOptions.some((option) => option.id === stored)
      ? (stored as PlatformId)
      : agentOptions[0].id;
  });
  // The agent dropdown drives which agent's runs load. A configured agent is a
  // PlatformId; OTHERS_AGENT_ID is the trailing catch-all. Picking a configured
  // agent also drives the topology platform; "Others" leaves it unchanged.
  // A deep link may name either: `agent=<id>` follows the dropdown, and the
  // stored topology platform stands in when "Others" carries no projection.
  const [agentId, setAgentId] = useState<PlatformId | typeof OTHERS_AGENT_ID>(
    () => {
      if (initialLocation?.agent === OTHERS_AGENT_ID) {
        return OTHERS_AGENT_ID;
      }
      const fromUrl = getPlatformForSource(initialLocation?.agent);
      return fromUrl ?? platformId;
    },
  );
  // Default history range: a settings preference, shared by RUN HISTORY's
  // visible window and the global search dialog's initial time range.
  const [historyRange, setHistoryRange] = useState<HistoryRangeId>(() => {
    const stored = readStorageValue(
      window.localStorage,
      storageKeys.historyRange,
      appDefaults.historyRange,
    );
    return isHistoryRangeId(stored) ? stored : appDefaults.historyRange;
  });
  const historyRangeHours = getHistoryRangeHours(historyRange);
  const historyRangeLabel = getHistoryRangeOption(historyRange).shortLabel;
  // The window widens on demand. Storing the *width* (not a boolean) keeps one
  // number driving the list and the "load earlier" affordance; switching the
  // range or the agent resets it to the preference.
  const [runHistoryHours, setRunHistoryHours] = useState(historyRangeHours);
  // Hours of the newest snapshot this page asked for. The stream reads it at
  // subscribe time; "load earlier" grows it and re-subscribes, so the service
  // only ever ships the range the list is about to render.
  const streamWindowHoursRef = useRef(historyRangeHours);
  // Live filter: RUN HISTORY narrowed to the messages that are executing right
  // now, drawn from the agent's whole history (no time window). Off by
  // default — the filter is allowed to match nothing, so arming it on load
  // would present an empty panel as the normal state.
  const [liveFilter, setLiveFilter] = useState(() =>
    readStorageBoolean(
      window.localStorage,
      storageKeys.runHistoryLiveView,
      appDefaults.liveView,
    ),
  );
  // Sync budget: the console stops consuming the event stream once it has been
  // syncing for this long. Eight hours by default — a console left open
  // overnight would otherwise keep appending every captured event and
  // re-deriving sessions from an ever-growing list. `off` disables the limit.
  const [maxSync, setMaxSync] = useState<MaxSyncId>(() => {
    const stored = readStorageValue(
      window.localStorage,
      storageKeys.maxSync,
      appDefaults.maxSync,
    );
    return isMaxSyncId(stored) ? stored : appDefaults.maxSync;
  });
  const maxSyncHours = getMaxSyncHours(maxSync);
  // When the current sync window began. Reset by every resume and by a service
  // restart, so the budget always describes the connection that is open now.
  const [syncStartedAt, setSyncStartedAt] = useState(() => Date.now());
  // The budget is spent: the stream is closed and no new event is accepted.
  // Distinct from `connected === false`, which merely says the socket dropped.
  const [syncStopped, setSyncStopped] = useState(false);
  const [theme, setTheme] = useState<Theme>(
    () =>
      readStorageValue(
        window.localStorage,
        storageKeys.theme,
        appDefaults.theme,
        legacyStorageKeys.theme,
      ) as Theme,
  );
  const [activeTransition, setActiveTransition] =
    useState<ActiveTransition | null>(null);
  const [replayMode, setReplayMode] = useState<boolean>(
    appDefaults.replayMode,
  );
  const [playing, setPlaying] = useState<boolean>(
    appDefaults.replayPlaying,
  );
  const [replayCursor, setReplayCursor] = useState<number>(
    appDefaults.replayCursor,
  );
  const [replaySpeed, setReplaySpeed] = useState<number>(
    appDefaults.replaySpeed,
  );
  const [locateRequest, setLocateRequest] = useState(0);
  const [trajectoryLocateRequest, setTrajectoryLocateRequest] = useState(0);
  // AGENT RECORD's own locate token: the global search, the inspector and the
  // record's rail all reveal an event through this one counter, exactly like
  // the topology and the trajectory own theirs.
  const [payloadLocateRequest, setPayloadLocateRequest] = useState(0);
  const [logLocateRequest, setLogLocateRequest] = useState(0);
  const [inspectorTab, setInspectorTab] = useState<string>(() =>
    readStorageValue(
      window.localStorage,
      storageKeys.inspectorTab,
      "overview",
    ),
  );
  // The floating card and the inspector share one layout. Until the reader
  // switches it by hand, the mode follows the run state (float while the
  // question is answerable, dock-full for a finished or captured one). A stored
  // value is the mark of a manual choice, so a derived default is deliberately
  // NOT written back — that keeps "follow the run" as the real default.
  const questionPanelModeManualRef = useRef(false);
  const [questionPanelMode, setQuestionPanelMode] =
    useState<QuestionPanelMode>(() => {
      const stored = readStorageValue(
        window.localStorage,
        storageKeys.questionPanelMode,
        "",
      );
      questionPanelModeManualRef.current = isQuestionPanelMode(stored);
      return normalizeQuestionPanelMode(stored);
    });
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const preserveAtomSelectionRef = useRef(false);
  const previousAtomRef = useRef("");
  const navMenuRef = useRef<HTMLDivElement | null>(null);
  const navToggleRef = useRef<HTMLButtonElement | null>(null);
  const menuControlRef = useRef<HTMLDivElement | null>(null);
  const menuToggleRef = useRef<HTMLButtonElement | null>(null);
  const headerNavCollapsed = useMediaQuery(
    `(max-width: ${appLayout.headerNavCollapseMaxWidth}px)`,
  );

  const closeNavMenu = useCallback((restoreFocus = false) => {
    setNavMenuOpen(false);
    if (restoreFocus) {
      navToggleRef.current?.focus();
    }
  }, []);

  const closeMenu = useCallback((restoreFocus = false) => {
    setMenuOpen(false);
    if (restoreFocus) {
      menuToggleRef.current?.focus();
    }
  }, []);

  // The brand menu needs the same dismissal rules as the collapsed nav menu:
  // toggle alone left it open across an app switch, a tab switch or a click
  // elsewhere on the page. Pointer, keyboard, focus and window blur all close
  // it; focus moving into a portalled popup is the one deliberate exception.
  useEffect(() => {
    if (!menuOpen) {
      return undefined;
    }
    const panel = menuControlRef.current;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target || panel?.contains(target)) {
        return;
      }
      closeMenu();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeMenu(true);
      }
    };
    const handleWindowBlur = () => {
      closeMenu();
    };
    const handleVisibilityChange = () => {
      if (document.hidden) {
        closeMenu();
      }
    };
    const handleFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (!next) {
        return;
      }
      if (panel?.contains(next)) {
        return;
      }
      if (
        next instanceof Element &&
        next.closest(
          '[role="listbox"], [role="menu"], [role="dialog"], [data-radix-popper-content-wrapper]',
        )
      ) {
        return;
      }
      closeMenu();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);
    panel?.addEventListener("focusout", handleFocusOut);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
      panel?.removeEventListener("focusout", handleFocusOut);
    };
  }, [closeMenu, menuOpen]);

  // A viewport that grows past the breakpoint restores the horizontal nav, so
  // the disclosure state must not survive the resize.
  useEffect(() => {
    if (!headerNavCollapsed) {
      setNavMenuOpen(false);
    }
  }, [headerNavCollapsed]);

  useEffect(() => {
    if (!navMenuOpen) {
      return undefined;
    }
    // Move focus into the panel so keyboard users land on the first control.
    navMenuRef.current
      ?.querySelector<HTMLElement>("button:not([disabled]), [role='combobox']")
      ?.focus();
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (
        !target ||
        navMenuRef.current?.contains(target) ||
        navToggleRef.current?.contains(target)
      ) {
        return;
      }
      closeNavMenu();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      closeNavMenu(true);
    };
    // A disclosure that only closes on a page click stays open while the
    // reader switches apps or tabs and comes back, framing the console with a
    // menu they forgot they opened. Losing the window's focus (or the tab)
    // closes it the way an OS menu does.
    const handleWindowBlur = () => {
      closeNavMenu();
    };
    const handleVisibilityChange = () => {
      if (document.hidden) {
        closeNavMenu();
      }
    };
    // Keyboard focus leaving the panel closes it too — but never while focus
    // moved into a portalled popup the panel opened (a Radix select's listbox
    // renders outside the panel, and closing on that would swallow the pick).
    const handleFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (!next) {
        return;
      }
      if (
        navMenuRef.current?.contains(next) ||
        navToggleRef.current?.contains(next)
      ) {
        return;
      }
      if (
        next instanceof Element &&
        next.closest(
          '[role="listbox"], [role="menu"], [role="dialog"], [data-radix-popper-content-wrapper]',
        )
      ) {
        return;
      }
      closeNavMenu();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);
    const panel = navMenuRef.current;
    panel?.addEventListener("focusout", handleFocusOut);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
      panel?.removeEventListener("focusout", handleFocusOut);
    };
  }, [closeNavMenu, navMenuOpen]);

  useEffect(() => {
    writeStorageValue(window.localStorage, storageKeys.inspectorTab, inspectorTab);
  }, [inspectorTab]);

  // Only an explicit layout switch is persisted. The state-driven default is
  // re-derived on every load, so a finished question never inherits a stale
  // "float" from a run that ended days ago.
  const changeQuestionPanelMode = useCallback((mode: QuestionPanelMode) => {
    questionPanelModeManualRef.current = true;
    setQuestionPanelMode(mode);
    writeStorageValue(window.localStorage, storageKeys.questionPanelMode, mode);
  }, []);

  useEffect(() => {
    writeStorageValue(window.localStorage, storageKeys.activeView, activeView);
  }, [activeView]);

  useEffect(() => {
    writeStorageValue(window.localStorage, storageKeys.deepView, deepView);
  }, [deepView]);

  useEffect(() => {
    // The legacy `?perf=1`-era flag (its stored `1` is what resolvePerfHudInitial
    // honoured at load) is dropped on the first write, so the settings key
    // becomes the only place the HUD state lives.
    writeStorageValue(
      window.localStorage,
      storageKeys.perfHud,
      perfHud,
      legacyStorageKeys.perfHud,
    );
  }, [perfHud]);

  useEffect(() => {
    writeStorageValue(
      window.localStorage,
      storageKeys.taskCompletionChime,
      taskCompletionChime,
    );
  }, [taskCompletionChime]);

  useEffect(() => {
    writeStorageValue(window.localStorage, storageKeys.chimeStyle, chimeStyle);
  }, [chimeStyle]);

  useEffect(() => {
    writeStorageValue(
      window.localStorage,
      storageKeys.retention,
      JSON.stringify(retention),
    );
  }, [retention]);

  // One prune per day, at most: enabling retention is the reader's decision,
  // but a console opened ten times before lunch must not sweep ten times.
  // The request is fire-and-forget — a service that is not up yet simply
  // leaves the old sessions for tomorrow — and a successful sweep is reported
  // through the same notice channel as the other destructive actions.
  // The settings panel previews through the service (the filesystem is its
  // side), and prunes through the same call the daily sweep uses.
  const handleRetentionPreview = useCallback(
    (days: number) => fetchRetentionPreview(apiBase, days),
    [apiBase],
  );
  const handleRetentionPrune = useCallback(
    async (days: number) => {
      const result = await pruneRetention(apiBase, days);
      if (result.removed > 0) {
        pushNotice(
          "success",
          `已清理 ${result.removed} 条超过 ${result.days} 天的历史消息`,
          `${(result.bytes / (1024 * 1024)).toFixed(1)} MB 已释放`,
        );
      }
      return result;
    },
    [apiBase, pushNotice],
  );
  const retentionPruneRef = useRef(false);
  useEffect(() => {
    if (!retention.enabled || retentionPruneRef.current) {
      return;
    }
    retentionPruneRef.current = true;
    let lastPrunedAt = 0;
    try {
      lastPrunedAt = Number(
        window.localStorage.getItem(RETENTION_LAST_PRUNE_KEY) ?? 0,
      );
    } catch {
      lastPrunedAt = 0;
    }
    if (
      Number.isFinite(lastPrunedAt) &&
      Date.now() - lastPrunedAt < RETENTION_PRUNE_INTERVAL_MS
    ) {
      return;
    }
    pruneRetention(apiBase, retention.days)
      .then((result) => {
        try {
          window.localStorage.setItem(
            RETENTION_LAST_PRUNE_KEY,
            String(Date.now()),
          );
        } catch {
          // Storage is optional; the in-memory guard still prevents a loop.
        }
        if (result.removed > 0) {
          pushNotice(
            "success",
            `已清理 ${result.removed} 条超过 ${result.days} 天的历史消息`,
            `${(result.bytes / (1024 * 1024)).toFixed(1)} MB 已释放`,
          );
        }
      })
      .catch((error: unknown) => {
        pushNotice(
          "error",
          "历史消息自动清理失败",
          error instanceof Error ? error.message : String(error),
        );
      });
  }, [apiBase, pushNotice, retention.days, retention.enabled]);

  // The HUD is pure DOM outside the React tree (the tool that measures must
  // never enter the render path); React only decides *whether* it exists.
  // The mount returns an idempotent teardown, so StrictMode's
  // mount/unmount/mount double-invocation is safe.
  useEffect(() => {
    if (!perfHud) {
      return;
    }
    const disconnect = mountPerfHud(getPerfSnapshot);
    return () => disconnect?.();
  }, [perfHud]);

  useEffect(() => {
    writeStorageValue(
      window.localStorage,
      storageKeys.historyRange,
      historyRange,
    );
  }, [historyRange]);

  // Changing the default range must be visible immediately: the existing
  // window may have been widened by hand, so it snaps back to the new default.
  // A larger default also needs data the current snapshot never asked for, so
  // the stream re-subscribes for that window instead of silently showing a
  // short list under a wide range label.
  useEffect(() => {
    setRunHistoryHours(historyRangeHours);
    if (historyRangeHours > streamWindowHoursRef.current) {
      streamWindowHoursRef.current = historyRangeHours;
      resumeCursorRef.current = "";
      snapshotKeyRef.current = "";
      forceSnapshotRef.current = true;
      reloadingRef.current = true;
      setReloadingEvents(true);
      setStreamEpoch((current) => current + 1);
    }
  }, [historyRangeHours]);

  useEffect(() => {
    // The retired key is dropped on the first write: its stored `true` meant
    // "show the agent's whole history", which is the opposite of the Live
    // view's filter, so it must not be migrated into the new preference.
    writeStorageValue(
      window.localStorage,
      storageKeys.runHistoryLiveView,
      liveFilter,
      retiredStorageKeys.runHistoryLiveFilter,
    );
  }, [liveFilter]);

  useEffect(() => {
    writeStorageValue(window.localStorage, storageKeys.maxSync, maxSync);
  }, [maxSync]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const resolved =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
      document.documentElement.dataset.theme = resolved;
      document.documentElement.classList.toggle("dark", resolved === "dark");
    };

    applyTheme();
    writeStorageValue(
      window.localStorage,
      storageKeys.theme,
      theme,
      legacyStorageKeys.theme,
    );
    media.addEventListener("change", applyTheme);
    return () => media.removeEventListener("change", applyTheme);
  }, [theme]);

  useEffect(() => {
    writeStorageValue(
      window.localStorage,
      storageKeys.platform,
      platformId,
      legacyStorageKeys.platform,
    );
    previousAtomRef.current = "";
    setActiveTransition(null);
    if (preserveAtomSelectionRef.current) {
      preserveAtomSelectionRef.current = false;
    } else {
      setSelectedAtomId(undefined);
    }
  }, [platformId]);

  useEffect(() => {
    writeStorageValue(
      window.localStorage,
      storageKeys.historyOpen,
      historyOpen,
    );
  }, [historyOpen]);

  useEffect(() => {
    writeStorageValue(
      window.localStorage,
      storageKeys.consoleOpen,
      consoleOpen,
    );
  }, [consoleOpen]);

  useEffect(() => {
    writeStorageValue(
      window.localStorage,
      storageKeys.payloadViewMode,
      payloadViewMode,
    );
  }, [payloadViewMode]);

  // Reload posture: an absent selection means Live (follow the newest event),
  // a pinned atom means locate that exact event again. Gate on initial
  // resolution so the first paint never overwrites the stored posture.
  useEffect(() => {
    if (!eventsLoaded || initialLocation !== null) {
      return;
    }
    writeStorageValue(
      window.localStorage,
      storageKeys.liveFollow,
      selectedAtomId === undefined && !replayMode ? "1" : "0",
    );
  }, [eventsLoaded, initialLocation, replayMode, selectedAtomId]);

  // First committed app frame: navigation start → here, exposed through
  // window.__astroPerf as the first-screen metric.
  useEffect(() => {
    markAppReady();
  }, []);

  // Search is the only feature behind a chunk. Pulling it during the first
  // idle window keeps the first paint free of it without ever making ⌘K wait
  // on a request; a browser without idle callbacks falls back to a timeout.
  useEffect(() => {
    let cancelled = false;
    const preload = () => {
      if (!cancelled) {
        void preloadHistorySearch();
      }
    };
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(preload, { timeout: 4000 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback(handle);
      };
    }
    const timer = window.setTimeout(preload, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (historySearchOpen) {
      setHistorySearchMounted(true);
    }
  }, [historySearchOpen]);

  useEffect(() => {
    // A suspended tab drops the stream instead of buffering it: the server
    // stops writing to a page nobody is reading. The reconnect on resume
    // names the last event we hold, so the refresh replays only what was
    // missed — a full snapshot is reserved for the first load and for a
    // cursor the server no longer recognises.
    if (pageSuspended) {
      return undefined;
    }
    // The sync budget is spent: keep the connection closed until the user
    // resumes. Re-subscribing here would silently undo the whole point of the
    // limit (a capped array that keeps growing).
    if (syncStopped) {
      return undefined;
    }
    // A manual reload demands the full snapshot regardless of any trace
    // message that slipped in between the click and this re-subscribe.
    const forceSnapshot = forceSnapshotRef.current;
    forceSnapshotRef.current = false;
    const resumeCursor = forceSnapshot
      ? ""
      : resumeCursorRef.current;
    // A forced snapshot names the history already on screen: when the service
    // was restarted but nothing was recorded in between, the server answers
    // `reset-same` and the page skips the transfer, the parse and the
    // re-projection entirely.
    const knownSnapshot = forceSnapshot ? snapshotKeyRef.current : "";
    const streamParams = new URLSearchParams();
    const windowHours = streamWindowHoursRef.current;
    if (windowHours > 0) {
      streamParams.set("hours", String(windowHours));
    }
    if (resumeCursor) {
      streamParams.set("since", resumeCursor);
    } else if (knownSnapshot) {
      streamParams.set("snapshot", knownSnapshot);
    }
    const streamQuery = streamParams.toString();
    const source = new EventSource(
      joinApi(apiBase, streamQuery ? `/api/stream?${streamQuery}` : "/api/stream"),
    );
    // A chunked snapshot arrives as a reset frame followed by ordinary `trace`
    // frames. Collecting it here and committing once at `ready` keeps the
    // array copy linear; appending each batch to state would be quadratic on a
    // large history.
    let snapshotEvents: TraceEvent[] | null = null;
    // Ids seen so far: an O(1) set keeps per-event dedup linear in total
    // events instead of rescanning the accumulated array on every message.
    const seenIds = new Set<string>();
    // Live capture arrives in bursts (streaming tool output, subagent
    // storms). Coalescing the queue into one state update per short window
    // re-derives sessions, runs, and flows once per batch instead of once
    // per event, which keeps interaction latency flat while recording.
    let pending: TraceEvent[] = [];
    let flushTimer: number | null = null;
    const flush = () => {
      flushTimer = null;
      const batch = pending;
      pending = [];
      if (!batch.length) {
        return;
      }
      const newest = batch.at(-1)?.capturedAt;
      if (newest) {
        setLastEventAt((current) => Math.max(current, Date.parse(newest) || 0));
      }
      // A burst must not block typing or scrolling: the derived sessions,
      // runs, and flows are recomputed in a transition, so React can keep
      // the current frame interactive and drop superseded batches.
      startTransition(() => setLiveEvents((current) => [...current, ...batch]));
    };
    source.addEventListener("ready", (message: MessageEvent<string>) => {
      const payload = JSON.parse(message.data) as {
        eventCount?: number;
        totalEventCount?: number;
        snapshot?: string;
        hours?: number;
        truncated?: boolean;
      };
      if (payload?.snapshot) {
        snapshotKeyRef.current = payload.snapshot;
      }
      if (typeof payload?.truncated === "boolean") {
        setHistoryTruncated(payload.truncated);
      }
      const capturedTotal = payload?.totalEventCount ?? payload?.eventCount;
      if (typeof capturedTotal === "number") {
        setCapturedEventCount(capturedTotal);
      }
      everConnectedRef.current = true;
      setConnected(true);
      setEverConnected(true);
      if (snapshotEvents) {
        const events = snapshotEvents;
        snapshotEvents = null;
        // Live broadcasts can interleave with the chunks; restore the same
        // chronological order the single-frame snapshot used to guarantee.
        // Timestamps come from the per-event cache instead of re-parsing in
        // every comparison.
        events.sort((left, right) => {
          const delta = getEventTimestamp(left) - getEventTimestamp(right);
          return delta || String(left.id).localeCompare(String(right.id));
        });
        resumeCursorRef.current = events.at(-1)?.id ?? resumeCursorRef.current;
        const newest = events.at(-1)?.capturedAt;
        if (newest) {
          setLastEventAt(Date.parse(newest) || 0);
        }
        startTransition(() => {
          setLiveEvents(events);
          setEventsLoaded(true);
          reloadingRef.current = false;
          setReloadingEvents(false);
        });
      } else {
        // `reset` / `reset-same` already marked the list ready; this covers a
        // resumed connection whose first frame was only a cursor replay.
        setEventsLoaded(true);
        reloadingRef.current = false;
        setReloadingEvents(false);
      }
    });
    // New working directories arrive with their git presentation before the
    // events that reference them, so run rows can name the repo and branch.
    source.addEventListener("git", (message: MessageEvent<string>) => {
      const payload = JSON.parse(message.data) as {
        cwd: string;
        repo: string;
        branch: string;
      };
      if (!payload?.cwd || !payload.repo) {
        return;
      }
      setGitInfo((current) => ({
        ...current,
        [payload.cwd]: { repo: payload.repo, branch: payload.branch },
      }));
    });
    source.addEventListener("trace", (message: MessageEvent<string>) => {
      const event = normalizeTraceEvent(JSON.parse(message.data));
      if (seenIds.has(event.id)) {
        return;
      }
      seenIds.add(event.id);
      resumeCursorRef.current = event.id;
      if (snapshotEvents) {
        // Part of the chunked snapshot: committed once at `ready`.
        snapshotEvents.push(event);
        return;
      }
      pending.push(event);
      flushTimer ??= window.setTimeout(flush, 120);
    });
    // The tail the server replayed for our cursor. It appends like live
    // events: everything older is already in `liveEvents`.
    source.addEventListener("resume", (message: MessageEvent<string>) => {
      const payload = JSON.parse(message.data) as {
        events: TraceEvent[];
        git?: Record<string, { repo: string; branch: string }>;
      };
      const events = payload.events.map(normalizeTraceEvent);
      const fresh = events.filter((event) => !seenIds.has(event.id));
      for (const event of fresh) {
        seenIds.add(event.id);
      }
      resumeCursorRef.current = events.at(-1)?.id ?? resumeCursorRef.current;
      const newest = events.at(-1)?.capturedAt;
      if (newest) {
        setLastEventAt((current) => Math.max(current, Date.parse(newest) || 0));
      }
      if (payload.git && Object.keys(payload.git).length) {
        setGitInfo((current) => ({ ...current, ...payload.git }));
      }
      // A reload can legitimately be answered by a tail replay (the server
      // kept our cursor); either way fresh data landed, so stop waiting —
      // inside the same transition as the append, so the reload-follow effect
      // never reads the summary of the stale list.
      startTransition(() => {
        if (fresh.length) {
          setLiveEvents((current) => [...current, ...fresh]);
        }
        reloadingRef.current = false;
        setReloadingEvents(false);
      });
    });
    // The server confirmed the history we already hold. Nothing to apply: the
    // sessions, the flows and the list are all still valid, so the reload ends
    // without touching a single event.
    source.addEventListener("reset-same", (message: MessageEvent<string>) => {
      dispatchInteraction({ type: "reset" });
      const payload = JSON.parse(message.data) as {
        eventCount?: number;
        totalEventCount?: number;
        snapshot?: string;
        truncated?: boolean;
      };
      if (payload?.snapshot) {
        snapshotKeyRef.current = payload.snapshot;
      }
      if (typeof payload?.truncated === "boolean") {
        setHistoryTruncated(payload.truncated);
      }
      const capturedTotal = payload?.totalEventCount ?? payload?.eventCount;
      if (typeof capturedTotal === "number") {
        setCapturedEventCount(capturedTotal);
      }
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      pending = [];
      startTransition(() => {
        setEventsLoaded(true);
        reloadingRef.current = false;
        setReloadingEvents(false);
      });
    });
    source.addEventListener("reset", (message: MessageEvent<string>) => {
      // A rebuilt stream has no interaction history; any card still mounted
      // belongs to the previous connection.
      dispatchInteraction({ type: "reset" });
      const payload = JSON.parse(message.data) as {
        events: TraceEvent[];
        git?: Record<string, { repo: string; branch: string }>;
        streaming?: boolean;
        truncated?: boolean;
        hours?: number;
        totalEventCount?: number;
      };
      if (typeof payload?.truncated === "boolean") {
        setHistoryTruncated(payload.truncated);
      }
      if (typeof payload?.totalEventCount === "number") {
        setCapturedEventCount(payload.totalEventCount);
      }
      if (payload.streaming) {
        // A chunked snapshot: the reset frame is metadata plus (normally) an
        // empty list, and the events follow as `trace` frames. Keep whatever
        // is on screen until `ready` commits the new list once.
        if (flushTimer !== null) {
          window.clearTimeout(flushTimer);
          flushTimer = null;
        }
        pending = [];
        snapshotEvents = payload.events.map(normalizeTraceEvent);
        for (const event of snapshotEvents) {
          seenIds.add(event.id);
        }
        setGitInfo(payload.git ?? {});
        return;
      }
      /*
       * A restart re-sends the whole history. When the snapshot describes the
       * events already on screen (the common case: nothing was recorded while
       * the service was down), re-applying it would re-normalize every event,
       * rebuild every session and re-render the console for an identical
       * result — measured at ~400 ms of script time on a 27k-event history.
       * The ids are compared first, before anything is normalized.
       */
      const current = liveEventsRef.current;
      const unchanged =
        current.length === payload.events.length &&
        isSameEventSequence(payload.events, current);
      const events = unchanged
        ? current
        : payload.events.map(normalizeTraceEvent);
      // The dedup set belongs to this connection: a resumed stream starts with
      // an empty one, so it is refilled either way.
      for (const event of events) {
        seenIds.add(event.id);
      }
      resumeCursorRef.current = events.at(-1)?.id ?? "";
      // A snapshot replaces queued increments; replaying them afterwards
      // would reorder the event stream.
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
      }
      pending = [];
      const newest = events.at(-1)?.capturedAt;
      setLastEventAt(newest ? Date.parse(newest) || 0 : 0);
      // First paint stays immediate: the snapshot render is a transition, so
      // the shell (header, panels, empty states) paints before the derived
      // topology/trajectory work for a large history lands.
      startTransition(() => {
        // Skipping the assignment is what makes the unchanged case free: the
        // session projection caches by event-array identity, so replacing the
        // array is exactly what would force a full rebuild.
        if (!unchanged) {
          setLiveEvents(events);
        }
        setGitInfo(payload.git ?? {});
        setEventsLoaded(true);
        reloadingRef.current = false;
        setReloadingEvents(false);
      });
    });
    // Interaction frames share the stream with traces. `open` carries one
    // request, `update` one event, `close` the single result. The service
    // never replays them, so a reconnect resets the set instead of pretending
    // an old request is still answerable.
    source.addEventListener("interaction.open", (message: MessageEvent<string>) => {
      const request = JSON.parse(message.data) as InteractionRequest;
      dispatchInteraction({ type: "open", request });
      // A question that just opened in the run the reader is watching is easy
      // to miss while the canvas is wide. Flash the question atom without
      // changing the selection: Live must keep following the executing run.
      if (
        shouldLocateInteractionRequest(
          request,
          activeSessionRef.current,
          followingLiveRef.current,
        )
      ) {
        setLocateRequest((current) => current + 1);
      }
    });
    source.addEventListener("interaction.update", (message: MessageEvent<string>) => {
      dispatchInteraction({
        type: "update",
        event: JSON.parse(message.data) as InteractionEvent,
      });
    });
    source.addEventListener("interaction.close", (message: MessageEvent<string>) => {
      dispatchInteraction({
        type: "close",
        result: JSON.parse(message.data) as InteractionResult,
      });
    });
    source.onerror = () => {
      setConnected(false);
      // A failed reconnect must not leave the manual-reload control spinning
      // forever; EventSource keeps retrying and the next snapshot lands
      // whenever the server answers.
      setReloadingEvents(false);
      // Only an explicit reload deserves a notice: the stream's own retry
      // loop recovers on its own, and announcing every retry would turn a
      // restarted service into a wall of toasts.
      if (reloadingRef.current) {
        reloadingRef.current = false;
        pushNotice("error", "重新加载失败，事件流会自动重试");
      }
      // A deployed console reaches across origins to reach the local service.
      // When that never connects, say why once — a silent offline chip reads
      // like "no agents are running" when the actual blocker is a refused
      // origin or a service that was never started.
      if (apiBase && !everConnectedRef.current && !remoteConnectHintedRef.current) {
        remoteConnectHintedRef.current = true;
        pushNotice(
          "error",
          "无法连接本地服务",
          `${apiBase || "同源"} — 确认服务已启动，并在服务端设置 ASTRO_CORS_ORIGINS 加入 ${window.location.origin}`,
        );
      }
    };
    source.onopen = () => {
      everConnectedRef.current = true;
      setConnected(true);
    };
    return () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
      }
      source.close();
      setConnected(false);
    };
  }, [apiBase, pageSuspended, streamEpoch, syncStopped]);

  const allEvents = useMemo(
    () =>
      importedEvents.length
        ? [
            ...new Map(
              [...importedEvents, ...liveEvents].map((event) => [
                event.id,
                event,
              ]),
            ).values(),
          ]
        : liveEvents,
    [liveEvents, importedEvents],
  );
  // Demo needs three things: no captured events (the sample never overwrites
  // real data), the build or the reader permitting it, and the dataset having
  // actually arrived. dev/test permits it automatically; a production build
  // permits it only through the explicit `?demo=1` preview opt-in. A failed
  // load leaves the console on the truthful empty state rather than pinning a
  // stale or synthetic run.
  const demoGateOpen = isDemoGateOpen(
    Math.max(allEvents.length, capturedEventCount),
    import.meta.env,
    demoOptIn,
  );
  const isDemo = demoDataset.status === "ready" && demoGateOpen;
  const visibleEvents = isDemo ? demoDataset.events : allEvents;
  /*
   * Sample data is a development convenience, never captured evidence. Only the
   * empty console needs the explanation — with real events on screen a missing
   * sample changes nothing — and it is one notice, not a repeated toast: the
   * load happens once per mount.
   */
  const demoError =
    demoDataset.status === "error" && demoGateOpen
      ? demoDataset.error
      : null;
  useEffect(() => {
    if (!demoError) {
      return;
    }
    pushNotice("info", "示例数据不可用", demoError);
  }, [demoError, pushNotice]);
  // The budget expiring is a silent switch-over in the header; say it out loud
  // once, together with the only two ways back: reload the page or restart the
  // service. Neither clicking the chip nor raising the cap reopens the stream —
  // the spent window stays spent until a fresh load starts a new one.
  const announcedSyncPauseRef = useRef(false);
  useEffect(() => {
    if (!syncStopped) {
      announcedSyncPauseRef.current = false;
      return;
    }
    if (announcedSyncPauseRef.current) {
      return;
    }
    announcedSyncPauseRef.current = true;
    pushNotice(
      "info",
      `已达最长同步时长（${getMaxSyncLabel(maxSync)}），已停止接收新事件`,
      "刷新页面或重启本地服务后重新开始同步；期间设置里的上限也不会重新打开事件流",
    );
  }, [maxSync, pushNotice, syncStopped]);

  // Session objects are rebuilt incrementally: a streaming batch only touches
  // the sessions it actually extended, so every other RUN HISTORY row keeps
  // its identity (and its cached Prompt runs) instead of re-rendering.
  const sessionProjection = useMemo(() => createSessionProjection(), []);
  const sessions = useMemo(
    () => sessionProjection(visibleEvents),
    [sessionProjection, visibleEvents],
  );
  const sessionsByKey = useMemo(
    () => new Map(sessions.map((session) => [session.key, session])),
    [sessions],
  );
  const promptRunsBySession = useMemo(
    () =>
      new Map(
        sessions.map((session) => [
          session.key,
          buildSessionPromptRuns(session),
        ]),
      ),
    [sessions],
  );
  // One child-session index for every presentation surface (RUN HISTORY
  // marker + parent jump, main/sub focus, topology, Agent view). Derivation
  // reads only `getSubagentAttribution` and is memoized on `sessions`, so a
  // per-second `now` tick never rebuilds it.
  const subagentRunIndex = useMemo(
    () => buildSubagentRunIndex(sessions, promptRunsBySession),
    [promptRunsBySession, sessions],
  );
  // One message-level projection for the toolbar switcher and every message
  // marker (RUN HISTORY / LOG / AGENT RECORD): role + name, triggering main
  // message, fan-out / fan-in groups and passed data. Memoized on sessions so
  // a streaming batch rebuilds it once and a clock tick never does.
  const subagentMessageGraph = useMemo(
    () =>
      buildSubagentMessageGraph(
        sessions,
        subagentRunIndex,
        promptRunsBySession,
      ),
    [promptRunsBySession, sessions, subagentRunIndex],
  );
  // Terminal-transition bookkeeping for the optional completion chime. Kept in
  // refs, not state: a streamed event batch must not re-render the studio just
  // to record that a run finished. The set is seeded once from the first real
  // snapshot, so history that was already terminal on load stays silent.
  const knownTerminalKeysRef = useRef<ReadonlySet<string>>(new Set());
  const chimeBaselineSeededRef = useRef(false);
  useEffect(() => {
    // Demo traces are synthetic and never live; they must never make a sound or
    // pollute the baseline that real runs are judged against.
    if (!eventsLoaded || isDemo || sessions.length === 0) {
      return;
    }
    const runs = sessions.map((session) => ({
      key: session.key,
      // The recorded status, not the display one: a live run that only *looks*
      // terminated because the freshness/timeout gate fired did not actually
      // finish, and must not chime.
      status: getRunHistoryDisplayStatus(
        session.status,
        promptRunsBySession.get(session.key) ?? [],
      ),
    }));
    const { newlyTerminal, nextKnown } = collectTerminalTransitions(
      runs,
      knownTerminalKeysRef.current,
      !chimeBaselineSeededRef.current,
    );
    knownTerminalKeysRef.current = nextKnown;
    chimeBaselineSeededRef.current = true;
    if (taskCompletionChime && newlyTerminal.length > 0) {
      // One chime per batch: the tone announces the most important outcome
      // (failed > terminated > complete), so a batch that also failed is not
      // announced with the success chime.
      playTaskCompletionChime(
        resolveChimeStatus(newlyTerminal.map((entry) => entry.status)),
        chimeStyle,
      );
    }
  }, [
    chimeStyle,
    eventsLoaded,
    isDemo,
    promptRunsBySession,
    sessions,
    taskCompletionChime,
  ]);
  const configuredSources = useMemo(
    () => new Set(atomPlatformOptions.map((platform) => platform.source)),
    [],
  );
  // RUN HISTORY is narrowed to the selected agent first; the time window and
  // the live pinning below are applied to that set. The agent is the outer
  // filter — the list is the selected agent's history, and a run of another
  // agent never enters it, whatever state that run is in.
  const filteredSessions = useMemo(
    () => filterSessionsByAgent(sessions, agentId, configuredSources),
    [agentId, configuredSources, sessions],
  );
  /**
   * Every session on the machine whose message is executing right now. Kept
   * apart from the list's own live set on purpose: this one answers "which
   * agent is running", which the agent picker needs in order to point at a
   * neighbour without pulling that neighbour's rows into this list.
   */
  const machineLiveKeys = useMemo(() => {
    if (isDemo) {
      return new Set<string>();
    }
    return collectLiveRunKeys(
      sessions,
      promptRunsBySession,
      now,
      appTimings.activeRunTimeoutMs,
    );
  }, [isDemo, now, promptRunsBySession, sessions]);
  /**
   * Executing messages *inside the selected agent*. One set drives four things
   * that must agree: the window exemption, the pin to the top of the list, the
   * Live filter, and the `N LIVE` chip — a row that is pinned but not counted
   * (or the reverse) reads as a bug.
   *
   * Scoped by the dropdown, not machine-wide. Counting or pinning a live run of
   * another agent put that row at the top of every agent's history, which is
   * how a ChatGPT view ended up showing the Claude message that was executing at
   * the time. The neighbour's run stays discoverable through
   * {@link scopeLiveRunIndex}'s `sources` — the picker marks those agents — so
   * nothing is lost by keeping this list honest.
   */
  const { keys: liveSessionKeys, sources: liveSources } = useMemo(
    () => scopeLiveRunIndex(sessions, machineLiveKeys, filteredSessions),
    [filteredSessions, machineLiveKeys, sessions],
  );
  /**
   * Picker entries with something executing right now: a configured agent by
   * its own id, an ad-hoc source under `Others`.
   */
  const liveAgentIds = useMemo(() => {
    const ids = new Set<string>();
    for (const source of liveSources) {
      ids.add(configuredSources.has(source) ? source : OTHERS_AGENT_ID);
    }
    return ids;
  }, [configuredSources, liveSources]);
  // Runs shown in RUN HISTORY.
  //
  // Two readings of the same history, one derivation:
  // - Live filter armed (`liveFilter`): the *executing* messages only, filtered
  //   out of the agent's whole history — the time window is dropped so a
  //   session resumed a minute ago (and started days ago) still qualifies, but
  //   finished messages are not part of the list. An empty result is a real
  //   answer: nothing is running.
  // - Otherwise: the visible time window (the configured default range,
  //   widened on demand) with the executing run pinned, because a resumed
  //   session is live *now* even though it started earlier.
  //
  // Both paths end in `pinLiveRunHistory` so the executing message is always
  // the first row, and both are derived at render time. Neither path may leave
  // `filteredSessions`: the agent scope is applied first, the time window is
  // measured inside it, and the result is the list.
  //
  // The pin orders live rows by the *start of the run's newest message*, not
  // its latest event: that key is stable for the whole execution of a message
  // (events keep arriving but the order never moves), so two concurrently
  // running messages no longer trade places batch after batch. The message
  // that started executing last sits on top; sending it a new message makes
  // it — not the other — take the top.
  const visibleSessions = useMemo(() => {
    const executionStart = (session: TraceSession) =>
      promptRunsBySession.get(session.key)?.at(-1)?.start ?? session.start;
    if (liveFilter && !isDemo) {
      return selectLiveRunHistory(
        filteredSessions,
        liveSessionKeys,
        executionStart,
      );
    }
    return pinLiveRunHistory(
      selectVisibleRunHistory(
        filteredSessions,
        now,
        runHistoryHours,
        liveSessionKeys,
      ),
      liveSessionKeys,
      executionStart,
    );
  }, [
    filteredSessions,
    isDemo,
    liveFilter,
    liveSessionKeys,
    now,
    runHistoryHours,
    promptRunsBySession,
  ]);
  // The Live filter reads the whole history, so there is no window to widen.
  // `historyTruncated` comes from the service: the snapshot only contains the
  // requested window, so an older session cannot prove that more exists.
  //
  // Empty-window rule: when the list has no rows at all the session-derived
  // check has nothing to compare against, so the button would never surface —
  // the reader is stuck at "0 runs" with no way to reach an older window.
  // Treat an empty window as loadable whenever the service still has room to
  // widen (below the cap): the click doubles the range and the next snapshot
  // answers with either more runs or the same empty state at the wider range.
  const canLoadMoreHistory =
    !(liveFilter && !isDemo) &&
    runHistoryHours < maxStreamWindowHours &&
    (historyTruncated ||
      canLoadMoreRunHistory(filteredSessions, now, runHistoryHours) ||
      filteredSessions.length === 0);
  // Recomputed only when the inputs change instead of on every parent render.
  const hasAdvancingRun = useMemo(
    () =>
      !isDemo &&
      sessions.some((session) => {
        const promptRuns = promptRunsBySession.get(session.key) ?? [];
        const parentState = getRunHistoryDisplayState(
          session,
          promptRuns,
          now,
          appTimings.activeRunTimeoutMs,
        );
        if (parentState.status === "active") {
          return true;
        }
        return promptRuns.some((promptRun) => {
          const promptState = getRunDisplayState(
            promptRun,
            now,
            appTimings.activeRunTimeoutMs,
          );
          return (
            promptState.status === "active" ||
            promptState.status === "waiting"
          );
        });
      }),
    [isDemo, now, promptRunsBySession, sessions],
  );
  useEffect(() => {
    // This is the console's clock: it advances every live duration. Nothing
    // on screen can change while the tab is suspended, so the interval stops
    // and a single `setNow` on resume catches every duration up at once.
    if (!hasAdvancingRun || pageSuspended) {
      return undefined;
    }

    setNow(Date.now());
    const timer = window.setInterval(
      () => setNow(Date.now()),
      appTimings.sessionDurationRefreshMs,
    );
    return () => window.clearInterval(timer);
  }, [hasAdvancingRun, pageSuspended]);

  useEffect(() => {
    const handleGlobalSearchShortcut = (event: KeyboardEvent) => {
      if (
        event.key.toLocaleLowerCase() !== "k" ||
        (!event.metaKey && !event.ctrlKey)
      ) {
        return;
      }
      event.preventDefault();
      setHistorySearchOpen((current) => !current);
    };
    window.addEventListener("keydown", handleGlobalSearchShortcut);
    return () =>
      window.removeEventListener("keydown", handleGlobalSearchShortcut);
  }, []);

  useEffect(() => {
    if (!eventsLoaded || !sessions.length) {
      return;
    }
    const requested = initialLocation;
    // The dropdown owns the fallback pool: arriving without a session — or
    // switching agents — opens the selected agent's newest run. The previous
    // version fell back to `sessions[0]`, the newest run on the machine, which
    // is how a ChatGPT view kept a Claude run on the canvas with no row beside
    // it. An agent with nothing recorded leaves the pool empty and the canvas
    // empty; borrowing another agent's run is exactly the leak this prevents.
    const fallbackPool = filteredSessions;
    // The fallback must land on a row the list actually shows. The list is
    // windowed by `start` before it is sorted by `end`, so a days-old thread
    // that just got a follow-up can top the `end` ordering yet be absent from
    // the panel. Resolve the fallback inside that same visible pool; the deep
    // link above still uses the full pool so a cross-scope `?session=` works.
    const fallbackVisiblePool = selectVisibleRunHistory(
      filteredSessions,
      Date.now(),
      runHistoryHours,
      liveSessionKeys,
    );
    // The session id wins over the agent scope: a shared link to a run of
    // another agent must still land on that run.
    const deepLinkedSession =
      fallbackPool.find(
        (session) =>
          session.id === requested?.sessionId &&
          (!requested?.agent ||
            requested.agent === OTHERS_AGENT_ID ||
            session.source === requested.agent),
      ) ??
      (requested?.sessionId
        ? sessions.find((session) => session.id === requested.sessionId)
        : undefined);
    const currentSession = sessions.find(
      (session) => session.key === activeSessionKey,
    );
    // A first paint (or a scope change after the open run vanished) uses the
    // same live-first fallback as the agent picker and the footer Live button:
    // an executing message outranks a newer finished one, so `N LIVE` does not
    // show a run the canvas never opened. An explicit deep link still wins.
    const nextSession =
      currentSession ||
      deepLinkedSession ||
      selectScopeFallbackRun(fallbackVisiblePool, liveSessionKeys, (session) =>
        promptRunsBySession.get(session.key)?.at(-1)?.start ?? session.start,
      );
    if (!nextSession) {
      setInitialLocation(null);
      return;
    }
    // A shared link that names a run of another agent drags the dropdown with
    // it: the opened run and the list it came from must stay in one scope,
    // otherwise the canvas shows a message no row in RUN HISTORY can point at.
    if (deepLinkedSession && nextSession.key === deepLinkedSession.key) {
      const linkedAgent = configuredSources.has(deepLinkedSession.source)
        ? (deepLinkedSession.source as PlatformId)
        : OTHERS_AGENT_ID;
      if (linkedAgent !== agentId) {
        setAgentId(linkedAgent);
        if (linkedAgent !== OTHERS_AGENT_ID) {
          setPlatformId(linkedAgent);
        }
        // Resolve again with the new scope so the atom projection below is
        // built for the agent the run actually belongs to.
        return;
      }
    }
    // A stored `subagent` preference opens a main session on its newest child
    // run; explicit deep links and session switches otherwise reset to main.
    const preferredChild =
      !currentSession && !deepLinkedSession && subagentView === "subagent"
        ? subagentRunIndex.byParent.get(nextSession.key)?.[0]
        : undefined;
    const openedSession = preferredChild
      ? sessionsByKey.get(preferredChild.sessionKey) ?? nextSession
      : nextSession;
    const promptRuns = promptRunsBySession.get(openedSession.key) ?? [];
    const linkedPromptRun = requested?.eventId
      ? promptRuns.find((run) =>
          run.events.some((event) => event.id === requested.eventId),
        )
      : undefined;
    const currentPromptRun = promptRuns.find(
      (run) => run.key === activePromptRunKey,
    );
    const nextPromptRun =
      linkedPromptRun || currentPromptRun || promptRuns.at(-1);

    if (openedSession.key !== activeSessionKey) {
      setActiveSessionKey(openedSession.key);
    }
    setMessageAgentFocus(focusForSession(openedSession.key, subagentRunIndex));
    if ((nextPromptRun?.key || "") !== activePromptRunKey) {
      setActivePromptRunKey(nextPromptRun?.key || "");
    }
    if (requested?.eventId) {
      const linkedEvent = nextPromptRun?.events.find(
        (event) => event.id === requested.eventId,
      );
      if (linkedEvent) {
        setSelectedEventId(linkedEvent.id);
        setSelectedAtomId(getAtomIdForEvent(linkedEvent, platformId));
      }
    }
    setInitialLocation(null);
  }, [
    activePromptRunKey,
    activeSessionKey,
    agentId,
    configuredSources,
    eventsLoaded,
    filteredSessions,
    initialLocation,
    liveSessionKeys,
    platformId,
    promptRunsBySession,
    runHistoryHours,
    sessions,
    sessionsByKey,
    subagentRunIndex,
    subagentView,
  ]);

  // The open run resolves inside the agent's scope: arriving without a
  // selection, or switching agents, must not keep another agent's run on the
  // canvas while its row is absent from the list beside it. An explicit deep
  // link still wins — a shared link may name a run of another agent on
  // purpose, and that one is written into `activeSessionKey` directly.
  const activeSession =
    sessions.find((session) => session.key === activeSessionKey) ||
    filteredSessions[0];
  // The main session behind the current focus, and its child runs. Both the
  // message-list toggle and the Agent view / topology read this one index.
  const focusedParentKey = activeSession
    ? getSubagentSessionParent(activeSession, subagentRunIndex) ??
      activeSession.key
    : "";
  const activeSubagentRuns = getSubagentRunsForParent(
    focusedParentKey,
    subagentRunIndex,
  );
  // Toolbar switcher + AGENT RECORD identity card read the same summary.
  const activeAgentSummary = activeSession
    ? sessionAgentSummary(activeSession.key, subagentMessageGraph)
    : null;
  // The Sub Agent flow popover (footer tray) always lists the main agent's
  // delegated children, even while a child session is the active focus.
  const activeFlowSummary =
    activeAgentSummary?.identity.role === "subagent" &&
    activeAgentSummary.identity.parentSessionKey
      ? sessionAgentSummary(
          activeAgentSummary.identity.parentSessionKey,
          subagentMessageGraph,
        )
      : activeAgentSummary;
  // Display status of every session, derived from the same RUN HISTORY helper
  // the message header and the run rows read. Passing it to the Sub Agents
  // panel guarantees a child's card / detail status and the status of the
  // messages you land on are literally the same state (including the live
  // freshness / timeout gate), never a second "运行中" derivation.
  const coarseNow = quantizeTimestamp(now, RUN_HISTORY_COARSE_REFRESH_MS);
  const subagentStatusByKey = useMemo(() => {
    const statuses = new Map<string, TraceRunStatus>();
    for (const session of sessions) {
      const runs = promptRunsBySession.get(session.key) ?? [];
      statuses.set(
        session.key,
        getRunHistoryDisplayState(
          session,
          runs,
          coarseNow,
          appTimings.activeRunTimeoutMs,
        ).status,
      );
    }
    return statuses;
  }, [sessions, promptRunsBySession, coarseNow, appTimings.activeRunTimeoutMs]);
  // Return-state of the active child agent (surface when reading subagent
  // messages: the header and the communication panel share one definition).
  const activeAgentState =
    activeAgentSummary?.identity.role === "subagent" && activeAgentSummary.link
      ? agentReturnState(
          activeAgentSummary.link,
          subagentStatusByKey.get(activeAgentSummary.identity.sessionKey),
        )
      : null;
  const agentScopeTargets = activeSession
    ? agentSwitchTargets(activeSession.key, subagentMessageGraph)
    : [];
  const activePromptRuns =
    promptRunsBySession.get(activeSession?.key || "") ?? [];
  const activePromptRun =
    activePromptRuns.find((run) => run.key === activePromptRunKey) ||
    activePromptRuns.at(-1);
  const latestPromptRun = activePromptRuns.at(-1);
  // While Live is armed the canvas must land on the newest *running* message,
  // not merely the newest message — a just-finished run is not a Live target.
  // Reviews the same display state the RUN HISTORY capsule reads, so the two
  // surfaces agree on what "running" means.
  const latestRunningPromptRun = activePromptRuns.findLast((run) =>
    isLiveRunStatus(
      getRunDisplayState(run, now, appTimings.activeRunTimeoutMs).status,
    ),
  );
  const activeEvents =
    activePromptRun?.events ?? activeSession?.events ?? EMPTY_EVENTS;
  // The Agent view is a pure projection of the same events the AGENT RECORD
  // chain uses. It is built once inside the single `payloadDocument` projection
  // (below), gated on the left column being open — not on the enlarged dialog —
  // so the docked panel and the dialog share one chain. The per-second `now`
  // tick stays out of that memo's deps, so a live run never rebuilds the steps.
  const activeDisplayState = activePromptRun
    ? getRunDisplayState(
        activePromptRun,
        now,
        appTimings.activeRunTimeoutMs,
      )
    : activeSession
      ? getRunHistoryDisplayState(
          activeSession,
          activePromptRuns,
          now,
          appTimings.activeRunTimeoutMs,
        )
      : undefined;
  // The Agent view's header clock: the displayed message's execution time
  // from the same display state the RUN HISTORY row reads (prompt-anchored,
  // timeout-capped), so the two surfaces can never disagree. The root's
  // secondly `now` tick advances it while the run is live; an ended message
  // keeps its recorded total.
  const payloadRunDurationMs = activeDisplayState?.duration ?? null;
  // Why the displayed message ended, for the header clock's hover card. The
  // recorded reason wins; a live run past its budget reports `timeout` through
  // the same helper the RUN HISTORY row uses, so the two surfaces agree.
  const overlayAgentTerminal = activePromptRun
    ? getRunHistoryTerminalInfo(
        activePromptRun,
        [activePromptRun],
        now,
        appTimings.activeRunTimeoutMs,
      )
    : activeSession
      ? getRunHistoryTerminalInfo(
          activeSession,
          activePromptRuns,
          now,
          appTimings.activeRunTimeoutMs,
        )
      : null;
  const payloadRunState = activeDisplayState
    ? {
        status: activeDisplayState.status,
        reason: overlayAgentTerminal?.reason ?? null,
        detail: overlayAgentTerminal?.detail ?? null,
      }
    : null;
  // Clicking any executing run opens Live: follow mode is allowed while the
  // ACTIVE run executes, not only for the newest session in the window.
  const promptExecuting = isPromptExecuting(
    activeDisplayState?.status,
    isDemo,
  );
  const followingSessionLive = isFollowingLive(
    selectedAtomId,
    replayMode,
    promptExecuting,
  );
  const followingLive = followingSessionLive;
  activeSessionRef.current = activeSession
    ? { id: activeSession.id, source: activeSession.source }
    : null;
  followingLiveRef.current = followingLive;
  const executingLive = promptExecuting && !replayMode;
  // Live rides the newest executed atom: the pulse and the Live button stay
  // active only while the selection has not fallen behind the newest event.
  const latestExecutionAtomId = getAtomIdForEvent(
    activeEvents.at(-1) || null,
    platformId,
  );
  const followingLatestExecutionAtom = isLiveFollowingLatest(
    selectedAtomId,
    latestExecutionAtomId,
  );
  // The Live marker benchmarks the message status: only an in-flight (START)
  // message counts, and only while it belongs to the newest executed node.
  const pendingEvent = useMemo(() => {
    for (let index = activeEvents.length - 1; index >= 0; index -= 1) {
      const event = activeEvents[index];
      if (getEventAction(event) === "START") {
        return event;
      }
    }
    return null;
  }, [activeEvents]);
  // One definition of "the studio is following the executing atom": the run is
  // executing and the selection has not been moved onto an older atom. The
  // canvas pulse, the animated edges, the log live marker and the Live button
  // all read this value, so the button can never claim a state the canvas is
  // not in. Whether a tool call is still pending only decides the log's
  // RUNNING row, not whether Live is on.
  const liveActive = executingLive && followingLatestExecutionAtom;

  useEffect(() => {
    if (!activeSession || initialLocation !== null) {
      return;
    }
    if (followingSessionLive && latestRunningPromptRun) {
      // An armed Live follows the newest running message: when a new message
      // arrives and starts executing, the canvas relocates onto its prompt.
      // Re-arming a already-running message keeps the same target.
      if (latestRunningPromptRun.key !== activePromptRunKey) {
        setActivePromptRunKey(latestRunningPromptRun.key);
      }
      setSelectedEventId(latestRunningPromptRun.events.at(-1)?.id || "");
      return;
    }
    if (followingSessionLive && activePromptRun) {
      // No message is executing: Live keeps the last selected one in view,
      // still advancing within that message. A newer, finished prompt is a
      // manual switch and must not steal the selection.
      if (activePromptRun.key !== activePromptRunKey) {
        setActivePromptRunKey(activePromptRun.key);
      }
      setSelectedEventId(activePromptRun.events.at(-1)?.id || "");
      return;
    }
    if (followingLive) {
      setSelectedEventId(activeEvents.at(-1)?.id || "");
      return;
    }
    if (selectedEventId === "") {
      return;
    }
    if (
      !selectedEventId ||
      !activeEvents.some((event) => event.id === selectedEventId)
    ) {
      setSelectedEventId(activeEvents.at(-1)?.id || "");
    }
  }, [
    activeEvents,
    activePromptRunKey,
    activeSession,
    followingLive,
    followingSessionLive,
    initialLocation,
    activePromptRun,
    latestRunningPromptRun,
    selectedEventId,
  ]);

  useEffect(() => {
    if (!activeEvents.length) {
      return;
    }
    setReplayCursor((current) =>
      replayMode
        ? Math.min(current, activeEvents.length - 1)
        : followingLive
          ? activeEvents.length - 1
          : Math.max(
              0,
              activeEvents.findIndex((event) => event.id === selectedEventId),
            ),
    );
  }, [activeEvents, followingLive, replayMode, selectedEventId]);

  useEffect(() => {
    // Replay is a timer-driven animation: it pauses with the tab and resumes
    // from the same cursor instead of racing through events unseen.
    if (!playing || !activeEvents.length || pageSuspended) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setReplayCursor((current) => {
        if (current >= activeEvents.length - 1) {
          setPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, appTimings.replayStepBaseMs / replaySpeed);
    return () => window.clearInterval(timer);
  }, [activeEvents.length, pageSuspended, playing, replaySpeed]);

  useEffect(() => {
    if (!replayMode || !activeEvents.length) {
      return;
    }
    setSelectedAtomId(undefined);
    setSelectedEventId(activeEvents[replayCursor]?.id || "");
  }, [activeEvents, replayCursor, replayMode]);

  useEffect(() => {
    if (initialLocation !== null) {
      return;
    }
    // `agent` is always written; session/event describe only an open run. On
    // an agent switch the selection is cleared first, so the stale deep link
    // is removed instead of surviving until a new run happens to be picked —
    // a `?session=` of another agent would drag the dropdown back on reload.
    const search = buildConsoleLocationSearch({
      search: window.location.search,
      agentId,
      sessionId: activeSession?.id,
      eventId: selectedEventId,
      eventIds: new Set(activeEvents.map((event) => event.id)),
    });
    if (search === window.location.search) {
      return;
    }
    window.history.replaceState(null, "", `${window.location.pathname}${search}`);
  }, [activeEvents, activeSession, agentId, initialLocation, selectedEventId]);

  const displayedEvents = replayMode
    ? activeEvents.slice(0, replayCursor + 1)
    : activeEvents;
  // Canvas projections read the *same* events the log and run list read. A
  // deferred value used to sit one batch behind under sustained streaming
  // (`AgentMessage` every ~800ms): the log showed the new message while the
  // flow nodes kept the previous snapshot — a stale `terminated` atom outlived
  // an agent that was still producing text. Every projection below is
  // identity-stable / resumable on the array reference, so the once-per-second
  // `now` tick reuses the cached result and only a genuinely appended slice
  // pays for a re-derive. That makes the real-time cost bounded without a
  // second, lagging copy of the event list.
  const canvasEvents = displayedEvents;
  const flow = useMemo(() => buildFlow(canvasEvents), [canvasEvents]);
  const harnessFlow = useMemo(
    () => buildHarnessFlow(canvasEvents, platformId),
    [canvasEvents, platformId],
  );
  // One long-lived fold: a streaming batch re-projects only the events
  // appended since the last one; a session switch, a replay jump or a
  // platform change rebuilds from scratch inside the closure.
  const atomicProject = useMemo(() => createAtomicProjection(), []);
  const atomicProjection = useMemo(
    () => atomicProject(canvasEvents, platformId),
    [atomicProject, canvasEvents, platformId],
  );
  const inspectionFlow = flow;
  // Both scans run on every root render — including the once-per-second `now`
  // tick while a run executes — so they stay memoized on their batch-stable
  // inputs: a silent executing run must not pay two full-run scans per tick.
  const selectedEvent = useMemo(
    () => displayedEvents.find((event) => event.id === selectedEventId) || null,
    [displayedEvents, selectedEventId],
  );
  const mappedAtomId = getAtomIdForEvent(selectedEvent, platformId);
  const currentAtomId = resolveSelectedAtomId(
    selectedAtomId,
    mappedAtomId,
  );
  const activeExecutionAtomId = liveActive
    ? latestExecutionAtomId
    : replayMode && playing
      ? currentAtomId
      : "";
  const locateAtomId = resolveLocateAtomId(
    selectedAtomId,
    activeExecutionAtomId,
    currentAtomId,
  );
  const locateAtomNode = harnessFlow.nodes.find(
    (node) => node.id === locateAtomId,
  );
  const hasManualAtomSelection =
    typeof selectedAtomId === "string" && selectedAtomId.length > 0;
  const locateAtomEvent = hasManualAtomSelection
    ? selectedEvent ||
      locateAtomNode?.data.endEvent ||
      locateAtomNode?.data.event
    : locateAtomId === activeExecutionAtomId
      ? activeEvents.at(-1) || null
      : selectedEvent ||
        locateAtomNode?.data.endEvent ||
        locateAtomNode?.data.event;
  const animatingFlow = Boolean(activeExecutionAtomId);
  const selectedNodeId = getFlowNodeIdForEvent(selectedEvent, inspectionFlow.nodes);
  const activeTransitionEdges = useMemo(
    () =>
      animatingFlow && activeExecutionAtomId && activeTransition
        ? findTransitionEdges(
            harnessFlow.edges,
            activeTransition.fromId,
            activeTransition.toId,
          )
        : new Set<string>(),
    [activeExecutionAtomId, activeTransition, animatingFlow, harnessFlow.edges],
  );
  const selectedNode =
    inspectionFlow.nodes.find((node) => node.id === selectedNodeId) || null;
  const selectedAtom =
    harnessFlow.nodes.find((node) => node.id === currentAtomId)?.data || null;
  // Memoized like `selectedEvent` above: a per-tick full-run findIndex on a
  // long executing run is pure waste when neither input moved.
  const selectedEventIndex = useMemo(
    () => activeEvents.findIndex((event) => event.id === selectedEventId),
    [activeEvents, selectedEventId],
  );
  // The stable set of question atoms: the AGENT RECORD document scopes the
  // question variant to the atom actually being previewed — a row whose own
  // event carries the question display key (or a plan) previews as a question
  // even when its atom aggregates more. The atom chain and the Agent view are
  // built once inside the single `payloadDocument` projection below.
  const questionAtomIds = useMemo(
    () =>
      new Set(
        harnessFlow.nodes
          .filter((node) => node.data.key === "user.question")
          .map((node) => node.id),
      ),
    [harnessFlow.nodes],
  );
  // The question the inspector shows is also the question an answer must be
  // keyed to. Prefer the selected event (a LOG row may be the question itself,
  // and a plan approval tool row previews the same plan) and fall back to the
  // Flow atom's bound start event. Both come from the same event the reader
  // sees; the floating panel's "newest request" rule is deliberately not used
  // here. The plan-content branch mirrors the inspector's display fallback and
  // stays display-only: it does not touch the user-question classifier.
  const inspectedQuestionEvent =
    selectedEvent &&
    (getTraceEventKey(selectedEvent) === "user.question" ||
      hasPlanContent(selectedEvent.payload))
      ? selectedEvent
      : selectedAtom?.key === "user.question"
        ? selectedAtom.event
        : null;
  const questionEventAtomId = getAtomIdForEvent(
    inspectedQuestionEvent,
    platformId,
  );
  const matchedQuestionInteraction = useMemo(
    () =>
      matchQuestionInteraction(
        interactions.requests,
        inspectedQuestionEvent,
        {
          promptRunEvents: activeEvents,
          atomId: questionEventAtomId,
          selectedAtomId: currentAtomId,
          platformId,
        },
      ),
    [
      interactions.requests,
      inspectedQuestionEvent,
      activeEvents,
      currentAtomId,
      questionEventAtomId,
      platformId,
    ],
  );
  const matchedQuestionKey = matchedQuestionInteraction
    ? `${matchedQuestionInteraction.draft.request.requestId}:${matchedQuestionInteraction.question.question}`
    : "";

  useEffect(() => {
    setQuestionAnswerDrafts({});
  }, [matchedQuestionKey]);

  // The floating card is no longer a global newest-request overlay: it is the
  // same strict binding as the inspector, so changing agent or message leaves
  // no question card behind. Keep the closed draft briefly for the result.
  const activeInteraction = useMemo(
    () =>
      matchedQuestionInteraction && !matchedQuestionInteraction.draft.result
        ? matchedQuestionInteraction.draft
        : null,
    [matchedQuestionInteraction],
  );
  // Where the question surface lives. `float` keeps the card over the canvas;
  // the two dock layouts move it under the inspector tabs, which only exists
  // while the EVENTS column is open — a collapsed column leaves a live
  // question with nowhere to land inside its synchronous window, so the card
  // takes over until the column is reopened.
  //
  // AGENT RECORD's *Agent* sub-mode is the exception: it renders the live
  // question inline in its step card, so a floating card would only cover the
  // record the reader is answering from. The Preview / Code sub-modes have no
  // such inline surface — their content pane is read-only — so when the atom is
  // still running and a question is open, the floating card is the only place
  // to answer it and must keep showing. Topology and trajectory never have an
  // inline surface either. One predicate: float everywhere except the Agent
  // sub-mode, and never when the reader has chosen the docked layout.
  const effectiveQuestionPanelMode = questionPanelMode;
  const questionDocked =
    isDockedQuestionPanelMode(effectiveQuestionPanelMode) && consoleOpen;
  const questionFloats =
    !(payloadView && payloadViewMode === "agent") && !questionDocked;
  // The floating card is a live answer affordance, not a history preview. It
  // only floats while the task being inspected is actually executing — active
  // (running) or waiting — and the reader is not replaying a snapshot. A
  // finished run or a replayed turn keeps its question readable in the
  // inspector, but the answer controls there go read-only and no card floats.
  //
  // The gate keys off the *session* status the left RUN HISTORY card shows
  // (its newest prompt run), not `activeDisplayState` (the selected prompt
  // run). Drilling into an older message or atom can leave the selected run
  // already `complete` inside a still-waiting session, which would freeze the
  // question even though the task is still executing — so while the card says
  // RUNNING or WAITING the question stays answerable regardless of the
  // selected message.
  const activeSessionDisplayStatus = activeSession
    ? getRunHistoryDisplayState(
        activeSession,
        activePromptRuns,
        now,
        appTimings.activeRunTimeoutMs,
      ).status
    : undefined;
  const questionActionable = isQuestionActionable({
    status: activeSessionDisplayStatus,
    replayMode,
    isDemo,
  });
  // The rail's Live toggle keys off the *recorded* status — the RUNNING
  // capsule the RUN HISTORY card keeps printing, STALE marker included — not
  // the freshness-terminated display: a run gone quiet past its freshness
  // window is still the executing message until a terminal event lands, and
  // the row's STALE marker already tells the reader the recorder went quiet.
  // A finished run (recorded terminal status) has nothing to follow.
  const sessionRecordedStatus = activeSession
    ? getRunHistoryDisplayStatus(activeSession.status, activePromptRuns)
    : undefined;
  // A finished message has nothing to follow *in this session*, but another
  // session may still be running. The toolbar Live button stays clickable in
  // that case and arms onto that run, so the reader never hits a dead control
  // while the N LIVE chip is lit.
  const liveFollowTarget = [...liveSessionKeys]
    .map((key) => ({ key, runs: promptRunsBySession.get(key) ?? [] }))
    .find(({ runs }) =>
      runs.some((run) => isLiveRunStatus(run.status)),
    );
  const payloadFollowAvailable =
    Boolean(activeSession) &&
    !isDemo &&
    !replayMode &&
    (isLiveRunStatus(sessionRecordedStatus) || Boolean(liveFollowTarget));
  // Armed = the follow posture: no explicit atom selection, so a genuinely
  // executing message keeps advancing the selection to its newest atom. A run
  // that is only recorded-running (STALE) lands on its newest event and
  // resumes following the moment it produces an event again.
  const payloadFollowing =
    payloadFollowAvailable && selectedAtomId === undefined;
  // After a refresh the SSE interaction frames are gone (the service never
  // replays them), so `interactions.requests` is empty and the waiting
  // question would read as read-only. Recover the *original* request from the
  // service by the identity the captured event still carries, then replay it
  // through the same reducer actions the live frames use. The host hook polls
  // that request's deterministic id, so answering it reaches the blocked tool
  // call. Only attempt once per identity; a failed lookup means the request
  // expired and the host fell back to its native prompt.
  const recoveredIdentityRef = useRef<string>("");
  useEffect(() => {
    if (!questionActionable || !eventsLoaded || replayMode || isDemo) {
      return;
    }
    // Already matched — a live frame or a previous recovery supplied it.
    if (matchedQuestionInteraction) {
      return;
    }
    const event = inspectedQuestionEvent;
    if (!event) {
      return;
    }
    const identity = interactionIdentityFromEvent(event);
    const key = `${identity.sessionId || ""}:${identity.toolUseId || ""}:${identity.toolName || ""}`;
    if (!identity.sessionId && !identity.toolUseId) {
      return;
    }
    if (recoveredIdentityRef.current === key) {
      return;
    }
    recoveredIdentityRef.current = key;
    let cancelled = false;
    void fetchOpenInteractions(identity, { apiBase }).then((records) => {
      if (cancelled || !records.length) {
        return;
      }
      for (const record of records) {
        dispatchInteraction({ type: "open", request: record.request });
        for (const item of record.events) {
          dispatchInteraction({ type: "update", event: item });
        }
        if (record.result) {
          dispatchInteraction({ type: "close", result: record.result });
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    questionActionable,
    eventsLoaded,
    replayMode,
    isDemo,
    matchedQuestionInteraction,
    inspectedQuestionEvent,
    apiBase,
  ]);
  // Unchosen layouts track the run: an answerable question floats so it stays
  // visible above the canvas it blocks, while a finished/captured one docks
  // full so its whole text and options fit. A stored manual switch wins.
  useEffect(() => {
    if (questionPanelModeManualRef.current) {
      return;
    }
    setQuestionPanelMode((current) => {
      const next = autoQuestionPanelMode(questionActionable);
      return current === next ? current : next;
    });
  }, [questionActionable]);
  const lastOpenInteractionRef = useRef<InteractionDraft | null>(null);
  if (activeInteraction) {
    lastOpenInteractionRef.current = activeInteraction;
  }
  const [settlingInteraction, setSettlingInteraction] =
    useState<InteractionDraft | null>(null);
  const settlingMatchesView = Boolean(
    settlingInteraction &&
      questionMatchesCurrentView({
        draft: settlingInteraction,
        event: inspectedQuestionEvent,
        promptRunEvents: activeEvents,
        atomId: questionEventAtomId,
        selectedAtomId: currentAtomId,
        platformId,
      }),
  );
  useEffect(() => {
    if (activeInteraction) {
      setSettlingInteraction(null);
      return;
    }
    const previous = lastOpenInteractionRef.current;
    lastOpenInteractionRef.current = null;
    if (!previous) {
      return;
    }
    const closed = interactionsRef.current.requests[previous.request.requestId];
    if (!closed?.result) {
      return;
    }
    setSettlingInteraction(closed);
    const timer = window.setTimeout(() => {
      setSettlingInteraction(null);
    }, INTERACTION_SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [activeInteraction, interactions]);

  // AGENT RECORD's live answer binding, built once at the app level so the
  // docked panel and the enlarged dialog answer through the *same* rule: it is
  // the open (or just-settled) request, only when it matches the current view
  // and is actionable. This mirrors the inspector's own question surface — the
  // two must never diverge about which question is answerable.
  const buildQuestionAnswerBinding = useCallback(
    (
      match: MatchedQuestionInteraction | null,
      draft: InteractionDraft | null,
    ): QuestionAnswerBinding | null => {
      const source = match?.draft ?? draft;
      if (!source) {
        return null;
      }
      return {
        questions: source.request.questions,
        drafts: questionAnswerDrafts,
        onDraftChange: (question, text) =>
          setQuestionAnswerDrafts((current) => ({
            ...current,
            [question]: text,
          })),
        onSend: (answers) => {
          if (match) {
            handleQuestionAnswer(match, answers);
          }
        },
        onCancel: () => handleInteractionCancel(source.request.requestId),
        pending: Boolean(source.pending),
        readOnly:
          !questionActionable ||
          Boolean(source.result) ||
          Boolean(source.lockedBy && source.lockedBy !== consoleDeviceId),
        result: source.result,
      };
    },
    [
      questionAnswerDrafts,
      questionActionable,
      handleQuestionAnswer,
      handleInteractionCancel,
    ],
  );
  const payloadQuestionBinding = useMemo<QuestionAnswerBinding | null>(
    () =>
      buildQuestionAnswerBinding(
        matchedQuestionInteraction,
        settlingMatchesView ? settlingInteraction : null,
      ),
    [
      buildQuestionAnswerBinding,
      matchedQuestionInteraction,
      settlingMatchesView,
      settlingInteraction,
    ],
  );
  // A blocking question must stay reachable even when the LOG selection has
  // already moved past it (WorkBuddy can record follow-up events behind the
  // AskUserQuestion): find the newest open request still bound to this
  // message, without changing the inspector's strict selection binding. The
  // canvas alone uses this fallback so the Agent header can surface and
  // answer the question that is actually holding the run open.
  const liveQuestion = useMemo(() => {
    if (!questionActionable) {
      return null;
    }
    for (let index = activeEvents.length - 1; index >= 0; index -= 1) {
      const event = activeEvents[index];
      if (
        getTraceEventKey(event) !== "user.question" &&
        !hasPlanContent(event.payload)
      ) {
        continue;
      }
      const match = matchQuestionInteraction(interactions.requests, event, {
        promptRunEvents: activeEvents,
        atomId: getAtomIdForEvent(event, platformId),
        platformId,
      });
      if (match && !match.draft.result) {
        return { event, match };
      }
    }
    return null;
  }, [
    activeEvents,
    interactions.requests,
    platformId,
    questionActionable,
  ]);
  const liveQuestionBinding = useMemo(
    () => buildQuestionAnswerBinding(liveQuestion?.match ?? null, null),
    [buildQuestionAnswerBinding, liveQuestion],
  );
  // The single AGENT RECORD projection: one atom chain (the LOG's own
  // rows), one Agent view, one event index, one payload resolver and one
  // question binding. Gated on the payload view being the visible canvas — no
  // other surface renders it — so switching to the topology costs nothing. The
  // per-second `now` clock is a separate surface prop, so a live run never
  // rebuilds the chain.
  const payloadDocument = useMemo<PayloadDocument>(() => {
    if (activeView !== "payload") {
      return EMPTY_PAYLOAD_DOCUMENT;
    }
    const eventById = new Map(activeEvents.map((event) => [event.id, event]));
    return buildPayloadDocument({
      key: activePromptRun?.key || activeSession?.key || "",
      label: "AGENT RECORD",
      platform: platformId,
      events: activeEvents,
      nodes: harnessFlow.nodes,
      questionAtomIds,
      questionBinding: payloadQuestionBinding ?? liveQuestionBinding,
      questionEventId:
        inspectedQuestionEvent?.id ?? liveQuestion?.event.id ?? null,
      runningEventId: executingLive && pendingEvent ? pendingEvent.id : "",
      searchEvent: (eventId, needle) => {
        const event = eventById.get(eventId);
        return event ? matchesEventQuery(event, needle) : false;
      },
      atoms: buildPayloadAtoms(
        buildLogEntries(activeEvents, platformId, displayedEvents.length),
        platformId,
        formatDate,
        formatClock,
        getEventAction,
      ),
      agentView: buildAgentView(activeEvents, platformId),
    });
  }, [
    activeView,
    activeEvents,
    activePromptRun,
    activeSession,
    platformId,
    harnessFlow,
    questionAtomIds,
    payloadQuestionBinding,
    inspectedQuestionEvent,
    executingLive,
    pendingEvent,
    displayedEvents.length,
  ]);

  // The Agent message mode's split workspace: every pane is scoped to the
  // displayed message (its spawned sub agents + its todos / Sub Agents / JSON
  // functions, plus the parent MAIN when reading a child). Gated on the
  // payload view's Agent sub-mode; the pane list is reused while nothing it
  // displays moved so the per-second clock never busts settled transcripts.
  const agentSplitMessageKey = activePromptRun?.key || activeSession?.key || "";
  const agentSplitPanesRef = useRef<readonly AgentSplitPaneModel[]>([]);
  const agentSplitPanes = useMemo<readonly AgentSplitPaneModel[]>(() => {
    if (activeView !== "payload" || payloadViewMode !== "agent" || !activeSession) {
      return [];
    }
    const activeSummary = sessionAgentSummary(
      activeSession.key,
      subagentMessageGraph,
    );
    const messageKey = activePromptRun?.key ?? null;
    const messageLinks: readonly SubagentMessageLink[] = messageKey
      ? (subagentMessageGraph.byParentMessageKey.get(messageKey)?.outbound ?? [])
      : [];
    const buildTranscriptPane = (
      sessionKey: string,
      role: "main" | "subagent",
      title: string,
      name: string,
      spawnEventIds: readonly string[],
    ): AgentSplitPaneModel | null => {
      const session = sessionsByKey.get(sessionKey);
      if (!session || sessionKey === activeSession.key) {
        return null;
      }
      const runs = promptRunsBySession.get(sessionKey) ?? [];
      const run =
        runs.find((candidate) =>
          spawnEventIds.some((id) => candidate.events.some((event) => event.id === id)),
        ) ?? runs.at(-1);
      const events = run?.events ?? session.events;
      if (!events.length) {
        return null;
      }
      const summary = sessionAgentSummary(sessionKey, subagentMessageGraph);
      const displayState = run
        ? getRunDisplayState(run, now, appTimings.activeRunTimeoutMs)
        : getRunHistoryDisplayState(
            session,
            runs,
            now,
            appTimings.activeRunTimeoutMs,
          );
      const terminal = getRunHistoryTerminalInfo(
        run ?? session,
        run ? [run] : runs,
        now,
        appTimings.activeRunTimeoutMs,
      );
      return {
        id: `${role === "subagent" ? "subagent" : "main"}:${sessionKey}`,
        kind: role,
        key: sessionKey,
        role,
        title,
        name,
        events,
        summary,
        live: isPromptExecuting(displayState?.status, isDemo) && !replayMode,
        runDurationMs: displayState?.duration ?? null,
        runState: displayState
          ? {
              status: displayState.status,
              reason: terminal?.reason ?? null,
              detail: terminal?.detail ?? null,
            }
          : null,
      };
    };
    const next: AgentSplitPaneModel[] = [];
    const seen = new Set<string>();
    for (const link of messageLinks) {
      const key = link.childSessionKey;
      if (!key || seen.has(key)) {
        continue;
      }
      seen.add(key);
      const spawnIds = messageLinks
        .filter((item) => item.childSessionKey === key && item.spawnEventId)
        .map((item) => item.spawnEventId!);
      const pane = buildTranscriptPane(
        key,
        "subagent",
        `${link.name} · ${link.fanout.index}/${link.fanout.total}`,
        link.description ?? link.name,
        spawnIds,
      );
      if (pane) {
        next.push(pane);
      }
    }
    if (activeSummary?.identity.role === "subagent" && activeSummary.identity.parentSessionKey) {
      const pane = buildTranscriptPane(
        activeSummary.identity.parentSessionKey,
        "main",
        "MAIN",
        activeSummary.parent?.name ?? "主 Agent",
        [],
      );
      if (pane) {
        next.push(pane);
      }
    }
    // Functions only exist when the message actually has data for them: a
    // message with no captured todos must not offer an empty 待办 tab, and a
    // message with no spawned children must not offer SUB AGENTS.
    const messageTodos = latestTodoList(activeEvents);
    if (messageTodos && messageTodos.length > 0) {
      next.push({
        id: "function:todos",
        kind: "todos",
        key: "",
        role: null,
        title: "待办",
        name: "待办 · 当前消息",
        events: [],
        summary: null,
        live: false,
        runDurationMs: null,
        runState: null,
        todos: messageTodos,
      });
    }
    if (messageLinks.length > 0) {
      next.push({
        id: "function:subagents",
        kind: "subagents",
        key: "",
        role: null,
        title: "SUB AGENTS",
        name: "SUB AGENTS · 当前消息",
        events: [],
        summary: null,
        live: false,
        runDurationMs: null,
        runState: null,
        links: messageLinks,
      });
    }
    next.push({
      id: "function:code",
      kind: "code",
      key: "",
      role: null,
      title: "JSON",
      name: "当前选中事件 JSON",
      events: [],
      summary: null,
      live: false,
      runDurationMs: null,
      runState: null,
    });
    const previous = agentSplitPanesRef.current;
    if (
      previous.length === next.length &&
      previous.every(
        (pane, index) =>
          pane.id === next[index].id &&
          pane.kind === next[index].kind &&
          pane.key === next[index].key &&
          pane.role === next[index].role &&
          pane.title === next[index].title &&
          pane.name === next[index].name &&
          pane.events === next[index].events &&
          pane.summary === next[index].summary &&
          pane.live === next[index].live &&
          pane.runDurationMs === next[index].runDurationMs &&
          pane.runState?.status === next[index].runState?.status &&
          pane.runState?.reason === next[index].runState?.reason &&
          pane.runState?.detail === next[index].runState?.detail &&
          pane.todos === next[index].todos &&
          pane.links === next[index].links,
      )
    ) {
      return previous;
    }
    agentSplitPanesRef.current = next;
    return next;
  }, [
    activeView,
    payloadViewMode,
    activeSession,
    activePromptRun,
    activeEvents,
    subagentMessageGraph,
    promptRunsBySession,
    sessionsByKey,
    now,
    appTimings.activeRunTimeoutMs,
    isDemo,
    replayMode,
  ]);
  const agentSplitDefaultPaneId =
    agentSplitPanes.find((pane) => pane.kind === "subagent")?.id ??
    agentSplitPanes.find((pane) => pane.kind === "main")?.id ??
    agentSplitPanes[0]?.id ??
    null;

  useEffect(() => {
    if (!animatingFlow || !activeExecutionAtomId) {
      previousAtomRef.current = "";
      setActiveTransition(null);
      return undefined;
    }
    const previousAtomId = previousAtomRef.current;
    previousAtomRef.current = activeExecutionAtomId;
    if (!previousAtomId || previousAtomId === activeExecutionAtomId) {
      return undefined;
    }

    const transition: ActiveTransition = {
      fromId: previousAtomId,
      toId: activeExecutionAtomId,
      key: `${previousAtomId}-${activeExecutionAtomId}-${Date.now()}`,
    };
    setActiveTransition(transition);
    const timer = window.setTimeout(() => {
      setActiveTransition((current) =>
        current?.key === transition.key ? null : current,
      );
    }, appTimings.activeTransitionMs);
    return () => window.clearTimeout(timer);
  }, [activeExecutionAtomId, animatingFlow]);

  const selectSession = useCallback(
    (key: string, promptRunKey?: string) => {
      const session = sessionsByKey.get(key);
      const promptRuns = promptRunsBySession.get(key) ?? [];
      const promptRun =
        promptRuns.find((candidate) => candidate.key === promptRunKey) ||
        promptRuns.at(-1);
      const event = promptRun?.events.at(-1) || session?.events.at(-1);
      const status = promptRun?.status ?? session?.status;
      // A running message follows the atom it is executing (no explicit
      // selection); a finished one lands nowhere, so it must not locate the
      // last atom either.
      const atomSelection = getPromptAtomSelection(status);
      setActiveSessionKey(key);
      setActivePromptRunKey(promptRun?.key || "");
      setSelectedEventId(event?.id || "");
      setSelectedAtomId(atomSelection);
      // A waiting run still has a current atom to land on — flash it on the
      // canvas so the blocked point is obvious. A finished run has no landing
      // atom, so an explicit pick is the only thing that locates.
      if (status !== "active" && atomSelection !== null) {
        setLocateRequest((current) => current + 1);
      }
      // Focus is one field derived from the selected session: selecting a
      // child session shows its messages; any main session resets to main.
      setMessageAgentFocus(focusForSession(key, subagentRunIndex));
      setConsoleOpen(true);
      setLogQueryResetToken((current) => current + 1);
      setReplayMode(false);
      setPlaying(false);
    },
    [promptRunsBySession, sessionsByKey, subagentRunIndex],
  );

  /** Jump straight to one captured message inside any session (used by the
   *  Sub Agents detail's locate action on a returned message). */
  const locateAgentEvent = useCallback(
    (sessionKeyHint: string, eventId: string) => {
      let targetSession = sessionsByKey.get(sessionKeyHint);
      let targetEvent = targetSession?.events.find(
        (event) => event.id === eventId,
      );
      if (!targetEvent) {
        for (const session of sessionsByKey.values()) {
          const found = session.events.find((event) => event.id === eventId);
          if (found) {
            targetSession = session;
            targetEvent = found;
            break;
          }
        }
      }
      if (!targetSession || !targetEvent) {
        return;
      }
      const targetKey = targetSession.key;
      const runs = promptRunsBySession.get(targetKey) ?? [];
      const run =
        runs.find((candidate) =>
          candidate.events.some((event) => event.id === eventId),
        ) ?? runs.at(-1);
      setActiveSessionKey(targetKey);
      setActivePromptRunKey(run?.key || "");
      setSelectedEventId(eventId);
      setSelectedAtomId(getAtomIdForEvent(targetEvent, platformId) || null);
      setMessageAgentFocus(focusForSession(targetKey, subagentRunIndex));
      setConsoleOpen(true);
      setLogQueryResetToken((current) => current + 1);
      setReplayMode(false);
      setPlaying(false);
      setLocateRequest((current) => current + 1);
      setTrajectoryLocateRequest((current) => current + 1);
      setPayloadLocateRequest((current) => current + 1);
      setLogLocateRequest((current) => current + 1);
    },
    [sessionsByKey, promptRunsBySession, subagentRunIndex, platformId],
  );

  /** Session switch helper: an explicit event id jumps to that message. */
  const openAgentSession = useCallback(
    (sessionKey: string, eventId?: string) => {
      if (eventId) {
        locateAgentEvent(sessionKey, eventId);
        return;
      }
      selectSession(sessionKey);
    },
    [locateAgentEvent, selectSession],
  );

  /** Persisted default for the message list's main / subagent focus. */
  const changeSubagentView = useCallback(
    (view: "main" | "subagent") => {
      setSubagentView(view);
      writeStorageValue(window.localStorage, storageKeys.subagentView, view);
      if (
        view === "subagent" &&
        messageAgentFocus.kind === "main" &&
        activeSubagentRuns[0]
      ) {
        selectSession(activeSubagentRuns[0].sessionKey);
      } else if (
        view === "main" &&
        messageAgentFocus.kind === "subagent" &&
        focusedParentKey
      ) {
        selectSession(focusedParentKey);
      }
    },
    [
      activeSubagentRuns,
      focusedParentKey,
      messageAgentFocus.kind,
      selectSession,
    ],
  );

  /**
   * Step to the neighbouring message of the active session. `delta = -1` is
   * the earlier message, `1` the later one — the stepper renders them as
   * ‹ / ›, and the anchor event lands the LOG and the canvas on the new
   * message instead of leaving the selection inside the old one.
   */
  const stepPromptRun = useCallback(
    (delta: 1 | -1) => {
      if (!activePromptRun || activePromptRuns.length < 2) {
        return;
      }
      const index = activePromptRuns.findIndex(
        (run) => run.key === activePromptRun.key,
      );
      if (index < 0) {
        return;
      }
      const target = activePromptRuns[index + delta];
      if (!target) {
        return;
      }
      preserveAtomSelectionRef.current = false;
      setActivePromptRunKey(target.key);
      const anchor = delta > 0 ? target.events[0] : target.events.at(-1);
      if (anchor) {
        setSelectedEventId(anchor.id);
        setSelectedAtomId(getAtomIdForEvent(anchor, platformId) || null);
      }
      setReplayMode(false);
      setPlaying(false);
      setLogLocateRequest((current) => current + 1);
    },
    [
      activePromptRun,
      activePromptRuns,
      platformId,
    ],
  );

  const selectHistorySearchResult = (entry: HistorySearchEntry) => {
    const targetPlatform = getPlatformForSource(entry.source) ?? platformId;
    preserveAtomSelectionRef.current = targetPlatform !== platformId;
    setPlatformId(targetPlatform);
    // The dropdown filter follows the jump: the opened run and the list it
    // came from must stay visible together under the same agent.
    setAgentId(
      configuredSources.has(entry.source)
        ? (entry.source as PlatformId)
        : OTHERS_AGENT_ID,
    );
    setActiveSessionKey(entry.sessionKey);
    setActivePromptRunKey(entry.promptRunKey);
    setSelectedEventId(entry.eventId);
    setSelectedAtomId(
      getAtomIdForEvent(entry.event, targetPlatform) || null,
    );
    // Keep the canvas the reader is on: the record, the graph and the lanes
    // each reveal the picked event through their own token, so a search made
    // from AGENT RECORD does not throw the reader back to the topology.
    setHistoryOpen(true);
    setConsoleOpen(true);
    setLogQueryResetToken((current) => current + 1);
    setReplayMode(false);
    setPlaying(false);
    setHistorySearchOpen(false);
    setLocateRequest((current) => current + 1);
    setTrajectoryLocateRequest((current) => current + 1);
    setPayloadLocateRequest((current) => current + 1);
    setLogLocateRequest((current) => current + 1);
  };

  const importTrace = async (file?: File) => {
    if (!file) {
      return;
    }
    try {
      const imported = parseImportedTrace(await file.text());
      if (!imported.length) {
        // A well-formed file with no events used to import "nothing" silently,
        // which looks identical to a broken import.
        pushNotice("info", `${file.name} 中没有可导入的事件`);
        return;
      }
      setImportedEvents((current) =>
        [...new Map([...current, ...imported].map((event) => [event.id, event])).values()],
      );
      pushNotice(
        "success",
        `已导入 ${imported.length} 条事件`,
        `${file.name} · 与本地历史合并显示`,
      );
    } catch (error) {
      pushNotice(
        "error",
        "导入失败：文件不是有效的 ASTRO trace",
        error instanceof Error ? error.message : String(error),
      );
    }
  };

  const exportTrace = () => {
    if (!activeSession) return;
    const content = activeEvents
      .map((event) => JSON.stringify(event))
      .join("\n");
    const url = URL.createObjectURL(
      new Blob([`${content}\n`], { type: "application/x-ndjson" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `astro-${activeSession.source}-${activeSession.id}${
      activePromptRun ? `-prompt-${activePromptRun.index + 1}` : ""
    }.jsonl`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const clearEvents = async () => {
    if (!window.confirm("Clear all locally captured and imported trace events?")) {
      return;
    }
    const importedIds = new Set(importedEvents.map((event) => event.id));
    try {
      if (!isDemo) {
        const response = await fetch(joinApi(apiBase, "/api/events"), {
          method: "DELETE",
        });
        if (!response.ok) throw new Error(`Server returned ${response.status}`);
      }
      // The SSE reset is ordered with new traces; the HTTP response is not.
      setImportedEvents((current) => current.filter((event) => !importedIds.has(event.id)));
      pushNotice("success", "已清空本地事件");
    } catch (error) {
      pushNotice(
        "error",
        "清空失败",
        error instanceof Error ? error.message : String(error),
      );
    }
  };

  /*
   * Service health: polled, not streamed. Uptime, startup cost, pid and the
   * capture-side session summary all come from `/api/health`, which is O(1)
   * on the server, so a 5s poll is cheap even with a large history — and it
   * stops entirely while the tab is suspended, re-reading once on resume.
   */
  useEffect(() => {
    if (pageSuspended) {
      return undefined;
    }
    let active = true;
    const load = async () => {
      try {
        const response = await fetch(joinApi(apiBase, "/api/health"), {
          cache: "no-store",
        });
        if (!response.ok) {
          throw new Error(`Server returned ${response.status}`);
        }
        const payload = (await response.json()) as Omit<ServiceHealth, "fetchedAt">;
        if (!active) {
          return;
        }
        setService({ ...payload, fetchedAt: Date.now() });
        setServiceError("");
      } catch (error) {
        if (!active) {
          return;
        }
        setServiceError(
          error instanceof Error ? error.message : String(error),
        );
      }
    };
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void load();
      }
    }, 5_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [apiBase, pageSuspended]);

  // Restart the local dashboard service in place. The server spawns a
  // successor that re-binds the same port and then exits; this poll waits for
  // a different pid to answer before re-subscribing the event stream, so the
  // UI never keeps consuming the dying process's stream.
  /**
   * Wait for the successor to answer with a different pid, then re-subscribe
   * the stream from a fresh snapshot. Shared by the restart button and the
   * data-directory setting: both replace the process, and the console must
   * neither keep consuming the dying stream nor reuse its cursor.
   */
  const waitForServiceRestart = async (previousPid: number) => {
    const deadline = Date.now() + 20_000;
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      try {
        const health = await fetch(joinApi(apiBase, "/api/health"), {
          cache: "no-store",
        });
        const payload = (await health.json()) as Omit<
          ServiceHealth,
          "fetchedAt"
        >;
        if (payload?.pid && payload.pid !== previousPid) {
          setService({ ...payload, fetchedAt: Date.now() });
          setServiceError("");
          break;
        }
      } catch {
        // The outgoing process is still holding the port; keep waiting.
      }
      if (Date.now() > deadline) {
        throw new Error("重启超时，请检查本地服务进程");
      }
    }
    // New process, new stream: drop the old connection explicitly instead
    // of trusting EventSource to reconnect at the right moment.
    //
    // A restart is not "the same history, newer tail": the new process reads
    // the trace files from scratch, so a file added, removed or rewritten
    // while the service was down only shows up if the console asks for the
    // full snapshot. Reusing the cursor turned a restart into an empty
    // `resume` replay, which left a stale list on screen that looked freshly
    // loaded. The window snaps back to the configured range so the list
    // describes the current filter (agent + range + Live) rather than a
    // hand-widened window that the new process may not even contain.
    resumeCursorRef.current = "";
    forceSnapshotRef.current = true;
    setReloadingEvents(true);
    setRunHistoryHours(historyRangeHours);
    streamWindowHoursRef.current = historyRangeHours;
    setHistoryTruncated(false);
    setStreamEpoch((current) => current + 1);
    // A restart is also the documented way out of a spent sync budget: the
    // new process serves a fresh snapshot, so the clock starts over here
    // instead of leaving the console stopped after a successful restart.
    setSyncStartedAt(Date.now());
    setSyncStopped(false);
  };

  // The restart ask opens the in-app confirm modal; the actual restart only
  // runs when the modal's own 重启 button is pressed.
  const requestRestartDashboard = () => {
    setRestartConfirmOpen(true);
  };

  const restartDashboard = async () => {
    if (isDemo) {
      return;
    }
    const commands = buildServiceCliCommands(apiBase, window.location.origin);
    const offline = !service || Boolean(serviceError);
    if (offline) {
      // A browser cannot spawn a process on the reader's machine. Give the
      // reader the exact command instead of silently failing against a port
      // nobody is listening on. The wording follows the clipboard outcome.
      let copied = false;
      try {
        await navigator.clipboard?.writeText(commands.repo);
        copied = Boolean(navigator.clipboard);
      } catch {
        // Clipboard permission is optional; the notice still shows the command.
      }
      pushNotice("info", "本地服务不可达", offlineRestartNotice(copied, commands));
      return;
    }
    const previousPid = service?.pid ?? 0;
    setRestarting(true);
    try {
      const response = await fetch(joinApi(apiBase, "/api/restart"), {
        method: "POST",
      });
      if (!response.ok) {
        throw new Error(`Server returned ${response.status}`);
      }
      await waitForServiceRestart(previousPid);
    } catch (error) {
      pushNotice(
        "error",
        "重启本地服务失败",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setRestarting(false);
    }
  };

  /**
   * Point the service at another trace root. The server persists it to the
   * plugin `.env` (so hooks that start the service later use it too) and
   * restarts; the page then reloads from the new directory.
   */
  const changeDataRoot = async (path: string): Promise<boolean> => {
    if (isDemo) {
      return false;
    }
    const previousPid = service?.pid ?? 0;
    setRestarting(true);
    try {
      const response = await fetch(joinApi(apiBase, "/api/config/data-root"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(payload?.error || `Server returned ${response.status}`);
      }
      pushNotice(
        "success",
        "数据目录已更新",
        "服务正在重启，完成后会重新读取该目录。",
      );
      await waitForServiceRestart(previousPid);
      return true;
    } catch (error) {
      pushNotice(
        "error",
        "更新数据目录失败",
        error instanceof Error ? error.message : String(error),
      );
      return false;
    } finally {
      setRestarting(false);
    }
  };

  // Locating an atom only needs the topology current at click time, so the
  // callback reads it through a ref and keeps a stable identity: the Flow
  // Guide is memoized on its props, and a per-batch `harnessFlow` would
  // otherwise re-render the whole open drawer on every capture batch.
  const harnessFlowRef = useRef(harnessFlow);
  harnessFlowRef.current = harnessFlow;
  const focusAtom = useCallback(
    (atomId: string) => {
      const node = harnessFlowRef.current.nodes.find(
        (item) => item.id === atomId,
      );
      if (!node) {
        return;
      }
      setPlaying(false);
      setReplayMode(false);
      setSelectedAtomId(atomId);
      setSelectedEventId((node.data.endEvent || node.data.event)?.id || "");
      setDeepView(true);
      setLocateRequest((current) => current + 1);
    },
    [],
  );

  const locateTrajectorySelection = useCallback(() => {
    if (!locateAtomId || !locateAtomEvent) {
      return;
    }
    if (
      !hasManualAtomSelection &&
      locateAtomId === activeExecutionAtomId
    ) {
      setSelectedAtomId(undefined);
    }
    setSelectedEventId(locateAtomEvent.id);
    setConsoleOpen(true);
    setLogQueryResetToken((current) => current + 1);
    setTrajectoryLocateRequest((current) => current + 1);
    setLogLocateRequest((current) => current + 1);
  }, [
    activeExecutionAtomId,
    hasManualAtomSelection,
    locateAtomEvent,
    locateAtomId,
  ]);

  // Event log selection. Kept stable so the virtualized log does not
  // re-reconcile on unrelated parent renders.
  const handleLogSelect = useCallback(
    (eventId: string) => {
      setPlaying(false);
      setReplayMode(false);
      const selecting = selectedEventId !== eventId;
      const event = activeEvents.find((candidate) => candidate.id === eventId);
      setSelectedAtomId(
        selecting ? getAtomIdForEvent(event || null, platformId) || null : null,
      );
      setSelectedEventId(selecting ? eventId : "");
    },
    [activeEvents, platformId, selectedEventId],
  );

  const handleLogLocateAtom = useCallback(() => {
    if (!currentAtomId) {
      return;
    }
    setActiveView("topology");
    focusAtom(currentAtomId);
    // The button lives in the LOG header, so the LOG must react too: bump the
    // log's own locate request to center the atom's event row (mirroring the
    // trajectory locate, which bumps both view requests). A plain
    // selectedEventId change only *reveals* the row when it is off-screen,
    // so a click would read as dead while the row is on screen. Clearing the
    // search filter guarantees the row exists in the filtered list.
    setLogQueryResetToken((current) => current + 1);
    setLogLocateRequest((current) => current + 1);
  }, [currentAtomId, focusAtom]);

  const handleTrajectorySelect = useCallback(
    (eventId: string, atomId?: string) => {
      setPlaying(false);
      setReplayMode(false);
      setConsoleOpen(true);
      setLogQueryResetToken((current) => current + 1);
      const event = activeEvents.find((candidate) => candidate.id === eventId);
      setSelectedAtomId(
        atomId || getAtomIdForEvent(event || null, platformId) || null,
      );
      setSelectedEventId(eventId);
      setTrajectoryLocateRequest((current) => current + 1);
      setLogLocateRequest((current) => current + 1);
    },
    [activeEvents, platformId],
  );

  /**
   * Jump to the other half of a closed pair from either view's link marker.
   * Both panels get a fresh locate request, so the LOG centers the partner row
   * and the trajectory reveals its atom at the same time. A log search could
   * hide that row, so the query is reset first — otherwise the jump would
   * silently do nothing.
   */
  const handleLocatePairPartner = useCallback(
    (partnerId: string) => {
      setPlaying(false);
      setReplayMode(false);
      setConsoleOpen(true);
      setLogQueryResetToken((current) => current + 1);
      const event = activeEvents.find(
        (candidate) => candidate.id === partnerId,
      );
      setSelectedAtomId(
        getAtomIdForEvent(event || null, platformId) || null,
      );
      setSelectedEventId(partnerId);
      setTrajectoryLocateRequest((current) => current + 1);
      setLogLocateRequest((current) => current + 1);
    },
    [activeEvents, platformId],
  );

  // One commit point for selecting a harness atom from any surface. The canvas
  // toggles when you click the already-selected node; the overlay's rail never
  // does (clicking the current row is a no-op there). Both paths go through
  // this function so there is a single definition of what "selected" means.
  const commitAtomSelection = useCallback(
    (node: HarnessNode, deselect: boolean) => {
      setPlaying(false);
      setReplayMode(false);
      setSelectedAtomId(deselect ? null : node.id);
      const boundEvent = node.data.endEvent || node.data.event;
      setSelectedEventId(deselect ? "" : boundEvent?.id || "");
    },
    [],
  );

  const handleCanvasSelectNode = useCallback(
    (node: HarnessNode) => commitAtomSelection(node, selectedAtomId === node.id),
    [commitAtomSelection, selectedAtomId],
  );

  /**
   * The overlay rail selects a row of the message chain without ever toggling
   * it off. It commits the same state the LOG's own select handler writes —
   * the picked event plus the harness atom it maps to — so the rail, the LOG,
   * the canvas and the inspector cannot disagree about what is selected.
   */
  const handlePayloadSelectEvent = useCallback(
    (atomId: string, eventId: string) => {
      setPlaying(false);
      setReplayMode(false);
      setSelectedAtomId(atomId || null);
      setSelectedEventId(eventId);
    },
    [],
  );

  /**
   * The rail header's 跟随 toggle mirrors the console's live following.
   * Arming rides the session's newest prompt run — the executing one — with no
   * explicit atom selection, mirroring the footer Live jump: the live-follow
   * effect then advances the event to the newest one each batch. Disarming
   * pins the atom currently on screen so the payload stops advancing. The
   * toggle is armable while the *session* is executing (the RUN HISTORY
   * card's status), not only the selected prompt run — drilling into an
   * older message must not freeze the follow control while the task runs.
   */
  const handlePayloadFollowingChange = useCallback(
    (armed: boolean) => {
      if (armed) {
        // The current session is finished but another is running: jump to it
        // and arm there instead of leaving the button dead.
        if (!isLiveRunStatus(sessionRecordedStatus) && liveFollowTarget) {
          const run = [...liveFollowTarget.runs]
            .reverse()
            .find((candidate) => isLiveRunStatus(candidate.status));
          selectSession(liveFollowTarget.key, run?.key);
          setSelectedAtomId(undefined);
          return;
        }
        // Arming keeps the message on screen: a reader watching message2 must
        // stay on message2 even if message1 has since gained a newer prompt.
        const followRun =
          latestRunningPromptRun || activePromptRun || latestPromptRun;
        if (followRun && followRun.key !== activePromptRunKey) {
          setActivePromptRunKey(followRun.key);
        }
        setSelectedAtomId(undefined);
        setSelectedEventId(followRun?.events.at(-1)?.id || "");
        return;
      }
      setSelectedAtomId(currentAtomId || null);
    },
    [
      activePromptRun,
      activePromptRunKey,
      currentAtomId,
      latestPromptRun,
      latestRunningPromptRun,
      liveFollowTarget,
      selectSession,
      sessionRecordedStatus,
    ],
  );

  // Scrolling to the tail of one message is a gesture *inside that message*.
  // The old cross-message re-arm called handlePayloadFollowingChange(true),
  // which hops onto the newest running message (or even another session) the
  // moment a reader reaches the bottom of a finished one. Follow is now scoped
  // to the message on screen: never change activePromptRunKey or activeSession
  // from a scroll, and only re-arm selection when this very message is still
  // executing. Switching messages stays an explicit user action.
  const handlePayloadReturnToBottom = useCallback(() => {
    if (!payloadFollowAvailable || payloadFollowing) {
      return;
    }
    if (!activePromptRun || activePromptRun.key !== activePromptRunKey) {
      return;
    }
    if (!isLiveRunStatus(activeDisplayState?.status)) {
      return;
    }
    setSelectedAtomId(undefined);
    setSelectedEventId(activePromptRun.events.at(-1)?.id || "");
  }, [
    activeDisplayState?.status,
    activePromptRun,
    activePromptRunKey,
    payloadFollowAvailable,
    payloadFollowing,
  ]);

  const handleReplaySeek = useCallback((index: number) => {
    // Seeking truncates the displayed event prefix and rebuilds the flow;
    // run the derived work as a transition so rapid clicks stay responsive.
    startTransition(() => {
      setSelectedAtomId(undefined);
      setReplayMode(true);
      setPlaying(false);
      setReplayCursor(index);
    });
  }, []);

  const handleReplayRestart = useCallback(() => {
    startTransition(() => {
      setSelectedAtomId(undefined);
      setReplayMode(true);
      setReplayCursor(0);
      setPlaying(true);
    });
  }, []);

  const handleReplayTogglePlay = useCallback(() => {
    startTransition(() => {
      setSelectedAtomId(undefined);
      if (!replayMode || replayCursor >= activeEvents.length - 1) {
        setReplayMode(true);
        setReplayCursor(0);
        setPlaying(true);
        return;
      }
      setPlaying((current) => !current);
    });
  }, [activeEvents.length, replayCursor, replayMode]);

  /*
   * "Live" means "follow the execution I am looking at". When the open run is
   * itself live, resuming must stay on it (and jump to its newest event);
   * otherwise it has to land on the run that is executing right now — not on
   * `filteredSessions[0]`, which is the newest *start* and therefore never a
   * resumed run, so a Live click used to dead-end on another finished run
   * while the executing one kept running. Either way the atom selection is
   * cleared, which is what puts the canvas pulse back on the executing atom.
   *
   * The jump stays inside the selected agent: `liveSessionKeys` and the pool
   * are both agent-scoped, so pressing Live with nothing running here must not
   * open a run whose row this list does not show.
   */
  const handleReplayExit = useCallback(() => {
    startTransition(() => {
      const targetSession =
        activeSession && promptExecuting
          ? activeSession
          : selectScopeFallbackRun(
              selectVisibleRunHistory(
                filteredSessions,
                Date.now(),
                runHistoryHours,
                liveSessionKeys,
              ),
              liveSessionKeys,
              (session) =>
                promptRunsBySession.get(session.key)?.at(-1)?.start ??
                session.start,
            );
      if (!targetSession) {
        return;
      }
      const targetPromptRuns =
        promptRunsBySession.get(targetSession.key) ?? [];
      const targetPromptRun = targetPromptRuns.at(-1);
      const targetEvents =
        targetPromptRun?.events ?? targetSession.events ?? activeEvents;
      setActiveSessionKey(targetSession.key);
      setActivePromptRunKey(targetPromptRun?.key || "");
      setSelectedEventId(targetEvents.at(-1)?.id || "");
      setSelectedAtomId(undefined);
      setPlaying(false);
      setReplayMode(false);
      setReplayCursor(Math.max(0, targetEvents.length - 1));
    });
  }, [
    activeEvents,
    activeSession,
    filteredSessions,
    liveSessionKeys,
    promptExecuting,
    promptRunsBySession,
    runHistoryHours,
  ]);

  // Widening the window is usually pure filtering over already-loaded
  // sessions. When the service only shipped the previous window (or says it
  // truncated older history), widening it also re-subscribes for a snapshot
  // that reaches further back; the stream commits it in one transition.
  const handleLoadMoreRunHistory = useCallback(() => {
    // A wider truncated window re-subscribes for a full snapshot. Until `ready`
    // lands the list is unchanged and `historyTruncated` is still true, so a
    // second click (or the scroll sentinel) would double the window again and
    // open a second subscription. Keep the one request in flight.
    if (reloadingRef.current) {
      return;
    }
    const next = Math.min(
      historyTruncated && runHistoryHours < maxStreamWindowHours
        ? runHistoryHours * 2
        : nextRunHistoryVisibleHours(filteredSessions, now, runHistoryHours),
      maxStreamWindowHours,
    );
    if (next <= runHistoryHours) {
      return;
    }
    setRunHistoryHours(next);
    if (next > streamWindowHoursRef.current) {
      // The next snapshot is a superset of what is on screen: drop the cursor
      // (a tail replay would only add new events) and the snapshot key (the
      // server must not answer `reset-same` for a narrower window).
      streamWindowHoursRef.current = next;
      resumeCursorRef.current = "";
      snapshotKeyRef.current = "";
      forceSnapshotRef.current = true;
      reloadingRef.current = true;
      setReloadingEvents(true);
      setStreamEpoch((current) => current + 1);
    }
  }, [filteredSessions, historyTruncated, now, runHistoryHours]);

  /**
   * The console is deliberately between snapshots: a restart is waiting for
   * the successor process to bind the port, or a forced snapshot is in flight.
   * Neither is a dropped connection, so the header must not say `offline`.
   */
  const reconnecting = restarting || reloadingEvents;

  // Manual "load latest" for RUN HISTORY: drop the resume cursor and
  // re-subscribe the stream so the server answers with the full snapshot it
  // currently holds. A historical session that resumed execution but whose
  // new events never made it over a broken stream reappears with its real
  // live status, and the list otherwise catches up with everything the
  // recorder has written since the page loaded.
  const handleReloadLatestEvents = useCallback(() => {
    if (reloadingEvents) {
      return;
    }
    reloadingRef.current = true;
    setReloadingEvents(true);
    resumeCursorRef.current = "";
    forceSnapshotRef.current = true;
    setStreamEpoch((current) => current + 1);
  }, [reloadingEvents]);

  /*
   * Sync budget. One timeout, armed only while the console is actually
   * syncing — no interval, so an idle console costs nothing. When it fires the
   * stream effect closes its EventSource, which stops the appending, the
   * re-derivation and the memory growth. A spent window is terminal for this
   * page: changing the cap does not lift it, and the header chip is no longer
   * a button. Only a fresh load (or a restarted service, which reloads the
   * console) starts a new window with a new `syncStartedAt`.
   */
  useEffect(() => {
    if (isDemo || syncStopped) {
      return undefined;
    }
    const delay = getSyncStopDelay(syncStartedAt, maxSyncHours, Date.now());
    if (delay === null) {
      // No cap configured: nothing to arm, and a spent window stays spent.
      return undefined;
    }
    if (delay <= 0) {
      setSyncStopped(true);
      return undefined;
    }
    const timer = window.setTimeout(() => setSyncStopped(true), delay);
    return () => window.clearTimeout(timer);
  }, [isDemo, maxSyncHours, syncStartedAt, syncStopped]);

  const headerNavActions: ReadonlyArray<HeaderNavAction> = [
    {
      id: "import",
      label: "Import run",
      icon: FileInput,
      run: () => fileInputRef.current?.click(),
    },
    {
      id: "export",
      label: "Export run",
      icon: Download,
      disabled: !activeSession,
      run: exportTrace,
    },
    {
      id: "clear",
      label: "Clear local events",
      icon: Trash2,
      danger: true,
      run: () => {
        void clearEvents();
      },
    },
    {
      id: "restart",
      label: "Restart service",
      icon: RefreshCw,
      run: requestRestartDashboard,
    },
  ];

  return (
    <main
      className="studio-shell"
      data-history-truncated={historyTruncated ? "true" : "false"}
      data-history-window={runHistoryHours}
    >
      <header className="studio-header">
        <div className="studio-brand">
          <span className="brand-mark">
            <Boxes />
          </span>
          <div className="studio-brand__copy">
            <span className="studio-brand__title">
              <strong>ASTRO</strong>
              <span className="studio-brand__version">{`v${appVersion}`}</span>
            </span>
            <small>AGENT STATE TRACE &amp; RUNTIME OBSERVATIONS</small>
          </div>
          <div className="menu-control" ref={menuControlRef}>
            <IconAction
              ref={menuToggleRef}
              label="追踪操作"
              onClick={() => setMenuOpen((current) => !current)}
              aria-expanded={menuOpen}
              className={menuOpen ? "is-active" : ""}
            >
              <SlidersHorizontal />
            </IconAction>
            {menuOpen ? (
              <div className="action-menu">
                <HeaderNavActions
                  actions={headerNavActions}
                  onSelect={() => closeMenu()}
                />
              </div>
            ) : null}
          </div>
        </div>
        <div className="studio-header__controls">
          {/* The picker shows the agent name and a chevron, so "切换智能体平台"
              was a hover card that only restated the control. */}
          <div>
            <AgentSelect
              liveAgents={liveAgentIds}
              value={agentId}
              onChange={(nextAgent) => {
                // Switching agents re-filters run history and re-projects
                // the whole flow for large sessions; keep the picker
                // responsive by treating the derived work as a transition.
                startTransition(() => {
                  setAgentId(nextAgent);
                  // Another agent starts at the configured default range:
                  // keeping a window the previous agent needed would
                  // silently load a different amount of history.
                  setRunHistoryHours(historyRangeHours);
                  if (nextAgent !== OTHERS_AGENT_ID) {
                    setPlatformId(nextAgent);
                  }
                  // The open run belongs to the scope just left, so the
                  // selection is dropped. If the new agent has a message
                  // executing right now, land on it instead of the newest
                  // finished run: a resumed run may have started days ago
                  // and would otherwise be missed, leaving the footer
                  // Live button dark while the agent is in fact running.
                  const scoped = filterSessionsByAgent(
                    sessions,
                    nextAgent,
                    configuredSources,
                  );
                  const scopedLiveKeys = scopeLiveRunIndex(
                    sessions,
                    machineLiveKeys,
                    scoped,
                  ).keys;
                  const fallback = selectScopeFallbackRun(
                    selectVisibleRunHistory(
                      scoped,
                      Date.now(),
                      runHistoryHours,
                      scopedLiveKeys,
                    ),
                    scopedLiveKeys,
                    (session) =>
                      promptRunsBySession.get(session.key)?.at(-1)?.start ??
                      session.start,
                  );
                  setActiveSessionKey(fallback?.key || "");
                  setActivePromptRunKey("");
                  setSelectedEventId("");
                  setSelectedAtomId(undefined);
                  setReplayMode(false);
                  setPlaying(false);
                });
              }}
            />
          </div>
          <div className="canvas-view-switch" role="group" aria-label="画布视图">
            <IconAction
              label="Agent 记录视图"
              className={activeView === "payload" ? "is-active" : ""}
              aria-pressed={activeView === "payload"}
              onClick={() => setActiveView("payload")}
            >
              <Bot />
            </IconAction>
            <IconAction
              label="拓扑视图"
              className={activeView === "topology" ? "is-active" : ""}
              aria-pressed={activeView === "topology"}
              onClick={() => setActiveView("topology")}
            >
              <Network />
            </IconAction>
            <IconAction
              label="轨迹视图"
              className={activeView === "trajectory" ? "is-active" : ""}
              aria-pressed={activeView === "trajectory"}
              onClick={() => {
                setActiveView("trajectory");
                setTrajectoryMounted(true);
              }}
            >
              <ListTree />
            </IconAction>
          <IconAction
            label="原子化规则"
            onClick={() => {
              // Carry the currently selected agent (or its topology platform
              // when "Others" has no platform) so the rule page opens on the
              // source the reader is actually looking at, not the default.
              const agentParam =
                agentId !== OTHERS_AGENT_ID ? agentId : platformId;
              window.open(
                `./mapping/?agent=${encodeURIComponent(agentParam)}`,
                "_blank",
                "noopener",
              );
            }}
          >
              <Grid2X2 />
            </IconAction>
          </div>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.jsonl,application/json,application/x-ndjson"
          hidden
          onChange={(event) => {
            void importTrace(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        <div
          className="studio-header__actions"
          id={headerNavMenuId}
          ref={navMenuRef}
          data-open={navMenuOpen}
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Search history"
            aria-haspopup="dialog"
            aria-pressed={historySearchOpen}
            className={cn(
              "history-search-trigger",
              historySearchOpen && "is-active",
            )}
            onClick={() => {
              setHistorySearchOpen(true);
              setNavMenuOpen(false);
            }}
          >
            <Search data-icon="inline-start" />
            <span>Search history</span>
            <kbd aria-hidden="true">⌘ + K</kbd>
          </Button>
          {reconnecting ? (
            // Between snapshots: the successor process is booting, or the
            // forced snapshot is in flight. This is not a dropped connection —
            // showing `offline` here made a successful restart look like a
            // failure for the ~8 s the new process needs to answer.
            <span
              className="run-status status-waiting"
              title={
                restarting
                  ? "正在重启本地服务，完成后会自动按当前筛选重新加载消息列表"
                  : "正在重新加载事件快照…"
              }
            >
              <i />
              {restarting ? "restarting" : "reloading"}
            </span>
          ) : syncStopped ? (
            // The spent window is terminal for this page: the chip is a status
            // report, not a button. Only a fresh load (or a restarted service,
            // which reloads the console) starts a new sync window.
            <span
              className="run-status status-paused"
              title={`已达最长同步时长（${getMaxSyncLabel(maxSync)}），已停止接收新事件 · 刷新页面或重启本地服务后重新开始`}
            >
              <i />
              paused
            </span>
          ) : (
            <span
              className={cn(
                "run-status",
                connected
                  ? "status-complete"
                  : everConnected || isDemo
                    ? "status-offline"
                    : "status-waiting",
              )}
              title={
                connected
                  ? `事件流已连接 · 最新事件 ${
                      lastEventAt ? formatRunDate(lastEventAt) : "尚无"
                    }`
                  : everConnected
                    ? "事件流已断开，列表可能不是最新的"
                    : "正在连接事件流…"
              }
            >
              <i />
              {connected
                ? lastEventAt
                  ? `synced ${formatClock(lastEventAt).slice(0, 8)}`
                  : "accepted"
                : isDemo
                  ? "demo"
                  : everConnected
                    ? "offline"
                    : "connecting"}
            </span>
          )}
          {/* Not rendered — not just hidden — below the header breakpoint: a
              CSS-hidden trigger would leave its open popover orphaned on a
              resize. The nav panel keeps the restart action. */}
          {headerNavCollapsed ? null : (
            <ServiceStatus
              service={service}
              connected={connected}
              error={serviceError}
              restarting={restarting}
              syncPaused={syncStopped}
              onChangeDataRoot={changeDataRoot}
              onRestart={requestRestartDashboard}
            />
          )}
          {/* One row of icon controls on desktop; kept as a group so the
              collapsed nav panel does not stack them one per line. The
              repository link closes the row — it is the only control that
              leaves the console, so it owns the far right edge. */}
          <div className="header-icon-group">
            <IconAction
              label="原子与连线指南"
              className={cn("header-guide-trigger", guideOpen && "is-active")}
              onClick={() => setGuideOpen(true)}
            >
              <CircleHelp />
            </IconAction>
            <SettingsDialog
              activeView={activeView}
              chimeStyle={chimeStyle}
              consoleOpen={consoleOpen}
              deepView={deepView}
              historyOpen={historyOpen}
              historyRange={historyRange}
              liveView={liveFilter}
              maxSync={maxSync}
              retentionScope={service?.dataRoot || ""}
              perfHud={perfHud}
              questionPanelMode={questionPanelMode}
              retention={retention}
              subagentView={subagentView}
              taskCompletionChime={taskCompletionChime}
              theme={theme}
              onActiveViewChange={(view) => {
                setActiveView(view);
                if (view === "trajectory") {
                  setTrajectoryMounted(true);
                }
              }}
              onConsoleOpenChange={setConsoleOpen}
              onDeepViewChange={setDeepView}
              onHistoryOpenChange={setHistoryOpen}
              onHistoryRangeChange={setHistoryRange}
              onLiveViewChange={setLiveFilter}
              onMaxSyncChange={setMaxSync}
              onPerfHudChange={setPerfHud}
              onQuestionPanelModeChange={changeQuestionPanelMode}
              onRetentionChange={setRetention}
              onRetentionPreview={handleRetentionPreview}
              onRetentionPrune={handleRetentionPrune}
              onSubagentViewChange={changeSubagentView}
              onTaskCompletionChimeChange={setTaskCompletionChime}
              onChimeStyleChange={setChimeStyle}
              onThemeChange={setTheme}
            />
            <ThemeSwitcher theme={theme} onChange={setTheme} />
            <RepositoryLink />
          </div>
          <div className="nav-menu__group">
            <HeaderNavActions
              actions={headerNavActions}
              onSelect={() => setNavMenuOpen(false)}
            />
          </div>
        </div>
        <IconAction
          ref={navToggleRef}
          label={navMenuOpen ? "关闭导航菜单" : "打开导航菜单"}
          className={cn("studio-header__nav-toggle", navMenuOpen && "is-active")}
          aria-expanded={navMenuOpen}
          aria-controls={headerNavMenuId}
          onClick={() =>
            navMenuOpen ? closeNavMenu(true) : setNavMenuOpen(true)
          }
        >
          {navMenuOpen ? <X /> : <Menu />}
        </IconAction>
      </header>

      {demoOptIn && isDemo ? (
        /* A production build renders the sample run only because the reader
           explicitly asked for it with ?demo=1 — make that unmistakable, or
           the sample would look indistinguishable from captured evidence. */
        <div className="studio-shell__sample-banner" role="status">
          <span className="studio-shell__sample-banner__eyebrow">
            示例数据
          </span>
          <span>
            当前展示的是本地示例会话（<code>?demo=1</code>），不是捕获到的真实
            Agent 运行。
          </span>
        </div>
      ) : null}

      <section
        className={cn(
          "studio-workspace",
          !historyOpen && "is-left-collapsed",
          !consoleOpen && "is-right-collapsed",
          payloadView && "is-payload-view",
          mappingView && "is-mapping-view",
        )}
        onTransitionEnd={(event) => {
          if (event.propertyName === "grid-template-columns") {
            window.dispatchEvent(new Event("resize"));
          }
        }}
      >
        <aside className="history-column">
          <PanelToggle
            expanded={historyOpen}
            onToggle={() => setHistoryOpen((current) => !current)}
            side="left"
          />
          {historyOpen ? (
            <div className="history-pane">
              <RunHistory
                sessions={visibleSessions}
                activeKey={activeSession?.key || ""}
                activePromptRunKey={activePromptRun?.key || ""}
                demoError={demoError}
                gitInfo={gitInfo}
                isDemo={isDemo}
                liveFilter={liveFilter}
                liveKeys={liveSessionKeys}
                now={now}
                promptRunsBySession={promptRunsBySession}
                canLoadMore={canLoadMoreHistory}
                initialLoading={!eventsLoaded && !isDemo}
                onLoadMore={handleLoadMoreRunHistory}
                onReloadLatest={handleReloadLatestEvents}
                onToggleLiveFilter={() => setLiveFilter((current) => !current)}
                rangeLabel={historyRangeLabel}
                reloading={reloadingEvents}
                onSelect={selectSession}
                subagentMessageGraph={subagentMessageGraph}
              />
            </div>
          ) : (
            <span className="panel-rail-label">RUNS</span>
          )}
        </aside>

        {/* One "icon AgentName n events" caption and one agent-header block,
            shared by the canvas toolbar and the trajectory header. */}
        {(() => {
          const platformLabel = getAtomPlatformConfig(platformId).label;
          // The record header names whether the open session is the main or a
          // delegated sub-agent; the trajectory header already carries its own
          // MAIN / SUB AGENT badge on the right, so it skips this tag.
          const recordRole =
            activeAgentSummary?.identity.role === "subagent" ? "subagent" : "main";
          const recordRoleTag =
            activeView === "trajectory" || !activeAgentSummary ? null : (
              <span
                className="agent-role-tag"
                data-agent-role={recordRole}
                title={
                  recordRole === "subagent"
                    ? "当前查看的是 SUB AGENT 会话"
                    : "当前查看的是 MAIN 主 Agent 会话"
                }
              >
                {recordRole === "subagent" ? "SUB" : "MAIN"}
              </span>
            );
          const agentLine = (
            <span
              className="toolbar-summary__agent-line"
              title={`产生当前记录的 Agent · ${platformLabel} · ${activeEvents.length} events`}
            >
              {recordRoleTag}
              {activeAgentSummary?.identity.role === "subagent" &&
              activeAgentSummary.identity.parentSessionKey ? (
                <button
                  className="toolbar-back-main"
                  onClick={() =>
                    selectSession(
                      activeAgentSummary.identity.parentSessionKey ?? "",
                    )
                  }
                  title={`回到 MAIN · ${activeAgentSummary.parent?.name ?? "主 Agent"}`}
                  type="button"
                >
                  ← 回到 MAIN
                </button>
              ) : null}
              <PlatformIcon platform={platformId} width={11} height={11} />
              <span className="toolbar-summary__agent-name">{platformLabel}</span>
              <span className="toolbar-summary__agent-sep" aria-hidden="true">
                ·
              </span>
              <span className="toolbar-summary__agent-events">
                {activeEvents.length} events
              </span>
            </span>
          );
          const agentHeaderBlock =
            activeSession && activeAgentSummary ? (
              <div
                aria-label="Agent 会话信息"
                className="agent-header-block"
                data-agent-role={activeAgentSummary.identity.role}
              >
                <div className="agent-header-block__identity">
                  <span
                    className="toolbar-agent-badge"
                    data-agent-role={activeAgentSummary.identity.role}
                  >
                    {activeAgentSummary.identity.role === "subagent" ? (
                      <GitFork aria-hidden="true" />
                    ) : (
                      <Bot aria-hidden="true" />
                    )}
                    <span>
                      {activeAgentSummary.identity.role === "subagent"
                        ? "SUB AGENT"
                        : "MAIN"}
                    </span>
                  </span>
                  <span className="toolbar-summary__stream-text">
                    {activeAgentSummary.identity.name}
                    {activeAgentSummary.identity.handle
                      ? ` · ${activeAgentSummary.identity.handle}`
                      : ""}
                  </span>
                  {activeAgentState ? (
                    <span
                      className="toolbar-agent-status"
                      data-state={activeAgentState.state}
                      title={activeAgentState.title}
                    >
                      {activeAgentState.short}
                    </span>
                  ) : null}
                </div>
                <div className="agent-header-block__row">
                  <AgentContextBar
                    onOpenSession={(key) => selectSession(key)}
                    summary={activeAgentSummary}
                  />
                  <AgentScopeSelect
                    activeSessionKey={activeSession.key}
                    onSelect={(key) => selectSession(key)}
                    targets={agentScopeTargets}
                  />
                </div>
              </div>
            ) : (
              <div className="agent-header-block">
                <div className="toolbar-summary__stream">
                  <Radio size={11} aria-hidden="true" />
                  <span className="toolbar-summary__stream-text">
                    {!eventsLoaded && !isDemo
                      ? "正在载入捕获事件…"
                      : "No captured events"}
                  </span>
                </div>
              </div>
            );
          return (
        <section
          className={cn(
            "canvas-column relative grid min-h-0 min-w-0",
            activeView === "trajectory"
              ? "grid-rows-[minmax(0,1fr)_62px]"
              : "grid-rows-[48px_minmax(0,1fr)_62px]",
            payloadView && "is-payload-view",
            mappingView && "is-mapping-view",
          )}
        >
          {activeView === "trajectory" ? null : (
          <div className="canvas-toolbar flex min-w-0 flex-col justify-center gap-1 border-b border-[var(--line)] px-2.5 py-0">
            <div className="toolbar-row flex min-w-0 items-center gap-2">
              {payloadView ? (
                <button
                  aria-expanded={!payloadRailCollapsed}
                  aria-label={payloadRailCollapsed ? "展开事件栏" : "折叠事件栏"}
                  className="payload-surface__rail-toggle"
                  onClick={togglePayloadRail}
                  title={payloadRailCollapsed ? "展开事件栏" : "折叠事件栏"}
                  type="button"
                >
                  {payloadRailCollapsed ? (
                    <PanelLeftOpen aria-hidden="true" />
                  ) : (
                    <PanelLeftClose aria-hidden="true" />
                  )}
                </button>
              ) : null}
              <div className="toolbar-summary flex min-w-0 flex-none flex-col">
                <div className="toolbar-summary__title">
                  <span className="eyebrow">{activeViewEyebrows[activeView]}</span>
                  <strong>
                    {selectedAtom?.label ||
                      (activeView === "payload"
                        ? "Agent 记录 · 当前流程"
                        : activeView === "topology"
                          ? "执行拓扑 · 运行时原子"
                          : "原子化规则 · 映射引擎")}
                  </strong>
                </div>
                {agentLine}
              </div>
              {/* The message stepper and Agent / Preview / Code reading live
                  in this top toolbar, not in a second header inside the record.
                  The summary above takes only the width its content needs. */}
              {payloadView ? (
                <div className="toolbar-payload-head">
                  {/* Same producing-agent pill and Agent / Preview / Code
                      reading as the main branch's AGENT RECORD header. */}
                  <span
                    className="payload-surface__agent"
                    title={`产生当前记录的 Agent · ${getAtomPlatformConfig(platformId).label}`}
                  >
                    <PlatformIcon
                      platform={platformId}
                      width={20}
                      height={20}
                    />
                    <span className="payload-surface__agent-name">
                      {getAtomPlatformConfig(platformId).label}
                    </span>
                  </span>
                  <MessageStepper
                    activeKey={activePromptRun?.key || ""}
                    onStep={stepPromptRun}
                    runs={activePromptRuns}
                  />
                  <ToggleGroup
                    aria-label="Payload view"
                    className="prompt-input__mode"
                    onValueChange={(value) => {
                      if (value) {
                        setPayloadViewMode(value as PayloadViewMode);
                      }
                    }}
                    spacing={0}
                    type="single"
                    value={payloadViewMode}
                    variant="outline"
                  >
                    <ToggleGroupItem aria-label="Agent data view" value="agent">
                      <Bot data-icon="inline-start" />
                      <span className="prompt-input__mode-label">Agent</span>
                    </ToggleGroupItem>
                    <ToggleGroupItem aria-label="Preview as markdown" value="preview">
                      <Eye data-icon="inline-start" />
                      <span className="prompt-input__mode-label">Preview</span>
                    </ToggleGroupItem>
                    <ToggleGroupItem aria-label="View raw code" value="code">
                      <Code2 data-icon="inline-start" />
                      <span className="prompt-input__mode-label">Code</span>
                    </ToggleGroupItem>
                  </ToggleGroup>
                  {payloadViewMode === "agent" && agentSplitPanes.length > 0 ? (
                    <div className="payload-surface__header-functions">
                      <button
                        aria-expanded={Boolean(headerFunctionAnchor)}
                        aria-label="打开右侧功能"
                        className={cn(
                          "payload-surface__rail-toggle is-header-function",
                          headerFunctionAnchor && "is-active",
                        )}
                        onClick={(event) => {
                          if (headerFunctionAnchor) {
                            setHeaderFunctionAnchor(null);
                          } else {
                            const rect =
                              event.currentTarget.getBoundingClientRect();
                            setHeaderFunctionAnchor({
                              x: rect.left,
                              y: rect.bottom + 6,
                            });
                          }
                        }}
                        type="button"
                      >
                        <ListTodo aria-hidden="true" />
                        <span>功能</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div className="toolbar-actions ml-auto flex flex-none items-center gap-1.5">
                {activeView === "topology" ? (
                  <IconAction
                    label={deepView ? "仅显示运行时原子" : "显示全部原子"}
                    aria-pressed={deepView}
                    className={deepView ? "is-active" : ""}
                    onClick={() => setDeepView((current) => !current)}
                  >
                    <Sparkles />
                  </IconAction>
                ) : null}
                {payloadView &&
                payloadViewMode === "agent" &&
                agentSplitPanes.length > 0 ? (
                  <button
                    aria-expanded={!agentSplitCollapsed}
                    aria-label={
                      agentSplitCollapsed ? "展开右侧分栏" : "收起右侧分栏"
                    }
                    className="payload-surface__rail-toggle is-header-split-toggle"
                    onClick={toggleAgentSplit}
                    type="button"
                  >
                    {agentSplitCollapsed ? (
                      <PanelRightOpen aria-hidden="true" />
                    ) : (
                      <PanelRightClose aria-hidden="true" />
                    )}
                  </button>
                ) : null}
              </div>
              {headerFunctionAnchor
                ? createPortal(
                    <div
                      className="payload-surface__agent-menu is-portal is-header"
                      style={{
                        top: headerFunctionAnchor.y,
                        left: Math.max(
                          8,
                          Math.min(headerFunctionAnchor.x, window.innerWidth - 232),
                        ),
                      }}
                    >
                      <div className="payload-surface__agent-menu-title">
                        打开功能
                      </div>
                      {agentSplitPanes
                        .filter(
                          (pane) =>
                            pane.kind === "todos" ||
                            pane.kind === "subagents" ||
                            pane.kind === "code",
                        )
                        .map((pane) => (
                          <button
                            className="payload-surface__agent-menu-item"
                            key={pane.id}
                            onClick={() => {
                              functionTabSeqRef.current += 1;
                              setPendingFunctionTab({
                                id: pane.id,
                                seq: functionTabSeqRef.current,
                              });
                              setHeaderFunctionAnchor(null);
                            }}
                            type="button"
                          >
                            {pane.kind === "todos" ? (
                              <ListTodo aria-hidden="true" />
                            ) : pane.kind === "subagents" ? (
                              <GitFork aria-hidden="true" />
                            ) : (
                              <Code2 aria-hidden="true" />
                            )}
                            <span>{pane.title}</span>
                            <em>{pane.name}</em>
                          </button>
                        ))}
                    </div>,
                    document.body,
                  )
                : null}
            </div>
          </div>
          )}

          {questionActionable && activeInteraction && questionFloats ? (
            <InteractionPanel
              className="interaction-panel--floating"
              deviceId={consoleDeviceId}
              key={activeInteraction.request.requestId}
              keyboard
              lockedBy={activeInteraction.lockedBy}
              mode={effectiveQuestionPanelMode}
              onCancel={() =>
                handleInteractionCancel(activeInteraction.request.requestId)
              }
              onModeChange={changeQuestionPanelMode}
              onSend={(answers) =>
                handleInteractionAnswers(
                  activeInteraction.request.requestId,
                  answers,
                )
              }
              pending={Boolean(activeInteraction.pending)}
              request={activeInteraction.request}
              result={activeInteraction.result}
              selections={activeInteraction.selections}
            />
          ) : questionActionable &&
            settlingInteraction &&
            settlingMatchesView &&
            questionFloats ? (
            // The request just closed: same key and position as the open card,
            // so the collapsed/expanded state carries over without a remount
            // flicker while the result is shown and the card slides away.
            <InteractionPanel
              className="interaction-panel--floating interaction-panel--settling"
              deviceId={consoleDeviceId}
              key={settlingInteraction.request.requestId}
              lockedBy={settlingInteraction.lockedBy}
              mode={effectiveQuestionPanelMode}
              onModeChange={changeQuestionPanelMode}
              request={settlingInteraction.request}
              result={settlingInteraction.result}
            />
          ) : null}

          <div className="runtime-canvas-stack relative min-h-0 min-w-0 overflow-hidden">
            <div
              aria-hidden={activeView !== "topology"}
              className={cn(
                "runtime-view-layer pointer-events-none invisible absolute inset-0 min-h-0 min-w-0",
                activeView === "topology" &&
                  "is-active pointer-events-auto visible",
              )}
            >
              <RuntimeCanvas
                  activeAtomId={activeExecutionAtomId}
                  activeEdgeIds={activeTransitionEdges}
                  atomicEvents={atomicProjection.events}                deepView={deepView}
                locateRequest={locateRequest}
                onSelectNode={handleCanvasSelectNode}
                selectedAtomId={currentAtomId}
                topology={harnessFlow}
              />
            </div>
            <div
              aria-hidden={activeView !== "trajectory"}
              className={cn(
                "runtime-view-layer pointer-events-none invisible absolute inset-0 min-h-0 min-w-0",
                activeView === "trajectory" &&
                  "is-active pointer-events-auto visible",
              )}
            >
              {trajectoryMounted ? (
                <TrajectoryView
                  atomNodes={harnessFlow.nodes}
                  atomicEvents={atomicProjection.events}
                  nodes={flow.nodes}
                  events={displayedEvents}
                  locateRequest={trajectoryLocateRequest}
                  selectedAtomId={currentAtomId}
                  selectedEventId={selectedEventId || ""}
                  selectedNodeId={selectedNodeId}
                  canLocateSelection={Boolean(locateAtomId && locateAtomEvent)}
                  onLocateSelection={locateTrajectorySelection}
                  onLocatePartner={handleLocatePairPartner}
                  onSelect={handleTrajectorySelect}
                  agentLine={agentLine}
                  agentInfo={agentHeaderBlock}
                />
              ) : null}
            </div>
            <div
              aria-hidden={activeView !== "payload"}
              className={cn(
                "runtime-view-layer pointer-events-none invisible absolute inset-0 min-h-0 min-w-0",
                activeView === "payload" &&
                  "is-active pointer-events-auto visible",
              )}
            >
              {activeView === "payload" ? (
                <PayloadSurface
                  agentRunDurationMs={payloadRunDurationMs}
                  agentRunExecuting={executingLive}
                  agentRunState={payloadRunState}
                  agentSummary={activeAgentSummary}
                  apiBase={apiBase}
                  document={payloadDocument}
                  followAvailable={payloadFollowAvailable}
                  following={payloadFollowing}
                  label="AGENT RECORD"
                  loading={!eventsLoaded && !isDemo}
                  locateRequest={payloadLocateRequest}
                  onFollowingChange={handlePayloadFollowingChange}
                  onOpenSession={openAgentSession}
                  onReturnToBottom={handlePayloadReturnToBottom}
                  onSelectAtom={handlePayloadSelectEvent}
                  selectedEventId={selectedEventId || ""}
                  statusBySessionKey={subagentStatusByKey}
                  subagentGraph={subagentMessageGraph}
                  viewMode={payloadViewMode}
                  onViewModeChange={setPayloadViewMode}
                  agentSplitPanes={agentSplitPanes}
                  agentSplitMessageKey={agentSplitMessageKey}
                  agentSplitDefaultPaneId={agentSplitDefaultPaneId}
                  messageKey={activePromptRun?.key ?? null}
                  railCollapsed={payloadRailCollapsed}
                  splitCollapsed={agentSplitCollapsed}
                  onSplitCollapsedChange={setAgentSplitCollapsedPersisted}
                  pendingFunctionTab={pendingFunctionTab}
                />
              ) : null}
            </div>
            <div
              aria-hidden={activeView !== "mapping"}
              className={cn(
                "runtime-view-layer pointer-events-none invisible absolute inset-0 min-h-0 min-w-0",
                activeView === "mapping" &&
                  "is-active pointer-events-auto visible",
              )}
            >
              {mappingView ? (
                <MappingRulesView
                  apiBase={apiBase}
                  joinApi={joinApi}
                  sources={agentOptions.map((option) => ({
                    id: option.id,
                    label: option.label,
                  }))}
                  onNotice={mappingNotice}
                  onEffectiveMapChange={setEffectiveEventAtomMap}
                />
              ) : null}
            </div>
          </div>

          {!payloadView && !mappingView ? (
            <ReplayFooter
              events={activeEvents}
            cursor={replayCursor}
            live={liveActive}
            liveRun={liveSessionKeys.size > 0}
            playing={playing}
            speed={replaySpeed}
            onSeek={handleReplaySeek}
            onRestart={handleReplayRestart}
            onTogglePlay={handleReplayTogglePlay}
            onSpeedChange={setReplaySpeed}
            onExit={handleReplayExit}
              todos={latestTodoList(activeEvents)}
              agentFlowSummary={activeFlowSummary}
              activeAgentSummary={activeAgentSummary}
              subagentStatusByKey={subagentStatusByKey}
              onOpenAgentSession={openAgentSession}
            />
          ) : null}
        </section>
          );
        })()}

        <aside className="log-column">
          <PanelToggle
            expanded={consoleOpen}
            onToggle={() => setConsoleOpen((current) => !current)}
            side="right"
          />
          {consoleOpen ? (
            <>
              <AtomicLog
                events={activeEvents}
                platformId={platformId}
                visibleEventCount={displayedEvents.length}
                runningEventId={
                  executingLive && pendingEvent ? pendingEvent.id : ""
                }
                live={liveActive}
                selectedEventId={selectedEventId || ""}
                locateRequest={logLocateRequest}
                queryResetToken={logQueryResetToken}
                onSelect={handleLogSelect}
                onLocatePartner={handleLocatePairPartner}
                canLocateSelectedAtom={Boolean(currentAtomId)}
                onLocateSelectedAtom={handleLogLocateAtom}
                subagentMessageGraph={subagentMessageGraph}
              />
              <TraceInspector
                activeTab={inspectorTab}
                apiBase={apiBase}
                onOpenPayloadView={() => setActiveView("payload")}
                node={selectedNode}
                event={selectedEvent}
                atom={selectedAtom}
                index={selectedEventIndex}
                onActiveTabChange={setInspectorTab}
                matchedQuestion={matchedQuestionInteraction}
                answerDrafts={questionAnswerDrafts}
                onAnswerDraftChange={(question, text) =>
                  setQuestionAnswerDrafts((current) => ({
                    ...current,
                    [question]: text,
                  }))
                }
                onAnswerQuestion={handleQuestionAnswer}
                onCancelQuestion={handleInteractionCancel}
                questionActionable={questionActionable}
                questionPanelMode={questionPanelMode}
                onQuestionPanelModeChange={changeQuestionPanelMode}
                questionDocked={questionDocked}
                settledQuestion={
                  settlingMatchesView ? settlingInteraction : null
                }
              />
            </>
          ) : (
            <span className="panel-rail-label">EVENTS</span>
          )}
        </aside>
      </section>

      <AtomGuide
        open={guideOpen}
        onOpenChange={setGuideOpen}
        platformId={platformId}
        onLocate={focusAtom}
      />
      {historySearchMounted ? (
        <Suspense
          fallback={
            <div
              aria-live="polite"
              className="history-search history-search--pending"
              role="status"
            >
              <span>
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                正在打开搜索…
              </span>
            </div>
          }
        >
          <LazyHistorySearch
            defaultAgent={agentId}
            defaultRange={historyRange}
            open={historySearchOpen}
            onOpenChange={setHistorySearchOpen}
            onSelect={selectHistorySearchResult}
            promptRunsBySession={promptRunsBySession}
            sessions={sessions}
          />
        </Suspense>
      ) : null}
      <ConsoleNotices notices={notices} onDismiss={dismissNotice} />
      <Dialog open={restartConfirmOpen} onOpenChange={setRestartConfirmOpen}>
        <DialogContent className="restart-dialog">
          <DialogHeader>
            <DialogTitle>重启本地服务</DialogTitle>
            <DialogDescription>
              重启本地 ASTRO 服务？端口保持不变，完成后事件流会自动重连并重新加载。
            </DialogDescription>
          </DialogHeader>
          <div className="restart-dialog__actions">
            <Button
              onClick={() => setRestartConfirmOpen(false)}
              size="sm"
              type="button"
              variant="outline"
            >
              取消
            </Button>
            <Button
              autoFocus
              className="restart-dialog__confirm"
              disabled={restarting}
              onClick={() => {
                setRestartConfirmOpen(false);
                void restartDashboard();
              }}
              size="sm"
              title="重启本地服务"
              type="button"
            >
              <RefreshCw
                data-icon="inline-start"
                className={restarting ? "animate-spin" : ""}
              />
              {restarting ? "正在重启…" : "重启"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}
