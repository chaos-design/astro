import {
  AlertTriangle,
  BookOpen,
  Check,
  Cloud,
  Copy,
  FileJson,
  GitBranch,
  Inbox,
  ListTree,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Table2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, memo } from "react";
import {
  ATOM_IDS,
  CANONICAL_EVENT_NAMES,
  PREDICATES,
  STATUSES,
  type Diagnostic,
  type MatchClause,
  type MappingRule,
  type RuleDocument,
  type RuleLayer,
  builtinCaptureRules,
  builtinEventAtomMap,
  validateMappingRules,
} from "../../shared/mapping-rules.ts";
import { JsonCodeBlock, JsonCodeEditor } from "./json-code-editor";
import { MappingNodePreview } from "./mapping-node-preview";
import { PlatformIcon } from "./platform-icon";
import { SearchablePicker, type SearchableOption } from "./searchable-picker";
import { getAtomPlatformConfig } from "@/config/atom-platforms";
import {
  getCanonicalEventNote,
  mappingViewCopy,
} from "@/config/mapping-copy";
import {
  buildEffectiveAtomMap,
  buildMappingViewModel,
  getEffectiveRule,
  type MappingRulesPayload,
} from "@/lib/mapping-view-model";
import { atomTypeLabel } from "@/lib/atom-types";
import { toAtomicDefinition } from "@/lib/atomic-projection";
import { cn } from "@/lib/utils";
import type { PlatformId } from "@/types/trace";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";

/** One shadcn Select for every dropdown on this page. Native <select> looked
 * foreign next to the console's controls and could not be themed per layer. */
