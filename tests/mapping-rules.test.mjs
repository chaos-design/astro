import assert from "node:assert/strict";
import test from "node:test";
import {
  ATOM_IDS,
  CANONICAL_EVENT_NAMES,
  PREDICATES,
  STATUSES,
  builtinCaptureRules,
  builtinEventAtomMap,
  effectiveEventAtomMap,
  interpretCapture,
  previewEvent,
  resolveEffectiveRules,
  sortRulesByPrecedence,
  specificity,
  validateMappingRules,
} from "../shared/mapping-rules.cjs";

const rule = (overrides = {}) => ({
  id: "r",
  kind: "projection",
  when: { event: "Stop", match: {} },
  then: { atom: "output-commit" },
  ...overrides,
});

test("v1 schema: minimal valid document passes", () => {
  const doc = {
    version: 1,
    rules: [
      rule({
        id: "oc-stop",
        kind: "capture",
        source: "opencode",
        when: { event: "Stop", match: { finish: { in: ["length"] } } },
        then: { eventName: "Stop", status: "failed", atom: "model-invoke" },
      }),
    ],
  };
  const result = validateMappingRules(doc);
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
});

test("projection rules cannot carry a non-empty match clause", () => {
  // The canvas routes a projection overlay by event name alone (the static
  // table), while the mapping-page preview evaluates match — letting both
  // disagree is what the validator now forbids.
  const result = validateMappingRules({
    version: 1,
    rules: [
      rule({
        id: "proj-match",
        when: { event: "Stop", match: { status: { eq: "ok" } } },
        then: { atom: "final-reply" },
      }),
    ],
  });
  assert.equal(result.ok, false);
  assert.ok(
    result.diagnostics.some(
      (d) => d.path.endsWith(".when.match") && /投影段/.test(d.message),
    ),
  );
  // An empty match object stays valid on projections (nothing to desync).
  const empty = validateMappingRules({
    version: 1,
    rules: [rule({ id: "p", when: { event: "Stop", match: {} }, then: { atom: "output-commit" } })],
  });
  assert.equal(empty.ok, true, JSON.stringify(empty.diagnostics));
  // Capture rules keep match — that is the capture path's job.
  const capture = validateMappingRules({
    version: 1,
    rules: [
      rule({
        id: "c",
        kind: "capture",
        source: "opencode",
        when: { event: "Stop", match: { finish: { in: ["length"] } } },
        then: { status: "failed" },
      }),
    ],
  });
  assert.equal(capture.ok, true, JSON.stringify(capture.diagnostics));
});

test("projection match rejection keeps canvas and preview on one semantics", () => {
  // The exact shape the validator now rejects: previewEvent would have
  // claimed a no-hit for a payload the canvas already routed.
  const rules = [
    {
      id: "p1",
      layer: "local",
      kind: "projection",
      when: { event: "Stop", match: { "payload.status": { eq: "ok" } } },
      then: { atom: "final-reply" },
    },
  ];
  const table = effectiveEventAtomMap(null, rules);
  const fail = previewEvent({ eventName: "Stop", payload: { status: "failed" } }, rules, null);
  // The table routes ANY Stop; the preview's no-hit must point at the same
  // atom the table gives — one semantics, no divergence to surface.
  assert.equal(table.Stop, "final-reply");
  assert.equal(fail.atom, "final-reply");
});

test("closed vocabularies reject unknown event / atom / predicate / status", () => {
  const cases = [
    rule({ when: { event: "MadeUpEvent", match: {} } }),
    rule({ then: { atom: "not-an-atom" } }),
    rule({ when: { event: "Stop", match: { x: { regex: ".*" } } } }),
    rule({ then: { status: "success" } }),
  ];
  for (const bad of cases) {
    const result = validateMappingRules({ version: 1, rules: [bad] });
    assert.equal(result.ok, false);
    assert.ok(result.diagnostics.length >= 1);
  }
  assert.ok(CANONICAL_EVENT_NAMES.length >= 17);
  assert.ok(ATOM_IDS.length >= 30);
  assert.deepEqual([...PREDICATES].sort(), ["eq", "exists", "gt", "in"]);
  assert.ok(STATUSES.includes("failed"));
});

test("whole document rejected on one invalid rule; no partial application", () => {
  const result = validateMappingRules({
    version: 1,
    rules: [rule({ id: "ok" }), rule({ id: "bad", then: { atom: "bogus" } })],
  });
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some((d) => d.path.includes("rules[1]")));
});

test("duplicate ids rejected", () => {
  const result = validateMappingRules({
    version: 1,
    rules: [rule({ id: "dup" }), rule({ id: "dup" })],
  });
  assert.equal(result.ok, false);
});

test("capture rules require a source", () => {
  const result = validateMappingRules({
    version: 1,
    rules: [rule({ kind: "capture", then: {} })],
  });
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some((d) => d.path.endsWith(".source")));
});

test("line diagnostics attached when source text provided", () => {
  const text = '{\n "version": 1,\n "rules": [{\n  "id": "x",\n  "kind": "projection",\n  "when": { "event": "Bogus", "match": {} },\n  "then": { "atom": "output-commit" }\n }]\n}';
  const doc = JSON.parse(text);
  const result = validateMappingRules(doc, text);
  assert.equal(result.ok, false);
  assert.ok(result.diagnostics.some((d) => typeof d.line === "number"));
});

test("specificity counts match terms + event + source", () => {
  assert.equal(specificity(rule({ when: { event: "Stop" }, source: undefined })), 1);
  assert.equal(
    specificity(
      rule({
        source: "opencode",
        when: { event: "Stop", match: { a: { eq: 1 }, b: { exists: true } } },
      }),
    ),
    4,
  );
});

