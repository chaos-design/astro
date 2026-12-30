'use strict';

/**
 * ASTRO atomic mapping rules — single source of truth.
 *
 * This file is the ONE interpreter for the declarative mapping-rule document
 * (issue #40). The browser consumes it through `mapping-rules.ts` (a typed
 * facade), the service requires it directly, and capture hooks may require it
 * when the opt-in capture application is enabled. There is deliberately no
 * second hand-written rule table: the built-in projection table below is also
 * imported by `src/config/atom-platforms.ts`, so the engine and the canvas can
 * never drift apart.
 *
 * Rules never change run state. They only (a) overlay which atom a canonical
 * event projects onto, and (b) — on the opt-in capture path — normalize a raw
 * host payload into a canonical one. exception classification, waiting
 * detection, N LIVE and the sync budget do not read from here.
 */

// Canonical event names from docs/event-protocol-*.md §4 (18 core names).
// Unknown names still pass through as built-in behavior; a rule may only ever
// target one of these names.
const CANONICAL_EVENT_NAMES = Object.freeze([
  'SessionStart',
  'SessionEnd',
  'Interrupt',
  'UserPromptSubmit',
  'ModelPrompt',
  'AgentMessage',
  'Reasoning',
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PermissionRequest',
  'Elicitation',
  'ElicitationResult',
  'Notification',
  'SubagentStart',
  'SubagentStop',
  'Stop',
  'StopFailure',
]);

// Atom ids from src/config/atom-platforms.ts (layer `atoms`). Platform ids are
// intentionally excluded: a rule targets an atom, not a platform.
const ATOM_IDS = Object.freeze([
  'session-control',
  'agent-execute',
  'memory-system',
  'capability-runtime',
  'quality-gates',
  'telemetry',
  'prompt-input',
  'session-resume',
  'stage-start',
  'checkpoint',
  'stage-finish',
  'run',
  'agent-select',
  'model-invoke',
  'loop-turn',
  'action-gate',
  'observation',
  'tool-call',
  'usage',
  'handoff',
  'user-question',
  'final-reply',
  'memory-recall',
  'memory-capture',
  'tool-resolve',
  'tool-execute',
  'tool-result',
  'agent-result',
  'quality-gate',
  'final-artifact',
  'output-commit',
  'trace-append',
  'trajectory-project',
]);

const PREDICATES = Object.freeze(['eq', 'in', 'exists', 'gt']);
const RULE_KINDS = Object.freeze(['capture', 'projection']);
// Closed status vocabulary. A rule may only write one of these into
// `payload.status`; it can never invent a new terminal/failure semantic.
const STATUSES = Object.freeze([
  'failed',
  'terminated',
  'waiting',
  'aborted',
  'cancelled',
  'canceled',
  'interrupted',
]);

// Layer rank: higher wins when specificity ties. L0 builtin=0, L1 local=1,
// L2 remote=2. A layer is attached by the loader, never stored in the file.
const LAYER_RANK = Object.freeze({ builtin: 0, local: 1, remote: 2 });

const canonicalNameSet = new Set(CANONICAL_EVENT_NAMES);
const atomIdSet = new Set(ATOM_IDS);
const predicateSet = new Set(PREDICATES);
const ruleKindSet = new Set(RULE_KINDS);
const statusSet = new Set(STATUSES);

