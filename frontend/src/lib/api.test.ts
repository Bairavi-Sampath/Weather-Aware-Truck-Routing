import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  API_BASE_URL,
  ApiError,
  apiUrl,
  geocodePlaces,
  planTrip,
  type PlanRequest,
  type PlanResponse,
} from './api'

function mockResponse(
  data: unknown,
  options: { status?: number; headers?: Record<string, string> } = {},
): Response {
  const status = options.status ?? 200
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
    headers: {
      get: (name: string) => {
        const match = Object.entries(options.headers ?? {}).find(
          ([key]) => key.toLowerCase() === name.toLowerCase(),
        )
        return match ? match[1] : null
      },
    },
  } as unknown as Response
}

describe('apiUrl', () => {
  it('builds an absolute API path', () => {
    expect(apiUrl('/health/')).toBe(`${API_BASE_URL}/health/`)
  })

  it('normalizes a path without a leading slash', () => {
    expect(apiUrl('health/')).toBe(`${API_BASE_URL}/health/`)
  })
})

describe('geocodePlaces', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('encodes the query and returns typed results', async () => {
    const fetchMock = vi.fn(async () =>
      mockResponse({
        query: 'Seattle, WA',
        results: [
          {
            id: 'place-1',
            label: 'Seattle, WA, USA',
            name: 'Seattle',
            lat: 47.6062,
            lon: -122.3321,
            layer: 'locality',
            country: 'USA',
            region: 'Washington',
            locality: 'Seattle',
            confidence: 0.9,
          },
        ],
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const results = await geocodePlaces('  Seattle, WA ')

    expect(results).toHaveLength(1)
    expect(results[0].label).toBe('Seattle, WA, USA')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ]
    expect(url).toBe(
      `${API_BASE_URL}/geocode?q=Seattle%2C%20WA&limit=5`,
    )
    expect(init.headers).toMatchObject({ Accept: 'application/json' })
  })

  it('surfaces structured API errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        mockResponse(
          {
            error: {
              code: 'place_not_found',
              message: 'No place matched that search.',
            },
          },
          { status: 404 },
        ),
      ),
    )

    await expect(geocodePlaces('Nowhere')).rejects.toMatchObject({
      name: 'ApiError',
      status: 404,
      code: 'place_not_found',
      message: 'No place matched that search.',
    })
  })

  it('turns network failures into a clear waking-server error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed')
      }),
    )

    await expect(geocodePlaces('Seattle')).rejects.toMatchObject({
      code: 'network_error',
      status: 0,
    })
    await expect(geocodePlaces('Seattle')).rejects.toThrow(/waking up/i)
  })
})

const PLAN_REQUEST: PlanRequest = {
  origin: { lat: 47.6062, lon: -122.3321, label: 'Seattle, WA, USA' },
  destination: { lat: 45.5231, lon: -122.6765, label: 'Portland, OR, USA' },
  departure: '2026-12-19T21:00:00.000Z',
  load_lbs: 20_000,
  interval_miles: 25,
}

describe('planTrip', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('posts the typed request with a UTC departure and returns the plan', async () => {
    const payload = {
      origin: PLAN_REQUEST.origin,
      destination: PLAN_REQUEST.destination,
      departure_utc: '2026-12-19T21:00:00+00:00',
      load_lbs: 20_000,
      checkpoint_interval_miles: 25,
      forecast_window: {
        start_utc: '2026-12-19T21:00:00+00:00',
        end_utc: '2026-12-22T00:00:00+00:00',
        hours: 52,
        last_route_eta_utc: '2026-12-19T23:30:00+00:00',
      },
      routes: [],
      ranking: [],
      recommendation: {
        recommended_route_id: null,
        action: 'no_complete_route',
        reason: 'No route has complete weather data, so no route can be recommended.',
        ranked_route_ids: [],
        incomplete_route_ids: [],
      },
      recommended_route_id: null,
      heatmap_points: [],
      heatmap_point_count: 0,
      warnings: [],
      geometry_simplification: {
        tolerance_m: 25,
        original_points: 0,
        response_points: 0,
      },
      generated_at: '2026-12-16T12:00:00+00:00',
      elapsed_ms: 10,
      timings_ms: {
        geocoding: 1,
        routing: 2,
        sampling_weather: 3,
        risk_recommendation: 1,
        geometry_simplification: 1,
        total: 10,
      },
      route_cache_hit: false,
      ors_calls_used: 4,
      response_size_bytes: 1234,
    } satisfies PlanResponse
    const fetchMock = vi.fn(async () => mockResponse(payload))
    vi.stubGlobal('fetch', fetchMock)

    const result = await planTrip(PLAN_REQUEST)

    expect(result).toEqual(payload)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ]
    expect(url).toBe(`${API_BASE_URL}/trips/plan/`)
    expect(init.method).toBe('POST')
    expect(init.body).toBe(JSON.stringify(PLAN_REQUEST))
    expect(init.headers).toMatchObject({
      Accept: 'application/json',
      'Content-Type': 'application/json',
    })
    const sent = JSON.parse(String(init.body)) as PlanRequest
    expect(sent.departure).toBe('2026-12-19T21:00:00.000Z')
  })

  it('preserves HTTP status, error code, and Retry-After', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        mockResponse(
          {
            error: {
              code: 'ors_rate_limited',
              message: 'The routing service rate limit was reached.',
            },
          },
          { status: 429, headers: { 'Retry-After': '12' } },
        ),
      ),
    )

    const error = await planTrip(PLAN_REQUEST).catch((caught) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({
      status: 429,
      code: 'ors_rate_limited',
      retryAfter: '12',
      message: 'The routing service rate limit was reached.',
    })
  })

  it('rejects a plan response with an unexpected shape', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => mockResponse({ ok: true })))

    await expect(planTrip(PLAN_REQUEST)).rejects.toMatchObject({
      code: 'invalid_response',
      status: 200,
    })
  })
})
