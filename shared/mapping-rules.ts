/**
 * Typed facade over `mapping-rules.cjs` — the single mapping-rule interpreter.
 * The implementation lives ONLY in the CJS file so the browser, the service
 * and the capture hooks all execute byte-identical logic. This module adds
 * types and nothing else; do not reimplement any rule behavior here.
 */
// @ts-ignore - CJS module resolved via Vite/Node require interop.
import engine from "./mapping-rules.cjs";

export type RuleLayer = "builtin" | "local" | "remote";
export type RuleKind = "capture" | "projection";
export type PredicateOp = "eq" | "in" | "exists" | "gt";
export type CanonicalEventName =
  | "SessionStart"
  | "SessionEnd"
  | "Interrupt"
  | "UserPromptSubmit"
  | "AgentMessage"
  | "Reasoning"
  | "PreToolUse"
  | "PostToolUse"
  | "PostToolUseFailure"
  | "PermissionRequest"
  | "Elicitation"
  | "ElicitationResult"
  | "Notification"
  | "SubagentStart"
  | "SubagentStop"
  | "Stop"
  | "StopFailure";

export interface MatchClause {
  eq?: unknown;
  in?: unknown[];
  exists?: boolean;
  gt?: number;
}

export interface RuleThen {
  eventName?: CanonicalEventName;
  status?: string;
  rename?: Record<string, string>;
  drop?: boolean;
  atom?: string;
}

export interface MappingRule {
  id: string;
  kind: RuleKind;
  source?: string;
  /**
   * `match` is evaluated by the capture path only. Projection rules overlay
   * the static atom landing table, so a non-empty `match` on a projection
   * rule is rejected by `validateMappingRules` — keep the two read-time
   * surfaces (canvas, mapping-page preview) on one semantics.
   */
  when: { event: CanonicalEventName; match?: Record<string, MatchClause> };
  then: RuleThen;
  /** Attached by the loader, never stored in the rule file. */
  layer?: RuleLayer;
}

export interface RuleDocument {
  version: 1;
  rules: MappingRule[];
}

export interface Diagnostic {
  path: string;
  message: string;
  line?: number;
}

export interface ValidationResult {
  ok: boolean;
  diagnostics: Diagnostic[];
}

export interface ResolvedHit {
  rule: MappingRule;
  firedId: string;
  layer: RuleLayer;
}

export interface RuleEvent {
  eventName: string;
  source?: string;
  payload?: Record<string, unknown>;
  [key: string]: unknown;
}

export const CANONICAL_EVENT_NAMES: readonly string[] = engine.CANONICAL_EVENT_NAMES;
export const ATOM_IDS: readonly string[] = engine.ATOM_IDS;
export const PREDICATES: readonly string[] = engine.PREDICATES;
export const RULE_KINDS: readonly string[] = engine.RULE_KINDS;
export const STATUSES: readonly string[] = engine.STATUSES;
export const LAYER_RANK: Readonly<Record<RuleLayer, number>> = engine.LAYER_RANK;

export function validateMappingRules(
  doc: unknown,
  docText?: string,
): ValidationResult {
  return engine.validateMappingRules(doc, docText);
}

export function builtinEventAtomMap(): Record<string, string> {
  return engine.builtinEventAtomMap();
}

export function builtinCaptureRules(source?: string): MappingRule[] {
  return engine.builtinCaptureRules(source);
}

export function specificity(rule: MappingRule): number {
  return engine.specificity(rule);
}

export function sortRulesByPrecedence(rules: MappingRule[]): MappingRule[] {
  return engine.sortRulesByPrecedence(rules);
}

export function resolveEffectiveRules(
  rules: MappingRule[],
  event: RuleEvent,
): ResolvedHit | null {
  return engine.resolveEffectiveRules(rules, event);
}

export function interpretCapture(
  event: RuleEvent,
  rules: MappingRule[],
): RuleEvent | null {
  return engine.interpretCapture(event, rules);
}

export function effectiveEventAtomMap(
  platform: string | undefined,
  rules: MappingRule[],
): Record<string, string> {
  return engine.effectiveEventAtomMap(platform, rules);
}

export function previewEvent(
  event: RuleEvent,
  rules: MappingRule[],
  platform?: string,
): { hit: Omit<ResolvedHit, "rule"> | null; atom: string; event: RuleEvent | null } {
  return engine.previewEvent(event, rules, platform);
}

export default engine;
