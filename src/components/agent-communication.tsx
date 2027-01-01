import { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  Bot,
  Check,
  CheckCircle2,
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

/** State glyph + short label of a delegated child. The leading icon in each
 *  card already carries the state (returned / running / waiting / failed /
 *  ended); the chip repeats it in words. */
function stateVisual(link: SubagentMessageLink) {
  const state = agentReturnState(link);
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

type DetailSelection = {
  key: string;
  tab: PassKind;
};

/**
 * Inline detail of one selected sub Agent, expanded inside the Sub Agents
 * panel (never a second floating window, never a hover card). Two tabs —
 * FAN-OUT (下发 · 主 → 子) and FAN-IN (回传 · 子 → 主) — carry the sub
 * Agent's identity, the captured payload of that direction, and the sibling
 * group positions. Scrolls inside a capped height.
 */
function SubagentDetail({
  item,
  tab,
  siblings,
  focusSibling,
  onTabChange,
  onClose,
}: {
  item: SubagentMessageLink;
  tab: PassKind;
  siblings: readonly SubagentMessageLink[];
  focusSibling: (link: SubagentMessageLink, tab: PassKind) => void;
  onTabChange: (tab: PassKind) => void;
  onClose: () => void;
}) {
  const pass = tab === "out" ? item.outbound : item.inbound;
  const heading = tab === "out" ? "下发 · 主 → 子" : "回传 · 子 → 主";
  const state = stateVisual(item);
  const text = pass?.text?.replace(/\s+/g, " ").trim() || "";
  // A field that repeats the primary text (e.g. the `error` key mirroring the
  // message) is the same dimension twice — keep the block, drop the duplicate.
  const fields = (pass?.fields ?? []).filter(
    (field) => field.value.replace(/\s+/g, " ").trim() !== text,
  );
  const seq = tab === "out" ? item.spawnSequence : item.stopSequence;

  const metaRows: Array<[string, string, string | undefined]> = [
    ["FAN-OUT", describeSubagentFanout(item), undefined],
    ["FAN-IN", faninPosition(item), undefined],
    ["TYPE", item.name, undefined],
  ];
  if (item.handle) {
    metaRows.push(["AGENT", item.handle, item.handle]);
  }
  if (item.childSessionId) {
    metaRows.push([
      "CHILD",
      shortSessionId(item.childSessionId),
      item.childSessionId,
    ]);
  }
  if (item.parentSessionId) {
    metaRows.push([
      "PARENT",
      shortSessionId(item.parentSessionId),
      item.parentSessionId,
    ]);
  }
  if (seq != null) {
    metaRows.push(["SEQ", `#${seq}`, undefined]);
  }
  if (pass?.eventId) {
    metaRows.push(["EVENT", shortSessionId(pass.eventId), pass.eventId]);
  }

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
        <button
          aria-label="收起详情"
          className="agent-flow__detail-close"
          onClick={onClose}
          type="button"
        >
          <X aria-hidden="true" />
        </button>
      </div>
      <div className="agent-flow__detail-body">
        <div className="agent-flow__detail-head">
          <span
            className={cn(
              "agent-flow-tag",
              "is-direction",
              tab === "out" ? "is-out" : "is-in",
            )}
          >
            <b>{heading}</b>
          </span>
          <span
            className="agent-pass-tip__state"
            data-state={state.state}
            title={state.title}
          >
            {state.short}
          </span>
          {pass ? (
            <span className="agent-flow-tag is-source">
              <em>来源</em>
              <b>{PASS_SOURCE_LABEL[pass.source] ?? pass.source}</b>
            </span>
          ) : null}
        </div>
        <div className="agent-pass-tip__meta">
          {metaRows.map(([label, value, title]) => (
            <div className="agent-pass-tip__row" key={label} title={title}>
              <em>{label}</em>
              <b className={looksLikeId(value) ? "is-id" : undefined}>{value}</b>
            </div>
          ))}
        </div>
        <div className="agent-pass-tip__trigger">
          <em>触发消息</em>
          <span title={item.parentMessageTitle ?? undefined}>
            {item.parentMessageTitle ?? "未捕获触发消息"}
            {item.spawnSequence
              ? ` · ${formatLogSequence(item.spawnSequence)}`
              : ""}
          </span>
        </div>
        {pass ? (
          text || fields.length > 0 ? (
            <>
              {text ? <p className="agent-pass-tip__text">{text}</p> : null}
              {fields.slice(0, 10).map((field) => (
                <div
                  className="agent-pass-tip__row"
                  key={field.label}
                  title={`${field.label}: ${field.value}`}
                >
                  <em>{field.label}</em>
                  <b className={looksLikeId(field.value) ? "is-id" : undefined}>
                    {field.value}
                  </b>
                </div>
              ))}
            </>
          ) : (
            <p className="agent-pass-tip__text is-empty">仅捕获到归因键</p>
          )
        ) : (
          <p className="agent-pass-tip__text is-empty">
            {tab === "in" && !item.returned
              ? "等待返回（尚未捕获 SubagentStop）"
              : "未捕获数据"}
          </p>
        )}
        {groupRows.length > 1 ? (
          <div className="agent-flow__detail-group">
            <div className="agent-flow__detail-group-title">
              {tab === "out" ? "FAN-OUT 同批派发" : "FAN-IN 同批回收"}
            </div>
            {groupRows.map((link) => {
              const s = stateVisual(link);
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
  onOpenSession,
  onClose,
  onSelectDetail,
}: {
  item: SubagentMessageLink;
  /** True when this child session is the one currently open. */
  active: boolean;
  /** Landing session when the child has no independent session row. */
  fallbackSessionKey: string;
  /** Which tab is expanded on this card, or null when collapsed. */
  detailTab: PassKind | null;
  onOpenSession?: (sessionKey: string) => void;
  onClose?: () => void;
  onSelectDetail: (item: SubagentMessageLink, tab: PassKind) => void;
}) {
  const childKey = item.childSessionKey;
  // Every card stays clickable, even while running: with no independent child
  // session the spawn / stop record lives in the parent session, so the click
  // lands there instead of disabling the card.
  const targetKey = childKey ?? item.parentSessionKey ?? fallbackSessionKey;
  const clickable = Boolean(targetKey && onOpenSession);
  const state = stateVisual(item);
  const cardLabel = `${clickable ? "查看子 Agent 消息" : "无独立会话"} · ${item.description || item.name} · ${state.text}`;
  return (
    <li className="agent-comm-item">
      <button
        aria-current={active ? "true" : undefined}
        aria-label={cardLabel}
        className={cn("agent-comm-card", active && "is-active")}
        disabled={!clickable}
        onClick={() => {
          onClose?.();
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
            {/* Everything below the main card is a sub-agent task, so the
                per-card meta no longer repeats "SUB AGENT": the highlighted
                type chip names the agent kind, the id chip the child. */}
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
            <span className="agent-comm-card__meta-item">
              触发：{item.parentMessageTitle ?? "未捕获"}
              {item.spawnSequence
                ? ` · ${formatLogSequence(item.spawnSequence)}`
                : ""}
            </span>
            {item.parentSessionId ? (
              <span
                className="agent-comm-card__meta-item"
                title={item.parentSessionId}
              >
                父会话 <b>{shortSessionId(item.parentSessionId)}</b>
              </span>
            ) : null}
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
    </li>
  );
});

/**
 * The Sub Agents floating panel: one fixed (non-scrolling) main-agent card,
 * followed by the scrollable task cards. Selecting a task's 下发 / 回传 row
 * expands its FAN-OUT / FAN-IN detail inline in the panel — no nested floating
 * window, no hover card. Clicking the card itself opens that child session.
 * Shared by the AGENT RECORD status-bar pill and the bottom Agent tray
 * popover in topology / trajectory, so every view reads the same panel.
 */
export function AgentFlowPopoverBody({
  summary,
  active,
  onOpenSession,
  onClose,
}: {
  summary: SessionAgentSummary;
  /** The session currently open — highlights the main card or matching child
   *  card in the list so the reader sees where they are. */
  active?: SessionAgentSummary | null;
  onOpenSession?: (sessionKey: string) => void;
  onClose?: () => void;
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
  const [detail, setDetail] = useState<DetailSelection | null>(null);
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
      setDetail((current) =>
        current && current.key === item.key && current.tab === tab
          ? null
          : { key: item.key, tab },
      );
    },
    [],
  );
  const onDetailTabChange = useCallback((tab: PassKind) => {
    setDetail((current) => (current ? { ...current, tab } : current));
  }, []);
  const onDetailClose = useCallback(() => setDetail(null), []);

  const selectedItem = useMemo(
    () => (detail ? fanout.find((item) => item.key === detail.key) ?? null : null),
    [detail, fanout],
  );
  const siblings = useMemo(
    () =>
      selectedItem
        ? fanout.filter(
            (link) => link.fanout.groupKey === selectedItem.fanout.groupKey,
          )
        : [],
    [selectedItem, fanout],
  );

  const backToMain = () => {
    if (mainActive || !onOpenSession) {
      return;
    }
    onClose?.();
    onOpenSession(identity.sessionKey);
  };

  return (
    <div className="agent-flow">
      <header className="agent-flow__fixed">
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
          fanout.map((item) => {
            const detailTab = detail?.key === item.key ? detail.tab : null;
            return (
              <SubagentCard
                active={Boolean(
                  activeChildKey && item.childSessionKey === activeChildKey,
                )}
                detailTab={detailTab}
                fallbackSessionKey={identity.sessionKey}
                item={item}
                key={item.key}
                onClose={stableClose}
                onOpenSession={stableOpen}
                onSelectDetail={onSelectDetail}
              />
            );
          })
        )}
      </ul>
      {selectedItem && detail ? (
        <SubagentDetail
          focusSibling={onSelectDetail}
          item={selectedItem}
          onClose={onDetailClose}
          onTabChange={onDetailTabChange}
          siblings={siblings}
          tab={detail.tab}
        />
      ) : null}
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
}: {
  summary: SessionAgentSummary;
  graph: SubagentMessageGraph;
  onOpenSession?: (sessionKey: string) => void;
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
    const state = agentReturnState(link);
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
          sub-agents exist. Clicking opens the Sub Agents panel: clickable
          main card + one card per child with status, agent id and both data
          directions. */}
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
            summary={summary}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}
