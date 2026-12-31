import { useState } from "react";
import {
  ArrowLeft,
  Bot,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GitFork,
} from "lucide-react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import {
  agentReturnState,
  statusLabel,
} from "@/components/agent-scope-switcher";
import {
  describeMessageDataPass,
  describeSubagentFanin,
  describeSubagentFanout,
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

/**
 * AGENT RECORD's communication panel: the readable list of the main session's
 * subagent tasks (description, agent type/status, fan-out/fan-in position and
 * both data directions) with one-click switching into each child's messages.
 * When a child is open it becomes a sibling navigator (back to MAIN, previous
 * / next subagent) plus the trigger and the data passed in both directions.
 * Hidden when there is nothing to correlate, so main-only sessions stay clean.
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
  const { identity, parent, link, fanout } = summary;
  const isChild = identity.role === "subagent";

  if (isChild) {
    if (!link) {
      return null;
    }
    const siblings: readonly SubagentMessageLink[] =
      (link.parentMessageKey
        ? graph.byParentMessageKey.get(link.parentMessageKey)?.outbound
        : graph.byParentSessionKey.get(link.parentSessionKey ?? "")) ?? [
        link,
      ];
    const position = siblings.findIndex((item) => item.key === link.key);
    const previous = position > 0 ? siblings[position - 1] : null;
    const next =
      position >= 0 && position < siblings.length - 1
        ? siblings[position + 1]
        : null;
    const open = (target: SubagentMessageLink | null) => {
      if (target?.childSessionKey) {
        onOpenSession?.(target.childSessionKey);
      }
    };
    return (
      <section
        aria-label="Agent 通信"
        className="agent-comm-panel is-child"
      >
        <div className="agent-comm-nav">
          {parent?.sessionKey && onOpenSession ? (
            <button
              className="agent-comm-nav__back"
              onClick={() => onOpenSession(parent.sessionKey)}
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
            data-state={agentReturnState(link).state}
            title={agentReturnState(link).title}
          >
            {agentReturnState(link).short}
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
              {link.spawnSequence ? ` · ${formatLogSequence(link.spawnSequence)}` : ""}
            </dd>
          </div>
          <div>
            <dt>组内位置</dt>
            <dd title="FAN-OUT：同一次派发中的第几个子 Agent；FAN-IN：已返回子 Agent 中的第几个">
              FAN-OUT {describeSubagentFanout(link)} · FAN-IN{" "}
              {describeSubagentFanin(link)}
            </dd>
          </div>
          <div className="is-out">
            <dt>下发 · 主 → 子</dt>
            <dd title={describeMessageDataPass(link.outbound)}>
              {passSnippet(link.outbound, false, 150)}
            </dd>
          </div>
          <div className={cn("is-in", !link.returned && "is-pending")}>
            <dt>回传 · 子 → 主</dt>
            <dd title={describeMessageDataPass(link.inbound)}>
              {passSnippet(link.inbound, !link.returned, 150)}
            </dd>
          </div>
        </dl>
      </section>
    );
  }

  if (fanout.length === 0) {
    return null;
  }
  const returned = fanout.filter((item) => item.returned).length;
  const outbound = fanout.filter((item) => item.outbound).length;
  const inbound = fanout.filter((item) => item.inbound).length;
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
            title={`查看 Sub Agent 详情：${fanout.length} 个子任务、已返回 ${returned}/${fanout.length}、下发 ${outbound} / 回传 ${inbound}`}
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
            onClose={() => setOpen(false)}
            onOpenSession={onOpenSession}
            summary={summary}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

/**
 * The AGENT FLOW / SUB AGENT TASKS panel body: main-agent summary card plus one
 * card per child with fan-out / fan-in position, status, trigger and both data
 * directions. Shared by the AGENT RECORD status-bar pill and the bottom Agent
 * tray popover, so both surfaces read and behave identically.
 */
export function AgentFlowPopoverBody({
  summary,
  onOpenSession,
  onClose,
}: {
  summary: SessionAgentSummary;
  onOpenSession?: (sessionKey: string) => void;
  onClose?: () => void;
}) {
  const { identity, fanout } = summary;
  if (fanout.length === 0) {
    return null;
  }
  const returned = fanout.filter((item) => item.returned).length;
  const outbound = fanout.filter((item) => item.outbound).length;
  const inbound = fanout.filter((item) => item.inbound).length;
  return (
    <>
      <div className="agent-comm-menu__head">
        <span>AGENT FLOW</span>
        <span>
          {fanout.length} 个子任务 · FAN-IN {returned}/{fanout.length} · ↑
          {inbound}/{outbound}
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
          <span>
            FAN-OUT {fanout.length} · FAN-IN {returned}/{fanout.length}
          </span>
        </span>
        <Check aria-hidden="true" className="agent-comm-main-card__check" />
      </div>
      <div className="agent-comm-subhead">
        <span>SUB AGENT TASKS</span>
        <span>
          {fanout.length} 个子任务 · 已返回 {returned}/{fanout.length} ·
          下发 {outbound} · 回传 {inbound}
        </span>
      </div>
      <ul className="agent-comm-list">
        {fanout.map((item) => {
          const childKey = item.childSessionKey;
          const clickable = Boolean(childKey && onOpenSession);
          const state = item.returned
            ? "已返回"
            : item.childSessionStatus &&
                item.childSessionStatus !== "active"
              ? `${statusLabel(item.childSessionStatus)} · 未捕获返回`
              : "运行中 · 等待返回";
          const stateTitle = item.returned
            ? `FAN-IN ${describeSubagentFanin(item)}（已返回子 Agent 中的位置）`
            : "尚未捕获到 SubagentStop";
          return (
            <li key={item.key}>
              <button
                className="agent-comm-card"
                disabled={!clickable}
                onClick={() => {
                  onClose?.();
                  if (childKey) {
                    onOpenSession?.(childKey);
                  }
                }}
                title={
                  clickable
                    ? `查看子 Agent 消息：${item.description || item.name}`
                    : "该子 Agent 没有独立会话"
                }
                type="button"
              >
                <span className="agent-comm-card__avatar">
                  <GitFork aria-hidden="true" />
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
                      title={stateTitle}
                    >
                      {state}
                    </span>
                  </span>
                  <span className="agent-comm-card__meta">
                    SUB AGENT · {item.name}
                    {item.handle ? ` · ${item.handle}` : ""} · 触发：
                    {item.parentMessageTitle ?? "未捕获"}
                    {item.spawnSequence
                      ? ` · ${formatLogSequence(item.spawnSequence)}`
                      : ""}
                    {!item.returned ? " · PENDING (未捕获 SubagentStop)" : ""}
                  </span>
                  <span className="agent-comm-card__data">
                    <span
                      className="agent-comm-card__pass is-out"
                      title={`DATA TO CHILD：${describeMessageDataPass(item.outbound)}`}
                    >
                      ↓ 下发：{passSnippet(item.outbound, false, 90)}
                    </span>
                    <span
                      className={cn(
                        "agent-comm-card__pass is-in",
                        !item.inbound && "is-pending",
                      )}
                      title={`DATA FROM CHILD：${describeMessageDataPass(item.inbound)}`}
                    >
                      ↑ 回传：
                      {passSnippet(item.inbound, !item.returned, 90)}
                    </span>
                  </span>
                </span>
                <span className="agent-comm-card__open">
                  {clickable ? "查看消息 →" : "无独立会话"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
