/**
 * CAPTURED PAYLOAD's docked reading: the permanent lower half of the left
 * column, a peer of RUN HISTORY above it. It is one shell of the shared
 * `PayloadSurface` — the enlarged dialog is the other — so the two never show
 * different views or a second copy of the selection. The panel owns only the
 * states the surface does not draw: a skeleton while the first snapshot is in
 * flight, and the "pick a run" empty state; once a run is open it hands the
 * whole region to `<PayloadSurface mode="docked">`, whose header carries the
 * eyebrow, the platform mark, the Agent / Preview / Code switch and the
 * expand-into-dialog control.
 */
import {
  PayloadSurface,
} from "@/components/payload-surface";
import type { PayloadViewMode } from "@/config/app-config";
import type {
  PayloadDocument,
} from "@/lib/payload-document";
import type {
  RunTerminalReason,
  TracePromptRun,
  TraceRunStatus,
} from "@/types/trace";

export type CapturedPayloadPanelProps = {
  /** The one projection both the docked panel and the dialog read. */
  document: PayloadDocument;
  /** Events not loaded yet (and not the demo): a skeleton, never "0 runs". */
  loading: boolean;
  viewMode: PayloadViewMode;
  onViewModeChange: (mode: PayloadViewMode) => void;
  agentRunDurationMs?: number | null;
  agentRunExecuting?: boolean;
  agentRunState?: {
    status: TraceRunStatus;
    reason: RunTerminalReason | null;
    detail: string | null;
  } | null;
  apiBase: string;
  messageStepper?: {
    activeKey: string;
    onStep: (delta: 1 | -1) => void;
    runs: readonly TracePromptRun[];
  } | null;
  followAvailable?: boolean;
  following?: boolean;
  onFollowingChange?: (following: boolean) => void;
  onSelectAtom: (atomId: string, eventId: string) => void;
  onReturnToBottom?: () => void;
  /** Open the enlarged dialog with the same document. */
  onExpand: () => void;
  selectedEventId: string;
};

export function CapturedPayloadPanel({
  document,
  loading,
  viewMode,
  onViewModeChange,
  agentRunDurationMs = null,
  agentRunExecuting = false,
  agentRunState = null,
  apiBase,
  messageStepper = null,
  followAvailable = false,
  following = false,
  onFollowingChange,
  onSelectAtom,
  onReturnToBottom,
  onExpand,
  selectedEventId,
}: CapturedPayloadPanelProps) {
  // A run is open once the projection carries the chain; without a selected
  // event the surface still shows the run's last atom, so the empty state is
  // only for "no run at all", never a run whose newest payload is blank.
  const hasRun = document.atoms.length > 0;

  if (hasRun && !loading) {
    return (
      <PayloadSurface
        agentRunDurationMs={agentRunDurationMs}
        agentRunExecuting={agentRunExecuting}
        agentRunState={agentRunState}
        apiBase={apiBase}
        document={document}
        documentKey={document.key}
        followAvailable={followAvailable}
        following={following}
        label="CAPTURED PAYLOAD"
        messageStepper={messageStepper}
        mode="docked"
        onExpand={onExpand}
        onFollowingChange={onFollowingChange}
        onOpenChange={() => undefined}
        onReturnToBottom={onReturnToBottom}
        onSelectAtom={onSelectAtom}
        open
        scope="output"
        selectedEventId={selectedEventId}
        viewMode={viewMode}
        onViewModeChange={onViewModeChange}
      />
    );
  }

  return (
    <section aria-label="CAPTURED PAYLOAD" className="captured-payload-panel">
      <div className="captured-payload-panel__bar">
        <span className="eyebrow">CAPTURED PAYLOAD</span>
      </div>
      {loading ? (
        <div className="captured-payload-panel__body" role="status">
          <div aria-hidden="true" className="captured-payload-panel__skeleton">
            <i />
            <i />
            <i />
          </div>
          <small>正在载入捕获事件…</small>
        </div>
      ) : (
        <div className="captured-payload-panel__body captured-payload-panel__empty">
          选择一条运行查看捕获载荷
        </div>
      )}
    </section>
  );
}
