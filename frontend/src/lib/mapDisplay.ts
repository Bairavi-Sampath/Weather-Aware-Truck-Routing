import type {
  HeatmapPoint,
  PlanCheckpoint,
  RiskLevel,
  RouteMetrics,
} from './api'
import { formatNumber } from './planForm'

export const RISK_LEVELS: readonly RiskLevel[] = [
  'Low',
  'Moderate',
  'High',
  'Severe',
  'No Travel',
]

// Display colors only. Risk levels and all risk calculations come from Django.
export const RISK_COLORS: Record<RiskLevel, string> = {
  Low: '#22c55e',
  Moderate: '#eab308',
  High: '#f97316',
  Severe: '#e11d48',
  'No Travel': '#7e22ce',
}

export const UNAVAILABLE_COLOR = '#94a3b8'
export const RECOMMENDED_ROUTE_COLOR = '#34d399'
export const ROUTE_COLORS = ['#38bdf8', '#c084fc', '#f472b6'] as const

export type HeatLatLng = [number, number, number]

export interface HeatLayerOptions {
  radius: number
  blur: number
  max: number
  minOpacity: number
  gradient: Record<number, string>
}

export interface HeatDataForHour {
  byLevel: Record<RiskLevel, HeatLatLng[]>
  totalCount: number
  availableCount: number
  unavailableCount: number
  hourTimeUtc: string | null
}

function emptyHeatByLevel(): Record<RiskLevel, HeatLatLng[]> {
  return {
    Low: [],
    Moderate: [],
    High: [],
    Severe: [],
    'No Travel': [],
  }
}

export function riskColor(level: RiskLevel | null | undefined): string {
  return level && level in RISK_COLORS ? RISK_COLORS[level] : UNAVAILABLE_COLOR
}

/**
 * Missing weather is always displayed as unavailable, even if a response
 * contains a stale or inconsistent risk level alongside it.
 */
export function displayedCheckpointRisk(
  checkpoint: Pick<
    PlanCheckpoint,
    'weather_available' | 'risk_available' | 'risk_level'
  >,
): RiskLevel | null {
  if (!checkpoint.weather_available || !checkpoint.risk_available) {
    return null
  }
  return checkpoint.risk_level
}

export function routeLineColor(index: number, isRecommended: boolean): string {
  if (isRecommended) return RECOMMENDED_ROUTE_COLOR
  return ROUTE_COLORS[index % ROUTE_COLORS.length]
}

/**
 * A constant-color gradient and a fixed weight/max of 1 for each risk level
 * keeps overlapping points in the same level from escalating to a higher color.
 * Higher-risk layers are added later so the highest actual risk stays visible.
 */
export function heatLayerOptionsForLevel(level: RiskLevel): HeatLayerOptions {
  const color = RISK_COLORS[level]
  return {
    radius: 28,
    blur: 20,
    max: 1,
    minOpacity: 0.65,
    gradient: { 0: color, 1: color },
  }
}

export function heatDataForHour(
  points: readonly HeatmapPoint[],
  hour: number,
): HeatDataForHour {
  const byLevel = emptyHeatByLevel()
  let availableCount = 0
  let unavailableCount = 0
  let hourTimeUtc: string | null = null

  // Each server heatmap point is used once, even when route_ids has multiple
  // routes. Backend deduplication and this single-use rule prevent overlap
  // from being counted more than once.
  for (const point of points) {
    const entry = point.hourly.find((item) => item.offset_hours === hour)
    if (!hourTimeUtc && entry?.time_utc) {
      hourTimeUtc = entry.time_utc
    }
    const level = entry?.risk_level ?? null
    if (
      !entry ||
      !entry.available ||
      level === null ||
      !RISK_LEVELS.includes(level)
    ) {
      unavailableCount += 1
      continue
    }
    byLevel[level].push([point.latitude, point.longitude, 1])
    availableCount += 1
  }

  return {
    byLevel,
    totalCount: points.length,
    availableCount,
    unavailableCount,
    hourTimeUtc,
  }
}

export function routeRiskMiles(
  metrics: RouteMetrics,
  level: RiskLevel,
): number {
  switch (level) {
    case 'Low':
      return metrics.low_miles
    case 'Moderate':
      return metrics.moderate_miles
    case 'High':
      return metrics.high_miles
    case 'Severe':
      return metrics.severe_miles
    case 'No Travel':
      return metrics.no_travel_miles
  }
}

export function formatDuration(durationMinutes: number): string {
  if (!Number.isFinite(durationMinutes) || durationMinutes < 0) return '—'
  const rounded = Math.round(durationMinutes)
  const hours = Math.floor(rounded / 60)
  const minutes = rounded % 60
  if (hours === 0) return `${minutes} min`
  if (minutes === 0) return `${hours} h`
  return `${hours} h ${minutes} min`
}

export function formatWeatherValue(
  value: number | null,
  unit: string,
  maximumFractionDigits = 2,
): string {
  if (value === null || !Number.isFinite(value)) return 'Missing'
  return `${formatNumber(value, maximumFractionDigits)} ${unit}`
}

export function addHoursUtc(isoTimestamp: string, hours: number): string {
  const date = new Date(isoTimestamp)
  if (Number.isNaN(date.getTime())) return isoTimestamp
  return new Date(date.getTime() + hours * 3_600_000).toISOString()
}

export function initialRouteId(routes: readonly { route_id: string }[], recommendedRouteId: string | null): string | null {
  if (
    recommendedRouteId &&
    routes.some((route) => route.route_id === recommendedRouteId)
  ) {
    return recommendedRouteId
  }
  return routes[0]?.route_id ?? null
}
