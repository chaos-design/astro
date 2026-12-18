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
  // in that case — it degrades to the built-in table. Save/preview instead
  // name the upgrade path explicitly.
  const view = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-rules-view.tsx"),
    "utf8",
  );
  const loadMatch = view.match(/const load = useCallback\(\s*async \(\) => \{[\s\S]*?\n  \}, \[apiBase, joinApi, onNotice\]\);/);
  assert.ok(loadMatch, "load() not found");
  assert.match(loadMatch[0], /content-type/, "load() must probe the response content-type");
  assert.match(loadMatch[0], /setPayload\(null\);[\s\S]*?return;/, "non-JSON answer must degrade silently (no notice)");
  // save/preview must give an explicit, actionable message instead of a raw
  // JSON.parse of HTML ("Unexpected token <").
  assert.match(view, /尚未支持原子化规则（本地服务过旧/);
  assert.match(view, /尚未支持原子化规则试算（本地服务过旧/);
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
  // The root carries a themed boot shell (spinner + brand + hint) so a stale
  // build that fails to mount never shows a blank screen.
  assert.match(html, /<div id="mapping-root">[\s\S]*正在加载原子化规则配置页/);
  assert.match(html, /mapping-boot__spinner/);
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
  assert.match(app, /label="原子化规则（新页面打开）"/);
  assert.match(
    app,
    /window\.open\("\.\/mapping\/", "_blank", "noopener"\)/,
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
  // First-run usage guide: numbered steps, not a one-line hint.
  assert.match(main, /怎么用这个页面/);
  assert.match(main, /<ol className="mapping-page__steps">/);
  assert.match(styles, /\.mapping-page__steps \{/);
});

test("standalone page header matches the console: brand, search, guide switch, GitHub and theme", () => {
  const main = readFileSync(
    path.resolve(process.cwd(), "src/mapping-main.tsx"),
    "utf8",
  );
  assert.match(main, /className="studio-header mapping-page__head"/);
  assert.match(main, /<Boxes \/>/);
  assert.match(main, /ATOM MAPPING · 原子化规则配置/);
  assert.match(main, /placeholder="搜索事件 \/ 原子 \/ 来源"/);
  assert.match(main, /<RepositoryLink \/>/);
  assert.match(main, /<ThemeSwitcher theme=\{theme\} onChange=\{setTheme\} \/>/);
  assert.match(main, /aria-pressed=\{guideOpen\}/);
  assert.match(main, /<Sheet open=\{guideOpen\}/);
  // The guide is a switch in the header, not an always-open banner.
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

test("built-in config is a first-class tab and a new rule lands in the form editor", () => {
  const view = readFileSync(
    path.resolve(process.cwd(), "src/components/mapping-rules-view.tsx"),
    "utf8",
  );
  assert.match(view, /type TableMode = "table" \| "builtin" \| "graph"/);
  assert.match(view, /<BookOpen size=\{14\} \/> 内置配置/);
  assert.match(view, /查看完整 JSON/);
  assert.match(view, /setEditMode\("form"\)[\s\S]{0,120}setFocusRuleId\(rule\.id\)/);
  assert.match(view, /ref=\{rule\.id === focusRuleId \? focusRef : undefined\}/);
  assert.match(view, /ruleSummary\(rule\)/);
});
