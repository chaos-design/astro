import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { latestTodoList, parseTodoList } from "../src/lib/todo-list.ts";

const relatedFields = readFileSync(
  new URL("../src/components/related-fields.tsx", import.meta.url),
  "utf8",
);

test("parses a stringified todos payload into checklist rows", () => {
  const raw = JSON.stringify([
    { content: "Draw three SVGs", status: "in_progress", priority: "high" },
    { content: "Compress chapter 2", status: "pending", priority: "high" },
    { content: "Verify structure", status: "completed", priority: "low" },
  ]);
  const items = parseTodoList(raw);
  assert.ok(items);
  assert.deepEqual(items, [
    { content: "Draw three SVGs", status: "in_progress", priority: "high" },
    { content: "Compress chapter 2", status: "pending", priority: "high" },
    { content: "Verify structure", status: "completed", priority: "low" },
  ]);
});

test("normalizes status and priority spellings", () => {
  const items = parseTodoList([
    { title: "A", status: "done", priority: "urgent" },
    { label: "B", state: "doing", priority: "normal" },
    { text: "C", status: "not_started", priority: "p3" },
  ]);
  assert.deepEqual(items, [
    { content: "A", status: "completed", priority: "high" },
    { content: "B", status: "in_progress", priority: "medium" },
    { content: "C", status: "pending", priority: "low" },
  ]);
});

test("rejects plain strings and unstructured records", () => {
  assert.equal(parseTodoList("first, second"), null);
  assert.equal(parseTodoList("not json"), null);
  assert.equal(parseTodoList([{ content: "only text" }]), null);
  assert.equal(parseTodoList([]), null);
});

