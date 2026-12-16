import { describe, expect, it } from 'vitest'

import type { HeatmapPoint, RiskLevel, RouteMetrics } from './api'
import {
  addHoursUtc,
  displayedCheckpointRisk,
  formatDuration,
  formatWeatherValue,
  heatDataForHour,
  heatLayerOptionsForLevel,
  initialRouteId,
  RISK_COLORS,
  RISK_LEVELS,
  riskColor,
  routeLineColor,
  routeRiskMiles,
  UNAVAILABLE_COLOR,
} from './mapDisplay'

function point(
  latitude: number,
  longitude: number,
  routeIds: string[],
  riskLevels: (RiskLevel | null)[],
): HeatmapPoint {
  return {
    latitude,
    longitude,
    route_ids: routeIds,
    hourly: riskLevels.map((level, offset) => ({
      offset_hours: offset,
      time_utc: new Date(
        Date.parse('2026-12-19T21:00:00Z') + offset * 3_600_000,
      ).toISOString(),
      risk_level: level,
      risk_reason: level ? `Weather risk is ${level}.` : 'Weather data is unavailable.',
      available: level !== null,
    })),
  }
}

describe('map display helpers', () => {
  it('defines distinct display colors for every backend risk level and unavailable data', () => {
    for (const level of RISK_LEVELS) {
      expect(RISK_COLORS[level]).toMatch(/^#[0-9a-f]{6}$/i)
      expect(riskColor(level)).toBe(RISK_COLORS[level])
    }
    expect(riskColor(null)).toBe(UNAVAILABLE_COLOR)
    expect(riskColor('Not a level' as unknown as RiskLevel)).toBe(
      UNAVAILABLE_COLOR,
    )
    expect(new Set([...Object.values(RISK_COLORS), UNAVAILABLE_COLOR]).size).toBe(
      6,
    )
    expect(routeLineColor(0, false)).not.toBe(routeLineColor(1, false))
    expect(routeLineColor(0, true)).toBe('#34d399')
  })

  it('uses one point once per hour even when multiple routes overlap at a point', () => {
    const points = [
      point(47.3, -122.3, ['A', 'B', 'C'], ['Low', 'Moderate', null]),
      point(46.4, -122.6, ['A'], ['High', null, null]),
    ]

    const hour0 = heatDataForHour(points, 0)

    expect(hour0.totalCount).toBe(2)
    expect(hour0.availableCount).toBe(2)
    expect(hour0.unavailableCount).toBe(0)
    expect(hour0.byLevel.Low).toEqual([[47.3, -122.3, 1]])
    expect(hour0.byLevel.High).toEqual([[46.4, -122.6, 1]])
    expect(
      Object.values(hour0.byLevel).reduce((sum, entries) => sum + entries.length, 0),
    ).toBe(2)
  })

  it('keeps unavailable hourly heat points out of every risk layer and counts them', () => {
    const points = [
      point(47.3, -122.3, ['A', 'B'], ['Low', 'Moderate', null]),
      point(46.4, -122.6, ['A'], ['High', null, null]),
    ]

    const hour1 = heatDataForHour(points, 1)
    expect(hour1.availableCount).toBe(1)
    expect(hour1.unavailableCount).toBe(1)
    expect(hour1.byLevel.Moderate).toHaveLength(1)
    expect(hour1.byLevel.Low).toHaveLength(0)
    expect(hour1.byLevel.High).toHaveLength(0)
    expect(hour1.hourTimeUtc).toBe('2026-12-19T22:00:00.000Z')

    const hour2 = heatDataForHour(points, 2)
    expect(hour2.availableCount).toBe(0)
    expect(hour2.unavailableCount).toBe(2)
    expect(
      Object.values(hour2.byLevel).reduce((sum, entries) => sum + entries.length, 0),
    ).toBe(0)
  })

  it('uses constant-color heat layers with fixed weight so overlap cannot escalate risk color', () => {
    for (const level of RISK_LEVELS) {
      const options = heatLayerOptionsForLevel(level)
      expect(options.max).toBe(1)
      expect(options.gradient).toEqual({
        0: RISK_COLORS[level],
        1: RISK_COLORS[level],
      })
    }
  })

  it('never displays missing weather as Low even if a risk level is present', () => {
    expect(
      displayedCheckpointRisk({
        weather_available: true,
        risk_available: true,
        risk_level: 'Low',
      }),
    ).toBe('Low')
    expect(
      displayedCheckpointRisk({
        weather_available: false,
        risk_available: true,
        risk_level: 'Low',
      }),
    ).toBeNull()
    expect(
      displayedCheckpointRisk({
        weather_available: true,
        risk_available: false,
        risk_level: 'Low',
      }),
    ).toBeNull()
    expect(
      displayedCheckpointRisk({
        weather_available: true,
        risk_available: true,
        risk_level: null,
      }),
    ).toBeNull()
  })

  it('formats duration, weather, hours, and route risk miles without calculating risk', () => {
    expect(formatDuration(120)).toBe('2 h')
    expect(formatDuration(216.43)).toBe('3 h 36 min')
    expect(formatDuration(0)).toBe('0 min')
    expect(formatDuration(Number.NaN)).toBe('—')
    expect(formatWeatherValue(null, 'mph')).toBe('Missing')
    expect(formatWeatherValue(12.34, 'mph', 1)).toBe('12.3 mph')
    expect(addHoursUtc('2026-12-19T21:00:00Z', 24)).toBe(
      '2026-12-20T21:00:00.000Z',
    )
    expect(addHoursUtc('not-a-date', 1)).toBe('not-a-date')

    const metrics: RouteMetrics = {
      complete: true,
      checkpoint_count: 2,
      unavailable_checkpoint_count: 0,
      low_miles: 10,
      moderate_miles: 20,
      high_miles: 30,
      severe_miles: 40,
      no_travel_miles: 50,
      average_risk: 2.5,
      duration_seconds: 7_200,
      duration_minutes: 120,
      owned_miles_total: 150,
    }
    expect(routeRiskMiles(metrics, 'Low')).toBe(10)
    expect(routeRiskMiles(metrics, 'Moderate')).toBe(20)
    expect(routeRiskMiles(metrics, 'High')).toBe(30)
    expect(routeRiskMiles(metrics, 'Severe')).toBe(40)
    expect(routeRiskMiles(metrics, 'No Travel')).toBe(50)
  })

  it('selects the recommended route when present, otherwise the first route', () => {
    const routes = [{ route_id: 'A' }, { route_id: 'B' }]
    expect(initialRouteId(routes, 'B')).toBe('B')
    expect(initialRouteId(routes, null)).toBe('A')
    expect(initialRouteId([], null)).toBeNull()
  })
})
