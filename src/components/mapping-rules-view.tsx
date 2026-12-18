import {
  AlertTriangle,
  BookOpen,
  Check,
  CircleHelp,
  Cloud,
  FileJson,
  Grid2X2,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Send,
  Table2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, memo } from "react";
import {
  ATOM_IDS,
  CANONICAL_EVENT_NAMES,
  PREDICATES,
  type Diagnostic,
  type MappingRule,
  type RuleDocument,
  type RuleLayer,
  builtinCaptureRules,
  builtinEventAtomMap,
  previewEvent,
  validateMappingRules,
} from "../../shared/mapping-rules.ts";
import { MappingNodePreview } from "./mapping-node-preview";
import { PlatformIcon } from "./platform-icon";
import { SearchablePicker, type SearchableOption } from "./searchable-picker";
import { getAtomPlatformConfig } from "@/config/atom-platforms";
import { getCanonicalEventNote } from "@/config/mapping-copy";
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

type LayerSummary = {
  layer: RuleLayer | "builtin";
  present: boolean;
  status: string;
  reason?: string | null;
  source?: Record<string, unknown> | null;
  ruleCount?: number;
  diagnostics?: Diagnostic[];
  error?: string;
};

export type MappingRulesPayload = {
  generatedAt?: string;
  layers: LayerSummary[];
  rules: MappingRule[];
  builtinEventAtomMap: Record<string, string>;
};

export type MappingRulesViewProps = {
  apiBase: string;
  joinApi: (base: string, path: string) => string;
  sources: ReadonlyArray<{ id: string; label: string }>;
  onNotice: (message: string, tone?: "info" | "error") => void;
  onEffectiveMapChange: (map: Record<string, string> | null) => void;
  /** Header search filters the rule table and the built-in tables in place. */
  query?: string;
  /** Optional controlled selection used by the header search dialog. */
  sourceId?: string;
  tableMode?: MappingTableMode;
  focusToken?: number;
  onSourceChange?: (source: string) => void;
  onTableModeChange?: (mode: MappingTableMode) => void;
};

export type MappingTableMode = "table" | "builtin" | "graph";
type EditMode = "form" | "json";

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

function effectiveAtom(eventName: string, rules: MappingRule[], base: Record<string, string>, source: string) {
  const winners = sortForDisplay(rules).filter(
    (r) => r.kind === "projection" && r.when?.event === eventName && (!r.source || r.source === source),
  );
  return winners[0]?.then?.atom || base[eventName] || "trace-append";
}

function sortForDisplay(rules: MappingRule[]) {
  const spec = (r: MappingRule) =>
    (r.when?.event ? 1 : 0) +
    Object.keys(r.when?.match || {}).length +
    (r.source ? 1 : 0);
  const rank = (r: MappingRule) => ({ builtin: 0, local: 1, remote: 2 })[r.layer || "builtin"] ?? -1;
  return [...rules].sort((a, b) => spec(b) - spec(a) || rank(b) - rank(a) || a.id.localeCompare(b.id));
}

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

