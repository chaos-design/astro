import {
  ChevronDown,
  ChevronUp,
  Circle,
  CircleDot,
  Loader2,
  SignalHigh,
  SignalLow,
  SignalMedium,
} from "lucide-react";
import { memo, useState } from "react";

import { ZoomableImage } from "@/components/image-zoom";
import { parseTodoList, type TodoItem } from "@/lib/todo-list";
import { cn } from "@/lib/utils";
import {
  isFoldableRelatedValue,
  RELATED_VALUE_MAX_CHARS,
  type RelatedField,
} from "@/lib/payload-preview";
import {
  findDataImages,
  findRecordImages,
  replaceDataImages,
} from "@/lib/embedded-image";

/** How many rows stay visible when a flattened array is folded. */
const LIST_COLLAPSE_AT = 5;
/** Guard against parsing a huge captured blob as a JSON array. */
const MAX_ARRAY_PARSE_CHARS = 200_000;

function formatArrayItem(item: unknown): string {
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
    return JSON.stringify(item);
  }
  if (typeof item === "object") {
    const pairs = Object.entries(item as Record<string, unknown>)
      .filter(([, value]) => value !== null && value !== undefined)
      .map(([key, value]) => {
        const text =
          value !== null && typeof value === "object"
            ? JSON.stringify(value)
            : String(value);
        return `${key}: ${text}`;
      });
    return pairs.join(" · ") || "{}";
  }
  return String(item);
}

/**
 * A captured array stored as a JSON string (e.g. a `todos` tool result) is
 * flattened to one readable row per element instead of one opaque JSON blob.
 * Returns `null` for anything that is not a non-empty JSON array.
 */
function parseRelatedArray(value: string): string[] | null {
  const text = value.trim();
  if (
    text.length > MAX_ARRAY_PARSE_CHARS ||
    !text.startsWith("[") ||
    !text.endsWith("]")
  ) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed) || !parsed.length) {
      return null;
    }
    return parsed.map(formatArrayItem);
  } catch {
    return null;
  }
}

/** Shared fold control for array rows and checklist blocks. */
function FoldButton({
  expanded,
  total,
  onToggle,
}: {
  expanded: boolean;
  total: number;
  onToggle: () => void;
}) {
  return (
    <button
      aria-expanded={expanded}
      className="payload-surface__field-more"
      onClick={onToggle}
      title={expanded ? "折叠数组" : `展开全部 ${total} 项`}
      type="button"
    >
      {expanded ? "收起" : `展开 ${total} 项`}
      {expanded ? (
        <ChevronUp aria-hidden="true" />
      ) : (
        <ChevronDown aria-hidden="true" />
      )}
    </button>
  );
}

/**
 * An array value shown one item per line, expanded by default so its shape is
 * immediately readable. Long lists still fold behind 收起 / 展开, and an
 * expanded long list scrolls inside a capped height instead of running off the
 * pane. Short lists render every row with no control.
 */
function RelatedItemList({
  items,
  className,
}: {
  items: readonly string[];
  className?: string;
}) {
  const collapsible = items.length > 1;
  const [expanded, setExpanded] = useState(true);
  const shown =
    expanded || !collapsible ? items : items.slice(0, LIST_COLLAPSE_AT);
  return (
    <div className={cn("payload-surface__array", className)}>
      <ul
        className={cn(
          "payload-surface__array-items",
          expanded && items.length > LIST_COLLAPSE_AT && "is-scrollable",
        )}
      >
        {shown.map((item, index) => (
          <li key={index} title={item}>
            {item || "—"}
          </li>
        ))}
      </ul>
      {collapsible ? (
        <FoldButton
          expanded={expanded}
          total={items.length}
          onToggle={() => setExpanded((current) => !current)}
        />
      ) : null}
    </div>
  );
}

/** Status glyph + tone: pending is empty, in-progress is partial, done is filled. */
const TODO_STATUS_ICON = {
  pending: Circle,
  in_progress: Loader2,
  completed: CircleDot,
} as const;

const TODO_STATUS_LABEL = {
  pending: "待办",
  in_progress: "进行中",
  completed: "已完成",
} as const;

const TODO_PRIORITY_ICON = {
  high: SignalHigh,
  medium: SignalMedium,
  low: SignalLow,
  none: null,
} as const;

const TODO_PRIORITY_LABEL = {
  high: "高优先级",
  medium: "中优先级",
  low: "低优先级",
  none: "",
} as const;

/**
 * A captured `todos` checklist. Status and priority are separate visual
 * channels — the icon/tone says where the item stands, the badge says how
 * urgent it is — so neither meaning is lost on the reader.
 */
