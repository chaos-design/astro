/**
 * Split a captured atom payload into the two things a reader needs side by
 * side: the atom's *content* (a message, prompt, plan, tool result — the text
 * the atom actually carried) and the *related data* around it (timestamps,
 * paths, ids and the annotations / explanations an adapter attached).
 *
 * This is presentation only. It never rewrites a captured event, and the Code
 * view still shows the untouched payload. Keeping the split here means the
 * inspector and the global overlay share one definition — a second heuristic
 * in a component would drift the moment an adapter adds a field.
 *
 * The content is returned as a Markdown source. `renderMarkdownPreview`
 * already highlights fenced code with highlight.js and renders Markdown
 * prose, so a `content` that is JSON, a diff or ordinary Markdown all arrive
 * with the right highlighting without a second renderer.
 */

import {
  filePathFromNumberedDump,
  findPayloadFilePath,
  languageFromFilePath,
  parseNumberedCode,
} from "./numbered-code.ts";

/**
 * Captured text often carries terminal colour codes and stray control bytes.
 * They break Markdown layout, leak into copied text and make a plain tool
 * result look like binary garbage. Strip them once here, before any format
 * decision, so thinking / replies / tool results / the inspector all read the
 * same cleaned source. The Code tab still shows the untouched payload.
 */
const ANSI_ESCAPE =
  /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\))/g;
const STRAY_CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

export function normalizeCapturedText(text: string): string {
  return text.replace(ANSI_ESCAPE, "").replace(STRAY_CONTROL, "");
}

/**
 * True only when a cleaned text really looks like undecodable binary content.
 * A lone replacement character in an otherwise readable message is legitimate
 * captured text, so the test needs *several* of them and a real share of the
 * body — not a 2% threshold that flipped short messages with one bad byte.
 */
export function looksLikeBinaryText(text: string): boolean {
  if (!text) {
    return false;
  }
  let suspicious = 0;
  for (const char of text) {
    if ((char.codePointAt(0) ?? 0) === 0xfffd) {
      suspicious += 1;
    }
  }
  return suspicious >= 3 && suspicious / text.length > 0.05;
}

const CONTENT_KEYS = [
  "content",
  "message",
  "text",
  "prompt",
  "plan",
  "planText",
  "plan_text",
  "output",
  "result",
  "response",
  "stdout",
  "stderr",
  "reasoning",
  "last_assistant_message",
];

/**
 * Fields that describe *when* / *where* / *how* rather than what was said.
 * Matched as whole words, never substrings: a substring test made "id" match
 * `width` / `valid` / `guidelines`, "user" match `userMessage`, and "source"
 * match `sourceCode`, silently dropping real prose from the preview.
 *
 * Ambiguous hints (`user`, `source`, `type`, `mode`) are omitted entirely —
 * a compound that is genuinely metadata still matches through a stronger
 * token (`userId` → `id`, `sourceVersion` → `version` is envelope data and
 * labelled beside the preview). Dropping a line is worse than showing one.
 */
const META_KEY_TOKENS = new Set([
  "time", "date", "timestamp", "path", "cwd", "dir", "url", "uri",
  "id", "session", "trace", "turn", "turnid", "meta", "model", "provider",
  "hook", "event", "tool", "agent", "permission", "revision", "sequence",
  "status", "kind", "duration",
]);
const META_TAIL_TOKENS = new Set(["at", "on", "from", "to"]);

const ANNOTATION_KEYS = [
  "annotation",
  "annotations",
  "comment",
  "comments",
  "note",
  "notes",
  "explanation",
  "explain",
  "description",
  "detail",
  "details",
  "summary",
  "context",
];

const CONTAINER_KEYS = [
  "captured", "toolresponse", "toolresult", "toolinput",
  "payload", "input", "arguments", "args",
];

/**
 * Envelope identity, not per-event data: the client's own name, the recorder's
 * version, the trace locator and the schema stamp are written on every event
 * by the producer. A preview is what the event *carried*; re-printing
 * `workbuddy` / `5.11.3` / `trace://…` beside the real body made a tool result
 * look like it had three lines of content and no way to tell which line was
 * the answer. These keys are dropped from both the Markdown body and the
 * related-field inventory.
 *
 * `version` stays in its own set: a *tool payload* can genuinely record a
 * version, so it is only dropped at the envelope levels (depth ≤ 1), while the
 * unambiguous stamps below are dropped at any depth.
 */
const ENVELOPE_IDENTITY_KEYS = new Set([
  "client",
  "sourceclient",
  "sourceversion",
  "schemaversion",
  "locator",
  "workspaceid",
]);
const IDENTITY_KEYS = new Set([...ENVELOPE_IDENTITY_KEYS, "version"]);

/**
 * Whether a key is the recorder's own identity stamp. Exported so the
 * Markdown projection strips the same root keys the related-field inventory
 * drops — the agent name and version belong in the dialog header, not in a
 * payload's preview body. Only the caller passes a *root* key here; a nested
 * `version` field remains genuine captured data.
 */
export function isPayloadIdentityKey(key: string): boolean {
  return IDENTITY_KEYS.has(normalized(key));
}

/**
 * A stamp that is identity wherever it appears (never a tool's own field):
 * the agent name, the recorder / schema version source, the trace locator.
 */
