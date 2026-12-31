import { useState } from "react";
import {
  Bot,
  Check,
  ChevronDown,
  GitFork,
  Loader2,
} from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  describeMessageDataPass,
  describeSubagentFanin,
  describeSubagentFanout,
  describeSubagentTrigger,
  linkCorrelationFields,
  type AgentSwitchTarget,
  type MessageDataPass,
  type SessionAgentSummary,
  type SubagentMessageLink,
} from "@/lib/subagent-messages";
import { formatLogSequence } from "@/lib/trace-model";
import { cn } from "@/lib/utils";

/** Return-state of a delegated child: what happened to the sub agent itself.
 *  `short` is the compact label used inside the menu (paired with the
 *  state's icon); `text` is the longer form used in tooltips / titles. */
export function agentReturnState(link: SubagentMessageLink): {
  short: string;
  text: string;
  state: "returned" | "running" | "waiting" | "failed" | "ended";
  title: string;
} {
  if (link.returned) {
    return {
      short: "已返回",
      text: "已返回",
      state: "returned",
      title: `已捕获 SubagentStop · FAN-IN ${describeSubagentFanin(link)}`,
    };
  }
  switch (link.childSessionStatus) {
    case "active":
      return {
        short: "运行中",
        text: "运行中 · 等待返回",
        state: "running",
        title: "子 Agent 会话仍在执行，尚未捕获 SubagentStop",
      };
    case "waiting":
      return {
        short: "等待中",
        text: "等待输入 / 权限",
        state: "waiting",
        title: "子 Agent 会话在等待输入 / 权限，尚未捕获 SubagentStop",
      };
    case "failed":
      return {
        short: "失败",
        text: "失败 · 未捕获返回",
        state: "failed",
        title: "子 Agent 会话已失败，未捕获 SubagentStop 的回传数据",
      };
    case "terminated":
      return {
        short: "已终止",
        text: "已终止 · 未捕获返回",
        state: "ended",
        title: "子 Agent 会话已终止，未捕获 SubagentStop 的回传数据",
      };
    case "complete":
      return {
        short: "已完成",
        text: "已完成 · 未捕获返回",
        state: "ended",
        title: "子 Agent 会话已完成，但未捕获 SubagentStop，回传数据缺失",
      };
    default:
      return {
        short: "运行中",
        text: "运行中 · 等待返回",
        state: "running",
        title: "尚未捕获 SubagentStop",
      };
  }
}

export function statusLabel(status: string | null): string {
  switch (status) {
    case "active":
      return "运行中";
    case "waiting":
      return "等待中";
    case "complete":
      return "已完成";
    case "failed":
      return "失败";
    case "terminated":
      return "已终止";
    default:
      return status ?? "";
  }
}

/**
 * Header agent switcher: one dropdown trigger showing the active agent, and a
 * rich list (modelled after the host's subagent picker) of MAIN plus every
 * child run with its task description, handle, status, FAN-OUT / FAN-IN
 * position and both data directions. Used by every canvas view so switching
 * between agents keeps the same flow-data context everywhere. Renders nothing
 * when there is no child run to switch to.
 */
