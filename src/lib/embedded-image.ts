/**
 * Captured image resources are often inlined as `data:image/<mime>;base64,…`
 * inside a tool response or a related field. They are the actual thing the
 * agent saw, but in a text preview they read as a wall of base64.
 *
 * There is a second, equally common shape: the recorder stores the body as a
 * **bare** `base64` field next to its `mimeType` (`{ type: "image",
 * base64: "/9j/4AAQ…", mimeType: "image/jpeg" }`). The body then carries no
 * `data:` prefix, so a prefix-only search misses it and the whole record is
 * fenced as JSON — tens of thousands of encoded characters on screen. Both
 * shapes are normalized here to one safe data URL.
 *
 * These helpers only read and rewrite *display* strings:
 *  - `findDataImages` returns the distinct, safe image sources in a string;
 *  - `replaceDataImages` swaps the raw blobs for a short placeholder.
 * Nothing writes back to a captured event, and the Code view keeps the raw
 * payload untouched.
 */

import { CAPTURED_IMAGE_MIME_TYPES } from "./captured-image.ts";

// No whitespace in the encoded body: a whitespace-inclusive class would keep
// consuming the words *after* an inline image in a JSON string.
export const DATA_IMAGE_PATTERN =
  /data:image\/([A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)/g;

/**
 * The whitelist lives with the captured-resource classifier (`captured-image.ts`)
 * so the same data URL is an image — or is not — on every surface: item blocks,
 * call fields, the Markdown sanitizer and this rewrite.
 */
function normalize(match: RegExpExecArray): string | null {
  const mime = match[1].toLowerCase();
  if (!CAPTURED_IMAGE_MIME_TYPES.has(mime)) {
    return null;
  }
  const encoded = match[2].replace(/\s/g, "");
  return encoded ? `data:image/${mime};base64,${encoded}` : null;
}

/** Distinct inline image sources found anywhere in a display string. */
export function findDataImages(text: string): string[] {
  if (typeof text !== "string" || !text.includes("data:image/")) {
    return [];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  DATA_IMAGE_PATTERN.lastIndex = 0;
  for (let match = DATA_IMAGE_PATTERN.exec(text); match; match = DATA_IMAGE_PATTERN.exec(text)) {
    const source = normalize(match);
    if (source && !seen.has(source)) {
      seen.add(source);
      out.push(source);
    }
  }
  return out;
}

/** Swap raw data-URL blobs for a short label so the surrounding text stays readable. */
export function replaceDataImages(
  text: string,
  placeholder = "[内嵌图片]",
): string {
  if (typeof text !== "string" || !text.includes("data:image/")) {
    return text;
  }
  DATA_IMAGE_PATTERN.lastIndex = 0;
  return text.replace(
    DATA_IMAGE_PATTERN,
    (match, mime: string, encoded: string) =>
      CAPTURED_IMAGE_MIME_TYPES.has(mime.toLowerCase()) && encoded.replace(/\s/g, "")
        ? placeholder
        : match,
  );
}

const BASE64_BODY = /^[A-Za-z0-9+/=\s]+$/;
const MIME_KEYS = ["mimeType", "mime_type", "mediaType", "media_type", "type"] as const;
const BODY_KEYS = ["base64", "data", "content"] as const;

function imageMime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^image\/([A-Za-z0-9.+-]+)/i.exec(value.trim());
  const mime = match?.[1]?.toLowerCase();
  return mime && CAPTURED_IMAGE_MIME_TYPES.has(mime) ? mime : null;
}

/**
 * Turn a recorder image record into the same safe data URL an inline data-URL
 * image uses. Accepts bare `base64` bodies paired with a separate MIME, as
 * well as an already-prefixed data URL found in a body field.
 */
function recordImageSource(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const mime = MIME_KEYS.map((key) => imageMime(record[key])).find(Boolean) ?? null;
  if (!mime) return null;
  for (const key of BODY_KEYS) {
    const candidate = record[key];
    if (typeof candidate !== "string" || !candidate.trim()) continue;
    const inline = DATA_IMAGE_PATTERN.exec(candidate.trim());
    if (inline) {
      const source = normalize(inline);
      if (source) return source;
      continue;
    }
    const body = candidate.replace(/\s/g, "");
    if (body && BASE64_BODY.test(body)) {
      return `data:image/${mime};base64,${body}`;
    }
  }
  return null;
}

/**
 * Image records nested anywhere in a payload or field value, in document
 * order and deduped. `searchScope` is the whole captured value, so a body in
 * `toolResponse.base64` is found even though the display string only holds a
 * JSON fence of that record.
 */
export function findRecordImages(searchScope: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const visited = new WeakSet<object>();
  const visit = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    if (visited.has(value)) return;
    visited.add(value);
    const source = recordImageSource(value);
    if (source && !seen.has(source)) {
      seen.add(source);
      out.push(source);
    }
    for (const child of Object.values(value as Record<string, unknown>)) {
      visit(child);
    }
    if (Array.isArray(value)) value.forEach(visit);
  };
  if (typeof searchScope === "string" && /^[\[{]/.test(searchScope.trim())) {
    // A text-only caller may hand the JSON fence itself as the scope.
    try {
      visit(JSON.parse(searchScope));
    } catch {
      return out;
    }
  } else {
    visit(searchScope);
  }
  return out;
}

/**
 * One display source, with any inline image resources rendered as images.
 * `searchScope` is where the data-URLs and recorder image records are looked
 * for (a payload object or the text itself); `display` is the Markdown / prose
 * string that gets rewritten — each blob is swapped for a short label and the
 * distinct sources are appended as Markdown image lines, so a reader sees the
 * picture instead of a wall of base64. A source with no inline image is
 * returned unchanged.
 */
export function markdownWithEmbeddedImages(
  display: string,
  searchScope: unknown = display,
): string {
  const embedded = findDataImages(
    typeof searchScope === "string"
      ? searchScope
      : JSON.stringify(searchScope ?? {}),
  );
  const recorded = findRecordImages(searchScope);
  const sources = [...embedded, ...recorded.filter((src) => !embedded.includes(src))];
  if (!sources.length) {
    return display;
  }
  let rewritten = replaceDataImages(display);
  // A bare body inside a fenced JSON record is not a data URL, so the prefix
  // rewrite above cannot see it. Drop each distinct encoded body directly.
  for (const source of sources) {
    const body = source.slice(source.indexOf("base64,") + "base64,".length);
    if (body) {
      rewritten = rewritten.split(body).join("[内嵌图片]");
    }
  }
  const images = sources
    .map((source, index) => `![内嵌图片 ${index + 1}](${source})`)
    .join("\n\n");
  return `${rewritten}\n\n${images}`;
}