function MappingSelect({
  ariaLabel,
  className,
  onChange,
  options,
  value,
}: {
  ariaLabel: string;
  className?: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ value: string; label: string }>;
  value: string;
}) {
  return (
    <Select onValueChange={onChange} value={value}>
      <SelectTrigger
        aria-label={ariaLabel}
        className={cn("mapping-select", className)}
        size="sm"
      >
        <SelectValue placeholder={options[0]?.label} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export type { MappingRulesPayload } from "@/lib/mapping-view-model";

export type MappingRulesViewProps = {
  apiBase: string;
  joinApi: (base: string, path: string) => string;
  sources: ReadonlyArray<{ id: string; label: string }>;
  onNotice: (message: string, tone?: "info" | "error") => void;
  onEffectiveMapChange: (map: Record<string, string> | null) => void;
  /**
   * Header-search pick: a single event / atom name to HIGHLIGHT. It is
   * deliberately not a filter — the whole table stays visible so the reader
   * can compare the match against its neighbours.
   */
  highlight?: string;
  /** Optional controlled selection used by the header search dialog. */
  sourceId?: string;
  tableMode?: MappingTableMode;
  focusToken?: number;
  onSourceChange?: (source: string) => void;
  onTableModeChange?: (mode: MappingTableMode) => void;
};

export type MappingTableMode = "table" | "builtin" | "graph";
type EditMode = "form" | "json" | "view";

const emptyDoc = (): RuleDocument => ({ version: 1, rules: [] });
const emptyRule = (source: string): MappingRule => ({
  id: `rule-${Date.now().toString(36)}`,
  kind: "projection",
  source,
  when: { event: "Stop", match: {} },
  then: { atom: "output-commit" },
});

/** The new-rule draft opens in the form with a live, human-readable summary
 * of what it does. Both are derived from the rule itself — never a second
 * editable source that could drift from the JSON document. */
function ruleSummary(rule: MappingRule) {
  const event = rule.when?.event || "—";
  const atom = rule.then?.atom || rule.then?.eventName || "—";
  return `${event} → ${atom}`;
}

const layerLabel: Record<string, string> = {
  builtin: "内置",
  local: "本地文件",
  remote: "远程 URL",
};

function LayerBadge({ layer }: { layer: RuleLayer | "builtin" }) {
  return (
    <span className={cn("mapping-layer-badge", `is-${layer}`)}>
      <span className="mapping-layer-badge__dot" aria-hidden="true" />
      {layerLabel[layer] || layer}
    </span>
  );
}

/** Legend so a first-time reader can decode the layer colours at a glance. */
function LayerLegend() {
  return (
    <div className="mapping-layer-legend" aria-label="规则层级图例">
      {(["builtin", "local", "remote"] as const).map((layer) => (
        <span className="mapping-layer-legend__item" key={layer}>
          <span className={cn("mapping-layer-badge__dot", `is-${layer}`)} aria-hidden="true" />
          {layerLabel[layer]}
        </span>
      ))}
    </div>
  );
}

const modeIcons = {
  table: Table2,
  builtin: BookOpen,
  graph: ListTree,
} as const;

const MappingRulesView = memo(function MappingRulesView({
  apiBase,
  joinApi,
  sources,
  onNotice,
  onEffectiveMapChange,
  highlight = "",
  sourceId,
  tableMode: tableModeProp,
  focusToken = 0,
  onSourceChange,
  onTableModeChange,
}: MappingRulesViewProps) {
  const [payload, setPayload] = useState<MappingRulesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [sourceState, setSourceState] = useState<string>(sources[0]?.id || "opencode");
  const [tableModeState, setTableModeState] = useState<MappingTableMode>("table");
  const [editMode, setEditMode] = useState<EditMode>("form");
  const [docText, setDocText] = useState<string>(() => JSON.stringify(emptyDoc(), null, 2));
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [saving, setSaving] = useState(false);
  /** Event chosen in the left table to inspect read-only in the editor. */
  const [inspectEvent, setInspectEvent] = useState<string | null>(null);
  const [focusRuleId, setFocusRuleId] = useState<string | null>(null);
  const [builtinEvent, setBuiltinEvent] = useState<string | null>(null);
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);
  /** The selected atom's 规则定义 JSON in the editor strip; expanded by
   * default so the reader sees the rule data without an extra click. */
  const [selectionJsonOpen, setSelectionJsonOpen] = useState(true);

  const source = sourceId ?? sourceState;
  const tableMode = tableModeProp ?? tableModeState;
  const chooseSource = useCallback(
    (next: string) => {
      if (sourceId === undefined) setSourceState(next);
      onSourceChange?.(next);
    },
    [sourceId, onSourceChange],
  );
  const chooseTableMode = useCallback(
    (next: MappingTableMode) => {
      if (tableModeProp === undefined) setTableModeState(next);
      onTableModeChange?.(next);
    },
    [tableModeProp, onTableModeChange],
  );

  // Clicking a rule row jumps to the editor's read-only inspector instead of
  // silently doing nothing — the same row is both an answer and a way in.
  const inspectRow = useCallback((eventName: string) => {
    setInspectEvent(eventName);
    setEditMode("view");
  }, []);

  // A search pick highlights rows (never hides them). An event pick matches
  // the row's event name; an atom pick matches the atom that row lands on.
  const highlightKey = highlight.trim().toLowerCase();
  const rowMatchesHighlight = (
    row: { eventName: string; builtinAtom: string; effectiveAtom: string },
  ) =>
    highlightKey !== "" &&
    (row.eventName.toLowerCase() === highlightKey ||
      row.builtinAtom.toLowerCase() === highlightKey ||
      row.effectiveAtom.toLowerCase() === highlightKey);

  const sourceOptions = useMemo<SearchableOption[]>(

    () =>
      sources.map((option) => ({
        id: option.id,
        label: option.label,
        icon: <PlatformIcon platform={option.id as PlatformId} />,
      })),
    [sources],
  );

  const isNetwork = (error: unknown) =>
    error instanceof TypeError ||
    (error instanceof Error && error.message.includes("Failed to fetch"));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(joinApi(apiBase, "/api/mapping-rules"));
      // An older service (or the SPA's static fallback for an unknown route)
      // answers this with HTML, not JSON. That is the "mapping backend not
      // deployed yet" state, not an error: degrade to the built-in table
      // silently so a new page never flashes a red notice against an older
      // local service.
      const contentType = response.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        setPayload(null);
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as MappingRulesPayload;
      setPayload(data);
      const local = data.layers?.find((l) => l.layer === "local" && l.present);
      if (local) {
        const localDoc: RuleDocument = {
          version: 1,
          rules: (data.rules || []).filter((r) => r.layer === "local"),
        };
        setDocText(JSON.stringify(localDoc, null, 2));
      }
    } catch (error) {
      // A `TypeError` from fetch is a network/CORS failure: the page is
      // deployed on a different origin (GitHub Pages/Vercel) and the local
      // service is older than the mapping backend (no route, so the SPA
      // fallback answers without CORS headers) or simply not running. The
      // mapping view is an enhancement, not a hard dependency — degrade to
      // the built-in table silently so opening the page never flashes a red
      // notice (the view may be the persisted default). Only a real JSON
      // error from the new backend (4xx/5xx) is surfaced.
      if (isNetwork(error)) {
        setPayload(null);
      } else {
        onNotice(`加载原子化规则失败：${(error as Error).message}`, "error");
      }
    } finally {
      setLoading(false);
    }
  }, [apiBase, joinApi, onNotice]);

  useEffect(() => {
    void load();
  }, [load]);

  // A search pick carries a token + the highlighted key. It scrolls the table
  // to that row on selection (not on every keystroke) and paints it bright —
  // it never hides the other rows.
  useEffect(() => {
    if (!focusToken || !highlight.trim()) return;
    const needle = highlight.trim().toLowerCase();
    const frame = window.requestAnimationFrame(() => {
      const row = Array.from(
        document.querySelectorAll<HTMLElement>(".mapping-table tbody tr[data-event]"),
      ).find((item) => (item.dataset.event || "").toLowerCase() === needle);
      row?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusToken, highlight, tableMode]);

  // One projection feeds every column, card and empty state below. The table
  // is never filtered by a search pick (that would hide events the reader
  // needs to compare) — a pick only highlights a row, so `query` stays "".
  const viewModel = useMemo(
    () => buildMappingViewModel({ payload, source, query: "" }),
    [payload, source],
  );
  const builtinMap = payload?.builtinEventAtomMap || builtinEventAtomMap();
  const effectiveMap = useMemo(
    () => buildEffectiveAtomMap(payload, source),
    [payload, source],
  );

  // Install the effective projection overlay for the canvas. It shares the
  // model's precedence and source filter, so canvas and rule table agree.
  useEffect(() => {
    onEffectiveMapChange(effectiveMap);
    return () => onEffectiveMapChange(null);
  }, [effectiveMap, onEffectiveMapChange]);

  // The event the editor follows: whatever the left column has explicitly
  // picked (a clicked row wins; otherwise the builtin tab's pick). There is
  // NO fallback to the table's first row — with nothing picked the editor
  // shows the 暂无数据 card, and 新增规则 is the only way data appears.
  const contextEvent =
    (viewModel.rows.some((row) => row.eventName === inspectEvent)
      ? inspectEvent
      : null) ||
    (viewModel.rows.some((row) => row.eventName === builtinEvent)
      ? builtinEvent
      : null) ||
    "";

  // The selected event's editor data, one binding: the 查看规则 tab shows it
  // as a visual rule, 表单 shows it as form data (only when a local rule
  // exists), JSON 源码 shows it as JSON data. `localRuleId` is the rule in the
  // editable document that owns this event — the form's data source.
  const selection = useMemo(() => {
    if (!contextEvent) return null;
    const effective = getEffectiveRule(payload, source, contextEvent);
    const json = JSON.stringify(
      {
        event: contextEvent,
        builtinAtom: effective.builtinAtom,
        effectiveAtom: effective.effectiveAtom,
        layer: effective.rule?.layer ?? "builtin",
        rule: effective.rule ?? null,
      },
      null,
      2,
    );
    let localRuleId: string | null = null;
    try {
      const doc = JSON.parse(docText) as RuleDocument;
      if (Array.isArray(doc?.rules)) {
        const owned = doc.rules.find(
          (r) => r.when?.event === contextEvent && (!r.source || r.source === source),
        );
        if (owned) localRuleId = owned.id;
      }
    } catch {
      // Unparseable draft: the JSON tab will flag it, the form falls back to
      // "no local rule yet".
    }
    return { event: contextEvent, effective, json, localRuleId };
  }, [contextEvent, payload, source, docText]);

  // The 表单 / JSON 源码 tabs follow the picked event; the read-only JSON data
  // view resets to "full document" whenever the pick changes.
  const [jsonFullDoc, setJsonFullDoc] = useState(false);
  useEffect(() => {
    setJsonFullDoc(false);
  }, [contextEvent]);
  const jsonReadOnly = editMode === "json" && !!selection && !jsonFullDoc;

  const validateText = useCallback((text: string) => {
    let doc: unknown;
    try {
      doc = JSON.parse(text);
    } catch (error) {
      setDiagnostics([{ path: "$", message: `JSON 解析失败：${(error as Error).message}` }]);
      return null;
    }
    const result = validateMappingRules(doc, text);
    setDiagnostics(result.diagnostics);
    return result.ok ? (doc as RuleDocument) : null;
  }, []);

  const handleSave = useCallback(async () => {
    const doc = validateText(docText);
    if (!doc) {
      onNotice("规则未保存：请先修复校验错误", "error");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(joinApi(apiBase, "/api/mapping-rules"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(doc),
      });
      if (!(response.headers.get("content-type") || "").includes("application/json")) {
        throw new Error(
          "当前服务尚未支持原子化规则（本地服务过旧，请重启服务加载新版后重试），本次未保存",
        );
      }
      const result = await response.json();
      if (!response.ok) {
        setDiagnostics(result.diagnostics || []);
        throw new Error(result.error || `HTTP ${response.status}`);
      }
      onNotice("规则已保存到本地文件", "info");
      await load();
    } catch (error) {
      if (isNetwork(error)) {
        onNotice(
          "无法连接本地服务（页面部署在其它域，或服务未启动 / 未升级），本次未保存",
          "error",
        );
      } else {
        onNotice(`保存失败：${(error as Error).message}`, "error");
      }
    } finally {
      setSaving(false);
    }
  }, [validateText, docText, joinApi, apiBase, onNotice, load]);

  const handleAddRule = useCallback(() => {
    let doc: unknown;
    try {
      doc = JSON.parse(docText);
    } catch {
      doc = emptyDoc();
    }
    if (!doc || typeof doc !== "object" || !Array.isArray((doc as RuleDocument).rules)) doc = emptyDoc();
    // The draft starts from what the reader is already looking at: the
    // selected event's current landing becomes the new rule's event + atom,
    // so "新增规则" produces data for the selection instead of a blank Stop
    // default the reader has to re-type.
    const rule = emptyRule(source);
    if (contextEvent) {
      rule.when.event = contextEvent as MappingRule["when"]["event"];
      rule.then.atom = builtinMap[contextEvent] || rule.then.atom;
    }
    const next: RuleDocument = {
      ...(doc as RuleDocument),
      rules: [...(doc as RuleDocument).rules, rule],
    };
    const text = JSON.stringify(next, null, 2);
    setDocText(text);
    validateText(text);
    // Land in the form with the new card focused: JSON is the authority, but
    // it is a poor first edit. The form now edits the very same document.
    setEditMode("form");
    setFocusRuleId(rule.id);
    onNotice("已新增规则草稿：在表单里确认触发事件与目标原子，再保存到本地文件", "info");
  }, [docText, source, validateText, onNotice, contextEvent, builtinMap]);

  /** Copy the event's current landing into a local, editable rule. This is the
   * "make this my own" path: a built-in landing (or a remote/local rule the
   * user didn't write) becomes a draft in the local document, then lands in
   * the form/JSON editor focused on it — so the editor finally has data to
   * work with instead of an empty doc. */
  const handleCopyAsCustomRule = useCallback(
    (eventName: string) => {
      const { rule, effectiveAtom } = getEffectiveRule(payload, source, eventName);
      let doc: RuleDocument;
      try {
        doc = JSON.parse(docText) as RuleDocument;
      } catch {
        doc = emptyDoc();
      }
      if (!doc || !Array.isArray(doc.rules)) doc = emptyDoc();
      const existing = doc.rules.find(
        (r) => !r.layer && r.when?.event === eventName && (!r.source || r.source === source),
      );
      let target: MappingRule;
      let created = true;
      if (existing) {
        target = existing;
        created = false;
      } else {
        target = rule
          ? {
              ...rule,
              id: `rule-${Date.now().toString(36)}`,
              kind: "projection",
              when: {
                event: eventName as MappingRule["when"]["event"],
                match: rule.when?.match ? { ...rule.when.match } : {},
              },
            }
          : {
              id: `rule-${Date.now().toString(36)}`,
              kind: "projection",
              source,
              when: {
                event: eventName as MappingRule["when"]["event"],
                match: {},
              },
              then: { atom: effectiveAtom },
            };
        doc = { ...doc, rules: [...doc.rules, target] };
      }
      const text = JSON.stringify(doc, null, 2);
      setDocText(text);
      validateText(text);
      setInspectEvent(null);
      setEditMode("form");
      setFocusRuleId(target.id);
      onNotice(
        created
          ? `已创建自定义规则 ${eventName} → ${effectiveAtom}，在表单里编辑后保存到本地文件`
          : `已定位到该事件的本地规则`,
        "info",
      );
    },
    [payload, source, docText, validateText, onNotice],
  );

  if (loading && !payload) {
    // Three skeleton tracks mirror the workspace that is about to appear; a
    // violet signal sweeps each row like a flow packet (see styles.css).
    return (
      <div className="mapping-view mapping-view--loading" role="status" aria-live="polite">
        <span className="sr-only">正在加载原子化规则…</span>
        {[0, 1, 2].map((column) => (
          <div className="mapping-skeleton-col" key={column} aria-hidden="true">
            <div className="mapping-skeleton-row is-head" />
            <div className="mapping-skeleton-row is-short" />
            {Array.from({ length: 7 }, (_, row) => (
              <div
                className={cn("mapping-skeleton-row", row % 3 === 0 ? "is-mid" : "")}
                key={row}
              />
            ))}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="mapping-view">
      <div className="mapping-col mapping-col--rules">
        <div className="mapping-col__head">
          <div className="mapping-col__title">
            <Table2 size={15} /> 生效规则
            <span className="mapping-col__hint">规范事件 → 画布原子</span>
          </div>
          <SearchablePicker
            align="end"
            ariaLabel="选择来源"
            className="mapping-source-picker"
            contentClassName="mapping-source-picker__popover"
            emptyLabel={(value) => `没有匹配“${value}”的来源`}
            onChange={chooseSource}
            options={sourceOptions}
            placeholder="搜索来源名称或 ID"
            searchLabel="搜索来源"
            value={source}
          />
        </div>
        <div className="mapping-mode-switch" role="group" aria-label="规则展示模式">
          {viewModel.modeOptions.map((option) => {
            const Icon = modeIcons[option.id];
            return (
              <button
                key={option.id}
                type="button"
                title={option.hint}
                className={cn("mapping-mode-btn", tableMode === option.id && "is-active")}
                aria-pressed={tableMode === option.id}
                onClick={() => chooseTableMode(option.id)}
              >
                <Icon size={14} /> {option.label}
              </button>
            );
          })}
        </div>
        {tableMode === "table" ? (
          viewModel.rows.length === 0 ? (
            <div className="mapping-empty mapping-empty--panel">{viewModel.tableEmptyText}</div>
          ) : (
            <>
              {viewModel.rows.every((row) => row.layer === "builtin") ? (
                <div className="mapping-table-banner">
                  <BookOpen size={12} />
                  <span>还没有自定义规则，下表即当前生效的内置行为。点任一行 → 中栏「复制为自定义规则」即可开始覆盖。</span>
                </div>
              ) : null}
              <div className="mapping-table-wrap">
              <table className="mapping-table">
                <thead>
                  <tr>
                    {mappingViewCopy.tableHeads.map((head) => <th key={head}>{head}</th>)}
                  </tr>
                </thead>
                <tbody className="mapping-table-legend-row">
                  <tr>
                    <td colSpan={mappingViewCopy.tableHeads.length}><LayerLegend /></td>
                  </tr>
                </tbody>
                <tbody>
                  {viewModel.rows.map((row) => (
                    <tr
                      key={row.eventName}
                      data-event={row.eventName}
                      className={cn(
                        "is-inspectable",
                        row.overridden && "is-overridden",
                        inspectEvent === row.eventName && editMode === "view" && "is-inspected",
                        rowMatchesHighlight(row) && "is-highlighted",
                      )}
                      onClick={() => inspectRow(row.eventName)}
                    >
                      <td className="mapping-cell-event">
                        <strong>{row.eventName}</strong>
                        <small>{row.note}</small>
                      </td>
                      <td className="mapping-cell-muted">{row.builtinAtom}</td>
                      <td className="mapping-cell-atom">
                        {row.overridden ? (
                          <><span className="mapping-before">{row.builtinAtom}</span><span className="mapping-arrow">→</span><strong>{row.effectiveAtom}</strong></>
                        ) : (
                          <>{row.effectiveAtom}</>
                        )}
                      </td>
                      <td><LayerBadge layer={row.layer} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </>
          )
        ) : tableMode === "builtin" ? (
          <div className="mapping-builtin">
            <div className="mapping-builtin__note">
              <BookOpen size={13} />
              <span>{viewModel.layers[0].note} 共 {Object.keys(builtinMap).length} 条事件落点、{builtinCaptureRules(source).length} 条 {source} 采集规则。</span>
            </div>
            {viewModel.rows.length === 0 ? (
              <div className="mapping-empty mapping-empty--panel">{viewModel.tableEmptyText}</div>
            ) : (
              <div className="mapping-table-wrap">
                <table className="mapping-table mapping-table--builtin">
                  <thead>
                    <tr>{mappingViewCopy.builtinHeads.map((head) => <th key={head}>{head}</th>)}</tr>
                  </thead>
                  <tbody>
                    {viewModel.rows.map((row) => (
                      <tr
                        key={row.eventName}
                        data-event={row.eventName}
                        className={cn(
                          "is-inspectable",
                          builtinEvent === row.eventName && "is-selected",
                          rowMatchesHighlight(row) && "is-highlighted",
                        )}
                        onClick={() => {
                          setBuiltinEvent(row.eventName);
                          inspectRow(row.eventName);
                        }}
                      >
                        <td className="mapping-cell-event">
                          <strong>{row.eventName}</strong>
                          <small>{row.note}</small>
                        </td>
                        <td className="mapping-cell-atom">{row.builtinAtom}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div className="mapping-connections" role="list" aria-label="事件到原子的连线">
            <p className="mapping-connections__caption">{mappingViewCopy.graphCaption}</p>
            {(() => {
              // Three kinds of relationship, in one picture:
              //  1) event → landed atom (the routing this page edits),
              //  2) overridden vs built-in (colour on the wire), and
              //  3) atom → atom: the canvas edges, so a reader sees not just
              //     "where an event lands" but "what that atom then feeds".
              const config = getAtomPlatformConfig();
              const labelOf = (id: string) =>
                config.atoms.find((item) => item.id === id)?.label
                || config.layers.find((item) => item.id === id)?.label
                || id;
              // atom → the atoms its canvas edges point to (deduped).
              const downstream = new Map<string, string[]>();
              for (const edge of config.edges) {
                const [from, to] = edge;
                if (!downstream.has(from)) downstream.set(from, []);
                const list = downstream.get(from)!;
                if (!list.includes(labelOf(to))) list.push(labelOf(to));
              }
              const landedAtoms = new Map<string, { label: string; key: string }>();
              const lanes = viewModel.rows.map((row) => {
                const overridden = row.effectiveAtom !== row.builtinAtom;
                const atom = config.atoms.find((item) => item.id === row.effectiveAtom);
                const layer = config.layers.find(
                  (item) => item.id === (atom?.layer ?? row.effectiveAtom),
                );
                const meta = {
                  label: atom?.label ?? layer?.label ?? row.effectiveAtom,
                  key: atom?.key ?? String(layer?.index ?? "—"),
                };
                if (!landedAtoms.has(row.effectiveAtom)) {
                  landedAtoms.set(row.effectiveAtom, meta);
                }
                return { ...row, overridden, atomMeta: meta };
              });
              const atoms = [...landedAtoms.entries()];
              const laneCount = Math.max(lanes.length, atoms.length, 1);
              const laneH = 40;
              const topPad = 14;
              const svgW = 560;
              const leftX = 168;
              const rightX = svgW - 168;
              const yOf = (index: number) => topPad + index * laneH + laneH / 2;
              const leftIndex = new Map(lanes.map((row, index) => [row.eventName, index]));
              const rightIndex = new Map(atoms.map(([id], index) => [id, index]));
              return (
                <div className="mapping-connections__lanes">
                  <ul className="mapping-connections__lane mapping-connections__lane--events">
                    {lanes.map((row) => (
                      <li key={row.eventName} style={{ height: laneH }}>
                        <button
                          type="button"
                          className={cn(
                            "mapping-connections__node",
                            row.overridden && "is-overridden",
                          )}
                          onClick={() => inspectRow(row.eventName)}
                        >
                          <strong>{row.eventName}</strong>
                          <small>{row.note}</small>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="mapping-connections__wires">
                    <svg
                      viewBox={`0 0 ${svgW} ${topPad * 2 + laneCount * laneH}`}
                      style={{ height: topPad * 2 + laneCount * laneH }}
                      aria-hidden="true"
                    >
                      {lanes.map((row) => {
                        const from = yOf(leftIndex.get(row.eventName)!);
                        const to = yOf(rightIndex.get(row.effectiveAtom)!);
                        const midX = (leftX + rightX) / 2;
                        return (
                          <path
                            key={row.eventName}
                            d={`M ${leftX} ${from} C ${midX} ${from}, ${midX} ${to}, ${rightX} ${to}`}
                            className={cn(
                              "mapping-connections__wire",
                              row.overridden && "is-overridden",
                            )}
                          />
                        );
                      })}
                    </svg>
                  </div>
                  <ul className="mapping-connections__lane mapping-connections__lane--atoms">
                    {atoms.map(([atomId, meta]) => {
                      const feeds = lanes.filter((row) => row.effectiveAtom === atomId);
                      const next = downstream.get(atomId) || [];
                      return (
                        <li key={atomId} style={{ height: laneH }}>
                          <div className="mapping-connections__node is-atom">
                            <strong>{meta.label}</strong>
                            <code>{meta.key}</code>
                            <small>
                              {feeds.length} 事件
                              {feeds.some((row) => row.overridden)
                                ? ` · ${feeds.filter((row) => row.overridden).length} 覆盖`
                                : ""}
                            </small>
                            {next.length ? (
                              <span className="mapping-connections__flow" title="画布拓扑中的下游原子">
                                下游 {next.join("、")}
                              </span>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      <div className="mapping-col mapping-col--editor">
        <div className="mapping-col__head">
          <div className="mapping-col__title">
            <FileJson size={15} /> 规则编辑器
            <span className="mapping-col__hint">本地草稿 · 保存后生效</span>
          </div>
          <button type="button" className="mapping-btn mapping-btn--add" onClick={handleAddRule}>
            <Plus size={13} /> 新增规则
          </button>
        </div>
        <div className="mapping-mode-switch" role="group" aria-label="编辑模式">
          <button
            type="button"
            className={cn("mapping-mode-btn", editMode === "view" && "is-active")}
            onClick={() => setEditMode("view")}
          >
            查看规则
          </button>
          <button
            type="button"
            className={cn("mapping-mode-btn", editMode === "form" && "is-active")}
            onClick={() => setEditMode("form")}
          >
            表单
          </button>
          <button
            type="button"
            className={cn("mapping-mode-btn", editMode === "json" && "is-active")}
            onClick={() => setEditMode("json")}
          >
            JSON 源码
          </button>
        </div>
        {editMode === "view" ? (
          contextEvent ? (
          <>
            {/* The selected event's node preview + rule definition live INSIDE
             * the 查看规则 tab, so each tab owns exactly the content shown
             * below it: form edits the local draft, JSON source edits the raw
             * document, and the read-only view reads the selected event. */}
            <div className="mapping-editor-context">
              <div className="mapping-editor-context__head">
                <span>节点配置预览 · {contextEvent}</span>
                <strong>{builtinMap[contextEvent]}</strong>
                <span className="mapping-editor-context__badge" title="只读参考数据：来自内置/已加载规则，不可在此编辑；要改请走「表单」或「复制为自定义规则」">
                  参考数据 · 只读
                </span>
              </div>
              <MappingNodePreview
                atomId={builtinMap[contextEvent]}
                eventName={contextEvent}
              />
              <button
                type="button"
                className="mapping-btn mapping-editor-context__json-toggle"
                onClick={() => setSelectionJsonOpen((current) => !current)}
                aria-expanded={selectionJsonOpen}
              >
                <FileJson size={13} /> {selectionJsonOpen ? "收起规则定义 JSON" : "规则定义 JSON"}
              </button>
              {selectionJsonOpen ? (
                <JsonCodeBlock
                  className="mapping-editor-context__json"
                  value={
                    (() => {
                      const effective = getEffectiveRule(payload, source, contextEvent);
                      return {
                        event: contextEvent,
                        builtinAtom: effective.builtinAtom,
                        effectiveAtom: effective.effectiveAtom,
                        rule: effective.rule,
                      };
                    })()
                  }
                />
              ) : null}
            </div>
            <RuleInspector
              eventName={contextEvent}
              effective={getEffectiveRule(payload, source, contextEvent)}
              note={getCanonicalEventNote(contextEvent)}
              onEdit={() => {
                setEditMode("form");
                const effective = getEffectiveRule(payload, source, contextEvent);
                if (effective.rule?.id) {
                  setFocusRuleId(effective.rule.id);
                }
              }}
              onCopyAsCustom={() => handleCopyAsCustomRule(contextEvent)}
            />
          </>
          ) : (
            <div className="mapping-editor-empty">
              <Inbox size={18} aria-hidden="true" />
              <p>{mappingViewCopy.editorEmpty}</p>
              <div className="mapping-editor-empty__actions">
                <button type="button" className="mapping-btn mapping-btn--primary" onClick={handleAddRule}>
                  <Plus size={13} /> 新增规则
                </button>
              </div>
            </div>
          )
        ) : editMode === "form" ? (
          <FormEditor
            docText={docText}
            focusRuleId={focusRuleId ?? selection?.localRuleId}
            setDocText={setDocText}
            source={source}
            validateText={validateText}
            onAddRule={handleAddRule}
            expandedRuleId={expandedRuleId}
            onToggleRuleJson={(id) =>
              setExpandedRuleId((current) => (current === id ? null : id))
            }
          />
        ) : (
          jsonReadOnly ? (
            /* The 源码 tab follows the picked event: its rule data as JSON,
             * read-only, with a switch back to the full editable document. */
            <div className="mapping-json-readonly">
              <div className="mapping-json-readonly__head">
                <span className="mapping-editor-context__badge" title="只读参考数据：当前选中事件的生效规则 JSON；点右侧按钮进入编辑">
                  JSON 数据 · 参考
                </span>
                <span>
                  {selection.event}
                  {selection.localRuleId ? "" : " · 尚无本地规则"}
                </span>
                <button
                  type="button"
                  className="mapping-btn mapping-btn--primary"
                  onClick={() => setJsonFullDoc(true)}
                >
                  编辑 JSON 数据
                </button>
              </div>
              <JsonCodeBlock value={JSON.parse(selection.json)} />
            </div>
          ) : (
            /* Entered 编辑 mode: the whole document is editable — badge the
             * surface so it no longer reads as the reference view above. */
            <div className="mapping-json-editing">
              <div className="mapping-json-editing__head">
                <span className="mapping-editor-context__badge mapping-editor-context__badge--edit" title="编辑的是完整规则文档，保存后写入本地文件">
                  可编辑 · 完整规则文档
                </span>
              </div>
              <JsonCodeEditor
                ariaLabel="规则 JSON 源码"
                value={docText}
                onChange={(text) => {
                  setDocText(text);
                  validateText(text);
                }}
              />
            </div>
          )
        )}
        {/* The save / validate bar is an editing affordance — it shows on the
         * editable surfaces only (表单, or JSON 源码 after entering edit mode),
         * never on the read-only 参考数据 view, so the page never mixes
         * "this data" with "save actions for other data". */}
        {editMode === "form" || (editMode === "json" && jsonFullDoc) ? (
          <div className="mapping-save-bar">
            {diagnostics.length > 0 ? (
              <div className="mapping-diagnostics">
                {diagnostics.map((d, i) => (
                  <div key={i} className="mapping-diagnostic">
                    <AlertTriangle size={12} />
                    <span>{d.line ? `第 ${d.line} 行 · ` : ""}{d.path}: {d.message}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mapping-valid"><Check size={12} /> 文档校验通过</div>
            )}
            <button type="button" className="mapping-btn mapping-btn--primary" onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="mapping-spin" size={14} /> : <Save size={14} />} 保存到本地文件
            </button>
          </div>
        ) : null}

      </div>

      <div className="mapping-col mapping-col--sources">
        <div className="mapping-col__head">
          <div className="mapping-col__title"><Cloud size={15} /> {mappingViewCopy.sourcesTitle}</div>
        </div>
        <p className="mapping-sources-hint">{mappingViewCopy.sourcesHint}</p>
        <div className="mapping-source-list">
          {viewModel.layers.map((card) => (
            <div key={card.id} className="mapping-source-card">
              <div className="mapping-source-card__head">
                <LayerBadge layer={card.id as RuleLayer} />
                <span className={cn("mapping-status", card.status === "已加载" ? "is-loaded" : "is-off")}>
                  {card.status}
                </span>
              </div>
              <p className="mapping-source-card__note">{card.note}</p>
              <p className="mapping-source-card__assoc">
                <GitBranch size={11} aria-hidden="true" />
                {card.assoc}
              </p>
              {card.details.length ? (
                <div className="mapping-source-meta">
                  {card.details.map((detail) => (
                    <div key={detail.label}>
                      <span>{detail.label}</span><code>{detail.value}</code>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});

/**
 * Read-only inspector shown when a reader clicks a rule row on the left. It
 * answers "which rule decided this event and where does it land" using the
 * same projection as the canvas overlay — never a second precedence rule.
 * The node preview and the 规则定义 JSON live once, in the editor strip
 * above; this card only adds the landing decision and the two actions.
 */
function RuleInspector({
  eventName,
  effective,
  note,
  onEdit,
  onCopyAsCustom,
}: {
  eventName: string;
  effective: ReturnType<typeof getEffectiveRule>;
  note: { category: string; meaning: string };
  onEdit: () => void;
  onCopyAsCustom: (eventName: string) => void;
}) {
  const { rule, builtinAtom, effectiveAtom } = effective;
  return (
    <div className="mapping-inspector">
      <div className="mapping-inspector__head">
        <div>
          <strong>{eventName}</strong>
          <span className="mapping-inspector__category">{note.category}</span>
        </div>
        <LayerBadge layer={rule?.layer || "builtin"} />
      </div>
      <p className="mapping-inspector__note">{note.meaning}</p>
      <div className="mapping-inspector__landing">
        <span className="mapping-inspector__label">画布落点</span>
        <strong>{effectiveAtom}</strong>
        {rule ? (
          <span className="mapping-inspector__before">内置 {builtinAtom}</span>
        ) : null}
      </div>
      {rule ? (
        <button
          type="button"
          className="mapping-btn mapping-inspector__edit"
          onClick={onEdit}
        >
          <FileJson size={13} /> 在表单中编辑这条规则
        </button>
      ) : null}
      <button
        type="button"
        className="mapping-btn mapping-inspector__edit"
        onClick={() => onCopyAsCustom(eventName)}
      >
        <Copy size={13} /> 复制为自定义规则
      </button>
    </div>
  );
}

type FormEditorProps = {
  docText: string;
  setDocText: (next: string) => void;
  validateText: (text: string) => RuleDocument | null;
  source: string;
  /** Newly added rule: scroll it into view and focus its first field. */
  focusRuleId?: string | null;
  expandedRuleId?: string | null;
  onToggleRuleJson?: (id: string) => void;
  onAddRule: () => void;
};

const atomConfig = getAtomPlatformConfig();
const atomOptions = ATOM_IDS.map((id) => {
  const atom = atomConfig.atoms.find((item) => item.id === id);
  const layer = atomConfig.layers.find(
    (item) => item.id === (atom?.layer ?? id),
  );
  return {
    value: id,
    label: atom ? `${atom.label} · ${id}` : `${layer?.label ?? id} · ${id}`,
  };
});

/**
 * The atom's TYPE badge, read from the SAME closed label table the LOG row and
 * trajectory badges use (`atomTypeLabel`), so a reader who learned the label
 * in the Flow view recognises it here — the rule editor never invents a
 * second, free-text "type" vocabulary.
 */
function atomTypeTag(atomId: string) {
  const atom = atomConfig.atoms.find((item) => item.id === atomId);
  if (!atom) return null;
  const definition = toAtomicDefinition(atom);
  return atomTypeLabel(definition.key, definition.kind);
}

/** Editable `when.match` predicates. Each row is field + one closed op + value;
 *  the engine still owns precedence and interpretation. */
function MatchEditor({
  rule,
  onChange,
}: {
  rule: MappingRule;
  onChange: (patch: Partial<MappingRule>) => void;
}) {
  const match = rule.when?.match || {};
  const entries = Object.entries(match);
  const write = (next: Record<string, MatchClause>) =>
    onChange({ when: { ...rule.when, event: rule.when?.event || "Stop", match: next } });

  return (
    <div className="mapping-subeditor">
      <div className="mapping-subeditor__head">匹配条件（可选）</div>
      {entries.map(([field, clause], index) => {
        const [op, raw] = Object.entries(clause)[0] || ["eq", ""];
        const update = (nextField: string, nextOp: string, nextRaw: string) => {
          const next: Record<string, MatchClause> = { ...match };
          delete next[field];
          let value: unknown = nextRaw;
          if (nextOp === "exists") value = nextRaw === "true";
          else if (nextOp === "gt") value = Number(nextRaw) || 0;
          else if (nextOp === "in") value = nextRaw.split(",").map((item) => item.trim());
          next[nextField] = { [nextOp]: value } as MatchClause;
          write(next);
        };
        return (
          <div className="mapping-predicate-row" key={`${field}-${index}`}>
            <input
              className="mapping-input"
              aria-label="匹配字段"
              placeholder="payload.status"
              value={field}
              onChange={(e) => update(e.target.value, op, String(raw ?? ""))}
            />
            <MappingSelect
              ariaLabel="匹配谓词"
              onChange={(nextOp) => update(field, nextOp, String(raw ?? ""))}
              options={PREDICATES.map((name) => ({ value: name, label: name }))}
              value={op}
            />
            {op === "exists" ? (
              <MappingSelect
                ariaLabel="存在值"
                onChange={(value) => update(field, op, value)}
                options={[
                  { value: "true", label: "存在" },
                  { value: "false", label: "不存在" },
                ]}
                value={String(raw)}
              />
            ) : (
              <input
                className="mapping-input"
                aria-label="匹配值"
                value={Array.isArray(raw) ? raw.join(", ") : String(raw ?? "")}
                onChange={(e) => update(field, op, e.target.value)}
              />
            )}
            <button
              type="button"
              className="mapping-form-rule__delete"
              aria-label="删除匹配条件"
              onClick={() => {
                const next = { ...match };
                delete next[field];
                write(next);
              }}
            >
              <RotateCcw size={12} />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        className="mapping-btn mapping-subeditor__add"
        onClick={() =>
          write({ ...match, [`payload.${entries.length + 1}`]: { eq: "" } })
        }
      >
        <Plus size={12} /> 添加匹配条件
      </button>
    </div>
  );
}

/** Editable `then.rename` payload field pairs. */
function RenameEditor({
  rule,
  onChange,
}: {
  rule: MappingRule;
  onChange: (patch: Partial<MappingRule>) => void;
}) {
  const rename = rule.then?.rename || {};
  const entries = Object.entries(rename);
  const write = (next: Record<string, string>) =>
    onChange({ then: { ...rule.then, rename: next } });
  return (
    <div className="mapping-subeditor">
      <div className="mapping-subeditor__head">字段改名（可选）</div>
      {entries.map(([from, to], index) => (
        <div className="mapping-predicate-row" key={`${from}-${index}`}>
          <input
            className="mapping-input"
            aria-label="原字段"
            value={from}
            onChange={(e) => {
              const next = { ...rename };
              delete next[from];
              next[e.target.value] = to;
              write(next);
            }}
          />
          <span className="mapping-arrow">→</span>
          <input
            className="mapping-input"
            aria-label="新字段"
            value={to}
            onChange={(e) => write({ ...rename, [from]: e.target.value })}
          />
          <button
            type="button"
            className="mapping-form-rule__delete"
            aria-label="删除改名"
            onClick={() => {
              const next = { ...rename };
              delete next[from];
              write(next);
            }}
          >
            <RotateCcw size={12} />
          </button>
        </div>
      ))}
      <button
        type="button"
        className="mapping-btn mapping-subeditor__add"
        onClick={() => write({ ...rename, [`field${entries.length + 1}`]: "" })}
      >
        <Plus size={12} /> 添加改名
      </button>
    </div>
  );
}

function FormEditor({
  docText,
  expandedRuleId,
  focusRuleId,
  onAddRule,
  onToggleRuleJson,
  setDocText,
  source,
  validateText,
}: FormEditorProps) {
  const focusRef = useRef<HTMLDivElement | null>(null);
  let doc: RuleDocument;
  try {
    doc = JSON.parse(docText) as RuleDocument;
  } catch {
    doc = emptyDoc();
  }
  const rules = Array.isArray(doc.rules) ? doc.rules : [];

  const updateRule = (index: number, patch: Partial<MappingRule>) => {
    const next: RuleDocument = {
      ...doc,
      rules: rules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)),
    };
    const text = JSON.stringify(next, null, 2);
    setDocText(text);
    validateText(text);
  };

  useEffect(() => {
    if (!focusRuleId) return;
    const frame = window.requestAnimationFrame(() => {
      focusRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      focusRef.current
        ?.querySelector<HTMLElement>(".mapping-step--event [data-slot='select-trigger']")
        ?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusRuleId]);

  if (rules.length === 0) {
    return (
      <div className="mapping-empty mapping-empty--panel mapping-form-empty">
        <p>{mappingViewCopy.noLocalRules}</p>
        <button type="button" className="mapping-btn mapping-btn--primary" onClick={onAddRule}>
          <Plus size={13} /> 新增第一条规则
        </button>
      </div>
    );
  }

  return (
    <div className="mapping-form-editor">
      <div className="mapping-form-intro">
        <span className="mapping-editor-context__badge mapping-editor-context__badge--edit" title="此处编辑的是本地规则草稿：改动即时生效于下方卡片，保存后写入本地文件覆盖内置落点">
          可编辑 · 本地规则草稿
        </span>
        <span>按 1 → 2 → 3 顺序填写：先看事件释义，再选目标节点预览，最后限定来源并保存。改完点下方「保存到本地文件」。</span>
      </div>
      {rules.map((rule, index) => {
        const event = rule.when?.event || "Stop";
        const atom = rule.then?.atom || "output-commit";
        const note = getCanonicalEventNote(event);
        return (
          <div
            key={rule.id || index}
            ref={rule.id === focusRuleId ? focusRef : undefined}
            className={cn("mapping-form-rule", rule.id === focusRuleId && "is-focused")}
          >
            <div className="mapping-form-rule__head">
              <span className="mapping-form-rule__index">规则 {index + 1}</span>
              <code className="mapping-form-rule__summary">{ruleSummary(rule)}</code>
              <MappingSelect
                ariaLabel="规则类型"
                onChange={(value) => updateRule(index, { kind: value as "capture" | "projection" })}
                options={[{ value: "projection", label: "projection" }, { value: "capture", label: "capture" }]}
                value={rule.kind}
              />
              <button
                type="button"
                className="mapping-form-rule__delete"
                aria-label="删除规则"
                onClick={() => {
                  const next: RuleDocument = { ...doc, rules: rules.filter((_, i) => i !== index) };
                  const text = JSON.stringify(next, null, 2);
                  setDocText(text);
                  validateText(text);
                }}
              >
                <RotateCcw size={12} /> 删除
              </button>
            </div>

            <section className="mapping-step mapping-step--event">
              <div className="mapping-step__head">
                <span className="mapping-step__n">1</span>
                <div>
                  <strong>触发事件</strong>
                  <small>选择哪个规范事件触发这条规则</small>
                </div>
              </div>
              <div className="mapping-step__body">
                <MappingSelect
                  ariaLabel="规则事件"
                  onChange={(value) => updateRule(index, { when: { ...rule.when, event: value as MappingRule["when"]["event"] } })}
                  options={CANONICAL_EVENT_NAMES.map((name) => ({ value: name, label: name }))}
                  value={event}
                />
                <p className="mapping-step__note">
                  <span>{note.category}</span>
                  {note.meaning}
                </p>
              </div>
            </section>

            <section className="mapping-step mapping-step--atom">
              <div className="mapping-step__head">
                <span className="mapping-step__n">2</span>
                <div>
                  <strong>目标原子</strong>
                  <small>事件命中后落到哪个画布节点</small>
                </div>
              </div>
              <div className="mapping-step__body">
                <div className="mapping-step__atom-row">
                  <MappingSelect
                    ariaLabel="目标原子"
                    onChange={(value) => updateRule(index, { then: { ...rule.then, atom: value } })}
                    options={atomOptions}
                    value={atom}
                  />
                  {atomTypeTag(atom) ? (
                    <span
                      className="mapping-step__type"
                      title="与 LOG / 轨迹徽标同源的原子类型标签"
                    >
                      {atomTypeTag(atom)}
                    </span>
                  ) : null}
                </div>
                <MappingNodePreview atomId={atom} compact showEvent={false} />
              </div>
            </section>

            <section className="mapping-step mapping-step--scope">
              <div className="mapping-step__head">
                <span className="mapping-step__n">3</span>
                <div>
                  <strong>作用范围</strong>
                  <small>留空表示对所有来源生效</small>
                </div>
              </div>
              <div className="mapping-step__body">
                <div className="mapping-form-row">
                  <label>来源 ID
                    <input
                      className="mapping-input"
                      aria-label="规则来源"
                      placeholder={`留空 = ${source}`}
                      value={rule.source || ""}
                      onChange={(e) => updateRule(index, { source: e.target.value })}
                    />
                  </label>
                  <label>status（可选）
                    <MappingSelect
                      ariaLabel="规则 status"
                      onChange={(value) => {
                        const then = { ...rule.then };
                        if (value) then.status = value as MappingRule["then"]["status"];
                        else delete then.status;
                        updateRule(index, { then });
                      }}
                      options={[
                        { value: "", label: "留空不改" },
                        ...STATUSES.map((status) => ({ value: status, label: status })),
                      ]}
                      value={rule.then?.status || ""}
                    />
                  </label>
                </div>
                <label className="mapping-form-id">
                  规则 ID
                  <input
                    className="mapping-input"
                    aria-label="规则 id"
                    value={rule.id}
                    onChange={(e) => updateRule(index, { id: e.target.value })}
                  />
                </label>

                <MatchEditor rule={rule} onChange={(patch) => updateRule(index, patch)} />
                <RenameEditor rule={rule} onChange={(patch) => updateRule(index, patch)} />

                <label className="mapping-form-check">
                  <input
                    type="checkbox"
                    checked={rule.then?.drop === true}
                    onChange={(e) => {
                      const then = { ...rule.then };
                      if (e.target.checked) then.drop = true;
                      else delete then.drop;
                      updateRule(index, { then });
                    }}
                  />
                  丢弃整条事件（仅采集段）
                </label>
                {rule.kind === "capture" ? (
                  <label className="mapping-form-id">
                    目标规范事件
                    <MappingSelect
                      ariaLabel="目标规范事件"
                      onChange={(value) =>
                        updateRule(index, {
                          then: { ...rule.then, eventName: value as MappingRule["then"]["eventName"] },
                        })
                      }
                      options={CANONICAL_EVENT_NAMES.map((name) => ({ value: name, label: name }))}
                      value={rule.then?.eventName || "Stop"}
                    />
                  </label>
                ) : null}

                <button
                  type="button"
                  className="mapping-btn mapping-form-json-toggle"
                  aria-expanded={expandedRuleId === rule.id}
                  onClick={() => onToggleRuleJson?.(rule.id)}
                >
                  <FileJson size={12} />
                  {expandedRuleId === rule.id ? "收起这条规则 JSON" : "查看这条规则 JSON"}
                </button>
                {expandedRuleId === rule.id ? (
                  <JsonCodeBlock value={rule} className="mapping-form-json" />
                ) : null}
              </div>
            </section>
          </div>
        );
      })}
    </div>
  );
}

export { MappingRulesView };
