import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { readFileSync } from "node:fs";

const app = readFileSync(path.resolve(process.cwd(), "src/app.tsx"), "utf8");
const styles = readFileSync(path.resolve(process.cwd(), "src/styles.css"), "utf8");

test("agent picker and view switch sit in the header after the trace menu", () => {
  const controls = app.indexOf('className="studio-header__controls"');
  const menu = app.indexOf('label="追踪操作"');
  const picker = app.indexOf("<AgentSelect", controls);
  const switchAt = app.indexOf('className="canvas-view-switch"', controls);
  const actions = app.indexOf('className="studio-header__actions"', controls);
  assert.ok(controls > menu, "controls follow the trace menu");
  assert.ok(picker > controls && picker < switchAt, "picker leads the switch");
  assert.ok(switchAt < actions, "both stay in the header, before the actions");
  assert.match(app, /<div className="studio-header__controls">[\s\S]*<AgentSelect[\s\S]*canvas-view-switch[\s\S]*<\/div>/);
  assert.match(styles, /\.studio-header__controls \{[\s\S]*?grid-area: controls/);
});

test("stream facts live under the canvas title, not in the header banner", () => {
  const summary = app.indexOf('className="toolbar-summary');
  const stream = app.indexOf('className="toolbar-summary__stream"', summary);
  assert.ok(stream > summary, "stream line is inside the canvas summary");
  assert.doesNotMatch(app, /className="observer-banner"/);
  assert.doesNotMatch(styles, /\.observer-banner/);
  assert.match(styles, /\.toolbar-summary__stream \{[\s\S]*?font-family: var\(--font-mono\)/);
});

test("the guide button is part of the header's right icon group", () => {
  const group = app.indexOf('className="header-icon-group"');
  const guide = app.indexOf('label="原子与连线指南"', group);
  const settings = app.indexOf("<SettingsDialog", group);
  assert.ok(group >= 0 && guide > group && guide < settings, "guide leads the icon group");
  assert.equal(app.indexOf('label="原子与连线指南"'), guide);
});

test("header controls share one 28px shape and quiet active state", () => {
  assert.match(styles, /\.studio-header__controls > \* \{[\s\S]*?height: 28px/);
  assert.match(styles, /\.studio-header__controls \.canvas-view-switch > button\.is-active \{[\s\S]*?background: var\(--panel-hover\)/);
  assert.match(styles, /\.studio-header__controls \.canvas-view-switch > button\.is-active::after \{[\s\S]*?background: var\(--violet\)/);
});

test("guide trigger matches the other header icon controls on hover", () => {
  assert.match(app, /className=\{cn\("header-guide-trigger", guideOpen && "is-active"\)\}/);
  assert.match(styles, /\.header-guide-trigger \{[\s\S]*?border-color: transparent/);
  assert.match(styles, /\.header-guide-trigger:hover \{[\s\S]*?border-color: var\(--violet\)/);
  assert.match(styles, /\.header-guide-trigger:focus-visible \{[\s\S]*?outline: 2px solid/);
});

test("canvas summary is two lines with title and stream hierarchy", () => {
  assert.match(app, /className="toolbar-summary__title"/);
  assert.match(styles, /\.toolbar-summary__title \{[\s\S]*?align-items: baseline/);
  assert.match(styles, /\.toolbar-summary__title > strong \{[\s\S]*?color: var\(--text-strong/);
});

test("session code label is brightened like the branch badge", () => {
  assert.match(
    styles,
    /\.run-history__copy > code \{[\s\S]*?color: color-mix\(in srgb, var\(--teal\)/,
  );
});

test("picker hover shows a real violet border highlight", () => {
  assert.match(
    styles,
    /\.studio-header__controls \.platform-select:hover,[\s\S]*?border-color: var\(--violet\) !important;[\s\S]*?background: var\(--panel-hover\);/,
  );
  const hoverBlock = styles.slice(
    styles.indexOf(".studio-header__controls .platform-select:hover"),
    styles.indexOf(".studio-header__controls .canvas-view-switch"),
  );
  // The shadcn outline utility zeroes border-width after our rule, so the
  // width / style must be forced for the highlight to actually render.
  assert.match(hoverBlock, /border-width: 1px !important/);
  assert.match(hoverBlock, /box-shadow: 0 0 0 1px color-mix\(in srgb, var\(--violet\)/);
});

test("trace menu uses a sliders icon and path name is brightened", () => {
  const app = readFileSync(path.resolve(process.cwd(), "src/app.tsx"), "utf8");
  assert.match(app, /label="追踪操作"[\s\S]*?<SlidersHorizontal \/>/);
  assert.match(
    styles,
    /\.run-history__path-name \{[\s\S]*?color: color-mix\(in srgb, var\(--teal\)/,
  );
});
