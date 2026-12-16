// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from './App'
import type {
  GeocodeResult,
  PlanCheckpoint,
  PlanResponse,
  RiskLevel,
  RiskResult,
} from './lib/api'
import {
  getBrowserTimeZone,
  localDateTimeToUtcIso,
} from './lib/planForm'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const SEATTLE_RESULT: GeocodeResult = {
  id: 'seattle',
  label: 'Seattle, WA, USA',
  name: 'Seattle',
  lat: 47.6062,
  lon: -122.3321,
  layer: 'locality',
  country: 'USA',
  region: 'Washington',
  locality: 'Seattle',
  confidence: 0.9,
}

const PORTLAND_RESULT: GeocodeResult = {
  id: 'portland',
  label: 'Portland, OR, USA',
  name: 'Portland',
  lat: 45.5231,
  lon: -122.6765,
  layer: 'locality',
  country: 'USA',
  region: 'Oregon',
  locality: 'Portland',
  confidence: 0.9,
}

function jsonResponse(
  data: unknown,
  options: { status?: number; retryAfter?: string } = {},
): Response {
  const status = options.status ?? 200
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'retry-after' ? (options.retryAfter ?? null) : null,
    },
  } as unknown as Response
}

function riskResult(level: RiskLevel): RiskResult {
  return {
    level,
    available: true,
    status: 'available',
    reason: `Weather risk is ${level}.`,
    base_level: level,
    load_rule_applied: false,
    load_rule_effect: null,
  }
}

function checkpoint(
  index: number,
  overrides: Partial<PlanCheckpoint> = {},
): PlanCheckpoint {
  return {
    index,
    distance_miles: index === 0 ? 0 : 40,
    latitude: index === 0 ? 47.6062 : 45.5231,
    longitude: index === 0 ? -122.3321 : -122.6765,
    elapsed_seconds: index === 0 ? 0 : 7200,
    eta_utc:
      index === 0
        ? '2026-12-19T21:00:00+00:00'
        : '2026-12-19T23:00:00+00:00',
    owned_miles: 20,
    is_start: index === 0,
    is_destination: index !== 0,
    weather: {
      wind_speed_mph: 10,
      rain_inches: 0,
      snowfall_inches: 0,
    },
    weather_available: true,
    risk: riskResult('Low'),
    risk_level: 'Low',
    risk_reason: 'Weather risk is Low.',
    risk_available: true,
    load_rule_applied: false,
    load_rule_effect: null,
    ...overrides,
  }
}

function planFixture(): PlanResponse {
  const incompleteRisk: RiskResult = {
    level: null,
    available: false,
    status: 'unavailable',
    reason: 'Weather data is unavailable: wind speed missing.',
    base_level: null,
    load_rule_applied: false,
    load_rule_effect: null,
  }
  return {
    origin: { lat: 47.6062, lon: -122.3321, label: 'Seattle, WA, USA' },
    destination: { lat: 45.5231, lon: -122.6765, label: 'Portland, OR, USA' },
    departure_utc: '2026-12-19T21:00:00+00:00',
    load_lbs: 20_000,
    checkpoint_interval_miles: 50,
    forecast_window: {
      start_utc: '2026-12-19T21:00:00+00:00',
      end_utc: '2026-12-22T00:00:00+00:00',
      hours: 52,
      last_route_eta_utc: '2026-12-19T23:30:00+00:00',
    },
    routes: [
      {
        id: 'A',
        route_id: 'A',
        label: 'Direct',
        distance_m: 64_373.76,
        distance_miles: 40,
        duration_seconds: 7_200,
        duration_minutes: 120,
        last_eta_utc: '2026-12-19T23:00:00+00:00',
        checkpoint_count: 2,
        owned_miles_total: 40,
        complete: true,
        metrics: {
          complete: true,
          checkpoint_count: 2,
          unavailable_checkpoint_count: 0,
          no_travel_miles: 0,
          severe_miles: 0,
          high_miles: 0,
          average_risk: 0.5,
          duration_seconds: 7_200,
          duration_minutes: 120,
          owned_miles_total: 40,
        },
        geometry: {
          type: 'LineString',
          coordinates: [
            [47.6062, -122.3321],
            [45.5231, -122.6765],
          ],
        },
        geometry_point_count: 2,
        original_geometry_point_count: 10,
        checkpoints: [
          checkpoint(0),
          checkpoint(1, {
            risk: riskResult('Moderate'),
            risk_level: 'Moderate',
            risk_reason: 'Weather risk is Moderate.',
          }),
        ],
      },
      {
        id: 'B',
        route_id: 'B',
        label: 'Longer alternative',
        distance_m: 72_420.48,
        distance_miles: 45,
        duration_seconds: 8_400,
        duration_minutes: 140,
        last_eta_utc: '2026-12-19T23:20:00+00:00',
        checkpoint_count: 2,
        owned_miles_total: 45,
        complete: false,
        metrics: {
          complete: false,
          checkpoint_count: 2,
          unavailable_checkpoint_count: 1,
          no_travel_miles: 0,
          severe_miles: 0,
          high_miles: 0,
          average_risk: null,
          duration_seconds: 8_400,
          duration_minutes: 140,
          owned_miles_total: 45,
        },
        geometry: {
          type: 'LineString',
          coordinates: [
            [47.6062, -122.3321],
            [45.5231, -122.6765],
          ],
        },
        geometry_point_count: 2,
        original_geometry_point_count: 12,
        checkpoints: [
          checkpoint(0),
          checkpoint(1, {
            eta_utc: '2026-12-19T23:20:00+00:00',
            weather: {
              wind_speed_mph: null,
              rain_inches: null,
              snowfall_inches: null,
            },
            weather_available: false,
            risk: incompleteRisk,
            risk_level: null,
            risk_reason: 'Weather data is unavailable: wind speed missing.',
            risk_available: false,
          }),
        ],
      },
    ],
    ranking: ['A'],
    recommendation: {
      recommended_route_id: 'A',
      action: 'recommend_route',
      reason:
        'Route A is recommended because it is the only complete route and has no No Travel miles.',
      ranked_route_ids: ['A'],
      incomplete_route_ids: ['B'],
    },
    recommended_route_id: 'A',
    heatmap_points: [],
    heatmap_point_count: 0,
    warnings: [
      'Only 2 valid routes could be generated.',
      'Incomplete routes cannot be recommended because weather data is unavailable: B.',
    ],
    geometry_simplification: {
      tolerance_m: 25,
      original_points: 22,
      response_points: 4,
    },
    generated_at: '2026-12-16T12:00:00+00:00',
    elapsed_ms: 4321.5,
    timings_ms: {
      geocoding: 100,
      routing: 3000,
      sampling_weather: 900,
      risk_recommendation: 20,
      geometry_simplification: 5,
      total: 4321.5,
    },
    route_cache_hit: false,
    ors_calls_used: 6,
    response_size_bytes: 2048,
  }
}

