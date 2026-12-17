// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  THEME_STORAGE_KEY,
  applyTheme,
  getStoredTheme,
  resolveTheme,
  useTheme,
  type ThemePreference,
} from './theme'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

function stubMatchMedia(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: query === '(prefers-color-scheme: dark)' ? matches : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  )
}

function ThemeHarness() {
  const { preference, setPreference } = useTheme()
  const options: ThemePreference[] = ['light', 'dark', 'system']
  return (
    <div>
      <span data-testid="preference">{preference}</span>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => setPreference(option)}
        >
          {option}
        </button>
      ))}
    </div>
  )
}

describe('theme helpers', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.className = ''
    delete document.documentElement.dataset.theme
    document.documentElement.style.colorScheme = ''
    stubMatchMedia(false)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('defaults to System and ignores invalid stored values', () => {
    expect(getStoredTheme()).toBe('system')
    localStorage.setItem(THEME_STORAGE_KEY, 'sepia')
    expect(getStoredTheme()).toBe('system')
    localStorage.setItem(THEME_STORAGE_KEY, 'dark')
    expect(getStoredTheme()).toBe('dark')
  })

  it('resolves system preference from matchMedia and applies theme classes', () => {
    stubMatchMedia(true)
    expect(resolveTheme('system')).toBe('dark')
    expect(resolveTheme('light')).toBe('light')
    expect(resolveTheme('dark')).toBe('dark')

    applyTheme('light')
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.style.colorScheme).toBe('light')

    applyTheme('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(document.documentElement.style.colorScheme).toBe('dark')
  })

  it('applies and persists user theme selections', async () => {
    stubMatchMedia(false)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root: Root = createRoot(container)

    await act(async () => {
      root.render(<ThemeHarness />)
    })
    expect(container.querySelector('[data-testid="preference"]')?.textContent).toBe(
      'system',
    )
    expect(document.documentElement.classList.contains('dark')).toBe(false)

    const darkButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent === 'dark',
    ) as HTMLButtonElement | undefined
    await act(async () => {
      darkButton?.click()
    })

    expect(container.querySelector('[data-testid="preference"]')?.textContent).toBe(
      'dark',
    )
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(true)

    await act(async () => {
      root.unmount()
    })
    container.remove()
  })
})
