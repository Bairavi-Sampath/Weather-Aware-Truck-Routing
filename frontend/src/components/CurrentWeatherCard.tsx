import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudRainWind,
  CloudSnow,
  CloudSun,
  LoaderCircle,
  LocateFixed,
  MapPin,
  RefreshCw,
  Sun,
  type LucideIcon,
} from 'lucide-react'

import {
  ApiError,
  getCurrentWeather,
  type CurrentWeatherIcon,
  type CurrentWeatherResponse,
} from '../lib/api'
import {
  formatMetricValue,
  formatObservedTime,
  formatWind,
} from '../lib/currentWeather'

type WeatherStatus = 'idle' | 'locating' | 'loading' | 'ready' | 'error'

type WeatherErrorKind =
  | 'permission-denied'
  | 'unavailable'
  | 'timeout'
  | 'unsupported'
  | 'api'

interface WeatherErrorState {
  kind: WeatherErrorKind
  message: string
}

interface Coordinates {
  latitude: number
  longitude: number
}

const WEATHER_ICONS: Record<CurrentWeatherIcon, LucideIcon> = {
  clear: Sun,
  'mainly-clear': Sun,
  'partly-cloudy': CloudSun,
  overcast: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  'freezing-drizzle': CloudDrizzle,
  rain: CloudRain,
  'freezing-rain': CloudRain,
  snow: CloudSnow,
  'rain-showers': CloudRainWind,
  'snow-showers': CloudSnow,
  thunderstorm: CloudLightning,
  unknown: Cloud,
}

const PRIMARY_BUTTON =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-[0_1px_2px_rgb(197_138_75_/_0.28)] transition hover:bg-primary-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60'

const SECONDARY_BUTTON =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-border bg-field px-2.5 py-1.5 text-[11px] font-semibold text-foreground transition hover:border-primary/40 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60'

const MICRO_LABEL =
  'text-[9px] font-semibold uppercase tracking-[0.12em] text-muted'

function mapGeolocationError(
  error: GeolocationPositionError,
): WeatherErrorState {
  if (error.code === 1) {
    return {
      kind: 'permission-denied',
      message:
        'Location permission was denied. Allow location access in your browser settings, then try again.',
    }
  }
  if (error.code === 3) {
    return {
      kind: 'timeout',
      message:
        'Finding your location took too long. Check that location services are enabled and try again.',
    }
  }
  return {
    kind: 'unavailable',
    message:
      'Your current location could not be determined. Check that location services are enabled and try again.',
  }
}

function Metric({
  label,
  value,
}: {
  label: string
  value: string
}) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-card px-3 py-2">
      <dt className={MICRO_LABEL}>{label}</dt>
      <dd className="mt-0.5 break-words text-[12px] font-semibold leading-5 text-foreground">
        {value}
      </dd>
    </div>
  )
}

