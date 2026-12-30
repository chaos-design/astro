import type { CSSProperties } from "react";
import { Bot, ChevronDown, GitFork } from "lucide-react";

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

/**
 * Canvas-toolbar main / child agent switcher. One control covers every view
 * that reads the active session (topology, trajectory, AGENT RECORD), so the
 * narrow LOG header no longer has to carry it. Every child run stays directly
 * selectable; the MAIN chip is the way back. A session without any child run
 * renders no switcher at all — there is nothing to switch to.
 */
export function AgentScopeSwitcher({
  targets,
  activeSessionKey,
  onSelect,
}: {
  targets: readonly AgentSwitchTarget[];
  activeSessionKey: string;
  onSelect: (sessionKey: string) => void;
}) {
  if (!targets.some((target) => target.role === "subagent")) {
    return null;
  }
  const multi =
    targets.filter((target) => target.role === "subagent").length > 1;
  return (
    <div
      aria-label="主 / 子 Agent 切换"
      className="agent-scope-switcher"
      role="group"
    >
      {targets.map((target) => {
        const active = target.sessionKey === activeSessionKey;
        const isSubagent = target.role === "subagent";
        const roleLabel = isSubagent ? "SUB AGENT" : "MAIN";
        const Icon = isSubagent ? GitFork : Bot;
        const details = [
          isSubagent
            ? `子 Agent · ${target.name}`
            : `主 Agent · ${target.name}`,
          target.handle ? `handle ${target.handle}` : null,
          target.subagentSessionId ? `session ${target.subagentSessionId}` : null,
          target.sessionStatus ? `状态 ${target.sessionStatus}` : null,
          target.link
            ? `FAN-OUT ${describeSubagentFanout(target.link)} · FAN-IN ${describeSubagentFanin(target.link)}`
            : null,
          target.link?.parentMessageTitle
            ? `触发消息：${target.link.parentMessageTitle}`
            : null,
          active ? "当前视图" : "切换到此 Agent",
        ].filter(Boolean);
        return (
          <button
            aria-label={`${roleLabel} ${target.name}`}
            aria-pressed={active}
            className={cn("agent-scope-switcher__chip", active && "is-active")}
            data-agent-role={target.role}
            data-session-key={target.sessionKey}
            key={target.sessionKey}
            onClick={() => onSelect(target.sessionKey)}
            style={{ "--agent-depth": target.depth } as CSSProperties}
            title={details.join(" · ")}
            type="button"
          >
            <Icon aria-hidden="true" className="agent-scope-switcher__icon" />
            <span className="agent-scope-switcher__role">{roleLabel}</span>
            <span className="agent-scope-switcher__name">{target.name}</span>
            {isSubagent && multi && target.link ? (
              <span className="agent-scope-switcher__pos">
                {target.link.fanout.index}/{target.link.fanout.total}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * AGENT RECORD header variant: a compact dropdown listing MAIN and each child
 * run, so the reading view can switch main / sub agent without spending the
 * whole toolbar line on segment chips. Renders nothing when there is no child
 * run to switch to.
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
  const children = targets.filter((target) => target.role === "subagent");
  if (children.length === 0) {
    return null;
  }
  const active =
    targets.find((target) => target.sessionKey === activeSessionKey) ??
    targets[0];
  const isSubagent = active.role === "subagent";
  const Icon = isSubagent ? GitFork : Bot;
  return (
    <div
      className="agent-scope-select"
      data-agent-role={active.role}
      title={`当前视图：${isSubagent ? "子 Agent" : "主 Agent"} · ${active.name}（下拉切换主 / 子 Agent）`}
    >
      <span className="agent-scope-select__badge">
        <Icon aria-hidden="true" />
        <span>{isSubagent ? "SUB AGENT" : "MAIN"}</span>
      </span>
      <select
        aria-label="切换主 / 子 Agent"
        className="agent-scope-select__control"
        onChange={(event) => onSelect(event.target.value)}
        value={activeSessionKey}
      >
        {targets.map((target) => {
          const label =
            target.role === "main"
              ? `MAIN · ${target.name}`
              : `SUB AGENT · ${target.name}${
                  target.link
                    ? ` · ${target.link.fanout.index}/${target.link.fanout.total}`
                    : ""
                }${target.handle ? ` (${target.handle})` : ""}`;
          return (
            <option key={target.sessionKey} value={target.sessionKey}>
              {label}
            </option>
          );
        })}
      </select>
      <ChevronDown aria-hidden="true" className="agent-scope-select__chevron" />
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
            title={`FAN-OUT ${describeSubagentFanout(link)} · FAN-IN ${describeSubagentFanin(link)}`}
            value={`OUT ${describeSubagentFanout(link)} · IN ${describeSubagentFanin(link)}`}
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
            title={`DATA TO CHILD：${describeMessageDataPass(link.outbound)}\nDATA FROM CHILD：${describeMessageDataPass(link.inbound)}`}
            value={`↓ ${compactPass(link.outbound, false, 22)}  ↑ ${compactPass(
              link.inbound,
              !link.returned,
              22,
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
              fanout.length
                ? `${fanout.length} · ${fanout
                    .map((item) => `${item.name} ${describeSubagentFanout(item)}`)
                    .join(" / ")}`
                : "0 · 无子 Agent"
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
            title={fanout
              .map(
                (item) =>
                  `${item.name} → ${describeMessageDataPass(item.outbound)}\n${item.name} ← ${describeMessageDataPass(item.inbound)}`,
              )
              .join("\n")}
            value={`↓${fanout.filter((item) => item.outbound).length} ↑${
              fanout.filter((item) => item.inbound).length
            }`}
          />
        </>
      )}
    </div>
  );
}
