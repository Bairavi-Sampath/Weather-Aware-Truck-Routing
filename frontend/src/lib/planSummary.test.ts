import { describe, expect, it } from 'vitest'

import type { PlanResponse, PlanRoute } from './api'
import {
  buildTripSummary,
  recommendationSummary,
  worstRiskForRoute,
} from './planSummary'

function route(overrides: Partial<PlanRoute> = {}): PlanRoute {
  return {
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
      moderate_miles: 15,
      high_miles: 5,
      severe_miles: 0,
      no_travel_miles: 0,
      average_risk: 1.2,
      duration_seconds: 7_200,
      duration_minutes: 120,
      owned_miles_total: 40,
    },
    geometry: { type: 'LineString', coordinates: [] },
    geometry_point_count: 0,
    original_geometry_point_count: 0,
    checkpoints: [],
    ...overrides,
  }
}

function plan(overrides: Partial<PlanResponse> = {}): PlanResponse {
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
      last_route_eta_utc: '2026-12-19T23:00:00+00:00',
    },
    routes: [route()],
    ranking: ['A'],
    recommendation: {
      recommended_route_id: 'A',
      action: 'recommend_route',
      reason:
        'Route A is recommended because it has the lowest weather risk exposure.',
      ranked_route_ids: ['A'],
      incomplete_route_ids: [],
    },
    recommended_route_id: 'A',
    heatmap_points: [],
    heatmap_point_count: 0,
    warnings: [],
    geometry_simplification: {
      tolerance_m: 25,
      original_points: 0,
      response_points: 0,
    },
    generated_at: '2026-12-16T12:00:00+00:00',
    elapsed_ms: 1_000,
    timings_ms: {
      geocoding: 0,
      routing: 0,
      sampling_weather: 0,
      risk_recommendation: 0,
      geometry_simplification: 0,
      total: 1_000,
    },
    route_cache_hit: false,
    ors_calls_used: 0,
    response_size_bytes: 1_024,
    ...overrides,
  }
}

function planWithMetrics(
  metrics: Partial<PlanRoute['metrics']>,
  overrides: Partial<PlanRoute> = {},
): PlanRoute {
  return route({
    metrics: { ...route().metrics, ...metrics },
    ...overrides,
  })
}

describe('worstRiskForRoute', () => {
  it('returns the highest risk level that has owned miles', () => {
    expect(worstRiskForRoute(planWithMetrics({ high_miles: 5 }))).toBe('High')
    expect(
      worstRiskForRoute(
        planWithMetrics({
          high_miles: 0,
          severe_miles: 2,
          no_travel_miles: 0,
        }),
      ),
    ).toBe('Severe')
  })

  it('returns null for incomplete or unavailable route metrics', () => {
    expect(worstRiskForRoute(planWithMetrics({ complete: false }))).toBeNull()
    expect(
      worstRiskForRoute(planWithMetrics({ average_risk: null })),
    ).toBeNull()
  })
})

describe('recommendationSummary', () => {
  it('describes a recommended route with its worst risk', () => {
    const summary = recommendationSummary(plan())

    expect(summary).toMatchObject({
      title: 'Route A — Direct',
      badgeLabel: 'Recommended route',
      statusColor: 'var(--primary)',
      worstRisk: 'High',
    })
    expect(summary.recommendedRoute?.route_id).toBe('A')
  })

  it('describes a delay recommendation without route metrics', () => {
    const data = plan({
      routes: [route()],
      recommended_route_id: null,
      recommendation: {
        recommended_route_id: null,
        action: 'delay_departure',
        reason: 'Wait for the storm system to pass before departing.',
        ranked_route_ids: [],
        incomplete_route_ids: [],
      },
    })

    expect(recommendationSummary(data)).toMatchObject({
      title: 'Delay departure recommended',
      badgeLabel: 'Delay departure',
      statusColor: 'var(--warning)',
      recommendedRoute: null,
      worstRisk: null,
    })
  })

  it('describes an impossible trip when no complete route exists', () => {
    const data = plan({
      routes: [],
      ranking: [],
      recommended_route_id: null,
      recommendation: {
        recommended_route_id: null,
        action: 'no_complete_route',
        reason: 'No route has complete weather data.',
        ranked_route_ids: [],
        incomplete_route_ids: [],
      },
    })

    expect(recommendationSummary(data)).toMatchObject({
      title: 'No complete route available',
      badgeLabel: 'No complete route',
      statusColor: 'var(--danger)',
      recommendedRoute: null,
      worstRisk: null,
    })
  })
})

describe('buildTripSummary', () => {
  it('builds a plain-text summary from the plan and recommendation', () => {
    const text = buildTripSummary(plan(), 'UTC')
    const lines = text.split('\n')

    expect(lines[0]).toBe(
      'WeatherRoute trip: Dallas, TX, USA → Kansas City, MO, USA',
    )
    expect(lines[1]).toContain('Departure: ')
    expect(lines[1]).toContain('2026')
    expect(lines[2]).toBe('Load: 30,000 lb')
    expect(lines[3]).toBe('Checkpoints: every 50 mi')
    expect(lines[4]).toBe('Decision: Route A — Direct')
    expect(lines[5]).toBe(
      'Reason: Route A is recommended because it has the lowest weather risk exposure.',
    )
    expect(lines[6]).toBe('Route: 2 h · 40 mi · worst risk High')
  })

  it('omits the route line when no route is recommended', () => {
    const data = plan({
      routes: [],
      ranking: [],
      recommended_route_id: null,
      recommendation: {
        recommended_route_id: null,
        action: 'no_complete_route',
        reason: '   ',
        ranked_route_ids: [],
        incomplete_route_ids: [],
      },
    })

    const text = buildTripSummary(data, 'UTC')

    expect(text).toContain('Decision: No complete route available')
    expect(text).not.toContain('Reason:')
    expect(text).not.toContain('Route:')
  })
})
