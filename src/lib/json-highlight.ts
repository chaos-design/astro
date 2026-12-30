import hljs from "highlight.js/lib/core";
import json from "highlight.js/lib/languages/json";

/**
 * JSON-only highlighter for editable rule source. The markdown pipeline owns
 * its own grammar set; this module registers just JSON so the mapping editor
 * can colour half-written documents without pulling the full bundle in.
 * highlight.js emits only `<span class="hljs-*">` tokens — never inline styles
 * or event handlers — so the theme stays in styles.css.
 */
hljs.registerLanguage("json", json);

export function highlightJson(text: string): string {
  try {
    return hljs.highlight(text, { language: "json", ignoreIllegals: true }).value;
  } catch {
    // A half-typed document is normal while editing. Fall back to plain text
    // rather than letting the highlighter break the editor.
    return escapeHtml(text);
  }
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) =>
    ch === "&"
      ? "&amp;"
      : ch === "<"
        ? "&lt;"
        : ch === ">"
          ? "&gt;"
          : ch === '"'
            ? "&quot;"
            : "&#39;",
  );
}
