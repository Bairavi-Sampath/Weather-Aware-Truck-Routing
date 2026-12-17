import type {
  HeatmapPoint,
  PlanCheckpoint,
  PlanRoute,
  RiskLevel,
  RouteMetrics,
} from './api'
import { formatNumber } from './planForm'

export type LatLngPair = [number, number]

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
  Severe: '#ef4444',
  'No Travel': '#a855f7',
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

export interface RouteRiskSegment {
  checkpointIndex: number
  level: RiskLevel | null
  color: string
  coordinates: LatLngPair[]
  ownedMiles: number
  startMiles: number
  endMiles: number
}

export interface RouteWeatherExtreme {
  value: number | null
  checkpointIndex: number | null
  distanceMiles: number | null
  etaUtc: string | null
}

export interface RouteWeatherExtremes {
  windSpeedMph: RouteWeatherExtreme
  rainInches: RouteWeatherExtreme
  snowfallInches: RouteWeatherExtreme
}

const EARTH_RADIUS_MILES = 3958.7613

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180
}

function distanceMiles(a: LatLngPair, b: LatLngPair): number {
  const dLat = toRadians(b[0] - a[0])
  const dLon = toRadians(b[1] - a[1])
  const lat1 = toRadians(a[0])
  const lat2 = toRadians(b[0])
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(h)))
}

function cumulativeGeometryMiles(points: LatLngPair[]): number[] {
  const cumulative = [0]
  for (let index = 1; index < points.length; index += 1) {
    cumulative.push(
      cumulative[index - 1] + distanceMiles(points[index - 1], points[index]),
    )
  }
  return cumulative
}

function pointAtGeometryDistance(
  points: LatLngPair[],
  cumulative: number[],
  target: number,
): LatLngPair {
  const total = cumulative[cumulative.length - 1] ?? 0
  if (points.length === 0) return [0, 0]
  if (total <= 0 || target <= 0) {
    return [points[0][0], points[0][1]]
  }
  if (target >= total) {
    const last = points[points.length - 1]
    return [last[0], last[1]]
  }

  let low = 0
  let high = cumulative.length - 1
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2)
    if (cumulative[middle] <= target) {
      low = middle
    } else {
      high = middle
    }
  }

  const span = cumulative[high] - cumulative[low]
  const fraction = span > 0 ? (target - cumulative[low]) / span : 0
  const start = points[low]
  const end = points[high]
  return [
    start[0] + (end[0] - start[0]) * fraction,
    start[1] + (end[1] - start[1]) * fraction,
  ]
}

function sameCoordinate(a: LatLngPair, b: LatLngPair): boolean {
  return a[0] === b[0] && a[1] === b[1]
}

function slicePolyline(
  points: LatLngPair[],
  cumulative: number[],
  startGeometryMiles: number,
  endGeometryMiles: number,
): LatLngPair[] {
  const total = cumulative[cumulative.length - 1] ?? 0
  const start = Math.max(0, Math.min(total, startGeometryMiles))
  const end = Math.max(0, Math.min(total, endGeometryMiles))
  if (total <= 0 || end <= start + 1e-9) return []

  const sliced: LatLngPair[] = [
    pointAtGeometryDistance(points, cumulative, start),
  ]
  for (let index = 1; index < points.length - 1; index += 1) {
    if (
      cumulative[index] > start + 1e-9 &&
      cumulative[index] < end - 1e-9
    ) {
      const coordinate: LatLngPair = [points[index][0], points[index][1]]
      if (!sameCoordinate(sliced[sliced.length - 1], coordinate)) {
        sliced.push(coordinate)
      }
    }
  }
  const finalPoint = pointAtGeometryDistance(points, cumulative, end)
  if (!sameCoordinate(sliced[sliced.length - 1], finalPoint)) {
    sliced.push(finalPoint)
  }
  return sliced.length >= 2 ? sliced : []
}

/**
 * Splits a route geometry into display-only segments using the backend's
 * checkpoint risk levels and owned distances. Missing weather stays grey.
 */
