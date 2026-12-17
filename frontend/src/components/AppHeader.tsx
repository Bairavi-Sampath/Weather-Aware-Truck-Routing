import {
  BookOpen,
  Clock3,
  CloudSun,
  House,
  Route,
  type LucideIcon,
} from 'lucide-react'

import { NAV_ITEMS, type AppPage } from '../lib/hashRoute'
import type { ThemePreference } from '../lib/theme'
import { ThemeSelector } from './ThemeSelector'

interface AppHeaderProps {
  page: AppPage
  themePreference: ThemePreference
  onThemeChange: (preference: ThemePreference) => void
}

const NAV_ICONS: Record<AppPage, LucideIcon> = {
  home: House,
  planner: Route,
  weather: CloudSun,
  guide: BookOpen,
}

export function AppHeader({
  page,
  themePreference,
  onThemeChange,
}: AppHeaderProps) {
  return (
    <header className="shrink-0 border-b border-border bg-header">
      <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-6 lg:h-16 lg:flex-nowrap lg:justify-between lg:gap-4 lg:py-0">
        <a
          href="#/"
          aria-label="WeatherRoute home"
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 lg:flex-none"
        >
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[0_1px_2px_rgb(52_72_59_/_0.18)]">
            <CloudSun aria-hidden="true" className="h-[18px] w-[18px]" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold tracking-[-0.01em] text-foreground sm:text-base">
              WeatherRoute
            </span>
            <span className="hidden truncate text-[11px] leading-4 text-muted sm:block">
              Weather-aware truck routing
            </span>
          </span>
        </a>

        <div className="order-3 w-full min-w-0 lg:order-none lg:w-auto">
          <nav aria-label="Primary">
            <ul className="grid grid-cols-4 gap-1 lg:flex lg:items-center">
              {NAV_ITEMS.map((item) => {
                const Icon = NAV_ICONS[item.page]
                const active = page === item.page
                return (
                  <li key={item.page} className="min-w-0">
                    <a
                      href={item.hash}
                      aria-current={active ? 'page' : undefined}
                      className={`flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1 text-center text-[10px] font-semibold leading-3 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:flex-row sm:gap-1.5 sm:px-2.5 sm:text-xs sm:leading-4 lg:px-3 ${
                        active
                          ? 'border-primary/40 bg-soft text-primary-text'
                          : 'border-transparent text-muted hover:border-border hover:bg-surface hover:text-foreground'
                      }`}
                    >
                      <Icon
                        aria-hidden="true"
                        className="h-3.5 w-3.5 shrink-0"
                      />
                      <span className="min-w-0 break-words text-center sm:truncate">
                        {item.label}
                      </span>
                    </a>
                  </li>
                )
              })}
            </ul>
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-muted xl:inline-flex">
            <Clock3 aria-hidden="true" className="h-3 w-3" />
            48-hour forecast
          </span>
          <ThemeSelector
            preference={themePreference}
            onChange={onThemeChange}
          />
        </div>
      </div>
    </header>
  )
}
