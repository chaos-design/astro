import { readFileSync, writeFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { resolve } from "node:path";
import { createRequire } from "node:module";

/**
 * The mapping-rule engine has one implementation, in `shared/`. In a
 * repository checkout it sits next to this file as `../shared/`, but
 * `scripts/build-native-plugins.mjs` mirrors that same file into each
 * portable per-client plugin's `plugin/` directory, and copies this file
 * into `<client>/server/`. There the engine is `../plugin/mapping-rules.cjs`
 * and `../shared/` does not exist. Resolve either spelling so the service
 * starts in both layouts instead of crashing with ERR_MODULE_NOT_FOUND.
 */
const requireCjs = createRequire(import.meta.url);
function loadMappingEngine() {
  for (const rel of ["../shared/mapping-rules.cjs", "../plugin/mapping-rules.cjs"]) {
    try {
      return requireCjs(rel);
    } catch (error) {
      if (
        error.code !== "MODULE_NOT_FOUND" &&
        error.code !== "ERR_MODULE_NOT_FOUND"
      ) {
        throw error;
      }
    }
  }
  throw new Error(
    "mapping-rules engine not found (looked in ../shared/ and ../plugin/)",
  );
}
const engine = loadMappingEngine();

const MAX_REMOTE_BYTES = 512 * 1024;
const REMOTE_TIMEOUT_MS = 10_000;
const {
  builtinCaptureRules,
  builtinEventAtomMap,
  validateMappingRules,
} = engine;

/** Where the L1 rule file lives by default: <ASTRO_HOME>/mapping-rules.json. */
export function resolveRulesFile(environment = process.env, astroHome) {
  const configured = String(
    environment.ASTRO_MAPPING_RULES ||
      environment.MAPPING_RULES_FILE ||
      "",
  ).trim();
  if (configured) return resolve(configured);
  return resolve(astroHome || String(environment.ASTRO_HOME || ""), "mapping-rules.json");
}

function fingerprint(text) {
  return createHash("sha256").update(text).digest("hex");
}

function parseDocument(text) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (error) {
    return { ok: false, diagnostics: [{ path: "$", message: `JSON 解析失败：${error.message}` }] };
  }
  return { ...validateMappingRules(doc, text), doc };
}

/**
 * Read the L1 local rule file. Missing file is an empty layer, not an error.
 * Invalid file is reported with diagnostics and does NOT get applied.
 */
export function readLocalLayer(filePath) {
  let text;
  try {
    text = readFileSync(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      return { ok: true, layer: "local", present: false, doc: null, rules: [], source: { path: filePath } };
    }
    return { ok: false, error: `读取本地规则失败：${error.message}`, diagnostics: [] };
  }
  const validation = parseDocument(text);
  const stat = statSync(filePath);
  const meta = {
    path: filePath,
    mtime: stat.mtime.toISOString(),
    size: stat.size,
    sha256: fingerprint(text),
  };
  if (!validation.ok) {
    return { ok: false, error: "本地规则文件校验失败", diagnostics: validation.diagnostics, source: meta };
  }
  const rules = (validation.doc?.rules || []).map((rule) => ({ ...rule, layer: "local" }));
  return { ok: true, layer: "local", present: true, doc: validation.doc, rules, source: meta };
}

/**
 * Write the L1 file. Single writer = this service. Validate before writing so
 * an invalid doc never lands on disk (400 + diagnostics for the caller).
 */
export function writeLocalLayer(filePath, doc) {
  const text = typeof doc === "string" ? doc : JSON.stringify(doc, null, 2);
  const validation = parseDocument(text);
  if (!validation.ok) {
    return { ok: false, error: "规则文档校验失败", diagnostics: validation.diagnostics };
  }
  const written = `${text.trimEnd()}\n`;
  let parsed;
  try {
    writeFileSync(filePath, written, "utf8");
    parsed = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: `写入规则文件失败：${error.message}`, diagnostics: [] };
  }
  const stat = statSync(filePath);
  return {
    ok: true,
    source: {
      path: filePath,
      mtime: stat.mtime.toISOString(),
      size: stat.size,
      sha256: fingerprint(written),
    },
    doc: parsed,
  };
}

/** Resolve configured remote origins from config + environment. */
export function resolveRemoteOrigins(config, environment = process.env) {
  const fromConfig = config?.mapping?.remoteOrigins;
  const list = Array.isArray(fromConfig)
    ? fromConfig
    : String(environment.ASTRO_MAPPING_REMOTE_ORIGINS || "")
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
  return list;
}

export function resolveRemoteUrl(config, environment = process.env) {
  const fromConfig = config?.mapping?.remote;
  const url = String(
    environment.ASTRO_MAPPING_RULES_URL || (typeof fromConfig === "string" ? fromConfig : ""),
  ).trim();
  return url;
}

/**
 * SSRF guard: only http(s), explicit origin allowlist, no loopback / private /
 * link-local targets even when allowlisted (defence in depth).
 */
