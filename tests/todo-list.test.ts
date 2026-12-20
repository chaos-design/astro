import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parseTodoList } from "../src/lib/todo-list.ts";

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

test("related-data renderer uses status and priority as separate channels", () => {
  assert.match(relatedFields, /parseTodoList\(value\)/);
  assert.match(relatedFields, /`is-\$\{item\.status\}`/);
  assert.match(relatedFields, /`is-\$\{item\.priority\}`/);
  assert.match(relatedFields, /todo-checklist__status/);
  assert.match(relatedFields, /todo-checklist__priority/);
});
