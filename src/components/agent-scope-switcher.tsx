import type { CSSProperties } from "react";

import type { AgentSwitchTarget } from "@/lib/subagent-messages";
import { cn } from "@/lib/utils";

/**
 * Canvas-toolbar main / child agent switcher. One control covers every view
 * that reads the active session (topology, trajectory, AGENT RECORD), so the
 * narrow LOG header no longer has to carry it. Every child run stays directly
 * selectable (not only the newest one); the MAIN chip is the way back.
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
  const hasChildren = targets.some((target) => target.role === "subagent");
  return (
    <div
      aria-label="主 / 子 Agent 切换"
      className="agent-scope-switcher"
      role="group"
    >
      {targets.map((target) => {
        const active = target.sessionKey === activeSessionKey;
        const roleLabel = target.role === "main" ? "MAIN" : "SUB AGENT";
        const details = [
          target.role === "main"
            ? `主 Agent · ${target.name}`
            : `子 Agent · ${target.name}`,
          target.handle ? `handle ${target.handle}` : null,
          target.subagentSessionId ? `session ${target.subagentSessionId}` : null,
          target.sessionStatus ? `状态 ${target.sessionStatus}` : null,
          target.link?.parentMessageTitle
            ? `触发消息：${target.link.parentMessageTitle}`
            : null,
          active ? "当前视图" : "切换到此 Agent",
        ].filter(Boolean);
        return (
          <button
            aria-label={`${roleLabel} ${target.name}`}
            aria-pressed={active}
            className={cn(
              "agent-scope-switcher__chip",
              target.role === "subagent" && "is-subagent",
              active && "is-active",
            )}
            data-agent-role={target.role}
            data-session-key={target.sessionKey}
            key={target.sessionKey}
            onClick={() => onSelect(target.sessionKey)}
            style={{ "--agent-depth": target.depth } as CSSProperties}
            title={details.join(" · ")}
            type="button"
          >
            <span className="agent-scope-switcher__role">{roleLabel}</span>
            <span className="agent-scope-switcher__name">{target.name}</span>
          </button>
        );
      })}
      {!hasChildren ? (
        <button
          className="agent-scope-switcher__chip is-placeholder"
          disabled
          title="当前会话没有子 Agent 运行"
          type="button"
        >
          <span className="agent-scope-switcher__role">SUB AGENT</span>
          <span className="agent-scope-switcher__name">—</span>
        </button>
      ) : null}
    </div>
  );
}
