import { useEffect, useState } from "react";

/** The placeholder `renderMarkdownPreview` emits for a ```mermaid fence. */
export const MERMAID_PLACEHOLDER_SELECTOR = "pre.md-mermaid";

type MermaidApi = typeof import("mermaid")["default"];

let mermaidModule: Promise<MermaidApi> | undefined;

function loadMermaid(): Promise<MermaidApi> {
  // The console loads Mermaid only when a captured markdown actually contains
  // a diagram; the parser and the rest of the preview stay in the main bundle.
  mermaidModule ??= import("mermaid").then((module) => module.default);
  return mermaidModule;
}

function readTheme(): string {
  if (typeof document === "undefined") {
    return "dark";
  }
  return document.documentElement.dataset.theme || "dark";
}

function configureMermaid(mermaid: MermaidApi, theme: string): void {
  // Captured text is untrusted, so a fenced definition must not be able to
  // raise its own trust level through a `%%{init: …}%%` directive.
  const styles = getComputedStyle(document.documentElement);
  const color = (name: string, fallback: string) =>
    styles.getPropertyValue(name).trim() || fallback;
  mermaid.initialize({
    startOnLoad: false,
    theme: "base",
    securityLevel: "strict",
    // Mermaid applies `secure` before parsing directives; these keys must
    // stay under the console's control, not the captured diagram's.
    secure: [
      "secure",
      "securityLevel",
      "startOnLoad",
      "theme",
      "themeVariables",
      "maxTextSize",
    ],
    maxTextSize: 250000,
    themeVariables: {
      background: color("--bg", "#07090e"),
      primaryColor: color("--panel-raised", "#11151f"),
      primaryTextColor: color("--text-strong", "#f8fafc"),
      primaryBorderColor: color("--line-bright", "#343d52"),
      lineColor: color("--blue", "#60a5fa"),
      secondaryColor: color("--panel-hover", "#171c27"),
      tertiaryColor: color("--panel", "#0c0f16"),
      textFillColor: color("--text", "#dbe5f2"),
      mainBkg: color("--panel-raised", "#11151f"),
      nodeBorder: color("--line-bright", "#343d52"),
      clusterBkg: color("--panel", "#0c0f16"),
      clusterBorder: color("--line", "#202636"),
      titleColor: color("--text-strong", "#f8fafc"),
      edgeLabelBackground: color("--panel", "#0c0f16"),
    },
    flowchart: { htmlLabels: false, curve: "linear" },
  });
  configuredTheme = theme;
}

let configuredTheme = "";
let mermaidSeq = 0;
let renderQueue: Promise<unknown> = Promise.resolve();

/**
 * Mermaid v11 uses the render id as a DOM id for a temporary target and is
 * not safe under overlapping calls. Serialize every diagram through one
 * module-level queue, with globally unique ids, so cards rendered on the
 * same tick cannot corrupt each other's SVG.
 */
function renderDiagram(definition: string, theme: string): Promise<string> {
  const task = renderQueue.then(async () => {
    const mermaid = await loadMermaid();
    if (configuredTheme !== theme) {
      configureMermaid(mermaid, theme);
    }
    const id = `astro-mermaid-${++mermaidSeq}`;
    const result = await mermaid.render(id, definition);
    return typeof result === "string" ? result : (result.svg ?? "");
  });
  // Keep the chain alive when one diagram fails; the queue still drains.
  renderQueue = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}

function errorDiagram(definition: string): HTMLDivElement {
  const container = document.createElement("div");
  container.className = "mermaid-diagram md-mermaid--error";
  const source = document.createElement("pre");
  source.textContent = definition;
  container.append(source);
  return container;
}

async function resolveMermaidHtml(html: string, theme: string): Promise<string> {
  if (typeof document === "undefined") {
    return html;
  }
  const root = document.createElement("div");
  root.innerHTML = html;
  const placeholders = [...root.querySelectorAll(MERMAID_PLACEHOLDER_SELECTOR)];
  if (!placeholders.length) {
    return html;
  }
  for (const placeholder of placeholders) {
    const definition = placeholder.textContent ?? "";
    let container: HTMLDivElement;
    try {
      const svg = await renderDiagram(definition, theme);
      if (svg) {
        container = document.createElement("div");
        container.className = "mermaid-diagram";
        container.innerHTML = svg;
      } else {
        container = errorDiagram(definition);
      }
    } catch (error) {
      console.error("mermaid render failed", error);
      container = errorDiagram(definition);
    }
    placeholder.replaceWith(container);
  }
  return root.innerHTML;
}

interface ResolvedHtml {
  html: string;
  theme: string;
  value: string;
}

/**
 * Resolve the Mermaid placeholders in a sanitized Markdown HTML string.
 * The synchronous render stays the source of truth; this hook only replaces
 * diagram placeholders in the browser, and re-renders them when the console
 * theme changes so the inline SVG colours keep matching the surrounding UI.
 */
export function useMermaidHtml(html: string): string {
  const [theme, setTheme] = useState(readTheme);
  const [resolved, setResolved] = useState<ResolvedHtml | null>(null);
  const value =
    resolved?.html === html && resolved.theme === theme ? resolved.value : html;

  useEffect(() => {
    if (typeof MutationObserver === "undefined") {
      return;
    }
    const observer = new MutationObserver(() => setTheme(readTheme()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (resolved?.html === html && resolved.theme === theme) {
      return;
    }
    let cancelled = false;
    void resolveMermaidHtml(html, theme).then(
      (next) => {
        if (!cancelled) {
          setResolved({ html, theme, value: next });
        }
      },
      (error) => {
        console.error("mermaid preview failed", error);
        if (!cancelled) {
          setResolved({ html, theme, value: html });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [html, theme, resolved]);

  return value;
}
