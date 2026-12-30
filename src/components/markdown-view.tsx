import { useMemo } from "react";
import { renderMarkdownPreview } from "../lib/markdown-preview";
import { useMarkdownImageZoom } from "./image-zoom";
import { useMermaidHtml } from "./mermaid-html";

/**
 * The one markdown renderer for captured question text and answers. An empty
 * or unrenderable source falls back to the captured text, never to a broken
 * half-rendered document.
 */
export function MarkdownView({
  source,
  fallback = "No content captured.",
}: {
  source: string;
  fallback?: string;
}) {
  const render = useMemo(() => renderMarkdownPreview(source), [source]);
  // The parser stays synchronous and sanitized; diagrams fill their
  // placeholders after mount without rewriting the surrounding markup.
  const renderedHtml = useMermaidHtml(render.html);
  // Same identity rule as the overlay's content pane: React rewrites the
  // markup when the `{ __html }` wrapper object differs, so the wrapper must
  // be memoized on the string — the surfaces this renders re-render on the
  // app's one-second tick, and an inline literal reset every horizontal
  // scroll inside their fenced code blocks on each tick.
  const html = useMemo(() => ({ __html: renderedHtml }), [renderedHtml]);
  // The sanitizer already limits images to classified data URLs and https;
  // click delegation here reuses those sources without a second parser.
  const zoom = useMarkdownImageZoom();
  if (!render.valid) {
    return <p className="prompt-content__text">{source || fallback}</p>;
  }
  return (
    <>
      <div
        className="markdown-preview"
        dangerouslySetInnerHTML={html}
        onClick={zoom.onClick}
      />
      {zoom.dialog}
    </>
  );
}
