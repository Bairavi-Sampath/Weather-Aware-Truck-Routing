import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react'

import type { ThemePreference } from '../lib/theme'

interface ThemeSelectorProps {
  preference: ThemePreference
  onChange: (preference: ThemePreference) => void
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

export function ThemeSelector({ preference, onChange }: ThemeSelectorProps) {
  return (
    <div
      role="radiogroup"
      aria-label="Color theme"
      className="inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-border bg-surface p-0.5 shadow-sm"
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
              name="weatherroute-theme"
              value={value}
              checked={active}
              onChange={() => onChange(value)}
              aria-label={label}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition peer-focus-visible:ring-2 peer-focus-visible:ring-primary/50 ${
                active
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted hover:bg-soft hover:text-foreground'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
            </span>
          </label>
        )
      })}
    </div>
  )
}
