// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, type CurrentWeatherResponse } from '../lib/api'
import { CurrentWeatherCard } from './CurrentWeatherCard'

const api = vi.hoisted(() => ({
  getCurrentWeather: vi.fn(),
}))

vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api')>()
  return {
    ...actual,
    getCurrentWeather: api.getCurrentWeather,
  }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const WEATHER: CurrentWeatherResponse = {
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

let container: HTMLDivElement
let root: Root

function findButtonByText(text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll('button')).find((item) =>
    item.textContent?.includes(text),
  )
  if (!button) throw new Error(`Button containing "${text}" was not found.`)
  return button
}

async function waitForUi() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

function renderCard() {
  act(() => {
    root.render(<CurrentWeatherCard />)
  })
}

function setGeolocation(value: unknown) {
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value,
  })
}

function geolocationSuccess(
  coords: { latitude: number; longitude: number } = {
    latitude: 47.6062,
    longitude: -122.3321,
  },
) {
  const getCurrentPosition = vi.fn(
    (success: PositionCallback) => {
      success({
        coords: {
          ...coords,
          accuracy: 15,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        },
        timestamp: Date.now(),
      } as GeolocationPosition)
    },
  )
  setGeolocation({ getCurrentPosition })
  return getCurrentPosition
}

function geolocationError(code: number) {
  const getCurrentPosition = vi.fn(
    (
      _success: PositionCallback,
      error?: PositionErrorCallback | null,
    ) => {
      error?.({
        code,
        message: 'geolocation error',
        PERMISSION_DENIED: 1,
        POSITION_UNAVAILABLE: 2,
        TIMEOUT: 3,
      } as GeolocationPositionError)
    },
  )
  setGeolocation({ getCurrentPosition })
  return getCurrentPosition
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  api.getCurrentWeather.mockReset()
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  container.remove()
  vi.restoreAllMocks()
})

