/**
 * Pure read-side projection of the mapping payload. The view renders this
 * model only; it never re-derives precedence, filters raw fields, or prints
 * transport keys. Rule semantics stay in `shared/mapping-rules.cjs`.
 */

import {
  CANONICAL_EVENT_NAMES,
  builtinCaptureRules,
  builtinEventAtomMap,
  sortRulesByPrecedence,
  type Diagnostic,
  type MappingRule,
  type RuleLayer,
} from "../../shared/mapping-rules.ts";
import {
  mappingNoMatchText,
  mappingViewCopy,
  getCanonicalEventNote,
} from "../config/mapping-copy.ts";

export type MappingViewMode = "table" | "builtin" | "graph";

export type MappingLayerSummary = {
  layer: RuleLayer | "builtin";
  present: boolean;
  status?: string;
  reason?: string | null;
  source?: Record<string, unknown> | null;
  ruleCount?: number;
  diagnostics?: Diagnostic[];
  error?: string;
};

/** Lives here so the model has no dependency on the React view. */
export type MappingRulesPayload = {
  generatedAt?: string;
  layers: MappingLayerSummary[];
  rules: MappingRule[];
  builtinEventAtomMap: Record<string, string>;
};

export type MappingRuleRow = {
  eventName: string;
  note: string;
  builtinAtom: string;
  effectiveAtom: string;
  layer: "builtin" | "local" | "remote";
  overridden: boolean;
};

export type MappingCaptureRow = {
  id: string;
  from: string;
  to: string;
  /**
   * Tag chips for the 采集段 panel. Fixed vocabulary:
   * - `<status>` (engine STATUSES) → "writes payload.status"
   * - `改名 N` → "renames N payload fields to the canonical shape"
   * - `条件 · <field> <op>` → "only fires when the payload field predicate holds"
   * - `丢弃` → "event is dropped, never written to the trace"
   * Definitions live in `mapping-copy.ts` (`captureTagDefs`), one spot.
   */
  tags: string[];
};

export type MappingLayerCard = {
  id: string;
  title: string;
  status: string;
  note: string;
  /** One line explaining how this layer feeds the rule table on the left. */
  assoc: string;
  details: Array<{ label: string; value: string }>;
};

export type MappingViewModel = {
  rows: MappingRuleRow[];
  captureRows: MappingCaptureRow[];
  layers: MappingLayerCard[];
  modeOptions: Array<{ id: MappingViewMode; label: string; hint: string }>;
  tableEmptyText: string;
  captureEmptyText: string;
  sourceNote: string;
};

/** Highest-precedence matching projection per event, source-filtered. */
function winningRules(rules: MappingRule[], source: string) {
  const winners = new Map<string, MappingRule>();
  for (const rule of sortRulesByPrecedence(rules)) {
    const event = rule.when?.event;
    if (rule.kind !== "projection" || !event) continue;
    if (rule.source && rule.source !== source) continue;
    if (!winners.has(event)) winners.set(event, rule);
  }
  return winners;
}

/**
 * One "why this layer matters" line per card, so a reader stops asking what
 * the right column is for: each card names how it feeds the table on the
 * left instead of only describing where it is stored.
 */
function layerAssociation(id: RuleLayer | "builtin"): string {
  return mappingViewCopy.layerAssoc[id];
}

/**
 * The rule that currently decides one event's landing, using the same
 * precedence and source filter as the effective map. The editor's read-only
 * "view rule" mode shows this exact object, so the row a reader clicks and the
 * rule they inspect can never disagree.
 */
export function getEffectiveRule(
  payload: MappingRulesPayload | null,
  source: string,
  eventName: string,
): { rule: MappingRule | null; builtinAtom: string; effectiveAtom: string } {
  const builtinAtom =
    payload?.builtinEventAtomMap?.[eventName] || builtinEventAtomMap()[eventName] ||
    "trace-append";
  const rule = winningRules(payload?.rules || [], source).get(eventName) || null;
  return {
    rule,
    builtinAtom,
    effectiveAtom: rule?.then?.atom || builtinAtom,
  };
}

/**
 * The canvas overlay and the rule table must name the same active rule.
 * Both read this function, so precedence and source filtering have one home.
 */
export function buildEffectiveAtomMap(
  payload: MappingRulesPayload | null,
  source: string,
): Record<string, string> {
  const map: Record<string, string> = {
    ...(payload?.builtinEventAtomMap || builtinEventAtomMap()),
  };
  // Canonical events absent from the builtin map still land on trace-append.
  for (const name of CANONICAL_EVENT_NAMES) if (!map[name]) map[name] = "trace-append";
  for (const [event, rule] of winningRules(payload?.rules || [], source)) {
    const atom = rule.then?.atom;
    if (atom) map[event] = atom;
  }
  return map;
}

