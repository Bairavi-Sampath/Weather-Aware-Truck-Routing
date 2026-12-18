// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type {
  PlanCheckpoint,
  PlanRoute,
  RiskLevel,
  RiskResult,
  RouteMetrics,
} from '../lib/api'
import {
  RISK_CHART_GEOMETRY,
  RiskByDistanceChart,
  riskChartX,
  riskChartY,
} from './RiskByDistanceChart'
import {
  WIND_CHART_GEOMETRY,
  WindSpeedChart,
  windChartX,
  windChartY,
} from './WindSpeedChart'
import { WorstCheckpoints } from './WorstCheckpoints'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

function riskResult(
  level: RiskLevel | null,
  available: boolean,
): RiskResult {
  return {
    level,
    available,
    status: available ? 'available' : 'unavailable',
    reason: available
      ? `Weather risk is ${level}.`
      : 'Weather data is unavailable.',
    base_level: level,
    load_rule_applied: false,
    load_rule_effect: null,
  }
}

type CheckpointOptions = {
  wind?: number | null
  riskLevel?: RiskLevel | null
  weatherAvailable?: boolean
  riskAvailable?: boolean
  isDestination?: boolean
  reason?: string
}

function makeCheckpoint(
  index: number,
  distanceMiles: number,
  options: CheckpointOptions = {},
): PlanCheckpoint {
  const riskLevel =
    options.riskLevel === undefined ? 'Low' : options.riskLevel
  const riskAvailable = options.riskAvailable ?? riskLevel !== null
  const weatherAvailable = options.weatherAvailable ?? true
  return {
    index,
    distance_miles: distanceMiles,
    latitude: 32 + index * 0.1,
    longitude: -96 + index * 0.1,
    elapsed_seconds: index * 1800,
    eta_utc: '2026-12-19T21:00:00+00:00',
    owned_miles: 20,
    is_start: index === 0,
    is_destination: options.isDestination ?? false,
    weather: {
      wind_speed_mph: options.wind === undefined ? 10 : options.wind,
      rain_inches: 0.25,
      snowfall_inches: 0.5,
    },
    weather_available: weatherAvailable,
    risk: riskResult(riskLevel, riskAvailable),
    risk_level: riskLevel,
    risk_reason:
      options.reason ??
      (weatherAvailable
        ? `Weather risk is ${riskLevel ?? 'unavailable'}.`
        : 'Weather data is unavailable: wind speed missing.'),
    risk_available: riskAvailable,
    load_rule_applied: false,
    load_rule_effect: null,
  }
}

function makeMetrics(checkpointCount: number): RouteMetrics {
  return {
    complete: true,
    checkpoint_count: checkpointCount,
    unavailable_checkpoint_count: 0,
    low_miles: 20,
    moderate_miles: 20,
    high_miles: 20,
    severe_miles: 20,
    no_travel_miles: 0,
    average_risk: 0.75,
    duration_seconds: 7200,
    duration_minutes: 120,
    owned_miles_total: 100,
  }
}

function makeRoute(
  checkpoints: PlanCheckpoint[],
  options: { distanceMiles?: number; routeId?: string; label?: string } = {},
): PlanRoute {
  const distanceMiles = options.distanceMiles ?? 100
  const routeId = options.routeId ?? 'A'
  return {
    id: routeId,
    route_id: routeId,
    label: options.label ?? 'Direct',
    distance_m: distanceMiles * 1609.344,
    distance_miles: distanceMiles,
    duration_seconds: 7200,
    duration_minutes: 120,
    last_eta_utc: '2026-12-19T23:00:00+00:00',
    checkpoint_count: checkpoints.length,
    owned_miles_total: distanceMiles,
    complete: true,
    metrics: makeMetrics(checkpoints.length),
    geometry: {
      type: 'LineString',
      coordinates: [
        [32.7767, -96.797],
        [39.0997, -94.5786],
      ],
    },
    geometry_point_count: 2,
    original_geometry_point_count: 2,
    checkpoints,
  }
}

