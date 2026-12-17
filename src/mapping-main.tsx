import React, { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ExternalLink, Info, TriangleAlert, X } from "lucide-react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MappingRulesView } from "@/components/mapping-rules-view";
import { agentOptions } from "@/config/atom-platforms";
import { cn } from "@/lib/utils";
import {
  apiBaseStorageKey,
  corsHint,
  joinApi,
  resolveApiBase,
} from "@/lib/api-base";
import "./styles.css";

type Notice = { id: number; message: string; tone: "info" | "error" };

const sources = agentOptions.map((option) => ({
  id: option.id,
  label: option.label,
}));

/** Standalone mapping page: no trace stream, no canvas — only the rule
 * engine surface. It reuses the exact same view the fourth canvas tab renders,
 * so there is one editor and one rule engine, never two copies. */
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

  const pushNotice = useCallback((message: string, tone: "info" | "error" = "info") => {
    const id = Date.now() + Math.random();
    setNotices((current) => [...current.slice(-2), { id, message, tone }]);
    window.setTimeout(
      () => setNotices((current) => current.filter((item) => item.id !== id)),
      tone === "error" ? 6000 : 3600,
    );
  }, []);

  // The canvas uses this callback to overlay effective atoms on the trace; a
  // standalone page has no canvas, so the map is simply acknowledged.
  const onEffectiveMapChange = useCallback((_map: Record<string, string> | null) => {}, []);

  useEffect(() => {
    document.title = "ASTRO · 原子化规则";
  }, []);

  return (
    <div className="mapping-page">
      <header className="mapping-page__head">
        <div className="mapping-page__brand">
          <span className="mapping-page__logo">ASTRO</span>
          <span className="mapping-page__title">原子化规则</span>
          <span className="mapping-page__tag">独立配置页</span>
        </div>
        <div className="mapping-page__links">
          <a href="./" title="返回主控制台">
            返回控制台 <ExternalLink size={13} aria-hidden="true" />
          </a>
          <span className="mapping-page__api" title="数据来源：本机 ASTRO 服务">
            {apiBase || "同源"}
          </span>
        </div>
      </header>

      <details className="mapping-page__guide" open>
        <summary>
          <Info size={14} aria-hidden="true" />
          <strong>怎么用这个页面？</strong>
          <span>三步看懂并自定义「宿主事件 → 规范事件 → 画布原子」的映射</span>
        </summary>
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
              <strong>改一条规则</strong>：切到「规则编辑」，用表单或 JSON 增删规则，例如把某个事件指向别的原子。
              填完先在底部「试算」填入示例 payload 验证落点，再点「保存到本地文件」。
              文件写在 <code>ASTRO_HOME/mapping-rules.json</code>，保存后主控制台投影立即按新规则渲染。
            </div>
          </li>
          <li>
            <span className="mapping-page__step-n">3</span>
            <div>
              <strong>看来源与诊断</strong>：右栏列出三层规则各自的加载状态、来源路径 / URL、规则数与校验诊断。
              远程层默认关闭，需服务端配置 <code>mapping.remote</code>。规则只改变事件落点，<strong>不改变运行状态</strong>。
            </div>
          </li>
        </ol>
      </details>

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
          sources={sources}
          onNotice={pushNotice}
          onEffectiveMapChange={onEffectiveMapChange}
        />
      </main>

      <footer className="mapping-page__foot">
        本地服务需为 <code>0.0.11</code> 及以上才支持保存 / 试算；旧版本仅可查看内置规则表。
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