export function isPayloadEnvelopeKey(key: string): boolean {
  return ENVELOPE_IDENTITY_KEYS.has(normalized(key));
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalized(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Split camelCase / snake_case keys into comparable lowercase words. */
function keyTokens(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

function isAnnotation(key: string): boolean {
  const name = normalized(key);
  return ANNOTATION_KEYS.some((hint) => name === hint || name.startsWith(hint));
}

/**
 * Only a *non-empty* object counts as a present input/result container. The
 * recorder writes `tool_input: {}` when the real arguments use the camel
 * `toolInput` spelling; reading that placeholder with `??` hides the real
 * payload. Shared so every reader of these two spellings applies one rule.
 */
export function nonEmptyRecord(value: unknown): Record<string, unknown> | null {
  return value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value as Record<string, unknown>).length > 0
    ? (value as Record<string, unknown>)
    : null;
}

function isMeta(key: string): boolean {
  return keyTokens(key).some(
    (token) => META_KEY_TOKENS.has(token) || META_TAIL_TOKENS.has(token),
  );
}

/**
 * Whether a field name describes *when* / *where* / *how* rather than what was
 * said. Shared with the core extractor (`payload-markdown.ts`), whose generic
 * view keeps only content fields — metadata stays beside the preview, in the
 * related-data pane. Container keys (a `tool_input` / `toolResponse` hiding
 * the content one level down) are never metadata.
 */
export function isPayloadMetaKey(key: string): boolean {
  return isMeta(key);
}

/**
 * Whether a field name is one of the containers that hide the real content
 * one level down. Always walked before the metadata check — `tool_response`
 * contains "tool", but it is a container, not metadata.
 */
export function isPayloadContainerKey(key: string): boolean {
  return CONTAINER_KEYS.includes(normalized(key));
}

/**
 * One signature per value answering "has this block already rendered this
 * data": two sibling fields that carry the *same value* — a camel / snake
 * alias pair (`toolInput` / `tool_input`), a host echo, a nested copy
 * (`error` === `tool_response.error`) — must not render the content twice;
 * the related-data inventory still lists every labelled row, so no field is
 * lost. The signature is value-only: two fields with different values keep
 * their own rows, and repetition *inside one captured value* (an edit's
 * old / new context) is source data, never a renderer duplicate.
 *
 * Strings compare on their cleaned form so an ANSI-stamped copy of a plain
 * one still collapses; structured values on their stable JSON. `null`,
 * empty strings and unserializable values have no signature and never
 * dedupe — dropping a value is worse than showing it twice.
 */
export function contentValueSignature(value: unknown): string | null {
  if (typeof value === "string") {
    const cleaned = normalizeCapturedText(value).trim();
    return cleaned ? `s\x00${cleaned}` : null;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return `v\x00${String(value)}`;
  }
  if (value !== null && typeof value === "object") {
    try {
      const json = JSON.stringify(value);
      return json ? `o\x00${json}` : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * First occurrence wins: drop a content segment whose value an earlier
 * segment already rendered. Segments without a signature (empty,
 * unserializable) always survive.
 */
function dedupeSameValueContent(segments: readonly string[]): string[] {
  const seen = new Set<string>();
  return segments.filter((segment) => {
    const signature = contentValueSignature(segment);
    if (!signature) {
      return true;
    }
    if (seen.has(signature)) {
      return false;
    }
    seen.add(signature);
    return true;
  });
}

/** Flatten a scalar / small array value into one readable line. */
function displayValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string") {
    return value.trim();
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => displayValue(item))
      .filter(Boolean)
      .join(", ");
  }
  // A nested record here is metadata (a model source object, a permission
  // descriptor). Show its scalar leaves rather than a wall of brace text.
  if (isRecord(value)) {
    return Object.entries(value)
      .map(([key, item]) =>
        typeof item === "string" || typeof item === "number" || typeof item === "boolean"
          ? `${key}: ${String(item)}`
          : "",
      )
      .filter(Boolean)
      .join(" · ");
  }
  return "";
}

/**
 * Read the text a content field carries: a plain string, or the `text` leaves
 * of a tool response's `{ type: "text", text }` content blocks.
 */
function extractContentText(value: unknown): string {
  if (typeof value === "string") {
    return value.trim();
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => extractContentText(item))
      .filter(Boolean)
      .join("\n\n");
  }
  if (isRecord(value)) {
    // A block's `text` wins; otherwise a single nested content field does.
    if (typeof value.text === "string" && value.text.trim()) {
      return value.text.trim();
    }
    if (typeof value.content === "string" && value.content.trim()) {
      return value.content.trim();
    }
  }
  return "";
}

export type RelatedField = {
  key: string;
  label: string;
  value: string;
  /** `annotation` fields are shown first and carry a distinct tone. */
  annotation: boolean;
};

/**
 * A related-data value longer than this is folded behind its own 展开 control.
 * Folding is per value, never per pane: a long path must not hide the short
 * timestamps beside it.
 */
export const RELATED_VALUE_MAX_CHARS = 200;

export function isFoldableRelatedValue(value: string): boolean {
  return value.length > RELATED_VALUE_MAX_CHARS;
}

export type PayloadPreview = {
  /** Markdown source for the atom's real content; empty when there is none. */
  content: string;
  /** Related data: timestamps, paths, ids, annotations and explanations. */
  related: RelatedField[];
};

/**
 * The body of one capture.
 *
 * A `TraceEvent` is a record *about* a capture — schema stamp, ids, timestamps,
 * the client name, the working directory, the atom name — and only its
 * `payload` is what the step actually carried. The overlay's `Code` view shows
 * the raw event on purpose, but the Preview pane and its related-field list
 * must read the payload: previewing the envelope printed `workbuddy` as a
 * paragraph (the event's `source`) and listed `cwd` / `toolName` / `sequence`
 * as if they were related data. One unwrap here keeps every caller honest.
 */
export function payloadBodyOf(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return value;
  }
  const record = value as Record<string, unknown>;
  // The envelope's own signature: an event name plus a payload object. A tool
  // payload that happens to carry both keys stays untouched (it has no
  // `schemaVersion` / `capturedAt`).
  if (
    typeof record.eventName === "string" &&
    record.payload &&
    typeof record.payload === "object" &&
    ("schemaVersion" in record || "capturedAt" in record || "sessionId" in record)
  ) {
    return record.payload;
  }
  return value;
}

