import { ChevronLeft, ChevronRight } from "lucide-react";

import { getEventSummary } from "@/lib/trace-model";
import type { TracePromptRun } from "@/types/trace";

/**
 * ‹ n/N › message stepping for the run being read. It sits beside the agent
 * badge in the canvas toolbar — the one top header, not a second row inside
 * the record — so the reader switches messages from the same place that names
 * the producing agent. The parent owns the navigation; the LOG lands on the
 * target's anchor event.
 */
export function MessageStepper({
  activeKey,
  onStep,
  runs,
}: {
  activeKey: string;
  onStep: (delta: 1 | -1) => void;
  runs: readonly TracePromptRun[];
}) {
  // An unset selection counts as the newest message: the stepper renders as
  // soon as the session has two messages, not only after the first pick.
  const found = runs.findIndex((run) => run.key === activeKey);
  const index = found >= 0 ? found : runs.length - 1;
  if (runs.length < 2) {
    return null;
  }
  const earlier = index > 0 ? runs[index - 1] : null;
  const later = index < runs.length - 1 ? runs[index + 1] : null;
  const titleFor = (run: TracePromptRun | null) =>
    run
      ? getEventSummary(run.prompt).slice(0, 120).replace(/\s+/g, " ")
      : "";
  return (
    <span className="run-stepper">
      <button
        aria-label="上一条消息"
        className="run-stepper__button"
        disabled={!earlier}
        onClick={() => {
          if (earlier) {
            onStep(-1);
          }
        }}
        title={earlier ? `上一条：${titleFor(earlier)}` : undefined}
        type="button"
      >
        <ChevronLeft aria-hidden="true" />
      </button>
      <span className="run-stepper__count">
        {index + 1}/{runs.length}
      </span>
      <button
        aria-label="下一条消息"
        className="run-stepper__button"
        disabled={!later}
        onClick={() => {
          if (later) {
            onStep(1);
          }
        }}
        title={later ? `下一条：${titleFor(later)}` : undefined}
        type="button"
      >
        <ChevronRight aria-hidden="true" />
      </button>
    </span>
  );
}