describe('CurrentWeatherCard', () => {
  it('does not request location or weather until the user activates it', () => {
    const getCurrentPosition = geolocationSuccess()
    api.getCurrentWeather.mockResolvedValue(WEATHER)
    renderCard()

    expect(container.textContent).toContain('Current Location Weather')
    expect(container.textContent).toContain('Use my location')
    expect(getCurrentPosition).not.toHaveBeenCalled()
    expect(api.getCurrentWeather).not.toHaveBeenCalled()
  })

  it('displays actual current weather after geolocation succeeds', async () => {
    const getCurrentPosition = geolocationSuccess()
    api.getCurrentWeather.mockResolvedValue(WEATHER)
    renderCard()

    act(() => {
      findButtonByText('Use my location').click()
    })
    await waitForUi()

    expect(getCurrentPosition).toHaveBeenCalledTimes(1)
    expect(api.getCurrentWeather).toHaveBeenCalledWith(
      47.6062,
      -122.3321,
      expect.any(AbortSignal),
    )
    const text = container.textContent ?? ''
    expect(text).toContain('45 °F')
    expect(text).toContain('Slight rain')
    expect(text).toContain('Feels like 41 °F')
    expect(text).toContain('Humidity')
    expect(text).toContain('81 %')
    expect(text).toContain('Wind')
    expect(text).toContain('14 mph SW')
    expect(text).toContain('Rainfall')
    expect(text).toContain('0.04 in')
    expect(text).toContain('Snowfall')
    expect(text).toContain('0 in')
    expect(text).toContain('Cloud cover')
    expect(text).toContain('92 %')
    expect(text).toContain('Updated 14:00 PST')
    expect(container.querySelector('[role="alert"]')).toBeNull()
  })

  it('shows locating and loading states while requests are pending', async () => {
    let succeed!: PositionCallback
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      succeed = success
    })
    setGeolocation({ getCurrentPosition })

    let resolveWeather!: (value: CurrentWeatherResponse) => void
    api.getCurrentWeather.mockImplementation(
      () =>
        new Promise<CurrentWeatherResponse>((resolve) => {
          resolveWeather = resolve
        }),
    )
    renderCard()

    act(() => {
      findButtonByText('Use my location').click()
    })

    expect(container.querySelector('section')?.getAttribute('aria-busy')).toBe(
      'true',
    )
    expect(container.textContent).toContain('Finding your location…')

    act(() => {
      succeed({
        coords: {
          latitude: 47.6062,
          longitude: -122.3321,
          accuracy: 15,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
        },
        timestamp: Date.now(),
      } as GeolocationPosition)
    })
    await waitForUi()

    expect(container.textContent).toContain('Loading current conditions…')
    expect(container.querySelector('[role="status"]')).toBeTruthy()

    await act(async () => {
      resolveWeather(WEATHER)
      await Promise.resolve()
    })
    await waitForUi()

    expect(container.textContent).toContain('Slight rain')
    expect(container.querySelector('section')?.getAttribute('aria-busy')).toBe(
      'false',
    )
  })

  it('shows a permission denied message with a working retry option', async () => {
    geolocationError(1)
    renderCard()

    act(() => {
      findButtonByText('Use my location').click()
    })
    await waitForUi()

    const alert = container.querySelector('[role="alert"]')
    expect(alert?.textContent).toContain('Location permission was denied')
    expect(container.textContent).toContain('Try again')
    expect(api.getCurrentWeather).not.toHaveBeenCalled()

    geolocationSuccess()
    api.getCurrentWeather.mockResolvedValue(WEATHER)
    act(() => {
      findButtonByText('Try again').click()
    })
    await waitForUi()

    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.textContent).toContain('Slight rain')
  })

  it('shows unavailable and timeout geolocation messages', async () => {
    geolocationError(2)
    renderCard()

    act(() => {
      findButtonByText('Use my location').click()
    })
    await waitForUi()

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'could not be determined',
    )

    geolocationError(3)
    act(() => {
      findButtonByText('Try again').click()
    })
    await waitForUi()

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'took too long',
    )
  })

  it('reports when the browser has no geolocation support', async () => {
    setGeolocation(undefined)
    renderCard()

    act(() => {
      findButtonByText('Use my location').click()
    })
    await waitForUi()

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'does not support location detection',
    )
    expect(api.getCurrentWeather).not.toHaveBeenCalled()
  })

  it('shows an API failure and retries without re-requesting location', async () => {
    const getCurrentPosition = geolocationSuccess()
    api.getCurrentWeather.mockRejectedValueOnce(
      new ApiError('The weather service is temporarily unavailable.', {
        status: 502,
        code: 'weather_unavailable',
      }),
    )
    renderCard()

    act(() => {
      findButtonByText('Use my location').click()
    })
    await waitForUi()

    const alert = container.querySelector('[role="alert"]')
    expect(alert?.textContent).toContain(
      'The weather service is temporarily unavailable.',
    )

    api.getCurrentWeather.mockResolvedValueOnce(WEATHER)
    act(() => {
      findButtonByText('Try again').click()
    })
    await waitForUi()

    expect(api.getCurrentWeather).toHaveBeenCalledTimes(2)
    expect(getCurrentPosition).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('Slight rain')
  })

  it('refreshes weather for the in-memory coordinates', async () => {
    const getCurrentPosition = geolocationSuccess()
    api.getCurrentWeather
      .mockResolvedValueOnce(WEATHER)
      .mockResolvedValueOnce({
        ...WEATHER,
        observed_at: '2026-12-17T14:15',
        weather: { ...WEATHER.weather, temperature: 52 },
      })
    renderCard()

    act(() => {
      findButtonByText('Use my location').click()
    })
    await waitForUi()
    expect(container.textContent).toContain('45 °F')

    act(() => {
      findButtonByText('Refresh').click()
    })
    await waitForUi()

    expect(api.getCurrentWeather).toHaveBeenCalledTimes(2)
    expect(getCurrentPosition).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('52 °F')
    expect(container.textContent).toContain('Updated 14:15 PST')
  })

  it('uses responsive layout and theme tokens', async () => {
    geolocationSuccess()
    api.getCurrentWeather.mockResolvedValue(WEATHER)
    renderCard()

    act(() => {
      findButtonByText('Use my location').click()
    })
    await waitForUi()

    const section = container.querySelector('section')
    expect(section?.className).toContain('bg-card')
    expect(section?.className).toContain('border-border')
    expect(section?.className).toContain('sm:p-5')

    const layout = section?.querySelector('div.mt-3.grid')
    expect(layout?.className).toContain('lg:grid-cols-')

    const metrics = section?.querySelector('dl')
    expect(metrics?.className).toContain('grid-cols-2')
    expect(metrics?.className).toContain('sm:grid-cols-3')
    expect(metrics?.className).toContain('lg:grid-cols-5')

    const content = section?.textContent ?? ''
    expect(content).not.toContain('#')
    expect(section?.innerHTML).toContain('text-foreground')
  })
})