export function isAllowedRemoteUrl(rawUrl, origins) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "URL 解析失败" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, reason: "仅允许 http/https" };
  }
  if (url.protocol === "http:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
    // TLS only, except explicit loopback for local development.
    return { ok: false, reason: "远程规则仅允许 HTTPS" };
  }
  // URL.hostname keeps IPv6 brackets (`[::1]`); strip them for IP checks.
  const hostname = (url.hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  const isLoopback =
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    (isIP(hostname) === 4 && hostname.startsWith("127.")) ||
    (isIP(hostname) === 6 && hostname === "::1") ||
    hostname === "::1";
  if (isIP(hostname) || isLoopback || hostname.endsWith(".local")) {
    return { ok: false, reason: "拒绝回环或私有地址" };
  }
  const origin = url.origin;
  if (!Array.isArray(origins) || origins.length === 0) {
    return { ok: false, reason: "未配置 remoteOrigins allowlist，远程加载默认关闭" };
  }
  const allowed = origins.some((o) => {
    if (o === "*") return true;
    try {
      return new URL(o).origin === origin;
    } catch {
      return o === origin;
    }
  });
  if (!allowed) return { ok: false, reason: "origin 不在 allowlist" };
  return { ok: true, url };
}

/**
 * Fetch the L2 remote rule file. TLS-only, size and time bounded. Returns a
 * status object for every outcome so the UI can show why the layer is absent.
 */
export async function fetchRemoteLayer(config, environment = process.env, fetchImpl = fetch) {
  const url = resolveRemoteUrl(config, environment);
  if (!url) {
    return { ok: true, layer: "remote", present: false, status: "not-configured", reason: "未配置 mapping.remote" };
  }
  const origins = resolveRemoteOrigins(config, environment);
  const allowed = isAllowedRemoteUrl(url, origins);
  if (!allowed.ok) {
    return { ok: true, layer: "remote", present: false, source: { url }, status: "origin-denied", reason: allowed.reason };
  }
  let response;
  try {
    response = await fetchImpl(url, {
      signal: AbortSignal.timeout(REMOTE_TIMEOUT_MS),
      redirect: "error",
    });
  } catch (error) {
    return { ok: true, layer: "remote", present: false, source: { url }, status: "fetch-failed", reason: error.message };
  }
  if (!response.ok) {
    return { ok: true, layer: "remote", present: false, source: { url }, status: "fetch-failed", reason: `HTTP ${response.status}` };
  }
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > MAX_REMOTE_BYTES) {
    return { ok: false, error: "远程规则文件超过 512 KiB", diagnostics: [] };
  }
  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > MAX_REMOTE_BYTES) {
    return { ok: false, error: "远程规则文件超过 512 KiB", diagnostics: [] };
  }
  const validation = parseDocument(text);
  const meta = {
    url,
    fetchedAt: new Date().toISOString(),
    size: Buffer.byteLength(text, "utf8"),
    sha256: fingerprint(text),
    ruleCount: Array.isArray(validation.doc?.rules) ? validation.doc.rules.length : 0,
  };
  if (!validation.ok) {
    return { ok: true, layer: "remote", present: false, source: meta, status: "invalid", diagnostics: validation.diagnostics, error: "远程规则文档校验失败" };
  }
  const rules = (validation.doc.rules || []).map((rule) => ({ ...rule, layer: "remote" }));
  return { ok: true, layer: "remote", present: true, doc: validation.doc, rules, source: meta };
}

/** Origin + private-address guard. Mirrors the CORS allowlist discipline. */
export function isRemoteUrlAllowed(url, origins) {
  const result = isAllowedRemoteUrl(url, origins);
  return result.ok === false
    ? { ok: false, reason: result.reason }
    : { ok: true };
}

/**
 * Assemble all layers. Builtin capture data is always present; local/remote
 * rules are layered on top. Failures are reported in `layers[].error` rather
 * than thrown, so a broken remote never blocks the page.
 */
export function assembleLayers({ localLayer, remoteLayer }) {
  const layers = [
    {
      layer: "builtin",
      present: true,
      source: { kind: "builtin" },
      ruleCount: builtinCaptureRules().length,
    },
    summarizeLayer(localLayer),
    summarizeLayer(remoteLayer),
  ];
  const rules = [
    ...(localLayer?.ok && localLayer.present ? localLayer.rules : []),
    ...(remoteLayer?.ok && remoteLayer.present ? remoteLayer.rules : []),
  ];
  return {
    layers,
    rules,
    builtinEventAtomMap: builtinEventAtomMap(),
  };
}

function summarizeLayer(layer) {
  if (!layer) {
    return { layer: "unknown", present: false, status: "not-configured" };
  }
  const base = { layer: layer.layer, present: Boolean(layer.present), source: layer.source || null };
  if (!layer.ok) {
    return { ...base, status: "error", error: layer.error, diagnostics: layer.diagnostics || [] };
  }
  if (!layer.present) {
    return { ...base, status: layer.status || "not-configured", reason: layer.reason || null };
  }
  return { ...base, status: "loaded", ruleCount: (layer.rules || []).length };
}

export const mappingRulesEngine = engine;