function setControlValue(
  control: HTMLInputElement | HTMLSelectElement,
  value: string,
) {
  const prototype =
    control instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set
  setter?.call(control, value)
  control.dispatchEvent(
    new Event(control instanceof HTMLSelectElement ? 'change' : 'input', {
      bubbles: true,
    }),
  )
}

async function waitForUi() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function choosePlace(
  container: HTMLElement,
  label: 'Origin' | 'Destination',
  query: string,
  resultLabel: string,
) {
  const labelElement = Array.from(container.querySelectorAll('label')).find(
    (labelNode) => labelNode.textContent?.trim() === label,
  )
  expect(labelElement).toBeTruthy()
  const input = document.getElementById(
    labelElement!.htmlFor,
  ) as HTMLInputElement | null
  expect(input).toBeTruthy()

  act(() => {
    setControlValue(input!, query)
  })
  const searchButton = input!.parentElement?.querySelector(
    'button',
  ) as HTMLButtonElement | null
  expect(searchButton?.textContent).toContain('Search')
  await act(async () => {
    searchButton!.click()
  })
  await waitForUi()

  const resultList = container.querySelector(
    `ul[aria-label="${label} search results"]`,
  )
  expect(resultList).toBeTruthy()
  const resultButton = Array.from(resultList!.querySelectorAll('button')).find(
    (button) => button.textContent?.includes(resultLabel),
  ) as HTMLButtonElement | undefined
  expect(resultButton).toBeTruthy()

  act(() => {
    resultButton!.click()
  })
}