// The built-in projection table — formerly `defaultEventAtomMap` in
// atom-platforms.ts. Kept here so the engine and the canvas share one copy.
const BUILTIN_EVENT_ATOM_MAP = Object.freeze({
  SessionStart: 'session-resume',
  UserPromptSubmit: 'run',
  ModelPrompt: 'model-invoke',
  Reasoning: 'model-invoke',
  PreToolUse: 'tool-call',
  PostToolUse: 'tool-result',
  PostToolUseFailure: 'tool-result',
  PermissionRequest: 'action-gate',
  PermissionDenied: 'user-question',
  Elicitation: 'user-question',
  ElicitationResult: 'user-question',
  PreCompact: 'trace-append',
  PostCompact: 'trace-append',
  Notification: 'trace-append',
  SubagentStart: 'handoff',
  SubagentStop: 'agent-result',
  AgentMessage: 'final-reply',
  Stop: 'output-commit',
  StopFailure: 'model-invoke',
  SessionEnd: 'stage-finish',
});

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Plain-value deep equality, used only by the `eq` predicate and validation. */
function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  if (isRecord(a) && isRecord(b)) {
    const ak = Object.keys(a);
    const bk = Object.keys(b);
    return (
      ak.length === bk.length &&
      ak.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k]))
    );
  }
  return false;
}

function pushDiagnostic(diagnostics, path, message, docText) {
  const diagnostic = { path, message };
  if (typeof docText === 'string') {
    // Best-effort line lookup: find the JSON key path's last segment near the
    // value. Good enough for an editor gutter; path remains authoritative.
    const needle = path.split('.').pop().replace(/\[\d+\]$/, '');
    const idx = docText.indexOf(`"${needle}"`);
    if (idx >= 0) {
      diagnostic.line = docText.slice(0, idx).split('\n').length;
    }
  }
  diagnostics.push(diagnostic);
}

/**
 * Validate a rule document. The whole document is rejected when any rule is
 * invalid — partial application is never allowed (issue §4.1).
 *
 * @param {unknown} doc
 * @param {string} [docText] original JSON text, to attach line numbers
 * @returns {{ ok: boolean, diagnostics: Array<{path:string,message:string,line?:number}> }}
 */
