#!/usr/bin/env node
/**
 * Capture the documentation screenshots in docs/assets/ from a running
 * console, so a refresh is reproducible instead of a one-off manual job.
 *
 * Shots (all from the live service, default agent/session selection):
 *   astro-hero.png      the brand banner (astro-hero-banner.png) over a fresh
 *                       console capture, re-composed on every refresh
 *   astro-desktop.png   both side panels open, topology view (1600x800)
 *   history-search.png  the global history search dialog, with results
 *   perf-hud.png        the expanded performance HUD panel
 *
 * Requirements: a running local service (health must answer) and a Chrome
 * binary on this machine. Zero runtime dependencies: CDP speaks over a
 * plain WebSocket, which Node >= 22 provides globally.
 *
 *   node scripts/capture-doc-screenshots.mjs
 *   CHROME_BIN=/path/to/chrome ASTRO_URL=http://127.0.0.1:5678 ...
 */

import { spawn } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const projectDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const assetsDir = join(projectDir, "docs", "assets");

const ASTRO_URL = process.env.ASTRO_URL ?? "http://127.0.0.1:5678";
// The agent the main page scopes to. A fresh profile defaults to the first
// pinned agent, which may own no runs in the window — pick one that does.
const AGENT = process.env.ASTRO_SHOT_AGENT ?? "ZCode";
const CDP_PORT = Number(process.env.ASTRO_SHOT_CDP_PORT ?? 9399);
const CHROME_BIN =
  process.env.CHROME_BIN ??
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function healthOk() {
  try {
    const response = await fetch(`${ASTRO_URL}/api/health`);
    const body = await response.json();
    return response.ok && body.status === "ok";
  } catch {
    return false;
  }
}

function launchChrome() {
  const profile = mkdtempSync(join(tmpdir(), "astro-shot-"));
  const child = spawn(
    CHROME_BIN,
    [
      // `new` headless exposes a real `page` target over CDP; the legacy
      // `--headless` on current Chrome only ever answered with `other`
      // targets, so firstPageTarget polled out its 15s budget and the whole
      // capture silently no-opped. `--no-sandbox --disable-gpu` keep the
      // headless renderer from crashing its DevTools target on a fresh
      // (sandboxed) profile.
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      `--remote-debugging-port=${CDP_PORT}`,
      // Current Chrome refuses the CDP WebSocket (or answers no command) from
      // an unknown origin unless origins are explicitly allowed; without this
      // the socket opens but Page/Runtime/DOM.enable all hang.
      "--remote-allow-origins=*",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  return { child, profile };
}

async function firstPageTarget() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const targets = await response.json();
      const page = targets.find((target) => target.type === "page");
      if (page?.webSocketDebuggerUrl) {
        return page.webSocketDebuggerUrl;
      }
    } catch {
      // The DevTools endpoint is not up yet.
    }
    await sleep(150);
  }
  throw new Error(`Chrome DevTools never answered on port ${CDP_PORT}`);
}

/** Minimal CDP session: one message at a time, resolved by id. */
function openSession(webSocketUrl) {
  const socket = new WebSocket(webSocketUrl);
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener("message", (message) => {
    const parsed = JSON.parse(String(message.data));
    if (parsed.id && pending.has(parsed.id)) {
      const { resolve, reject } = pending.get(parsed.id);
      pending.delete(parsed.id);
      parsed.error ? reject(new Error(JSON.stringify(parsed.error))) : resolve(parsed.result);
    }
  });
  const open = new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", () => reject(new Error("CDP websocket error")));
  });
  const send = (method, params = {}) => {
    const id = ++nextId;
    const reply = new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    socket.send(JSON.stringify({ id, method, params }));
    return reply;
  };
  return {
    async ready() {
      await open;
      await send("Page.enable");
      await send("Runtime.enable");
      await send("DOM.enable");
    },
    send,
    close: () => socket.close(),
  };
}

/** Poll a page-side predicate through Runtime.evaluate. */
async function waitUntil(cdp, expression, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { result } = await cdp.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
    });
    if (result?.value) {
      return;
    }
    await sleep(200);
  }
  throw new Error(`timed out waiting for: ${expression}`);
}

async function evaluate(cdp, expression) {
  const { result } = await cdp.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
  });
  if (result?.description !== undefined && result.exceptionDetails) {
    throw new Error(`page evaluate failed: ${expression}`);
  }
  return result?.value;
}

async function setViewport(cdp, width, height, deviceScaleFactor = 1) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor,
    mobile: false,
  });
}

async function click(cdp, selector) {
  const ok = await evaluate(
    cdp,
    `(document.querySelector(${JSON.stringify(selector)})?.click(), !!document.querySelector(${JSON.stringify(selector)}))`,
  );
  if (!ok) {
    throw new Error(`cannot click: ${selector}`);
  }
}

