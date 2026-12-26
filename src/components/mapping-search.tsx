import { Search, SearchX } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { getAtomPlatformConfig } from "@/config/atom-platforms";
import { canonicalEventNotes } from "@/config/mapping-copy";
import { cn } from "@/lib/utils";
import {
  ATOM_IDS,
  CANONICAL_EVENT_NAMES,
} from "../../shared/mapping-rules.ts";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";

export type MappingSearchEntry = {
  id: string;
  kind: "event" | "atom" | "source";
  title: string;
  description: string;
  /** Value handed back to the page: event name, atom id or source id. */
  value: string;
  /** Which left-column tab can show the selected result. */
  mode: "table" | "builtin";
};

type SearchableEntry = MappingSearchEntry & { haystack: string };

const kindLabels: Record<MappingSearchEntry["kind"], string> = {
  event: "规范事件",
  atom: "画布原子",
  source: "来源",
};

/**
 * Search dialog for the mapping page, modelled on the console's history
 * search: one input, arrow/enter navigation, and a result that jumps the
 * rule table to the right row instead of leaving the reader to hunt for it.
 */
export const MappingSearch = memo(function MappingSearch({
  open,
  onOpenChange,
  sources,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sources: ReadonlyArray<{ id: string; label: string }>;
  onSelect: (entry: MappingSearchEntry) => void;
}) {
  const [query, setQuery] = useState("");
  /** The kind chips filter which class of result is listed — never the
   * events on the page itself; picking a result still only highlights a row. */
  const [kindFilter, setKindFilter] = useState<"all" | MappingSearchEntry["kind"]>("all");
  const [focusedIndex, setFocusedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const entries = useMemo<SearchableEntry[]>(() => {
    const config = getAtomPlatformConfig();
    const atomEntries: SearchableEntry[] = ATOM_IDS.map((id) => {
      const atom = config.atoms.find((item) => item.id === id);
      const layer = config.layers.find(
        (item) => item.id === (atom?.layer ?? id),
      );
      const title = atom?.label ?? layer?.label ?? id;
      const description = atom?.description ?? layer?.description ?? id;
      return {
        id: `atom:${id}`,
        kind: "atom",
        title,
        description,
        value: id,
        mode: "builtin",
        haystack: `${id} ${title} ${description} ${atom?.key ?? ""}`.toLowerCase(),
      };
    });
    const eventEntries: SearchableEntry[] = CANONICAL_EVENT_NAMES.map((name) => {
      const note = canonicalEventNotes[name];
      return {
        id: `event:${name}`,
        kind: "event",
        title: name,
        description: note?.meaning ?? name,
        value: name,
        mode: "table",
        haystack: `${name} ${note?.category ?? ""} ${note?.meaning ?? ""}`.toLowerCase(),
      };
    });
    const sourceEntries: SearchableEntry[] = sources.map((source) => ({
      id: `source:${source.id}`,
      kind: "source",
      title: source.label,
      description: `来源 ID：${source.id}`,
      value: source.id,
      mode: "table",
      haystack: `${source.id} ${source.label} 来源 source`.toLowerCase(),
    }));
    return [...eventEntries, ...sourceEntries, ...atomEntries];
  }, [sources]);

  const needle = query.trim().toLowerCase();
  const results = useMemo(
    () =>
      entries
        .filter((entry) => (kindFilter === "all" ? true : entry.kind === kindFilter))
        .filter((entry) =>
          needle ? entry.haystack.includes(needle) : true,
        )
        .slice(0, 40),
    [entries, needle, kindFilter],
  );

  useEffect(() => {
    setFocusedIndex(0);
  }, [query, open, kindFilter]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector(".mapping-search__option.is-focused")
      ?.scrollIntoView({ block: "nearest" });
  }, [focusedIndex, open]);

  const commit = (entry: MappingSearchEntry) => {
    onSelect(entry);
    onOpenChange(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (results.length) setFocusedIndex((i) => (i + 1) % results.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length)
        setFocusedIndex((i) => (i - 1 + results.length) % results.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      setFocusedIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setFocusedIndex(Math.max(0, results.length - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const entry = results[focusedIndex];
      if (entry) {
        const { haystack: _haystack, ...selected } = entry;
        commit(selected);
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="mapping-search"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>搜索规则配置</DialogTitle>
          <DialogDescription>
            搜索规范事件、画布原子或来源，并跳转到对应配置
          </DialogDescription>
        </DialogHeader>
        <InputGroup className="mapping-search__input">
          <InputGroupAddon align="inline-start">
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            ref={inputRef}
            aria-label="搜索规则配置"
            placeholder="搜索规范事件、原子或来源"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={handleKeyDown}
          />
        </InputGroup>
        {/* The kind tag is a FILTER condition, not decoration: pick a class
         * to narrow the results, or leave 全部 to see events, atoms and
         * sources side by side. */}
        <div className="mapping-search__filters" role="group" aria-label="结果类型筛选">
          <button
            type="button"
            className={cn(
              "mapping-search__filter",
              kindFilter === "all" && "is-active",
            )}
            onClick={() => setKindFilter("all")}
          >
            全部
          </button>
          {(Object.keys(kindLabels) as Array<MappingSearchEntry["kind"]>).map((kind) => (
            <button
              key={kind}
              type="button"
              className={cn("mapping-search__filter", kindFilter === kind && "is-active")}
              onClick={() => setKindFilter((current) => (current === kind ? "all" : kind))}
            >
              {kindLabels[kind]}
            </button>
          ))}
        </div>
        <div className="mapping-search__meta">
          <span>{results.length} 个结果</span>
          <span>↑↓ 选择 · Enter 跳转 · Esc 关闭</span>
        </div>
        <div className="mapping-search__list" ref={listRef} role="listbox">
          {results.length === 0 ? (
            <p className="mapping-search__empty">
              <SearchX size={14} aria-hidden="true" />
              没有匹配“{query.trim()}”的配置
            </p>
          ) : (
            results.map((entry, index) => (
              <Button
                type="button"
                key={entry.id}
                role="option"
                aria-selected={index === focusedIndex}
                variant="ghost"
                className={cn(
                  "mapping-search__option",
                  index === focusedIndex && "is-focused",
                )}
                onMouseMove={() => setFocusedIndex(index)}
                onClick={() => {
                  const { haystack: _haystack, ...selected } = entry;
                  commit(selected);
                }}
              >
                <span className="mapping-search__kind">{kindLabels[entry.kind]}</span>
                <span className="mapping-search__copy">
                  <strong>{entry.title}</strong>
                  <small>{entry.description}</small>
                </span>
              </Button>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
});