function validateMappingRules(doc, docText) {
  const diagnostics = [];
  if (!isRecord(doc)) {
    return {
      ok: false,
      diagnostics: [{ path: '$', message: '规则文档必须是 JSON 对象' }],
    };
  }
  if (doc.version !== 1) {
    pushDiagnostic(diagnostics, '$.version', 'version 必须为 1', docText);
  }
  if (!Array.isArray(doc.rules)) {
    pushDiagnostic(diagnostics, '$.rules', 'rules 必须是数组', docText);
    return { ok: false, diagnostics };
  }
  const seenIds = new Set();
  doc.rules.forEach((rule, i) => {
    const base = `$.rules[${i}]`;
    if (!isRecord(rule)) {
      pushDiagnostic(diagnostics, base, '规则必须是对象', docText);
      return;
    }
    if (typeof rule.id !== 'string' || !rule.id.trim()) {
      pushDiagnostic(diagnostics, `${base}.id`, 'id 必须是非空字符串', docText);
    } else if (seenIds.has(rule.id)) {
      pushDiagnostic(diagnostics, `${base}.id`, `重复的 id：${rule.id}`, docText);
    } else {
      seenIds.add(rule.id);
    }
    if (!ruleKindSet.has(rule.kind)) {
      pushDiagnostic(
        diagnostics,
        `${base}.kind`,
        'kind 必须是 capture 或 projection',
        docText,
      );
    }
    if (rule.kind === 'capture' && (typeof rule.source !== 'string' || !rule.source.trim())) {
      pushDiagnostic(diagnostics, `${base}.source`, 'capture 规则必须有 source', docText);
    }
    if (!isRecord(rule.when)) {
      pushDiagnostic(diagnostics, `${base}.when`, 'when 必须是对象', docText);
      return;
    }
    if (typeof rule.when.event !== 'string' || !canonicalNameSet.has(rule.when.event)) {
      pushDiagnostic(
        diagnostics,
        `${base}.when.event`,
        `event 必须在规范事件白名单内（${CANONICAL_EVENT_NAMES.length} 项）`,
        docText,
      );
    }
    if (rule.when.match !== undefined) {
      if (!isRecord(rule.when.match)) {
        pushDiagnostic(diagnostics, `${base}.when.match`, 'match 必须是对象', docText);
      } else {
        // Projection rules only overlay the static atom landing table: the
        // canvas routes by event name alone and cannot evaluate a match
        // clause, while the mapping page preview would. Letting one land
        // desyncs the two surfaces, so a non-empty match is rejected here.
        if (rule.kind === "projection" && Object.keys(rule.when.match).length > 0) {
          pushDiagnostic(
            diagnostics,
            `${base}.when.match`,
            '投影段只覆盖 atom 落点（静态表），match 子句无法在画布求值——匹配条件仅采集段（kind: capture）支持',
            docText,
          );
        }
        for (const [field, clause] of Object.entries(rule.when.match)) {
          if (!isRecord(clause) || Object.keys(clause).length !== 1) {
            pushDiagnostic(
              diagnostics,
              `${base}.when.match.${field}`,
              '谓词必须恰好包含一个操作符',
              docText,
            );
            continue;
          }
          const [op, expected] = Object.entries(clause)[0];
          if (!predicateSet.has(op)) {
            pushDiagnostic(
              diagnostics,
              `${base}.when.match.${field}.${op}`,
              `操作符必须在白名单内：${PREDICATES.join(' / ')}`,
              docText,
            );
            continue;
          }
          if (op === 'in' && !Array.isArray(expected)) {
            pushDiagnostic(
              diagnostics,
              `${base}.when.match.${field}.in`,
              'in 期望数组',
              docText,
            );
          }
          if (op === 'exists' && typeof expected !== 'boolean') {
            pushDiagnostic(
              diagnostics,
              `${base}.when.match.${field}.exists`,
              'exists 期望布尔值',
              docText,
            );
          }
          if (op === 'gt' && typeof expected !== 'number') {
            pushDiagnostic(
              diagnostics,
              `${base}.when.match.${field}.gt`,
              'gt 期望数字',
              docText,
            );
          }
        }
      }
    }
    if (!isRecord(rule.then)) {
      pushDiagnostic(diagnostics, `${base}.then`, 'then 必须是对象', docText);
      return;
    }
    if (rule.then.eventName !== undefined && !canonicalNameSet.has(rule.then.eventName)) {
      pushDiagnostic(
        diagnostics,
        `${base}.then.eventName`,
        'eventName 必须在规范事件白名单内',
        docText,
      );
    }
    if (rule.then.status !== undefined && !statusSet.has(rule.then.status)) {
      pushDiagnostic(
        diagnostics,
        `${base}.then.status`,
        `status 必须在白名单内：${STATUSES.join(' / ')}`,
        docText,
      );
    }
    if (rule.then.atom !== undefined && !atomIdSet.has(rule.then.atom)) {
      pushDiagnostic(
        diagnostics,
        `${base}.then.atom`,
        'atom 必须存在于原子表',
        docText,
      );
    }
    if (rule.then.drop !== undefined && typeof rule.then.drop !== 'boolean') {
      pushDiagnostic(diagnostics, `${base}.then.drop`, 'drop 必须是布尔值', docText);
    }
    if (rule.then.rename !== undefined) {
      if (!isRecord(rule.then.rename)) {
        pushDiagnostic(diagnostics, `${base}.then.rename`, 'rename 必须是对象', docText);
      } else if (
        Object.values(rule.then.rename).some((v) => typeof v !== 'string')
      ) {
        pushDiagnostic(
          diagnostics,
          `${base}.then.rename`,
          'rename 的所有值必须是字符串',
          docText,
        );
      }
    }
  });
  return { ok: diagnostics.length === 0, diagnostics };
}

/** Immutable copy of the built-in projection table. */
function builtinEventAtomMap() {
  return { ...BUILTIN_EVENT_ATOM_MAP };
}

/**
 * Built-in capture rules derived from the adapters. L0 data only; these are
 * descriptive (for the visualization) and are NOT applied at capture time
 * unless the opt-in capture path is enabled. Each adapter's mapping is already
 * implemented in code; this table mirrors it for display and diff checks.
 */
