import { useState } from "react";
import { Bot, Check, ChevronDown, GitFork } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <button
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label="切换主 / 子 Agent"
          className="agent-scope-select"
          data-agent-role={active.role}
          title={`当前视图：${activeSubagent ? "子 Agent" : "主 Agent"} · ${activeTitle} · 点击切换流程`}
          type="button"
        >
          <span className="agent-scope-select__badge">
            <ActiveIcon aria-hidden="true" />
            <span>{activeSubagent ? "SUB AGENT" : "MAIN"}</span>
          </span>
          <span className="agent-scope-select__current">
            <span className="agent-scope-select__name">{activeTitle}</span>
            <span className="agent-scope-select__meta">
              {activeSubagent && active.link
                ? `FAN-OUT ${describeSubagentFanout(active.link)} · FAN-IN ${describeSubagentFanin(active.link)}`
                : `FAN-OUT ${total} · FAN-IN ${returned}/${total}`}
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className="agent-scope-select__chevron"
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="agent-switch-menu" sideOffset={6}>
        <div className="agent-switch-menu__head">
          <span>AGENT FLOW</span>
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
              : `MAIN · ${target.name}`;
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
            return (
              <button
                aria-selected={isActive}
                className={cn(
                  "agent-switch-item",
                  isSubagent && "is-subagent",
                  isActive && "is-active",
                )}
                key={target.sessionKey}
                onClick={() => {
                  setOpen(false);
                  onSelect(target.sessionKey);
                }}
                role="option"
                title={
                  link
                    ? `${title} · ${subtitle} · FAN-OUT ${describeSubagentFanout(link)} · FAN-IN ${fanin}`
                    : `${title} · ${subtitle}`
                }
                type="button"
              >
                <span
                  className="agent-switch-item__avatar"
                  data-role={target.role}
                >
                  <Icon aria-hidden="true" />
                </span>
                <span className="agent-switch-item__body">
                  <span className="agent-switch-item__title">{title}</span>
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
                    {link ? (
                      <span
                        className="agent-switch-item__stat is-data"
                        title={`DATA TO CHILD：${describeMessageDataPass(link.outbound)}`}
                      >
                        ↓ {compactPass(link.outbound, false, 24)}
                      </span>
                    ) : null}
                    {link ? (
                      <span
                        className="agent-switch-item__stat is-data"
                        title={`DATA FROM CHILD：${describeMessageDataPass(link.inbound)}`}
                      >
                        ↑ {compactPass(link.inbound, !link.returned, 24)}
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
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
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

function ContextSegment({
  kind,
  label,
  value,
  title,
  pending = false,
}: {
  kind: "trigger" | "flow" | "link" | "data";
  label: string;
  value: string;
  title: string;
  pending?: boolean;
}) {
  return (
    <span
      className={cn("agent-context-seg", `is-${kind}`)}
      data-pending={pending ? "true" : undefined}
      title={title}
    >
      <span className="agent-context-seg__label">{label}</span>
      <span className="agent-context-seg__value">{value}</span>
    </span>
  );
}

/**
 * Session correlation strip merged into the canvas toolbar — the identity card
 * used to take a whole block inside AGENT RECORD; its facts now fill the
 * header as light, divider-separated segments (trigger, flow, link, data) on
 * one line, with full detail in each segment's title. A main session with no
 * child runs renders nothing (nothing to correlate).
 */
export function AgentContextBar({
  summary,
  onOpenSession,
}: {
  summary: SessionAgentSummary;
  onOpenSession?: (sessionKey: string) => void;
}) {
  const { identity, parent, link, fanout, fanin } = summary;
  return (
    <div
      aria-label="主 / 子 Agent 关联信息"
      className="agent-context-bar"
    >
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
          <span className="agent-context-bar__parent-role">MAIN</span>
          <span className="agent-context-bar__parent-name">{parent.name}</span>
        </button>
      ) : null}
      {link ? (
        <>
          <ContextSegment
            kind="trigger"
            label="TRIGGER"
            title={`触发消息：${describeSubagentTrigger(link)} · 关联键：${correlationSummary(link)}`}
            value={`${link.parentMessageTitle ?? "未捕获"}${
              link.spawnSequence
                ? ` · ${formatLogSequence(link.spawnSequence)}`
                : ""
            }`}
          />
          <ContextSegment
            kind="flow"
            label="FLOW"
            title={`FAN-OUT ${describeSubagentFanout(link)}（同名派发组内位置） · FAN-IN ${describeSubagentFanin(link)}（已返回位置）`}
            value={`FAN-OUT ${describeSubagentFanout(link)} · FAN-IN ${describeSubagentFanin(link)}`}
          />
          <ContextSegment
            kind="link"
            label="LINK"
            title={`关联键：${correlationSummary(link)}`}
            value={`${link.parentSessionId ?? "?"} → ${
              link.childSessionId ?? link.handle ?? "?"
            }${link.handle ? ` · ${link.handle}` : ""}`}
          />
          <ContextSegment
            kind="data"
            label="DATA"
            pending={!link.returned}
            title={`下发（主 → 子，DATA TO CHILD）：${describeMessageDataPass(link.outbound)}\n回传（子 → 主，DATA FROM CHILD）：${describeMessageDataPass(link.inbound)}`}
            value={`↓ 下发 ${compactPass(link.outbound, false, 20)} · ↑ 回传 ${compactPass(
              link.inbound,
              !link.returned,
              20,
            )}`}
          />
        </>
      ) : (
        <>
          <ContextSegment
            kind="flow"
            label="FAN-OUT"
            title={
              fanout.length
                ? `FAN-OUT ${fanout.length} 个子 Agent：${fanout
                    .map(
                      (item) =>
                        `${item.name} ${describeSubagentFanout(item)}（触发：${describeSubagentTrigger(item)}）`,
                    )
                    .join("；")}`
                : "FAN-OUT 0 · 无子 Agent"
            }
            value={
              fanout.length ? `${fanout.length} 个子 Agent` : "0 · 无子 Agent"
            }
          />
          <ContextSegment
            kind="flow"
            label="FAN-IN"
            title={`FAN-IN ${fanin.length}/${fanout.length} 已返回${
              fanin.length
                ? `：${fanin
                    .map(
                      (item) => `${item.name} ${describeSubagentFanin(item)}`,
                    )
                    .join("、")}`
                : ""
            }`}
            value={`${fanin.length}/${fanout.length} 已返回`}
          />
          <ContextSegment
            kind="data"
            label="DATA"
            title={
              fanout.length
                ? fanout
                    .map(
                      (item) =>
                        `${item.description || item.name} 下发（主 → 子）：${describeMessageDataPass(item.outbound)}\n${item.description || item.name} 回传（子 → 主）：${describeMessageDataPass(item.inbound)}`,
                    )
                    .join("\n")
                : "DATA：没有子 Agent 通信数据"
            }
            value={
              fanout.length
                ? `↓${fanout.filter((item) => item.outbound).length} 下发 ↑${
                    fanout.filter((item) => item.inbound).length
                  } 回传`
                : "无通信"
            }
          />
        </>
      )}
    </div>
  );
}
