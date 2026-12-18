import { describe, expect, it } from 'vitest'

import type { PlanCheckpoint, PlanRoute } from './api'
import {
  haversineMiles,
  interpolateAlongGeometry,
  nextCheckpointAhead,
  routeProgressForPosition,
} from './liveTracking'

const ROUTE: Pick<PlanRoute, 'geometry' | 'distance_miles'> = {
  distance_miles: 100,
  geometry: {
    type: 'LineString',
    coordinates: [
      [19.076, 72.8777],
      [18.7982, 73.3672],
      [18.5204, 73.8567],
    ],
  },
}

const CHECKPOINTS: PlanCheckpoint[] = [
  {
    index: 0,
    latitude: 19.076,
    longitude: 72.8777,
    distance_miles: 0,
    elapsed_seconds: 0,
    eta_utc: '2026-12-21T12:30:00Z',
    owned_miles: 25,
    is_start: true,
    is_destination: false,
    weather: { wind_speed_mph: 10, rain_inches: 0, snowfall_inches: 0 },
    weather_available: true,
    risk: {
      status: 'available',
      level: 'Low',
      base_level: 'Low',
      reason: 'Weather risk is Low.',
      available: true,
      load_rule_applied: false,
      load_rule_effect: null,
    },
    risk_level: 'Low',
    risk_reason: 'Weather risk is Low.',
    risk_available: true,
    load_rule_applied: false,
    load_rule_effect: null,
  },
  {
    index: 1,
    latitude: 18.7982,
    longitude: 73.3672,
    distance_miles: 50,
    elapsed_seconds: 3600,
    eta_utc: '2026-12-21T13:30:00Z',
    owned_miles: 50,
    is_start: false,
    is_destination: false,
    weather: { wind_speed_mph: 28, rain_inches: 0.2, snowfall_inches: 0 },
    weather_available: true,
    risk: {
      status: 'available',
      level: 'Moderate',
      base_level: 'Moderate',
      reason: 'Wind 28 mph is Moderate.',
      available: true,
      load_rule_applied: false,
      load_rule_effect: null,
    },
    risk_level: 'Moderate',
    risk_reason: 'Wind 28 mph is Moderate.',
    risk_available: true,
    load_rule_applied: false,
    load_rule_effect: null,
  },
  {
    index: 2,
    latitude: 18.5204,
    longitude: 73.8567,
    distance_miles: 100,
    elapsed_seconds: 7200,
    eta_utc: '2026-12-21T14:30:00Z',
    owned_miles: 25,
    is_start: false,
    is_destination: true,
    weather: { wind_speed_mph: 12, rain_inches: 0, snowfall_inches: 0 },
    weather_available: true,
    risk: {
      status: 'available',
      level: 'Low',
      base_level: 'Low',
      reason: 'Weather risk is Low.',
      available: true,
      load_rule_applied: false,
      load_rule_effect: null,
    },
    risk_level: 'Low',
    risk_reason: 'Weather risk is Low.',
    risk_available: true,
    load_rule_applied: false,
    load_rule_effect: null,
  },
]

describe('liveTracking helpers', () => {
  it('computes haversine distance and route progress', () => {
    expect(haversineMiles(19.076, 72.8777, 19.076, 72.8777)).toBe(0)

    const mid = routeProgressForPosition(18.7982, 73.3672, ROUTE)
    expect(mid.nearestIndex).toBe(1)
    expect(mid.offRouteMiles).toBeCloseTo(0, 3)
    expect(mid.progressMiles).toBeCloseTo(50, 0)
    expect(mid.progressRatio).toBeCloseTo(0.5, 1)
  })

  it('finds the next checkpoint ahead and interpolates along geometry', () => {
    const ahead = nextCheckpointAhead(20, CHECKPOINTS)
    expect(ahead.checkpoint?.index).toBe(1)
    expect(ahead.milesRemaining).toBe(30)

    const end = nextCheckpointAhead(90, CHECKPOINTS)
    expect(end.checkpoint?.index).toBe(2)
    expect(end.milesRemaining).toBe(10)

    expect(interpolateAlongGeometry(ROUTE.geometry, 0)).toEqual(
      ROUTE.geometry.coordinates[0],
    )
    expect(interpolateAlongGeometry(ROUTE.geometry, 0.5)).toEqual(
      ROUTE.geometry.coordinates[1],
    )
    expect(interpolateAlongGeometry(ROUTE.geometry, 1)).toEqual(
      ROUTE.geometry.coordinates[2],
    )
  })
})
