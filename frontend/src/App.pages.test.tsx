// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from './App'
import type {
  HeatmapHour,
  HeatmapPoint,
  PlanCheckpoint,
  PlanPlaceInput,
  PlanResponse,
  RiskLevel,
  RiskResult,
} from './lib/api'
import { formatLocalDateTime, getBrowserTimeZone } from './lib/planForm'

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

function jsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
    headers: { get: () => null },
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

const UNAVAILABLE_RISK: RiskResult = {
  level: null,
  available: false,
  status: 'unavailable',
  reason: 'Weather data is unavailable: wind speed missing.',
  base_level: null,
  load_rule_applied: false,
  load_rule_effect: null,
}

function checkpoint(
  index: number,
  overrides: Partial<PlanCheckpoint> = {},
): PlanCheckpoint {
  return {
    index,
    distance_miles: index === 0 ? 0 : 40,
    latitude: index === 0 ? 32.7767 : 39.0997,
    longitude: index === 0 ? -96.797 : -94.5786,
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

function unavailableCheckpoint(index: number): PlanCheckpoint {
  return checkpoint(index, {
    weather: {
      wind_speed_mph: null,
      rain_inches: null,
      snowfall_inches: null,
    },
    weather_available: false,
    risk: UNAVAILABLE_RISK,
    risk_level: null,
    risk_reason: 'Weather data is unavailable: wind speed missing.',
    risk_available: false,
  })
}

function hourlyEntry(
  offset: number,
  level: RiskLevel | null,
): HeatmapHour {
  return {
    offset_hours: offset,
    time_utc: new Date(
      Date.parse('2026-12-19T21:00:00Z') + offset * 3_600_000,
    ).toISOString(),
    risk_level: level,
    risk_reason: level
      ? `Weather risk is ${level}.`
      : 'Weather data is unavailable: wind speed missing.',
    available: level !== null,
  }
}

function heatPoint(
  latitude: number,
  longitude: number,
  routeIds: string[],
): HeatmapPoint {
  return {
    latitude,
    longitude,
    route_ids: routeIds,
    hourly: Array.from({ length: 49 }, (_, hour) =>
      hourlyEntry(hour, hour === 0 ? 'Low' : 'Moderate'),
    ),
  }
}

function planFixture(overrides: Partial<PlanResponse> = {}): PlanResponse {
  return {
    origin: { lat: 32.7767, lon: -96.797, label: 'Dallas, TX, USA' },
    destination: {
      lat: 39.0997,
      lon: -94.5786,
      label: 'Kansas City, MO, USA',
    },
    departure_utc: '2026-12-19T21:00:00+00:00',
    load_lbs: 30_000,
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
            [32.7767, -96.797],
            [39.0997, -94.5786],
          ],
        },
        geometry_point_count: 2,
        original_geometry_point_count: 10,
        checkpoints: [
          checkpoint(0),
          checkpoint(1, {
            weather: {
              wind_speed_mph: 28,
              rain_inches: 0.25,
              snowfall_inches: 0.5,
            },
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
          unavailable_checkpoint_count: 2,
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
            [32.7767, -96.797],
            [39.0997, -94.5786],
          ],
        },
        geometry_point_count: 2,
        original_geometry_point_count: 12,
        checkpoints: [unavailableCheckpoint(0), unavailableCheckpoint(1)],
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
      heatPoint(35.9, -95.7, ['A', 'B']),
      heatPoint(37.5, -95.1, ['A']),
    ],
    heatmap_point_count: 2,
    warnings: [],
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
    ...overrides,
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

function goToHash(hash: string) {
  act(() => {
    window.location.hash = hash
    window.dispatchEvent(new Event('hashchange'))
  })
}

function planFetchMock(data: PlanResponse = planFixture()) {
  return vi.fn((input: RequestInfo | URL) => {
    const url = String(input)
    if (url.endsWith('/trips/plan/')) {
      return Promise.resolve(jsonResponse(data))
    }
    return Promise.reject(new Error(`Unexpected request: ${url}`))
  })
}

function findButtonByText(
  container: HTMLElement,
  text: string,
): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll('button')).find(
    (candidate) => candidate.textContent?.includes(text),
  ) as HTMLButtonElement | undefined
  expect(button).toBeTruthy()
  return button!
}

async function submitPlannerForm(container: HTMLElement) {
  const form = container.querySelector('form')
  expect(form).toBeTruthy()
  await act(async () => {
    form!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    )
    await Promise.resolve()
  })
  await waitForUi()
}

