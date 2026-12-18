import { CloudSun, BookOpen, LayoutDashboard, Menu, X, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { NAV_ITEMS, type AppPage } from '../lib/hashRoute'
import type { ThemePreference } from '../lib/theme'
import { ThemeSelector } from './ThemeSelector'

interface AppSidebarProps {
  page: AppPage
  themePreference: ThemePreference
  onThemeChange: (preference: ThemePreference) => void
}

const NAV_ICONS: Record<AppPage, LucideIcon> = {
  dashboard: LayoutDashboard,
  weather: CloudSun,
  guide: BookOpen,
}

const MOBILE_DRAWER_ID = 'mobile-navigation'
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])'

function Brand() {
  return (
    <a
      href="#/"
      aria-label="WeatherRoute dashboard"
      className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
    >
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-[0_1px_2px_rgb(52_72_59_/_0.18)]">
        <CloudSun aria-hidden="true" className="h-[18px] w-[18px]" />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[15px] font-semibold tracking-[-0.01em] text-foreground">
          WeatherRoute
        </span>
        <span className="block truncate text-[10px] leading-4 text-muted">
          Truck dispatch
        </span>
      </span>
    </a>
  )
}

function NavigationLinks({
  page,
  onNavigate,
}: {
  page: AppPage
  onNavigate?: () => void
}) {
  return (
    <ul className="space-y-1">
      {NAV_ITEMS.map((item) => {
        const Icon = NAV_ICONS[item.page]
        const active = page === item.page
        return (
          <li key={item.page} className="min-w-0">
            <a
              href={item.hash}
              aria-current={active ? 'page' : undefined}
              onClick={onNavigate}
              className={`group flex min-h-11 min-w-0 items-center gap-3 rounded-lg border px-3 py-2 text-[13px] font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                active
                  ? 'border-primary/40 bg-soft text-primary-text shadow-[var(--shadow-card)]'
                  : 'border-transparent text-muted hover:border-border hover:bg-surface hover:text-foreground'
              }`}
            >
              <Icon
                aria-hidden="true"
                className={`h-4 w-4 shrink-0 ${
                  active ? 'text-primary-text' : 'text-muted group-hover:text-foreground'
                }`}
              />
              <span className="min-w-0 truncate">{item.label}</span>
            </a>
          </li>
        )
      })}
    </ul>
  )
}

export function AppSidebar({
  page,
  themePreference,
  onThemeChange,
}: AppSidebarProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const drawerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setMenuOpen(false)
  }, [page])

  useEffect(() => {
    if (!menuOpen) return

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeButtonRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setMenuOpen(false)
        menuButtonRef.current?.focus()
        return
      }
      if (event.key !== 'Tab') return

      const drawer = drawerRef.current
      if (!drawer) return
      const focusable = Array.from(
        drawer.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((element) => element.tabIndex !== -1)
      if (focusable.length === 0) return

      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [menuOpen])

  const closeMenu = (restoreFocus: boolean) => {
    setMenuOpen(false)
    if (restoreFocus) menuButtonRef.current?.focus()
  }

  return (
    <>
      <aside
        aria-label="Sidebar"
        className="hidden h-screen w-60 shrink-0 flex-col border-r border-border bg-sidebar lg:flex"
      >
        <div className="flex h-16 shrink-0 items-center border-b border-border px-4">
          <Brand />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
          <p className="px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            Workspace
          </p>
          <nav aria-label="Primary" className="mt-2">
            <NavigationLinks page={page} />
          </nav>
        </div>

        <div className="shrink-0 border-t border-border px-4 py-3.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            Appearance
          </p>
          <div className="mt-2">
            <ThemeSelector
              preference={themePreference}
              onChange={onThemeChange}
              name="weatherroute-theme-desktop"
            />
          </div>
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-14 w-full shrink-0 items-center gap-2 border-b border-border bg-header px-3 sm:px-4 lg:hidden">
        <button
          ref={menuButtonRef}
          type="button"
          aria-label="Open navigation menu"
          aria-controls={MOBILE_DRAWER_ID}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-foreground transition hover:border-primary/40 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <Menu aria-hidden="true" className="h-5 w-5" />
        </button>
        <Brand />
      </header>

      {menuOpen && (
        <>
          <div
            aria-hidden="true"
            onClick={() => closeMenu(true)}
            className="animate-fade-in fixed inset-0 z-40 bg-black/45 lg:hidden"
          />
          <div
            id={MOBILE_DRAWER_ID}
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-navigation-heading"
            className="animate-slide-up fixed inset-y-0 left-0 z-50 flex w-[min(18rem,calc(100vw-3rem))] max-w-full flex-col border-r border-border bg-sidebar shadow-[var(--shadow-float)] lg:hidden"
          >
            <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-3">
              <h2
                id="mobile-navigation-heading"
                className="px-2 text-sm font-semibold tracking-[-0.01em] text-foreground"
              >
                Navigation
              </h2>
              <button
                ref={closeButtonRef}
                type="button"
                aria-label="Close navigation menu"
                onClick={() => closeMenu(true)}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-foreground transition hover:border-primary/40 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <X aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
              <nav aria-label="Primary">
                <NavigationLinks
                  page={page}
                  onNavigate={() => setMenuOpen(false)}
                />
              </nav>
            </div>

            <div className="shrink-0 border-t border-border px-4 py-3.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                Appearance
              </p>
              <div className="mt-2">
                <ThemeSelector
                  preference={themePreference}
                  onChange={onThemeChange}
                  name="weatherroute-theme-mobile"
                />
              </div>
            </div>
          </div>
        </>
      )}
    </>
  )
}
