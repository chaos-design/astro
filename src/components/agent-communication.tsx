import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Bot,
  Check,
  CheckCircle2,
  CircleSlash,
  CircleX,
  Clock3,
  Crosshair,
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
  filterSummaryToMessage,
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

/** One cell of the FAN-OUT / FAN-IN detail form. `core` copies the wider
 *  accent frame (used by the full-width trigger row); `wide` forces span 4. */
type DetailCell = {
  label: string;
  value: string;
  title?: string;
  core?: boolean;
  wide?: boolean;
};

/** Visual character width (CJK counts double), used for row density. */
function visualWidth(value: string): number {
  let width = 0;
  for (const char of value) {
    width += char.charCodeAt(0) > 0x2e80 ? 2 : 1;
  }
  return width;
}

/** Column span on a 4-column grid: short → 4 per row, long → 2 per row,
 *  extra-long → 1 per row; full-width cells always span 4. */
function cellSpan(cell: DetailCell): 1 | 2 | 4 {
  if (cell.core || cell.wide) {
    return 4;
  }
  const width = visualWidth(cell.value);
  if (width <= 64) {
    return 1;
  }
  if (width <= 132) {
    return 2;
  }
  return 4;
}

/** Every cell shows its content directly: height follows content (no default
 *  minimum), the max height scrolls inside the cell. */
