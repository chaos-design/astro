/**
 * Captured image resources are inlined in two ways: as a `data:image/<mime>;base64,…`
 * URL, or as a **bare body** field next to its MIME (`{ type: "image",
 * base64: "/9j/4AAQ…", mimeType: "image/jpeg" }`). The latter has no prefix,
 * so a prefix-only search misses it and the record is fenced as JSON — tens of
 * thousands of encoded characters on screen. Both shapes are normalized here
 * to one safe data URL, regardless of which client wrote the field names.
 *
 * These helpers only read and rewrite *display* strings:
 *  - `findDataImages` returns the distinct, safe prefixed sources in a string;
 *  - `findRecordImages` returns the sources in a recorder record tree;
 *  - `replaceDataImages` swaps prefixed blobs for a short placeholder;
 *  - `markdownWithEmbeddedImages` rewrites a display string and appends images.
 * Nothing writes back to a captured event, and the Code view keeps the raw
 * payload untouched.
 *
 * Performance: one traversal of the captured value collects both shapes and
 * dedupes by source. In particular this never `JSON.stringify`s a multi-hundred
 * kilobyte payload just to find an image — the old prefix search did exactly
 * that on every Preview row.
 */

import { CAPTURED_IMAGE_MIME_TYPES } from "./captured-image.ts";

// No whitespace in the encoded body: a whitespace-inclusive class would keep
// consuming the words *after* an inline image in a JSON string.
export const DATA_IMAGE_PATTERN =
  /data:image\/([A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)/g;

const BASE64_BODY = /^[A-Za-z0-9+/=\s]+$/;
const MIME_KEYS = [
  "mimeType", "mime_type", "mediaType", "media_type",
  "imageMimeType", "image_mime_type", "mime", "type",
] as const;
const BODY_KEYS = [
  "base64", "data", "b64_json", "image", "imageData", "image_data",
  "blob", "content", "uri", "url", "src",
] as const;
function imageMime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^image\/([A-Za-z0-9.+-]+)/i.exec(value.trim());
  const mime = match?.[1]?.toLowerCase();
  return mime && CAPTURED_IMAGE_MIME_TYPES.has(mime) ? mime : null;
}

/** Infer the MIME from a bare body's leading bytes when no sibling names it. */
function mimeFromBody(body: string): string | null {
  if (body.startsWith("/9j/")) return "jpeg";
  if (body.startsWith("iVBORw0KGgo")) return "png";
  if (body.startsWith("R0lGOD")) return "gif";
  if (body.startsWith("UklGR")) return "webp";
  if (body.startsWith("PHN2Z")) return "svg+xml";
  return null;
}

function normalize(match: RegExpExecArray): string | null {
  const mime = match[1].toLowerCase();
  if (!CAPTURED_IMAGE_MIME_TYPES.has(mime)) return null;
  const encoded = match[2].replace(/\s/g, "");
  return encoded ? `data:image/${mime};base64,${encoded}` : null;
}

function dataImageSources(text: string, out: Found[]): void {
  if (typeof text !== "string" || !text.includes("data:image/")) return;
  DATA_IMAGE_PATTERN.lastIndex = 0;
  for (let match = DATA_IMAGE_PATTERN.exec(text); match; match = DATA_IMAGE_PATTERN.exec(text)) {
    const source = normalize(match);
    if (source) add(source, out);
  }
}

type Found = { source: string; body: string };

function add(source: string, out: Found[]): void {
  if (out.some((entry) => entry.source === source)) return;
  out.push({ source, body: source.slice(source.indexOf("base64,") + "base64,".length) });
}

function bodySource(body: string, mime: string): string {
  return `data:image/${mime};base64,${body}`;
}

/**
 * Accept a long bare body as an image only when a sibling MIME says so or the
 * leading bytes match a known image signature. `mimeFromBody` is a constant-
 * time check, so a 180k text body that is not an image is skipped before any
 * full-length regex scan — the traversal stays linear in the payload tree, not
 * in repeated scans of the largest string in it.
 */
function acceptBody(
  candidate: string,
  mimeHint: string | null,
  consumed: Set<string>,
  out: Found[],
): boolean {
  if (!candidate || consumed.has(candidate)) return false;
  const mime = mimeHint ?? mimeFromBody(candidate);
  if (!mime) return false;
  // Whitespace is legal in captured bodies but rare; only copy when present.
  const body = /\s/.test(candidate) ? candidate.replace(/\s/g, "") : candidate;
  if (!BASE64_BODY.test(body)) return false;
  add(bodySource(body, mime), out);
  consumed.add(candidate);
  return true;
}

