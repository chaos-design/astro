import assert from "node:assert/strict";
import test from "node:test";
import {
  CANONICAL_EVENT_NAMES,
  builtinEventAtomMap,
} from "../shared/mapping-rules.ts";
import {
  buildEffectiveAtomMap,
  buildMappingViewModel,
  type MappingRulesPayload,
} from "../src/lib/mapping-view-model.ts";

const payloadWithLocalRule = (): MappingRulesPayload => ({
  layers: [
    { layer: "builtin", present: true, source: { kind: "builtin" } },
    {
      layer: "local",
      present: true,
      status: "loaded",
      source: { path: "ASTRO_HOME/mapping-rules.json" },
      ruleCount: 1,
    },
    { layer: "remote", present: false, status: "not-configured" },
  ],
  rules: [
    {
      id: "local-stop",
      kind: "projection",
      layer: "local",
      source: "opencode",
      when: { event: "Stop", match: {} },
      then: { atom: "output-commit" },
    },
  ],
  builtinEventAtomMap: builtinEventAtomMap(),
});

test("no payload still yields the full canonical table and three readable cards", () => {
  const vm = buildMappingViewModel({ payload: null, source: "opencode", query: "" });

  assert.ok(CANONICAL_EVENT_NAMES.every((name) => vm.rows.some((row) => row.eventName === name)));
  assert.equal(
    vm.rows.length,
    new Set([...CANONICAL_EVENT_NAMES, ...Object.keys(builtinEventAtomMap())]).size,
  );
  assert.ok(vm.rows.every((row) => row.layer === "builtin" && !row.overridden));
  assert.ok(vm.rows.every((row) => row.builtinAtom === row.effectiveAtom));
  assert.ok(vm.rows.every((row) => row.note.length > 8));

  assert.deepEqual(
    vm.layers.map((card) => [card.title, card.status]),
    [
      ["内置规则", "已加载"],
      ["本地文件", "未配置"],
      ["远程规则", "默认关闭"],
    ],
  );
  assert.match(vm.layers[2].note, /config\.yaml/);
  assert.ok(vm.layers.every((card) => card.details.every((d) => d.label !== "kind")));
  assert.equal(
    vm.sourceNote,
    "规则只改画布落点，不改运行状态、异常分类或 N LIVE。远程规则默认关闭。",
  );
});

test("a local override shows its source, before/after atom and layer", () => {
  const payload = payloadWithLocalRule();
  const vm = buildMappingViewModel({ payload, source: "opencode", query: "" });
  const row = vm.rows.find((item) => item.eventName === "Stop");

  assert.equal(row?.builtinAtom, builtinEventAtomMap().Stop);
  assert.equal(row?.effectiveAtom, "output-commit");
  assert.equal(row?.layer, "local");
  assert.equal(row?.overridden, true);
  assert.equal(vm.layers[1].title, "本地文件");
  assert.equal(vm.layers[1].status, "已加载");
  assert.deepEqual(vm.layers[1].details, [
    { label: "位置", value: "ASTRO_HOME/mapping-rules.json" },
    { label: "规则", value: "1 条" },
  ]);

  const overlay = buildEffectiveAtomMap(payload, "opencode");
  assert.equal(overlay.Stop, row?.effectiveAtom);
  assert.deepEqual(
    overlay,
    Object.fromEntries(vm.rows.map((item) => [item.eventName, item.effectiveAtom])),
  );
});

test("a rule for another source does not change the selected source's table", () => {
  const payload = payloadWithLocalRule();
  payload.rules[0].source = "claude";
  const vm = buildMappingViewModel({ payload, source: "opencode", query: "" });
  const row = vm.rows.find((item) => item.eventName === "Stop");

  assert.equal(row?.effectiveAtom, row?.builtinAtom);
  assert.equal(row?.layer, "builtin");
  assert.equal(row?.overridden, false);
  assert.equal(buildEffectiveAtomMap(payload, "opencode").Stop, builtinEventAtomMap().Stop);
});

test("no search match has one exact sentence and no rows", () => {
  const vm = buildMappingViewModel({
    payload: null,
    source: "opencode",
    query: "zzz-no-such-event",
  });

  assert.deepEqual(vm.rows, []);
  assert.deepEqual(vm.captureRows, []);
  assert.equal(vm.tableEmptyText, "没有匹配“zzz-no-such-event”的事件或原子。");
  assert.equal(
    vm.captureEmptyText,
    "这个来源没有采集段改写。宿主事件按原名称进入规范事件，规则表仍可调整落点。",
  );
});

test("search matches the event meaning, not only its id or atom", () => {
  const vm = buildMappingViewModel({ payload: null, source: "opencode", query: "中止" });
  assert.ok(vm.rows.some((row) => row.eventName === "Interrupt"));
});

test("capture rows use readable columns and unknown sources get the plain sentence", () => {
  const known = buildMappingViewModel({ payload: null, source: "pi", query: "" });
  const stopFailure = known.captureRows.find((row) => row.from === "StopFailure");
  assert.equal(stopFailure?.to, "StopFailure");
  assert.ok(stopFailure?.tags.includes("failed"));

  const unknown = buildMappingViewModel({ payload: null, source: "no-such-source", query: "" });
  assert.deepEqual(unknown.captureRows, []);
  assert.equal(
    unknown.captureEmptyText,
    "这个来源没有采集段改写。宿主事件按原名称进入规范事件，规则表仍可调整落点。",
  );
});

test("mode ids are stable while labels explain the view", () => {
  const vm = buildMappingViewModel({ payload: null, source: "opencode", query: "" });
  assert.deepEqual(
    vm.modeOptions.map((option) => [option.id, option.label]),
    [
      ["table", "当前规则"],
      ["builtin", "内置规则"],
      ["graph", "关系图"],
    ],
  );
  assert.ok(vm.modeOptions.every((option) => option.hint.length > 4));
});