/** Click an element a page-side expression resolves (the Clear button, …). */
async function clickElement(cdp, elementExpression) {
  const ok = await evaluate(
    cdp,
    `(() => { const el = ${elementExpression}; if (!el) return false; el.click(); return true; })()`,
  );
  if (!ok) {
    throw new Error(`cannot click: ${elementExpression}`);
  }
}

/**
 * Radix layers (dropdown triggers) don't reliably open on a bare synthetic
 * click; a full pointer sequence at the element's centre does. The argument
 * is a page-side expression that resolves the element.
 */
async function pointerClick(cdp, elementExpression) {
  const ok = await evaluate(
    cdp,
    `(() => {
      const el = ${elementExpression};
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const opts = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
      el.dispatchEvent(new MouseEvent('click', opts));
      return true;
    })()`,
  );
  if (!ok) {
    throw new Error(`cannot pointer-click: ${elementExpression}`);
  }
}

async function typeKey(cdp, { key, code = "", modifiers = 0 }) {
  await cdp.send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key,
    code,
    modifiers,
  });
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key,
    code,
    modifiers,
  });
}

async function capture(cdp, file, clip) {
  const params = { format: "png" };
  if (clip) {
    params.clip = { ...clip, scale: 1 };
  }
  const { data } = await cdp.send("Page.captureScreenshot", params);
  const buffer = Buffer.from(data, "base64");
  writeFileSync(join(assetsDir, file), buffer);
  console.log(`wrote docs/assets/${file}`);
  return buffer;
}

