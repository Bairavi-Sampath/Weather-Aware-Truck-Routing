import { describe, expect, it } from 'vitest'

import { NAV_ITEMS, PAGE_HASHES, pageFromHash } from './hashRoute'

describe('hash routing', () => {
  it('maps root, dashboard, legacy planner, and unknown hashes to the Dashboard', () => {
    expect(PAGE_HASHES.dashboard).toBe('#/')
    expect(pageFromHash('')).toBe('dashboard')
    expect(pageFromHash('#/')).toBe('dashboard')
    expect(pageFromHash('#/dashboard')).toBe('dashboard')
    expect(pageFromHash('#/planner')).toBe('dashboard')
    expect(pageFromHash('#/planner/')).toBe('dashboard')
    expect(pageFromHash('#/unknown-page')).toBe('dashboard')
  })

  it('maps Weather Details and Routing Guide hashes with normalization', () => {
    expect(pageFromHash('#/weather')).toBe('weather')
    expect(pageFromHash(' #/Weather/ ')).toBe('weather')
    expect(pageFromHash('/weather')).toBe('weather')
    expect(pageFromHash('#/guide')).toBe('guide')
    expect(pageFromHash(' #/Guide/ ')).toBe('guide')
    expect(pageFromHash('guide')).toBe('guide')
  })

  it('exposes only Dashboard, Weather Details, and Routing Guide in navigation', () => {
    expect(NAV_ITEMS).toEqual([
      { page: 'dashboard', label: 'Dashboard', hash: '#/' },
      { page: 'weather', label: 'Weather Details', hash: '#/weather' },
      { page: 'guide', label: 'Routing Guide', hash: '#/guide' },
    ])
  })
})