/**
 * Split one payload into content and related fields. The search walks the
 * known container keys so `{ contract, captured }` and a tool response nested
 * under `tool_input` both resolve to the same content. Metadata is collected
 * along the way and de-duplicated by key, preserving first-seen order.
 */
export function splitPayloadPreview(value: unknown, depth = 0, seen = new WeakSet<object>()): PayloadPreview {
  if (depth > 6 || value === null || typeof value !== "object" || seen.has(value)) {
    return { content: "", related: [] };
  }
  seen.add(value);
  if (Array.isArray(value)) {
    const parts = value.map((item) => splitPayloadPreview(item, depth + 1, seen));
    return {
      // Two items (or two aliases of one field) can carry the same extracted
      // text — a host echo block. The content pane reads the value once; the
      // Code view still shows every item.
      content: dedupeSameValueContent(parts.map((part) => part.content))
        .filter(Boolean)
        .join("\n\n"),
      related: mergeRelated(parts.flatMap((part) => part.related)),
    };
  }
  const record = value as UnknownRecord;
  const related: RelatedField[] = [];
  const contents: string[] = [];

  for (const [key, item] of Object.entries(record)) {
    // Envelope identity (agent name / version / locator) is not content and
    // not a related field: the dialog header already names the client.
    if (isPayloadEnvelopeKey(key) || (depth === 0 && isPayloadIdentityKey(key))) {
      continue;
    }
    const name = normalized(key);
    if (CONTENT_KEYS.includes(name)) {
      // A content field is usually a string, but tool responses nest text in
      // an array of `{ type: "text", text: "..." }` blocks. Both are content,
      // never metadata, so read either shape with one extraction.
      const text = extractContentText(item);
      if (text) {
        contents.push(text);
        continue;
      }
    }
    if (CONTAINER_KEYS.includes(name) && item !== null && item !== undefined) {
      if (typeof item === "object") {
        const nested = splitPayloadPreview(item, depth + 1, seen);
        if (nested.content) {
          contents.push(nested.content);
        }
        related.push(...nested.related);
      } else {
        // A tool response can be a bare string (`{ tool_response: "pnpm
        // build" }`). Treating it as metadata lost the only content the
        // payload had, so Preview fell back to prose with an empty body.
        const text = extractContentText(item);
        if (text) {
          contents.push(text);
        }
      }
      continue;
    }
    if (typeof item === "object" && item !== null && !isAnnotation(key) && !isMeta(key)) {
      // An unclassified object may hide content (a model source object, a
      // translated payload). Walk it, but keep its own key out of metadata.
      const nested = splitPayloadPreview(item, depth + 1, seen);
      if (nested.content) {
        contents.push(nested.content);
      }
      related.push(...nested.related);
      continue;
    }
    const text = displayValue(item);
    if (text) {
      related.push({ key, label: key, value: text, annotation: isAnnotation(key) });
    }
  }

  return {
    // Two content fields can extract to the same text (a `message` the host
    // also echoes on `text`, a container plus its alias): the pane reads the
    // value once and the labelled rows in the related data keep both fields.
    content: dedupeSameValueContent(contents).join("\n\n"),
    related: mergeRelated(related),
  };
}

/**
 * Whether a payload's real content is an array of compact records (a `todos`
 * list, a checklist, a set of results). Such a payload must be rendered by the
 * list projection in `payload-markdown.ts`, not flattened into prose by
 * `splitPayloadPreview` — otherwise `content` leaves lose their list shape.
 * Detection lives here, beside the other preview heuristics, so both panes
 * make the same call without importing each other.
 */
/** The single shape test behind both list detection and list lookup. */
function isCompactLabelledList(value: unknown[]): boolean {
  if (!value.length) {
    return false;
  }
  const records = value.filter(
    (item) => item !== null && typeof item === "object" && !Array.isArray(item),
  );
  if (records.length !== value.length) {
    return false;
  }
  // A list of records is a list when any item has a primary label and the
  // records are compact (no nested objects) — the checklist renderer's own
  // contract. Mixed scalar arrays are joined prose, not a list here.
  const compact = records.every((record) =>
    Object.values(record as Record<string, unknown>).every(
      (item) => item === null || item === undefined || typeof item !== "object",
    ),
  );
  const labelled = records.some((record) =>
    ["content", "label", "title", "name", "text", "subject", "description"].some(
      (key) => typeof (record as Record<string, unknown>)[key] === "string",
    ),
  );
  return compact && labelled;
}

export function hasListPayload(value: unknown, depth = 0, seen = new WeakSet<object>()): boolean {
  if (depth > 6 || value === null || typeof value !== "object" || seen.has(value)) {
    return false;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    if (isCompactLabelledList(value)) {
      return true;
    }
    return value.some((item) => hasListPayload(item, depth + 1, seen));
  }
  return Object.values(value as Record<string, unknown>).some(
    (item) => hasListPayload(item, depth + 1, seen),
  );
}

/**
 * The first list-shaped array inside a payload, however deeply a tool result
 * wraps it (`toolResponse.content`, a captured envelope, …). Detection is the
 * same `isCompactLabelledList` used by `hasListPayload`, so a payload that
 * claims to be a list always has an array the block renderer can find.
 */
