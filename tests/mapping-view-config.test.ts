import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  activeViewEyebrows,
  activeViewOptions,
  isActiveView,
} from "../src/config/app-config.ts";

test("mapping is the fourth canvas view, AGENT RECORD stays first", () => {
  assert.equal(activeViewOptions[0].id, "payload");
  assert.equal(activeViewOptions.at(-1)?.id, "mapping");
  assert.equal(activeViewOptions.length, 4);
  assert.equal(activeViewOptions.find((o) => o.id === "mapping")?.label, "原子化规则");
});

test("one list drives switch + settings + eyebrow; no missing view", () => {
  for (const option of activeViewOptions) {
    assert.equal(isActiveView(option.id), true);
    assert.ok(activeViewEyebrows[option.id]);
  }
  assert.equal(activeViewEyebrows.mapping, "ATOM MAPPING");
  assert.equal(isActiveView("nope"), false);
});

test("App wires the fourth view, overlay and workspace takeover", () => {
  const app = readFileSync(path.resolve(process.cwd(), "src/App.tsx"), "utf8");
  assert.match(app, /mappingView = activeView === "mapping"/);
  assert.match(app, /MappingRulesView/);
  assert.match(app, /setEffectiveEventAtomMap/);
  assert.match(app, /is-mapping-view/);
});

test("mapping view degrades silently when the backend serves HTML (older service)", () => {
  // An older local service has no /api/mapping-rules route; its SPA static
  // fallback answers with text/html. The view must not surface a red error
  // in that case — it degrades to the built-in table. Save names the upgrade
  // path explicitly (the preview panel was retired as redundant).
  const view = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-rules-view.tsx"),
    "utf8",
  );
  const loadMatch = view.match(/const load = useCallback\(\s*async \(\) => \{[\s\S]*?\n  \}, \[apiBase, joinApi, onNotice\]\);/);
  assert.ok(loadMatch, "load() not found");
  assert.match(loadMatch[0], /content-type/, "load() must probe the response content-type");
  assert.match(loadMatch[0], /setPayload\(null\);[\s\S]*?return;/, "non-JSON answer must degrade silently (no notice)");
  // save must give an explicit, actionable message instead of a raw
  // JSON.parse of HTML ("Unexpected token <").
  assert.match(view, /尚未支持原子化规则（本地服务过旧/);
  assert.doesNotMatch(view, /试算一条规则/);
});

test("effective projection overlay does not touch run-state sources", () => {
  const platforms = readFileSync(
    path.resolve(process.cwd(), "src/config/atom-platforms.ts"),
    "utf8",
  );
  const engine = readFileSync(
    path.resolve(process.cwd(), "shared/mapping-rules.cjs"),
    "utf8",
  );
  // Overlay lives in getAtomIdForEvent only; exception/trace sources untouched.
  assert.match(platforms, /effectiveAtomMap \|\| platform\.eventAtomMap/);
  assert.doesNotMatch(engine, /getExceptionOutcome|exception-events/);
});

test("standalone mapping page is a separate build entry, not the root console", () => {
  const html = readFileSync(path.resolve(process.cwd(), "mapping/index.html"), "utf8");
  const main = readFileSync(
    path.resolve(process.cwd(), "src/mapping-main.tsx"),
    "utf8",
  );
  const vite = readFileSync(path.resolve(process.cwd(), "vite.config.ts"), "utf8");
  const verify = readFileSync(
    path.resolve(process.cwd(), "scripts/verify-console-build.mjs"),
    "utf8",
  );
  // Dedicated HTML entry with its own root, relative assets, no console app.
  // The root carries a themed boot shell (centered skeleton, no spinner — the
  // page has ONE loading language) so a stale build that fails to mount never
  // shows a blank screen.
  assert.match(html, /<div id="mapping-root">/);
  assert.match(html, /mapping-boot__skeleton/);
  assert.doesNotMatch(html, /mapping-boot__spinner/);
  assert.match(html, /src="\/src\/mapping-main\.tsx"/);
  // No <base> tag: the nested entry's ../assets/ URLs are document-relative
  // and resolve at any deployment depth. A <base href="../"> double-hopped
  // on GitHub Pages' /astro/ project path and 404'd every asset.
  assert.doesNotMatch(html, /<base/);
  assert.match(main, /from "@\/components\/mapping-rules-view"/);
  assert.doesNotMatch(main, /from "@\/app"|from "\.\/App"/);
  assert.match(main, /resolveApiBase\(/);
  // Vite emits two HTML entries; the verifier checks both for sub-path safety.
  assert.match(vite, /"mapping", "index\.html"/);
  assert.match(verify, /"mapping\/index\.html"/);
});

test("mapping view shows a loading state while the first snapshot arrives", () => {
  const view = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-rules-view.tsx"),
    "utf8",
  );
  assert.match(view, /if \(loading && !payload\)/);
  assert.match(view, /mapping-view mapping-view--loading/);
  assert.match(view, /正在加载原子化规则/);
});

