import { useEffect, useState } from 'react'

export type AppPage = 'home' | 'planner' | 'weather' | 'guide'

export const PAGE_HASHES: Record<AppPage, string> = {
  home: '#/',
  planner: '#/planner',
  weather: '#/weather',
  guide: '#/guide',
}

export const NAV_ITEMS: readonly { page: AppPage; label: string; hash: string }[] =
  [
    { page: 'home', label: 'Home', hash: PAGE_HASHES.home },
    { page: 'planner', label: 'Trip Planner', hash: PAGE_HASHES.planner },
    { page: 'weather', label: 'Weather Details', hash: PAGE_HASHES.weather },
    { page: 'guide', label: 'Routing Guide', hash: PAGE_HASHES.guide },
  ]

export function pageFromHash(hash: string): AppPage {
  const normalized = (hash || '').trim().toLowerCase().replace(/\/+$/, '')
  if (
    normalized === '#/planner' ||
    normalized === '/planner' ||
    normalized === 'planner'
  ) {
    return 'planner'
  }
  if (
    normalized === '#/weather' ||
    normalized === '/weather' ||
    normalized === 'weather'
  ) {
    return 'weather'
  }
  if (
    normalized === '#/guide' ||
    normalized === '/guide' ||
    normalized === 'guide'
  ) {
    return 'guide'
  }
  return 'home'
}

export function navigateToHash(hash: string): void {
  if (typeof window === 'undefined') return
  if (window.location.hash === hash) return
  window.location.hash = hash
  // Notify listeners immediately in environments where hashchange is queued.
  window.dispatchEvent(new Event('hashchange'))
}

export function navigateToPage(page: AppPage): void {
  navigateToHash(PAGE_HASHES[page])
}

export function useHashRoute(): AppPage {
  const [page, setPage] = useState<AppPage>(() =>
    pageFromHash(typeof window === 'undefined' ? '' : window.location.hash),
  )

  useEffect(() => {
    const sync = () => setPage(pageFromHash(window.location.hash))
    window.addEventListener('hashchange', sync)
    sync()
    return () => window.removeEventListener('hashchange', sync)
  }, [])

  return page
}