export function findFirstListPayload(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): unknown[] | null {
  if (depth > 6 || value === null || typeof value !== "object" || seen.has(value)) {
    return null;
  }
  seen.add(value);
  if (Array.isArray(value)) {
    if (isCompactLabelledList(value)) {
      return value;
    }
    for (const item of value) {
      const found = findFirstListPayload(item, depth + 1, seen);
      if (found) {
        return found;
      }
    }
    return null;
  }
  for (const item of Object.values(value as Record<string, unknown>)) {
    const found = findFirstListPayload(item, depth + 1, seen);
    if (found) {
      return found;
    }
  }
  return null;
}

/**
 * Compact JSON-ish rendering for a nested value inside a related-field
 * record. An array element's own record is broken onto indented lines (one
 * property per line, see {@link formatRelatedValue}), while nested objects /
 * arrays stay compact on their property line so one element never turns into
 * an unbounded tree. Strings keep their JSON quotes so the braces read as the
 * captured JSON they are.
 */
function compactJsonValue(
  value: unknown,
  seen = new WeakSet<object>(),
): string {
  if (value === null) {
    return "null";
  }
  if (value === undefined) {
    return "undefined";
  }
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (
    typeof value === "number" ||
    typeof value === "boolean" ||
    typeof value === "bigint"
  ) {
    return String(value);
  }
  if (typeof value === "object") {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);
    let text: string;
    if (Array.isArray(value)) {
      text = `[${value.map((item) => compactJsonValue(item, seen)).join(", ")}]`;
    } else {
      const entries = Object.entries(value as Record<string, unknown>).filter(
        ([, nested]) => nested !== undefined,
      );
      text = entries.length
        ? `{ ${entries
            .map(
              ([key, nested]) =>
                `${JSON.stringify(key)}: ${compactJsonValue(nested, seen)}`,
            )
            .join(", ")} }`
        : "{}";
    }
    seen.delete(value);
    return text;
  }
  return JSON.stringify(value) ?? String(value);
}

/** An array element that is a record: braces + one property per line. */
function formatRelatedRecord(record: Record<string, unknown>): string {
  const entries = Object.entries(record).filter(
    ([, value]) => value !== undefined,
  );
  if (!entries.length) {
    return "{}";
  }
  return [
    "{",
    ...entries.map(
      ([key, value], index) =>
        `  ${JSON.stringify(key)}: ${compactJsonValue(value)}${
          index < entries.length - 1 ? "," : ""
        }`,
    ),
    "}",
  ].join("\n");
}

/** One checklist element, without its optional `id` stamp: two lists
 * compare on content / status / priority only, so a rewritten list that
 * gained ids still reads as the same state. */
function checklistFingerprint(item: unknown): string {
  if (item === null || typeof item !== "object") {
    return JSON.stringify(item);
  }
  const parts: string[] = [];
  for (const [key, value] of Object.entries(item as Record<string, unknown>)) {
    if (key !== "id") {
      parts.push(`${key}=${JSON.stringify(value)}`);
    }
  }
  return parts.join(";");
}

/**
 * A captured checklist in the shape the clients spell it: `todos`,
 * `todoList`, `taskList` or `items`. The related-field collector owns this
 * recognition so the stale sibling drop and any future reader share one
 * definition; the Agent panel's `todo-list.ts` keeps its deeper extraction.
 */
function parseChecklist(
  record: Record<string, unknown>,
): unknown[] | null {
  for (const key of ["todos", "todoList", "taskList", "items"]) {
    const value = record[key];
    if (Array.isArray(value)) {
      return value as unknown[];
    }
  }
  return null;
}

function sameChecklist(left: unknown[], right: unknown[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  return left.every(
    (item, index) =>
      checklistFingerprint(item) === checklistFingerprint(right[index]),
  );
}

/** Whether an array is a captured checklist (records with a recognisable
 * status or priority), not an arbitrary list of records. */
function isChecklist(list: unknown[]): boolean {
  return list.length > 0 && list.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return false;
    }
    const record = item as Record<string, unknown>;
    const status = record.status ?? record.state;
    const priority = record.priority;
    return (
      (typeof status === "string" && status.trim() !== "") ||
      (typeof priority === "string" && priority.trim() !== "")
    );
  });
}

/** One signature per checklist: the item fingerprints in order. */
function checklistSignature(list: unknown[]): string {
  return list.map(checklistFingerprint).join("\n");
}

/**
 * Readable value for an array element or nested record in the related-field
 * inventory. A record opens with `{` on the index line and puts each property
 * on its own indented line with compact nested JSON — the shape of the
 * captured value rather than one `key: value · key: value` line. Scalar
 * elements stay bare text (`[0] first`); no status glyph or checklist here.
 */
export function formatRelatedValue(item: unknown): string {
  if (item === null) {
    return "null";
  }
  if (item === undefined) {
    return "undefined";
  }
  if (typeof item === "string") {
    return item.trim() || '""';
  }
  if (typeof item === "number" || typeof item === "boolean") {
    return String(item);
  }
  if (Array.isArray(item)) {
    return compactJsonValue(item);
  }
  if (typeof item === "object") {
    return formatRelatedRecord(item as Record<string, unknown>);
  }
  return String(item);
}

/**
 * Every scalar leaf of a captured payload, with a dotted path so a nested
 * `tool_response.tool_use_id` stays distinguishable from a top-level one.
 *
 * Arrays flatten to one key/value row per element (`todos[0]`, `todos[1]`, …),
 * whether their elements are scalars or records — one plain row per element,
 * never a checklist, group header or accordion. The same rule applies to
 * `oldTodos` and `todos`, so two todo fields of the same event render alike.
 *
 * Unlike `splitPayloadPreview`'s curated `related` list (which keeps only
 * metadata and drops content fields and empty values), this is the complete
 * field inventory: content keys, empty strings, `null`, `false` and `0` are
 * all present. The related-data pane shows this list so a reader can inspect
 * every field the adapter captured; the content pane still renders the real
 * content via `splitPayloadPreview`. Cycles and deep trees are bounded.
 */