/** PNG IHDR carries width at 16 and height at 20, both big-endian. */
function pngSize(buffer) {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

// The hero is a re-composition, not a re-shot: the brand banner stays a
// design asset (`docs/assets/astro-hero-banner.png`, extracted once from the
// original hero), and every refresh swaps the embedded screenshot for a
// fresh capture. Geometry below matches the original 1600x800 composition.
const HERO_BG = "#070a11";
const HERO_EMBED_WIDTH = 1472;
const HERO_BOTTOM_PAD = 38;

async function composeHero(cdp, embed) {
  const bannerPath = join(assetsDir, "astro-hero-banner.png");
  if (!existsSync(bannerPath)) {
    throw new Error(
      `Missing the brand banner ${bannerPath}; restore it before re-shooting the hero.`,
    );
  }
  const banner = readFileSync(bannerPath);
  const bannerSize = pngSize(banner);
  const embedSize = pngSize(embed);
  const embedHeight = Math.round((embedSize.height * HERO_EMBED_WIDTH) / embedSize.width);
  const totalHeight = bannerSize.height + embedHeight + HERO_BOTTOM_PAD;

  // Compose on a throwaway file:// page: the images resolve without any
  // data-URL argument that would overflow the CDP payload limit.
  const dir = mkdtempSync(join(tmpdir(), "astro-hero-"));
  try {
    writeFileSync(join(dir, "banner.png"), banner);
    writeFileSync(join(dir, "embed.png"), embed);
    writeFileSync(
      join(dir, "hero.html"),
      `<!doctype html><html><head><meta charset="utf-8"><style>
        body { margin: 0; background: ${HERO_BG}; }
        img { display: block; }
        .embed { margin: 0 auto; width: ${HERO_EMBED_WIDTH}px; border-radius: 10px; }
      </style></head><body>
        <img src="banner.png">
        <img class="embed" src="embed.png">
      </body></html>`,
    );
    await setViewport(cdp, 1600, totalHeight);
    await cdp.send("Page.navigate", { url: `file://${dir}/hero.html` });
    await waitUntil(
      cdp,
      "document.querySelector('.embed')?.complete === true",
    );
    await sleep(300);
    await capture(cdp, "astro-hero.png");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  if (!(await healthOk())) {
    console.error(`The local service at ${ASTRO_URL} did not answer /api/health.`);
    console.error("Start it first (pnpm start, or an installed astro-trace serve).");
    process.exitCode = 1;
    return;
  }

  const { child, profile } = launchChrome();
  try {
    const webSocketUrl = await firstPageTarget();
    const cdp = openSession(webSocketUrl);
    await cdp.ready();

    // A fresh profile: no persisted view/panel/position preferences, so every
    // shot shows the documented defaults. The wide viewport comes first: at a
    // narrow default window the responsive layout collapses the side panels.
    await setViewport(cdp, 1600, 1000);
    await cdp.send("Page.navigate", { url: `${ASTRO_URL}/` });
    await waitUntil(
      cdp,
      "document.querySelector('.studio-workspace') !== null",
      30_000,
    );
    // Give the projection and the canvas layout time to settle.
    await sleep(2500);

    // Scope the console to an agent that actually owns runs in the window,
    // like a reader would: the picker opens a searchable popover (a Radix
    // layer: open it with a pointer sequence, not a bare click).
    await pointerClick(cdp, 'document.querySelector(\'.platform-select[aria-label="切换智能体平台"]\')');
    await waitUntil(cdp, "document.querySelector('.searchable-picker__list') !== null");
    await sleep(400);
    await clickElement(
      cdp,
      `[...document.querySelectorAll('.searchable-picker__option')].find((el) => el.textContent?.includes(${JSON.stringify(AGENT)}))`,
    );
    await waitUntil(
      cdp,
      "document.querySelectorAll('.run-history__copy').length > 0",
      30_000,
    );
    // The scope change re-subscribes the stream and lands the selection on
    // the newest atom; let the canvas settle before any shot.
    await sleep(3000);

    // --- astro-desktop: panels open, topology view ----------------------
    await setViewport(cdp, 1600, 800);
    await click(cdp, '.canvas-view-switch [aria-label="拓扑视图"]');
    // Topology lays out on the next frames after the view switch.
    await sleep(3000);
    const desktopShot = await capture(cdp, "astro-desktop.png");

    // --- astro-hero: the brand banner over the fresh desktop capture ----
    await composeHero(cdp, desktopShot);

    // The composition navigated to a throwaway file:// page; go back to the
    // console before the next shot. The dialog scoping below re-selects the
    // agent on its own, so a plain reload is enough here.
    await setViewport(cdp, 1600, 1000);
    await cdp.send("Page.navigate", { url: `${ASTRO_URL}/` });
    await waitUntil(
      cdp,
      "document.querySelector('.studio-workspace') !== null",
      30_000,
    );
    await sleep(2500);

    // --- history-search: open the dialog, reset the seeded filters, and
    //    filter to a query the window actually carries -------------------
    await setViewport(cdp, 1600, 1000);
    // The shortcut is Cmd/Ctrl+K on the window; the dialog focuses its box.
    await typeKey(cdp, { key: "k", code: "KeyK", modifiers: 2 /* Control */ });
    await waitUntil(cdp, "document.querySelector('.history-search input') !== null");
    // Scope the Agent filter to one platform instead of Clearing: the rows
    // then read as captured data (like the documented ZCode rows), not as
    // the session that is capturing the screenshot itself. The trigger is a
    // Radix layer: open it with a pointer sequence.
    await pointerClick(
      cdp,
      "[...document.querySelectorAll('.history-search__filter')].find((b) => b.textContent?.startsWith('Agent'))",
    );
    await waitUntil(
      cdp,
      "document.querySelectorAll('.history-search__filter-menu [data-platform]').length > 0",
    );
    await sleep(300);
    const agentOption = await evaluate(
      cdp,
      `(() => {
        const item = [...document.querySelectorAll('.history-search__filter-menu [data-platform]')].find((el) => el.textContent?.includes(${JSON.stringify(AGENT)}));
        // Toggling an already-seeded filter off would un-scope the results.
        if (item && item.getAttribute('data-state') !== 'checked') item.click();
        return !!item;
      })()`,
    );
    if (!agentOption) {
      throw new Error(`the dialog's Agent filter has no ${AGENT} option`);
    }
    // The checkbox menu stays open; Escape closes only the menu layer.
    await typeKey(cdp, { key: "Escape", code: "Escape", modifiers: 0 });
    const query = process.env.ASTRO_SHOT_QUERY ?? "pnpm";
    await cdp.send("Input.insertText", { text: query });
    await waitUntil(cdp, "document.querySelectorAll('.history-search__result').length >= 5");
    await sleep(800);
    await capture(cdp, "history-search.png");

    // Back to a clean page, then arm the HUD preference before mount.
    await setViewport(cdp, 1600, 1000);
    await cdp.send("Page.navigate", { url: `${ASTRO_URL}/` });
    await waitUntil(
      cdp,
      "document.querySelector('.studio-workspace') !== null",
      30_000,
    );
    await evaluate(
      cdp,
      "localStorage.setItem('ASTROX_PERF_HUD', '1')",
    );
    // The preference is read at mount; reload so the HUD mounts.
    await cdp.send("Page.navigate", { url: `${ASTRO_URL}/` });
    await waitUntil(cdp, "document.getElementById('astro-perf-hud') !== null");
    await setViewport(cdp, 1600, 1100, 2);
    await sleep(1500);
    // Expand the panel (the pill toggles it open).
    await click(cdp, ".astro-perf-hud__toggle");
    await waitUntil(
      cdp,
      "document.getElementById('astro-perf-hud-panel')?.children?.length > 0",
    );
    await sleep(800);
    const rect = await evaluate(
      cdp,
      `(() => {
        const panel = document.getElementById('astro-perf-hud-panel');
        const pill = document.querySelector('.astro-perf-hud__toggle');
        const a = panel.getBoundingClientRect();
        const b = pill ? pill.getBoundingClientRect() : a;
        const x = Math.min(a.left, b.left) - 12;
        const y = Math.min(a.top, b.top) - 12;
        const right = Math.max(a.right, b.right) + 12;
        const bottom = Math.max(a.bottom, b.bottom) + 12;
        return { x, y, width: right - x, height: bottom - y };
      })()`,
    );
    await capture(
      cdp,
      "perf-hud.png",
      rect,
    );
    cdp.close();
  } finally {
    child.kill();
    await sleep(300);
    rmSync(profile, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
