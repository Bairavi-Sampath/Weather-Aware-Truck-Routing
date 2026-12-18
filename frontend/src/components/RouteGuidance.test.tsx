// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type {
  PlanCheckpoint,
  PlanResponse,
  PlanRoute,
  RiskLevel,
  RiskResult,
} from '../lib/api'
import { formatLocalDateTime, getBrowserTimeZone } from '../lib/planForm'
import {
  checkpointLoadRuleText,
  checkpointPlaceLabel,
  checkpointSafetyGuidance,
  upcomingCheckpoint,
} from '../lib/routeGuidance'
import { DrivingSafetyInstructions } from './DrivingSafetyInstructions'
import { RouteWeatherSummary } from './RouteWeatherSummary'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const UNAVAILABLE_RISK: RiskResult = {
  level: null,
  available: false,
  status: 'unavailable',
  reason: 'Weather data is unavailable: wind speed missing.',
  base_level: null,
  load_rule_applied: false,
  load_rule_effect: null,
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

function makeCheckpoint(
  index: number,
  overrides: Partial<PlanCheckpoint> = {},
): PlanCheckpoint {
  return {
    index,
    distance_miles: index * 50,
    latitude: 47.6062,
    longitude: -122.3321,
    elapsed_seconds: index * 3_600,
    eta_utc: `2026-12-19T${String(21 + index).padStart(2, '0')}:00:00+00:00`,
    owned_miles: 50,
    is_start: index === 0,
    is_destination: false,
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

function makeCheckpointWithRisk(
  index: number,
  level: RiskLevel,
  overrides: Partial<PlanCheckpoint> = {},
): PlanCheckpoint {
  return makeCheckpoint(index, {
    risk: riskResult(level),
    risk_level: level,
    risk_reason: `Weather risk is ${level}.`,
    ...overrides,
  })
}

function makePlan(checkpoints: PlanCheckpoint[]): PlanResponse {
  const route: PlanRoute = {
    id: 'A',
    route_id: 'A',
    label: 'Direct',
    distance_m: 321_868.8,
    distance_miles: 200,
    duration_seconds: 18_000,
    duration_minutes: 300,
    last_eta_utc: '2026-12-20T02:00:00+00:00',
    checkpoint_count: checkpoints.length,
    owned_miles_total: 200,
    complete: true,
    metrics: {
      complete: true,
      checkpoint_count: checkpoints.length,
      unavailable_checkpoint_count: 0,
      low_miles: 50,
      moderate_miles: 50,
      high_miles: 50,
      severe_miles: 50,
      no_travel_miles: 50,
      average_risk: 1.5,
      duration_seconds: 18_000,
      duration_minutes: 300,
      owned_miles_total: 200,
    },
    geometry: {
      type: 'LineString',
      coordinates: [
        [47.6062, -122.3321],
        [45.5231, -122.6765],
      ],
    },
    geometry_point_count: 2,
    original_geometry_point_count: 2,
    checkpoints,
  }

  return {
    origin: { lat: 47.6062, lon: -122.3321, label: 'Seattle, WA, USA' },
    destination: {
      lat: 45.5231,
      lon: -122.6765,
      label: 'Portland, OR, USA',
    },
    departure_utc: '2026-12-19T21:00:00+00:00',
    load_lbs: 45_000,
    checkpoint_interval_miles: 50,
    forecast_window: {
      start_utc: '2026-12-19T21:00:00+00:00',
      end_utc: '2026-12-22T00:00:00+00:00',
      hours: 52,
      last_route_eta_utc: '2026-12-20T02:00:00+00:00',
    },
    routes: [route],
    ranking: ['A'],
    recommendation: {
      recommended_route_id: 'A',
      action: 'recommend_route',
      reason: 'Route A is recommended.',
      ranked_route_ids: ['A'],
      incomplete_route_ids: [],
    },
    recommended_route_id: 'A',
    heatmap_points: [],
    heatmap_point_count: 0,
    warnings: [],
    geometry_simplification: {
      tolerance_m: 25,
      original_points: 2,
      response_points: 2,
    },
    generated_at: '2026-12-16T12:00:00+00:00',
    elapsed_ms: 100,
    timings_ms: {
      geocoding: 10,
      routing: 20,
      sampling_weather: 30,
      risk_recommendation: 10,
      geometry_simplification: 5,
      total: 100,
    },
    route_cache_hit: false,
    ors_calls_used: null,
    response_size_bytes: 1024,
  }
}

describe('route guidance helpers', () => {
  it('maps checkpoint place labels, upcoming checkpoint selection, and load-rule explanations', () => {
    const data = makePlan([])
    const start = makeCheckpoint(0, { is_start: true })
    const middle = makeCheckpoint(1)
    const destination = makeCheckpoint(2, { is_destination: true })

    expect(checkpointPlaceLabel(start, data)).toBe('Start — Seattle, WA, USA')
    expect(checkpointPlaceLabel(middle, data)).toBe('Checkpoint 1')
    expect(checkpointPlaceLabel(destination, data)).toBe(
      'Destination — Portland, OR, USA',
    )

    expect(upcomingCheckpoint({ checkpoints: [start, middle, destination] })).toBe(
      middle,
    )
    expect(upcomingCheckpoint({ checkpoints: [start] })).toBe(start)
    expect(upcomingCheckpoint({ checkpoints: [] })).toBeNull()

    expect(
      checkpointLoadRuleText({
        load_rule_applied: true,
        load_rule_effect: 'Load rule raised risk to Severe.',
      }),
    ).toBe('Load rule raised risk to Severe.')
    expect(
      checkpointLoadRuleText({
        load_rule_applied: true,
        load_rule_effect: null,
      }),
    ).toContain('load rule was applied')
    expect(
      checkpointLoadRuleText({
        load_rule_applied: false,
        load_rule_effect: null,
      }),
    ).toBe('No load-rule increase applied at this checkpoint.')
  })

  it('provides conservative safety guidance for every backend risk level and missing weather', () => {
    const cases: Array<[RiskLevel | null, boolean, string, string]> = [
      ['Low', true, 'Low risk', 'Low risk was reported'],
      ['Moderate', true, 'Moderate risk — monitor conditions', 'Moderate risk'],
      ['High', true, 'High risk — use caution', 'Use caution'],
      ['Severe', true, 'Severe risk — review before departure', 'before departure'],
      ['No Travel', true, 'No Travel — do not travel', 'Do not travel'],
      [null, false, 'Weather unavailable — proceed with caution', 'unavailable'],
      [null, true, 'Risk unavailable — proceed with caution', 'unavailable'],
    ]

    for (const [level, weatherAvailable, expectedTitle, expectedInstruction] of cases) {
      const guidance = checkpointSafetyGuidance({
        weather_available: weatherAvailable,
        risk_available: level !== null,
        risk_level: level,
      })
      expect(guidance.title).toBe(expectedTitle)
      expect(guidance.instruction).toContain(expectedInstruction)
    }
  })
})

describe('selected route guidance components', () => {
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
  })

  function render(node: React.ReactNode) {
    act(() => {
      root.render(node)
    })
  }

  it('renders Low, Moderate, High, Severe, No Travel, and unavailable checkpoints from backend data', () => {
    const checkpoints: PlanCheckpoint[] = [
      makeCheckpoint(0, { is_start: true }),
      makeCheckpointWithRisk(1, 'Moderate', {
        risk_reason: 'Rain 0.25 in/hr is Moderate.',
      }),
      makeCheckpointWithRisk(2, 'High', {
        risk_reason: 'Wind 36 mph is High (35 to <45 mph).',
      }),
      makeCheckpointWithRisk(3, 'Severe', {
        risk_reason: 'Wind 42 mph is Severe (35 to <45 mph).',
        load_rule_applied: true,
        load_rule_effect:
          'Wind 42 mph with load 45,000 lb exceeds the 40,000 lb load limit for 35 to <45 mph winds, raising the risk from High to Severe.',
      }),
      makeCheckpointWithRisk(4, 'No Travel', {
        risk_reason: 'Wind 56 mph is No Travel (55+ mph).',
      }),
      makeCheckpoint(5, {
        is_destination: true,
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
      }),
    ]
    const data = makePlan(checkpoints)
    const route = data.routes[0]

    render(
      <DrivingSafetyInstructions
        data={data}
        route={route}
        timeZone={getBrowserTimeZone()}
      />,
    )

    const text = container.textContent ?? ''
    expect(text).toContain('Driving & safety instructions')
    expect(text).toContain('This is not turn-by-turn navigation.')
    expect(text).toContain('Seattle, WA, USA → Portland, OR, USA')

    const rows = Array.from(
      container.querySelectorAll('li[data-checkpoint-index]'),
    ) as HTMLElement[]
    expect(rows.map((row) => row.dataset.riskLevel)).toEqual([
      'Low',
      'Moderate',
      'High',
      'Severe',
      'No Travel',
      'Unavailable',
    ])
    expect(rows[0].textContent).toContain('Start — Seattle, WA, USA')
    expect(rows[0].textContent).toContain('Checkpoint 0 · 0 mi from start')
    expect(
      rows[0].textContent?.includes(
        formatLocalDateTime(checkpoints[0].eta_utc, {
          timeZone: getBrowserTimeZone(),
        }),
      ),
    ).toBe(true)
    expect(rows[0].textContent).toContain('Low risk')
    expect(rows[0].textContent).toContain('Weather risk is Low.')

    expect(rows[1].textContent).toContain('Moderate risk — monitor conditions')
    expect(rows[1].textContent).toContain('Rain 0.25 in/hr is Moderate.')

    expect(rows[2].textContent).toContain('High risk — use caution')
    expect(rows[2].textContent).toContain(
      'Wind 36 mph is High (35 to <45 mph).',
    )

    expect(rows[3].textContent).toContain(
      'Severe risk — review before departure',
    )
    expect(rows[3].textContent).toContain(
      'Wind 42 mph with load 45,000 lb exceeds the 40,000 lb load limit',
    )

    expect(rows[4].textContent).toContain('No Travel — do not travel')
    expect(rows[4].textContent).toContain('Wind 56 mph is No Travel (55+ mph).')
    expect(rows[4].textContent).toContain('Checkpoint 4 · 200 mi from start')

    expect(rows[5].textContent).toContain(
      'Weather unavailable — proceed with caution',
    )
    expect(rows[5].textContent).toContain('Weather availability')
    expect(rows[5].textContent).toContain('Unavailable')
    expect(rows[5].textContent).not.toContain('Low risk')

    expect(
      container.querySelector('[data-testid="no-travel-alert"]')?.textContent,
    ).toContain('Do not travel on Route A')
    expect(
      container.querySelector('[data-testid="no-travel-alert"]')?.textContent,
    ).toContain('checkpoint 4 (200 mi)')
    expect(
      container.querySelector('[data-testid="severe-risk-alert"]')?.textContent,
    ).toContain('Severe risk — review this route before departure')
    expect(
      container.querySelector('[data-testid="severe-risk-alert"]')?.textContent,
    ).toContain('checkpoint 3 (150 mi)')
    expect(
      container.querySelector('[data-testid="unavailable-weather-alert"]')
        ?.textContent,
    ).toContain('Weather information unavailable')
    expect(
      container.querySelector('[data-testid="unavailable-weather-alert"]')
        ?.textContent,
    ).toContain('Weather information is unavailable at 1 of 6 checkpoints')
    expect(text).not.toMatch(/turn left|turn right|merge onto|exit \d|speed limit/i)
  })

  it('shows upcoming checkpoint weather values, availability, and unavailable temperature', () => {
    const checkpoints = [
      makeCheckpoint(0, { is_start: true }),
      makeCheckpointWithRisk(1, 'Moderate', {
        distance_miles: 50,
        weather: {
          wind_speed_mph: 28,
          rain_inches: 0.25,
          snowfall_inches: 0.5,
        },
        risk_reason: 'Rain 0.25 in/hr is Moderate.',
      }),
      makeCheckpointWithRisk(2, 'High'),
    ]
    const data = makePlan(checkpoints)
    const timeZone = getBrowserTimeZone()

    render(
      <RouteWeatherSummary
        data={data}
        route={data.routes[0]}
        timeZone={timeZone}
      />,
    )

    const summary = container.querySelector(
      '[data-testid="route-weather-summary"]',
    ) as HTMLElement
    expect(summary.dataset.routeId).toBe('A')
    const text = summary.textContent ?? ''
    expect(text).toContain('Route A — Direct')
    expect(text).toContain(`Times in ${timeZone}`)
    expect(text).toContain('Upcoming checkpoint')
    expect(text).toContain('Checkpoint 1')
    expect(text).toContain('50 mi from start')
    expect(text).toContain(
      formatLocalDateTime(checkpoints[1].eta_utc, { timeZone }),
    )
    expect(text).toContain('Wind speed')
    expect(text).toContain('28 mph')
    expect(text).toContain('Rain rate')
    expect(text).toContain('0.25 in/hr')
    expect(text).toContain('Snowfall rate')
    expect(text).toContain('0.5 in/hr')
    expect(text).toContain('Temperature')
    expect(text).toContain('Unavailable')
    expect(text).toContain('Not provided by planning API')
    expect(text).toContain('Weather availability')
    expect(text).toContain('Available')
    expect(summary.querySelector('.wr-risk-badge')?.textContent?.trim()).toBe(
      'Moderate',
    )
    expect(
      summary.querySelector('[data-testid="weather-summary-warning"]'),
    ).toBeNull()
  })

  it('never shows missing weather as zero or Low risk and renders unavailable temperature', () => {
    const alreadyUnavailable = makeCheckpoint(1, {
      distance_miles: 50,
      eta_utc: '2026-12-19T22:00:00+00:00',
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
    const staleRiskWithMissingValue = makeCheckpoint(2, {
      weather: {
        wind_speed_mph: null,
        rain_inches: 0,
        snowfall_inches: 0,
      },
      weather_available: true,
      risk: riskResult('Low'),
      risk_level: 'Low',
      risk_reason: 'Weather risk is Low.',
      risk_available: false,
    })
    const partialData = makePlan([makeCheckpoint(0, { is_start: true }), staleRiskWithMissingValue])
    const unavailableData = makePlan([
      makeCheckpoint(0, { is_start: true }),
      alreadyUnavailable,
    ])
    const timeZone = getBrowserTimeZone()

    render(
      <RouteWeatherSummary
        data={partialData}
        route={partialData.routes[0]}
        timeZone={timeZone}
      />,
    )
    let summary = container.querySelector(
      '[data-testid="route-weather-summary"]',
    ) as HTMLElement
    expect(summary.textContent).toContain('Unavailable')
    expect(summary.textContent).toContain('0 in/hr')
    expect(summary.textContent).not.toContain('0 mph')
    expect(summary.querySelector('.wr-risk-badge')?.textContent?.trim()).toBe(
      'Unavailable',
    )
    expect(
      summary.querySelector('[data-testid="weather-summary-warning"]')
        ?.textContent,
    ).toContain(
      'Some weather values are unavailable for this checkpoint. Missing values are shown as Unavailable and are not treated as zero or Low risk.',
    )
    expect(summary.textContent).toContain('Temperature')
    expect(summary.textContent).toContain('Unavailable')

    render(
      <RouteWeatherSummary
        data={unavailableData}
        route={unavailableData.routes[0]}
        timeZone={timeZone}
      />,
    )
    summary = container.querySelector(
      '[data-testid="route-weather-summary"]',
    ) as HTMLElement
    expect(summary.querySelectorAll('.wr-risk-badge')).toHaveLength(1)
    expect(summary.querySelector('.wr-risk-badge')?.textContent?.trim()).toBe(
      'Unavailable',
    )
    expect(summary.textContent).not.toContain('0 mph')
    expect(summary.textContent).not.toContain('0 in/hr')
    expect(summary.textContent).not.toContain('Weather risk is Low')
    expect(summary.textContent).toContain(
      'Weather data is unavailable for this checkpoint. Missing values are shown as Unavailable and are not treated as zero or Low risk.',
    )
    expect(summary.textContent).toContain('Weather availability')
    expect(summary.textContent).toContain('Temperature')
    expect(summary.textContent).toContain('Unavailable')
  })

  it('shows an explicit unavailable state when a route has no checkpoints', () => {
    const data = makePlan([])
    render(
      <RouteWeatherSummary
        data={data}
        route={data.routes[0]}
        timeZone={getBrowserTimeZone()}
      />,
    )
    const summary = container.querySelector(
      '[data-testid="route-weather-summary"]',
    ) as HTMLElement
    expect(summary.textContent).toContain('No checkpoint weather is available')
    expect(summary.textContent).toContain('Temperature: Unavailable')
  })
})