test("console mapping entry opens the standalone page instead of the cramped canvas view", () => {
  const app = readFileSync(path.resolve(process.cwd(), "src/App.tsx"), "utf8");
  // The toolbar entry must navigate to the dedicated page, not set the
  // fourth canvas view (which squeezed the editor into a side column).
  assert.match(app, /label="原子化规则"/);
  // The toolbar entry deep-links the selected agent so the rule page opens
  // on the source the reader is actually looking at, not the default.
  assert.match(
    app,
    /window\.open\(\s*`\.\/mapping\/\?agent=\$\{encodeURIComponent\(agentParam\)\}`/,
  );
  assert.doesNotMatch(app, /setActiveView\("mapping"\)/);
  // A persisted mapping view would reopen the console into that dead-end
  // column; the initializer must fall back to the default view.
  assert.match(
    app,
    /stored === "mapping"[\s\S]{0,180}return appDefaults\.activeView/,
  );
});

test("mapping dropdowns use shadcn Select and layers are colour-coded with a legend", () => {
  const view = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-rules-view.tsx"),
    "utf8",
  );
  const styles = readFileSync(path.resolve(process.cwd(), "src/styles.css"), "utf8");
  const main = readFileSync(
    path.resolve(process.cwd(), "src/mapping-main.tsx"),
    "utf8",
  );
  // Every dropdown goes through the one shadcn-backed wrapper; no native select.
  assert.match(view, /from "\.\/ui\/select"/);
  assert.match(view, /<SelectTrigger[\s\S]*<SelectValue/);
  // No native <option> elements remain (the shadcn wrapper uses SelectItem).
  assert.doesNotMatch(view, /<option[\s>]/);
  assert.match(styles, /\.mapping-select\[data-slot="select-trigger"\]/);
  // Three layer colours + a dot and an explicit legend.
  assert.match(styles, /\.mapping-layer-badge\.is-builtin \{/);
  assert.match(styles, /\.mapping-layer-badge\.is-local \{/);
  assert.match(styles, /\.mapping-layer-badge\.is-remote \{/);
  assert.match(view, /function LayerLegend/);
  assert.match(view, /<LayerLegend \/>/);
  // First-run usage guide: numbered steps inside a header dropdown.
  assert.match(main, /怎么用这个页面/);
  assert.match(main, /<DropdownMenuTrigger asChild>/);
  assert.match(main, /<ol className="mapping-page__steps">/);
  assert.match(styles, /\.mapping-guide-dropdown\[data-slot="dropdown-menu-content"\]/);
  assert.match(styles, /z-index: 60/);
});

test("standalone page header matches the console: brand, search, guide switch, GitHub and theme", () => {
  const main = readFileSync(
    path.resolve(process.cwd(), "src/mapping-main.tsx"),
    "utf8",
  );
  assert.match(main, /className="studio-header mapping-page__head"/);
  assert.match(main, /<Boxes \/>/);
  assert.match(main, /ATOM MAPPING · 原子化规则配置/);
  // Search lives in the right action group and uses the console's shortcut.
  assert.match(main, /className=\{cn\("history-search-trigger"/);
  assert.match(main, /<kbd aria-hidden="true">⌘ \+ K<\/kbd>/);
  assert.match(main, /event\.key\.toLocaleLowerCase\(\) !== "k"/);
  assert.match(main, /event\.metaKey && !event\.ctrlKey/);
  assert.match(main, /<RepositoryLink \/>/);
  assert.match(main, /<ThemeSwitcher theme=\{theme\} onChange=\{setTheme\} \/>/);
  assert.match(main, /aria-expanded=\{guideOpen\}/);
  assert.match(main, /<DropdownMenuContent align="end" className="mapping-guide-dropdown">/);
  assert.doesNotMatch(main, /<section className="mapping-guide"/);
  // The API address, centered search, footer and inline guide are gone.
  assert.doesNotMatch(main, /mapping-page__api/);
  assert.doesNotMatch(main, /placeholder="搜索事件 \/ 原子 \/ 来源"/);
  assert.doesNotMatch(main, /<footer/);
  assert.doesNotMatch(main, /<Sheet/);
  assert.doesNotMatch(main, /<details className="mapping-page__guide" open>/);
});

test("the agent switch and the mapping source switch share one searchable picker", () => {
  const picker = readFileSync(
    path.resolve(process.cwd(), "src/components/searchable-picker.tsx"),
    "utf8",
  );
  const agent = readFileSync(
    path.resolve(process.cwd(), "src/components/agent-select.tsx"),
    "utf8",
  );
  const view = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-rules-view.tsx"),
    "utf8",
  );
  assert.match(picker, /export const SearchablePicker = memo/);
  assert.match(picker, /ArrowDown[\s\S]*ArrowUp[\s\S]*Home[\s\S]*End[\s\S]*Enter/);
  assert.match(agent, /from "\.\/searchable-picker"/);
  assert.match(agent, /<SearchablePicker/);
  assert.match(view, /<SearchablePicker[\s\S]*ariaLabel="选择来源"/);
  assert.doesNotMatch(agent, /useState\(false\)/);
});

test("mapping graph mode is an event→atom connection view with a caption", () => {
  const view = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-rules-view.tsx"),
    "utf8",
  );
  const styles = readFileSync(path.resolve(process.cwd(), "src/styles.css"), "utf8");
  assert.match(view, /mapping-connections__lanes/);
  assert.match(view, /mapping-connections__wire/);
  assert.match(view, /mappingViewCopy\.graphCaption/);
  assert.match(styles, /\.mapping-connections__wire\.is-overridden/);
  assert.match(styles, /\.mapping-connections__lanes \{[\s\S]*grid-template-columns/);
});

test("采集段 tag vocabulary has one definition table; panel was retired", () => {
  const view = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-rules-view.tsx"),
    "utf8",
  );
  const copy = readFileSync(
    path.resolve(process.cwd(), "src/config/mapping-copy.ts"),
    "utf8",
  );
  const model = readFileSync(
    path.resolve(process.cwd(), "src/lib/mapping-view-model.ts"),
    "utf8",
  );
  // The 采集段 panel (rules + tag chips + legend) was redundant with the
  // event table and the editor strip, so it no longer renders.
  assert.doesNotMatch(view, /mapping-capture-panel/);
  assert.doesNotMatch(view, /mapping-tag-legend/);
  // The tag definitions stay a single table in mapping-copy for docs and
  // future surfaces; the view model still exposes the tag vocabulary.
  assert.match(copy, /captureTagDefs: \[/);
  for (const key of ["status", "改名", "条件", "丢弃"]) {
    assert.ok(copy.includes(`key: "${key}"`), key);
  }
  assert.match(model, /tags\.push\(`改名/);
  assert.match(model, /tags\.push\("丢弃"\)/);
});

test("console mapping entry deep-links the selected agent; page reads it", () => {
  const main = readFileSync(
    path.resolve(process.cwd(), "src/mapping-main.tsx"),
    "utf8",
  );
  const app = readFileSync(path.resolve(process.cwd(), "src/app.tsx"), "utf8");
  assert.match(app, /agentParam =[\s\S]{0,120}agentId !== OTHERS_AGENT_ID \? agentId : platformId/);
  assert.match(main, /new URLSearchParams\(window\.location\.search\)\.get\("agent"\)/);
  // An unknown ?agent value must fall back to the default source.
  assert.match(main, /match \? match\.id : sources\[0\]\?\.id/);
});

test("built-in rules remain a mode and a new rule lands in the form editor", () => {
  const view = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-rules-view.tsx"),
    "utf8",
  );
  const copy = readFileSync(
    path.resolve(process.cwd(), "src/config/mapping-copy.ts"),
    "utf8",
  );
  assert.match(view, /export type MappingTableMode = "table" \| "builtin" \| "graph"/);
  assert.match(copy, /label: "内置规则"/);
  assert.match(view, /viewModel\.modeOptions\.map/);
  // The full 规则定义 JSON dump now lives in the middle editor strip, driven
  // by the left column's selected event — not under the built-in table.
  assert.match(view, /规则定义 JSON/);
  assert.doesNotMatch(view, /查看完整 JSON/);
  assert.match(view, /setEditMode\("form"\)[\s\S]{0,120}setFocusRuleId\(rule\.id\)/);
  assert.match(view, /ref=\{rule\.id === focusRuleId \? focusRef : undefined\}/);
  assert.match(view, /ruleSummary\(rule\)/);
});

test("header search dialog indexes events, atoms and sources with keyboard navigation", () => {
  const dialog = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-search.tsx"),
    "utf8",
  );
  const main = readFileSync(
    path.resolve(process.cwd(), "src/mapping-main.tsx"),
    "utf8",
  );
  assert.match(dialog, /export const MappingSearch = memo/);
  assert.match(dialog, /kind: "event"/);
  assert.match(dialog, /kind: "atom"/);
  assert.match(dialog, /kind: "source"/);
  assert.match(dialog, /ArrowDown[\s\S]*ArrowUp[\s\S]*Home[\s\S]*End[\s\S]*Enter/);
  assert.match(main, /setFocusToken\(\(current\) => current \+ 1\)/);
  assert.match(main, /<MappingSearch/);
});

test("canonical event notes cover the engine whitelist exactly", async () => {
  const { canonicalEventNotes, missingCanonicalEventNotes } = await import(
    "../src/config/mapping-copy.ts"
  );
  const { CANONICAL_EVENT_NAMES } = await import("../shared/mapping-rules.ts");
  assert.deepEqual(missingCanonicalEventNotes(), []);
  assert.equal(Object.keys(canonicalEventNotes).length, CANONICAL_EVENT_NAMES.length);
  for (const name of CANONICAL_EVENT_NAMES) {
    assert.ok(canonicalEventNotes[name].meaning.length > 8, name);
  }
});

test("built-in events expose their node config; rule form uses 1-2-3 progression", () => {
  const view = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-rules-view.tsx"),
    "utf8",
  );
  const preview = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-node-preview.tsx"),
    "utf8",
  );
  assert.match(view, /<MappingNodePreview[\s\S]*eventName=\{selection\.event\}/);
  assert.match(view, /setBuiltinEvent\(row\.eventName\);[\s\S]{0,80}inspectRow\(row\.eventName\)/);
  assert.match(view, /mapping-step--event/);
  assert.match(view, /mapping-step--atom/);
  assert.match(view, /mapping-step--scope/);
  assert.match(view, /<MappingNodePreview atomId=\{atom\} compact showEvent=\{false\} \/>/);
  assert.match(preview, /getAtomPlatformConfig\(\)[\s\S]*config\.atoms\.find/);
  assert.match(preview, /atom\.input[\s\S]*atom\.output/);
  // Both rule tables put the TRACE-style atom type chip beside the event name.
  assert.match(view, /function EventAtomTag/);
  assert.equal((view.match(/<EventAtomTag atomId=\{row\.(effectiveAtom|builtinAtom)\} \/>/g) || []).length, 2);
});

test("the view renders the view model instead of scattered raw payload fields", () => {
  const view = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-rules-view.tsx"),
    "utf8",
  );
  const model = readFileSync(
    path.resolve(process.cwd(), "src/lib/mapping-view-model.ts"),
    "utf8",
  );
  assert.match(model, /export function buildMappingViewModel/);
  // The table is never filtered by a search pick (that would hide events the
  // reader needs to compare): a pick only highlights a row, so the model is
  // always built with an empty query.
  assert.match(view, /buildMappingViewModel\(\{ payload, source, query: "" \}\)/);
  assert.match(view, /viewModel\.rows\.map/);
  // The right rail answers "what does my landing connect to": one card per
  // configured atom (effective landings ∪ rule targets) with its upstream /
  // downstream neighbourhood read from the shared topology edges.
  assert.match(view, /configuredRelations\.map/);
  assert.match(view, /mapping-relation-card/);
  // The 采集段 panel was retired as redundant with the event table; the view
  // model still projects captureRows for the header's rule count, but the
  // view no longer renders a capture list.
  assert.doesNotMatch(view, /viewModel\.captureRows\.map/);
  assert.match(view, /getEffectiveRule\(payload, source/);
  // The redundant footer note is gone; the same facts live in the source cards.
  assert.doesNotMatch(view, /viewModel\.sourceNote/);
  assert.doesNotMatch(view, /Object\.entries\(layer\.source\)/);
  assert.doesNotMatch(view, /规范事件 \/ 说明/);
  assert.doesNotMatch(view, />规则表</);
  assert.doesNotMatch(view, /泳道图/);
});

test("copy pins the columns, mode labels and plain-sentence empty states", () => {
  const copy = readFileSync(
    path.resolve(process.cwd(), "src/config/mapping-copy.ts"),
    "utf8",
  );
  for (const text of [
    "事件（含义）",
    "内置落点",
    "当前落点",
    "规则来源",
    "当前规则",
    "内置规则",
    "关系图",
    "还没有本地规则。内置规则已在生效；新增一条即可覆盖某个事件的落点。",
    "这个来源没有采集段改写。宿主事件按原名称进入规范事件，规则表仍可调整落点。",
    "规则只改画布落点，不改运行状态、异常分类或 N LIVE。远程规则默认关闭。",
  ]) {
    assert.ok(copy.includes(text), text);
  }
});

test("empty cards, equal column heads and active mode use shared panel tokens", () => {
  const styles = readFileSync(path.resolve(process.cwd(), "src/styles.css"), "utf8");
  assert.match(styles, /\.mapping-empty--panel \{[\s\S]*?background: color-mix\(in srgb, var\(--panel\)/);
  assert.match(styles, /\.mapping-col__head \{[\s\S]*?height: 44px/);
  assert.match(styles, /\.mapping-mode-btn\.is-active \{[\s\S]*?font-weight: 600/);
});

test("selected rule rows use the console selection band with one left teal bar", () => {
  const styles = readFileSync(path.resolve(process.cwd(), "src/styles.css"), "utf8");
  // The row wash covers every cell; the single highlight block is the
  // inset bar on the leftmost cell only — never one bar per column.
  assert.match(
    styles,
    /\.mapping-table tbody tr\.is-inspected td,\s*\n\.mapping-table tbody tr\.is-highlighted td \{\s*\n\s*background: var\(--selection-bg\);\s*\n\s*color: var\(--selection-text\);\s*\n\}/,
  );
  assert.match(
    styles,
    /\.mapping-table tbody tr\.is-inspected td:first-child,\s*\n\.mapping-table tbody tr\.is-highlighted td:first-child \{\s*\n\s*box-shadow: inset 3px 0 var\(--selection-border\);/,
  );
  assert.match(
    styles,
    /\.mapping-table--builtin tbody tr\.is-selected,\s*\n\.mapping-table--builtin tbody tr\.is-highlighted \{\s*\n\s*background: var\(--selection-bg\);/,
  );
  assert.match(
    styles,
    /\.mapping-table--builtin tbody tr\.is-selected td:first-child,\s*\n\.mapping-table--builtin tbody tr\.is-highlighted td:first-child \{\s*\n\s*box-shadow: inset 3px 0 var\(--selection-border\);/,
  );
});

test("graph mode uses aligned event→atom pair rows instead of overflowing SVG lanes", () => {
  const view = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-rules-view.tsx"),
    "utf8",
  );
  const styles = readFileSync(path.resolve(process.cwd(), "src/styles.css"), "utf8");
  assert.match(view, /mapping-connections__pair/);
  assert.match(view, /mapping-connections__wire/);
  assert.doesNotMatch(view, /mapping-connections__wires/);
  assert.match(
    styles,
    /\.mapping-connections__pair \{[\s\S]*grid-template-columns: minmax\(0, 1fr\) 28px minmax\(0, 1fr\)/,
  );
  assert.match(styles, /\.mapping-connections__wire::after/);
});

test("every editor tab renders the selected event's rule; a new draft pins the editor", () => {
  const view = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-rules-view.tsx"),
    "utf8",
  );
  assert.match(view, /function RuleFormPreview/);
  assert.match(view, /<RuleFormPreview selection=\{selection\} source=\{source\} \/>/);
  // A pending draft owns the editor: it renders the same draft FormEditor on
  // every tab, so switching tabs / events can't show another event's rule
  // next to an unsaved draft.
  assert.match(view, /hasNewDraft \? \(\s*\n\s*<FormEditor/);
  // 放弃草稿 clears the draft and the row click only does so for a DIFFERENT
  // event — the tab the reader was on never resets while they browse.
  assert.match(view, /mapping-draft-banner/);
  assert.match(view, /放弃草稿/);
  assert.match(view, /if \(draftRuleId && eventName !== draftRule\?\.when\?\.event\)/);
  assert.match(view, /inspectEvent === row\.eventName && "is-inspected"/);
  assert.match(view, /setDraftRuleId\(created \? target\.id : null\)/);
  // The rule's name line carries its type tags (event category + atom type).
  assert.match(view, /function RuleTypeTags/);
  assert.match(view, /<RuleTypeTags rule=\{rule\} \/>/);
});