export function AgentScopeSelect({
  targets,
  activeSessionKey,
  onSelect,
}: {
  targets: readonly AgentSwitchTarget[];
  activeSessionKey: string;
  onSelect: (sessionKey: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const children = targets.filter((target) => target.role === "subagent");
  if (children.length === 0) {
    return null;
  }
  const active =
    targets.find((target) => target.sessionKey === activeSessionKey) ??
    targets[0];
  const activeSubagent = active.role === "subagent";
  const ActiveIcon = activeSubagent ? GitFork : Bot;
  const activeTitle = activeSubagent
    ? active.link?.description || active.name
    : active.name;
  const returned = children.filter((target) => target.link?.returned).length;
  const total = children.length;
  return (
    <div className="agent-scope-select" data-agent-role={active.role}>
      <Popover onOpenChange={setOpen} open={open}>
        <PopoverTrigger asChild>
          <button
            aria-expanded={open}
            aria-haspopup="listbox"
            aria-label="切换主 / 子 Agent"
            className="agent-scope-select__trigger"
            type="button"
          >
            <span className="agent-scope-select__badge">
              <ActiveIcon aria-hidden="true" />
              <span>{activeSubagent ? "SUB AGENT" : "MAIN"}</span>
            </span>
            <span className="agent-scope-select__name">{activeTitle}</span>
            <span className="agent-scope-select__meta">
              {activeSubagent && active.link
                ? `FAN-OUT ${describeSubagentFanout(active.link)} · FAN-IN ${describeSubagentFanin(active.link)}`
                : `FAN-OUT ${total} · FAN-IN ${returned}/${total}`}
            </span>
            <ChevronDown
              aria-hidden="true"
              className="agent-scope-select__chevron"
            />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="agent-switch-menu"
          sideOffset={6}
        >
          <div className="agent-switch-menu__head">
            <span>Sub Agents</span>
            <span>
              {total} 个子 Agent · FAN-IN {returned}/{total}
            </span>
          </div>
          <div
            aria-label="主 / 子 Agent 列表"
            className="agent-switch-menu__list"
            role="listbox"
          >
            {targets.map((target) => {
              const isSubagent = target.role === "subagent";
              const isActive = target.sessionKey === activeSessionKey;
              const Icon = isSubagent ? GitFork : Bot;
              const link = target.link;
              const title = isSubagent
                ? link?.description || target.name
                : target.name;
              const subtitle = isSubagent
                ? `SUB AGENT · ${target.name}${
                    target.handle ? ` · ${target.handle}` : ""
                  }${
                    target.sessionStatus
                      ? ` · ${statusLabel(target.sessionStatus)}`
                      : ""
                  }`
                : "主 Agent · 当前流程";
              const fanin = link
                ? describeSubagentFanin(link)
                : `${returned}/${total}`;
              const state = link
                ? agentReturnState(link)
                : null;
              return (
                <Tooltip key={target.sessionKey}>
                  <TooltipTrigger asChild>
                    <button
                      aria-selected={isActive}
                      className={cn(
                        "agent-switch-item",
                        isSubagent && "is-subagent",
                        isActive && "is-active",
                      )}
                      onClick={() => {
                        setOpen(false);
                        onSelect(target.sessionKey);
                      }}
                      role="option"
                      type="button"
                    >
                      <span
                        className="agent-switch-item__avatar"
                        data-role={target.role}
                      >
                        <Icon aria-hidden="true" />
                      </span>
                      <span className="agent-switch-item__body">
                        <span className="agent-switch-item__title">
                          {title}
                          {link && state && state.state === "running" ? (
                            <Loader2
                              aria-hidden="true"
                              className="agent-switch-item__spinner"
                            />
                          ) : null}
                        </span>
                        <span className="agent-switch-item__sub">{subtitle}</span>
                        <span className="agent-switch-item__stats">
                          <span className="agent-switch-item__stat">
                            FAN-OUT{" "}
                            <b>
                              {link ? describeSubagentFanout(link) : `${total}`}
                            </b>
                          </span>
                          <span className="agent-switch-item__stat">
                            FAN-IN <b>{fanin}</b>
                          </span>
                          {state ? (
                            <span
                              className="agent-switch-item__state"
                              data-state={state.state}
                              title={state.title}
                            >
                              {state.state === "running" ? (
                                <Loader2 aria-hidden="true" />
                              ) : state.state === "returned" ? (
                                <Check aria-hidden="true" />
                              ) : (
                                <GitFork aria-hidden="true" />
                              )}
                              {state.short}
                            </span>
                          ) : null}
                          {link ? (
                            <span className="agent-switch-item__data is-out">
                              <i>↓</i>
                              {compactPass(link.outbound, false, 20)}
                            </span>
                          ) : null}
                          {link ? (
                            <span
                              className={cn(
                                "agent-switch-item__data is-in",
                                !link.returned && "is-pending",
                              )}
                            >
                              <i>↑</i>
                              {compactPass(link.inbound, !link.returned, 20)}
                            </span>
                          ) : null}
                        </span>
                      </span>
                      {isActive ? (
                        <Check
                          aria-hidden="true"
                          className="agent-switch-item__check"
                        />
                      ) : null}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent
                    className="agent-switch-item__tip"
                    side="right"
                    sideOffset={8}
                  >
                    <div className="agent-switch-item__tip-body">
                      <div className="agent-switch-item__tip-title">
                        {title}
                      </div>
                      <div className="agent-switch-item__tip-sub">
                        {subtitle}
                      </div>
                      {state ? (
                        <div className="agent-switch-item__tip-row">
                          <em>状态</em>
                          <span
                            className="agent-switch-item__state"
                            data-state={state.state}
                          >
                            {state.text}
                          </span>
                        </div>
                      ) : null}
                      <div className="agent-switch-item__tip-row">
                        <em>FAN</em>
                        <span>
                          FAN-OUT{" "}
                          {link ? describeSubagentFanout(link) : `${total}`}{" "}
                          · FAN-IN {fanin}
                        </span>
                      </div>
                      {link ? (
                        <div className="agent-switch-item__tip-row">
                          <em>触发</em>
                          <span>{describeSubagentTrigger(link)}</span>
                        </div>
                      ) : null}
                      {link?.agent ? (
                        <div className="agent-switch-item__tip-row">
                          <em>profileId</em>
                          <span>{link.agent}</span>
                        </div>
                      ) : null}
                      {link ? (
                        <div className="agent-switch-item__tip-row">
                          <em>↓ 下发</em>
                          <span>{describeMessageDataPass(link.outbound)}</span>
                        </div>
                      ) : null}
                      {link ? (
                        <div className="agent-switch-item__tip-row">
                          <em>↑ 回传</em>
                          <span>{describeMessageDataPass(link.inbound)}</span>
                        </div>
                      ) : null}
                    </div>
                  </TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

function compactPass(
  pass: MessageDataPass | null,
  pending = false,
  max = 42,
): string {
  if (!pass) {
    return pending ? "等待返回" : "未捕获";
  }
  const source = pass.text ?? pass.fields[0]?.value ?? "";
  const flat = source.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

function correlationSummary(link: SubagentMessageLink | null): string {
  if (!link) {
    return "";
  }
  return (
    linkCorrelationFields(link)
      .map((field) => `${field.label}=${field.value}`)
      .join(" · ") || "未记录"
  );
}

function childLabel(item: SubagentMessageLink): string {
  return item.description || item.name;
}

function childStateText(item: SubagentMessageLink): string {
  return agentReturnState(item).text;
}

function mainFanoutTitle(fanout: readonly SubagentMessageLink[]): string {
  if (fanout.length === 0) {
    return "FAN-OUT 0 · 无子 Agent";
  }
  return `FAN-OUT ${fanout.length} 个子 Agent（FAN-OUT i/N = 同名派发组内位置）：\n${fanout
    .map(
      (item, index) =>
        `${index + 1}. ${childLabel(item)} · ${item.name}${item.handle ? ` · ${item.handle}` : ""} · ${childStateText(item)} · FAN-OUT ${describeSubagentFanout(item)}\n   触发：${describeSubagentTrigger(item)}`,
    )
    .join("\n")}`;
}

function mainFaninTitle(
  fanout: readonly SubagentMessageLink[],
  fanin: readonly SubagentMessageLink[],
): string {
  if (fanout.length === 0) {
    return "FAN-IN 0/0 · 无子 Agent";
  }
  const returnedList = fanout.filter((item) => item.returned);
  const waitingList = fanout.filter((item) => !item.returned);
  return [
    `FAN-IN 已返回 ${fanin.length}/${fanout.length}`,
    returnedList.length
      ? `已返回：\n${returnedList
          .map(
            (item) =>
              `· ${childLabel(item)}（FAN-IN ${describeSubagentFanin(item)} = 已返回子 Agent 中的位置）`,
          )
          .join("\n")}`
      : "",
    waitingList.length
      ? `未返回 ${waitingList.length} 个：\n${waitingList
          .map((item) => `· ${childLabel(item)} · ${childStateText(item)}`)
          .join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function mainDataTitle(
  fanout: readonly SubagentMessageLink[],
  direction: "out" | "in",
): string {
  if (fanout.length === 0) {
    return "无子 Agent 通信数据";
  }
  const lines = fanout.map((item) =>
    direction === "out"
      ? `${childLabel(item)} 下发（主 → 子）：${describeMessageDataPass(item.outbound)}`
      : `${childLabel(item)} 回传（子 → 主）：${describeMessageDataPass(item.inbound)}`,
  );
  return `${direction === "out" ? "DATA TO CHILD" : "DATA FROM CHILD"}：\n${lines.join("\n")}`;
}

function ContextCell({
  kind,
  label,
  value,
  title,
  pending = false,
}: {
  kind: "flow" | "out" | "in";
  label: string;
  value: string;
  title: string;
  pending?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn("agent-context-cell", `is-${kind}`)}
          data-pending={pending ? "true" : undefined}
        >
          <span className="agent-context-cell__label">{label}</span>
          <span className="agent-context-cell__value">{value}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent
        className="agent-context-cell__tip"
        side="bottom"
        sideOffset={4}
      >
        <span className="agent-context-cell__tip-body">{title}</span>
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Session correlation strip merged into the canvas toolbar — the identity card
 * used to take a whole block inside AGENT RECORD; its facts now read as one
 * compact 2×2 mini-grid beside the session stream line: FAN-OUT / FAN-IN on
 * the first row, ↓下发 / ↑回传 on the second (a child session swaps the first
 * cell for `← MAIN` return and keeps its own positions). Every cell's hover
 * title carries the complete detail — the child list with positions, states
 * and triggers, or the full data passed in that direction — so the header
 * stays short while the information stays complete. A main session with no
 * child runs still renders the grid with zero values instead of disappearing,
 * so the shape of the header never shifts.
 */
export function AgentContextBar({
  summary,
  onOpenSession,
}: {
  summary: SessionAgentSummary;
  onOpenSession?: (sessionKey: string) => void;
}) {
  const { parent, link, fanout, fanin } = summary;
  return (
    <div aria-label="主 / 子 Agent 关联信息" className="agent-context-bar">
      {parent ? (
        <button
          className="agent-context-bar__parent"
          disabled={!onOpenSession || !parent.sessionKey}
          onClick={() => {
            if (parent.sessionKey) {
              onOpenSession?.(parent.sessionKey);
            }
          }}
          title={`返回主 Agent 会话 · ${parent.name}`}
          type="button"
        >
          <span aria-hidden="true">←</span>
          <span className="agent-context-bar__parent-name">{parent.name}</span>
        </button>
      ) : null}
      <div className="agent-context-grid">
        {link ? (
          <>
            <ContextCell
              kind="flow"
              label="FAN-OUT"
              title={`组内位置 ${describeSubagentFanout(link)}（同名派发组共 ${link.fanout.total} 个）\n触发：${describeSubagentTrigger(link)}\n${linkCorrelationFields(link).map((f) => `${f.label}: ${f.value}`).join("\n")}`}
              value={describeSubagentFanout(link)}
            />
            <ContextCell
              kind="flow"
              label="FAN-IN"
              pending={!link.returned}
              title={
                link.returned
                  ? `已返回 · 位置 ${describeSubagentFanin(link)}（已返回子 Agent 中的序号）`
                  : "尚未捕获 SubagentStop，无返回位置"
              }
              value={link.returned ? describeSubagentFanin(link) : "待返回"}
            />
            <ContextCell
              kind="out"
              label="↓ 下发"
              title={`下发（主 → 子）：${describeMessageDataPass(link.outbound)}`}
              value={compactPass(link.outbound, false, 20)}
            />
            <ContextCell
              kind="in"
              label="↑ 回传"
              pending={!link.returned}
              title={`回传（子 → 主）：${describeMessageDataPass(link.inbound)}`}
              value={compactPass(link.inbound, !link.returned, 20)}
            />
          </>
        ) : (
          <>
            <ContextCell
              kind="flow"
              label="FAN-OUT"
              title={mainFanoutTitle(fanout)}
              value={fanout.length ? `${fanout.length} 个` : "0"}
            />
            <ContextCell
              kind="flow"
              label="FAN-IN"
              pending={fanin.length < fanout.length}
              title={mainFaninTitle(fanout, fanin)}
              value={`${fanin.length}/${fanout.length}`}
            />
            <ContextCell
              kind="out"
              label="↓ 下发"
              title={mainDataTitle(fanout, "out")}
              value={`${fanout.filter((item) => item.outbound).length}`}
            />
            <ContextCell
              kind="in"
              label="↑ 回传"
              title={mainDataTitle(fanout, "in")}
              value={`${fanout.filter((item) => item.inbound).length}`}
            />
          </>
        )}
      </div>
    </div>
  );
}
