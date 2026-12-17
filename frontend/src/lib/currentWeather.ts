import type { CurrentWeatherResponse } from './api'
import { formatNumber } from './planForm'

/**
 * Open-Meteo returns current.time in the location's local timezone without an
 * offset (for example "2026-12-17T14:00"). Display the wall-clock time and the
 * provider's timezone abbreviation without re-interpreting it in the browser's
 * timezone.
 */
export function formatObservedTime(
  observedAt: string,
  timezoneAbbreviation?: string,
): string {
  const match = /T(\d{2}:\d{2})/.exec(observedAt)
  if (!match) return observedAt.trim() || 'Unknown time'
  const time = match[1]
  const zone = timezoneAbbreviation?.trim()
  return zone ? `${time} ${zone}` : time
}

export function formatMetricValue(
  value: number | null,
  unit: string,
  maximumFractionDigits = 1,
): string {
  if (value === null || !Number.isFinite(value)) return 'Unavailable'
  const formatted = formatNumber(value, maximumFractionDigits)
  return unit ? `${formatted} ${unit}` : formatted
}

export function formatWind(
  weather: CurrentWeatherResponse['weather'],
  unit: string,
): string {
  if (weather.wind_speed === null || !Number.isFinite(weather.wind_speed)) {
    return 'Unavailable'
  }
  const speed = `${formatNumber(weather.wind_speed, 0)} ${unit}`.trim()
  const direction = weather.wind_direction_label?.trim()
  return direction ? `${speed} ${direction}` : speed
}
