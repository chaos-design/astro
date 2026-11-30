import assert from "node:assert/strict";
import test from "node:test";

import {
  filePathFromNumberedDump,
  parseNumberedCode,
} from "../src/lib/numbered-code.ts";

test("a Read dump with colon prefixes parses like the arrow spelling", () => {
  const dump = [
    "Read file /repo/src/pages/theme.css, lines 294-297",
    "294:   position: absolute;",
    "295:   top: 18px;",
    "296:   right: 0;",
    "297: }",
  ].join("\n");
  const parsed = parseNumberedCode(dump);
  assert.ok(parsed);
  assert.deepEqual(parsed.numbers.slice(1), ["294", "295", "296", "297"]);
  assert.equal(parsed.lines[1], "  position: absolute;");
  assert.equal(
    filePathFromNumberedDump(dump),
    "/repo/src/pages/theme.css",
  );
});

test("a short Read dump still parses despite its header line", () => {
  const dump = [
    "Read file /repo/src/pages/source.tsx, lines 45-50",
    "45:         ))}",
    "46:         <p>note</p>",
    "47:       </div>",
    "48:     ) : (",
    "49:       null",
    "50:   );",
  ].join("\n");
  assert.ok(parseNumberedCode(dump));
  assert.equal(
    filePathFromNumberedDump(dump),
    "/repo/src/pages/source.tsx",
  );
});

test("prose with one numbered line is still not a dump", () => {
  assert.equal(parseNumberedCode("1: step one\nsome prose\n2: note"), null);
  assert.equal(filePathFromNumberedDump("an ordinary message"), null);
});