describe('Weather insight components', () => {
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

  function render(ui: ReactNode) {
    act(() => {
      root.render(ui)
    })
  }

  function renderWeather(route: PlanRoute) {
    render(
      <>
        <WorstCheckpoints
          route={route}
          originLabel="Dallas, TX, USA"
          destinationLabel="Kansas City, MO, USA"
          timeZone="UTC"
        />
        <RiskByDistanceChart route={route} />
        <WindSpeedChart route={route} />
      </>,
    )
  }

  function section(name: string): HTMLElement {
    const element = container.querySelector(
      `[data-weather-section="${name}"]`,
    ) as HTMLElement | null
    expect(element).toBeTruthy()
    return element!
  }

  it('renders empty states and keeps wind threshold context when a route has no checkpoints', () => {
    renderWeather(makeRoute([]))

    const worst = section('worst-checkpoints')
    expect(worst.textContent).toContain(
      'No checkpoints were returned for Route A',
    )
    expect(worst.querySelector('ol')).toBeNull()

    const risk = section('risk-by-distance')
    expect(risk.querySelector('[data-chart-svg]')).toBeNull()
    expect(risk.textContent).toContain('No checkpoint risk data can be charted')
    expect(risk.textContent).toContain('no checkpoints with a usable distance')

    const wind = section('wind-speed')
    expect(wind.querySelector('[data-chart-svg]')).toBeNull()
    expect(wind.textContent).toContain('No checkpoints were returned for Route A')
    expect(wind.textContent).toContain('25 to under 35 mph')
    expect(wind.textContent).toContain('55 mph or higher')
    expect(wind.querySelectorAll('[data-wind-threshold]')).toHaveLength(0)
  })

  it('renders normal checkpoint data with explicit risk labels and threshold explanations', () => {
    const route = makeRoute([
      makeCheckpoint(0, 0, { wind: 10, riskLevel: 'Low' }),
      makeCheckpoint(1, 25, { wind: 28, riskLevel: 'Moderate' }),
      makeCheckpoint(2, 50, {
        wind: 99,
        riskLevel: 'Low',
        weatherAvailable: false,
        riskAvailable: true,
      }),
      makeCheckpoint(3, 75, { wind: 38, riskLevel: 'High' }),
      makeCheckpoint(4, 100, {
        wind: 47,
        riskLevel: 'Severe',
        isDestination: true,
      }),
    ])
    renderWeather(route)

    const worst = section('worst-checkpoints')
    expect(worst.textContent).toContain(
      'Highest reported risk on Route A — Direct',
    )
    expect(worst.textContent).toContain(
      'Destination — Kansas City, MO, USA',
    )
    expect(worst.textContent).toContain('Checkpoint 3')
    expect(worst.textContent).toContain('Checkpoint 1')
    expect(
      Array.from(worst.querySelectorAll('.wr-risk-badge')).map((badge) =>
        badge.textContent?.trim(),
      ),
    ).toEqual(['Severe', 'High', 'Moderate'])
    expect(worst.textContent).toContain(
      'Wind 47 mph · Rain 0.25 in · Snow 0.5 in',
    )
    expect(worst.textContent).toContain('Showing 3 of 4 rated checkpoints')
    expect(worst.textContent).toContain('1 checkpoint not ranked')

    const risk = section('risk-by-distance')
    const riskSvg = risk.querySelector('[data-chart-svg="risk"]') as SVGSVGElement
    expect(riskSvg).toBeTruthy()
    const axisLabels = Array.from(riskSvg.querySelectorAll('text')).map(
      (label) => label.textContent,
    )
    expect(axisLabels).toEqual(
      expect.arrayContaining([
        'No Travel',
        'Severe',
        'High',
        'Moderate',
        'Low',
        'Unavailable',
      ]),
    )
    const riskPoints = Array.from(
      riskSvg.querySelectorAll('circle[data-checkpoint-index]'),
    )
    expect(riskPoints).toHaveLength(5)
    const unavailablePoint = riskSvg.querySelector(
      'circle[data-checkpoint-index="2"]',
    )
    expect(unavailablePoint?.getAttribute('data-risk-level')).toBe('Unavailable')
    expect(Number(unavailablePoint?.getAttribute('cx'))).toBeCloseTo(
      riskChartX(50, 100),
      5,
    )
    expect(Number(unavailablePoint?.getAttribute('cy'))).toBeCloseTo(
      riskChartY(null),
      5,
    )
    const riskSegments = Array.from(
      riskSvg.querySelectorAll('path[data-risk-segment]'),
    )
    expect(riskSegments).toHaveLength(2)
    expect(
      riskSegments.map((segment) =>
        segment.getAttribute('data-checkpoint-count'),
      ),
    ).toEqual(['2', '2'])
    expect(risk.textContent).toContain('4 rated')
    expect(risk.textContent).toContain('1 unavailable')
    expect(risk.textContent).toContain('Unavailable 1')
    expect(risk.textContent).toContain('Moderate 1')

    const wind = section('wind-speed')
    const windSvg = wind.querySelector('[data-chart-svg="wind"]') as SVGSVGElement
    expect(windSvg).toBeTruthy()
    const windPoints = Array.from(
      windSvg.querySelectorAll('circle[data-checkpoint-index]'),
    )
    expect(windPoints).toHaveLength(4)
    expect(windSvg.querySelector('circle[data-checkpoint-index="2"]')).toBeNull()
    const moderateWind = windSvg.querySelector(
      'circle[data-checkpoint-index="1"]',
    )
    expect(moderateWind?.getAttribute('data-wind-mph')).toBe('28')
    expect(Number(moderateWind?.getAttribute('cx'))).toBeCloseTo(
      windChartX(25, 100),
      5,
    )
    expect(Number(moderateWind?.getAttribute('cy'))).toBeCloseTo(
      windChartY(28, 60),
      5,
    )
    expect(
      windSvg.querySelector('circle[data-checkpoint-index="4"] title')
        ?.textContent,
    ).toContain('47 mph · risk Severe')
    const windSegments = Array.from(
      windSvg.querySelectorAll('path[data-wind-segment]'),
    )
    expect(windSegments).toHaveLength(2)
    expect(
      windSegments.map((segment) =>
        segment.getAttribute('data-checkpoint-count'),
      ),
    ).toEqual(['2', '2'])

    const thresholds = Array.from(
      wind.querySelectorAll('[data-wind-threshold]'),
    )
    expect(
      thresholds.map((group) => group.getAttribute('data-wind-threshold')),
    ).toEqual(['25', '35', '45', '55'])
    for (const threshold of [25, 35, 45, 55]) {
      const line = wind.querySelector(
        `[data-wind-threshold="${threshold}"] line`,
      )
      expect(Number(line?.getAttribute('y1'))).toBeCloseTo(
        windChartY(threshold, 60),
        5,
      )
      expect(wind.textContent).toContain(`${threshold} mph`)
    }
    expect(wind.textContent).toContain(
      'Plotted 4 of 5 checkpoints from returned wind readings.',
    )
    expect(wind.textContent).toContain('1 unavailable checkpoint is not plotted')
    expect(wind.textContent).toContain('Severe 1')
    expect(wind.textContent).toContain(
      'The dashed lines mark 25, 35, 45, and 55 mph.',
    )
    expect(wind.textContent).toContain('never recalculated from wind alone')
  })

  it('renders unavailable weather and risk without fabricating readings or classifying them as Low', () => {
    const route = makeRoute([
      makeCheckpoint(0, 0, {
        wind: 99,
        riskLevel: 'Low',
        weatherAvailable: false,
        riskAvailable: true,
      }),
      makeCheckpoint(1, 50, {
        wind: 12,
        riskLevel: null,
        weatherAvailable: false,
        riskAvailable: false,
        isDestination: true,
      }),
    ])
    renderWeather(route)

    const worst = section('worst-checkpoints')
    expect(worst.textContent).toContain(
      'No checkpoint risk levels are available for Route A.',
    )
    expect(worst.textContent).toContain(
      '2 checkpoints had unavailable weather or risk and are not classified as Low.',
    )
    expect(worst.querySelectorAll('li[data-checkpoint-index]')).toHaveLength(0)
    expect(worst.querySelector('.wr-risk-badge')).toBeNull()

    const risk = section('risk-by-distance')
    const riskSvg = risk.querySelector('[data-chart-svg="risk"]') as SVGSVGElement
    const riskPoints = Array.from(
      riskSvg.querySelectorAll('circle[data-checkpoint-index]'),
    )
    expect(riskPoints).toHaveLength(2)
    for (const point of riskPoints) {
      expect(point.getAttribute('data-risk-level')).toBe('Unavailable')
      expect(Number(point.getAttribute('cy'))).toBeCloseTo(
        riskChartY(null),
        5,
      )
    }
    expect(riskSvg.querySelectorAll('path[data-risk-segment]')).toHaveLength(0)
    expect(risk.textContent).toContain('0 rated')
    expect(risk.textContent).toContain('2 unavailable')
    expect(risk.textContent).toContain('Unavailable 2')

    const wind = section('wind-speed')
    const windSvg = wind.querySelector('[data-chart-svg="wind"]') as SVGSVGElement
    expect(windSvg.querySelectorAll('circle[data-checkpoint-index]')).toHaveLength(
      0,
    )
    expect(windSvg.querySelectorAll('path[data-wind-segment]')).toHaveLength(0)
    expect(windSvg.textContent).toContain('No available wind readings')
    expect(wind.textContent).toContain(
      'No available wind readings for Route A.',
    )
    expect(wind.textContent).toContain(
      '2 checkpoints had missing or unavailable weather and were not plotted as zero.',
    )
    expect(wind.textContent).not.toContain('99 mph')
    expect(wind.textContent).not.toContain('12 mph')
    expect(wind.querySelectorAll('[data-wind-threshold]')).toHaveLength(4)
    expect(wind.textContent).toContain('55 mph or higher')
  })

  it('plots exact wind and distance boundary values against the threshold lines', () => {
    const winds = [0, 25, 35, 45, 55, 60]
    const levels: (RiskLevel | null)[] = [
      'Low',
      'Moderate',
      'High',
      'Severe',
      'No Travel',
      null,
    ]
    const route = makeRoute(
      winds.map((wind, index) =>
        makeCheckpoint(index, index * 20, {
          wind,
          riskLevel: levels[index],
          riskAvailable: levels[index] !== null,
          isDestination: index === winds.length - 1,
        }),
      ),
    )
    renderWeather(route)

    const risk = section('risk-by-distance')
    const riskSvg = risk.querySelector('[data-chart-svg="risk"]') as SVGSVGElement
    const firstRiskPoint = riskSvg.querySelector(
      'circle[data-checkpoint-index="0"]',
    )
    const highestRiskPoint = riskSvg.querySelector(
      'circle[data-checkpoint-index="4"]',
    )
    const lastRiskPoint = riskSvg.querySelector(
      'circle[data-checkpoint-index="5"]',
    )
    expect(Number(firstRiskPoint?.getAttribute('cx'))).toBeCloseTo(
      RISK_CHART_GEOMETRY.left,
      5,
    )
    expect(Number(firstRiskPoint?.getAttribute('cy'))).toBeCloseTo(
      riskChartY('Low'),
      5,
    )
    expect(Number(highestRiskPoint?.getAttribute('cy'))).toBeCloseTo(
      riskChartY('No Travel'),
      5,
    )
    expect(Number(lastRiskPoint?.getAttribute('cx'))).toBeCloseTo(
      RISK_CHART_GEOMETRY.left + RISK_CHART_GEOMETRY.plotWidth,
      5,
    )
    expect(Number(lastRiskPoint?.getAttribute('cy'))).toBeCloseTo(
      riskChartY(null),
      5,
    )

    const wind = section('wind-speed')
    const windSvg = wind.querySelector('[data-chart-svg="wind"]') as SVGSVGElement
    expect(
      Array.from(windSvg.querySelectorAll('circle[data-checkpoint-index]')),
    ).toHaveLength(6)
    winds.forEach((windValue, index) => {
      const point = windSvg.querySelector(
        `circle[data-checkpoint-index="${index}"]`,
      )
      expect(Number(point?.getAttribute('cx'))).toBeCloseTo(
        windChartX(index * 20, 100),
        5,
      )
      expect(Number(point?.getAttribute('cy'))).toBeCloseTo(
        windChartY(windValue, 60),
        5,
      )
    })
    expect(
      Number(
        windSvg
          .querySelector('circle[data-checkpoint-index="5"]')
          ?.getAttribute('cy'),
      ),
    ).toBeCloseTo(WIND_CHART_GEOMETRY.top, 5)
    expect(
      Number(
        windSvg
          .querySelector('circle[data-checkpoint-index="0"]')
          ?.getAttribute('cy'),
      ),
    ).toBeCloseTo(
      WIND_CHART_GEOMETRY.top + WIND_CHART_GEOMETRY.plotHeight,
      5,
    )
    const thresholdY = (threshold: number) =>
      Number(
        wind
          .querySelector(`[data-wind-threshold="${threshold}"] line`)
          ?.getAttribute('y1'),
      )
    expect(thresholdY(25)).toBeCloseTo(windChartY(25, 60), 5)
    expect(thresholdY(35)).toBeCloseTo(windChartY(35, 60), 5)
    expect(thresholdY(45)).toBeCloseTo(windChartY(45, 60), 5)
    expect(thresholdY(55)).toBeCloseTo(windChartY(55, 60), 5)
    expect(
      Number(
        windSvg
          .querySelector('circle[data-checkpoint-index="4"]')
          ?.getAttribute('cy'),
      ),
    ).toBeCloseTo(thresholdY(55), 5)
    expect(
      Array.from(windSvg.querySelectorAll('text')).map(
        (label) => label.textContent,
      ),
    ).toEqual(expect.arrayContaining(['0', '30', '60']))
  })

  it('expands the wind axis above 60 mph so higher actual readings remain visible', () => {
    const route = makeRoute(
      [
        makeCheckpoint(0, 0, {
          wind: 61,
          riskLevel: 'No Travel',
          isDestination: true,
        }),
      ],
      { distanceMiles: 10 },
    )
    render(<WindSpeedChart route={route} />)

    const wind = section('wind-speed')
    const windSvg = wind.querySelector('[data-chart-svg="wind"]') as SVGSVGElement
    const point = windSvg.querySelector('circle[data-checkpoint-index="0"]')
    expect(Number(point?.getAttribute('cy'))).toBeCloseTo(
      windChartY(61, 70),
      5,
    )
    const yAxisLabels = Array.from(windSvg.querySelectorAll('text')).map(
      (label) => label.textContent,
    )
    expect(yAxisLabels).toEqual(expect.arrayContaining(['0', '35', '70']))
    expect(point?.querySelector('title')?.textContent).toContain('61 mph')
  })
})
