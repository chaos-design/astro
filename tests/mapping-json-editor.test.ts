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
  assert.match(view, /<JsonCodeBlock[\s\S]*eventAtomMap: builtinMap/);
  // The inspector's rule definition must always carry data: the winning rule
  // object, or the built-in landing (+ capture rule) it would copy from —
  // never an empty panel for a built-in row.
  assert.match(view, /value=\{\s*captureRule && !rule/);
  assert.match(view, /\{ \.\.\.detail, capture: captureRule \}/);
  assert.doesNotMatch(view, /className="mapping-editor"/);
  // A built-in landing can be made the reader's own rule in one step: the
  // copy action lands in the form focused on the new draft.
  assert.match(view, /复制为自定义规则/);
  assert.match(view, /handleCopyAsCustomRule/);
  // Read-only "view rule" mode has no save target — the save bar only exists
  // for the form/JSON editing modes.
  assert.match(view, /editMode !== "view" \? \(\s*\n\s*<div className="mapping-save-bar">/);
});

test("the editor mirrors tokens behind one authoritative textarea", () => {
  assert.match(editor, /<textarea[\s\S]*value=\{value\}[\s\S]*onChange/);
  assert.match(editor, /dangerouslySetInnerHTML/);
  assert.match(editor, /json-code-editor__gutter/);
  assert.match(editor, /aria-hidden="true"/);
});