describe('Dashboard workspace', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    window.location.hash = ''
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
    Reflect.deleteProperty(navigator, 'clipboard')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  function renderApp() {
    act(() => {
      root.render(<App />)
    })
  }

  it('routes between Dashboard, Weather Details, and Routing Guide with accessible hash navigation and fallbacks', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    renderApp()

    const nav = container.querySelector('nav[aria-label="Primary"]')
    expect(nav).toBeTruthy()
    const links = Array.from(nav!.querySelectorAll('a'))
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '#/',
      '#/weather',
      '#/guide',
    ])
    expect(links.map((link) => link.textContent?.trim())).toEqual([
      'Dashboard',
      'Weather Details',
      'Routing Guide',
    ])
    expect(links[0].getAttribute('aria-current')).toBe('page')
    expect(links[1].getAttribute('aria-current')).toBeNull()
    expect(links[2].getAttribute('aria-current')).toBeNull()
    expect(
      container.querySelector('#dashboard-heading')?.textContent,
    ).toBe('Dashboard')
    expect(container.textContent).toContain('Truck Dispatch Overview')
    expect(container.textContent).toContain(
      'Plan safer journeys with weather-aware route risk insights.',
    )
    expect(container.querySelector('main')?.getAttribute('aria-labelledby')).toBe(
      'dashboard-heading',
    )
    expect(container.querySelectorAll('main')).toHaveLength(1)
    expect(container.querySelectorAll('form')).toHaveLength(1)
    expect(container.querySelector('form #departure-local')).toBeTruthy()
    expect(container.querySelector('form #load-lbs')).toBeTruthy()
    expect(container.querySelector('form #checkpoint-interval')).toBeTruthy()
    expect(container.querySelector('#home-decision-heading')).toBeNull()
    expect(container.querySelector('a[href="#/planner"]')).toBeNull()
    const examplesGroup = container.querySelector(
      '[role="group"][aria-labelledby="example-trips-heading"]',
    )
    expect(examplesGroup?.querySelectorAll('button')).toHaveLength(3)
    expect(container.querySelector('#features-heading')).toBeNull()
    expect(container.textContent).not.toContain(
      'Weather intelligence for safer journeys',
    )
    expect(container.querySelector('#risk-load-rules-heading')).toBeNull()
    expect(container.textContent).not.toContain('Risk & Load Rules')
    expect(container.textContent).not.toContain('Current Location Weather')

    // Legacy planner URL is a Dashboard alias and keeps Dashboard active.
    goToHash('#/planner')
    expect(
      container.querySelector('#dashboard-heading')?.textContent,
    ).toBe('Dashboard')
    expect(container.querySelectorAll('form')).toHaveLength(1)
    const plannerNav = container.querySelector('nav[aria-label="Primary"]')
    expect(
      plannerNav?.querySelector('a[href="#/"]')?.getAttribute('aria-current'),
    ).toBe('page')
    expect(plannerNav?.querySelectorAll('a')).toHaveLength(3)

    goToHash('#/weather')
    expect(container.textContent).toContain('No trip plan to inspect yet')
    expect(
      container.querySelector('a[href="#/weather"]')?.getAttribute('aria-current'),
    ).toBe('page')

    goToHash('#/guide')
    expect(container.textContent).toContain(
      'How WeatherRoute builds and ranks routes',
    )
    expect(
      container.querySelector('a[href="#/guide"]')?.getAttribute('aria-current'),
    ).toBe('page')

    goToHash('#/unknown-page')
    expect(
      container.querySelector('#dashboard-heading')?.textContent,
    ).toBe('Dashboard')
    expect(container.querySelectorAll('form')).toHaveLength(1)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('opens and closes the mobile navigation drawer with accessible controls', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    renderApp()

    const menuButton = container.querySelector(
      'button[aria-label="Open navigation menu"]',
    ) as HTMLButtonElement | null
    expect(menuButton).toBeTruthy()
    expect(menuButton!.getAttribute('aria-expanded')).toBe('false')
    expect(menuButton!.getAttribute('aria-controls')).toBe('mobile-navigation')
    expect(container.querySelector('#mobile-navigation')).toBeNull()

    act(() => {
      menuButton!.click()
    })
    const drawer = container.querySelector(
      '#mobile-navigation',
    ) as HTMLElement | null
    expect(drawer).toBeTruthy()
    expect(drawer!.getAttribute('role')).toBe('dialog')
    expect(drawer!.getAttribute('aria-modal')).toBe('true')
    expect(menuButton!.getAttribute('aria-expanded')).toBe('true')
    expect(
      drawer!.querySelectorAll('nav[aria-label="Primary"] a'),
    ).toHaveLength(3)
    expect(
      drawer!.querySelector('a[href="#/weather"]')?.textContent,
    ).toContain('Weather Details')
    expect(
      drawer!.querySelectorAll('input[name="weatherroute-theme-mobile"]'),
    ).toHaveLength(3)
    expect(document.body.style.overflow).toBe('hidden')

    const closeButton = drawer!.querySelector(
      'button[aria-label="Close navigation menu"]',
    ) as HTMLButtonElement
    expect(document.activeElement).toBe(closeButton)

    // Focus wraps from the first control back to the last one.
    const focusable = Array.from(
      drawer!.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled])',
      ),
    ).filter((element) => element.tabIndex !== -1)
    const lastFocusable = focusable[focusable.length - 1]
    act(() => {
      closeButton.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Tab',
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      )
    })
    expect(document.activeElement).toBe(lastFocusable)

    act(() => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      )
    })
    expect(container.querySelector('#mobile-navigation')).toBeNull()
    expect(menuButton!.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(menuButton)
    expect(document.body.style.overflow).toBe('')

    act(() => {
      menuButton!.click()
    })
    const weatherLink = container.querySelector(
      '#mobile-navigation a[href="#/weather"]',
    ) as HTMLAnchorElement
    act(() => {
      // Prevent jsdom's delayed native hash navigation; the app handler should close the drawer.
      weatherLink.addEventListener('click', (event) => event.preventDefault(), {
        once: true,
      })
      weatherLink.click()
    })
    expect(container.querySelector('#mobile-navigation')).toBeNull()
    goToHash('#/weather')
    expect(container.textContent).toContain('No trip plan to inspect yet')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('fills the shared Dashboard form from an example without calling the API', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    window.location.hash = '#/'
    renderApp()

    const form = container.querySelector('form')
    expect(form).toBeTruthy()
    const example = findButtonByText(container, 'Dallas')
    act(() => {
      example.click()
    })

    expect(window.location.hash).toBe('#/')
    expect(container.querySelectorAll('form')).toHaveLength(1)
    expect(container.querySelector('#dashboard-heading')?.textContent).toBe(
      'Dashboard',
    )
    expect(container.textContent).toContain('Dallas, TX, USA')
    expect(container.textContent).toContain('Kansas City, MO, USA')
    expect(container.textContent).toContain('Change origin')
    expect(container.textContent).toContain('Change destination')
    const loadInput = container.querySelector('#load-lbs') as HTMLInputElement
    const intervalSelect = container.querySelector(
      '#checkpoint-interval',
    ) as HTMLSelectElement
    expect(loadInput.value).toBe('30000')
    expect(intervalSelect.value).toBe('50')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('preserves form values, results, selected route, and selected hour across pages with one planning request', async () => {
    const fetchMock = planFetchMock()
    vi.stubGlobal('fetch', fetchMock)
    window.location.hash = '#/planner'
    renderApp()

    act(() => {
      findButtonByText(container, 'Dallas').click()
    })
    await submitPlannerForm(container)

    const planCalls = () =>
      fetchMock.mock.calls.filter(([input]) =>
        String(input).endsWith('/trips/plan/'),
      ).length
    expect(planCalls()).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    let map = container.querySelector('[data-testid="trip-map"]') as HTMLElement
    expect(map.dataset.hasPlan).toBe('true')
    expect(map.dataset.selectedRoute).toBe('A')
    expect(map.dataset.selectedHour).toBe('0')
    expect(map.dataset.layoutKey).toBe('summary')
    expect(container.querySelector('#recommendation-heading')?.textContent).toBe(
      'Route A — Direct',
    )

    act(() => {
      findButtonByText(container, 'Longer alternative').click()
    })
    await waitForUi()
    expect(map.dataset.selectedRoute).toBe('B')

    const hourSlider = container.querySelector(
      '#heatmap-hour',
    ) as HTMLInputElement
    act(() => {
      setControlValue(hourSlider, '1')
    })
    await waitForUi()
    expect(map.dataset.selectedHour).toBe('1')

    goToHash('#/')
    expect(container.querySelector('#dashboard-heading')).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    goToHash('#/weather')
    expect(
      container.querySelector('#selected-route-heading')?.textContent,
    ).toBe('Route B — Longer alternative')
    const weatherRouteButtons = Array.from(
      container.querySelectorAll('button[aria-pressed]'),
    ) as HTMLButtonElement[]
    expect(
      weatherRouteButtons.find((button) =>
        button.textContent?.includes('Longer alternative'),
      )?.getAttribute('aria-pressed'),
    ).toBe('true')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    goToHash('#/guide')
    expect(container.textContent).toContain(
      'How WeatherRoute builds and ranks routes',
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)

    goToHash('#/planner')
    map = container.querySelector('[data-testid="trip-map"]') as HTMLElement
    expect(map.dataset.hasPlan).toBe('true')
    expect(map.dataset.selectedRoute).toBe('B')
    expect(map.dataset.selectedHour).toBe('1')
    expect(map.dataset.layoutKey).toBe('summary')
    expect(container.textContent).toContain('Dallas, TX, USA → Kansas City, MO, USA')
    expect(container.textContent).toContain('30,000 lb')
    expect(container.textContent).toContain('Every 50 mi')

    act(() => {
      findButtonByText(container, 'Edit').click()
    })
    expect(container.querySelector('form')).toBeTruthy()
    expect(container.textContent).toContain('Dallas, TX, USA')
    expect(container.textContent).toContain('Kansas City, MO, USA')
    expect(
      (container.querySelector('#load-lbs') as HTMLInputElement).value,
    ).toBe('30000')
    expect(
      (container.querySelector('#checkpoint-interval') as HTMLSelectElement)
        .value,
    ).toBe('50')
    expect(container.querySelector('#recommendation-heading')).toBeTruthy()
    expect(planCalls()).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows an empty Weather Details state with a link to the Dashboard and no API calls', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    window.location.hash = '#/weather'
    renderApp()

    expect(container.textContent).toContain('Checkpoint weather and risk')
    expect(container.textContent).toContain('No trip plan to inspect yet')
    const link = container.querySelector(
      '#weather-empty-heading ~ p ~ a',
    ) as HTMLAnchorElement | null
    expect(link?.getAttribute('href')).toBe('#/')
    expect(link?.textContent).toContain('Go to Dashboard')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows results on the Dashboard from shared state without another request', async () => {
    const fetchMock = planFetchMock()
    vi.stubGlobal('fetch', fetchMock)
    window.location.hash = '#/'
    renderApp()

    expect(container.querySelector('#dashboard-heading')?.textContent).toBe(
      'Dashboard',
    )
    act(() => {
      findButtonByText(container, 'Dallas').click()
    })
    await submitPlannerForm(container)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(container.querySelector('#recommendation-heading')?.textContent).toBe(
      'Route A — Direct',
    )
    const map = container.querySelector('[data-testid="trip-map"]') as HTMLElement
    expect(map.dataset.hasPlan).toBe('true')
    expect(map.dataset.selectedRoute).toBe('A')
    expect(container.textContent).toContain('Dallas, TX, USA → Kansas City, MO, USA')
    expect(container.textContent).toContain('30,000 lb')
    expect(container.textContent).toContain('Every 50 mi')

    goToHash('#/weather')
    expect(
      container.querySelector('#selected-route-heading')?.textContent,
    ).toBe('Route A — Direct')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    goToHash('#/')
    expect(container.querySelector('#recommendation-heading')?.textContent).toBe(
      'Route A — Direct',
    )
    expect(
      (container.querySelector('[data-testid="trip-map"]') as HTMLElement).dataset
        .selectedRoute,
    ).toBe('A')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows all route recommendation cards and syncs A/B/C selection with the map without changing backend recommendation', async () => {
    const plan = planFixture()
    const routeA = plan.routes[0]
    const routeB = plan.routes[1]
    const routeC = {
      ...routeA,
      id: 'C',
      route_id: 'C',
      label: 'Right alternative',
      distance_m: 80_467.2,
      distance_miles: 50,
      duration_seconds: 9_000,
      duration_minutes: 150,
      last_eta_utc: '2026-12-19T23:30:00+00:00',
      checkpoint_count: 3,
      owned_miles_total: 50,
      complete: true,
      metrics: {
        complete: true,
        checkpoint_count: 3,
        unavailable_checkpoint_count: 0,
        low_miles: 30,
        moderate_miles: 10,
        high_miles: 10,
        severe_miles: 0,
        no_travel_miles: 0,
        average_risk: 0.6,
        duration_seconds: 9_000,
        duration_minutes: 150,
        owned_miles_total: 50,
      },
      checkpoints: [
        checkpoint(0, { owned_miles: 15 }),
        checkpoint(1, {
          distance_miles: 25,
          elapsed_seconds: 4_500,
          eta_utc: '2026-12-19T22:15:00+00:00',
          owned_miles: 15,
          is_destination: false,
          weather: {
            wind_speed_mph: 28,
            rain_inches: 0.25,
            snowfall_inches: 0.5,
          },
          risk: riskResult('Moderate'),
          risk_level: 'Moderate',
          risk_reason: 'Rain 0.25 in/hr is Moderate.',
        }),
        checkpoint(2, {
          distance_miles: 50,
          elapsed_seconds: 9_000,
          eta_utc: '2026-12-19T23:30:00+00:00',
          owned_miles: 20,
          weather: {
            wind_speed_mph: 36,
            rain_inches: 0,
            snowfall_inches: 0,
          },
          risk: riskResult('High'),
          risk_level: 'High',
          risk_reason: 'Wind 36 mph is High (35 to <45 mph).',
        }),
      ],
    }
    routeA.metrics = {
      ...routeA.metrics,
      low_miles: 15,
      moderate_miles: 10,
      high_miles: 5,
      severe_miles: 5,
      no_travel_miles: 5,
      average_risk: 2.4,
    }
    plan.routes = [routeA, routeB, routeC]
    plan.ranking = ['C', 'A']
    plan.recommended_route_id = 'C'
    plan.recommendation = {
      recommended_route_id: 'C',
      action: 'recommend_route',
      reason: 'Route C is recommended because it has no No Travel miles.',
      ranked_route_ids: ['C', 'A'],
      incomplete_route_ids: ['B'],
    }

    const fetchMock = planFetchMock(plan)
    vi.stubGlobal('fetch', fetchMock)
    window.location.hash = '#/'
    renderApp()

    act(() => {
      findButtonByText(container, 'Dallas').click()
    })
    await submitPlannerForm(container)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const cardFor = (routeId: string) =>
      container.querySelector(
        `[data-testid="route-recommendation-card"][data-route-id="${routeId}"]`,
      ) as HTMLButtonElement
    const cardA = cardFor('A')
    const cardB = cardFor('B')
    const cardC = cardFor('C')
    expect(cardA).toBeTruthy()
    expect(cardB).toBeTruthy()
    expect(cardC).toBeTruthy()
    expect(cardA.dataset.selected).toBe('false')
    expect(cardA.dataset.recommended).toBe('false')
    expect(cardB.dataset.selected).toBe('false')
    expect(cardB.dataset.recommended).toBe('false')
    expect(cardC.dataset.selected).toBe('true')
    expect(cardC.dataset.recommended).toBe('true')

    const timeZone = getBrowserTimeZone()
    const expectedArrival = formatLocalDateTime(routeC.last_eta_utc, {
      timeZone,
    })
    expect(cardA.textContent).toContain('Route A — Direct')
    expect(cardA.textContent).toContain('Ranked #2')
    expect(cardA.textContent).toContain('Distance')
    expect(cardA.textContent).toContain('40 mi')
    expect(cardA.textContent).toContain('Duration')
    expect(cardA.textContent).toContain('2 h')
    expect(cardA.textContent).toContain('Estimated arrival')
    expect(cardA.textContent).toContain(
      formatLocalDateTime(routeA.last_eta_utc, { timeZone }),
    )
    expect(cardA.textContent).toContain('Average risk')
    expect(cardA.textContent).toContain('2.40')
    expect(cardA.textContent).toContain('Checkpoints')
    expect(cardA.textContent).toContain('High: 5 mi')
    expect(cardA.textContent).toContain('Severe: 5 mi')
    expect(cardA.textContent).toContain('No Travel: 5 mi')
    expect(cardA.textContent).not.toContain('Recommended')

    expect(cardC.textContent).toContain('Route C — Right alternative')
    expect(cardC.textContent).toContain('Ranked #1')
    expect(cardC.textContent).toContain('Recommended')
    expect(cardC.textContent).toContain('Selected')
    expect(cardC.textContent).toContain('50 mi')
    expect(cardC.textContent).toContain('2 h 30 min')
    expect(cardC.textContent).toContain(expectedArrival)
    expect(cardC.textContent).toContain('0.60')
    expect(cardC.textContent).toContain('High: 10 mi')
    expect(cardC.textContent).toContain('Severe: 0 mi')
    expect(cardC.textContent).toContain('No Travel: 0 mi')
    expect(cardC.textContent).not.toContain('Unavailable')

    expect(cardB.textContent).toContain('Route B — Longer alternative')
    expect(cardB.textContent).toContain('Incomplete — cannot be ranked')
    expect(cardB.textContent).toContain('Unavailable: 45 mi')
    expect(cardB.textContent).toContain(
      'Incomplete route: weather data is unavailable at 2 of 2 checkpoints.',
    )
    expect(cardB.textContent).not.toContain('Low')
    expect(cardB.textContent).not.toContain('Recommended')

    const map = container.querySelector('[data-testid="trip-map"]') as HTMLElement
    expect(map.dataset.selectedRoute).toBe('C')
    expect(container.querySelector('#recommendation-heading')?.textContent).toBe(
      'Route C — Right alternative',
    )

    const guidanceFor = (routeId: string) =>
      container.querySelector(
        `[data-testid="driving-safety-instructions"][data-route-id="${routeId}"]`,
      ) as HTMLElement | null
    const summaryFor = (routeId: string) =>
      container.querySelector(
        `[data-testid="route-weather-summary"][data-route-id="${routeId}"]`,
      ) as HTMLElement | null

    let guidance = guidanceFor('C')
    let summary = summaryFor('C')
    expect(guidance).toBeTruthy()
    expect(summary).toBeTruthy()
    expect(
      guidance!.querySelectorAll(
        'ol[aria-label="Driving and safety instructions by checkpoint"] > li[data-checkpoint-index]',
      ),
    ).toHaveLength(3)
    expect(guidance!.textContent).toContain('Dallas, TX, USA → Kansas City, MO, USA')
    expect(guidance!.textContent).toContain('Checkpoint 1 · 25 mi from start')
    expect(guidance!.textContent).toContain('Moderate risk — monitor conditions')
    expect(guidance!.textContent).toContain('Rain 0.25 in/hr is Moderate.')
    expect(guidance!.textContent).toContain('High risk — use caution')
    expect(guidance!.textContent).toContain(
      'Wind 36 mph is High (35 to <45 mph).',
    )
    expect(guidance!.textContent).toContain('No load-rule increase applied')
    expect(summary!.textContent).toContain('Upcoming checkpoint weather')
    expect(summary!.textContent).toContain('Checkpoint 1')
    expect(summary!.textContent).toContain('25 mi from start')
    expect(summary!.textContent).toContain(
      formatLocalDateTime('2026-12-19T22:15:00+00:00', { timeZone }),
    )
    expect(summary!.textContent).toContain('28 mph')
    expect(summary!.textContent).toContain('0.25 in/hr')
    expect(summary!.textContent).toContain('0.5 in/hr')
    expect(summary!.textContent).toContain('Temperature')
    expect(summary!.textContent).toContain('Unavailable')
    expect(summary!.textContent).toContain('Not provided by planning API')
    expect(summary!.textContent).toContain('Weather availability')
    expect(summary!.textContent).toContain('Available')
    expect(
      summary!.querySelector('.wr-risk-badge')?.textContent?.trim(),
    ).toBe('Moderate')

    act(() => {
      cardA.click()
    })
    await waitForUi()
    expect(map.dataset.selectedRoute).toBe('A')
    expect(cardA.dataset.selected).toBe('true')
    expect(cardA.getAttribute('aria-pressed')).toBe('true')
    expect(cardC.dataset.selected).toBe('false')
    expect(cardC.dataset.recommended).toBe('true')
    expect(cardC.textContent).toContain('Recommended')
    expect(container.querySelector('#recommendation-heading')?.textContent).toBe(
      'Route C — Right alternative',
    )

    guidance = guidanceFor('A')
    summary = summaryFor('A')
    expect(guidanceFor('C')).toBeNull()
    expect(summaryFor('C')).toBeNull()
    expect(guidance).toBeTruthy()
    expect(summary).toBeTruthy()
    expect(guidance!.textContent).toContain('Route A — Direct')
    expect(guidance!.textContent).toContain('Moderate risk — monitor conditions')
    expect(summary!.textContent).toContain('Destination — Kansas City, MO, USA')
    expect(summary!.textContent).toContain('28 mph')
    expect(summary!.textContent).toContain('0.25 in/hr')
    expect(summary!.textContent).toContain('0.5 in/hr')
    expect(summary!.textContent).toContain('Unavailable')

    act(() => {
      cardB.click()
    })
    await waitForUi()
    expect(map.dataset.selectedRoute).toBe('B')
    expect(cardB.dataset.selected).toBe('true')
    expect(cardB.getAttribute('aria-pressed')).toBe('true')
    expect(cardC.dataset.selected).toBe('false')
    expect(cardC.dataset.recommended).toBe('true')
    expect(cardC.textContent).toContain('Recommended')
    expect(container.textContent).toContain('Route B — Longer alternative')

    guidance = guidanceFor('B')
    summary = summaryFor('B')
    expect(guidanceFor('A')).toBeNull()
    expect(summaryFor('A')).toBeNull()
    expect(guidance).toBeTruthy()
    expect(summary).toBeTruthy()
    const unavailableRows = Array.from(
      guidance!.querySelectorAll(
        'ol[aria-label="Driving and safety instructions by checkpoint"] > li[data-checkpoint-index]',
      ),
    ) as HTMLElement[]
    expect(unavailableRows).toHaveLength(2)
    expect(
      unavailableRows.every((row) => row.dataset.riskLevel === 'Unavailable'),
    ).toBe(true)
    expect(guidance!.textContent).toContain('Weather information unavailable')
    expect(guidance!.textContent).toContain(
      'Weather information is unavailable at 2 of 2 checkpoints',
    )
    expect(guidance!.textContent).toContain(
      'Weather unavailable — proceed with caution',
    )
    expect(guidance!.textContent).not.toContain('Low risk')
    expect(summary!.textContent).toContain('Temperature')
    expect(summary!.textContent).toContain('Unavailable')
    expect(summary!.textContent).toContain(
      'Weather data is unavailable for this checkpoint',
    )
    expect(summary!.textContent).not.toContain('0 mph')
    expect(summary!.textContent).not.toContain('0 in/hr')
    expect(
      summary!.querySelector('.wr-risk-badge')?.textContent?.trim(),
    ).toBe('Unavailable')

    act(() => {
      cardC.click()
    })
    await waitForUi()
    expect(map.dataset.selectedRoute).toBe('C')
    expect(cardC.dataset.selected).toBe('true')
    expect(cardC.dataset.recommended).toBe('true')
    expect(guidanceFor('C')).toBeTruthy()
    expect(summaryFor('C')).toBeTruthy()
    expect(guidanceFor('B')).toBeNull()
    expect(summaryFor('B')).toBeNull()
    expect(summaryFor('C')!.textContent).toContain('28 mph')

    goToHash('#/weather')
    expect(
      container.querySelector('#selected-route-heading')?.textContent,
    ).toBe('Route C — Right alternative')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows loading on the Dashboard and Weather Details while the shared plan request is pending', async () => {
    let resolvePlan!: (response: Response) => void
    const pendingPlan = new Promise<Response>((resolve) => {
      resolvePlan = resolve
    })
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/trips/plan/')) return pendingPlan
      return Promise.reject(new Error(`Unexpected request: ${url}`))
    })
    vi.stubGlobal('fetch', fetchMock)
    window.location.hash = '#/'
    renderApp()

    act(() => {
      findButtonByText(container, 'Dallas').click()
    })
    await submitPlannerForm(container)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    expect(container.querySelector('#dashboard-heading')?.textContent).toBe(
      'Dashboard',
    )
    const dashboardLoading = container.querySelector(
      'section[role="status"][aria-busy="true"]',
    )
    expect(dashboardLoading).toBeTruthy()
    expect(dashboardLoading?.textContent).toContain('Planning your trip…')
    expect(dashboardLoading?.textContent).toContain(
      'The form is locked while planning.',
    )
    expect(container.textContent).not.toContain('Start planning')

    goToHash('#/weather')
    const weatherLoadingHeading = container.querySelector(
      '#weather-loading-heading',
    )
    expect(weatherLoadingHeading?.textContent).toBe('Planning your trip…')
    const weatherLoadingCard = weatherLoadingHeading?.closest('section')
    expect(weatherLoadingCard?.getAttribute('role')).toBe('status')
    expect(weatherLoadingCard?.getAttribute('aria-busy')).toBe('true')
    expect(container.textContent).not.toContain('No trip plan to inspect yet')
    expect(container.textContent).not.toContain('Trip planning did not finish')

    await act(async () => {
      resolvePlan(jsonResponse(planFixture()))
      await pendingPlan
    })
    await waitForUi()

    expect(container.querySelector('#weather-loading-heading')).toBeNull()
    expect(
      container.querySelector('#selected-route-heading')?.textContent,
    ).toBe('Route A — Direct')

    goToHash('#/')
    expect(
      container.querySelector('section[role="status"][aria-busy="true"]'),
    ).toBeNull()
    expect(container.querySelector('#recommendation-heading')?.textContent).toBe(
      'Route A — Direct',
    )
    expect(
      (container.querySelector('[data-testid="trip-map"]') as HTMLElement).dataset
        .hasPlan,
    ).toBe('true')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows a shared planning error on the Dashboard and Weather Details', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/trips/plan/')) {
        return Promise.resolve(
          jsonResponse(
            {
              error: {
                code: 'service_unavailable',
                message: 'Planning service is busy.',
              },
            },
            503,
          ),
        )
      }
      return Promise.reject(new Error(`Unexpected request: ${url}`))
    })
    vi.stubGlobal('fetch', fetchMock)
    window.location.hash = '#/'
    renderApp()

    act(() => {
      findButtonByText(container, 'Dallas').click()
    })
    await submitPlannerForm(container)

    expect(container.querySelector('#dashboard-heading')?.textContent).toBe(
      'Dashboard',
    )
    expect(container.textContent).toContain('Could not plan the trip')
    const dashboardError = container.querySelector('section[role="alert"]')
    expect(dashboardError?.textContent).toContain('Planning service is busy.')
    expect(dashboardError?.textContent).toContain('Retry')
    expect(dashboardError?.querySelector('button')?.textContent).toContain(
      'Retry',
    )
    expect(container.querySelector('form')).toBeTruthy()
    expect(container.textContent).not.toContain('Start planning')

    goToHash('#/weather')
    const weatherErrorHeading = container.querySelector(
      '#weather-error-heading',
    )
    expect(weatherErrorHeading?.textContent).toBe('Trip planning did not finish')
    const weatherErrorCard = weatherErrorHeading?.closest('section')
    expect(weatherErrorCard?.getAttribute('role')).toBe('alert')
    expect(weatherErrorCard?.textContent).toContain('Planning service is busy.')
    expect(
      weatherErrorCard?.querySelector('a[href="#/"]')?.textContent,
    ).toContain('Back to Dashboard')
    expect(container.textContent).not.toContain('No trip plan to inspect yet')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('copies a plain-text trip summary and reports clipboard failures', async () => {
    const fetchMock = planFetchMock()
    vi.stubGlobal('fetch', fetchMock)
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    window.location.hash = '#/planner'
    renderApp()

    act(() => {
      findButtonByText(container, 'Dallas').click()
    })
    await submitPlannerForm(container)

    const summaryCard = container.querySelector(
      'section[aria-label="Current trip summary"]',
    )
    const copyButton = findButtonByText(container, 'Copy summary')
    await act(async () => {
      copyButton.click()
      await Promise.resolve()
    })
    await waitForUi()

    expect(writeText).toHaveBeenCalledTimes(1)
    const copiedText = String(writeText.mock.calls[0]?.[0])
    expect(copiedText).toContain(
      'WeatherRoute trip: Dallas, TX, USA → Kansas City, MO, USA',
    )
    expect(copiedText).toContain('Load: 30,000 lb')
    expect(copiedText).toContain('Checkpoints: every 50 mi')
    expect(copiedText).toContain('Decision: Route A — Direct')
    expect(copiedText).toContain(
      'Reason: Route A is recommended because it is the only complete route and has no No Travel miles.',
    )
    expect(copiedText).toContain('Route: 2 h · 40 mi · worst risk Moderate')
    expect(summaryCard?.textContent).toContain('Trip summary copied.')
    expect(copyButton.disabled).toBe(false)

    writeText.mockRejectedValueOnce(new Error('Clipboard permission denied'))
    await act(async () => {
      copyButton.click()
      await Promise.resolve()
    })
    await waitForUi()

    expect(writeText).toHaveBeenCalledTimes(2)
    expect(summaryCard?.textContent).toContain(
      'Could not copy. Select the trip details and copy them manually.',
    )
    expect(summaryCard?.textContent).not.toContain('Trip summary copied.')
    expect(copyButton.disabled).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('renders actual backend weather values in Weather Details and never classifies unavailable data as Low', async () => {
    const fetchMock = planFetchMock()
    vi.stubGlobal('fetch', fetchMock)
    window.location.hash = '#/planner'
    renderApp()

    act(() => {
      findButtonByText(container, 'Dallas').click()
    })
    await submitPlannerForm(container)
    goToHash('#/weather')

    expect(
      container.querySelector('#selected-route-heading')?.textContent,
    ).toBe('Route A — Direct')
    expect(container.textContent).toContain('Recommended')
    expect(container.textContent).toContain('Worst risk: Moderate')
    expect(container.textContent).toContain('Route weather highs')
    expect(container.textContent).toContain('28 mph')
    expect(container.textContent).toContain('0.25 in')
    expect(container.textContent).toContain('0.5 in')

    const worstSection = container.querySelector(
      '[data-weather-section="worst-checkpoints"]',
    )
    expect(worstSection?.getAttribute('data-route-id')).toBe('A')
    expect(worstSection?.textContent).toContain(
      'Highest reported risk on Route A — Direct',
    )
    expect(worstSection?.textContent).toContain(
      'Destination — Kansas City, MO, USA',
    )
    expect(worstSection?.textContent).toContain('Start — Dallas, TX, USA')
    expect(
      Array.from(worstSection?.querySelectorAll('.wr-risk-badge') ?? []).map(
        (badge) => badge.textContent?.trim(),
      ),
    ).toEqual(['Moderate', 'Low'])

    const riskChart = container.querySelector(
      '[data-chart="risk-by-distance"]',
    )
    expect(riskChart?.getAttribute('data-route-id')).toBe('A')
    expect(
      riskChart?.querySelectorAll('svg circle[data-checkpoint-index]'),
    ).toHaveLength(2)
    expect(
      riskChart?.querySelectorAll('svg path[data-risk-segment]'),
    ).toHaveLength(1)

    const windChart = container.querySelector('[data-chart="wind-speed"]')
    expect(windChart?.getAttribute('data-route-id')).toBe('A')
    expect(
      windChart?.querySelectorAll('svg circle[data-checkpoint-index]'),
    ).toHaveLength(2)
    expect(windChart?.querySelectorAll('[data-wind-threshold]')).toHaveLength(4)
    expect(windChart?.textContent).toContain('28 mph · risk Moderate')

    let rows = Array.from(
      container.querySelectorAll(
        'ol[aria-label="Weather details checkpoints"] > li',
      ),
    )
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain('Start — Dallas, TX, USA')
    expect(rows[0].textContent).toContain('10 mph')
    expect(rows[0].textContent).toContain('Weather risk is Low.')
    expect(rows[1].textContent).toContain('Destination — Kansas City, MO, USA')
    expect(rows[1].textContent).toContain('28 mph')
    expect(rows[1].textContent).toContain('0.25 in')
    expect(rows[1].textContent).toContain('0.5 in')
    expect(rows[1].textContent).toContain('Moderate')
    expect(rows[1].textContent).toContain('Weather risk is Moderate.')
    expect(
      rows[1].querySelector('.wr-risk-badge')?.textContent?.trim(),
    ).toBe('Moderate')

    const routeBButton = findButtonByText(container, 'Longer alternative')
    act(() => {
      routeBButton.click()
    })
    await waitForUi()

    expect(
      container.querySelector('#selected-route-heading')?.textContent,
    ).toBe('Route B — Longer alternative')
    expect(container.textContent).toContain('Risk: Unavailable')
    expect(container.textContent).toContain(
      'Incomplete route: weather data is unavailable at 2 of 2 checkpoints.',
    )
    expect(container.textContent).toContain('No weather reading available')
    expect(container.textContent).not.toContain('Worst risk: Low')
    expect(container.textContent).not.toContain('Highest wind 10 mph')

    const worstRouteB = container.querySelector(
      '[data-weather-section="worst-checkpoints"]',
    )
    expect(worstRouteB?.getAttribute('data-route-id')).toBe('B')
    expect(worstRouteB?.textContent).toContain(
      'Highest reported risk on Route B — Longer alternative',
    )
    expect(worstRouteB?.textContent).toContain(
      'No checkpoint risk levels are available for Route B.',
    )
    expect(worstRouteB?.querySelectorAll('li[data-checkpoint-index]')).toHaveLength(
      0,
    )
    expect(worstRouteB?.querySelector('.wr-risk-badge')).toBeNull()

    const riskRouteB = container.querySelector('[data-chart="risk-by-distance"]')
    expect(riskRouteB?.getAttribute('data-route-id')).toBe('B')
    const riskPointsRouteB = Array.from(
      riskRouteB?.querySelectorAll('svg circle[data-checkpoint-index]') ?? [],
    )
    expect(riskPointsRouteB).toHaveLength(2)
    for (const point of riskPointsRouteB) {
      expect(point.getAttribute('data-risk-level')).toBe('Unavailable')
    }
    expect(
      riskRouteB?.querySelectorAll('svg path[data-risk-segment]'),
    ).toHaveLength(0)
    expect(riskRouteB?.textContent).toContain('0 rated')

    const windRouteB = container.querySelector('[data-chart="wind-speed"]')
    expect(windRouteB?.getAttribute('data-route-id')).toBe('B')
    expect(
      windRouteB?.querySelectorAll('svg circle[data-checkpoint-index]'),
    ).toHaveLength(0)
    expect(
      windRouteB?.querySelectorAll('svg path[data-wind-segment]'),
    ).toHaveLength(0)
    expect(windRouteB?.textContent).toContain(
      'No available wind readings for Route B.',
    )
    expect(windRouteB?.querySelectorAll('[data-wind-threshold]')).toHaveLength(4)

    rows = Array.from(
      container.querySelectorAll(
        'ol[aria-label="Weather details checkpoints"] > li',
      ),
    )
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row.querySelector('.wr-risk-badge')?.textContent?.trim()).toBe(
        'Unavailable',
      )
      expect(row.textContent).not.toContain('Low')
      expect(row.textContent).toContain('Unavailable')
      expect(row.textContent).toContain(
        'Weather data is unavailable: wind speed missing.',
      )
    }

    const highsSection = container.querySelector(
      '#weather-highlights-heading',
    )?.parentElement
    expect(highsSection?.textContent).toContain('Unavailable')
    expect(highsSection?.textContent).not.toContain('28 mph')
    expect(highsSection?.textContent).not.toContain('0.25 in')
    expect(
      highsSection?.querySelectorAll('.grid > div').length,
    ).toBe(3)

    expect(
      Array.from(container.querySelectorAll('button[aria-pressed]')).map(
        (button) => button.getAttribute('aria-pressed'),
      ),
    ).toEqual(['false', 'true'])

    goToHash('#/planner')
    const map = container.querySelector('[data-testid="trip-map"]') as HTMLElement
    expect(map.dataset.selectedRoute).toBe('B')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shows a no-routes state in Weather Details when a plan has no route options', async () => {
    const fetchMock = planFetchMock(planFixture({ routes: [], ranking: [] }))
    vi.stubGlobal('fetch', fetchMock)
    window.location.hash = '#/planner'
    renderApp()

    act(() => {
      findButtonByText(container, 'Dallas').click()
    })
    await submitPlannerForm(container)
    goToHash('#/weather')

    expect(container.textContent).toContain('No routes to inspect')
    expect(container.textContent).toContain('Back to Dashboard')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('renders the backend-verified Routing Guide without making API calls', () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    window.location.hash = '#/guide'
    renderApp()

    const text = container.textContent ?? ''
    expect(text).toContain('How WeatherRoute builds and ranks routes')
    expect(container.querySelector('#guide-route-generation')).toBeTruthy()
    expect(container.querySelector('#guide-risk-thresholds')).toBeTruthy()
    expect(container.querySelector('#guide-load-rules')).toBeTruthy()
    expect(container.querySelector('#guide-ranking')).toBeTruthy()
    expect(container.querySelector('#guide-sampling')).toBeTruthy()
    expect(container.querySelector('#guide-limitations')).toBeTruthy()

    expect(text).toContain('driving-hgv')
    expect(text).toContain('35,000 lb')
    expect(text).toContain('14 openrouteservice calls')
    expect(text).toContain('Longer left alternative')
    expect(text).toContain('25 km radius')
    expect(text).toContain('below 90%')
    expect(text).toContain('three decimal places')
    expect(text).toContain('Unavailable is never classified as Low')
    expect(text).toContain('greater than 30,000 lb')
    expect(text).toContain('greater than 40,000 lb')
    expect(text).toContain('exactly 30,000 lb does not')
    expect(text).toContain('exactly 40,000 lb does not')
    expect(text).toContain('No Travel miles')
    expect(text).toContain('Severe miles')
    expect(text).toContain('High miles')
    expect(text).toContain('Distance-weighted average risk')
    expect(text).toContain('no_complete_route')
    expect(text).toContain('delay_departure')
    expect(text).toContain('±12.5 and ±25 miles')
    expect(text).toContain('capped at 80 points')
    expect(text).toContain('49 hourly offsets')
    expect(text).toContain('384 hours')
    expect(text).toContain('25 m tolerance')
    expect(text).toContain('not shared across server workers')

    const rows = Array.from(container.querySelectorAll('tbody tr'))
    expect(rows).toHaveLength(3)
    expect(rows[0].textContent).toContain('Wind (mph)')
    expect(rows[0].textContent).toContain('≥ 55')
    expect(rows[1].textContent).toContain('Rain (in/hr)')
    expect(rows[1].textContent).toContain('0.50 to 1.00')
    expect(rows[1].textContent).toContain('> 1.00')
    expect(rows[2].textContent).toContain('Snow (in/hr)')
    expect(rows[2].textContent).toContain('2.0 to 3.0')
    expect(rows[2].textContent).toContain('> 3.0')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
