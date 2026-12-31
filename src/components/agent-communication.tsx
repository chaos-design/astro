import { useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  Ban,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleSlash,
  CircleX,
  Clock3,
  GitFork,
  LoaderCircle,
} from "lucide-react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { agentReturnState } from "@/components/agent-scope-switcher";
import {
  describeSubagentFanin,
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

/** Structured hover card for one data direction — replaces the old native
 *  `title` dump (raw key: value blob) with a title, the primary text and the
 *  remaining fields as tidy rows. */
function PassTooltip({
  kind,
  pass,
  pending = false,
  snippet,
}: {
  kind: "out" | "in";
  pass: MessageDataPass | null;
  pending?: boolean;
  snippet: string;
}) {
  const heading = kind === "out" ? "下发 · 主 → 子" : "回传 · 子 → 主";
  const text = pass?.text?.replace(/\s+/g, " ").trim() || "";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            "agent-comm-card__pass",
            kind === "out" ? "is-out" : "is-in",
            pending && "is-pending",
          )}
        >
          {kind === "out" ? "↓ 下发：" : "↑ 回传："}
          {snippet}
        </span>
      </TooltipTrigger>
      <TooltipContent className="agent-comm-tip" side="top" sideOffset={6}>
        <span className="agent-comm-tip__title">{heading}</span>
        {pass ? (
          <>
            {text ? <span className="agent-comm-tip__text">{text}</span> : null}
            {pass.fields.length > 0 ? (
              <span className="agent-comm-tip__fields">
                {pass.fields.slice(0, 8).map((field) => (
                  <span className="agent-comm-tip__field" key={field.label}>
                    <em>{field.label}</em>
                    <b title={field.value}>{field.value}</b>
                  </span>
                ))}
              </span>
            ) : null}
            {!text && pass.fields.length === 0 ? (
              <span className="agent-comm-tip__text">仅捕获到归因键</span>
            ) : null}
          </>
        ) : (
          <span className="agent-comm-tip__text">
            {pending ? "等待返回（尚未捕获 SubagentStop）" : "未捕获数据"}
          </span>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

function SubagentCard({
  item,
  onOpenSession,
  onClose,
}: {
  item: SubagentMessageLink;
  onOpenSession?: (sessionKey: string) => void;
  onClose?: () => void;
}) {
  const childKey = item.childSessionKey;
  const clickable = Boolean(childKey && onOpenSession);
  const state = stateVisual(item);
  const openLabel = clickable
    ? `查看子 Agent 消息${item.description ? ` · ${item.description}` : ""}`
    : "该子 Agent 没有独立会话";
  return (
    <li className="agent-comm-item">
      <button
        aria-label={`${item.description || item.name} · ${state.text}`}
        className="agent-comm-card"
        disabled={!clickable}
        onClick={() => {
          onClose?.();
          if (childKey) {
            onOpenSession?.(childKey);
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
            <strong className="agent-comm-card__title">
              {item.description || item.name}
            </strong>
            <span className="agent-comm-card__pos">
              FAN-OUT {describeSubagentFanout(item)}
            </span>
            <span
              className={cn(
                "agent-comm-card__state",
                item.returned ? "is-returned" : "is-pending",
              )}
              data-state={state.state}
            >
              {state.short}
            </span>
          </span>
          <span className="agent-comm-card__meta">
            <span className="agent-comm-card__meta-item">
              SUB AGENT · {item.name}
              {item.handle ? ` · ${item.handle}` : ""}
            </span>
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
            <PassTooltip
              kind="out"
              pass={item.outbound}
              snippet={passSnippet(item.outbound, false, 110)}
            />
            <PassTooltip
              kind="in"
              pass={item.inbound}
              pending={!item.returned}
              snippet={passSnippet(item.inbound, !item.returned, 110)}
            />
          </span>
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              aria-label={openLabel}
              className="agent-comm-card__open"
              data-clickable={clickable ? "true" : "false"}
              role="img"
            >
              {clickable ? (
                <ArrowUpRight aria-hidden="true" />
              ) : (
                <Ban aria-hidden="true" />
              )}
            </span>
          </TooltipTrigger>
          <TooltipContent side="left" sideOffset={6}>
            {openLabel}
          </TooltipContent>
        </Tooltip>
      </button>
    </li>
  );
}

/** Child navigator moved out of the transcript into the AGENT FLOW header:
 *  back to MAIN, sibling position, state, previous / next, and the trigger /
 *  position / data facts for the active child. */
function ChildNavigator({
  active,
  graph,
  onOpenSession,
  onClose,
}: {
  active: SessionAgentSummary;
  graph?: SubagentMessageGraph | null;
  onOpenSession?: (sessionKey: string) => void;
  onClose?: () => void;
}) {
  const { parent, link } = active;
  if (!link) {
    return null;
  }
  const siblings: readonly SubagentMessageLink[] =
    (link.parentMessageKey
      ? graph?.byParentMessageKey.get(link.parentMessageKey)?.outbound
      : graph?.byParentSessionKey.get(link.parentSessionKey ?? "")) ?? [link];
  const position = siblings.findIndex((item) => item.key === link.key);
  const previous = position > 0 ? siblings[position - 1] : null;
  const next =
    position >= 0 && position < siblings.length - 1
      ? siblings[position + 1]
      : null;
  const state = agentReturnState(link);
  const open = (target: SubagentMessageLink | null) => {
    onClose?.();
    if (target?.childSessionKey) {
      onOpenSession?.(target.childSessionKey);
    }
  };
  return (
    <section aria-label="子 Agent 导航" className="agent-flow__nav">
      <div className="agent-comm-nav">
        {parent?.sessionKey && onOpenSession ? (
          <button
            className="agent-comm-nav__back"
            onClick={() => {
              onClose?.();
              if (parent.sessionKey) {
                onOpenSession(parent.sessionKey);
              }
            }}
            title={`返回主 Agent 会话 · ${parent.name}`}
            type="button"
          >
            <ArrowLeft aria-hidden="true" />
            <span>返回 MAIN · {parent.name}</span>
          </button>
        ) : null}
        <span className="agent-comm-nav__position">
          子任务 {Math.max(position + 1, 1)}/{siblings.length}
        </span>
        <span
          className="agent-comm-nav__status"
          data-state={state.state}
          title={state.title}
        >
          {state.short}
        </span>
        <button
          aria-label="上一个子 Agent"
          className="agent-comm-nav__step"
          disabled={!previous?.childSessionKey || !onOpenSession}
          onClick={() => open(previous)}
          title={
            previous
              ? `上一个：${previous.description || previous.name}`
              : "已经是第一个子 Agent"
          }
          type="button"
        >
          <ChevronLeft aria-hidden="true" />
          <span>上一个</span>
        </button>
        <button
          aria-label="下一个子 Agent"
          className="agent-comm-nav__step"
          disabled={!next?.childSessionKey || !onOpenSession}
          onClick={() => open(next)}
          title={
            next
              ? `下一个：${next.description || next.name}`
              : "已经是最后一个子 Agent"
          }
          type="button"
        >
          <span>下一个</span>
          <ChevronRight aria-hidden="true" />
        </button>
      </div>
      <dl className="agent-comm-facts">
        <div>
          <dt>触发消息</dt>
          <dd>
            {link.parentMessageTitle ?? "未捕获触发消息"}
            {link.spawnSequence
              ? ` · ${formatLogSequence(link.spawnSequence)}`
              : ""}
          </dd>
        </div>
        <div>
          <dt>组内位置</dt>
          <dd title="FAN-OUT：同一次派发中的第几个子 Agent；FAN-IN：已返回子 Agent 中的第几个">
            FAN-OUT {describeSubagentFanout(link)} · FAN-IN{" "}
            {link.fanin ? describeSubagentFanin(link) : "PENDING"}
          </dd>
        </div>
        <div className="is-out">
          <dt>下发 · 主 → 子</dt>
          <dd>{passSnippet(link.outbound, false, 110)}</dd>
        </div>
        <div className={cn("is-in", !link.returned && "is-pending")}>
          <dt>回传 · 子 → 主</dt>
          <dd>{passSnippet(link.inbound, !link.returned, 110)}</dd>
        </div>
      </dl>
    </section>
  );
}

/**
 * The AGENT FLOW floating panel: one fixed (non-scrolling) header block with
 * the summary, the main-agent strip, the active child navigator (when a child
 * session is open) and the task list caption, followed by the scrollable task
 * cards. Shared by the AGENT RECORD status-bar pill and the bottom Agent tray
 * popover in topology / trajectory, so every view reads the same panel.
 */
export function AgentFlowPopoverBody({
  summary,
  active,
  graph,
  onOpenSession,
  onClose,
}: {
  summary: SessionAgentSummary;
  /** The session currently open — when it is a child, its navigator renders
   *  here instead of inside the transcript. */
  active?: SessionAgentSummary | null;
  graph?: SubagentMessageGraph | null;
  onOpenSession?: (sessionKey: string) => void;
  onClose?: () => void;
}) {
  const { identity, fanout } = summary;
  const returned = fanout.filter((item) => item.returned).length;
  const outbound = fanout.filter((item) => item.outbound).length;
  const inbound = fanout.filter((item) => item.inbound).length;
  const activeChild =
    active && active.identity.role === "subagent" && active.link ? active : null;
  return (
    <div className="agent-flow">
      <header className="agent-flow__fixed">
        <div className="agent-comm-menu__head">
          <span>AGENT FLOW</span>
          <span className="agent-comm-menu__stats">
            {fanout.length} 个子任务 · FAN-IN {returned}/{fanout.length} · ↓
            {outbound} · ↑{inbound}
          </span>
          <ChevronDown
            aria-hidden="true"
            className="agent-comm-trigger__chevron is-open"
          />
        </div>
        <div className="agent-comm-main-card">
          <span className="agent-comm-main-card__avatar">
            <Bot aria-hidden="true" />
          </span>
          <span className="agent-comm-main-card__body">
            <strong>{identity.name}</strong>
            <span>主 Agent · 当前流程</span>
          </span>
          <span className="agent-comm-main-card__stats">
            <span>
              FAN-OUT <b>{fanout.length}</b>
            </span>
            <span>
              FAN-IN <b>{returned}/{fanout.length}</b>
            </span>
          </span>
          <Check aria-hidden="true" className="agent-comm-main-card__check" />
        </div>
        {activeChild ? (
          <ChildNavigator
            active={activeChild}
            graph={graph}
            onClose={onClose}
            onOpenSession={onOpenSession}
          />
        ) : null}
        <div className="agent-comm-subhead">
          <span>SUB AGENT TASKS</span>
          <span>
            {fanout.length} 个子任务 · 已返回 {returned}/{fanout.length}
            {fanout.length > 0 ? ` · 下发 ${outbound} · 回传 ${inbound}` : ""}
          </span>
        </div>
      </header>
      <ul className="agent-comm-list">
        {fanout.length === 0 ? (
          <li className="agent-comm-empty">没有子 Agent 任务</li>
        ) : (
          fanout.map((item) => (
            <SubagentCard
              item={item}
              key={item.key}
              onClose={onClose}
              onOpenSession={onOpenSession}
            />
          ))
        )}
      </ul>
    </div>
  );
}

/**
 * Status-bar entry for the AGENT FLOW panel. One compact pill in both roles:
 * the main session shows returned / total, a child shows its sibling position.
 * Clicking opens the shared panel above it; nothing renders inline in the
 * transcript any more (the child navigator lives inside the panel).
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
              title={`查看 AGENT FLOW · 子任务 ${Math.max(position + 1, 1)}/${siblings.length} · ${state.text}`}
              type="button"
            >
              <GitFork aria-hidden="true" />
              <span>Sub Agent</span>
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
              graph={graph}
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
          sub-agents exist. Clicking opens the combined AGENT FLOW / SUB AGENT
          TASKS panel: main agent summary + one card per child with fan-out /
          fan-in, status, trigger and both data directions. */}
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
            title={`查看 Sub Agent 详情：${fanout.length} 个子任务、已返回 ${returned}/${fanout.length}`}
            type="button"
          >
            <GitFork aria-hidden="true" />
            <span>Sub Agent</span>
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
            graph={graph}
            onClose={() => setOpen(false)}
            onOpenSession={onOpenSession}
            summary={summary}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}
