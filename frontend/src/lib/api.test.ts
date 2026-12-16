import { describe, expect, it } from 'vitest'

import { API_BASE_URL, apiUrl } from './api'

describe('apiUrl', () => {
  it('builds an absolute API path', () => {
    expect(apiUrl('/health/')).toBe(`${API_BASE_URL}/health/`)
  })

  it('normalizes a path without a leading slash', () => {
    expect(apiUrl('health/')).toBe(`${API_BASE_URL}/health/`)
  })
})