export function riskSegmentsForRoute(route: PlanRoute): RouteRiskSegment[] {
  const points = route.geometry.coordinates.filter(
    (coordinate): coordinate is LatLngPair =>
      Array.isArray(coordinate) &&
      coordinate.length >= 2 &&
      Number.isFinite(coordinate[0]) &&
      Number.isFinite(coordinate[1]),
  )
  if (points.length < 2) return []

  const cumulative = cumulativeGeometryMiles(points)
  const geometryTotalMiles = cumulative[cumulative.length - 1]
  if (geometryTotalMiles <= 0) return []

  const checkpoints = [...route.checkpoints].sort(
    (left, right) => left.index - right.index,
  )
  const routeDistance = Number(route.distance_miles)
  const fallbackDistance = Number(route.owned_miles_total)
  const routeMiles =
    Number.isFinite(routeDistance) && routeDistance > 0
      ? routeDistance
      : Number.isFinite(fallbackDistance) && fallbackDistance > 0
        ? fallbackDistance
        : geometryTotalMiles

  if (checkpoints.length === 0) {
    return [
      {
        checkpointIndex: -1,
        level: null,
        color: UNAVAILABLE_COLOR,
        coordinates: points.map((point) => [point[0], point[1]]),
        ownedMiles: routeMiles,
        startMiles: 0,
        endMiles: routeMiles,
      },
    ]
  }

  const distances: number[] = []
  for (let index = 0; index < checkpoints.length; index += 1) {
    const checkpoint = checkpoints[index]
    const parsed = Number(checkpoint.distance_miles)
    const clamped = Number.isFinite(parsed)
      ? Math.min(Math.max(parsed, 0), routeMiles)
      : index === 0
        ? 0
        : routeMiles
    if (index === 0) {
      distances.push(clamped)
    } else {
      distances.push(Math.max(clamped, distances[index - 1]))
    }
  }

  const segments: RouteRiskSegment[] = []
  for (let index = 0; index < checkpoints.length; index += 1) {
    const checkpoint = checkpoints[index]
    const startMiles =
      index === 0
        ? 0
        : (distances[index - 1] + distances[index]) / 2
    const endMiles =
      index === checkpoints.length - 1
        ? routeMiles
        : (distances[index] + distances[index + 1]) / 2
    const startGeometryMiles = (startMiles / routeMiles) * geometryTotalMiles
    const endGeometryMiles = (endMiles / routeMiles) * geometryTotalMiles
    const coordinates = slicePolyline(
      points,
      cumulative,
      startGeometryMiles,
      endGeometryMiles,
    )
    if (coordinates.length < 2) continue

    const level = displayedCheckpointRisk(checkpoint)
    const ownedRaw = Number(checkpoint.owned_miles)
    const ownedMiles =
      Number.isFinite(ownedRaw) && ownedRaw >= 0
        ? ownedRaw
        : Math.max(0, endMiles - startMiles)

    segments.push({
      checkpointIndex: checkpoint.index,
      level,
      color: level ? riskColor(level) : UNAVAILABLE_COLOR,
      coordinates,
      ownedMiles,
      startMiles,
      endMiles,
    })
  }
  return segments
}

function emptyWeatherExtreme(): RouteWeatherExtreme {
  return {
    value: null,
    checkpointIndex: null,
    distanceMiles: null,
    etaUtc: null,
  }
}

/**
 * Finds the highest reported weather value for each metric on a route. This is
 * a display summary only and never derives or changes risk levels.
 */
export function routeWeatherExtremes(
  route: Pick<PlanRoute, 'checkpoints'>,
): RouteWeatherExtremes {
  const result: RouteWeatherExtremes = {
    windSpeedMph: emptyWeatherExtreme(),
    rainInches: emptyWeatherExtreme(),
    snowfallInches: emptyWeatherExtreme(),
  }

  const fields: {
    key: keyof RouteWeatherExtremes
    weatherKey: 'wind_speed_mph' | 'rain_inches' | 'snowfall_inches'
  }[] = [
    { key: 'windSpeedMph', weatherKey: 'wind_speed_mph' },
    { key: 'rainInches', weatherKey: 'rain_inches' },
    { key: 'snowfallInches', weatherKey: 'snowfall_inches' },
  ]

  for (const checkpoint of route.checkpoints) {
    if (!checkpoint.weather_available) continue
    for (const { key, weatherKey } of fields) {
      const value = checkpoint.weather[weatherKey]
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        (result[key].value !== null && value <= result[key].value)
      ) {
        continue
      }
      result[key] = {
        value,
        checkpointIndex: checkpoint.index,
        distanceMiles: checkpoint.distance_miles,
        etaUtc: checkpoint.eta_utc,
      }
    }
  }

  return result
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
