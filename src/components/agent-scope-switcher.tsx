import type { CSSProperties } from "react";
import { Bot, GitFork } from "lucide-react";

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

function compactPass(pass: MessageDataPass | null, pending = false): string {
  if (!pass) {
    return pending ? "等待返回" : "未捕获";
  }
  const source = pass.text ?? pass.fields[0]?.value ?? "";
  const flat = source.replace(/\s+/g, " ").trim();
  return flat.length > 42 ? `${flat.slice(0, 42)}…` : flat;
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

/**
 * Session correlation strip merged into the canvas toolbar — the identity card
 * used to take a whole block inside AGENT RECORD; its facts now fill the
 * (previously empty) header: trigger message, fan-out / fan-in position,
 * correlation keys and both data directions. A main session with no child runs
 * renders nothing (nothing to correlate).
 */
export function AgentContextBar({
  summary,
  onOpenSession,
}: {
  summary: SessionAgentSummary;
  onOpenSession?: (sessionKey: string) => void;
}) {
  const { identity, parent, link, fanout, fanin } = summary;
  const isChild = identity.role === "subagent";
  if (!isChild && fanout.length === 0) {
    return null;
  }
  return (
    <div
      aria-label="主 / 子 Agent 关联信息"
      className="agent-context-bar"
    >
      {parent ? (
        <button
          className="agent-context-bar__chip is-parent"
          disabled={!onOpenSession || !parent.sessionKey}
          onClick={() => {
            if (parent.sessionKey) {
              onOpenSession?.(parent.sessionKey);
            }
          }}
          title={`返回主 Agent 会话 · ${parent.name}`}
          type="button"
        >
          <span className="agent-context-bar__label">← MAIN</span>
          <span className="agent-context-bar__value">{parent.name}</span>
        </button>
      ) : null}
      {link ? (
        <>
          <span
            className="agent-context-bar__chip is-trigger"
            title={`触发消息：${describeSubagentTrigger(link)} · 触发位置 ${
              link.spawnSequence
                ? `LOG ${formatLogSequence(link.spawnSequence)}`
                : "未捕获"
            }`}
          >
            <span className="agent-context-bar__label">TRIGGER</span>
            <span className="agent-context-bar__value">
              {link.parentMessageTitle ?? "未捕获"}
              {link.spawnSequence
                ? ` · ${formatLogSequence(link.spawnSequence)}`
                : ""}
            </span>
          </span>
          <span
            className="agent-context-bar__chip is-flow"
            title={`FAN-OUT ${describeSubagentFanout(link)} · FAN-IN ${describeSubagentFanin(link)}`}
          >
            <span className="agent-context-bar__label">FAN</span>
            <span className="agent-context-bar__value">
              OUT {describeSubagentFanout(link)} · IN{" "}
              {describeSubagentFanin(link)}
            </span>
          </span>
          <span
            className="agent-context-bar__chip is-link"
            title={`关联键：${correlationSummary(link)}`}
          >
            <span className="agent-context-bar__label">LINK</span>
            <span className="agent-context-bar__value">
              {link.parentSessionId ?? "?"} →{" "}
              {link.childSessionId ?? link.handle ?? "?"}
              {link.handle ? ` · ${link.handle}` : ""}
            </span>
          </span>
          <span
            className="agent-context-bar__chip is-data-out"
            title={`DATA TO CHILD：${describeMessageDataPass(link.outbound)}`}
          >
            <span className="agent-context-bar__label">TO CHILD</span>
            <span className="agent-context-bar__value">
              {compactPass(link.outbound)}
            </span>
          </span>
          <span
            className="agent-context-bar__chip is-data-in"
            data-pending={link.returned ? "false" : "true"}
            title={`DATA FROM CHILD：${describeMessageDataPass(link.inbound)}`}
          >
            <span className="agent-context-bar__label">FROM CHILD</span>
            <span className="agent-context-bar__value">
              {compactPass(link.inbound, !link.returned)}
            </span>
          </span>
        </>
      ) : (
        <>
          <span
            className="agent-context-bar__chip is-flow"
            title={`FAN-OUT ${fanout.length} 个子 Agent：${fanout
              .map(
                (item) =>
                  `${item.name} ${describeSubagentFanout(item)}（触发：${describeSubagentTrigger(item)}）`,
              )
              .join("；")}`}
          >
            <span className="agent-context-bar__label">FAN-OUT</span>
            <span className="agent-context-bar__value">
              {fanout.length} ·{" "}
              {fanout
                .map((item) => `${item.name} ${describeSubagentFanout(item)}`)
                .join(" / ")}
            </span>
          </span>
          <span
            className="agent-context-bar__chip is-flow"
            title={`FAN-IN ${fanin.length}/${fanout.length} 已返回${
              fanin.length
                ? `：${fanin
                    .map(
                      (item) => `${item.name} ${describeSubagentFanin(item)}`,
                    )
                    .join("、")}`
                : ""
            }`}
          >
            <span className="agent-context-bar__label">FAN-IN</span>
            <span className="agent-context-bar__value">
              {fanin.length}/{fanout.length} 已返回
            </span>
          </span>
          <span
            className="agent-context-bar__chip is-data-out"
            title={fanout
              .map(
                (item) =>
                  `${item.name} → ${describeMessageDataPass(item.outbound)}`,
              )
              .join("\n")}
          >
            <span className="agent-context-bar__label">DATA</span>
            <span className="agent-context-bar__value">
              下发 {fanout.filter((item) => item.outbound).length} · 回传{" "}
              {fanout.filter((item) => item.inbound).length}
            </span>
          </span>
        </>
      )}
    </div>
  );
}