test("TodoChecklist uses status and priority as separate channels", () => {
  // The checklist is the default TodoWrite display in the Agent step, the
  // Preview content pane, and the floating panel — related fields stay raw.
  assert.match(relatedFields, /export function TodoChecklist/);
  assert.match(relatedFields, /`is-\$\{item\.status\}`/);
  assert.match(relatedFields, /`is-\$\{item\.priority\}`/);
  assert.match(relatedFields, /todo-checklist__status/);
  assert.match(relatedFields, /todo-checklist__priority/);
  // In-progress carries a loading spinner; completed items keep their text
  // readable without a strikethrough.
  assert.match(relatedFields, /in_progress: Loader2/);
  assert.match(relatedFields, /item\.status === "in_progress" && "is-loading"/);
  assert.match(relatedFields, /export function TodoChecklist/);
  const styles = readFileSync(
    new URL("../src/styles.css", import.meta.url),
    "utf8",
  );
  const completedCss = styles.match(
    /\.todo-checklist__item\.is-completed \.todo-checklist__content \{[^}]*\}/,
  );
  assert.ok(completedCss);
  assert.doesNotMatch(completedCss[0], /text-decoration/);
  assert.match(styles, /\.todo-checklist__item\.is-in_progress \.todo-checklist__status\.is-loading \{[\s\S]*?animation: todo-status-spin/);
  assert.match(styles, /\.todo-checklist__badges \{/);
  assert.match(styles, /\.todo-checklist__item \{[\s\S]*?align-items: start;/);
  assert.match(styles, /\.todo-checklist__status \{[\s\S]*?margin-top: calc\(\(1\.35em - 13px\) \/ 2\);/);
  assert.match(styles, /\.agent-transcript__todos-popover \{/);
  assert.match(styles, /\.agent-transcript__todos-head \{[\s\S]*?position: sticky;\s*top: 0;/);
  assert.match(styles, /\.agent-step__todo-checklist \{/);
});

test("keeps the todo badge columns fixed-width so they align vertically", () => {
  const styles = readFileSync(
    new URL("../src/styles.css", import.meta.url),
    "utf8",
  );
  // The priority and state pills are the two right-hand columns of a row:
  // variable-width pills flush against the edge drift row to row, so both
  // must be constant cells the pills centre inside.
  const priority = styles.match(
    /\.todo-checklist__priority \{[^}]*\}/,
  );
  assert.ok(priority);
  assert.match(priority[0], /width:\s*68px/);
  assert.doesNotMatch(priority[0], /min-width/);
  // The selector also heads the shared pill block; anchor on the width so
  // the match lands on the column's own rule.
  const state = styles.match(
    /\.todo-checklist__state \{[^}]*?width:\s*44px[^}]*\}/,
  );
  assert.ok(state);
  assert.doesNotMatch(state[0], /min-width/);
});

test("bottom controls stack vertically with identical pill sizing", () => {
  const transcript = readFileSync(
    new URL("../src/components/agent-transcript.tsx", import.meta.url),
    "utf8",
  );
  const styles = readFileSync(
    new URL("../src/styles.css", import.meta.url),
    "utf8",
  );
  assert.match(transcript, /agent-transcript__status-bar-row/);
  assert.match(
    styles,
    /\.agent-transcript__status-bar \{[\s\S]*?display: flex;[\s\S]*?flex-direction: column;[\s\S]*?align-items: center;/,
  );
  assert.match(
    styles,
    /\.agent-transcript__status-bar-row \{[\s\S]*?height: 30px;[\s\S]*?justify-content: center;/,
  );
  assert.match(
    styles,
    /\.agent-transcript__jump,\s*\.agent-transcript__pending,\s*\.agent-transcript__todos-pill \{[\s\S]*?height: 30px;[\s\S]*?padding: 7px 13px;/,
  );
  assert.match(
    styles,
    /\.agent-transcript__todos-popover \{[\s\S]*?left: 50%;[\s\S]*?max-width: min\(680px, calc\(100vw - 32px\)\);[\s\S]*?transform: translateX\(-50%\);/,
  );
});

test("related-field arrays are flattened by default and foldable", () => {
  const surface = readFileSync(
    new URL("../src/components/payload-surface.tsx", import.meta.url),
    "utf8",
  );
  const styles = readFileSync(
    new URL("../src/styles.css", import.meta.url),
    "utf8",
  );
  assert.match(relatedFields, /function parseRelatedArray\(/);
  assert.match(relatedFields, /function expandRelatedFields/);
  assert.match(relatedFields, /function RelatedArrayRows[\s\S]*?useState\(true\)/);
  assert.match(relatedFields, /<FoldButton/);
  assert.match(styles, /\.payload-surface__array-rows \{/);
  assert.match(surface, /findTodoListDeep\(originalPayload\)/);
  assert.match(surface, /stripTodoArray\(originalPayload\)/);
  assert.match(surface, /<TodoChecklist items=\{preview\.todoItems\} \/>/);
  assert.match(styles, /\.payload-surface__todo-checklist \{/);
});

test("todos float as a pill + popover, close on outside pointer only, and update with execution state", () => {
  const transcript = readFileSync(
    new URL("../src/components/agent-transcript.tsx", import.meta.url),
    "utf8",
  );
  assert.match(transcript, /function AgentTodoPanel[\s\S]*?agent-transcript__todos-pill/);
  assert.match(transcript, /function AgentTodoPanel[\s\S]*?agent-transcript__todos-popover/);
  assert.match(transcript, /document\.addEventListener\("pointerdown", onPointerDown\)/);
  assert.doesNotMatch(transcript, /document\.addEventListener\("scroll"/);
  assert.doesNotMatch(transcript, /if \(!items\?\.length \|\| allDone\)/);
  assert.match(transcript, /extractTodoList\(step\.payload\)/);
  const styles = readFileSync(
    new URL("../src/styles.css", import.meta.url),
    "utf8",
  );
  assert.match(styles, /\.agent-transcript__todos-popover \{[\s\S]*?max-width:[\s\S]*?max-height:[\s\S]*?overflow-x: hidden;\s*overflow-y: auto/);
});

test("latestTodoList follows the last valid TodoWrite result, even all completed", () => {
  const first = { content: "A", status: "in_progress", priority: "high" };
  const done = { content: "A", status: "completed", priority: "high" };
  assert.deepEqual(
    latestTodoList([
      { payload: { toolResponse: { todos: [first] } } },
      { payload: { toolResultPreview: JSON.stringify({ todos: [done] }) } },
      { payload: { eventName: "UserPromptSubmit" } },
    ]),
    [{ content: "A", status: "completed", priority: "high" }],
  );
  assert.equal(latestTodoList([{ payload: {} }]), null);
});


test("related-field collector flattens todos and oldTodos with the same rule", () => {
  const preview = readFileSync(
    new URL("../src/lib/payload-preview.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(preview, /function isTodoArray\(/);
  assert.match(preview, /export function formatRelatedValue/);
});