export function collectPayloadFields(
  value: unknown,
  prefix = "",
  depth = 0,
  seen = new WeakSet<object>(),
  /**
   * Checklists already read anywhere in this payload: a TodoWrite result
   * echoes its `tool_input.todos` back and repeats `oldTodos` beside the
   * fresh list. The first reading of a state keeps its rows; identical
   * later copies — wherever they sit — are dropped. One set for the whole
   * traversal because the duplicates cross top-level containers.
   */
  seenChecklists = new Set<string>(),
): RelatedField[] {
  if (depth > 8 || value === null || typeof value !== "object" || seen.has(value)) {
    return [];
  }
  seen.add(value);
  const fields: RelatedField[] = [];
  if (Array.isArray(value)) {
    if (!value.length) {
      fields.push({
        key: prefix || "[]",
        label: prefix || "[]",
        value: "[]",
        annotation: false,
      });
      return mergeRelated(fields);
    }
    // A single record whose one main text field is the whole entry reads as
    // that value directly (a tool response `{ type: "text", text }`), not as
    // indexed scaffolding around one string.
    if (value.length === 1) {
      const only = value[0];
      if (only && typeof only === "object" && !Array.isArray(only)) {
        const record = only as Record<string, unknown>;
        const mainKey = ["text", "message", "content", "summary"].find(
          (key) => typeof record[key] === "string" && (record[key] as string).trim(),
        );
        if (mainKey && Object.keys(record).length <= 3) {
          fields.push({
            key: prefix,
            label: prefix,
            value: record[mainKey] as string,
            annotation: false,
          });
          return mergeRelated(fields);
        }
      }
    }
    value.forEach((item, index) => {
      const childPrefix = `${prefix}[${index}]`;
      const child =
        item !== null && typeof item === "object"
          ? formatRelatedValue(item)
          : scalarFieldValue(item);
      fields.push({
        key: childPrefix,
        label: childPrefix,
        value: child,
        annotation: false,
      });
    });
    return mergeRelated(fields);
  }
  for (const [key, item] of Object.entries(value as UnknownRecord)) {
    // The top-level client identity (agent name + recorder version) is stamped
    // on every event by the source; a result's field inventory should stay on
    // the event, so only the root level drops it. A deeper payload that
    // genuinely records a version field keeps it.
    if (isPayloadEnvelopeKey(key) || (depth === 0 && isPayloadIdentityKey(key))) {
      continue;
    }
    // One checklist state reads once, no matter how many containers the
    // client copied it into: the first array keeps its rows, an identical
    // later one (the echoed input, an unchanged `oldTodos`) is dropped.
    if (Array.isArray(item) && isChecklist(item)) {
      const fingerprint = checklistSignature(item);
      if (seenChecklists.has(fingerprint)) {
        continue;
      }
      seenChecklists.add(fingerprint);
    }
    const path = prefix ? `${prefix}.${key}` : key;
    if (Array.isArray(item)) {
      fields.push(...collectPayloadFields(item, path, depth + 1, seen, seenChecklists));
    } else if (item !== null && typeof item === "object") {
      fields.push(...collectPayloadFields(item, path, depth + 1, seen, seenChecklists));
    } else {
      fields.push({
        key: path,
        label: key,
        value: scalarFieldValue(item),
        annotation: isAnnotation(key),
      });
    }
  }
  return mergeRelated(fields);
}

