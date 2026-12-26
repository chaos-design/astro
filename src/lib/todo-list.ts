/**
 * A captured `todos` value is often a JSON *string* (a tool result stored as
 * text), so the related-data pane sees one opaque row instead of a checklist.
 * This module owns the one parser that turns such text into display rows; the
 * renderer in `related-fields.tsx` only draws what it returns.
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
