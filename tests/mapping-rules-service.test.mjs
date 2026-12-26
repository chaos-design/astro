import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  assembleLayers,
  fetchRemoteLayer,
  isAllowedRemoteUrl,
  isRemoteUrlAllowed,
  readLocalLayer,
  resolveRemoteOrigins,
  resolveRulesFile,
  writeLocalLayer,
} from "../server/mapping-rules.mjs";

const validDoc = {
  version: 1,
  rules: [
    {
      id: "x",
      kind: "projection",
      source: "opencode",
      when: { event: "Stop", match: {} },
      then: { atom: "stage-finish" },
    },
  ],
};

test("resolveRulesFile: env override and ASTRO_HOME default", () => {
  assert.match(resolveRulesFile({ ASTRO_MAPPING_RULES: "/tmp/custom.json" }, "/home/astro"), /\/tmp\/custom\.json$/);
  assert.match(resolveRulesFile({}, "/home/astro"), /\/home\/astro\/mapping-rules\.json$/);
});

test("local layer: missing file is an empty, non-error layer", () => {
  const layer = readLocalLayer(join(tmpdir(), "does-not-exist-astro-rules.json"));
  assert.equal(layer.ok, true);
  assert.equal(layer.present, false);
});

test("local layer: write then read round trip with source metadata", () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-rules-"));
  try {
    const file = join(dir, "rules.json");
    const written = writeLocalLayer(file, validDoc);
    assert.equal(written.ok, true);
    assert.ok(written.source.sha256);
    assert.ok(written.source.mtime);
    const read = readLocalLayer(file);
    assert.equal(read.ok, true);
    assert.equal(read.present, true);
    assert.equal(read.rules[0].layer, "local");
    assert.equal(read.rules[0].id, "x");
    assert.equal(read.source.sha256, written.source.sha256);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("local layer: invalid doc rejected on write with diagnostics, file untouched", () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-rules-"));
  try {
    const file = join(dir, "rules.json");
    const bad = { version: 1, rules: [{ ...validDoc.rules[0], then: { atom: "bogus" } }] };
    const result = writeLocalLayer(file, bad);
    assert.equal(result.ok, false);
    assert.ok(result.diagnostics.length >= 1);
    const exists = readLocalLayer(file);
    assert.equal(exists.present, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("local layer: invalid on-disk file reports diagnostics without throwing", () => {
  const dir = mkdtempSync(join(tmpdir(), "astro-rules-"));
  try {
    const file = join(dir, "rules.json");
    writeFileSync(file, "{ bad json", "utf8");
    const result = readLocalLayer(file);
    assert.equal(result.ok, false);
    assert.ok(result.diagnostics.length >= 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("remote origins: config wins, env fallback", () => {
  assert.deepEqual(resolveRemoteOrigins({ mapping: { remoteOrigins: ["https://a.example"] } }, {}), ["https://a.example"]);
  assert.deepEqual(resolveRemoteOrigins({}, { ASTRO_MAPPING_REMOTE_ORIGINS: "https://a.example, https://b.example" }), ["https://a.example", "https://b.example"]);
});

test("SSRF: private/loopback/blocked origins rejected", () => {
  const allowAll = ["*"];
  const blocked = [
    "http://127.0.0.1/rules.json",
    "http://10.0.0.1/rules.json",
    "https://localhost/rules.json",
    "file:///etc/passwd",
    "ftp://example.com/rules.json",
    "https://[::1]/rules.json",
    "https://foo.local/rules.json",
  ];
  for (const url of blocked) {
    assert.equal(isAllowedRemoteUrl(url, allowAll).ok, false, url);
  }
});

test("SSRF: non-allowlisted origin rejected, exact-origin match allowed", () => {
  assert.equal(isAllowedRemoteUrl("https://evil.example/rules.json", ["https://good.example"]).ok, false);
  const ok = isAllowedRemoteUrl("https://good.example/rules.json", ["https://good.example"]);
  assert.equal(ok.ok, true);
  assert.equal(isRemoteUrlAllowed("https://good.example/r", ["https://good.example"]).ok, true);
});

test("remote layer: not configured → status not-configured, no fetch", async () => {
  const result = await fetchRemoteLayer({}, {});
  assert.equal(result.ok, true);
  assert.equal(result.status, "not-configured");
  assert.equal(result.present, false);
});

test("remote layer: origin denied → status origin-denied, no fetch", async () => {
  let fetched = false;
  const fetchImpl = async () => {
    fetched = true;
    throw new Error("should not fetch");
  };
  const result = await fetchRemoteLayer(
    { mapping: { remote: "https://evil.example/rules.json", remoteOrigins: ["https://good.example"] } },
    {},
    fetchImpl,
  );
  assert.equal(fetched, false);
  assert.equal(result.status, "origin-denied");
});

test("remote layer: 512 KiB limit enforced from content-length", async () => {
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    headers: { get: (name) => (name === "content-length" ? String(512 * 1024 + 1) : null) },
    text: async () => JSON.stringify(validDoc),
  });
  const result = await fetchRemoteLayer(
    { mapping: { remote: "https://good.example/rules.json", remoteOrigins: ["https://good.example"] } },
    {},
    fetchImpl,
  );
  assert.equal(result.ok, false);
  assert.match(result.error, /512/);
});

test("remote layer: valid fetch carries url/fetchedAt/sha256 + rules", async () => {
  const body = JSON.stringify(validDoc);
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    headers: { get: (name) => (name === "content-length" ? String(Buffer.byteLength(body)) : null) },
    text: async () => body,
  });
  const result = await fetchRemoteLayer(
    { mapping: { remote: "https://good.example/rules.json", remoteOrigins: ["https://good.example"] } },
    {},
    fetchImpl,
  );
  assert.equal(result.ok, true);
  assert.equal(result.present, true);
  assert.equal(result.rules[0].layer, "remote");
  assert.ok(result.source.sha256);
  assert.ok(result.source.fetchedAt);
  assert.equal(result.source.url, "https://good.example/rules.json");
});

test("remote layer: invalid doc → present false + diagnostics, layer not applied", async () => {
  const body = JSON.stringify({ version: 1, rules: [{ ...validDoc.rules[0], then: { atom: "bogus" } }] });
  const fetchImpl = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    text: async () => body,
  });
  const result = await fetchRemoteLayer(
    { mapping: { remote: "https://good.example/rules.json", remoteOrigins: ["https://good.example"] } },
    {},
    fetchImpl,
  );
  assert.equal(result.present, false);
  assert.equal(result.status, "invalid");
  assert.ok(result.diagnostics.length >= 1);
});

test("assembleLayers: source labels on every layer; failures don't block", () => {
  const result = assembleLayers({
    localLayer: { ok: true, layer: "local", present: false },
    remoteLayer: { ok: true, layer: "remote", present: false, status: "origin-denied" },
  });
  assert.equal(result.layers.length, 3);
  assert.deepEqual(result.layers.map((l) => l.layer), ["builtin", "local", "remote"]);
  assert.equal(result.layers[2].status, "origin-denied");
  assert.ok(result.builtinEventAtomMap.Stop);
});
