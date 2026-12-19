import { memo, useEffect, useMemo, useRef } from "react";
import { highlightJson } from "@/lib/json-highlight";
import { cn } from "@/lib/utils";

/**
 * Editable JSON with a code-editor feel: a highlighted mirror behind a
 * transparent textarea plus a line-number gutter. The textarea remains the
 * single source of truth — the mirror is rendered from the same value, so
 * there is no second document to keep in sync. Scroll and selection stay on
 * the textarea; the mirror only paints tokens.
 */
export const JsonCodeEditor = memo(function JsonCodeEditor({
  value,
  onChange,
  ariaLabel,
  className,
  small = false,
}: {
  value: string;
  onChange: (next: string) => void;
  ariaLabel: string;
  className?: string;
  small?: boolean;
}) {
  const mirrorRef = useRef<HTMLPreElement | null>(null);
  const lines = useMemo(() => value.split("\n"), [value]);
  const html = useMemo(() => highlightJson(value), [value]);

  const syncScroll = () => {
    const textarea = document.activeElement as HTMLTextAreaElement | null;
    if (!textarea || textarea.tagName !== "TEXTAREA" || !mirrorRef.current) return;
    mirrorRef.current.scrollTop = textarea.scrollTop;
    mirrorRef.current.scrollLeft = textarea.scrollLeft;
  };

  useEffect(() => {
    // Re-sync after a value change (e.g. JSON reformat) so the mirror never
    // drifts from the caret's line.
    if (mirrorRef.current && document.activeElement?.tagName === "TEXTAREA") {
      const textarea = document.activeElement as HTMLTextAreaElement;
      mirrorRef.current.scrollTop = textarea.scrollTop;
    }
  }, [value]);

  return (
    <div
      className={cn("json-code-editor", small && "json-code-editor--small", className)}
    >
      <div className="json-code-editor__gutter" aria-hidden="true">
        {lines.map((_, index) => (
          <span key={index}>{index + 1}</span>
        ))}
      </div>
      <div className="json-code-editor__field">
        <pre
          ref={mirrorRef}
          className="json-code-editor__mirror"
          aria-hidden="true"
        >
          <code dangerouslySetInnerHTML={{ __html: html }} />
        </pre>
        <textarea
          className="json-code-editor__input"
          aria-label={ariaLabel}
          spellCheck={false}
          value={value}
          onScroll={syncScroll}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      </div>
    </div>
  );
});

/** Read-only sibling for built-in tables and preview results. */
export const JsonCodeBlock = memo(function JsonCodeBlock({
  value,
  className,
}: {
  value: unknown;
  className?: string;
}) {
  const text = useMemo(() => JSON.stringify(value, null, 2), [value]);
  const html = useMemo(() => highlightJson(text), [text]);
  const lines = useMemo(() => text.split("\n"), [text]);

  return (
    <div className={cn("json-code-editor json-code-editor--block", className)}>
      <div className="json-code-editor__gutter" aria-hidden="true">
        {lines.map((_, index) => (
          <span key={index}>{index + 1}</span>
        ))}
      </div>
      <pre className="json-code-editor__mirror">
        <code dangerouslySetInnerHTML={{ __html: html }} />
      </pre>
    </div>
  );
});