function builtinCaptureRules(source) {
  const catalog = {
    opencode: [
      {
        id: 'oc-step-failed',
        kind: 'capture',
        source: 'opencode',
        when: { event: 'PostToolUseFailure', match: {} },
        then: { eventName: 'PostToolUseFailure', status: 'failed' },
      },
      {
        id: 'oc-step-length-stop',
        kind: 'capture',
        source: 'opencode',
        when: { event: 'Stop', match: { finishReason: { in: ['length', 'content_filter'] } } },
        then: { eventName: 'Stop' },
      },
    ],
    zcode: [
      {
        id: 'zc-stop-split',
        kind: 'capture',
        source: 'zcode',
        when: { event: 'Stop', match: {} },
        then: { eventName: 'AgentMessage' },
      },
      {
        id: 'zc-field-renames',
        kind: 'capture',
        source: 'zcode',
        when: { event: 'PreToolUse', match: {} },
        then: {
          eventName: 'PreToolUse',
          rename: { toolCallId: 'toolUseId', toolInput: 'tool_input', toolResponse: 'tool_response' },
        },
      },
    ],
    pi: [
      {
        id: 'pi-stop-failure',
        kind: 'capture',
        source: 'pi',
        when: { event: 'StopFailure', match: {} },
        then: { eventName: 'StopFailure', status: 'failed' },
      },
    ],
  };
  if (source) return (catalog[source] || []).map((rule) => ({ ...rule }));
  return Object.values(catalog).flat().map((rule) => ({ ...rule }));
}

/** Non-trivial match term count + has event + has source. */
function specificity(rule) {
  let score = 0;
  if (rule.when && typeof rule.when.event === 'string') score += 1;
  if (rule.when && isRecord(rule.when.match)) {
    score += Object.keys(rule.when.match).length;
  }
  if (typeof rule.source === 'string' && rule.source) score += 1;
  return score;
}

function layerRank(rule) {
  const rank = LAYER_RANK[rule.layer];
  return typeof rank === 'number' ? rank : -1;
}

/**
 * Deterministic precedence: specificity desc → layer desc → id asc. No clock,
 * no reliance on input array order.
 */
function sortRulesByPrecedence(rules) {
  return rules
    .map((rule, index) => ({ rule, index }))
    .sort((a, b) => {
      const s = specificity(b.rule) - specificity(a.rule);
      if (s !== 0) return s;
      const l = layerRank(b.rule) - layerRank(a.rule);
      if (l !== 0) return l;
      const idA = String(a.rule.id || '');
      const idB = String(b.rule.id || '');
      if (idA !== idB) return idA < idB ? -1 : 1;
      return a.index - b.index;
    })
    .map(({ rule }) => rule);
}

function readField(event, field) {
  if (field === 'eventName') return event.eventName;
  if (field === 'source') return event.source;
  const payload = isRecord(event.payload) ? event.payload : {};
  const root = field.startsWith('payload.') ? field.slice('payload.'.length) : field;
  return root.split('.').reduce((acc, key) => (isRecord(acc) ? acc[key] : undefined), payload);
}

function matchPredicate(value, clause) {
  if (!isRecord(clause) || Object.keys(clause).length !== 1) return false;
  const [op, expected] = Object.entries(clause)[0];
  switch (op) {
    case 'eq':
      return deepEqual(value, expected);
    case 'in':
      return Array.isArray(expected) && expected.some((item) => deepEqual(value, item));
    case 'exists':
      return (value !== undefined && value !== null) === expected;
    case 'gt':
      return typeof value === 'number' && typeof expected === 'number' && value > expected;
    default:
      return false;
  }
}

function ruleMatches(rule, event) {
  if (typeof rule.when?.event === 'string' && rule.when.event !== event.eventName) {
    return false;
  }
  if (typeof rule.source === 'string' && rule.source && rule.source !== event.source) {
    return false;
  }
  if (isRecord(rule.when?.match)) {
    for (const [field, clause] of Object.entries(rule.when.match)) {
      if (!matchPredicate(readField(event, field), clause)) return false;
    }
  }
  return true;
}