/**
 * Turn one recorder record into a safe data URL. Accepts every MIME key and
 * body key the clients use; when MIME is absent or only says `type:"image"`,
 * the leading bytes decide. A long bare base64 string is accepted on its own
 * (a related field may hold just the body).
 */
function recordSources(value: unknown, out: Found[], consumed: Set<string>): void {
  if (typeof value === "string") {
    dataImageSources(value, out);
    acceptBody(value, null, consumed, out);
    return;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const record = value as Record<string, unknown>;
  const siblings = MIME_KEYS.map((key) => imageMime(record[key])).find(Boolean) ?? null;
  for (const key of BODY_KEYS) {
    const candidate = record[key];
    if (typeof candidate !== "string" || !candidate.trim()) continue;
    if (candidate.includes("data:image/")) {
      dataImageSources(candidate, out);
      continue;
    }
    acceptBody(candidate, siblings, consumed, out);
  }
}

/** Single traversal over a captured value: prefixed URLs and bare bodies, deduped. */
function collect(
  value: unknown,
  out: Found[],
  visited: WeakSet<object>,
  consumed: Set<string>,
  depth = 0,
): Found[] {
  if (depth > 24) return out;
  if (typeof value === "string") {
    // A body field was already handled with its sibling MIME; do not re-scan
    // the same 180k string as a bare child.
    if (!consumed.has(value)) recordSources(value, out, consumed);
    return out;
  }
  if (!value || typeof value !== "object" || visited.has(value)) return out;
  visited.add(value);
  recordSources(value, out, consumed);
  for (const child of Object.values(value as Record<string, unknown>)) {
    collect(child, out, visited, consumed, depth + 1);
  }
  return out;
}

function collectFrom(scope: unknown): Found[] {
  const consumed = new Set<string>();
  if (typeof scope === "string" && /^[\[{]/.test(scope.trim())) {
    // A text-only caller may hand the JSON fence itself as the scope.
    try {
      return collect(JSON.parse(scope), [], new WeakSet(), consumed);
    } catch {
      return [];
    }
  }
  return collect(scope, [], new WeakSet(), consumed);
}

/** Distinct inline image sources found anywhere in a display string. */
export function findDataImages(text: string): string[] {
  const out: Found[] = [];
  dataImageSources(text, out);
  return out.map((entry) => entry.source);
}

/** Swap raw data-URL blobs for a short label so the surrounding text stays readable. */
export function replaceDataImages(
  text: string,
  placeholder = "[内嵌图片]",
): string {
  if (typeof text !== "string" || !text.includes("data:image/")) return text;
  DATA_IMAGE_PATTERN.lastIndex = 0;
  return text.replace(
    DATA_IMAGE_PATTERN,
    (match, mime: string, encoded: string) =>
      CAPTURED_IMAGE_MIME_TYPES.has(mime.toLowerCase()) && encoded.replace(/\s/g, "")
        ? placeholder
        : match,
  );
}

/** Image sources in a recorder record tree, including bare-base64 bodies. */
export function findRecordImages(searchScope: unknown): string[] {
  return collectFrom(searchScope).map((entry) => entry.source);
}

/**
 * One display source, with any inline image resources rendered as images.
 * `searchScope` is where the images are looked for (a payload object or text);
 * `display` is the Markdown / prose string that gets rewritten — each blob is
 * swapped for a short label and the distinct sources appended as Markdown
 * image lines, so a reader sees the picture instead of a wall of base64.
 */
export function markdownWithEmbeddedImages(
  display: string,
  searchScope: unknown = display,
): string {
  const found = collectFrom(searchScope);
  if (!found.length) return display;
  let rewritten = replaceDataImages(display);
  // Bare bodies inside a fenced JSON record are not data URLs, so the prefix
  // rewrite cannot see them. Drop each distinct encoded body directly.
  for (const { body } of found) {
    if (body) rewritten = rewritten.split(body).join("[内嵌图片]");
  }
  const images = found
    .map((entry, index) => `![内嵌图片 ${index + 1}](${entry.source})`)
    .join("\n\n");
  return `${rewritten}\n\n${images}`;
}
