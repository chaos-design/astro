import React, {
  StrictMode,
  useCallback,
  useEffect,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowLeft,
  Boxes,
  CircleHelp,
  Info,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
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
  const [query, setQuery] = useState("");
  const [guideOpen, setGuideOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [source, setSource] = useState<string>(sources[0]?.id || "opencode");
  const [tableMode, setTableMode] = useState<MappingTableMode>("table");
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

  // A search result selects the matching source/tab and bumps the token that
  // scrolls the rule table to the row. No server state is touched.
  const handleSearchSelect = useCallback((entry: MappingSearchEntry) => {
    if (entry.kind === "source") {
      setSource(entry.value);
      setQuery("");
    } else {
      setQuery(entry.value);
      setTableMode(entry.mode);
    }
    setFocusToken((current) => current + 1);
  }, []);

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
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn("mapping-page__guide-trigger", guideOpen && "is-active")}
            aria-label="怎么用这个页面"
            aria-expanded={guideOpen}
            aria-controls="mapping-guide"
            onClick={() => setGuideOpen((current) => !current)}
          >
            <CircleHelp aria-hidden="true" />
            <span>使用指南</span>
          </Button>
          <div className="header-icon-group">
            <ThemeSwitcher theme={theme} onChange={setTheme} />
            <RepositoryLink />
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
              <ArrowLeft aria-hidden="true" />
            </Button>
          </div>
        </div>
      </header>

      {guideOpen ? (
        <section className="mapping-guide" id="mapping-guide" aria-label="使用指南">
          <div className="mapping-guide__head">
            <div>
              <strong>怎么用这个页面？</strong>
              <span>三步看懂并自定义「宿主事件 → 规范事件 → 画布原子」的映射</span>
            </div>
            <button
              type="button"
              aria-label="收起使用指南"
              onClick={() => setGuideOpen(false)}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
          <ol className="mapping-page__steps">
            <li>
              <span className="mapping-page__step-n">1</span>
              <div>
                <strong>选来源、看规则</strong>：左栏顶部下拉选一个来源（如 Claude / OpenCode），「规则表」列出每个规范事件落到哪个原子；事件下方写有释义，右上角搜索（⌘ + K）可直接定位。
                行末徽标表示规则层级：<em className="layer-builtin">内置</em>（灰色，随程序自带）、<em className="layer-local">本地文件</em>（青色，你写的）、<em className="layer-remote">远程 URL</em>（紫色，服务端拉取）。
              </div>
            </li>
            <li>
              <span className="mapping-page__step-n">2</span>
              <div>
                <strong>改一条规则</strong>：中栏点「新增规则」，按 1 触发事件 → 2 目标原子 → 3 作用范围 填写；节点配置预览会显示所选原子的说明、输入与输出。
                用底部「试算」验证落点，再点「保存到本地文件」，文件写在 <code>ASTRO_HOME/mapping-rules.json</code>。
              </div>
            </li>
            <li>
              <span className="mapping-page__step-n">3</span>
              <div>
                <strong>看来源与诊断</strong>：右栏列出三层规则的加载状态、来源路径 / URL、规则数与校验诊断。
                左栏「内置配置」可查看内置事件落点、采集规则与对应节点配置；远程层默认关闭，需服务端配置 <code>mapping.remote</code>。规则只改变事件落点，<strong>不改变运行状态</strong>。
              </div>
            </li>
          </ol>
        </section>
      ) : null}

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
          query={query}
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