function layerCard(
  id: RuleLayer,
  summary: MappingLayerSummary | undefined,
  baseMap: Record<string, string>,
  captureCount: number,
): MappingLayerCard {
  const details: Array<{ label: string; value: string }> = [];
  let status = summary?.present ? "已加载" : "未配置";
  let note: string = mappingViewCopy.layerNotes[id];

  if (id === "builtin") {
    status = "已加载";
    details.push(
      { label: "事件落点", value: `${Object.keys(baseMap).length} 条` },
      { label: "采集段", value: `${captureCount} 条` },
    );
  } else if (!summary?.present) {
    const statusText: Record<string, string> = {
      loaded: "已加载",
      error: "加载失败",
      invalid: "文档无效",
      "not-configured": id === "remote" ? "默认关闭" : "未配置",
    };
    status = statusText[summary?.status || ""] || (id === "remote" ? "默认关闭" : "未配置");
    note = id === "remote" ? mappingViewCopy.remoteMissing : mappingViewCopy.noLocalRules;
    const reason = summary?.error || summary?.reason;
    if (reason) details.push({ label: "原因", value: String(reason) });
  } else {
    const source = summary.source || {};
    if (id === "local" && typeof source.path === "string") {
      details.push({ label: "位置", value: source.path });
    }
    if (id === "remote" && typeof source.url === "string") {
      details.push({ label: "地址", value: source.url });
    }
    if (typeof summary.ruleCount === "number") {
      details.push({ label: "规则", value: `${summary.ruleCount} 条` });
    }
  }

  return { id, title: mappingViewCopy.layerTitles[id], status, note, assoc: layerAssociation(id), details };
}

export function buildMappingViewModel({
  payload,
  source,
  query,
}: {
  payload: MappingRulesPayload | null;
  source: string;
  query: string;
}): MappingViewModel {
  const baseMap = payload?.builtinEventAtomMap || builtinEventAtomMap();
  const rules = payload?.rules || [];
  const winners = winningRules(rules, source);
  const needle = query.trim().toLowerCase();

  const names = [...CANONICAL_EVENT_NAMES];
  for (const name of [
    ...Object.keys(baseMap),
    ...rules.map((rule) => rule.when?.event),
  ]) {
    if (name && !names.includes(name)) names.push(name);
  }

  const allRows: MappingRuleRow[] = names.map((eventName) => {
    const builtinAtom = baseMap[eventName] || "trace-append";
    const winner = winners.get(eventName);
    return {
      eventName,
      note: getCanonicalEventNote(eventName).meaning,
      builtinAtom,
      effectiveAtom: winner?.then?.atom || builtinAtom,
      layer: winner?.layer || "builtin",
      overridden: Boolean(winner),
    };
  });

  const rows = needle
    ? allRows.filter((row) =>
        [row.eventName, row.note, row.builtinAtom, row.effectiveAtom].some((value) =>
          value.toLowerCase().includes(needle),
        ),
      )
    : allRows;

  const allCaptureRows = builtinCaptureRules(source).map((rule) => {
    const tags: string[] = [];
    if (rule.then?.status) tags.push(rule.then.status);
    if (rule.then?.drop) tags.push("丢弃");
    const match = rule.when?.match;
    if (match && Object.keys(match).length > 0) {
      for (const [field, clause] of Object.entries(match)) {
        const [op] = Object.keys(clause);
        tags.push(`条件 · ${field} ${op}`);
      }
    }
    if (rule.then?.rename) tags.push(`改名 ${Object.keys(rule.then.rename).length}`);
    return {
      id: rule.id,
      from: String(rule.when?.event || ""),
      to: String(rule.then?.eventName || rule.when?.event || ""),
      tags,
    };
  });
  const captureRows = needle
    ? allCaptureRows.filter((row) =>
        [row.from, row.to, row.id, ...row.tags].some((value) =>
          value.toLowerCase().includes(needle),
        ),
      )
    : allCaptureRows;

  const summaries = new Map(
    (payload?.layers || []).map((layer) => [layer.layer, layer]),
  );
  const layers = (["builtin", "local", "remote"] as const).map((id) =>
    layerCard(id, summaries.get(id), baseMap, allCaptureRows.length),
  );

  return {
    rows,
    captureRows,
    layers,
    modeOptions: mappingViewCopy.modes.map((mode) => ({ ...mode })),
    tableEmptyText: needle
      ? mappingNoMatchText(query.trim())
      : mappingViewCopy.noLocalRules,
    captureEmptyText: mappingViewCopy.captureEmpty,
    sourceNote: mappingViewCopy.help,
  };
}
