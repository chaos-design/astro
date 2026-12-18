import { defaultThemeOption, themeOptions, type Theme } from "@/config/app-config";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** Shared header control: the console and the standalone mapping page switch
 * the same persisted theme with the same glyphs and the same labels. */
export function ThemeSwitcher({
  theme,
  onChange,
}: {
  theme: Theme;
  onChange: (theme: Theme) => void;
}) {
  const activeTheme =
    themeOptions.find((option) => option.id === theme) || defaultThemeOption;
  const ActiveIcon = activeTheme.icon;

  return (
    // Sun/moon glyph plus a menu: no hover card. The `aria-label` still names
    // the current theme, which is the only part the icon cannot show.
    <Select value={theme} onValueChange={(value) => onChange(value as Theme)}>
      <SelectTrigger
        size="sm"
        className="theme-select"
        aria-label={`颜色主题：${activeTheme.label}`}
      >
        <SelectValue>
          <ActiveIcon />
        </SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" align="end">
        <SelectGroup>
          {themeOptions.map(({ id, label, icon: Icon }) => (
            <SelectItem key={id} value={id}>
              <Icon />
              {label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
