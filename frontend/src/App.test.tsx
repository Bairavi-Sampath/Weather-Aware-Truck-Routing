// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from './App'
import type {
  GeocodeResult,
  HeatmapHour,
  HeatmapPoint,
  PlanCheckpoint,
  PlanPlaceInput,
  PlanResponse,
  RiskLevel,
  RiskResult,
} from './lib/api'
import {
  formatLocalDateTime,
  getBrowserTimeZone,
  localDateTimeToUtcIso,
} from './lib/planForm'

vi.mock('./components/TripMap', async () => {
  const React = await import('react')
  return {
    TripMap: (props: {
      data: PlanResponse | null
      origin?: PlanPlaceInput | null
      destination?: PlanPlaceInput | null
      selectedRouteId: string | null
      selectedHour: number
      layoutKey?: string | number
    }) =>
      React.createElement('div', {
        'data-testid': 'trip-map',
        'data-has-plan': String(Boolean(props.data)),
        'data-selected-route': props.selectedRouteId ?? '',
        'data-selected-hour': String(props.selectedHour),
        'data-origin': props.origin?.label ?? '',
        'data-destination': props.destination?.label ?? '',
        'data-layout-key': String(props.layoutKey ?? ''),
      }),
  }
})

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

function hourlyEntry(
  offset: number,
  level: RiskLevel | null,
): HeatmapHour {
  const available = level !== null
  return {
    offset_hours: offset,
    time_utc: new Date(
      Date.parse('2026-12-19T21:00:00Z') + offset * 3_600_000,
    ).toISOString(),
    risk_level: level,
    risk_reason: available
      ? `Weather risk is ${level}.`
      : 'Weather data is unavailable: wind speed missing.',
    available,
  }
}

