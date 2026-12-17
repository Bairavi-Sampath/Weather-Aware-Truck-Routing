import { afterEach, describe, expect, it, vi } from 'vitest'

import { API_BASE_URL, ApiError, getCurrentWeather } from './api'
import {
  formatMetricValue,
  formatObservedTime,
  formatWind,
} from './currentWeather'

function mockResponse(
  data: unknown,
  options: { status?: number } = {},
): Response {
  const status = options.status ?? 200
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
    headers: { get: () => null },
  } as unknown as Response
}

describe('getCurrentWeather', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('requests the current weather endpoint with coordinates', async () => {
    const payload = {
      location: { latitude: 47.61, longitude: -122.33 },
      observed_at: '2026-12-17T14:00',
      fetched_at: '2026-12-17T14:05:00+00:00',
      timezone: 'America/Los_Angeles',
      timezone_abbreviation: 'PST',
      units: { temperature: '°F', wind_speed: 'mph', precipitation: 'in' },
      weather: {
        temperature: 45,
        feels_like: 41,
        humidity: 81,
        precipitation: 0.04,
        rain: 0.03,
        showers: 0.01,
        rainfall: 0.04,
        snowfall: 0,
        cloud_cover: 92,
        wind_speed: 14,
        wind_direction: 225,
        wind_direction_label: 'SW',
        weather_code: 61,
        condition: 'Slight rain',
        icon: 'rain',
      },
    }
    const fetchMock = vi.fn(async () => mockResponse(payload))
    vi.stubGlobal('fetch', fetchMock)

    const result = await getCurrentWeather(47.6062, -122.3321)

    expect(result.weather.condition).toBe('Slight rain')
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ]
    expect(url).toBe(
      `${API_BASE_URL}/weather/current/?latitude=47.6062&longitude=-122.3321`,
    )
    expect(init.cache).toBe('no-store')
    expect(init.headers).toMatchObject({ Accept: 'application/json' })
  })

  it('surfaces structured provider errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        mockResponse(
          {
            error: {
              code: 'weather_unavailable',
              message: 'The weather service is temporarily unavailable.',
            },
          },
          { status: 502 },
        ),
      ),
    )

    await expect(getCurrentWeather(47.6, -122.3)).rejects.toMatchObject({
      name: 'ApiError',
      status: 502,
      code: 'weather_unavailable',
    })
  })

  it('rejects an unexpected response shape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => mockResponse({ location: {} })),
    )

    await expect(getCurrentWeather(47.6, -122.3)).rejects.toBeInstanceOf(
      ApiError,
    )
  })
})

describe('current weather formatting', () => {
  it('formats observed time without converting timezones', () => {
    expect(formatObservedTime('2026-12-17T14:00', 'PST')).toBe('14:00 PST')
    expect(formatObservedTime('2026-12-17T14:00', '')).toBe('14:00')
    expect(formatObservedTime('unknown')).toBe('unknown')
    expect(formatObservedTime('')).toBe('Unknown time')
  })

  it('formats metric values and wind direction', () => {
    expect(formatMetricValue(81, '%', 0)).toBe('81 %')
    expect(formatMetricValue(0.04, 'in', 2)).toBe('0.04 in')
    expect(formatMetricValue(null, 'in')).toBe('Unavailable')
    expect(
      formatWind(
        {
          temperature: null,
          feels_like: null,
          humidity: null,
          precipitation: null,
          rain: null,
          showers: null,
          rainfall: null,
          snowfall: null,
          cloud_cover: null,
          wind_speed: 14,
          wind_direction: 225,
          wind_direction_label: 'SW',
          weather_code: null,
          condition: 'Unknown',
          icon: 'unknown',
        },
        'mph',
      ),
    ).toBe('14 mph SW')
  })
})
