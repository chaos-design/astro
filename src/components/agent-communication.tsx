import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleSlash,
  CircleX,
  Clock3,
  GitFork,
  LoaderCircle,
  X,
} from "lucide-react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { agentReturnState } from "@/components/agent-scope-switcher";
import {
  describeSubagentFanout,
  sessionAgentSummary,
  type MessageDataPass,
  type SessionAgentSummary,
  type SubagentMessageGraph,
  type SubagentMessageLink,
} from "@/lib/subagent-messages";
import { formatLogSequence } from "@/lib/trace-model";
import type { TraceRunStatus } from "@/types/trace";
import { cn } from "@/lib/utils";

function passSnippet(
  pass: MessageDataPass | null,
  pending = false,
  max = 120,
): string {
  if (!pass) {
    return pending ? "等待返回（未捕获 SubagentStop）" : "未捕获";
  }
  const source = pass.text ?? pass.fields[0]?.value ?? "";
  const flat = source.replace(/\s+/g, " ").trim();
  if (!flat) {
    return pending ? "等待返回" : "仅捕获到归因键";
  }
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function shortSessionId(id: string): string {
  const value = id.trim();
  if (value.length <= 20) {
    return value;
  }
  return `${value.slice(0, 12)}…${value.slice(-6)}`;
}

/** Compact FAN-IN position for the tag chips; a pending child has no index
 *  yet, so the chip says PENDING instead of the long explanatory sentence. */
function faninPosition(item: SubagentMessageLink): string {
  return item.returned && item.fanin
    ? `${item.fanin.index}/${item.fanin.total}`
    : "PENDING";
}

/** State glyph + short label of a delegated child. The wording comes from the
 *  shared `runStatusLabels` table via `agentReturnState`, and the optional
 *  display status is the same value RUN HISTORY and the Agent view read, so
 *  the card, its detail and its messages can never disagree. */
function stateVisual(
  link: SubagentMessageLink,
  statusBySessionKey?: ReadonlyMap<string, TraceRunStatus>,
) {
  const state = agentReturnState(
    link,
    link.childSessionKey
      ? statusBySessionKey?.get(link.childSessionKey)
      : undefined,
  );
  const Icon =
    state.state === "returned"
      ? CheckCircle2
      : state.state === "waiting"
        ? Clock3
        : state.state === "failed"
          ? CircleX
          : state.state === "ended"
            ? CircleSlash
            : LoaderCircle;
  return { ...state, Icon };
}

/** Identifier-shaped values (agent handle / session id) get the teal id tone
 *  in the tag chips, matching the session-id highlight style. */
function looksLikeId(value: string): boolean {
  return /^(agent_|sess_|call_)/i.test(value.trim());
}

type PassKind = "out" | "in";

/** Where the captured data side came from, phrased for the expanded detail. */
const PASS_SOURCE_LABEL: Record<MessageDataPass["source"], string> = {
  spawn: "触发载荷",
  "child-prompt": "子 Agent 指令",
  stop: "SubagentStop 载荷",
  "child-reply": "子 Agent 回复",
};

/** One cell of the FAN-OUT / FAN-IN detail form. `core` marks the primary
 *  captured payload, which gets a roomier display area than metadata rows. */
type DetailCell = {
  label: string;
  value: string;
  title?: string;
  core?: boolean;
};

/** Visual character width (CJK counts double), used for row density and
 *  content-driven min / max heights. */
function visualWidth(value: string): number {
  let width = 0;
  for (const char of value) {
    width += char.charCodeAt(0) > 0x2e80 ? 2 : 1;
  }
  return width;
}

/** Column span on a 4-column grid: short → 4 per row, long → 2 per row,
 *  extra-long / core → 1 per row. */
function cellSpan(cell: DetailCell): 1 | 2 | 4 {
  if (cell.core) {
    return 4;
  }
  const width = visualWidth(cell.value);
  if (width <= 20) {
    return 1;
  }
  if (width <= 72) {
    return 2;
  }
  return 4;
}

/** Approximate characters per line for one span, used to size the cell from
 *  its content instead of forcing a fixed height on every field. */
function lineCapacity(span: 1 | 2 | 4): number {
  return span === 1 ? 22 : span === 2 ? 48 : 100;
}

/** Only long content gets expand / collapse. 下发 / 回传 are never folded —
 *  they show their content directly with a content-driven min height and a
 *  capped height that scrolls internally. */
function isFoldable(cell: DetailCell): boolean {
  if (cell.core) {
    return false;
  }
  return visualWidth(cell.value) > 72;
}

function cellStyle(cell: DetailCell, expanded: boolean): CSSProperties {
  const span = cellSpan(cell);
  const lines = Math.max(
    1,
    Math.ceil(visualWidth(cell.value) / lineCapacity(span)),
  );
  if (cell.core) {
    return {
      minHeight: `${Math.min(160, Math.max(76, lines * 20 + 36))}px`,
    };
  }
  if (!isFoldable(cell)) {
    return { minHeight: `${Math.min(96, Math.max(40, lines * 16 + 22))}px` };
  }
  return expanded
    ? { minHeight: `${Math.min(160, Math.max(64, lines * 16 + 24))}px` }
    : { minHeight: "44px" };
}

function DetailField({
  cell,
  expanded,
  onToggle,
}: {
  cell: DetailCell;
  expanded: boolean;
  onToggle: () => void;
}) {
  const span = cellSpan(cell);
  const foldable = isFoldable(cell);
  return (
    <div
      className={cn(
        "agent-flow__cell",
        `is-span-${span}`,
        cell.core && "is-core",
        foldable && "is-foldable",
        expanded && "is-expanded",
      )}
      style={cellStyle(cell, expanded)}
    >
      <div className="agent-flow__cell-head">
        <em>{cell.label}</em>
        {foldable ? (
          <button
            aria-expanded={expanded}
            aria-label={`${expanded ? "收起" : "展开"} ${cell.label}`}
            className="agent-flow__cell-toggle"
            onClick={onToggle}
            title={expanded ? "收起" : "展开"}
            type="button"
          >
            {expanded ? (
              <ChevronUp aria-hidden="true" />
            ) : (
              <ChevronDown aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>
      <div className="agent-flow__cell-value" title={cell.title ?? cell.value}>
        <span className={cn(looksLikeId(cell.value) && "is-id")}>
          {cell.value}
        </span>
      </div>
    </div>
  );
}

/**
 * Inline detail of one selected sub Agent, expanded as a child branch of its
 * card inside the Sub Agents panel (accordion, non-exclusive: several cards
 * may stay open at once). Two tabs — FAN-OUT (下发 · 主 → 子) and FAN-IN
 * (回传 · 子 → 主) — show a 4-column adaptive form whose rows hold 4 / 2 / 1
 * cells by content length, with 2-line folding and expand / collapse, a
 * roomier core payload block, and the sibling group list.
 */
function SubagentDetail({
  item,
  tab,
  siblings,
  statusBySessionKey,
  focusSibling,
  onTabChange,
}: {
  item: SubagentMessageLink;
  tab: PassKind;
  siblings: readonly SubagentMessageLink[];
  statusBySessionKey?: ReadonlyMap<string, TraceRunStatus>;
  focusSibling: (link: SubagentMessageLink, tab: PassKind) => void;
  onTabChange: (tab: PassKind) => void;
}) {
  const pass = tab === "out" ? item.outbound : item.inbound;
  const heading = tab === "out" ? "下发 · 主 → 子" : "回传 · 子 → 主";
  const state = stateVisual(item, statusBySessionKey);
  const text = pass?.text?.replace(/\s+/g, " ").trim() || "";
  // A field that repeats the primary text (e.g. the `error` key mirroring the
  // message) is the same dimension twice — keep the core block, drop the dup.
  const fields = (pass?.fields ?? []).filter(
    (field) => field.value.replace(/\s+/g, " ").trim() !== text,
  );
  const seq = tab === "out" ? item.spawnSequence : item.stopSequence;

  const cells: DetailCell[] = [
    { label: "状态", value: state.short },
    { label: "FAN-OUT", value: describeSubagentFanout(item) },
    { label: "FAN-IN", value: faninPosition(item) },
    { label: "TYPE", value: item.name },
  ];
  if (pass) {
    cells.push({
      label: "来源",
      value: PASS_SOURCE_LABEL[pass.source] ?? pass.source,
    });
  }
  if (item.handle) {
    cells.push({
      label: "AGENT",
      value: item.handle,
      title: `Agent id · ${item.handle}`,
    });
  }
  if (item.childSessionId) {
    cells.push({
      label: "CHILD",
      value: shortSessionId(item.childSessionId),
      title: item.childSessionId,
    });
  }
  if (item.parentSessionId) {
    cells.push({
      label: "PARENT",
      value: shortSessionId(item.parentSessionId),
      title: item.parentSessionId,
    });
  }
  if (seq != null) {
    cells.push({ label: "SEQ", value: `#${seq}` });
  }
  if (pass?.eventId) {
    cells.push({
      label: "EVENT",
      value: shortSessionId(pass.eventId),
      title: pass.eventId,
    });
  }
  // Captured payload fields (description / parentToolUseId / …) sit above the
  // trigger message and the primary 下发 / 回传 payload.
  for (const field of fields.slice(0, 10)) {
    cells.push({
      label: field.label,
      value: field.value,
      title: `${field.label}: ${field.value}`,
    });
  }
  cells.push({
    label: "触发消息",
    value: `${item.parentMessageTitle ?? "未捕获触发消息"}${
      item.spawnSequence ? ` · ${formatLogSequence(item.spawnSequence)}` : ""
    }`,
    title: item.parentMessageTitle ?? undefined,
  });
  if (text) {
    cells.push({ label: heading, value: text, core: true });
  }
  if (!pass) {
    cells.push({
      label: heading,
      value:
        tab === "in" && !item.returned
          ? "等待返回（尚未捕获 SubagentStop）"
          : "未捕获数据",
      core: true,
    });
  }

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const toggleCell = (label: string) =>
    setExpanded((current) => ({ ...current, [label]: !current[label] }));
  const foldableCells = cells.filter(isFoldable);
  const allExpanded =
    foldableCells.length > 0 &&
    foldableCells.every((cell) => expanded[cell.label]);
  const toggleAll = () => {
    const next = !allExpanded;
    const map: Record<string, boolean> = {};
    for (const cell of foldableCells) {
      map[cell.label] = next;
    }
    setExpanded(map);
  };

  const groupRows =
    tab === "out" ? siblings : siblings.filter((link) => link.returned);

  return (
    <div className="agent-flow__detail" role="region" aria-label="Sub Agents 详情">
      <div className="agent-flow__detail-tabs">
        <button
          aria-selected={tab === "out"}
          className={cn("agent-flow__detail-tab", tab === "out" && "is-active")}
          onClick={() => onTabChange("out")}
          role="tab"
          type="button"
        >
          FAN-OUT
        </button>
        <button
          aria-selected={tab === "in"}
          className={cn("agent-flow__detail-tab", tab === "in" && "is-active")}
          onClick={() => onTabChange("in")}
          role="tab"
          type="button"
        >
          FAN-IN
        </button>
        {foldableCells.length > 0 ? (
          <button
            aria-label={allExpanded ? "收起全部" : "展开全部"}
            className="agent-flow__detail-all"
            onClick={toggleAll}
            type="button"
          >
            {allExpanded ? "收起全部" : "展开全部"}
          </button>
        ) : null}
      </div>
      <div className="agent-flow__detail-body">
        <div className="agent-flow__detail-grid">
          {cells.map((cell) => (
            <DetailField
              cell={cell}
              expanded={Boolean(expanded[cell.label])}
              key={cell.label}
              onToggle={() => toggleCell(cell.label)}
            />
          ))}
        </div>
        {groupRows.length > 1 ? (
          <div className="agent-flow__detail-group">
            <div className="agent-flow__detail-group-title">
              {tab === "out" ? "FAN-OUT 同批派发" : "FAN-IN 同批回收"}
            </div>
            {groupRows.map((link) => {
              const s = stateVisual(link, statusBySessionKey);
              return (
                <button
                  className={cn(
                    "agent-flow__detail-sibling",
                    link.key === item.key && "is-active",
                  )}
                  key={link.key}
                  onClick={() => focusSibling(link, tab)}
                  type="button"
                >
                  <s.Icon aria-hidden="true" />
                  <span className="agent-flow__detail-sibling-state">
                    {s.short}
                  </span>
                  <span className="agent-flow__detail-sibling-name">
                    {link.description || link.name}
                  </span>
                  <span className="agent-flow__detail-sibling-pos">
                    {tab === "out"
                      ? describeSubagentFanout(link)
                      : faninPosition(link)}
                  </span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}

const SubagentCard = memo(function SubagentCard({
  item,
  active,
  fallbackSessionKey,
  detailTab,
  statusBySessionKey,
  siblings,
  onOpenSession,
  onClose,
  onSelectDetail,
  onDetailTabChange,
}: {
  item: SubagentMessageLink;
  /** True when this child session is the one currently open. */
  active: boolean;
  /** Landing session when the child has no independent session row. */
  fallbackSessionKey: string;
  /** Which tab is expanded on this card, or null when collapsed. */
  detailTab: PassKind | null;
  statusBySessionKey?: ReadonlyMap<string, TraceRunStatus>;
  siblings: readonly SubagentMessageLink[];
  onOpenSession?: (sessionKey: string) => void;
  onClose?: () => void;
  onSelectDetail: (item: SubagentMessageLink, tab: PassKind) => void;
  onDetailTabChange: (item: SubagentMessageLink, tab: PassKind) => void;
}) {
  const childKey = item.childSessionKey;
  // Every card stays clickable, even while running: with no independent child
  // session the spawn / stop record lives in the parent session, so the click
  // lands there instead of disabling the card.
  const targetKey = childKey ?? item.parentSessionKey ?? fallbackSessionKey;
  const clickable = Boolean(targetKey && onOpenSession);
  const state = stateVisual(item, statusBySessionKey);
  const cardLabel = `${clickable ? "查看子 Agent 消息" : "无独立会话"} · ${item.description || item.name} · ${state.text}`;
  return (
    <li className="agent-comm-item">
      <div className="agent-comm-item__branch">
        <button
          aria-current={active ? "true" : undefined}
          aria-label={cardLabel}
          className={cn("agent-comm-card", active && "is-active")}
          disabled={!clickable}
          onClick={() => {
            // Selecting a card switches the session but keeps the Sub Agents
            // popover open — only the header's close button dismisses it.
            if (targetKey) {
              onOpenSession?.(targetKey);
            }
          }}
          type="button"
        >
          <span
            className={cn("agent-comm-card__avatar", `is-${state.state}`)}
            data-state={state.state}
          >
            <state.Icon
              aria-hidden="true"
              className={state.state === "running" ? "animate-spin" : undefined}
            />
          </span>
          <span className="agent-comm-card__body">
            <span className="agent-comm-card__line">
              <span
                className={cn(
                  "agent-comm-card__state",
                  item.returned ? "is-returned" : "is-pending",
                )}
                data-state={state.state}
              >
                {state.short}
              </span>
              <strong className="agent-comm-card__title">
                {item.description || item.name}
              </strong>
            </span>
            <span className="agent-comm-card__meta">
              <span className="agent-flow-tag is-type">
                <em>TYPE</em>
                <b>{item.name}</b>
              </span>
              {item.handle ? (
                <span
                  className="agent-flow-tag is-id"
                  title={`Agent id · ${item.handle}`}
                >
                  <em>AGENT</em>
                  <b>{item.handle}</b>
                </span>
              ) : null}
              <span className="agent-comm-card__trigger-line">
                <span className="agent-comm-card__meta-item">
                  触发：{item.parentMessageTitle ?? "未捕获"}
                  {item.spawnSequence
                    ? ` · ${formatLogSequence(item.spawnSequence)}`
                    : ""}
                </span>
                {item.parentSessionId ? (
                  <span
                    className="agent-comm-card__parent"
                    title={item.parentSessionId}
                  >
                    父会话 <b>{shortSessionId(item.parentSessionId)}</b>
                  </span>
                ) : null}
              </span>
            </span>
            <span className="agent-comm-card__data">
              <span
                aria-expanded={detailTab === "out"}
                className={cn(
                  "agent-comm-card__pass",
                  "is-out",
                  detailTab === "out" && "is-expanded",
                )}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectDetail(item, "out");
                }}
              >
                ↓ 下发：
                {passSnippet(item.outbound, false, 110)}
              </span>
              <span
                aria-expanded={detailTab === "in"}
                className={cn(
                  "agent-comm-card__pass",
                  "is-in",
                  !item.returned && "is-pending",
                  detailTab === "in" && "is-expanded",
                )}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectDetail(item, "in");
                }}
              >
                ↑ 回传：
                {passSnippet(item.inbound, !item.returned, 110)}
              </span>
            </span>
          </span>
        </button>
        {detailTab ? (
          <SubagentDetail
            focusSibling={onDetailTabChange}
            item={item}
            onTabChange={(tab) => onDetailTabChange(item, tab)}
            siblings={siblings}
            statusBySessionKey={statusBySessionKey}
            tab={detailTab}
          />
        ) : null}
      </div>
    </li>
  );
});

/**
 * The Sub Agents floating panel: one fixed main-agent card as the header,
 * followed by the scrollable task cards. Clicking a task's 下发 / 回传 row
 * expands its FAN-OUT / FAN-IN detail as a child branch of that card —
 * accordion interaction, never mutually exclusive, no nested floating window.
 * Clicking the card itself opens that child session.
 */
export function AgentFlowPopoverBody({
  summary,
  active,
  onOpenSession,
  onClose,
  statusBySessionKey,
}: {
  summary: SessionAgentSummary;
  /** The session currently open — highlights the main card or matching child
   *  card in the list so the reader sees where they are. */
  active?: SessionAgentSummary | null;
  onOpenSession?: (sessionKey: string) => void;
  onClose?: () => void;
  statusBySessionKey?: ReadonlyMap<string, TraceRunStatus>;
}) {
  const { identity, fanout } = summary;
  const returned = fanout.filter((item) => item.returned).length;
  const outbound = fanout.filter((item) => item.outbound).length;
  const inbound = fanout.filter((item) => item.inbound).length;
  const activeSessionKey = active?.identity.sessionKey ?? null;
  const mainActive =
    active?.identity.role !== "subagent" &&
    (activeSessionKey === identity.sessionKey || !active);
  const activeChildKey =
    active?.identity.role === "subagent" ? active.identity.sessionKey : null;
  // Non-exclusive accordion: every expanded card keeps its own tab.
  const [details, setDetails] = useState<ReadonlyMap<string, PassKind>>(
    () => new Map(),
  );
  // Keep the card callbacks referentially stable across panel renders so
  // memo(SubagentCard) only re-renders the card whose detail changed.
  const callbacksRef = useRef({ onOpenSession, onClose });
  callbacksRef.current = { onOpenSession, onClose };
  const stableOpen = useCallback((key: string) => {
    callbacksRef.current.onOpenSession?.(key);
  }, []);
  const stableClose = useCallback(() => {
    callbacksRef.current.onClose?.();
  }, []);

  const onSelectDetail = useCallback(
    (item: SubagentMessageLink, tab: PassKind) => {
      setDetails((current) => {
        const next = new Map(current);
        if (next.get(item.key) === tab) {
          next.delete(item.key);
        } else {
          next.set(item.key, tab);
        }
        return next;
      });
    },
    [],
  );
  const onDetailTabChange = useCallback(
    (item: SubagentMessageLink, tab: PassKind) => {
      setDetails((current) => {
        const next = new Map(current);
        next.set(item.key, tab);
        return next;
      });
    },
    [],
  );
  const siblingsByGroup = useMemo(() => {
    const groups = new Map<string, readonly SubagentMessageLink[]>();
    for (const link of fanout) {
      const key = link.fanout.groupKey;
      const list = groups.get(key) ?? [];
      groups.set(key, [...list, link]);
    }
    return groups;
  }, [fanout]);

  const backToMain = () => {
    if (mainActive || !onOpenSession) {
      return;
    }
    onOpenSession(identity.sessionKey);
  };

  return (
    <div className="agent-flow">
      <header className="agent-flow__fixed">
        <div className="agent-flow__header-bar">
          <button
            aria-label="关闭 SUB AGENTS"
            className="agent-flow__close"
            onClick={stableClose}
            title="关闭 SUB AGENTS"
            type="button"
          >
            <X aria-hidden="true" />
          </button>
        </div>
        {/* The main-agent card doubles as the "back to MAIN" affordance: when
            a child session is open a click lands on the main session; when
            main is already open it is the highlighted current row. */}
        <button
          aria-current={mainActive ? "true" : undefined}
          className={cn("agent-comm-main-card", mainActive && "is-active")}
          onClick={backToMain}
          title={
            mainActive
              ? `当前正在查看 MAIN · ${identity.name}`
              : `回到 MAIN · ${identity.name}`
          }
          type="button"
        >
          <span className="agent-comm-main-card__avatar">
            <Bot aria-hidden="true" />
          </span>
          <span className="agent-comm-main-card__body">
            <strong className="agent-flow-tag is-main">
              <em>MAIN ·</em>
              <b>{identity.name}</b>
            </strong>
            <span>主 Agent · 当前流程</span>
          </span>
          <span className="agent-comm-main-card__stats">
            <span className="agent-flow-tag is-fanout">
              <em>FAN-OUT</em>
              <b>{fanout.length}</b>
            </span>
            <span className="agent-flow-tag is-fanin">
              <em>FAN-IN</em>
              <b>
                {returned}/{fanout.length}
              </b>
            </span>
            <span className="agent-flow-tag is-out">
              <em>↓ 下发</em>
              <b>{outbound}</b>
            </span>
            <span className="agent-flow-tag is-in">
              <em>↑ 回传</em>
              <b>{inbound}</b>
            </span>
          </span>
          {mainActive ? (
            <Check aria-hidden="true" className="agent-comm-main-card__check" />
          ) : null}
        </button>
      </header>
      <ul className="agent-comm-list">
        {fanout.length === 0 ? (
          <li className="agent-comm-empty">没有子 Agent 任务</li>
        ) : (
          fanout.map((item) => (
            <SubagentCard
              active={Boolean(
                activeChildKey && item.childSessionKey === activeChildKey,
              )}
              detailTab={details.get(item.key) ?? null}
              fallbackSessionKey={identity.sessionKey}
              item={item}
              key={item.key}
              onClose={stableClose}
              onDetailTabChange={onDetailTabChange}
              onOpenSession={stableOpen}
              onSelectDetail={onSelectDetail}
              siblings={siblingsByGroup.get(item.fanout.groupKey) ?? [item]}
              statusBySessionKey={statusBySessionKey}
            />
          ))
        )}
      </ul>
    </div>
  );
}

/**
 * Status-bar entry for the Sub Agents panel. One compact pill in both roles:
 * the main session shows returned / total, a child shows its sibling position.
 * Clicking opens the shared panel above it; nothing renders inline in the
 * transcript any more.
 */
export function AgentCommunicationPanel({
  summary,
  graph,
  onOpenSession,
  statusBySessionKey,
}: {
  summary: SessionAgentSummary;
  graph: SubagentMessageGraph;
  onOpenSession?: (sessionKey: string) => void;
  statusBySessionKey?: ReadonlyMap<string, TraceRunStatus>;
}) {
  const [open, setOpen] = useState(false);
  const isChild = summary.identity.role === "subagent";
  const flowSummary = isChild
    ? summary.identity.parentSessionKey
      ? sessionAgentSummary(summary.identity.parentSessionKey, graph)
      : null
    : summary;
  const fanout = flowSummary?.fanout ?? [];
  const returned = fanout.filter((item) => item.returned).length;
  if (isChild) {
    if (!summary.link) {
      return null;
    }
    const link = summary.link;
    const siblings: readonly SubagentMessageLink[] =
      (link.parentMessageKey
        ? graph.byParentMessageKey.get(link.parentMessageKey)?.outbound
        : graph.byParentSessionKey.get(link.parentSessionKey ?? "")) ?? [link];
    const position = siblings.findIndex((item) => item.key === link.key);
    const state = agentReturnState(
      link,
      summary.identity.sessionKey
        ? statusBySessionKey?.get(summary.identity.sessionKey)
        : undefined,
    );
    return (
      <div className="agent-transcript__subagent-anchor">
        <Popover onOpenChange={setOpen} open={open}>
          <PopoverTrigger asChild>
            <button
              aria-expanded={open}
              aria-haspopup="dialog"
              className={cn(
                "agent-transcript__todos-pill",
                "agent-transcript__subagent-pill",
                open && "is-open",
              )}
              title={`查看 Sub Agents · 子任务 ${Math.max(position + 1, 1)}/${siblings.length} · ${state.text}`}
              type="button"
            >
              <GitFork aria-hidden="true" />
              <span>SUB AGENTS</span>
              <span className="agent-transcript__subagent-count">
                {Math.max(position + 1, 1)}/{siblings.length}
              </span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="center"
            className="agent-comm-menu"
            side="top"
            sideOffset={10}
          >
            <AgentFlowPopoverBody
              active={summary}
              onClose={() => setOpen(false)}
              onOpenSession={onOpenSession}
              statusBySessionKey={statusBySessionKey}
              summary={flowSummary ?? summary}
            />
          </PopoverContent>
        </Popover>
      </div>
    );
  }
  if (fanout.length === 0) {
    return null;
  }
  return (
    <div className="agent-transcript__subagent-anchor">
      {/* Pinned in the AGENT RECORD status bar beside the todos pill when
          sub-agents exist. Clicking opens the Sub Agents panel. */}
      <Popover onOpenChange={setOpen} open={open}>
        <PopoverTrigger asChild>
          <button
            aria-expanded={open}
            aria-haspopup="dialog"
            className={cn(
              "agent-transcript__todos-pill",
              "agent-transcript__subagent-pill",
              open && "is-open",
            )}
            title={`查看 Sub Agents 详情：${fanout.length} 个子任务、已返回 ${returned}/${fanout.length}`}
            type="button"
          >
            <GitFork aria-hidden="true" />
            <span>SUB AGENTS</span>
            <span className="agent-transcript__subagent-count">
              {returned}/{fanout.length}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="center"
          className="agent-comm-menu"
          side="top"
          sideOffset={10}
        >
          <AgentFlowPopoverBody
            active={summary}
            onClose={() => setOpen(false)}
            onOpenSession={onOpenSession}
            statusBySessionKey={statusBySessionKey}
            summary={summary}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}