/** Render a scalar leaf, keeping empty/falsy values visible as real fields. */
function scalarFieldValue(value: unknown): string {
  if (value === null) {
    return "null";
  }
  if (value === undefined) {
    return "undefined";
  }
  if (typeof value === "string") {
    return value === "" ? '""' : value.trim();
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}

/**
 * Later duplicates (e.g. `transcript_path` after `transcriptPath`) win. A tool
 * also echoes its own inputs back in the result (`tool_input.description` and
 * `tool_response.task.description` both read as a bare `description` with the
 * same value), so rows that repeat the same label *and* value are collapsed
 * to one — the data is not printed twice. Only fields rooted in a tool's
 * input / result containers take part: two unrelated branches that happen to
 * share a label and value (`a.note`, `b.note`) keep their own rows and path,
 * as the field inventory promises. Group headers and array members carry
 * their own identity (a `level`) and are never merged.
 */
const ECHO_CONTAINERS = new Set([
  "toolinput", "toolresponse", "toolresult", "input", "output",
  "result", "captured", "arguments", "args",
]);
function inEchoContainer(key: string): boolean {
  return ECHO_CONTAINERS.has(normalized(key.split(".")[0] ?? ""));
}
function mergeRelated(fields: RelatedField[]): RelatedField[] {
  const byKey = new Map<string, RelatedField>();
  for (const field of fields) {
    byKey.set(normalized(field.key), field);
  }
  const byLabelValue = new Map<string, RelatedField>();
  const out: RelatedField[] = [];
  for (const field of byKey.values()) {
    if (!inEchoContainer(field.key) || /\[\d+\]/.test(field.key)) {
      out.push(field);
      continue;
    }
    const id = `${normalized(field.label)}\u0000${field.value}`;
    if (byLabelValue.has(id)) {
      continue;
    }
    byLabelValue.set(id, field);
    out.push(field);
  }
  return out;
}

/** Words that turn a command-shaped line into a sentence about a command. */
const PROSE_EVIDENCE =
  /\s(?:shows?|displays?|reports?|is|are|was|were|has|have|will|can|failed|succeeded|works?)\s/i;

/**
 * Conservative code-language inference for a captured text. Only strong
 * signals count — a wrong guess colours prose into noise, so everything here
 * requires a structural marker (a fence language the renderer has registered:
 * json / diff / xml / typescript / python / bash / yaml).
 */
export function inferCodeLanguage(text: string): string | null {
  const body = text.trim();
  if (!body || body.includes("\u0000")) {
    return null;
  }
  // Structural formats self-identify; everything else is a weak signal that
  // prose can trip ("git status shows changes" is a sentence), so a weak
  // candidate additionally requires code punctuation or a multi-line body.
  const structural = inferStructuralLanguage(body);
  if (structural) {
    return structural;
  }
  const candidate = inferKeywordLanguage(body);
  if (!candidate) {
    return null;
  }
  // A keyword is per-line evidence, so prose that merely starts with a
  // command name must still stay prose. A single-line shell command is code
  // when it carries a flag, a chain/pipe, a variable or a script task name —
  // none of which an ordinary sentence uses. Without this, a captured
  // `pnpm build` rendered as a paragraph with its URL auto-linked into prose.
  const shellEvidence =
    /\s--?[A-Za-z0-9]|&&|\s\|\s|\$[A-Za-z_{]|^[A-Za-z_][A-Za-z0-9_]*=|[A-Za-z0-9_]+:[A-Za-z0-9_-]+/.test(
      body,
    );
  // A bare command (`pnpm build`, `git status`, `npm run build`) is still code
  // even without flags, pipes or variables. It only counts when the line reads
  // as a command and not as a sentence about one — "git status shows changes"
  // must stay prose.
  const proseEvidence = PROSE_EVIDENCE.test(body);
  const shellCommand = candidate === "bash" && SHELL_VERB_RE.test(body) && !proseEvidence;
  const looksLikeCode =
    /[{};=<>[\]]/.test(body) ||
    body.includes("\n") ||
    (candidate === "bash" && shellEvidence) ||
    shellCommand;
  return looksLikeCode ? candidate : null;
}

function inferStructuralLanguage(body: string): string | null {
  // A shebang is unambiguous, even when the script body that follows has no
  // other code punctuation. Without it the whole script would render as prose
  // and `# comment` lines would turn into Markdown headings.
  if (/^#!.*\b(?:bash|zsh|sh)\b/.test(body)) {
    return "bash";
  }
  if (body.startsWith("{") || body.startsWith("[")) {
    try {
      JSON.parse(body);
      return "json";
    } catch {
      // Not JSON after all — keep looking.
    }
  }
  if (/^diff --git\b/m.test(body) || /^@@ -\d+(?:,\d+)? [+-]\d+/m.test(body)) {
    return "diff";
  }
  if (/^\s*<\?xml\b/i.test(body) || /^\s*<(?:!doctype|html|head|body|div|span|p|section|template|svg|table|ul|li)\b/i.test(body)) {
    return "xml";
  }
  // A stylesheet is code even when the capture carries no filename. Without
  // this, `body { color: red; }` has no keyword evidence and fell into the
  // unstyled prose branch — the Agent view showed raw CSS.
  if (
    /@(?:media|supports|keyframes|import|charset|font-face)\b/.test(body) ||
    /^\s*(?::root|[.#]?[\w-]+(?:\s*[,>+~]\s*[\w-]+)*|\*)\s*\{[^}]*:[^}]*\}/m.test(body)
  ) {
    return "css";
  }
  return null;
}

/**
 * Whether a body is *structured* as a shell command, as opposed to a source
 * file that merely contains a shell keyword on a line. Command chaining
 * (`&&` / `||`), a substitution (`$( …)` or backticks) or an env-assignment
 * prefix are unambiguous: a `node -e "…script…"` line is bash that quotes a
 * script, not a TypeScript document, so it must label bash. A real source
 * file that happens to hold `&&` inside one expression has none of these, so
 * it keeps its own language.
 */
function hasShellStructure(body: string, commandBody: string): boolean {
  if (/\$\(/.test(body)) {
    return true;
  }
  if (/\`/.test(body)) {
    return true;
  }
  if (/\s(?:&&|\|\|)\s/.test(body)) {
    return true;
  }
  // An env-assignment prefix was stripped for the keyword match: that itself
  // is shell structure (`FOO=1 cmd …`), so the original and the stripped body
  // differ.
  return commandBody !== body;
}

/** One shared list of the shell verbs a captured command opens with. */
const SHELL_VERB_RE =
  /^\s*(?:ls|cat|wc|head|tail|grep|find|sed|awk|chmod|chown|mkdir|touch|rm|cp|mv|ln|cd|echo|export|source|printf|pwd|which|kill|env|time|sleep|curl|wget|git|npm|pnpm|yarn|npx|node|python3?|pip3?|docker|make|brew|sudo|ssh|scp|tar|sort|uniq|cut|tr|xargs|tee|du|df)\s+\S/m;

function inferKeywordLanguage(body: string): string | null {
  // A command may be prefixed by env assignments (`ASTRO_PORT=4401 pnpm …`).
  // Strip them only for the match: the original body keeps the `=` that makes
  // the shell evidence unambiguous, and the related-data pane still shows the
  // assignment verbatim.
  const commandBody = body.replace(
    /^(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s]*)\s+)+/gm,
    "",
  );
  // A shell *command* claims the label before an embedded-language keyword, so
  // `cd … && node -e "…JS…"` reads bash (the script is quoted data) instead of
  // the TypeScript that one embedded `=> {` would otherwise trip. Only a
  // structured command takes this path; a bare keyword on a source line still
  // falls through to its own language below and to the caller's code gate.
  if (SHELL_VERB_RE.test(commandBody) && hasShellStructure(body, commandBody)) {
    return "bash";
  }
  // `export FOO=bar` is a shell assignment, not a TypeScript export statement;
  // without this guard the TS matcher claims it before the bash list is seen.
  const shellExport = /^\s*export\s+[A-Za-z_]\w*=[^\n]*$/m.test(body);
  if (
    !shellExport &&
    (/^\s*(?:import|export)\s[\w"'{*]/m.test(body) ||
      /^\s*(?:const|let|var|function|class|interface|type)\s+\w/m.test(body) ||
      /=>\s*\{/.test(body))
  ) {
    return "typescript";
  }
  if (
    /^\s*(?:def|class)\s+\w+\s*\(?\s*[:a-zA-Z]/m.test(body) ||
    /^\s*print\(/m.test(body) ||
    /^\s*from\s+[\w.]+\s+import\b/m.test(body)
  ) {
    return "python";
  }
  // An unstructured shell verb on a line is only a weak signal: it still goes
  // through the caller's code gate so `git status shows changes` stays prose.
  if (SHELL_VERB_RE.test(commandBody)) {
    return "bash";
  }
  return null;
}

/**
 * Wrap a text in a fenced code block, optionally with a language, so the
 * Markdown renderer highlights it. A `null` language still fences — the
 * renderer falls back to an escaped, monospace block — which is how the
 * generic view keeps multi-line values intact without markdown mangling.
 */
export function fenceCode(text: string, language?: string | null): string {
  const body = text.trimEnd();
  // A captured diff can contain a line that is itself a ``` fence (a diff of a
  // Markdown file). A three-backtick fence would be closed by that line and
  // the rest of the block would render as prose. Use a fence longer than any
  // backtick run in the body so no content line can close it.
  const longestRun =
    body.match(/`+/g)?.reduce((max, run) => Math.max(max, run.length), 0) ?? 0;
  const fence = "`".repeat(Math.max(3, longestRun + 1));
  return `${fence}${language ?? ""}\n${body}\n${fence}`;
}

const HEADING_LINE = /^\s{0,3}#{1,6}\s+\S/m;

/**
 * Whether a text carries Markdown block structure. Such a text is a
 * *document*, not an unnamed code string: the keyword matchers below are
 * per-line evidence, and one code-like line inside a document — an agent's
 * plan sketching `export type …` signatures, a command quoted in prose — must
 * not fence the whole reading surface into a monospace wall. `#` lines are
 * comments in shell and Python sources, so a heading only counts as Markdown
 * evidence for languages where it cannot be one.
 */
function hasMarkdownBlockStructure(text: string, allowHashHeading: boolean): boolean {
  return (
    (allowHashHeading && HEADING_LINE.test(text)) ||
    /\*\*[^*\n]+\*\*/.test(text) || // strong emphasis
    /\[(?!\d+\])[^\]\n]+\]\([^)\n]+\)/.test(text) || // link (not items[0](ctx))
    /^\s{0,3}\d+[.)]\s+\S/m.test(text) || // ordered list
    /^\s{0,3}[-*+]\s+\S/m.test(text) || // bullet list
    text.includes("```") || // the document already fences its own code
    /^\s{0,3}\|.+\|\s*$/m.test(text) // table row
  );
}

/**
 * Fence a content that is itself code so the Markdown renderer highlights it.
 * Plain Markdown and prose pass through unchanged — the renderer already
 * handles inline and fenced code, headings and lists. A text that is code in
 * an unnamed field (an `import` line, a diff, a shell command) is fenced with
 * its inferred language instead of being rendered as mangled prose.
 *
 * The fence is for content that is *predominantly* code: a structural format
 * (JSON / diff / XML) self-identifies and fences unconditionally, while a
 * keyword match is per-line evidence — a long document that carries Markdown
 * block structure renders as the document it is, its own fenced code still
 * highlighted inside, instead of one horizontally scrolling code block.
 */
export function contentToMarkdown(
  content: string,
  filePath?: string | null,
  forcedLanguage?: string | null,
  proseOnly = false,
): string {
  // Clean before *any* format decision: an ANSI prefix would otherwise hide
  // JSON / diff self-identification and drop the text into the unstyled branch.
  const cleaned = normalizeCapturedText(content).trim();
  const text = cleaned;
  if (!text) {
    return "";
  }
  if (looksLikeBinaryText(text)) {
    // Undecodable bytes get a plain code frame instead of raw Markdown: that
    // keeps them styled and prevents replacement characters from mangling a
    // heading or list. Nothing is truncated or rewritten.
    return fenceCode(text, null);
  }
  // Model-authored reasoning is a Markdown document that merely *quotes* a
  // line of code (a CSS selector, a command) inside its prose. Language
  // inference exists to catch a captured *result* that is code in an unnamed
  // field; applying it to the model's own thinking re-fences the whole reading
  // into one monospace wall (a `css` badge over a paragraph of reasoning).
  // `proseOnly` skips inference so the body renders as the document it is and
  // any code the model already fenced with ``` still highlights inside it.
  if (proseOnly) {
    return text;
  }
  // A Read result's numbered dump is a file, not a prose paragraph. The path
  // is the host's own language statement; fall back to the stripped source
  // when no path was captured. The renderer reads the same prefix pattern to
  // split the numbers back out into a gutter.
  const numbered = parseNumberedCode(text);
  // A Read result often names the file only in its header text, not in a
  // `file_path` field: use that spelling when the payload has no field.
  const dumpPath = numbered ? filePathFromNumberedDump(text) : null;
  const pathLanguage = languageFromFilePath(filePath ?? dumpPath);
  const language =
    forcedLanguage ??
    pathLanguage ??
    inferCodeLanguage(numbered ? numbered.lines.join("\n") : text);
  if (numbered) {
    return fenceCode(text.trimEnd(), language);
  }
  if (language) {
    // A captured source file is code even when its JSDoc `* ` lines look like
    // Markdown bullets: the file path is the host's own type statement, and a
    // prose-shaped comment must not turn a .ts file into a bullet list. When
    // no path was captured, keep the document-vs-code guard below.
    if (
      pathLanguage &&
      pathLanguage !== "markdown" &&
      pathLanguage !== "json"
    ) {
      return fenceCode(text.trimEnd(), language);
    }
    // CSS self-identifies like the other structural formats: a universal
    // selector would otherwise be eaten as a Markdown bullet (`* { … }`).
    const structural =
      language === "json" ||
      language === "diff" ||
      language === "xml" ||
      language === "css";
    // A source line with real code punctuation is code even when a JSDoc bullet
    // or a subscript like `items[0](ctx)` looks document-shaped. The prose
    // guard keeps a Markdown plan that merely sketches `export type …` intact.
    const codeWins =
      (language === "typescript" || language === "python") &&
      /[;=]/.test(text) &&
      !PROSE_EVIDENCE.test(text) &&
      // A Markdown heading is unambiguous document evidence, even when a
      // plan sketches a type declaration inside it.
      !/^\s{0,3}#{1,6}\s/m.test(text) &&
      // A JSDoc block's `* ` lines are document evidence even though the
      // declaration below it has code punctuation; without a captured path
      // there is no host statement that this is a source file.
      !(/^\s*\/\*\*/m.test(text) && /^\s*\*\s/m.test(text)) &&
      // A text that already fences its own code or diagram (```) is a
      // Markdown document, not an unnamed code field: an agent reply that
      // sketches one `const …;` line beside a table and a ```mermaid block
      // must keep that diagram renderable. Without this, the sketch's
      // punctuation fired codeWins and the whole document fenced into a
      // single language block, escaping the inner ``` fences so the mermaid
      // diagram never rendered. A genuine source file never carries ``` —
      // it is the one case that must still fence.
      !text.includes("```");
    // `#` heads a Markdown heading everywhere; in shell / Python it is a
    // comment, so there it must not count as document evidence.
    const allowHashHeading = language !== "bash" && language !== "python";
    if (
      structural ||
      codeWins ||
      !hasMarkdownBlockStructure(text, allowHashHeading)
    ) {
      return fenceCode(text, language);
    }
  }
  return text;
}

/**
 * Drop metadata fields from a JSON dump so the fallback shows the content
 * fields, not the envelope. A container that ends up empty after the strip is
 * omitted entirely.
 */
function stripMetaKeys(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): unknown {
  if (depth > 6) {
    return value;
  }
  if (value && typeof value === "object") {
    if (seen.has(value)) {
      return "[circular reference]";
    }
    seen.add(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripMetaKeys(item, depth + 1, seen));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      // The recorder's own identity stamp is never preview content: the agent
      // name and client version are shown once, in the dialog header.
      if (
        isPayloadMetaKey(key) ||
        isPayloadEnvelopeKey(key) ||
        (depth === 0 && isPayloadIdentityKey(key))
      ) {
        continue;
      }
      const stripped = stripMetaKeys(item, depth + 1, seen);
      if (
        stripped !== undefined &&
        !(typeof stripped === "object" && stripped !== null && !Array.isArray(stripped) && Object.keys(stripped).length === 0)
      ) {
        out[key] = stripped;
      }
    }
    return Object.keys(out).length ? out : undefined;
  }
  return value;
}

/**
 * The content pane's last resort: a payload whose split produced no prose
 * (arguments, contract envelopes, structured results) still has something to
 * say. Dump it as highlighted JSON — with metadata keys stripped, so the dump
 * carries the content fields and not the envelope — instead of an empty pane;
 * a reader switching rows must always see the row's own data change. A
 * `{ captured }` wrapper dumps only its captured half (the contract topology
 * metadata stays on the Raw tab). Returns "" only for a payload with nothing
 * left to show, so the caller's empty state stays truthful.
 */
export function fallbackPayloadMarkdown(payload: unknown): string {
  if (payload === null || payload === undefined) {
    return "";
  }
  if (typeof payload === "string") {
    return contentToMarkdown(payload);
  }
  if (typeof payload !== "object") {
    return contentToMarkdown(String(payload));
  }
  const record = payload as Record<string, unknown>;
  const inner =
    "captured" in record && record.captured !== null && record.captured !== undefined
      ? record.captured
      : payload;
  if (!Array.isArray(inner) && Object.keys(inner as object).length === 0) {
    return "";
  }
  const stripped = stripMetaKeys(inner);
  if (
    stripped === undefined ||
    (typeof stripped === "object" && stripped !== null && !Array.isArray(stripped) && Object.keys(stripped).length === 0)
  ) {
    return "";
  }
  let json: string;
  try {
    json = JSON.stringify(stripped, null, 2);
  } catch {
    // Constructed payloads can be cyclic or carry non-serializable values;
    // this is the last-resort pane, so it must degrade instead of throwing.
    json = "[unserializable value]";
  }
  return contentToMarkdown(json);
}

/** Related fields sorted so annotations lead, then timestamps / paths / ids. */
export function orderRelated(fields: readonly RelatedField[]): RelatedField[] {
  return [...fields].sort((a, b) => {
    const aTop = a.annotation ? 0 : 1;
    const bTop = b.annotation ? 0 : 1;
    return aTop - bTop;
  });
}