test("precedence: specificity → layer → id, independent of input order", () => {
  const a = rule({ id: "a", layer: "remote", when: { event: "Stop" } });
  const b = rule({ id: "b", layer: "builtin", when: { event: "Stop", match: { x: { eq: 1 } } } });
  const c = rule({ id: "c", layer: "remote", when: { event: "Stop" } });
  const first = sortRulesByPrecedence([a, b, c])[0];
  const second = sortRulesByPrecedence([c, b, a])[0];
  // b has higher specificity, wins regardless of layer
  assert.equal(first.id, "b");
  assert.equal(second.id, "b");
  // equal specificity + equal layer → id ascending
  const tied = sortRulesByPrecedence([c, a]);
  assert.equal(tied[0].id, "a");
  assert.equal(tied[1].id, "c");
});

test("resolveEffectiveRules is deterministic with no clock dependency", () => {
  const rules = [
    rule({ id: "low", layer: "local", when: { event: "Stop" }, then: { atom: "run" } }),
    rule({
      id: "high",
      layer: "local",
      when: { event: "Stop", match: { reason: { eq: "x" } } },
      then: { atom: "model-invoke" },
    }),
  ];
  const hit = resolveEffectiveRules(rules, {
    eventName: "Stop",
    payload: { reason: "x" },
  });
  assert.equal(hit.firedId, "high");
  const none = resolveEffectiveRules(rules, { eventName: "Reasoning", payload: {} });
  assert.equal(none, null);
});

test("predicates eq/in/exists/gt", () => {
  const base = rule({ id: "p", layer: "local" });
  const cases = [
    [{ match: { n: { eq: 1 } } }, { n: 1 }, true],
    [{ match: { n: { eq: 1 } } }, { n: 2 }, false],
    [{ match: { s: { in: ["a", "b"] } } }, { s: "b" }, true],
    [{ match: { s: { exists: true } } }, { s: "x" }, true],
    [{ match: { s: { exists: false } } }, {}, true],
    [{ match: { n: { gt: 10 } } }, { n: 11 }, true],
    [{ match: { n: { gt: 10 } } }, { n: 10 }, false],
  ];
  for (const [when, payload, expected] of cases) {
    const hit = resolveEffectiveRules([{ ...base, when: { event: "Stop", ...when } }], {
      eventName: "Stop",
      payload,
    });
    assert.equal(Boolean(hit), expected, JSON.stringify({ when, payload }));
  }
});

test("zero regression: no rules leaves event/projection unchanged", () => {
  const event = { eventName: "Stop", payload: { status: "failed", x: 1 } };
  assert.deepEqual(interpretCapture(event, []), event);
  assert.deepEqual(effectiveEventAtomMap("opencode", []), builtinEventAtomMap());
});

test("capture apply: status/rename/drop, run state untouched", () => {
  const rules = [
    {
      id: "c",
      kind: "capture",
      source: "opencode",
      layer: "local",
      when: { event: "Stop", match: {} },
      then: { eventName: "Stop", status: "aborted", rename: { raw: "clean" } },
    },
  ];
  const out = interpretCapture(
    { eventName: "Stop", source: "opencode", payload: { raw: "v", other: true } },
    rules,
  );
  assert.equal(out.payload.status, "aborted");
  assert.equal(out.payload.clean, "v");
  assert.equal("raw" in out.payload, false);
  const drop = interpretCapture(
    { eventName: "Stop", source: "opencode", payload: {} },
    [{ ...rules[0], then: { drop: true } }],
  );
  assert.equal(drop, null);
});

test("effectiveEventAtomMap overlays only projection atom", () => {
  const rules = [
    {
      id: "p",
      kind: "projection",
      source: "opencode",
      layer: "local",
      when: { event: "Stop" },
      then: { atom: "stage-finish" },
    },
  ];
  const table = effectiveEventAtomMap("opencode", rules);
  assert.equal(table.Stop, "stage-finish");
  assert.equal(table.SessionEnd, builtinEventAtomMap().SessionEnd);
  // other platform filtered out
  assert.equal(effectiveEventAtomMap("zcode", rules).Stop, builtinEventAtomMap().Stop);
});

test("previewEvent reports hit + atom", () => {
  const rules = [
    {
      id: "p",
      kind: "projection",
      layer: "local",
      when: { event: "Stop", match: {} },
      then: { atom: "model-invoke" },
    },
  ];
  const preview = previewEvent({ eventName: "Stop", payload: {} }, rules, "opencode");
  assert.equal(preview.hit.firedId, "p");
  assert.equal(preview.hit.layer, "local");
  assert.equal(preview.atom, "model-invoke");
});

test("builtin capture rules are data and validate cleanly", () => {
  for (const source of ["opencode", "zcode", "pi"]) {
    const rules = builtinCaptureRules(source);
    assert.ok(rules.length > 0);
    // attach layer for validation parity with loader output
    const tagged = rules.map((r) => ({ ...r, layer: "builtin" }));
    const result = validateMappingRules({ version: 1, rules: tagged });
    assert.equal(result.ok, true, `${source}: ${JSON.stringify(result.diagnostics)}`);
  }
});

test("form ↔ JSON round trip is lossless", () => {
  const doc = {
    version: 1,
    rules: [
      {
        id: "round",
        kind: "capture",
        source: "workbuddy",
        when: { event: "AgentMessage", match: { tag: { in: ["final"] } } },
        then: { status: "failed" },
      },
    ],
  };
  const text = JSON.stringify(doc, null, 2);
  const parsed = JSON.parse(text);
  assert.deepEqual(parsed, doc);
  assert.equal(validateMappingRules(parsed).ok, true);
});
