import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react'

import type { ThemePreference } from '../lib/theme'

interface ThemeSelectorProps {
  preference: ThemePreference
  onChange: (preference: ThemePreference) => void
  name?: string
}

const THEME_OPTIONS: {
  value: ThemePreference
  label: string
  Icon: LucideIcon
}[] = [
  { value: 'light', label: 'Light theme', Icon: Sun },
  { value: 'dark', label: 'Dark theme', Icon: Moon },
  { value: 'system', label: 'System theme', Icon: Monitor },
]

export function ThemeSelector({
  preference,
  onChange,
  name = 'weatherroute-theme',
}: ThemeSelectorProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Color theme"
      className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-border bg-surface p-0.5"
    >
      {THEME_OPTIONS.map(({ value, label, Icon }) => {
        const active = preference === value
        return (
          <label
            key={value}
            title={label}
            className="relative inline-flex cursor-pointer"
          >
            <input
              type="radio"
              name={name}
              value={value}
              checked={active}
              onChange={() => onChange(value)}
              aria-label={label}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className={`inline-flex h-11 w-11 items-center justify-center rounded-md transition peer-focus-visible:ring-2 peer-focus-visible:ring-primary/40 ${
                active
                  ? 'bg-primary text-primary-foreground shadow-[0_1px_2px_rgb(11_21_38_/_0.16)]'
                  : 'text-muted hover:bg-soft hover:text-foreground'
              }`}
            >
              <Icon className="h-4 w-4" />
            </span>
          </label>
        )
      })}
    </div>
  )
}
