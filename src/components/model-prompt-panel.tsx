import { useMemo, useState } from "react";
import { Clock3, Crosshair, FileDiff, GitCompareArrows, Layers } from "lucide-react";

import { MarkdownView } from "@/components/markdown-view";
import { formatDurationMs } from "@/lib/duration-label";
import {
  diffModelPrompt,
  modelPromptChangeLabel,
  modelPromptDiffToMarkdown,
  type ModelPromptGroup,
  type ModelPromptSequences,
  type ModelPromptVersion,
} from "@/lib/model-prompt";
import { payloadToMarkdown } from "@/lib/payload-markdown";

export type ModelPromptPanelProps = {
  sequences: ModelPromptSequences;
  /** Agent group to open first (`main` or an attribution origin). */
  activeAgentKey?: string | null;
  /** Event id of the version the reader landed on (inspector / transcript). */
  selectedEventId?: string | null;
  onLocateEvent?: (eventId: string) => void;
  formatClock: (timestamp: string | number) => string;
  formatDate: (timestamp: string | number) => string;
  /** `agent` sits inside the Prompt step; `inspector` fills the Input tab. */
  variant?: "agent" | "inspector";
};

type Selection = {
  groupKey: string;
  base: number;
  compare: number;
};

function versionTime(
  version: ModelPromptVersion,
  formatDate: (timestamp: string | number) => string,
  formatClock: (timestamp: string | number) => string,
): string {
  return `${formatDate(version.executedAt)} ${formatClock(version.executedAt)}`;
}

function previousVersionOf(
  versions: readonly ModelPromptVersion[],
  version: ModelPromptVersion,
): ModelPromptVersion | undefined {
  return (
    versions.find((candidate) => candidate.version === version.parentVersion) ??
    versions[versions.indexOf(version) - 1]
  );
}

/**
 * MODEL PROMPT version sequence + git-diff style comparison (issue #43).
 *
 * Reads the one `ModelPromptSequences` projection (`buildModelPromptSequences`)
 * and the one diff (`diffModelPrompt`); the full state preview goes through
 * `payloadToMarkdown`, so no second renderer exists. Any two versions of the
 * same agent can be compared; the default pair is the latest version against
 * its `parentVersion`.
 */
