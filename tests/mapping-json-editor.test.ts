import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { readFileSync } from "node:fs";
import { highlightJson } from "../src/lib/json-highlight.ts";

const view = readFileSync(
  path.resolve(process.cwd(), "src/components/mapping-rules-view.tsx"),
  "utf8",
);
const editor = readFileSync(
  path.resolve(process.cwd(), "src/components/json-code-editor.tsx"),
  "utf8",
);

test("half-written JSON still highlights without throwing", () => {
  assert.ok(highlightJson('{"version": 1, "rules": [').length > 0);
  assert.match(highlightJson('{"version": 1}'), /hljs-number/);
  assert.match(highlightJson('{"id": "<b>"}'), /&lt;b&gt;/);
  assert.ok(highlightJson("{").length > 0);
});

test("the rule source and read-only views use the code editor", () => {
  assert.match(view, /<JsonCodeEditor[\s\S]*ariaLabel="规则 JSON 源码"/);
  // The preview payload/result block was retired as redundant; the read-only
  // rule inspector and the built-in JSON view are the remaining code surfaces.
  assert.doesNotMatch(view, /ariaLabel="示例 payload"/);
  assert.doesNotMatch(view, /previewResult/);
  // The 规则定义 JSON now lives ONCE, in the middle editor strip, driven by
  // the left column's selected event (`mapping-editor-context`) — the
  // read-only inspector no longer duplicates it, so a built-in row is never
  // an empty panel.
  assert.match(view, /mapping-editor-context/);
  assert.match(view, /<JsonCodeBlock[\s\S]*rule: effective\.rule/);
  assert.doesNotMatch(view, /eventAtomMap: builtinMap/);
  // The duplicate inspector JSON (capture-rule fallback) is retired.
  assert.doesNotMatch(view, /value=\{\s*captureRule && !rule/);
  assert.doesNotMatch(view, /\{ \.\.\.detail, capture: captureRule \}/);
  assert.doesNotMatch(view, /className="mapping-editor"/);
  // A built-in landing can be made the reader's own rule in one step: the
  // copy action lands in the form focused on the new draft.
  assert.match(view, /复制为自定义规则/);
  assert.match(view, /handleCopyAsCustomRule/);
  // Read-only surfaces (view mode, and the JSON 数据 reference view) have no
  // save target — the save bar only exists on the editable surfaces: 表单, or
  // JSON 源码 after entering 编辑 mode (jsonFullDoc).
  assert.match(
    view,
    /editMode === "form" \|\| \(editMode === "json" && jsonFullDoc\) \? \(\s*\n\s*<div className="mapping-save-bar">/,
  );
});

test("the editor mirrors tokens behind one authoritative textarea", () => {
  assert.match(editor, /<textarea[\s\S]*value=\{value\}[\s\S]*onChange/);
  assert.match(editor, /dangerouslySetInnerHTML/);
  assert.match(editor, /json-code-editor__gutter/);
  assert.match(editor, /aria-hidden="true"/);
});
