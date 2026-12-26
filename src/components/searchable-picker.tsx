import { ChevronDown, Search } from "lucide-react";
import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type SearchableOption = {
  id: string;
  label: string;
  icon?: ReactNode;
  /** A trailing dot: "running right now" in the console, a marked entry elsewhere. */
  live?: boolean;
};

/**
 * One searchable dropdown for every long option list in the app. The console's
 * agent switcher and the mapping page's source switcher are the same control:
 * a trigger showing the current icon + label, a searchable popover, arrow /
 * home / end / enter navigation, and no native <select> to theme. Callers only
 * supply options and labels; the interaction lives here exactly once.
 */
export const SearchablePicker = memo(function SearchablePicker({
  align = "end",
  ariaLabel,
  className,
  contentClassName,
  emptyLabel = (query) => `没有匹配“${query}”的选项`,
  onChange,
  options,
  placeholder = "搜索名称或 ID",
  searchLabel = "搜索选项",
  value,
}: {
  align?: "start" | "center" | "end";
  ariaLabel: string;
  className?: string;
  contentClassName?: string;
  emptyLabel?: (query: string) => string;
  onChange: (value: string) => void;
  options: ReadonlyArray<SearchableOption>;
  placeholder?: string;
  searchLabel?: string;
  value: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [focusedIndex, setFocusedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const listId = useId();

  const selected = options.find((option) => option.id === value);
  const filteredOptions = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(needle) ||
        option.id.toLowerCase().includes(needle),
    );
  }, [options, query]);

  useEffect(() => {
    setFocusedIndex(0);
  }, [query, open]);

  // A switch or an outside change always closes the picker. Selecting an
  // option already closes it, but a shell re-render could land while the
  // popover animates out and leave `open` true with no panel on screen.
  useEffect(() => {
    setOpen(false);
  }, [value]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector(".searchable-picker__option.is-focused")
      ?.scrollIntoView({ block: "nearest" });
  }, [focusedIndex, open]);

  const moveFocus = (delta: number) => {
    if (!filteredOptions.length) return;
    setFocusedIndex(
      (current) =>
        (current + delta + filteredOptions.length) % filteredOptions.length,
    );
  };

  const commit = (option: SearchableOption) => {
    onChange(option.id);
    setOpen(false);
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveFocus(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveFocus(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      setFocusedIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setFocusedIndex(Math.max(0, filteredOptions.length - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = filteredOptions[focusedIndex];
      if (option) commit(option);
    }
    // Escape closes the popover through Radix.
  };

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (nextOpen) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn("searchable-picker", className)}
          aria-label={ariaLabel}
          aria-haspopup="listbox"
          aria-expanded={open}
        >
          {selected?.icon}
          <span>{selected?.label ?? value}</span>
          <ChevronDown aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        className={cn("searchable-picker__popover", contentClassName)}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <InputGroup className="searchable-picker__search">
          <InputGroupAddon align="inline-start">
            <Search aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            ref={inputRef}
            aria-label={searchLabel}
            aria-controls={listId}
            placeholder={placeholder}
            role="combobox"
            aria-expanded={open}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={handleSearchKeyDown}
          />
        </InputGroup>
        {filteredOptions.length === 0 ? (
          <p className="searchable-picker__empty">
            {emptyLabel(query.trim())}
          </p>
        ) : (
          <div
            className="searchable-picker__list"
            id={listId}
            ref={listRef}
            role="listbox"
            aria-label={ariaLabel}
          >
            {filteredOptions.map((option, index) => (
              <button
                type="button"
                key={option.id}
                role="option"
                aria-selected={option.id === value}
                className={cn(
                  "searchable-picker__option",
                  index === focusedIndex && "is-focused",
                  option.id === value && "is-selected",
                )}
                onMouseMove={() => setFocusedIndex(index)}
                onClick={() => commit(option)}
              >
                {option.icon}
                <span>{option.label}</span>
                {option.live ? (
                  <span
                    className="searchable-picker__live-dot"
                    role="img"
                    aria-label="有正在执行的消息"
                    title="有正在执行的消息"
                  />
                ) : null}
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
});