describe('App planning form', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function renderApp() {
    act(() => {
      root.render(<App />)
    })
  }

  function submitForm() {
    const form = container.querySelector('form')
    expect(form).toBeTruthy()
    return act(async () => {
      form!.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      )
      await Promise.resolve()
    })
  }

  it('validates required fields without calling the API', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    renderApp()

    await submitForm()

    expect(container.textContent).toContain('Search for and select an origin.')
    expect(container.textContent).toContain(
      'Search for and select a destination.',
    )
    expect(container.textContent).toContain('Enter the load weight in pounds.')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('searches places, shows loading and waking-server copy, then renders text results', async () => {
    let resolvePlan!: (response: Response) => void
    const planDeferred = new Promise<Response>((resolve) => {
      resolvePlan = resolve
    })
    const requests: { url: string; init?: RequestInit }[] = []
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      requests.push({ url, init })
      if (url.includes('/geocode?')) {
        const decoded = decodeURIComponent(url)
        const result = decoded.includes('Seattle')
          ? SEATTLE_RESULT
          : PORTLAND_RESULT
        return Promise.resolve(
          jsonResponse({ query: result.name, results: [result] }),
        )
      }
      if (url.endsWith('/trips/plan/')) {
        return planDeferred
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`))
    })
    vi.stubGlobal('fetch', fetchMock)
    renderApp()

    await choosePlace(container, 'Origin', 'Seattle, WA', 'Seattle, WA, USA')
    await choosePlace(
      container,
      'Destination',
      'Portland, OR',
      'Portland, OR, USA',
    )

    expect(container.textContent).toContain('Change origin')
    expect(container.textContent).toContain('Change destination')

    const departureInput = container.querySelector(
      '#departure-local',
    ) as HTMLInputElement
    const expectedDeparture = localDateTimeToUtcIso(departureInput.value)
    expect(expectedDeparture).not.toBeNull()

    const loadInput = container.querySelector('#load-lbs') as HTMLInputElement
    const intervalSelect = container.querySelector(
      '#checkpoint-interval',
    ) as HTMLSelectElement
    act(() => {
      setControlValue(loadInput, '20000')
      setControlValue(intervalSelect, '50')
    })

    await submitForm()

    expect(container.textContent).toContain('Planning your trip…')
    expect(container.textContent).toContain('server may be waking up')
    const submitButton = container.querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement
    expect(submitButton.disabled).toBe(true)
    expect(submitButton.textContent).toContain('Planning trip…')

    const planCall = requests.find((request) =>
      request.url.endsWith('/trips/plan/'),
    )
    expect(planCall).toBeTruthy()
    expect(planCall!.init?.method).toBe('POST')
    const body = JSON.parse(String(planCall!.init?.body)) as {
      origin: { lat: number; lon: number; label: string }
      destination: { lat: number; lon: number; label: string }
      departure: string
      load_lbs: number
      interval_miles: number
    }
    expect(body).toEqual({
      origin: {
        lat: 47.6062,
        lon: -122.3321,
        label: 'Seattle, WA, USA',
      },
      destination: {
        lat: 45.5231,
        lon: -122.6765,
        label: 'Portland, OR, USA',
      },
      departure: expectedDeparture,
      load_lbs: 20_000,
      interval_miles: 50,
    })
    expect(body.departure.endsWith('Z')).toBe(true)

    await act(async () => {
      resolvePlan(jsonResponse(planFixture()))
      await planDeferred
    })
    await waitForUi()

    const text = container.textContent ?? ''
    const timeZone = getBrowserTimeZone()
    expect(text).toContain('Recommended route: Route A — Direct')
    expect(text).toContain(
      'Route A is recommended because it is the only complete route',
    )
    expect(text).toContain('Only 2 valid routes could be generated.')
    expect(text).toContain('Direct')
    expect(text).toContain('Longer alternative')
    expect(text).toContain('40 mi')
    expect(text).toContain('No Travel: 0 mi')
    expect(text).toContain('0.50')
    expect(text).toContain(
      'This route is incomplete: weather data is unavailable at 1 of 2 checkpoints',
    )
    expect(text).toContain('Unavailable')
    expect(text).toContain('Weather data is unavailable: wind speed missing.')
    expect(text).toContain('Departure:')
    expect(text).toContain(`(${timeZone})`)
    expect(text).toContain('2.0 KB')
    expect(text).toMatch(/4,?322 ms/)
    expect(text).toContain(
      'Map and corridor heatmap will be added in the next step.',
    )
    expect(container.querySelector('.leaflet-container')).toBeNull()
    expect(text).not.toContain('Planning your trip…')
  })

  it('shows API errors with code and retry guidance', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/geocode?')) {
          const result = url.includes('Seattle')
            ? SEATTLE_RESULT
            : PORTLAND_RESULT
          return Promise.resolve(
            jsonResponse({ query: result.name, results: [result] }),
          )
        }
        return Promise.resolve(
          jsonResponse(
            {
              error: {
                code: 'ors_unavailable',
                message: 'The routing service is temporarily unavailable.',
              },
            },
            { status: 502, retryAfter: '5' },
          ),
        )
      }),
    )
    renderApp()

    await choosePlace(container, 'Origin', 'Seattle, WA', 'Seattle, WA, USA')
    await choosePlace(
      container,
      'Destination',
      'Portland, OR',
      'Portland, OR, USA',
    )
    const loadInput = container.querySelector('#load-lbs') as HTMLInputElement
    act(() => {
      setControlValue(loadInput, '20000')
    })
    await submitForm()
    await waitForUi()

    const text = container.textContent ?? ''
    expect(text).toContain('Could not plan the trip')
    expect(text).toContain('The routing service is temporarily unavailable.')
    expect(text).toContain('HTTP 502 · ors_unavailable · Retry-After: 5')
    expect(text).toContain('If the server was asleep, wait a moment')
  })
})
