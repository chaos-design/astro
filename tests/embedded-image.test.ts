import assert from "node:assert/strict";
import test from "node:test";
import {
  findDataImages,
  findRecordImages,
  markdownWithEmbeddedImages,
  replaceDataImages,
} from "../src/lib/embedded-image.ts";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";

test("finds distinct inline images inside a captured JSON string", () => {
  const raw = JSON.stringify({
    type: "image_url",
    image_url: { url: PNG },
    duplicate: PNG,
  });
  assert.deepEqual(findDataImages(raw), [PNG]);
});

test("ignores non-image data URLs and disallowed image types", () => {
  assert.deepEqual(findDataImages("data:text/plain;base64,YQ=="), []);
  assert.deepEqual(findDataImages("data:image/tiff;base64,YQ=="), []);
});

test("replaces raw base64 with a short label without touching the rest", () => {
  const replaced = replaceDataImages(`prefix ${PNG} suffix`);
  assert.equal(replaced, "prefix [内嵌图片] suffix");
  assert.doesNotMatch(replaced, /base64/);
});

test("finds a recorder image record whose base64 is a bare field", () => {
  const body = "/9j/4AAQSkZJRgABAQAAAQABAAD";
  const record = {
    type: "image",
    base64: body,
    mimeType: "image/jpeg",
    compressionStrategy: "jpeg-quality",
  };
  assert.deepEqual(findRecordImages({ toolResponse: record }), [
    `data:image/jpeg;base64,${body}`,
  ]);
  assert.deepEqual(findDataImages(JSON.stringify(record)), []);
});

test("rewrites a fenced JSON image record into a label plus a real image", () => {
  const body = "/9j/4AAQSkZJRgABAQAAAQABAAD";
  const record = { type: "image", base64: body, mimeType: "image/jpeg" };
  const fence = `\`\`\`json\n${JSON.stringify(record, null, 2)}\n\`\`\``;
  const source = markdownWithEmbeddedImages(fence, { toolResponse: record });
  const [display, images] = source.split("![内嵌图片 1]");
  assert.ok(display && images, "expected a rewritten display plus an image line");
  assert.doesNotMatch(display, new RegExp(body));
  assert.match(display, /\[内嵌图片\]/);
  assert.match(source, /!\[内嵌图片 1\]\(data:image\/jpeg;base64,/);
});

test("ignores non-image records with a bare base64 field", () => {
  assert.deepEqual(findRecordImages({ mimeType: "text/plain", base64: "YQ==" }), []);
  assert.deepEqual(findRecordImages({ type: "image", base64: "", mimeType: "image/png" }), []);
});

test("finds a nested content[] image record with a bare data field", () => {
  const body = "/9j/4AAQSkZJRgABAQAAAQABAAD";
  const record = {
    toolResponse: {
      content: [{ type: "image", data: body, mimeType: "image/jpeg" }],
    },
  };
  assert.deepEqual(findRecordImages(record), [
    `data:image/jpeg;base64,${body}`,
  ]);
});

test("finds prefixed image URLs nested in a JSON string and in image_url.url", () => {
  const record = {
    type: "image_url",
    image_url: { url: PNG },
  };
  assert.deepEqual(findRecordImages(record), [PNG]);
  assert.deepEqual(findRecordImages(JSON.stringify(record)), [PNG]);
});

test("finds OpenCode uri+mime records and records with a mime key", () => {
  const uri = PNG;
  assert.deepEqual(
    findRecordImages({ type: "image", mime: "image/png", uri, name: "shot.png" }),
    [PNG],
  );
  const webp = "UklGRiQAAABXRUJQVlA4IBYAAAAwAQCdASoBAAE=";
  assert.deepEqual(
    findRecordImages({ type: "image", mime: "image/webp", data: webp }),
    [`data:image/webp;base64,${webp}`],
  );
});

test("infers a bare image body's MIME from its leading bytes", () => {
  assert.deepEqual(findRecordImages("YQ=="), []);
  const png = "iVBORw0KGgoAAAANSUhEUgAA" + "A".repeat(130);
  const jpeg = "/9j/4AAQSkZJRgABAQAAAQABAAD" + "A".repeat(130);
  assert.deepEqual(findRecordImages(png), [`data:image/png;base64,${png}`]);
  assert.deepEqual(findRecordImages(jpeg), [`data:image/jpeg;base64,${jpeg}`]);
});
