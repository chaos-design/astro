import React, {
  StrictMode,
  useCallback,
  useEffect,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import {
  Boxes,
  CircleHelp,
  Info,
  Orbit,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MappingRulesView } from "@/components/mapping-rules-view";
import type { MappingTableMode } from "@/components/mapping-rules-view";
import {
  MappingSearch,
  type MappingSearchEntry,
} from "@/components/mapping-search";
import { RepositoryLink } from "@/components/repo-link";
import { ThemeSwitcher } from "@/components/theme-switcher";
import {
  appDefaults,
  appVersion,
  legacyStorageKeys,
  storageKeys,
  type Theme,
} from "@/config/app-config";
import { agentOptions } from "@/config/atom-platforms";
import { mappingViewCopy } from "@/config/mapping-copy";
import { cn } from "@/lib/utils";
import {
  apiBaseStorageKey,
  joinApi,
  resolveApiBase,
} from "@/lib/api-base";
import {
  readStorageValue,
  writeStorageValue,
} from "@/lib/local-storage";
import "./styles.css";

type Notice = { id: number; message: string; tone: "info" | "error" };

const sources = agentOptions.map((option) => ({
  id: option.id,
  label: option.label,
}));

/**
 * Standalone mapping page: no trace stream, no canvas — only the rule
 * engine surface. It reuses the exact same view the fourth canvas tab renders,
 * so there is one editor and one rule engine, never two copies.
 */
function MappingPage() {
  const [apiBase] = useState(() => {
    const stored =
      typeof window === "undefined" ? "" : localStorage.getItem(apiBaseStorageKey) ?? "";
    const resolved = resolveApiBase({
      search: window.location.search,
      origin: window.location.origin,
      stored,
    });
    if (resolved.source === "param") {
      localStorage.setItem(apiBaseStorageKey, resolved.base);
    }
    return resolved.base;
  });
  const [notices, setNotices] = useState<Notice[]>([]);
  const [guideOpen, setGuideOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [source, setSourceState] = useState<string>(() => {
    // The console's "原子化规则" entry deep-links the selected agent
    // (`?agent=<id>`); open straight on that source when it is a known one,
    // otherwise keep the default.
    const fromUrl = new URLSearchParams(window.location.search).get("agent") || "";
    const match = sources.find((option) => option.id === fromUrl);
    return match ? match.id : sources[0]?.id || "opencode";
  });
  const setSource = useCallback((next: string) => {
    setSourceState(next);
    // Bidirectional link with ?agent=: a picker choice rewrites the query
    // string (replaceState — no history spam) so the URL stays shareable and
    // the agent label and the link always agree.
    const url = new URL(window.location.href);
    url.searchParams.set("agent", next);
    window.history.replaceState(null, "", url.toString());
  }, []);
  const [tableMode, setTableMode] = useState<MappingTableMode>("table");
  // Search results highlight a row; they never filter events out.
  const [highlight, setHighlight] = useState("");
  const [focusToken, setFocusToken] = useState(0);
  const [theme, setTheme] = useState<Theme>(
    () =>
      readStorageValue(
        window.localStorage,
        storageKeys.theme,
        appDefaults.theme,
        legacyStorageKeys.theme,
      ) as Theme,
  );

  const pushNotice = useCallback((message: string, tone: "info" | "error" = "info") => {
    const id = Date.now() + Math.random();
    setNotices((current) => [...current.slice(-2), { id, message, tone }]);
    window.setTimeout(
      () => setNotices((current) => current.filter((item) => item.id !== id)),
      tone === "error" ? 6000 : 3600,
    );
  }, []);

  // Same preference, same document flags as the console: a reader who picked
  // a theme there must not see the mapping page flash the other one.
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const resolved =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
      document.documentElement.dataset.theme = resolved;
      document.documentElement.classList.toggle("dark", resolved === "dark");
    };
    applyTheme();
    writeStorageValue(
      window.localStorage,
      storageKeys.theme,
      theme,
      legacyStorageKeys.theme,
    );
    media.addEventListener("change", applyTheme);
    return () => media.removeEventListener("change", applyTheme);
  }, [theme]);

  // The console's global search uses ⌘/Ctrl+K. The mapping page keeps the
  // same muscle memory instead of asking the reader to hunt for a new control.
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (
        event.key.toLocaleLowerCase() !== "k" ||
        (!event.metaKey && !event.ctrlKey)
      ) {
        return;
      }
      event.preventDefault();
      setSearchOpen((current) => !current);
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  // A search result sets the source/tab, then HIGHLIGHTS the matching row.
  // It never filters events out: `highlight` is a single row key (event or
  // atom), so the whole table stays visible and the reader sees the match in
  // context instead of a reduced list. No server state is touched.
  const handleSearchSelect = useCallback((entry: MappingSearchEntry) => {
    if (entry.kind === "source") {
      setSource(entry.value);
      setHighlight("");
    } else {
      setHighlight(entry.value);
      setTableMode(entry.mode);
    }
    setFocusToken((current) => current + 1);
  }, [setSource]);

  // The canvas uses this callback to overlay effective atoms on the trace; a
  // standalone page has no canvas, so the map is simply acknowledged.
  const onEffectiveMapChange = useCallback((_map: Record<string, string> | null) => {}, []);

  useEffect(() => {
    document.title = "ASTRO · 原子化规则";
  }, []);

  return (
    <div className="mapping-page">
      <header className="studio-header mapping-page__head">
        <div className="studio-brand">
          <span className="brand-mark">
            <Boxes />
          </span>
          <div className="studio-brand__copy">
            <span className="studio-brand__title">
              <strong>ASTRO</strong>
              <span className="studio-brand__version">{`v${appVersion}`}</span>
            </span>
            <small>ATOM MAPPING · 原子化规则配置</small>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mapping-page__back"
            aria-label="返回主控制台"
            onClick={() => {
              window.location.href = "./";
            }}
          >
            {/* A planet + orbit ring, not a generic back arrow: it reads as
             * "step back to the whole system" and fits the ASTRO brand. */}
            <Orbit aria-hidden="true" />
          </Button>
        </div>
        <div className="mapping-page__spacer" aria-hidden="true" />
        <div className="studio-header__actions mapping-page__actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn("history-search-trigger", searchOpen && "is-active")}
            aria-label="搜索规则配置"
            aria-haspopup="dialog"
            aria-expanded={searchOpen}
            onClick={() => setSearchOpen(true)}
          >
            <Search data-icon="inline-start" />
            <span>Search rules</span>
            <kbd aria-hidden="true">⌘ + K</kbd>
          </Button>
          <DropdownMenu open={guideOpen} onOpenChange={setGuideOpen}>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={cn("mapping-page__guide-trigger", guideOpen && "is-active")}
                aria-label="怎么用这个页面"
                aria-expanded={guideOpen}
              >
                <CircleHelp aria-hidden="true" />
                <span>使用指南</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="mapping-guide-dropdown">
              <DropdownMenuLabel className="mapping-guide-dropdown__title">
                {mappingViewCopy.guideTitle}
              </DropdownMenuLabel>
              <ol className="mapping-page__steps">
                {mappingViewCopy.guideSteps.map((step, index) => (
                  <li key={step.title}>
                    <span className="mapping-page__step-n">{index + 1}</span>
                    <div>
                      <strong>{step.title}</strong>
                      <p>{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="header-icon-group">
            <ThemeSwitcher theme={theme} onChange={setTheme} />
            <RepositoryLink />
          </div>
        </div>
      </header>

      {notices.length ? (
        <div className="mapping-page__notices" aria-live="polite">
          {notices.map((notice) => (
            <div
              className={cn("mapping-page__notice", `is-${notice.tone}`)}
              key={notice.id}
              role={notice.tone === "error" ? "alert" : "status"}
            >
              {notice.tone === "error" ? (
                <TriangleAlert size={14} aria-hidden="true" />
              ) : (
                <Info size={14} aria-hidden="true" />
              )}
              <span>{notice.message}</span>
              <button
                aria-label="关闭提示"
                className="mapping-page__notice-close"
                onClick={() =>
                  setNotices((current) => current.filter((item) => item.id !== notice.id))
                }
                type="button"
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <main className="mapping-page__body">
        <MappingRulesView
          apiBase={apiBase}
          joinApi={joinApi}
          focusToken={focusToken}
          highlight={highlight}
          sourceId={source}
          tableMode={tableMode}
          sources={sources}
          onNotice={pushNotice}
          onEffectiveMapChange={onEffectiveMapChange}
          onSourceChange={setSource}
          onTableModeChange={setTableMode}
        />
      </main>

      <MappingSearch
        open={searchOpen}
        onOpenChange={setSearchOpen}
        sources={sources}
        onSelect={handleSearchSelect}
      />
    </div>
  );
}

const root = document.getElementById("mapping-root");
if (!root) {
  throw new Error("Mapping root element was not found.");
}
createRoot(root).render(
  <StrictMode>
    <TooltipProvider>
      <MappingPage />
    </TooltipProvider>
  </StrictMode>,
);