const MappingRulesView = memo(function MappingRulesView({
  apiBase,
  joinApi,
  sources,
  onNotice,
  onEffectiveMapChange,
  query = "",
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
  const [previewEventName, setPreviewEventName] = useState<string>("Stop");
  const [previewPayload, setPreviewPayload] = useState<string>('{\n  "status": "failed"\n}');
  const [previewResult, setPreviewResult] = useState<Record<string, unknown> | null>(null);
  const [showBuiltinJson, setShowBuiltinJson] = useState(false);
  const [focusRuleId, setFocusRuleId] = useState<string | null>(null);
  const [builtinEvent, setBuiltinEvent] = useState<string | null>(null);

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

  // A search result carries a token so the table scrolls only on selection,
  // not on every keystroke in the dialog.
  useEffect(() => {
    if (!focusToken || !query.trim()) return;
    const needle = query.trim().toLowerCase();
    const frame = window.requestAnimationFrame(() => {
      const row = Array.from(
        document.querySelectorAll<HTMLElement>(".mapping-table tbody tr[data-event]"),
      ).find((item) => (item.dataset.event || "").toLowerCase() === needle);
      row?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusToken, query, tableMode]);

  const baseMap = payload?.builtinEventAtomMap || builtinEventAtomMap();
  const userRules = payload?.rules || [];

  // Install the effective projection overlay for the canvas.
  useEffect(() => {
    const eff = { ...baseMap };
    for (const rule of sortForDisplay(userRules)) {
      if (rule.kind === "projection" && rule.when?.event && rule.then?.atom) {
        eff[rule.when.event] = rule.then.atom;
      }
    }
    onEffectiveMapChange(eff);
    return () => onEffectiveMapChange(null);
  }, [baseMap, userRules, onEffectiveMapChange]);

  const tableRows = useMemo(() => {
    const names = [...CANONICAL_EVENT_NAMES];
    const extra = new Set([
      ...Object.keys(baseMap),
      ...userRules.map((r) => r.when?.event).filter(Boolean),
    ]);
    for (const name of extra) if (!names.includes(name)) names.push(name);
    const rows = names.map((eventName) => ({
      eventName,
      builtin: baseMap[eventName] || "trace-append",
      effective: effectiveAtom(eventName, userRules, baseMap, source),
      overridden: userRules.some(
        (r) => r.kind === "projection" && r.when?.event === eventName && (!r.source || r.source === source),
      ),
    }));
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) =>
      [row.eventName, row.builtin, row.effective].some((value) =>
        value.toLowerCase().includes(needle),
      ),
    );
  }, [baseMap, userRules, source, query]);

  const captureRows = useMemo(() => {
    const rows = builtinCaptureRules(source);
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((rule) =>
      [rule.when?.event, rule.then?.eventName, rule.id]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle)),
    );
  }, [source, query]);

  const selectedBuiltinEvent =
    (builtinEvent && baseMap[builtinEvent] ? builtinEvent : null) ??
    Object.keys(baseMap)[0] ??
    "";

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

  const handlePreview = useCallback(async () => {
    const doc = validateText(docText);
    if (!doc) {
      onNotice("无法试算：请先修复校验错误", "error");
      return;
    }
    let parsedPayload: Record<string, unknown>;
    try {
      parsedPayload = JSON.parse(previewPayload);
    } catch (error) {
      onNotice(`示例 payload 不是合法 JSON：${(error as Error).message}`, "error");
      return;
    }
    try {
      const response = await fetch(joinApi(apiBase, "/api/mapping-rules/preview"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: { eventName: previewEventName, source, payload: parsedPayload },
          platform: source,
          rules: doc,
        }),
      });
      if (!(response.headers.get("content-type") || "").includes("application/json")) {
        throw new Error("当前服务尚未支持原子化规则试算（本地服务过旧，请重启服务加载新版）");
      }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
      setPreviewResult(result);
    } catch (error) {
      if (isNetwork(error)) {
        onNotice(
          "无法连接本地服务（页面部署在其它域，或服务未启动 / 未升级），无法试算",
          "error",
        );
      } else {
        onNotice(`试算失败：${(error as Error).message}`, "error");
      }
    }
  }, [validateText, docText, previewEventName, previewPayload, source, joinApi, apiBase, onNotice]);

  const handleAddRule = useCallback(() => {
    let doc: unknown;
    try {
      doc = JSON.parse(docText);
    } catch {
      doc = emptyDoc();
    }
    if (!doc || typeof doc !== "object" || !Array.isArray((doc as RuleDocument).rules)) doc = emptyDoc();
    const rule = emptyRule(source);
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
    onNotice("已新增规则草稿：在表单里选择触发事件与目标原子，再保存到本地文件", "info");
  }, [docText, source, validateText, onNotice]);

  if (loading && !payload) {
    return (
      <div className="mapping-view mapping-view--loading" role="status" aria-live="polite">
        <Loader2 className="animate-spin" size={16} aria-hidden="true" />
        正在加载原子化规则…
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
          <button
            type="button"
            className={cn("mapping-mode-btn", tableMode === "table" && "is-active")}
            onClick={() => chooseTableMode("table")}
          >
            <Table2 size={14} /> 规则表
          </button>
          <button
            type="button"
            className={cn("mapping-mode-btn", tableMode === "builtin" && "is-active")}
            onClick={() => chooseTableMode("builtin")}
          >
            <BookOpen size={14} /> 内置配置
          </button>
          <button
            type="button"
            className={cn("mapping-mode-btn", tableMode === "graph" && "is-active")}
            onClick={() => chooseTableMode("graph")}
          >
            <Grid2X2 size={14} /> 泳道图
          </button>
        </div>
        {tableMode === "table" ? (
          <div className="mapping-table-wrap">
            <table className="mapping-table">
              <thead>
                <tr>
                  <th>规范事件 / 说明</th>
                  <th>内置原子</th>
                  <th>生效原子</th>
                  <th>来源</th>
                </tr>
              </thead>
              <tbody className="mapping-table-legend-row">
                <tr>
                  <td colSpan={4}><LayerLegend /></td>
                </tr>
              </tbody>
              <tbody>
                {tableRows.map((row) => {
                  const rule = sortForDisplay(userRules).find(
                    (r) => r.kind === "projection" && r.when?.event === row.eventName && (!r.source || r.source === source),
                  );
                  return (
                    <tr
                      key={row.eventName}
                      data-event={row.eventName}
                      className={cn(row.overridden && "is-overridden")}
                    >
                      <td className="mapping-cell-event">
                        <strong>{row.eventName}</strong>
                        <small>{getCanonicalEventNote(row.eventName).meaning}</small>
                      </td>
                      <td className="mapping-cell-muted">{row.builtin}</td>
                      <td className="mapping-cell-atom">
                        {row.overridden ? (
                          <><span className="mapping-before">{row.builtin}</span><span className="mapping-arrow">→</span><strong>{row.effective}</strong></>
                        ) : (
                          <>{row.effective}</>
                        )}
                      </td>
                      <td>{rule ? <LayerBadge layer={rule.layer || "local"} /> : <LayerBadge layer="builtin" />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : tableMode === "builtin" ? (
          <div className="mapping-builtin">
            <div className="mapping-builtin__note">
              <BookOpen size={13} />
              <span>
                随程序自带、只读。共 {Object.keys(baseMap).length} 条事件落点、{builtinCaptureRules(source).length} 条
                {source} 采集规则；本地文件与远程规则只覆盖落点，不会修改这一层。
              </span>
            </div>
            <div className="mapping-table-wrap">
              <table className="mapping-table mapping-table--builtin">
                <thead>
                  <tr><th>规范事件 / 说明</th><th>内置原子</th></tr>
                </thead>
                <tbody>
                  {Object.entries(baseMap)
                    .filter(([event, atom]) =>
                      !query.trim() ||
                      event.toLowerCase().includes(query.trim().toLowerCase()) ||
                      atom.toLowerCase().includes(query.trim().toLowerCase()) ||
                      getCanonicalEventNote(event).meaning.toLowerCase().includes(query.trim().toLowerCase())
                    )
                    .map(([event, atom]) => (
                      <tr
                        key={event}
                        data-event={event}
                        className={cn(builtinEvent === event && "is-selected")}
                        onClick={() => setBuiltinEvent(event)}
                      >
                        <td className="mapping-cell-event">
                          <strong>{event}</strong>
                          <small>{getCanonicalEventNote(event).meaning}</small>
                        </td>
                        <td className="mapping-cell-atom">{atom}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <div className="mapping-builtin__preview">
              <div className="mapping-builtin__preview-head">
                <span>节点配置预览 · 点击上方事件切换</span>
                <strong>{selectedBuiltinEvent}</strong>
              </div>
              <MappingNodePreview
                atomId={baseMap[selectedBuiltinEvent]}
                eventName={selectedBuiltinEvent}
              />
            </div>
            <div className="mapping-subhead">内置采集规则 · {source}</div>
            <div className="mapping-capture-list">
              {captureRows.length === 0 ? (
                <div className="mapping-empty">该来源暂无内置采集规则（宿主事件原样透传）。</div>
              ) : (
                captureRows.map((rule) => (
                  <div key={rule.id} className="mapping-capture-row">
                    <code>{rule.when?.event}</code>
                    <span className="mapping-arrow">→</span>
                    <code>{rule.then?.eventName || rule.when?.event}</code>
                    {rule.then?.status && <span className="mapping-tag">{rule.then.status}</span>}
                    {rule.then?.rename && <span className="mapping-tag">改名 {Object.keys(rule.then.rename).length}</span>}
                    <span className="mapping-capture-id">{rule.id}</span>
                  </div>
                ))
              )}
            </div>
            <button
              type="button"
              className="mapping-btn mapping-builtin__toggle"
              onClick={() => setShowBuiltinJson((current) => !current)}
            >
              <FileJson size={13} /> {showBuiltinJson ? "收起 JSON" : "查看完整 JSON"}
            </button>
            {showBuiltinJson ? (
              <pre className="mapping-preview-result mapping-builtin__json">
                {JSON.stringify(
                  { eventAtomMap: baseMap, captureRules: builtinCaptureRules(source) },
                  null,
                  2,
                )}
              </pre>
            ) : null}
          </div>
        ) : (
          <div className="mapping-graph">
            <div className="mapping-lane">
              <div className="mapping-lane__title">规范事件</div>
              {tableRows.slice(0, 18).map((row) => (
                <div key={row.eventName} className="mapping-graph-node">{row.eventName}</div>
              ))}
            </div>
            <div className="mapping-lane mapping-lane--atoms">
              <div className="mapping-lane__title">原子</div>
              {[...new Set(tableRows.map((r) => r.effective))].map((atom) => (
                <div key={atom} className="mapping-graph-node mapping-graph-node--atom">{atom}</div>
              ))}
            </div>
          </div>
        )}
        {tableMode !== "builtin" ? (
          <>
            <div className="mapping-subhead">内置采集规则 · {source}</div>
            <div className="mapping-capture-list">
              {captureRows.length === 0 ? (
                <div className="mapping-empty">该来源暂无内置采集规则（宿主事件原样透传）。</div>
              ) : (
                captureRows.map((rule) => (
                  <div key={rule.id} className="mapping-capture-row">
                    <code>{rule.when?.event}</code>
                    <span className="mapping-arrow">→</span>
                    <code>{rule.then?.eventName || rule.when?.event}</code>
                    {rule.then?.status && <span className="mapping-tag">{rule.then.status}</span>}
                    {rule.then?.rename && <span className="mapping-tag">改名 {Object.keys(rule.then.rename).length}</span>}
                    <span className="mapping-capture-id">{rule.id}</span>
                  </div>
                ))
              )}
            </div>
          </>
        ) : null}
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
        {editMode === "form" ? (
          <FormEditor
            docText={docText}
            focusRuleId={focusRuleId}
            setDocText={setDocText}
            source={source}
            validateText={validateText}
            onAddRule={handleAddRule}
          />
        ) : (
          <textarea
            className="mapping-editor"
            aria-label="规则 JSON 源码"
            spellCheck={false}
            value={docText}
            onChange={(event) => {
              setDocText(event.target.value);
              validateText(event.target.value);
            }}
          />
        )}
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

        <details className="mapping-preview">
          <summary><Send size={13} /> 试算一条规则（不落盘）</summary>
          <div className="mapping-preview-form">
            <MappingSelect
              ariaLabel="试算事件"
              onChange={setPreviewEventName}
              options={CANONICAL_EVENT_NAMES.map((name) => ({ value: name, label: name }))}
              value={previewEventName}
            />
            <textarea
              className="mapping-editor mapping-editor--small"
              aria-label="示例 payload"
              spellCheck={false}
              value={previewPayload}
              onChange={(event) => setPreviewPayload(event.target.value)}
            />
            <button type="button" className="mapping-btn" onClick={handlePreview}>
              <Send size={14} /> 试算
            </button>
          </div>
          {previewResult ? (
            <pre className="mapping-preview-result">{JSON.stringify(previewResult, null, 2)}</pre>
          ) : null}
        </details>
      </div>

      <div className="mapping-col mapping-col--sources">
        <div className="mapping-col__head">
          <div className="mapping-col__title"><Cloud size={15} /> 规则来源</div>
        </div>
        <div className="mapping-source-list">
          {(payload?.layers || []).map((layer) => (
            <div key={layer.layer} className="mapping-source-card">
              <div className="mapping-source-card__head">
                <LayerBadge layer={layer.layer} />
                <span className={cn("mapping-status", layer.present ? "is-loaded" : "is-off")}>
                  {layer.present ? "已加载" : layer.status === "not-configured" ? "未配置" : layer.status}
                </span>
                {typeof layer.ruleCount === "number" ? (
                  <span className="mapping-source-count">{layer.ruleCount} 条</span>
                ) : null}
              </div>
              {layer.source ? (
                <div className="mapping-source-meta">
                  {Object.entries(layer.source).map(([key, value]) => (
                    <div key={key}><span>{key}</span><code>{String(value)}</code></div>
                  ))}
                </div>
              ) : null}
              {layer.reason ? <div className="mapping-source-reason">{layer.reason}</div> : null}
              {layer.error ? <div className="mapping-source-reason">{layer.error}</div> : null}
            </div>
          ))}
        </div>
        <div className="mapping-help">
          <CircleHelp size={13} />
          <span>规则只改变画布原子落点，不影响运行状态、异常分类或 N LIVE。远程加载需在 config.yaml 配置 mapping.remote 与 remoteOrigins，默认关闭。</span>
        </div>
      </div>
    </div>
  );
});

type FormEditorProps = {
  docText: string;
  setDocText: (next: string) => void;
  validateText: (text: string) => RuleDocument | null;
  source: string;
  /** Newly added rule: scroll it into view and focus its first field. */
  focusRuleId?: string | null;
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

function FormEditor({
  docText,
  focusRuleId,
  onAddRule,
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
      <div className="mapping-form-empty">
        <div className="mapping-form-empty__glyph"><FileJson size={20} /></div>
        <strong>还没有自定义规则</strong>
        <p>内置规则已经生效。新增后按 1 选事件、2 选目标节点、3 设作用范围，保存即覆盖落点。</p>
        <button type="button" className="mapping-btn mapping-btn--primary" onClick={onAddRule}>
          <Plus size={13} /> 新增第一条规则
        </button>
        <span>高级条件（match / rename / drop）可切到 JSON 源码编辑。</span>
      </div>
    );
  }

  return (
    <div className="mapping-form-editor">
      <div className="mapping-form-intro">
        按 1 → 2 → 3 顺序填写：先看事件释义，再选目标节点预览，最后限定来源并保存。改完点下方「保存到本地文件」。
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
                <MappingSelect
                  ariaLabel="目标原子"
                  onChange={(value) => updateRule(index, { then: { ...rule.then, atom: value } })}
                  options={atomOptions}
                  value={atom}
                />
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
                      placeholder={source}
                      value={rule.source || ""}
                      onChange={(e) => updateRule(index, { source: e.target.value })}
                    />
                  </label>
                  <label>status（可选）
                    <input
                      className="mapping-input"
                      aria-label="规则 status"
                      placeholder="留空不改"
                      value={rule.then?.status || ""}
                      onChange={(e) => {
                        const then = { ...rule.then };
                        if (e.target.value) then.status = e.target.value;
                        else delete then.status;
                        updateRule(index, { then });
                      }}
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
                <p className="mapping-form-hint">
                  谓词词表：{PREDICATES.join(" / ")}。复杂 match / rename / drop 请切到 JSON 源码编辑（JSON 权威）。
                </p>
              </div>
            </section>
          </div>
        );
      })}
    </div>
  );
}

export { MappingRulesView };