function heatPoint(
  latitude: number,
  longitude: number,
  routeIds: string[],
  overrides: Record<number, RiskLevel | null> = {},
): HeatmapPoint {
  return {
    latitude,
    longitude,
    route_ids: routeIds,
    hourly: Array.from({ length: 49 }, (_, hour) =>
      hourlyEntry(
        hour,
        hour in overrides ? overrides[hour] : 'Low',
      ),
    ),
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
          low_miles: 20,
          moderate_miles: 20,
          high_miles: 0,
          severe_miles: 0,
          no_travel_miles: 0,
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
          low_miles: 0,
          moderate_miles: 0,
          high_miles: 0,
          severe_miles: 0,
          no_travel_miles: 0,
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
    heatmap_points: [
      heatPoint(47.3, -122.3, ['A', 'B'], { 0: 'Low', 1: 'Moderate', 2: null }),
      heatPoint(46.4, -122.6, ['A'], { 0: 'High', 1: null, 2: null }),
    ],
    heatmap_point_count: 2,
    warnings: [
      'Only 2 valid routes could be generated.',
      'Alternative candidates rejected: route mostly overlapped an accepted route (3), waypoint had no road within the snap radius (6).',
      'The limit of 12 candidate routes was reached.',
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
    window.location.hash = '#/planner'
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
    window.location.hash = ''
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

    expect(container.textContent).toContain('Start planning')
    expect(container.textContent).toContain('48-hour forecast heatmap')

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

    const initialMap = container.querySelector(
      '[data-testid="trip-map"]',
    ) as HTMLElement | null
    expect(initialMap).toBeTruthy()
    expect(initialMap!.dataset.hasPlan).toBe('false')
    expect(initialMap!.dataset.layoutKey).toBe('form')
    expect(container.textContent).toContain('Risk legend')

    await choosePlace(container, 'Origin', 'Seattle, WA', 'Seattle, WA, USA')
    await choosePlace(
      container,
      'Destination',
      'Portland, OR',
      'Portland, OR, USA',
    )

    expect(container.textContent).toContain('Change origin')
    expect(container.textContent).toContain('Change destination')
    const mapBeforePlan = container.querySelector(
      '[data-testid="trip-map"]',
    ) as HTMLElement | null
    expect(mapBeforePlan?.dataset.origin).toBe('Seattle, WA, USA')
    expect(mapBeforePlan?.dataset.destination).toBe('Portland, OR, USA')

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
    expect(
      container.querySelector('#recommendation-heading')?.textContent,
    ).toBe('Route A — Direct')
    expect(text).toContain('Recommended route')
    expect(text).toContain(
      'Route A is recommended because it is the only complete route',
    )
    expect(text).toContain('Route notes')
    expect(text).toContain('Only 2 route options are available for this trip.')
    expect(text).toContain(
      'Route B has missing weather data and cannot be recommended.',
    )
    expect(text).not.toContain('Only 2 valid routes could be generated.')
    expect(text).not.toContain('Alternative candidates rejected')
    expect(text).not.toContain('snap radius')
    expect(text).not.toContain('candidate routes was reached')
    expect(text).toContain('Direct')
    expect(text).toContain('Longer alternative')
    expect(text).toContain('Recommended')
    expect(text).toContain('Total duration')
    expect(text).toContain('Total miles')
    expect(text).toContain('Worst risk')
    expect(text).toContain('Moderate')
    expect(text).toContain('40 mi')
    expect(text).toContain('2 h')
    expect(text).toContain('Low: 20 mi')
    expect(text).toContain('Moderate: 20 mi')
    expect(text).toContain('High: 0 mi')
    expect(text).toContain('Severe: 0 mi')
    expect(text).toContain('No Travel: 0 mi')
    expect(text).toContain('Average risk')
    expect(text).toContain('0.50')
    expect(text).toContain(
      'Incomplete route: weather data is unavailable at 1 of 2 checkpoints.',
    )
    expect(text).toContain(
      'Average risk and risk-level miles are unavailable',
    )
    expect(text).toContain('Unavailable')
    expect(text).toContain('Unavailable: 45 mi')
    expect(container.querySelector('form')).toBeNull()
    expect(text).toContain('Seattle, WA, USA → Portland, OR, USA')
    expect(text).toContain('20,000 lb')
    expect(text).toContain('Every 50 mi')
    expect(
      Array.from(container.querySelectorAll('button')).some(
        (button) => button.textContent?.trim() === 'Edit',
      ),
    ).toBe(true)
    expect(text).toContain('Heatmap forecast: departure + 0 h')
    expect(text).toContain('Risk legend')
    expect(text).toContain('OpenStreetMap')
    expect(text).toContain('openrouteservice')
    expect(text).toContain('Open-Meteo')
    expect(text).not.toContain('47.6062')
    expect(text).not.toContain('-122.3321')
    expect(text).not.toContain('45.5231')
    expect(text).not.toContain('-122.6765')
    expect(text).not.toContain('Uncompressed response size')
    expect(text).not.toContain('Django API')
    expect(text).not.toContain('Geometry:')
    expect(text).not.toContain('Planning your trip…')

    const map = container.querySelector(
      '[data-testid="trip-map"]',
    ) as HTMLElement | null
    expect(map).toBeTruthy()
    expect(map!.dataset.hasPlan).toBe('true')
    expect(map!.dataset.selectedRoute).toBe('A')
    expect(map!.dataset.selectedHour).toBe('0')
    expect(map!.dataset.layoutKey).toBe('summary')

    const callsBeforeSlider = fetchMock.mock.calls.length
    const hourSlider = container.querySelector(
      '#heatmap-hour',
    ) as HTMLInputElement
    act(() => {
      setControlValue(hourSlider, '1')
    })
    await waitForUi()
    expect(map!.dataset.selectedHour).toBe('1')
    expect(container.textContent).toContain(
      'Heatmap forecast: departure + 1 h',
    )
    expect(container.textContent).toContain(
      'Partial heatmap: weather data is unavailable for 1 of 2 corridor points',
    )
    expect(fetchMock.mock.calls.length).toBe(callsBeforeSlider)

    act(() => {
      setControlValue(hourSlider, '2')
    })
    await waitForUi()
    expect(map!.dataset.selectedHour).toBe('2')
    expect(container.textContent).toContain(
      'Corridor heatmap unavailable at this hour: weather data is missing for all 2 corridor points.',
    )
    expect(fetchMock.mock.calls.length).toBe(callsBeforeSlider)

    const routeButtons = Array.from(
      container.querySelectorAll('button[aria-pressed]'),
    ) as HTMLButtonElement[]
    expect(routeButtons).toHaveLength(2)
    const routeBButton = routeButtons.find((button) =>
      button.textContent?.includes('Longer alternative'),
    )
    expect(routeBButton).toBeTruthy()
    const routeAButton = routeButtons.find((button) =>
      button.textContent?.includes('Direct'),
    )
    expect(routeAButton?.textContent).toContain('Recommended')
    expect(routeAButton?.textContent).toContain('Average risk')
    expect(routeAButton?.textContent).toContain('0.50')
    expect(
      routeAButton?.querySelector('[role="img"]')?.getAttribute('aria-label'),
    ).toBe(
      'Risk miles: Low 20 miles, Moderate 20 miles, High 0 miles, Severe 0 miles, No Travel 0 miles',
    )
    expect(routeBButton!.textContent).toContain('Incomplete route')
    expect(routeBButton!.textContent).toContain('Unavailable: 45 mi')
    expect(routeBButton!.textContent).not.toContain('Low:')
    expect(
      routeBButton!.querySelector('[role="img"]')?.getAttribute('aria-label'),
    ).toBe('Unavailable: 45 miles')
    act(() => {
      routeBButton!.click()
    })
    await waitForUi()
    expect(routeBButton!.getAttribute('aria-pressed')).toBe('true')
    expect(map!.dataset.selectedRoute).toBe('B')
    expect(container.textContent).toContain(
      'Route B — Longer alternative',
    )

    const guidance = container.querySelector(
      '[data-testid="driving-safety-instructions"]',
    ) as HTMLElement | null
    const weatherSummary = container.querySelector(
      '[data-testid="route-weather-summary"]',
    ) as HTMLElement | null
    expect(guidance).toBeTruthy()
    expect(weatherSummary).toBeTruthy()
    expect(guidance!.dataset.routeId).toBe('B')
    expect(weatherSummary!.dataset.routeId).toBe('B')

    const guidanceRows = Array.from(
      guidance!.querySelectorAll(
        'ol[aria-label="Driving and safety instructions by checkpoint"] > li[data-checkpoint-index]',
      ),
    ) as HTMLElement[]
    expect(guidanceRows).toHaveLength(2)
    expect(guidanceRows[0].textContent).toContain('Start — Seattle, WA, USA')
    expect(guidanceRows[0].textContent).toContain('Low risk')
    expect(guidanceRows[0].textContent).toContain('Weather risk is Low.')
    expect(guidanceRows[1].textContent).toContain(
      'Destination — Portland, OR, USA',
    )
    expect(guidanceRows[1].textContent).toContain(
      'Weather unavailable — proceed with caution',
    )
    expect(guidanceRows[1].textContent).not.toContain('Low risk')
    expect(guidanceRows[1].dataset.riskLevel).toBe('Unavailable')
    expect(guidance!.textContent).toContain('Weather information unavailable')
    expect(guidance!.textContent).toContain(
      'Weather information is unavailable at 1 of 2 checkpoints',
    )
    expect(guidance!.textContent).toContain(
      'Weather data is unavailable: wind speed missing.',
    )
    expect(guidance!.textContent).toContain('proceed with caution')

    expect(weatherSummary!.textContent).toContain('Temperature')
    expect(weatherSummary!.textContent).toContain('Unavailable')
    expect(weatherSummary!.textContent).toContain('Not provided by planning API')
    expect(weatherSummary!.textContent).toContain(
      'Weather data is unavailable for this checkpoint',
    )
    expect(
      weatherSummary!.querySelector('.wr-risk-badge')?.textContent?.trim(),
    ).toBe('Unavailable')
    expect(weatherSummary!.textContent).not.toContain('0 mph')
    expect(weatherSummary!.textContent).not.toContain('0 in/hr')
    expect(container.textContent).not.toContain('owns ')
    expect(fetchMock.mock.calls.length).toBe(callsBeforeSlider)
  })

  it('shows API errors with retry guidance and Retry preserves form inputs', async () => {
    let planAttempts = 0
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
        planAttempts += 1
        if (planAttempts === 1) {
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
        }
        return Promise.resolve(jsonResponse(planFixture()))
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
    expect(text).toContain('Wait about 5 seconds before trying again.')
    expect(text).not.toContain('HTTP 502')
    expect(text).not.toContain('ors_unavailable')
    expect(text).not.toContain('Retry-After:')
    expect(text).toContain('If the server was asleep, wait a moment')
    expect(container.textContent).toContain('Seattle, WA, USA')
    expect(container.textContent).toContain('Portland, OR, USA')
    expect(
      (container.querySelector('#load-lbs') as HTMLInputElement | null)?.value,
    ).toBe('20000')

    const retryButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Retry',
    ) as HTMLButtonElement | undefined
    expect(retryButton).toBeTruthy()
    await act(async () => {
      retryButton!.click()
      await Promise.resolve()
    })
    await waitForUi()

    expect(planAttempts).toBe(2)
    expect(container.textContent).toContain('Route A — Direct')
    expect(container.querySelector('form')).toBeNull()
    expect(container.textContent).toContain(
      'Seattle, WA, USA → Portland, OR, USA',
    )
  })

  it('fills the form from an example trip without calling the API', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    renderApp()

    const findExampleButton = (name: string) =>
      Array.from(container.querySelectorAll('button')).find((button) =>
        button.textContent?.includes(name),
      ) as HTMLButtonElement | undefined

    const dallasKansasCity = findExampleButton('Dallas → Kansas City')
    expect(dallasKansasCity).toBeTruthy()
    act(() => {
      dallasKansasCity!.click()
    })

    expect(container.textContent).toContain('Dallas, TX, USA')
    expect(container.textContent).toContain('Kansas City, MO, USA')
    expect(container.textContent).toContain('Change origin')
    expect(container.textContent).toContain('Change destination')
    const loadInput = container.querySelector('#load-lbs') as HTMLInputElement
    const intervalSelect = container.querySelector(
      '#checkpoint-interval',
    ) as HTMLSelectElement
    const departureInput = container.querySelector(
      '#departure-local',
    ) as HTMLInputElement
    expect(loadInput.value).toBe('30000')
    expect(intervalSelect.value).toBe('50')
    const departureUtc = localDateTimeToUtcIso(departureInput.value)
    expect(departureUtc).not.toBeNull()
    expect(Date.parse(departureUtc!)).toBeGreaterThan(Date.now())

    const denverSaltLake = findExampleButton('Denver → Salt Lake City')
    expect(denverSaltLake).toBeTruthy()
    act(() => {
      denverSaltLake!.click()
    })
    expect(container.textContent).toContain('Denver, CO, USA')
    expect(container.textContent).toContain('Salt Lake City, UT, USA')
    expect(loadInput.value).toBe('36000')
    expect(intervalSelect.value).toBe('50')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows an empty state when place search finds no matches', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/geocode?')) {
        return Promise.resolve(
          jsonResponse({ query: 'Nowhere', results: [] }),
        )
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`))
    })
    vi.stubGlobal('fetch', fetchMock)
    renderApp()

    const labelElement = Array.from(container.querySelectorAll('label')).find(
      (labelNode) => labelNode.textContent?.trim() === 'Origin',
    )
    expect(labelElement).toBeTruthy()
    const input = document.getElementById(
      labelElement!.htmlFor,
    ) as HTMLInputElement
    act(() => {
      setControlValue(input, 'Nowhere')
    })
    const searchButton = input.parentElement?.querySelector(
      'button',
    ) as HTMLButtonElement
    await act(async () => {
      searchButton.click()
    })
    await waitForUi()

    expect(container.textContent).toContain(
      'No matching places found. Try a city, address, or landmark.',
    )
    expect(container.textContent).not.toContain('Searching…')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('disables submit while planning and ignores outdated responses', async () => {
    const pendingPlans: {
      resolve: (response: Response) => void
      promise: Promise<Response>
    }[] = []
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/geocode?')) {
        const result = url.includes('Seattle')
          ? SEATTLE_RESULT
          : PORTLAND_RESULT
        return Promise.resolve(
          jsonResponse({ query: result.name, results: [result] }),
        )
      }
      if (url.endsWith('/trips/plan/')) {
        let resolve!: (response: Response) => void
        const promise = new Promise<Response>((innerResolve) => {
          resolve = innerResolve
        })
        pendingPlans.push({ resolve, promise })
        return promise
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`))
    })
    vi.stubGlobal('fetch', fetchMock)
    renderApp()

    const initialMap = container.querySelector(
      '[data-testid="trip-map"]',
    ) as HTMLElement | null
    expect(initialMap).toBeTruthy()
    expect(initialMap!.dataset.hasPlan).toBe('false')
    expect(initialMap!.dataset.layoutKey).toBe('form')
    expect(container.textContent).toContain('Risk legend')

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
    const submitButton = container.querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement
    expect(submitButton.disabled).toBe(true)
    expect(submitButton.textContent).toContain('Planning trip…')
    expect(pendingPlans).toHaveLength(1)

    // A second submit starts a newer request. Any response from the older
    // request must be ignored, whether it succeeds or fails.
    await submitForm()
    expect(pendingPlans).toHaveLength(2)

    const stalePlan = planFixture()
    stalePlan.recommendation = {
      ...stalePlan.recommendation,
      reason: 'Outdated plan response.',
    }
    await act(async () => {
      pendingPlans[0].resolve(jsonResponse(stalePlan))
      await pendingPlans[0].promise
      await Promise.resolve()
    })
    await waitForUi()
    expect(container.textContent).toContain('Planning your trip…')
    expect(container.textContent).not.toContain('Outdated plan response.')

    await submitForm()
    expect(pendingPlans).toHaveLength(3)
    await act(async () => {
      pendingPlans[1].resolve(
        jsonResponse(
          {
            error: {
              code: 'ors_unavailable',
              message: 'Outdated error response.',
            },
          },
          { status: 502 },
        ),
      )
      await pendingPlans[1].promise
      await Promise.resolve()
    })
    await waitForUi()
    expect(container.textContent).toContain('Planning your trip…')
    expect(container.textContent).not.toContain('Could not plan the trip')
    expect(container.textContent).not.toContain('Outdated error response.')

    const freshPlan = planFixture()
    freshPlan.recommendation = {
      ...freshPlan.recommendation,
      reason: 'Fresh plan response.',
    }
    await act(async () => {
      pendingPlans[2].resolve(jsonResponse(freshPlan))
      await pendingPlans[2].promise
    })
    await waitForUi()
    expect(container.textContent).toContain('Fresh plan response.')
    expect(container.textContent).not.toContain('Outdated plan response.')
    expect(container.textContent).not.toContain('Outdated error response.')
    expect(container.querySelector('form')).toBeNull()

    const editButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Edit',
    ) as HTMLButtonElement | undefined
    expect(editButton).toBeTruthy()
    act(() => {
      editButton!.click()
    })
    await waitForUi()

    expect(container.textContent).toContain('Fresh plan response.')
    const restoredSubmit = container.querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement
    expect(restoredSubmit.disabled).toBe(false)
    expect(restoredSubmit.textContent).toContain('Plan trip')
    expect(
      (container.querySelector('#load-lbs') as HTMLInputElement).value,
    ).toBe('20000')
    expect(container.textContent).toContain('Change origin')
    expect(container.textContent).toContain('Change destination')
  })

  it('shows clear empty states when no routes or heatmap points are returned', async () => {
    const emptyPlan = planFixture()
    emptyPlan.routes = []
    emptyPlan.ranking = []
    emptyPlan.recommended_route_id = null
    emptyPlan.recommendation = {
      recommended_route_id: null,
      action: 'no_complete_route',
      reason: 'No route has complete weather data, so no route can be recommended.',
      ranked_route_ids: [],
      incomplete_route_ids: [],
    }
    emptyPlan.heatmap_points = []
    emptyPlan.heatmap_point_count = 0
    emptyPlan.warnings = []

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
        return Promise.resolve(jsonResponse(emptyPlan))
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
    expect(text).toContain('No complete route available')
    expect(text).toContain('No route options were returned for this trip.')
    expect(text).toContain(
      'Corridor heatmap data is unavailable for this trip.',
    )
    expect(text).toContain(
      'Select a route to see driving and safety instructions and the upcoming checkpoint weather summary.',
    )
  })

  it('shows selected route safety guidance and upcoming checkpoint weather summary with unavailable temperature', async () => {
    const plan = planFixture()
    plan.routes[0].checkpoints = [
      {
        ...plan.routes[0].checkpoints[0],
        weather: {
          wind_speed_mph: 12,
          rain_inches: 0.1,
          snowfall_inches: 0,
        },
      },
      {
        ...plan.routes[0].checkpoints[1],
        eta_utc: '2026-12-19T23:45:00+00:00',
        weather: {
          wind_speed_mph: 25,
          rain_inches: 0.5,
          snowfall_inches: 1.2,
        },
        risk: riskResult('High'),
        risk_level: 'High',
        risk_reason: 'Wind 25 mph is High (25 to <35 mph).',
        load_rule_applied: true,
        load_rule_effect:
          'Wind 25 mph with load 45,000 lb exceeds the 40,000 lb load limit for 35 to <45 mph winds, raising the risk from Moderate to Severe.',
      },
    ]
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
        return Promise.resolve(jsonResponse(plan))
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

    const guidance = container.querySelector(
      '[data-testid="driving-safety-instructions"]',
    ) as HTMLElement
    const summary = container.querySelector(
      '[data-testid="route-weather-summary"]',
    ) as HTMLElement
    expect(guidance.dataset.routeId).toBe('A')
    expect(summary.dataset.routeId).toBe('A')

    const text = container.textContent ?? ''
    expect(text).toContain('Driving & safety instructions')
    expect(text).toContain('This is not turn-by-turn navigation.')
    expect(text).toContain('Seattle, WA, USA → Portland, OR, USA')
    expect(guidance.textContent).toContain('Checkpoint 1 · 40 mi from start')
    expect(guidance.textContent).toContain('High risk — use caution')
    expect(guidance.textContent).toContain(
      'Wind 25 mph is High (25 to <35 mph).',
    )
    expect(guidance.textContent).toContain(
      'Wind 25 mph with load 45,000 lb exceeds the 40,000 lb load limit',
    )
    expect(guidance.textContent).toContain('Weather availability')
    expect(guidance.textContent).toContain('Available')
    expect(
      Array.from(
        guidance.querySelectorAll(
          'ol[aria-label="Driving and safety instructions by checkpoint"] > li[data-checkpoint-index]',
        ),
      ),
    ).toHaveLength(2)

    const expectedEta = formatLocalDateTime('2026-12-19T23:45:00+00:00', {
      timeZone: getBrowserTimeZone(),
    })
    expect(summary.textContent).toContain('Upcoming checkpoint weather')
    expect(summary.textContent).toContain('Destination — Portland, OR, USA')
    expect(summary.textContent).toContain('Checkpoint 1')
    expect(summary.textContent).toContain('40 mi from start')
    expect(summary.textContent).toContain(expectedEta)
    expect(summary.textContent).toContain('25 mph')
    expect(summary.textContent).toContain('0.5 in/hr')
    expect(summary.textContent).toContain('1.2 in/hr')
    expect(summary.textContent).toContain('Temperature')
    expect(summary.textContent).toContain('Unavailable')
    expect(summary.textContent).toContain('Not provided by planning API')
    expect(summary.textContent).toContain('Weather availability')
    expect(summary.textContent).toContain('Available')
    expect(summary.textContent).toContain('Weather risk')
    expect(
      summary.querySelector('.wr-risk-badge')?.textContent?.trim(),
    ).toBe('High')
    expect(summary.querySelector('[data-testid="weather-summary-warning"]')).toBeNull()
    expect(container.textContent).toContain(`Times in ${getBrowserTimeZone()}`)
    expect(container.querySelector('#weather-highlights-heading')).toBeNull()
  })

  it('collapses the form into a summary bar, keeps old results while editing, and replaces them on the next submit', async () => {
    let planAttempts = 0
    let resolveSecondPlan!: (response: Response) => void
    const secondPlan = new Promise<Response>((resolve) => {
      resolveSecondPlan = resolve
    })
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
        planAttempts += 1
        return planAttempts === 1
          ? Promise.resolve(jsonResponse(planFixture()))
          : secondPlan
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
    const initialDeparture = (
      container.querySelector('#departure-local') as HTMLInputElement
    ).value
    const loadInput = container.querySelector('#load-lbs') as HTMLInputElement
    act(() => {
      setControlValue(loadInput, '20000')
      setControlValue(
        container.querySelector('#checkpoint-interval') as HTMLSelectElement,
        '50',
      )
    })
    await submitForm()
    await waitForUi()

    let map = container.querySelector('[data-testid="trip-map"]') as HTMLElement
    expect(map.dataset.hasPlan).toBe('true')
    expect(map.dataset.layoutKey).toBe('summary')
    expect(container.querySelector('form')).toBeNull()
    expect(container.textContent).toContain(
      'Seattle, WA, USA → Portland, OR, USA',
    )
    expect(container.textContent).toContain('20,000 lb')
    expect(container.textContent).toContain('Every 50 mi')
    expect(container.textContent).toContain('Compare routes')

    const editButton = Array.from(container.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Edit',
    ) as HTMLButtonElement | undefined
    expect(editButton).toBeTruthy()
    act(() => {
      editButton!.click()
    })
    await waitForUi()

    expect(container.querySelector('form')).toBeTruthy()
    expect(container.textContent).toContain('Change origin')
    expect(container.textContent).toContain('Change destination')
    expect(
      (container.querySelector('#departure-local') as HTMLInputElement).value,
    ).toBe(initialDeparture)
    expect(
      (container.querySelector('#load-lbs') as HTMLInputElement).value,
    ).toBe('20000')
    expect(
      (container.querySelector('#checkpoint-interval') as HTMLSelectElement)
        .value,
    ).toBe('50')
    map = container.querySelector('[data-testid="trip-map"]') as HTMLElement
    expect(map.dataset.hasPlan).toBe('true')
    expect(map.dataset.layoutKey).toBe('form')
    expect(container.textContent).toContain('Compare routes')
    expect(container.textContent).toContain('Route A — Direct')

    act(() => {
      setControlValue(
        container.querySelector('#load-lbs') as HTMLInputElement,
        '25000',
      )
      setControlValue(
        container.querySelector('#checkpoint-interval') as HTMLSelectElement,
        '25',
      )
    })
    await waitForUi()
    expect(container.textContent).toContain('Compare routes')
    expect(container.textContent).toContain(
      'Route A is recommended because it is the only complete route',
    )
    expect(planAttempts).toBe(1)

    await submitForm()
    expect(planAttempts).toBe(2)
    expect(container.textContent).toContain('Planning your trip…')

    const updatedPlan = planFixture()
    updatedPlan.load_lbs = 25000
    updatedPlan.checkpoint_interval_miles = 25
    updatedPlan.generated_at = '2026-12-16T12:05:00+00:00'
    updatedPlan.recommendation = {
      ...updatedPlan.recommendation,
      reason: 'Updated route recommendation.',
    }
    await act(async () => {
      resolveSecondPlan(jsonResponse(updatedPlan))
      await secondPlan
    })
    await waitForUi()

    expect(container.querySelector('form')).toBeNull()
    expect(container.textContent).toContain('25,000 lb')
    expect(container.textContent).toContain('Every 25 mi')
    expect(container.textContent).toContain('Updated route recommendation.')
    expect(container.textContent).not.toContain(
      'Route A is recommended because it is the only complete route',
    )
  })
})
