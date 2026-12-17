import { describe, expect, it } from 'vitest'

import type {
  HeatmapPoint,
  PlanCheckpoint,
  PlanRoute,
  RiskLevel,
  RouteMetrics,
} from './api'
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
  riskSegmentsForRoute,
  routeLineColor,
  routeRiskMiles,
  routeWeatherExtremes,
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
    expect(RISK_COLORS).toEqual({
      Low: '#22A06B',
      Moderate: '#EAB308',
      High: '#F97316',
      Severe: '#E5484D',
      'No Travel': '#A855F7',
    })
    expect(UNAVAILABLE_COLOR).toBe('#94A3A8')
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
    expect(routeLineColor(0, true)).toBe('#526F5C')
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

  it('builds route risk segments from checkpoint risk and owned distance', () => {
    const makeCheckpoint = (
      index: number,
      distanceMiles: number,
      level: RiskLevel | null,
      ownedMiles: number,
      weatherAvailable = level !== null,
    ): PlanCheckpoint => ({
      index,
      distance_miles: distanceMiles,
      latitude: index === 0 ? 47.6 : 45.5,
      longitude: index === 0 ? -122.3 : -122.7,
      elapsed_seconds: index * 3600,
      eta_utc:
        index === 0
          ? '2026-12-19T21:00:00+00:00'
          : '2026-12-19T23:00:00+00:00',
      owned_miles: ownedMiles,
      is_start: index === 0,
      is_destination: index === 1,
      weather: {
        wind_speed_mph: weatherAvailable ? 12.5 : null,
        rain_inches: weatherAvailable ? 0.1 : null,
        snowfall_inches: weatherAvailable ? 0 : null,
      },
      weather_available: weatherAvailable,
      risk: {
        level,
        available: level !== null,
        status: level !== null ? 'available' : 'unavailable',
        reason: level ? `Weather risk is ${level}.` : 'Unavailable.',
        base_level: level,
        load_rule_applied: false,
        load_rule_effect: null,
      },
      risk_level: level,
      risk_reason: level ? `Weather risk is ${level}.` : 'Unavailable.',
      risk_available: level !== null,
      load_rule_applied: false,
      load_rule_effect: null,
    })

    const route: PlanRoute = {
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
          [47.6, -122.3],
          [45.5, -122.7],
        ],
      },
      geometry_point_count: 2,
      original_geometry_point_count: 2,
      checkpoints: [
        makeCheckpoint(0, 0, 'Low', 20),
        makeCheckpoint(1, 40, 'Moderate', 20),
      ],
    }

    const segments = riskSegmentsForRoute(route)
    expect(segments).toHaveLength(2)
    expect(segments[0].checkpointIndex).toBe(0)
    expect(segments[0].level).toBe('Low')
    expect(segments[0].color).toBe(RISK_COLORS.Low)
    expect(segments[0].ownedMiles).toBe(20)
    expect(segments[0].startMiles).toBe(0)
    expect(segments[0].endMiles).toBe(20)
    expect(segments[0].coordinates[0]).toEqual([47.6, -122.3])
    expect(segments[1].checkpointIndex).toBe(1)
    expect(segments[1].level).toBe('Moderate')
    expect(segments[1].color).toBe(RISK_COLORS.Moderate)
    expect(segments[1].coordinates[segments[1].coordinates.length - 1]).toEqual(
      [45.5, -122.7],
    )
    expect(segments[0].coordinates[segments[0].coordinates.length - 1]).toEqual(
      segments[1].coordinates[0],
    )

    route.checkpoints[1] = makeCheckpoint(1, 40, 'Low', 20, false)
    const unavailableSegments = riskSegmentsForRoute(route)
    expect(unavailableSegments[1].level).toBeNull()
    expect(unavailableSegments[1].color).toBe(UNAVAILABLE_COLOR)

    route.checkpoints = []
    const noCheckpointSegments = riskSegmentsForRoute(route)
    expect(noCheckpointSegments).toHaveLength(1)
    expect(noCheckpointSegments[0].color).toBe(UNAVAILABLE_COLOR)
    expect(noCheckpointSegments[0].coordinates).toEqual([
      [47.6, -122.3],
      [45.5, -122.7],
    ])
  })

  it('finds highest wind, rain, and snow with checkpoint mile and ETA', () => {
    const checkpoint = (
      index: number,
      distanceMiles: number,
      etaUtc: string,
      weather: {
        wind_speed_mph: number | null
        rain_inches: number | null
        snowfall_inches: number | null
      },
      weatherAvailable = true,
    ): PlanCheckpoint => ({
      index,
      distance_miles: distanceMiles,
      latitude: 47,
      longitude: -122,
      elapsed_seconds: 0,
      eta_utc: etaUtc,
      owned_miles: 10,
      is_start: index === 0,
      is_destination: false,
      weather,
      weather_available: weatherAvailable,
      risk: {
        level: null,
        available: false,
        status: 'unavailable',
        reason: 'Not needed for display summary.',
        base_level: null,
        load_rule_applied: false,
        load_rule_effect: null,
      },
      risk_level: null,
      risk_reason: 'Not needed for display summary.',
      risk_available: false,
      load_rule_applied: false,
      load_rule_effect: null,
    })

    const route = {
      checkpoints: [
        checkpoint(0, 0, '2026-12-19T21:00:00+00:00', {
          wind_speed_mph: 10,
          rain_inches: 0.1,
          snowfall_inches: 0,
        }),
        checkpoint(1, 40, '2026-12-19T23:00:00+00:00', {
          wind_speed_mph: 25,
          rain_inches: 0.02,
          snowfall_inches: 1.5,
        }),
        checkpoint(
          2,
          60,
          '2026-12-20T01:00:00+00:00',
          {
            wind_speed_mph: 999,
            rain_inches: 999,
            snowfall_inches: 999,
          },
          false,
        ),
      ],
    }

    const extremes = routeWeatherExtremes(route)
    expect(extremes.windSpeedMph).toEqual({
      value: 25,
      checkpointIndex: 1,
      distanceMiles: 40,
      etaUtc: '2026-12-19T23:00:00+00:00',
    })
    expect(extremes.rainInches).toEqual({
      value: 0.1,
      checkpointIndex: 0,
      distanceMiles: 0,
      etaUtc: '2026-12-19T21:00:00+00:00',
    })
    expect(extremes.snowfallInches).toEqual({
      value: 1.5,
      checkpointIndex: 1,
      distanceMiles: 40,
      etaUtc: '2026-12-19T23:00:00+00:00',
    })

    const unavailable = routeWeatherExtremes({
      checkpoints: [
        checkpoint(
          0,
          0,
          '2026-12-19T21:00:00+00:00',
          { wind_speed_mph: null, rain_inches: null, snowfall_inches: null },
          false,
        ),
      ],
    })
    expect(unavailable.windSpeedMph.value).toBeNull()
    expect(unavailable.rainInches.value).toBeNull()
    expect(unavailable.snowfallInches.value).toBeNull()
  })
})