export function CurrentWeatherCard() {
  const [status, setStatus] = useState<WeatherStatus>('idle')
  const [weather, setWeather] = useState<CurrentWeatherResponse | null>(null)
  const [error, setError] = useState<WeatherErrorState | null>(null)
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null)
  const requestRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      requestRef.current?.abort()
    }
  }, [])

  const loadWeather = useCallback(async (coords: Coordinates) => {
    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    setStatus('loading')
    setError(null)

    try {
      const data = await getCurrentWeather(
        coords.latitude,
        coords.longitude,
        controller.signal,
      )
      if (!mountedRef.current || requestRef.current !== controller) return
      setWeather(data)
      setStatus('ready')
    } catch (caught) {
      if (!mountedRef.current || requestRef.current !== controller) return
      if (
        typeof caught === 'object' &&
        caught !== null &&
        'name' in caught &&
        (caught as { name?: unknown }).name === 'AbortError'
      ) {
        return
      }
      setError({
        kind: 'api',
        message:
          caught instanceof ApiError
            ? caught.message
            : 'Current weather could not be loaded. Please try again.',
      })
      setStatus('error')
    }
  }, [])

  const requestCurrentLocation = useCallback(() => {
    setError(null)
    if (
      typeof navigator === 'undefined' ||
      !('geolocation' in navigator) ||
      !navigator.geolocation
    ) {
      setStatus('error')
      setError({
        kind: 'unsupported',
        message:
          'This browser does not support location detection. Try again in a browser with location services enabled.',
      })
      return
    }

    setStatus('locating')
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!mountedRef.current) return
        const coords: Coordinates = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        }
        setCoordinates(coords)
        void loadWeather(coords)
      },
      (geoError) => {
        if (!mountedRef.current) return
        setError(mapGeolocationError(geoError))
        setStatus('error')
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    )
  }, [loadWeather])

  const refresh = () => {
    if (coordinates) {
      void loadWeather(coordinates)
    } else {
      requestCurrentLocation()
    }
  }

  const retry = () => {
    if (error?.kind === 'api' && coordinates) {
      void loadWeather(coordinates)
    } else {
      requestCurrentLocation()
    }
  }

  const busy = status === 'locating' || status === 'loading'
  const ConditionIcon =
    weather !== null ? WEATHER_ICONS[weather.weather.icon] ?? Cloud : CloudSun

  return (
    <section
      aria-labelledby="current-weather-heading"
      aria-busy={busy}
      className="mt-4 rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-soft text-primary-text">
            <MapPin aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2
              id="current-weather-heading"
              className="text-[15px] font-semibold tracking-[-0.01em] text-foreground"
            >
              Current Location Weather
            </h2>
            <p className="text-[11px] leading-4 text-muted">
              Live conditions at your position, separate from route forecasts.
            </p>
          </div>
        </div>

        {status === 'ready' && weather && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] leading-4 text-muted">
              Updated{' '}
              {formatObservedTime(
                weather.observed_at,
                weather.timezone_abbreviation,
              )}
            </span>
            <button
              type="button"
              onClick={refresh}
              className={SECONDARY_BUTTON}
            >
              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        )}
      </div>

      {status === 'idle' && (
        <div className="mt-3 flex flex-col gap-3 rounded-lg border border-dashed border-border-strong bg-surface/50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-2xl text-[12px] leading-5 text-muted">
            Allow location access to see temperature, feels-like temperature,
            humidity, wind, rainfall, snowfall and cloud cover where you are.
            Your coordinates are used for this request only and are not saved.
          </p>
          <button
            type="button"
            onClick={requestCurrentLocation}
            className={`${PRIMARY_BUTTON} shrink-0`}
          >
            <LocateFixed aria-hidden="true" className="h-4 w-4" />
            Use my location
          </button>
        </div>
      )}

      {busy && (
        <div
          role="status"
          aria-live="polite"
          className="mt-3 flex items-center gap-3 rounded-lg border border-border bg-surface/50 p-4"
        >
          <LoaderCircle
            aria-hidden="true"
            className="h-4 w-4 shrink-0 animate-spin text-primary-text"
          />
          <p className="text-[12px] leading-5 text-muted">
            {status === 'locating'
              ? 'Finding your location…'
              : 'Loading current conditions…'}
          </p>
        </div>
      )}

      {status === 'error' && error && (
        <div
          role="alert"
          className="mt-3 flex flex-col gap-3 rounded-lg border border-border bg-surface/50 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-danger-text"
            />
            <p className="min-w-0 break-words text-[12px] leading-5 text-foreground">
              {error.message}
            </p>
          </div>
          <button
            type="button"
            onClick={retry}
            className={`${SECONDARY_BUTTON} shrink-0`}
          >
            <LocateFixed aria-hidden="true" className="h-3.5 w-3.5" />
            Try again
          </button>
        </div>
      )}

      {status === 'ready' && weather && (
        <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] lg:items-center">
          <div className="flex min-w-0 items-center gap-3 rounded-lg border border-border bg-surface/50 p-3.5">
            <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-soft text-primary-text">
              <ConditionIcon aria-hidden="true" className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <p className="text-[28px] font-semibold leading-none tracking-[-0.03em] text-foreground">
                {formatMetricValue(
                  weather.weather.temperature,
                  weather.units.temperature,
                  0,
                )}
              </p>
              <p className="mt-1.5 break-words text-[13px] font-medium leading-5 text-foreground">
                {weather.weather.condition}
              </p>
              <p className="text-[10px] leading-4 text-muted">
                Feels like{' '}
                {formatMetricValue(
                  weather.weather.feels_like,
                  weather.units.temperature,
                  0,
                )}
              </p>
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <Metric
              label="Humidity"
              value={formatMetricValue(weather.weather.humidity, '%', 0)}
            />
            <Metric
              label="Wind"
              value={formatWind(weather.weather, weather.units.wind_speed)}
            />
            <Metric
              label="Rainfall"
              value={formatMetricValue(
                weather.weather.rainfall ?? weather.weather.precipitation,
                weather.units.precipitation,
                2,
              )}
            />
            <Metric
              label="Snowfall"
              value={formatMetricValue(
                weather.weather.snowfall,
                weather.units.precipitation,
                2,
              )}
            />
            <Metric
              label="Cloud cover"
              value={formatMetricValue(weather.weather.cloud_cover, '%', 0)}
            />
          </dl>
        </div>
      )}
    </section>
  )
}
