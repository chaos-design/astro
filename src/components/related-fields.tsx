import { Circle, CircleDot, Loader2, SignalHigh, SignalLow, SignalMedium } from "lucide-react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { memo, useState } from "react";

import { ZoomableImage } from "@/components/image-zoom";
import type { TodoItem } from "@/lib/todo-list";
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

/** A scalar-array value longer than this folds behind a 展开 control. */
const LIST_COLLAPSE_AT = 5;

/**
 * A scalar-array value shown one item per line. Such a value is often a long
 * captured blob (a `tool_response` file list, a multi-line match dump) that,
 * rendered in full, pushes the pane down and leaves a large empty band under
 * it. It therefore folds to its first few rows: the 展开 control reveals the
 * rest, which then grows to fit its content but scrolls past a capped height
 * instead of running off the pane. Short lists (at most the threshold) render
 * in full with no control, so the fold never hides a small value.
 */
function RelatedItemList({ items }: { items: readonly string[] }) {
  const collapsible = items.length > LIST_COLLAPSE_AT;
  const [expanded, setExpanded] = useState(false);
  const shown = expanded || !collapsible ? items : items.slice(0, LIST_COLLAPSE_AT);
  return (
    <>
      <ul className={cn(expanded && collapsible && "is-scrollable")}>
        {shown.map((item, index) => (
          <li key={index} title={item}>
            {item || "—"}
          </li>
        ))}
      </ul>
      {collapsible ? (
        <button
          aria-expanded={expanded}
          className="payload-surface__field-more"
          onClick={() => setExpanded((current) => !current)}
          title={expanded ? "收起列表" : `展开全部 ${items.length} 项`}
          type="button"
        >
          {expanded ? "收起" : `展开 ${items.length} 项`}
          {expanded ? (
            <ChevronUp aria-hidden="true" />
          ) : (
            <ChevronDown aria-hidden="true" />
          )}
        </button>
      ) : null}
    </>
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

/**
 * One related-data value. Long values fold behind their own control so a
 * single captured path or blob cannot force the whole pane to be expanded —
 * short timestamps and ids beside it stay readable either way. The fold is
 * local to this value; the caller's `resetToken` (the event / step id) scopes
 * the list key so a switch to another row never inherits an expanded field
 * that happens to share the same key.
 */
export function RelatedValue({ value }: { value: string }) {
  // Related fields are data: a captured `todos` JSON string stays a raw,
  // foldable field here. The checklist is the step's own default display,
  // not a second rendering inside the field inventory.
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
      {fields.map((field) => {
        // Array elements open with their own indexed row (`questions[0]`,
        // `options[1]`) and their members indent beneath it, so a repeated
        // bare key (`description`, `label`) still reads inside the element
        // it belongs to. Headers carry no value.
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
              indent > 0
                ? { marginInlineStart: `${indent * 12}px` }
                : undefined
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
      })}
    </dl>
  );
});
