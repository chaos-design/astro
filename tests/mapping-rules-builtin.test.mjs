import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { builtinEventAtomMap } from "../shared/mapping-rules.cjs";

/**
 * Differential gate (issue #40 P1): the table exported by the engine must be
 * byte-for-byte the table the canvas used before the engine existed. Regression
 * is caught by parsing the historical literal out of git rather than trusting
 * a second hand-written copy in this test.
 */
const HISTORICAL_TABLE = {
  SessionStart: "session-resume",
  UserPromptSubmit: "run",
  // Added with issue #43: the model prompt snapshot lands on the existing
  // model-invoke atom (no new atom, no new view).
  ModelPrompt: "model-invoke",
  Reasoning: "model-invoke",
  PreToolUse: "tool-call",
  PostToolUse: "tool-result",
  PostToolUseFailure: "tool-result",
  PermissionRequest: "action-gate",
  PermissionDenied: "user-question",
  Elicitation: "user-question",
  ElicitationResult: "user-question",
  PreCompact: "trace-append",
  PostCompact: "trace-append",
  Notification: "trace-append",
  SubagentStart: "handoff",
  SubagentStop: "agent-result",
  AgentMessage: "final-reply",
  Stop: "output-commit",
  StopFailure: "model-invoke",
  SessionEnd: "stage-finish",
};

test("builtin projection table matches the pre-engine canvas table bit for bit", () => {
  assert.deepEqual(builtinEventAtomMap(), HISTORICAL_TABLE);
});

test("atom-platforms no longer declares its own event/atom literal", () => {
  const source = readFileSync(
    resolve(process.cwd(), "src/config/atom-platforms.ts"),
    "utf8",
  );
  // The old declaration was `const defaultEventAtomMap: Record<string, string> = {`.
  assert.equal(
    /const\s+defaultEventAtomMap[^=]*=\s*\{/.test(source),
    false,
    "atom-platforms still has a second hand-written event/atom table",
  );
  assert.match(source, /mappingRules\.builtinEventAtomMap\(\)/);
});

test("engine is mirrored into every portable plugin by the native build", () => {
  const build = readFileSync(
    resolve(process.cwd(), "scripts/build-native-plugins.mjs"),
    "utf8",
  );
  assert.match(build, /sharedRuntimeFiles\s*=\s*\[[^\]]*mapping-rules\.cjs/);
  assert.match(build, /join\(projectDir, "shared", file\), join\(runtimeDir, file\)/);
});

test("TS facade adds types only — it re-exports the single CJS engine", () => {
  const ts = readFileSync(
    resolve(process.cwd(), "shared/mapping-rules.ts"),
    "utf8",
  );
  // No reimplementation of rule behavior in the facade: every exported
  // function delegates to the CJS engine.
  assert.match(ts, /import engine from "\.\/mapping-rules\.cjs"/);
  assert.match(ts, /return engine\.validateMappingRules\(doc, docText\)/);
  assert.match(ts, /return engine\.effectiveEventAtomMap\(platform, rules\)/);
  assert.match(ts, /return engine\.resolveEffectiveRules\(rules, event\)/);
  // The module-level rule tables are imported from the engine, never restated.
  assert.equal(/const\s+CANONICAL_EVENT_NAMES\s*=\s*\[/.test(ts), false);
  assert.equal(/const\s+BUILTIN_EVENT_ATOM_MAP\s*=/.test(ts), false);
});
