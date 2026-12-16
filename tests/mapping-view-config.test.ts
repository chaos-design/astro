import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  activeViewEyebrows,
  activeViewOptions,
  isActiveView,
} from "../src/config/app-config.ts";

test("mapping is the fourth canvas view, AGENT RECORD stays first", () => {
  assert.equal(activeViewOptions[0].id, "payload");
  assert.equal(activeViewOptions.at(-1)?.id, "mapping");
  assert.equal(activeViewOptions.length, 4);
  assert.equal(activeViewOptions.find((o) => o.id === "mapping")?.label, "原子化规则");
});

test("one list drives switch + settings + eyebrow; no missing view", () => {
  for (const option of activeViewOptions) {
    assert.equal(isActiveView(option.id), true);
    assert.ok(activeViewEyebrows[option.id]);
  }
  assert.equal(activeViewEyebrows.mapping, "ATOM MAPPING");
  assert.equal(isActiveView("nope"), false);
});

test("App wires the fourth view, overlay and workspace takeover", () => {
  const app = readFileSync(path.resolve(process.cwd(), "src/App.tsx"), "utf8");
  assert.match(app, /mappingView = activeView === "mapping"/);
  assert.match(app, /MappingRulesView/);
  assert.match(app, /setEffectiveEventAtomMap/);
  assert.match(app, /is-mapping-view/);
});

test("effective projection overlay does not touch run-state sources", () => {
  const platforms = readFileSync(
    path.resolve(process.cwd(), "src/config/atom-platforms.ts"),
    "utf8",
  );
  const engine = readFileSync(
    path.resolve(process.cwd(), "shared/mapping-rules.cjs"),
    "utf8",
  );
  // Overlay lives in getAtomIdForEvent only; exception/trace sources untouched.
  assert.match(platforms, /effectiveAtomMap \|\| platform\.eventAtomMap/);
  assert.doesNotMatch(engine, /getExceptionOutcome|exception-events/);
});
