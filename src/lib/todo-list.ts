/**
 * A captured `todos` value is often a JSON *string* (a tool result stored as
 * text). This module owns the one strict parser that turns such text into
 * display rows; the renderer in `related-fields.tsx` only draws what it
 * returns, while related fields keep the raw captured data.
 *
 * Parsing is deliberately strict: a value is a todo list only when it is an
 * array of records carrying a recognizable status or priority. Plain string
 * arrays and unrelated JSON are left to the generic field renderer.
 */
export type TodoStatus = "pending" | "in_progress" | "completed";
export type TodoPriority = "high" | "medium" | "low" | "none";

export type TodoItem = {
  content: string;
  status: TodoStatus;
  priority: TodoPriority;
};

const CONTENT_KEYS = [
  "content",
  "label",
  "title",
  "text",
  "description",
  "message",
] as const;

const STATUS_MAP: Readonly<Record<string, TodoStatus>> = {
  pending: "pending",
  todo: "pending",
  waiting: "pending",
  not_started: "pending",
  in_progress: "in_progress",
  inprogress: "in_progress",
  doing: "in_progress",
  active: "in_progress",
  started: "in_progress",
  completed: "completed",
  complete: "completed",
  done: "completed",
  finished: "completed",
  closed: "completed",
};

const PRIORITY_MAP: Readonly<Record<string, TodoPriority>> = {
  high: "high",
  urgent: "high",
  critical: "high",
  p0: "high",
  p1: "high",
  medium: "medium",
  normal: "medium",
  p2: "medium",
  low: "low",
  minor: "low",
  p3: "low",
};

function readString(value: unknown): string {
  if (typeof value === "string") {
    return value.trim();
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}

function normalizeStatus(value: unknown): TodoStatus | null {
  const key = readString(value).toLowerCase().replace(/[\s-]+/g, "_");
  return STATUS_MAP[key] ?? null;
}

function normalizePriority(value: unknown): TodoPriority {
  const key = readString(value).toLowerCase().replace(/[\s-]+/g, "_");
  return PRIORITY_MAP[key] ?? "none";
}

/** Parse a captured todos value into display rows, or `null` if it is not one. */
export function parseTodoList(value: unknown): TodoItem[] | null {
  let parsed: unknown = value;
  if (typeof value === "string") {
    const text = value.trim();
    if (!text.startsWith("[") || !text.endsWith("]")) {
      return null;
    }
    try {
      parsed = JSON.parse(text);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return null;
  }
  const items: TodoItem[] = [];
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return null;
    }
    const record = entry as Record<string, unknown>;
    const content = CONTENT_KEYS.map((key) => readString(record[key])).find(
      Boolean,
    );
    if (!content) {
      return null;
    }
    const status = normalizeStatus(record.status ?? record.state);
    const priority = normalizePriority(record.priority);
    // A list is a todo list only when at least one record is explicitly
    // classified; otherwise it is an ordinary list of records.
    if (!status && priority === "none") {
      return null;
    }
    items.push({ content, status: status ?? "pending", priority });
  }
  return items;
}

/** Containers that hold a TodoWrite result or its invocation. */
const TODO_CONTAINERS = [
  "toolResponse",
  "tool_response",
  "toolResult",
  "tool_result",
  "toolInput",
  "tool_input",
] as const;

/** Keys that carry a captured checklist in client payloads. */
const TODO_LIST_KEYS = ["todos", "todoList", "taskList", "items"] as const;

/** Find the first checklist anywhere in a payload, however deeply wrapped. */
export function findTodoListDeep(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): TodoItem[] | null {
  if (depth > 5 || !value || typeof value !== "object" || seen.has(value)) {
    return null;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findTodoListDeep(item, depth + 1, seen);
      if (found) {
        return found;
      }
    }
    return null;
  }
  const record = value as Record<string, unknown>;
  for (const key of TODO_LIST_KEYS) {
    const list = parseTodoList(record[key]);
    if (list) {
      return list;
    }
  }
  if (typeof record.toolResultPreview === "string") {
    try {
      const parsed = JSON.parse(record.toolResultPreview) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const list = parseTodoList((parsed as Record<string, unknown>).todos);
        if (list) {
          return list;
        }
      }
    } catch {
      // A truncated preview is not a checklist.
    }
  }
  for (const item of Object.values(record)) {
    if (item && typeof item === "object") {
      const found = findTodoListDeep(item, depth + 1, seen);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

/** Extract the checklist a TodoWrite result (or invocation) carries. */
export function extractTodoList(payload: unknown): TodoItem[] | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  const record = payload as Record<string, unknown>;
  for (const key of TODO_CONTAINERS) {
    const node = record[key];
    if (node && typeof node === "object" && !Array.isArray(node)) {
      const list = parseTodoList((node as Record<string, unknown>).todos);
      if (list) {
        return list;
      }
    }
  }
  return findTodoListDeep(payload);
}

/**
 * Remove captured checklist arrays from a payload before it becomes Markdown:
 * the preview renders them as `TodoChecklist` rows instead of `[x] ...` prose,
 * while the related-fields pane keeps reading the untouched original.
 */
export function stripTodoArray(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): unknown {
  if (depth > 5 || !value || typeof value !== "object" || seen.has(value)) {
    return value;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((item) => stripTodoArray(item, depth + 1, seen));
  }
  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(record)) {
    if (
      (key === "todos" || key === "todoList" || key === "taskList") &&
      parseTodoList(item)
    ) {
      continue;
    }
    out[key] = stripTodoArray(item, depth + 1, seen);
  }
  return out;
}

/**
 * The latest captured checklist in a run, in event order. TodoWrite emits a
 * full replacement list each time; the last valid one is the current state,
 * including when every item is already completed.
 */
export function latestTodoList(
  events: Iterable<{ readonly payload?: unknown }>,
): TodoItem[] | null {
  let latest: TodoItem[] | null = null;
  for (const event of events) {
    const list = extractTodoList(event.payload);
    if (list) {
      latest = list;
    }
  }
  return latest;
}
