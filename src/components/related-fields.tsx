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
import { highlightJson } from "@/lib/json-highlight";
import type { TodoItem } from "@/lib/todo-list";
import { cn } from "@/lib/utils";
import {
  formatRelatedValue,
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

/**
 * A captured array stored as a JSON string (`toolResultPreview`, a text-only
 * `todos` result) is flattened to the same one-row-per-element key/value shape
 * as a real array. A value that is not a non-empty JSON array stays a scalar.
 */
function parseRelatedArray(key: string, value: string): RelatedField[] | null {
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
    return parsed.map((item, index) => {
      const childKey = `${key}[${index}]`;
      return {
        key: childKey,
        label: childKey,
        value: formatRelatedValue(item),
        annotation: false,
      };
    });
  } catch {
    return null;
  }
}

/** Expand stringified JSON arrays in the same flat row layout as real arrays. */
function expandRelatedFields(fields: readonly RelatedField[]): RelatedField[] {
  return fields.flatMap((field) =>
    parseRelatedArray(field.key, field.value) ?? [field],
  );
}

/** Shared fold control for array rows. */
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
 * urgent it is — so neither meaning is lost on the reader. Used by the Agent
 * step's default TodoWrite display, the Preview content pane, and the floating
 * todos panel; the related-fields inventory itself always shows raw data rows.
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

/**
 * One related-data value. Long scalar strings fold behind their own control
 * so a single captured path cannot hide the short timestamps beside it. The
 * fold is local to this value; the caller's `resetToken` (the event / step id)
 * scopes the list key so a switch to another row never inherits an expanded
 * field that happens to share the same key.
 */
export function RelatedValue({ value }: { value: string }) {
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
  const multiline = value.includes("\n");
  // A record array element is JSON data: render it as the same bordered,
  // syntax-coloured code block the Markdown preview uses for fenced JSON,
  // instead of plain monospace text. Other multi-line values keep the
  // wrapped plain-text treatment.
  const jsonBlock =
    multiline && value.startsWith("{") && value.endsWith("}");
  if (jsonBlock) {
    const foldable = isFoldableRelatedValue(value);
    const shown =
      foldable && !expanded
        ? `${value.slice(0, RELATED_VALUE_MAX_CHARS)}…`
        : value;
    return (
      <div className="payload-surface__value-block">
        <pre className="payload-surface__array-code">
          <code dangerouslySetInnerHTML={{ __html: highlightJson(shown) }} />
        </pre>
        {foldable ? (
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
        ) : null}
      </div>
    );
  }
  if (!isFoldableRelatedValue(value)) {
    return multiline ? (
      <span className="payload-surface__field-text is-multiline">{value}</span>
    ) : (
      <>{value}</>
    );
  }
  return (
    <>
      <span
        className={cn(
          "payload-surface__field-text",
          value.includes("\n") && "is-multiline",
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

/** Render one captured field row (one plain key/value line). */
function RelatedFieldRow({
  field,
  resetToken,
}: {
  field: RelatedField;
  resetToken: string;
}) {
  return (
    <div
      className={cn(
        "payload-surface__field",
        field.annotation && "is-annotation",
      )}
      key={`${resetToken}\u0000${field.key}`}
    >
      <dt title={field.key}>{field.label}</dt>
      <dd>
        <RelatedValue value={field.value} />
      </dd>
    </div>
  );
}

/** The array element's index from its `[n]` path suffix. */
function arrayIndex(key: string): string {
  const match = /\[(\d+)\]$/.exec(key);
  return match ? match[1] : "0";
}

/**
 * Consecutive flat rows belonging to one array, rendered as ONE field row:
 * the field name once on the left (`todos`, no container prefix and no
 * `[n]` suffix), every element as an indexed line on the right (`[0] …`,
 * `[1] …`), foldable as one unit.
 */
function RelatedArrayRows({
  rows,
  resetToken,
}: {
  rows: readonly RelatedField[];
  resetToken: string;
}) {
  // Only a list longer than the collapsed preview has something to fold;
  // showing a 收起 control when `slice(0, LIST_COLLAPSE_AT)` hides nothing
  // made a 5-item array claim it could expand or collapse.
  const collapsible = rows.length > LIST_COLLAPSE_AT;
  const [expanded, setExpanded] = useState(true);
  const shown =
    expanded || !collapsible ? rows : rows.slice(0, LIST_COLLAPSE_AT);
  const root = arrayRoot(rows[0]?.key ?? "") ?? rows[0]?.key ?? "";
  const label = root.slice(root.lastIndexOf(".") + 1);
  return (
    <div className="payload-surface__field payload-surface__field--array">
      <dt title={root}>{label}</dt>
      <dd>
        <div
          className={cn(
            "payload-surface__array-rows",
            expanded && rows.length > LIST_COLLAPSE_AT && "is-scrollable",
          )}
        >
          {shown.map((field) => (
            <div
              className={cn(
                "payload-surface__array-line",
                field.value.startsWith("{\n") && "has-code-block",
              )}
              key={`${resetToken}\u0000${field.key}`}
            >
              <span className="payload-surface__array-index">
                [{arrayIndex(field.key)}]
              </span>
              <RelatedValue value={field.value} />
            </div>
          ))}
        </div>
        {collapsible ? (
          <FoldButton
            expanded={expanded}
            total={rows.length}
            onToggle={() => setExpanded((current) => !current)}
          />
        ) : null}
      </dd>
    </div>
  );
}

type RelatedUnit =
  | { kind: "field"; field: RelatedField }
  | { kind: "array"; rows: RelatedField[] };

/** The array root (`todos[0]` → `todos`) for consecutive indexed rows. */
function arrayRoot(key: string): string | null {
  const match = /^(.*)\[\d+\]/.exec(key);
  return match ? match[1] : null;
}

/** Group consecutive `[0]`, `[1]` ... rows under one foldable array unit. */
function groupRelatedFields(fields: readonly RelatedField[]): RelatedUnit[] {
  const units: RelatedUnit[] = [];
  for (let i = 0; i < fields.length; i += 1) {
    const field = fields[i];
    const root = arrayRoot(field.key);
    if (!root) {
      units.push({ kind: "field", field });
      continue;
    }
    const rows: RelatedField[] = [field];
    let j = i + 1;
    while (j < fields.length && arrayRoot(fields[j].key) === root) {
      rows.push(fields[j]);
      j += 1;
    }
    units.push({ kind: "array", rows });
    i = j - 1;
  }
  return units;
}

/**
 * The complete captured-field inventory, shared by the overlay's Preview pane
 * and every Agent view step. `orderRelated` stays the one ordering source.
 * Arrays (including `todos` / `oldTodos`) flatten to plain key/value rows like
 * any other field — no checklist or data-structure rendering here.
 */
export const RelatedFields = memo(function RelatedFields({
  fields,
  resetToken = "",
}: {
  fields: readonly RelatedField[];
  /** Stable identity of the row being shown; changes reset per-value folds. */
  resetToken?: string;
}) {
  const flat = expandRelatedFields(fields);
  if (!flat.length) {
    return <p className="payload-surface__empty">没有关联数据。</p>;
  }
  return (
    <dl className="payload-surface__fields">
      {groupRelatedFields(flat).map((unit, index) =>
        unit.kind === "array" ? (
          <RelatedArrayRows
            key={`${resetToken}\u0000array-${index}`}
            resetToken={resetToken}
            rows={unit.rows}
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
