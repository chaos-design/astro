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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { MappingRulesView } from "@/components/mapping-rules-view";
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
  corsHint,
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

        <div className="mapping-page__tools">
          <InputGroup className="mapping-page__search">
            <InputGroupAddon align="inline-start">
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              aria-label="搜索事件或原子"
              placeholder="搜索事件 / 原子 / 来源"
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setQuery("");
              }}
            />
            {query ? (
              <InputGroupAddon align="inline-end">
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => setQuery("")}
                >
                  <X aria-hidden="true" />
                </button>
              </InputGroupAddon>
            ) : null}
          </InputGroup>
          <span className="mapping-page__api" title="数据来源：本机 ASTRO 服务">
            {apiBase || "同源"}
          </span>
        </div>

        <div className="studio-header__actions mapping-page__actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn("mapping-page__guide-trigger", guideOpen && "is-active")}
            aria-label="怎么用这个页面"
            aria-pressed={guideOpen}
            onClick={() => setGuideOpen(true)}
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

      <Sheet open={guideOpen} onOpenChange={setGuideOpen}>
        <SheetContent className="mapping-guide">
          <SheetHeader>
            <SheetTitle>怎么用这个页面？</SheetTitle>
            <SheetDescription>
              三步看懂并自定义「宿主事件 → 规范事件 → 画布原子」的映射
            </SheetDescription>
          </SheetHeader>
          <ol className="mapping-page__steps">
            <li>
              <span className="mapping-page__step-n">1</span>
              <div>
                <strong>选来源、看规则</strong>：左栏顶部下拉选一个来源（如 Claude / OpenCode），下方「规则表」列出每个规范事件落到哪个原子。
                每行末尾的徽标表示规则来自哪一层：<em className="layer-builtin">内置</em>（灰色，随程序自带）、
                <em className="layer-local">本地文件</em>（青色，你写的）、<em className="layer-remote">远程 URL</em>（紫色，服务端拉取）。
              </div>
            </li>
            <li>
              <span className="mapping-page__step-n">2</span>
              <div>
                <strong>改一条规则</strong>：中栏点「新增规则」，在表单里选「事件 → 目标原子」，先在底部「试算」填入示例 payload 验证落点，再点「保存到本地文件」。
                文件写在 <code>ASTRO_HOME/mapping-rules.json</code>，保存后主控制台投影立即按新规则渲染。
              </div>
            </li>
            <li>
              <span className="mapping-page__step-n">3</span>
              <div>
                <strong>看来源与诊断</strong>：右栏列出三层规则各自的加载状态、来源路径 / URL、规则数与校验诊断。
                左栏「内置配置」可直接查看随程序自带的事件落点与采集规则。远程层默认关闭，需服务端配置 <code>mapping.remote</code>。规则只改变事件落点，<strong>不改变运行状态</strong>。
              </div>
            </li>
          </ol>
        </SheetContent>
      </Sheet>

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
          query={query}
          sources={sources}
          onNotice={pushNotice}
          onEffectiveMapChange={onEffectiveMapChange}
        />
      </main>

      <footer className="mapping-page__foot">
        保存 / 试算需要新版本地服务（旧版仅可查看内置规则表）；若操作提示“服务过旧”，重启本地服务后再试。
        跨源部署时请在服务端设置 <code>{corsHint(window.location.origin)}</code>。
      </footer>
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
