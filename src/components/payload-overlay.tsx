/**
 * CAPTURED PAYLOAD's enlarged reading.
 *
 * This module is a thin dialog wrapper around the shared `PayloadSurface`,
 * which also renders the docked panel in the left column. The content — the
 * Agent / Preview / Code switch, the LOG-standard rail, the hover card, and the
 * embedded-image / Markdown pipeline — lives once in `payload-surface.tsx`;
 * the two surfaces are two shells of that one reading, so neither keeps a
 * second `viewMode` state. The dialog's payload scope inherits the inspector
 * tab it was opened from; the docked panel defaults to `output`. Both read the
 * single `PayloadDocument` the app builds.
 */
import { PayloadSurface } from "@/components/payload-surface";
import type { PayloadViewMode } from "@/config/app-config";
import type {
  PayloadDocument,
  PayloadScope,
} from "@/lib/payload-document";
import type {
  RunTerminalReason,
  TracePromptRun,
  TraceRunStatus,
} from "@/types/trace";

// The prepared-preview cache and its pipeline are defined once, in the shared
// surface; re-exported here so the inspector's Output tab keeps a single import.
export {
  preparePreview,
  type PreparedPreview,
} from "@/components/payload-surface";
// The rail-row type lives in the projection module, not in a UI component.
export type { PayloadOverlayAtom } from "@/lib/payload-document";

export type PayloadOverlayProps = {
  /** The one projection both the docked panel and this dialog read. */
  document: PayloadDocument;
  /** Agent / Preview / Code, controlled by the app so both surfaces agree. */
  viewMode: PayloadViewMode;
  onViewModeChange: (mode: PayloadViewMode) => void;
  /** Inherit the inspector tab this dialog was opened from. */
  scope: PayloadScope;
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
  label: string;
  onFollowingChange?: (following: boolean) => void;
  onOpenChange: (open: boolean) => void;
  onReturnToBottom?: () => void;
  onSelectAtom: (atomId: string, eventId: string) => void;
  open: boolean;
  /** Fallback when no rail row is selected: the dialog's tab payload. */
  payload?: unknown;
  variant?: "default" | "question";
  selectedEventId: string;
};

export function PayloadOverlay({
  document,
  viewMode,
  onViewModeChange,
  scope,
  agentRunDurationMs = null,
  agentRunExecuting = false,
  agentRunState = null,
  apiBase,
  messageStepper = null,
  followAvailable = false,
  following = false,
  label,
  onFollowingChange,
  onOpenChange,
  onReturnToBottom,
  onSelectAtom,
  open,
  payload,
  variant = "default",
  selectedEventId,
}: PayloadOverlayProps) {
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
      label={label}
      messageStepper={messageStepper}
      mode="dialog"
      onFollowingChange={onFollowingChange}
      onOpenChange={onOpenChange}
      onReturnToBottom={onReturnToBottom}
      onSelectAtom={onSelectAtom}
      open={open}
      payload={payload}
      scope={scope}
      selectedEventId={selectedEventId}
      variant={variant}
      viewMode={viewMode}
      onViewModeChange={onViewModeChange}
    />
  );
}
