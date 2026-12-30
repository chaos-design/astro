import { memo, useMemo } from "react";
import { OthersAgentIcon } from "./agent-icons";
import { PlatformIcon } from "./platform-icon";
import {
  SearchablePicker,
  type SearchableOption,
} from "./searchable-picker";
import { agentOptions } from "@/config/atom-platforms";
import { cn } from "@/lib/utils";
import { OTHERS_AGENT_ID } from "@/lib/run-history-window";
import type { PlatformId } from "@/types/trace";

type AgentValue = PlatformId | typeof OTHERS_AGENT_ID;

/**
 * Every configured agent plus the trailing "Others" catch-all, in dropdown
 * display order (the agent list itself is ordered by atom-platforms.ts).
 * Icons are part of the option model so one shared picker renders both the
 * console's agent switch and the mapping page's source switch identically.
 */
const agentSelectOptions: ReadonlyArray<SearchableOption & { id: AgentValue }> = [
  ...agentOptions.map((agent) => ({
    id: agent.id,
    label: agent.label,
    icon: <PlatformIcon platform={agent.id} />,
  })),
  { id: OTHERS_AGENT_ID, label: "Others", icon: <OthersAgentIcon /> },
];

export const AgentSelect = memo(function AgentSelect({
  value,
  onChange,
  liveAgents,
}: {
  value: AgentValue;
  onChange: (value: AgentValue) => void;
  /**
   * Picker entries that have a message executing right now. RUN HISTORY only
   * ever lists the selected agent, so this dot is what tells the user that a
   * neighbour is running — the one thing the old machine-wide list used to
   * signal by mixing that neighbour's rows into every view.
   */
  liveAgents?: ReadonlySet<string>;
}) {
  const options = useMemo(
    () =>
      agentSelectOptions.map((option) => ({
        ...option,
        live: liveAgents?.has(option.id),
      })),
    [liveAgents],
  );

  return (
    <SearchablePicker
      align="end"
      ariaLabel="切换智能体平台"
      className={cn("platform-select", `platform-select--${value}`)}
      emptyLabel={(query) => `没有匹配“${query}”的智能体`}
      onChange={(next) => onChange(next as AgentValue)}
      options={options}
      placeholder="搜索名称或 ID"
      searchLabel="搜索智能体"
      value={value}
    />
  );
});