/**
 * Resolve the single winning rule for an event, or null. `rules` carry a
 * `layer` attached by the loader.
 *
 * @returns {{ rule: object, firedId: string, layer: string } | null}
 */
function resolveEffectiveRules(rules, event) {
  if (!Array.isArray(rules) || rules.length === 0 || !isRecord(event)) return null;
  const ordered = sortRulesByPrecedence(rules);
  for (const rule of ordered) {
    if (ruleMatches(rule, event)) {
      return { rule, firedId: rule.id, layer: rule.layer || 'builtin' };
    }
  }
  return null;
}

/**
 * Apply an interpret result's `then` to a canonical event. Only eventName and
 * payload fields (status / rename) are written; run-state sources are never
 * touched.
 */
function applyThen(event, then) {
  if (then.drop === true) return null;
  let payload = isRecord(event.payload) ? { ...event.payload } : {};
  if (isRecord(then.rename)) {
    for (const [from, to] of Object.entries(then.rename)) {
      if (Object.hasOwn(payload, from)) {
        payload[to] = payload[from];
        delete payload[from];
      }
    }
  }
  if (then.status !== undefined) payload = { ...payload, status: then.status };
  return {
    ...event,
    eventName: typeof then.eventName === 'string' ? then.eventName : event.eventName,
    payload,
  };
}

/**
 * Interpret a raw host event through capture rules (opt-in path). Returns the
 * canonical event, or null when a `drop` rule wins. With no rules the event is
 * returned unchanged — the zero-regression guarantee.
 */
function interpretCapture(event, rules) {
  if (!isRecord(event)) return null;
  const hit = resolveEffectiveRules(rules || [], event);
  if (!hit) return event;
  return applyThen(event, hit.rule.then || {});
}

/**
 * Build the effective projection table: built-in map, then projection rules
 * in precedence order (later winners applied last so the highest-precedence
 * rule wins). Only `then.atom` is consumed.
 *
 * @param {string} [platform] optional source/platform filter
 * @param {Array} rules layer-tagged rules
 */
function effectiveEventAtomMap(platform, rules) {
  const table = { ...BUILTIN_EVENT_ATOM_MAP };
  if (!Array.isArray(rules)) return table;
  // Lowest precedence first: sort ascending by reversing the winner order.
  const ordered = sortRulesByPrecedence(rules).reverse();
  for (const rule of ordered) {
    if (rule.kind !== 'projection') continue;
    if (typeof rule.source === 'string' && rule.source && platform && rule.source !== platform) {
      continue;
    }
    const atom = rule.then?.atom;
    const event = rule.when?.event;
    if (typeof atom === 'string' && atomIdSet.has(atom) && typeof event === 'string') {
      table[event] = atom;
    }
  }
  return table;
}

/** Preview a single event: which rule fires, which atom it lands on. */
function previewEvent(event, rules, platform) {
  const hit = resolveEffectiveRules(rules || [], event || {});
  const table = effectiveEventAtomMap(platform, rules);
  const atom = table[event?.eventName] || 'trace-append';
  return {
    hit: hit ? { firedId: hit.firedId, layer: hit.layer, kind: hit.rule.kind } : null,
    atom,
    event: event || null,
  };
}

module.exports = {
  CANONICAL_EVENT_NAMES,
  ATOM_IDS,
  PREDICATES,
  RULE_KINDS,
  STATUSES,
  LAYER_RANK,
  validateMappingRules,
  builtinEventAtomMap,
  builtinCaptureRules,
  specificity,
  sortRulesByPrecedence,
  resolveEffectiveRules,
  interpretCapture,
  effectiveEventAtomMap,
  previewEvent,
  // Exposed for the single-source atom-platforms import and tests.
  _isRecord: isRecord,
};
