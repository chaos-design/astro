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

test("the selected event's JSON 数据 view is read-only and only new rules save", () => {
  // JSON 数据 is a representation of the selected event's rule, not a raw
  // document editor: the form is the only editable surface.
  assert.match(view, />\s*JSON 数据\s*</);
  assert.doesNotMatch(view, /<JsonCodeEditor/);
  assert.doesNotMatch(view, /编辑 JSON 数据/);
  assert.doesNotMatch(view, /ariaLabel="示例 payload"/);
  assert.doesNotMatch(view, /previewResult/);
  // The 规则定义 JSON lives ONCE, in the middle editor strip, driven by
  // the left column's selected event (`mapping-editor-context`).
  assert.match(view, /mapping-editor-context/);
  assert.match(view, /<JsonCodeBlock[\s\S]*JSON\.parse\(selection\.json\)/);
  assert.doesNotMatch(view, /eventAtomMap: builtinMap/);
  assert.doesNotMatch(view, /value=\{\s*captureRule && !rule/);
  assert.doesNotMatch(view, /\{ \.\.\.detail, capture: captureRule \}/);
  assert.doesNotMatch(view, /className="mapping-editor"/);
  // A built-in landing can be made the reader's own rule in one step: the
  // copy action lands in the form focused on the new draft.
  assert.match(view, /复制为自定义规则/);
  assert.match(view, /handleCopyAsCustomRule/);
  // Only a newly created rule gets the bottom save bar, on the editable form.
  assert.match(view, /setDraftRuleId\(rule\.id\)/);
  assert.match(view, /const hasNewDraft = !!draftRule;/);
  assert.match(
    view,
    /\{hasNewDraft && editMode === "form" \? \(\s*\n\s*<div className="mapping-save-bar">/,
  );
  assert.match(view, /setDraftRuleId\(null\);/);
});

test("the editor mirrors tokens behind one authoritative textarea", () => {
  assert.match(editor, /<textarea[\s\S]*value=\{value\}[\s\S]*onChange/);
  assert.match(editor, /dangerouslySetInnerHTML/);
  assert.match(editor, /json-code-editor__gutter/);
  assert.match(editor, /aria-hidden="true"/);
});