function DetailField({ cell }: { cell: DetailCell }) {
  const span = cellSpan(cell);
  return (
    <div
      className={cn(
        "agent-flow__cell",
        `is-span-${span}`,
        cell.core && "is-core",
      )}
    >
      <div className="agent-flow__cell-head">
        <em>{cell.label}</em>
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
function locateSessionKeyFor(
  item: SubagentMessageLink,
  pass: MessageDataPass,
): string | null {
  if (pass.source === "child-prompt" || pass.source === "child-reply") {
    return item.childSessionKey ?? item.parentSessionKey;
  }
  return item.parentSessionKey ?? item.childSessionKey;
}

function SubagentDetail({
  item,
  tab,
  siblings,
  statusBySessionKey,
  focusSibling,
  onTabChange,
  onOpenSession,
  onClose,
}: {
  item: SubagentMessageLink;
  tab: PassKind;
  siblings: readonly SubagentMessageLink[];
  statusBySessionKey?: ReadonlyMap<string, TraceRunStatus>;
  focusSibling: (link: SubagentMessageLink, tab: PassKind) => void;
  onTabChange: (tab: PassKind) => void;
  onOpenSession?: (sessionKey: string, eventId?: string) => void;
  onClose?: () => void;
}) {
  const primaryPass = tab === "out" ? item.outbound : item.inbound;
  const heading = tab === "out" ? "下发 · 主 → 子" : "回传 · 子 → 主";
  const state = stateVisual(item, statusBySessionKey);
  const rounds =
    tab === "out"
      ? item.outboundRounds.length
        ? item.outboundRounds
        : primaryPass
          ? [primaryPass]
          : []
      : item.inboundRounds.length
        ? item.inboundRounds
        : primaryPass
          ? [primaryPass]
          : [];
  const seq = tab === "out" ? item.spawnSequence : item.stopSequence;

  // Ordered by function: flow/position, agent identity, then state/source;
  // the trigger row spans the full width with the same accent frame as the
  // communication records below it.
  const cells: DetailCell[] = [
    { label: "FAN-OUT", value: describeSubagentFanout(item) },
    { label: "FAN-IN", value: faninPosition(item) },
    { label: "SEQ", value: seq != null ? `#${seq}` : "—" },
    {
      label: "EVENT",
      value: primaryPass?.eventId
        ? shortSessionId(primaryPass.eventId)
        : "—",
      title: primaryPass?.eventId ?? undefined,
    },
    { label: "TYPE", value: item.name },
    {
      label: "AGENT",
      value: item.handle ?? "—",
      title: item.handle ? `Agent id · ${item.handle}` : undefined,
    },
    {
      label: "CHILD",
      value: item.childSessionId
        ? shortSessionId(item.childSessionId)
        : "—",
      title: item.childSessionId ?? undefined,
    },
    {
      label: "PARENT",
      value: item.parentSessionId
        ? shortSessionId(item.parentSessionId)
        : "—",
      title: item.parentSessionId ?? undefined,
    },
    { label: "状态", value: state.short },
    {
      label: "来源",
      value: primaryPass
        ? PASS_SOURCE_LABEL[primaryPass.source] ?? primaryPass.source
        : "—",
    },
    {
      label: "触发消息",
      value: `${item.parentMessageTitle ?? "未捕获触发消息"}${
        item.spawnSequence ? ` · ${formatLogSequence(item.spawnSequence)}` : ""
      }`,
      title: item.parentMessageTitle ?? undefined,
      core: true,
      wide: true,
    },
  ];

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
      </div>
      <div className="agent-flow__detail-body">
        <div className="agent-flow__detail-grid">
          {cells.map((cell) => (
            <DetailField cell={cell} key={cell.label} />
          ))}
        </div>
        <div className="agent-flow__records">
          {rounds.length === 0 ? (
            <p className="agent-flow__record-empty">
              {tab === "in" && !item.returned
                ? "等待返回（尚未捕获 SubagentStop）"
                : "未捕获数据"}
            </p>
          ) : (
            rounds.map((round, index) => {
              const text = round.text?.replace(/\s+/g, " ").trim() || "";
              const fields = round.fields.filter(
                (field) => field.value.replace(/\s+/g, " ").trim() !== text,
              );
              const locateKey = locateSessionKeyFor(item, round);
              return (
                <article
                  className="agent-flow__record"
                  key={round.eventId ?? `${round.source}-${index}`}
                >
                  <header className="agent-flow__record-head">
                    <span
                      className={cn(
                        "agent-flow-tag",
                        "is-direction",
                        tab === "out" ? "is-out" : "is-in",
                      )}
                    >
                      <b>
                        {heading}
                        {rounds.length > 1 ? ` #${index + 1}` : ""}
                      </b>
                    </span>
                    <span className="agent-flow-tag is-source">
                      <em>来源</em>
                      <b>{PASS_SOURCE_LABEL[round.source] ?? round.source}</b>
                    </span>
                    {round.eventId ? (
                      <span
                        className="agent-flow__record-event"
                        title={round.eventId}
                      >
                        EVT {shortSessionId(round.eventId)}
                      </span>
                    ) : null}
                    {onOpenSession && round.eventId && locateKey ? (
                      <button
                        className="agent-flow__record-locate"
                        onClick={() => {
                          onOpenSession(locateKey, round.eventId ?? undefined);
                          // The jump already selects/scrolls the target step;
                          // leaving the popover over it would hide where it landed.
                          onClose?.();
                        }}
                        title="定位到该通信消息"
                        type="button"
                      >
                        <Crosshair aria-hidden="true" />
                        定位
                      </button>
                    ) : null}
                  </header>
                  {fields.length > 0 ? (
                    <div className="agent-flow__record-fields">
                      {fields.slice(0, 8).map((field) => (
                        <div
                          className="agent-flow__record-row"
                          key={field.label}
                          title={`${field.label}: ${field.value}`}
                        >
                          <em>{field.label}</em>
                          <b
                            className={
                              looksLikeId(field.value) ? "is-id" : undefined
                            }
                          >
                            {field.value}
                          </b>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {text ? (
                    <p className="agent-flow__record-text">{text}</p>
                  ) : fields.length === 0 ? (
                    <p className="agent-flow__record-text is-empty">
                      仅捕获到归因键
                    </p>
                  ) : null}
                </article>
              );
            })
          )}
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
                    `is-${s.state}`,
                    link.key === item.key && "is-active",
                  )}
                  data-state={s.state}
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
  onOpenSession?: (sessionKey: string, eventId?: string) => void;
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
              {item.parentSessionId ? (
                <span
                  className="agent-flow-tag is-id agent-comm-card__parent-tag"
                  title={item.parentSessionId}
                >
                  <em>父会话</em>
                  <b>{shortSessionId(item.parentSessionId)}</b>
                </span>
              ) : null}
            </span>
            <span
              aria-expanded={detailTab !== null}
              className={cn(
                "agent-comm-card__trigger",
                detailTab !== null && "is-expanded",
              )}
              onClick={(event) => {
                event.stopPropagation();
                onSelectDetail(item, "out");
              }}
            >
              触发：{item.parentMessageTitle ?? "未捕获"}
              {item.spawnSequence
                ? ` · ${formatLogSequence(item.spawnSequence)}`
                : ""}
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
            onClose={onClose}
            onOpenSession={onOpenSession}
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
  onOpenSession?: (sessionKey: string, eventId?: string) => void;
  onClose?: () => void;
  statusBySessionKey?: ReadonlyMap<string, TraceRunStatus>;
}) {
  const { identity, fanout } = summary;
  const returned = fanout.filter((item) => item.returned).length;
  const outbound = fanout.filter((item) => item.outbound).length;
  const inbound = fanout.filter((item) => item.inbound).length;
  const states = fanout.map(
    (item) => stateVisual(item, statusBySessionKey).state,
  );
  const running = states.filter(
    (state) => state === "running" || state === "waiting",
  ).length;
  const failed = states.filter((state) => state === "failed").length;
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
  const stableOpen = useCallback((key: string, eventId?: string) => {
    callbacksRef.current.onOpenSession?.(key, eventId);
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
        <div className="agent-flow__header-row">
          {/* The main-agent card doubles as the "back to MAIN" affordance:
              when a child session is open a click lands on the main session;
              when main is already open it is the highlighted current row. */}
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
              <span className="agent-flow-tag is-running">
                <em>运行中</em>
                <b>{running}</b>
              </span>
              <span className="agent-flow-tag is-failed">
                <em>失败</em>
                <b>{failed}</b>
              </span>
            </span>
            {mainActive ? (
              <Check aria-hidden="true" className="agent-comm-main-card__check" />
            ) : null}
          </button>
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
  messageKey = null,
}: {
  summary: SessionAgentSummary;
  graph: SubagentMessageGraph;
  onOpenSession?: (sessionKey: string, eventId?: string) => void;
  statusBySessionKey?: ReadonlyMap<string, TraceRunStatus>;
  messageKey?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [childTab, setChildTab] = useState<PassKind>("out");
  const isChild = summary.identity.role === "subagent";
  const summaryForMessage = filterSummaryToMessage(summary, messageKey);
  const fanout = isChild ? [] : summaryForMessage.fanout;
  const returned = fanout.filter((item) => item.returned).length;
  if (isChild) {
    // A child message's bottom pill opens its own FAN-OUT / FAN-IN record:
    // the outbound task it received and the result it returned to MAIN.
    const link = summary.link;
    if (!link) {
      return null;
    }
    const outboundRounds =
      link.outboundRounds.length || (link.outbound ? 1 : 0);
    const inboundRounds = link.inboundRounds.length || (link.inbound ? 1 : 0);
    const siblings: readonly SubagentMessageLink[] =
      (link.parentMessageKey
        ? graph.byParentMessageKey.get(link.parentMessageKey)?.outbound
        : graph.byParentSessionKey.get(link.parentSessionKey ?? "")) ?? [link];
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
              title={`查看 FAN-OUT / FAN-IN 数据 · 下发 ${outboundRounds} 轮 · 回传 ${inboundRounds} 轮`}
              type="button"
            >
              <GitFork aria-hidden="true" />
              <span>SUB AGENT</span>
              <span className="agent-transcript__subagent-count">
                FAN-OUT {outboundRounds} · FAN-IN {inboundRounds}
              </span>
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="center"
            className="agent-comm-menu"
            side="top"
            sideOffset={10}
          >
            <div className="agent-flow">
              <SubagentDetail
                focusSibling={(sibling) => {
                  if (sibling.childSessionKey) {
                    onOpenSession?.(sibling.childSessionKey);
                  }
                }}
                item={link}
                onClose={() => setOpen(false)}
                onOpenSession={onOpenSession}
                onTabChange={setChildTab}
                siblings={siblings}
                statusBySessionKey={statusBySessionKey}
                tab={childTab}
              />
            </div>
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
            summary={summaryForMessage}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}