export function ModelPromptPanel({
  sequences,
  activeAgentKey = null,
  selectedEventId = null,
  onLocateEvent,
  formatClock,
  formatDate,
  variant = "agent",
}: ModelPromptPanelProps) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const groups = sequences.groups;
  const preferredKey =
    selection && groups.some((group) => group.key === selection.groupKey)
      ? selection.groupKey
      : activeAgentKey && groups.some((group) => group.key === activeAgentKey)
        ? activeAgentKey
        : groups[0]?.key ?? "";
  const group: ModelPromptGroup | undefined =
    groups.find((candidate) => candidate.key === preferredKey) ?? groups[0];
  const versions = group?.versions ?? [];
  const latest = versions[versions.length - 1];

  const compareVersion =
    selection && selection.groupKey === group?.key
      ? versions.find((version) => version.version === selection.compare) ?? latest
      : versions.find((version) => version.eventId === selectedEventId) ?? latest;
  const baseVersion =
    selection && selection.groupKey === group?.key
      ? versions.find((version) => version.version === selection.base) ??
        (compareVersion ? previousVersionOf(versions, compareVersion) : undefined)
      : compareVersion
        ? previousVersionOf(versions, compareVersion)
        : undefined;

  const diff = useMemo(
    () =>
      baseVersion && compareVersion
        ? diffModelPrompt(baseVersion.state, compareVersion.state)
        : null,
    [baseVersion, compareVersion],
  );
  const diffMarkdown = useMemo(
    () => (diff ? modelPromptDiffToMarkdown(diff) : ""),
    [diff],
  );
  const stateMarkdown = useMemo(
    () =>
      compareVersion
        ? payloadToMarkdown({ modelPrompt: compareVersion.state })
        : "",
    [compareVersion],
  );

  if (!group || !versions.length || !latest) {
    return null;
  }

  const selectCompare = (version: ModelPromptVersion) => {
    const previous = previousVersionOf(versions, version);
    setSelection({
      groupKey: group.key,
      base: previous && previous.version !== version.version ? previous.version : version.version,
      compare: version.version,
    });
  };

  const selectBase = (value: number) => {
    if (!compareVersion) {
      return;
    }
    setSelection({
      groupKey: group.key,
      base: value,
      compare: compareVersion.version,
    });
  };

  const selectCompareValue = (value: number) => {
    const next = versions.find((version) => version.version === value);
    if (next) {
      selectCompare(next);
    }
  };

  const deltaMs =
    baseVersion && compareVersion
      ? Date.parse(compareVersion.executedAt) - Date.parse(baseVersion.executedAt)
      : NaN;
  const showDiff =
    Boolean(diff) &&
    Boolean(baseVersion) &&
    Boolean(compareVersion) &&
    baseVersion?.version !== compareVersion?.version;

  return (
    <section
      aria-label="模型 prompt 版本序列"
      className={`model-prompt-panel model-prompt-panel--${variant}`}
      data-agent-group={group.key}
    >
      <header className="model-prompt-panel__head">
        <span className="model-prompt-panel__title">
          <Layers aria-hidden="true" />
          MODEL PROMPT
          <span className="model-prompt-panel__count">
            {versions.length} 版本
          </span>
        </span>
        {group.subagent ? (
          <span
            className="model-prompt-panel__agent"
            data-agent-role="subagent"
            title={`子 Agent · ${group.label}`}
          >
            SUB AGENT · {group.label}
          </span>
        ) : (
          <span className="model-prompt-panel__agent" data-agent-role="main">
            MAIN
          </span>
        )}
        {groups.length > 1 ? (
          <div
            aria-label="选择 Agent 的 prompt 序列"
            className="model-prompt-panel__groups"
            role="group"
          >
            {groups.map((candidate) => (
              <button
                aria-pressed={candidate.key === group.key}
                className="model-prompt-panel__group"
                key={candidate.key}
                onClick={() =>
                  setSelection({
                    groupKey: candidate.key,
                    base: candidate.versions[candidate.versions.length - 1]?.version ?? 0,
                    compare: candidate.versions[candidate.versions.length - 1]?.version ?? 0,
                  })
                }
                title={
                  candidate.subagent
                    ? `子 Agent · ${candidate.label} · ${candidate.versions.length} 版本`
                    : `主 Agent · ${candidate.versions.length} 版本`
                }
                type="button"
              >
                {candidate.subagent ? `SUB · ${candidate.label}` : "MAIN"}
              </button>
            ))}
          </div>
        ) : null}
      </header>

      <ol className="model-prompt-panel__versions">
        {versions.map((version) => {
          const isCompare = compareVersion?.version === version.version;
          const isBase = baseVersion?.version === version.version;
          const isSelected = selectedEventId === version.eventId;
          return (
            <li key={version.eventId}>
              {version.chainBreakBefore ? (
                <div
                  className="model-prompt-panel__break"
                  role="separator"
                  title={`上一版本应为 parent v${version.parentVersion ?? "?"}`}
                >
                  断链 · 缺少 v{version.parentVersion ?? "?"}
                </div>
              ) : null}
              <div
                className={`model-prompt-panel__version${
                  isCompare ? " is-compare" : ""
                }${isBase ? " is-base" : ""}${isSelected ? " is-selected" : ""}`}
              >
                <button
                  aria-pressed={isCompare}
                  className="model-prompt-panel__version-main"
                  onClick={() => selectCompare(version)}
                  title="与基准版本对比这一版"
                  type="button"
                >
                  <span className="model-prompt-panel__version-no">v{version.version}</span>
                  <span className="model-prompt-panel__change">
                    {modelPromptChangeLabel(version.changeKinds)}
                  </span>
                  {version.changeInferred ? (
                    <span
                      className="model-prompt-panel__flag"
                      title="变更类型由采集端按与上一版的结构差异推导"
                    >
                      推导
                    </span>
                  ) : null}
                  {version.postCompaction ? (
                    <span
                      className="model-prompt-panel__flag is-compaction"
                      title={
                        version.compactEventId
                          ? `压缩后首个版本 · 关联 ${version.compactEventId}`
                          : "压缩后首个版本"
                      }
                    >
                      post-compaction
                    </span>
                  ) : null}
                  {version.state.truncated ? (
                    <span
                      className="model-prompt-panel__flag is-truncated"
                      title={`超出体积上限，已截断${version.state.truncatedBytes ? ` ${version.state.truncatedBytes} bytes` : ""}`}
                    >
                      已截断
                    </span>
                  ) : null}
                  {version.subagent ? (
                    <span className="model-prompt-panel__flag" data-agent-role="subagent">
                      SUB AGENT · {version.agentName ?? group.label}
                    </span>
                  ) : null}
                  <span className="model-prompt-panel__time">
                    <Clock3 aria-hidden="true" />
                    {versionTime(version, formatDate, formatClock)}
                    {version.executedAtInferred ? (
                      <span
                        className="model-prompt-panel__inferred-time"
                        title="宿主未提供 executedAt，时间取事件 capturedAt"
                      >
                        ~
                      </span>
                    ) : null}
                  </span>
                </button>
                <div className="model-prompt-panel__version-actions">
                  <button
                    aria-pressed={isBase}
                    className="model-prompt-panel__base"
                    onClick={() => selectBase(version.version)}
                    title="设为对比基准"
                    type="button"
                  >
                    BASE
                  </button>
                  {onLocateEvent ? (
                    <button
                      aria-label={`定位到 v${version.version} 的 ModelPrompt 事件`}
                      className="model-prompt-panel__locate"
                      onClick={() => onLocateEvent(version.eventId)}
                      title="定位到该版本事件"
                      type="button"
                    >
                      <Crosshair aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="model-prompt-panel__controls">
        <label className="model-prompt-panel__control">
          <span>基准</span>
          <select
            aria-label="对比基准版本"
            onChange={(event) => selectBase(Number(event.target.value))}
            value={baseVersion?.version ?? compareVersion?.version ?? ""}
          >
            {versions.map((version) => (
              <option key={version.eventId} value={version.version}>
                v{version.version} · {modelPromptChangeLabel(version.changeKinds)}
              </option>
            ))}
          </select>
        </label>
        <label className="model-prompt-panel__control">
          <span>对比</span>
          <select
            aria-label="对比目标版本"
            onChange={(event) => selectCompareValue(Number(event.target.value))}
            value={compareVersion?.version ?? ""}
          >
            {versions.map((version) => (
              <option key={version.eventId} value={version.version}>
                v{version.version} · {modelPromptChangeLabel(version.changeKinds)}
              </option>
            ))}
          </select>
        </label>
        {baseVersion && compareVersion && baseVersion.version !== compareVersion.version ? (
          <span
            className="model-prompt-panel__delta"
            title="两版本执行时间之差"
          >
            <GitCompareArrows aria-hidden="true" />
            {Number.isFinite(deltaMs) && deltaMs >= 0 ? formatDurationMs(deltaMs) : "--"}
          </span>
        ) : null}
      </div>

      {showDiff && baseVersion && compareVersion ? (
        <div className="model-prompt-panel__diff" data-diff-changed={diff?.changed ?? false}>
          <div className="model-prompt-panel__section-title">
            <FileDiff aria-hidden="true" />
            版本对比 · v{baseVersion.version} → v{compareVersion.version}
            {diff?.changed ? null : <span className="model-prompt-panel__same">无差异</span>}
          </div>
          <MarkdownView source={diffMarkdown} />
        </div>
      ) : null}

      <details
        className="model-prompt-panel__state"
        open={!showDiff}
      >
        <summary>
          完整 prompt 状态 · v{compareVersion?.version ?? latest.version}
        </summary>
        <MarkdownView source={stateMarkdown} />
      </details>
    </section>
  );
}
