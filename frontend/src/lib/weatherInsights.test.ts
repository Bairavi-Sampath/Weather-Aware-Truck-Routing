import { describe, expect, it } from 'vitest'

import type {
  PlanCheckpoint,
  PlanRoute,
  RiskLevel,
  RiskResult,
  RouteMetrics,
} from './api'
import {
  buildRiskDistanceSeries,
  buildWindDistanceSeries,
  checkpointWindMph,
  rankWorstCheckpoints,
  windAxisMax,
} from './weatherInsights'

function riskResult(
  level: RiskLevel | null,
  available = level !== null,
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

function checkpoint(
  index: number,
  distanceMiles: number,
  options: {
    wind?: number | null
    riskLevel?: RiskLevel | null
    weatherAvailable?: boolean
    riskAvailable?: boolean
  } = {},
): PlanCheckpoint {
  const riskLevel =
    options.riskLevel === undefined ? 'Low' : options.riskLevel
  const riskAvailable = options.riskAvailable ?? riskLevel !== null
  return {
    index,
    distance_miles: distanceMiles,
    latitude: 32 + index * 0.1,
    longitude: -96 + index * 0.1,
    elapsed_seconds: index * 1800,
    eta_utc: '2026-12-19T21:00:00+00:00',
    owned_miles: 10,
    is_start: index === 0,
    is_destination: false,
    weather: {
      wind_speed_mph:
        options.wind === undefined ? 10 : options.wind,
      rain_inches: 0.1,
      snowfall_inches: 0,
    },
    weather_available: options.weatherAvailable ?? true,
    risk: riskResult(riskLevel, riskAvailable),
    risk_level: riskLevel,
    risk_reason:
      riskLevel === null
        ? 'Weather data is unavailable.'
        : `Weather risk is ${riskLevel}.`,
    risk_available: riskAvailable,
    load_rule_applied: false,
    load_rule_effect: null,
  }
}

function metrics(): RouteMetrics {
  return {
    complete: true,
    checkpoint_count: 0,
    unavailable_checkpoint_count: 0,
    low_miles: 0,
    moderate_miles: 0,
    high_miles: 0,
    severe_miles: 0,
    no_travel_miles: 0,
    average_risk: null,
    duration_seconds: 3600,
    duration_minutes: 60,
    owned_miles_total: 100,
  }
}

function route(
  checkpoints: PlanCheckpoint[],
  distanceMiles = 100,
): PlanRoute {
  return {
    id: 'A',
    route_id: 'A',
    label: 'Direct',
    distance_m: distanceMiles * 1609.344,
    distance_miles: distanceMiles,
    duration_seconds: 3600,
    duration_minutes: 60,
    last_eta_utc: '2026-12-19T22:00:00+00:00',
    checkpoint_count: checkpoints.length,
    owned_miles_total: distanceMiles,
    complete: true,
    metrics: metrics(),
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

describe('buildRiskDistanceSeries', () => {
  it('sorts by checkpoint index and breaks line segments around unavailable risk', () => {
    const series = buildRiskDistanceSeries(
      route([
        checkpoint(4, 100, { riskLevel: 'Severe' }),
        checkpoint(0, 0, { riskLevel: 'Low' }),
        checkpoint(2, 50, {
          riskLevel: 'Low',
          riskAvailable: true,
          weatherAvailable: false,
        }),
        checkpoint(1, 25, { riskLevel: 'Moderate' }),
        checkpoint(3, 75, { riskLevel: 'High' }),
      ]),
    )

    expect(series.points.map((point) => point.checkpointIndex)).toEqual([
      0, 1, 2, 3, 4,
    ])
    expect(series.availableCount).toBe(4)
    expect(series.unavailableCount).toBe(1)
    expect(series.totalMiles).toBe(100)
    expect(
      series.segments.map((segment) =>
        segment.map((point) => point.checkpointIndex),
      ),
    ).toEqual([
      [0, 1],
      [3, 4],
    ])
    expect(series.points[2]).toMatchObject({
      checkpointIndex: 2,
      distanceMiles: 50,
      riskLevel: null,
    })
  })

  it('returns no points or segments for an empty route and keeps a safe distance denominator', () => {
    const series = buildRiskDistanceSeries(route([], 0))

    expect(series.points).toEqual([])
    expect(series.segments).toEqual([])
    expect(series.availableCount).toBe(0)
    expect(series.unavailableCount).toBe(0)
    expect(series.totalMiles).toBe(1)
  })
})

describe('buildWindDistanceSeries', () => {
  it('plots only available readings, ignores stale numbers, and breaks across gaps', () => {
    const series = buildWindDistanceSeries(
      route([
        checkpoint(0, 0, { wind: 10 }),
        checkpoint(1, 20, { wind: 20 }),
        checkpoint(2, 40, { wind: 99, weatherAvailable: false }),
        checkpoint(3, 60, { wind: 35 }),
        checkpoint(4, 80, { wind: 45 }),
        checkpoint(5, 90, { wind: null }),
        checkpoint(6, 100, { wind: 60 }),
      ]),
    )

    expect(series.points.map((point) => point.windSpeedMph)).toEqual([
      10, 20, 35, 45, 60,
    ])
    expect(series.availableCount).toBe(5)
    expect(series.unavailableCount).toBe(2)
    expect(series.maxWindMph).toBe(60)
    expect(series.axisMaxMph).toBe(60)
    expect(
      series.segments.map((segment) =>
        segment.map((point) => point.checkpointIndex),
      ),
    ).toEqual([[0, 1], [3, 4], [6]])
  })

  it('rejects unavailable, missing, negative, and non-finite wind readings', () => {
    const stale = checkpoint(0, 0, {
      wind: 99,
      weatherAvailable: false,
    })
    expect(checkpointWindMph(stale)).toBeNull()
    expect(checkpointWindMph(checkpoint(1, 10, { wind: null }))).toBeNull()
    expect(checkpointWindMph(checkpoint(2, 20, { wind: -1 }))).toBeNull()
    expect(
      checkpointWindMph(checkpoint(3, 30, { wind: Number.NaN })),
    ).toBeNull()
    expect(checkpointWindMph(checkpoint(4, 40, { wind: 0 }))).toBe(0)
    expect(checkpointWindMph(checkpoint(5, 50, { wind: 25 }))).toBe(25)
    expect(checkpointWindMph(checkpoint(6, 60, { wind: 35 }))).toBe(35)
    expect(checkpointWindMph(checkpoint(7, 70, { wind: 45 }))).toBe(45)
    expect(checkpointWindMph(checkpoint(8, 80, { wind: 55 }))).toBe(55)
  })

  it('sets the boundary values for the wind axis maximum', () => {
    expect(windAxisMax(0)).toBe(60)
    expect(windAxisMax(-10)).toBe(60)
    expect(windAxisMax(Number.NaN)).toBe(60)
    expect(windAxisMax(55)).toBe(60)
    expect(windAxisMax(60)).toBe(60)
    expect(windAxisMax(60.1)).toBe(70)
    expect(windAxisMax(120)).toBe(120)
    expect(windAxisMax(121)).toBe(130)
  })
})

describe('rankWorstCheckpoints', () => {
  it('ranks by backend risk, preserves route order for ties, and excludes unavailable checkpoints', () => {
    const ranking = rankWorstCheckpoints(
      route([
        checkpoint(5, 100, { riskLevel: 'Severe' }),
        checkpoint(0, 0, { riskLevel: 'Low' }),
        checkpoint(2, 40, { riskLevel: 'Moderate' }),
        checkpoint(4, 80, { riskLevel: null, riskAvailable: false }),
        checkpoint(3, 60, { riskLevel: 'High' }),
        checkpoint(1, 20, { riskLevel: 'Severe' }),
      ]),
      3,
    )

    expect(
      ranking.items.map((item) => [
        item.checkpoint.index,
        item.riskLevel,
      ]),
    ).toEqual([
      [1, 'Severe'],
      [5, 'Severe'],
      [3, 'High'],
    ])
    expect(ranking.totalCount).toBe(6)
    expect(ranking.ratedCount).toBe(5)
    expect(ranking.unavailableCount).toBe(1)
  })

  it('never ranks unavailable checkpoints as Low and handles empty routes', () => {
    const unavailable = rankWorstCheckpoints(
      route([
        checkpoint(0, 0, {
          riskLevel: 'Low',
          weatherAvailable: false,
        }),
        checkpoint(1, 50, { riskLevel: null, riskAvailable: false }),
      ]),
    )
    expect(unavailable.items).toEqual([])
    expect(unavailable.ratedCount).toBe(0)
    expect(unavailable.unavailableCount).toBe(2)

    const empty = rankWorstCheckpoints(route([]))
    expect(empty.items).toEqual([])
    expect(empty.totalCount).toBe(0)
  })
})