export function TodoChecklist({ items }: { items: readonly TodoItem[] }) {
  return (
    <ul className="todo-checklist">
      {items.map((item, index) => {
        const StatusIcon = TODO_STATUS_ICON[item.status];
        const PriorityIcon = TODO_PRIORITY_ICON[item.priority];
        return (
          <li
            className={cn(
              "todo-checklist__item",
              `is-${item.status}`,
              `is-${item.priority}`,
            )}
            key={`${index}-${item.content}`}
          >
            <StatusIcon
              aria-hidden="true"
              className={cn(
                "todo-checklist__status",
                item.status === "in_progress" && "is-loading",
              )}
            />
            <span className="todo-checklist__content">{item.content}</span>
            <span className="todo-checklist__badges">
              {PriorityIcon ? (
                <span
                  className="todo-checklist__priority"
                  title={TODO_PRIORITY_LABEL[item.priority]}
                >
                  <PriorityIcon aria-hidden="true" />
                  {TODO_PRIORITY_LABEL[item.priority]}
                </span>
              ) : (
                <span className="todo-checklist__priority is-empty" aria-hidden="true" />
              )}
              <span className="todo-checklist__state">
                {TODO_STATUS_LABEL[item.status]}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** A todo list flattened to checklist rows, expanded by default and foldable. */
function RelatedTodoChecklist({ items }: { items: readonly TodoItem[] }) {
  const collapsible = items.length > 1;
  const [expanded, setExpanded] = useState(true);
  const shown = expanded || !collapsible ? items : items.slice(0, LIST_COLLAPSE_AT);
  return (
    <div className="payload-surface__array">
      <TodoChecklist items={shown} />
      {collapsible ? (
        <FoldButton
          expanded={expanded}
          total={items.length}
          onToggle={() => setExpanded((current) => !current)}
        />
      ) : null}
    </div>
  );
}

/**
 * One related-data value. Arrays are flattened to one row per element with a
 * fold control; long scalar strings fold behind their own control so a single
 * captured path cannot hide the short timestamps beside it. The fold is local
 * to this value; the caller's `resetToken` (the event / step id) scopes the
 * list key so a switch to another row never inherits an expanded field that
 * happens to share the same key.
 */
export function RelatedValue({ value }: { value: string }) {
  const todos = parseTodoList(value);
  if (todos) {
    return <RelatedTodoChecklist items={todos} />;
  }
  const arrayItems = parseRelatedArray(value);
  if (arrayItems) {
    return <RelatedItemList items={arrayItems} />;
  }
  const foldable = isFoldableRelatedValue(value);
  const [expanded, setExpanded] = useState(false);
  // A base64 image is resource content, not text: show the image itself and
  // keep the surrounding JSON readable instead of printing thousands of
  // characters of encoded data.
  const images = findDataImages(value);
  // A recorder image record keeps `base64` as a bare field beside `mimeType`,
  // with no `data:` prefix for the first search to see.
  const recorded = findRecordImages(value);
  const allImages = [
    ...images,
    ...recorded.filter((src) => !images.includes(src)),
  ];
  if (allImages.length) {
    return (
      <span className="payload-surface__field-images">
        {allImages.map((src, index) => (
          <ZoomableImage
            alt={`内嵌图片 ${index + 1}`}
            className="payload-surface__field-image"
            key={src}
            loading="lazy"
            src={src}
          />
        ))}
        <span className="payload-surface__field-image-note">
          {allImages.length} 张内嵌图片
        </span>
        <button
          aria-expanded={expanded}
          className="payload-surface__field-more"
          onClick={() => setExpanded((current) => !current)}
          title={expanded ? "收起原始字段" : "查看原始字段"}
          type="button"
        >
          {expanded ? "收起" : "原文"}
          {expanded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
        </button>
        {expanded ? replaceDataImages(value) : null}
      </span>
    );
  }
  if (!foldable) {
    return <>{value}</>;
  }
  return (
    <>
      <span
        className={cn(
          "payload-surface__field-text",
          !expanded && "is-folded",
        )}
      >
        {expanded ? value : `${value.slice(0, RELATED_VALUE_MAX_CHARS)}…`}
      </span>
      <button
        aria-expanded={expanded}
        className="payload-surface__field-more"
        onClick={() => setExpanded((current) => !current)}
        title={expanded ? "收起该值" : "展开该值全文"}
        type="button"
      >
        {expanded ? "收起" : "展开"}
        {expanded ? (
          <ChevronUp aria-hidden="true" />
        ) : (
          <ChevronDown aria-hidden="true" />
        )}
      </button>
    </>
  );
}

/** Render one captured field row (shared by flat fields and array groups). */
function RelatedFieldRow({
  field,
  resetToken,
}: {
  field: RelatedField;
  resetToken: string;
}) {
  // Array elements open with their own indexed row (`questions[0]`,
  // `options[1]`) and their members indent beneath it, so a repeated bare key
  // (`description`, `label`) still reads inside the element it belongs to.
  // Headers carry no value.
  const indent = field.groupHeader
    ? field.level ?? 0
    : field.level === undefined
      ? 0
      : field.level + 1;
  return (
    <div
      className={cn(
        "payload-surface__field",
        field.groupHeader && "payload-surface__field--group",
        field.annotation && "is-annotation",
      )}
      key={`${resetToken}\u0000${field.key}`}
      style={
        indent > 0 ? { marginInlineStart: `${indent * 12}px` } : undefined
      }
    >
      <dt title={field.key}>
        {field.groupHeader ? (
          <span className="payload-surface__field--group-index">
            {field.label}
          </span>
        ) : (
          field.label
        )}
      </dt>
      {field.groupHeader ? null : field.items ? (
        <dd className="payload-surface__field-list">
          <RelatedItemList items={field.items} />
        </dd>
      ) : (
        <dd>
          <RelatedValue value={field.value} />
        </dd>
      )}
    </div>
  );
}

/** An indexed object array flattened into rows, foldable as one unit. */
function RelatedArrayGroup({
  label,
  count,
  fields,
  resetToken,
}: {
  label: string;
  count: number;
  fields: readonly RelatedField[];
  resetToken: string;
}) {
  const [expanded, setExpanded] = useState(true);
  return (
    <div className="payload-surface__array-group">
      <button
        aria-expanded={expanded}
        className="payload-surface__array-group-toggle"
        onClick={() => setExpanded((current) => !current)}
        title={expanded ? "折叠数组" : `展开全部 ${count} 项`}
        type="button"
      >
        <span>{label}</span>
        <span className="payload-surface__array-group-count">{count} 项</span>
        {expanded ? (
          <ChevronUp aria-hidden="true" />
        ) : (
          <ChevronDown aria-hidden="true" />
        )}
      </button>
      {expanded ? (
        <div className="payload-surface__array-group-body">
          {fields.map((field) => (
            <RelatedFieldRow
              field={field}
              key={`${resetToken}\u0000${field.key}`}
              resetToken={resetToken}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

type RelatedUnit =
  | { kind: "field"; field: RelatedField }
  | { kind: "group"; label: string; count: number; fields: RelatedField[] };

/** Group consecutive `[0]`, `[1]` ... rows under one collapsible array header. */
function groupRelatedFields(fields: readonly RelatedField[]): RelatedUnit[] {
  const units: RelatedUnit[] = [];
  for (let i = 0; i < fields.length; i += 1) {
    const field = fields[i];
    if (!field.groupHeader) {
      units.push({ kind: "field", field });
      continue;
    }
    const root = field.key.replace(/\[\d+\].*$/, "");
    const prefix = `${root}[`;
    const group: RelatedField[] = [field];
    let count = 1;
    let j = i + 1;
    while (j < fields.length && fields[j].key.startsWith(prefix)) {
      if (fields[j].groupHeader) {
        count += 1;
      }
      group.push(fields[j]);
      j += 1;
    }
    units.push({
      kind: "group",
      label: root.split(".").pop() || root,
      count,
      fields: group,
    });
    i = j - 1;
  }
  return units;
}

/**
 * The complete captured-field inventory, shared by the overlay's Preview pane
 * and every Agent view step. `orderRelated` stays the one ordering source.
 */
export const RelatedFields = memo(function RelatedFields({
  fields,
  resetToken = "",
}: {
  fields: readonly RelatedField[];
  /** Stable identity of the row being shown; changes reset per-value folds. */
  resetToken?: string;
}) {
  if (!fields.length) {
    return <p className="payload-surface__empty">没有关联数据。</p>;
  }
  return (
    <dl className="payload-surface__fields">
      {groupRelatedFields(fields).map((unit, index) =>
        unit.kind === "group" ? (
          <RelatedArrayGroup
            count={unit.count}
            fields={unit.fields}
            key={`${resetToken}\u0000group-${unit.label}-${index}`}
            label={unit.label}
            resetToken={resetToken}
          />
        ) : (
          <RelatedFieldRow
            field={unit.field}
            key={`${resetToken}\u0000${unit.field.key}`}
            resetToken={resetToken}
          />
        ),
      )}
    </dl>
  );
});
