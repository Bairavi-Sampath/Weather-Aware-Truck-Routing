const configuredBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim()

export const API_BASE_URL = (configuredBaseUrl || '/api').replace(/\/+$/, '')

export interface HealthResponse {
  status: string
  service: string
  time: string
}

export interface GeocodeResult {
  id: string | null
  label: string
  name: string | null
  lat: number
  lon: number
  layer: string | null
  country: string | null
  region: string | null
  locality: string | null
  confidence: number | null
}

export interface GeocodeResponse {
  query: string
  results: GeocodeResult[]
}

export type RiskLevel = 'Low' | 'Moderate' | 'High' | 'Severe' | 'No Travel'

export interface RiskResult {
  level: RiskLevel | null
  available: boolean
  status: 'available' | 'unavailable'
  reason: string
  base_level: RiskLevel | null
  load_rule_applied: boolean
  load_rule_effect: string | null
}

export interface PlanPlaceInput {
  lat: number
  lon: number
  label: string
}

export interface PlanRequest {
  origin: PlanPlaceInput
  destination: PlanPlaceInput
  /** ISO 8601 departure timestamp in UTC, for example 2026-12-19T13:00:00.000Z. */
  departure: string
  load_lbs: number
  interval_miles: 10 | 25 | 50
}

export interface PlanPlace {
  lat: number
  lon: number
  label: string
}

export interface ForecastWindow {
  start_utc: string
  end_utc: string
  hours: number
  last_route_eta_utc: string
}

export interface WeatherReading {
  wind_speed_mph: number | null
  rain_inches: number | null
  snowfall_inches: number | null
}

export interface RouteMetrics {
  complete: boolean
  checkpoint_count: number
  unavailable_checkpoint_count: number
  low_miles: number
  moderate_miles: number
  high_miles: number
  severe_miles: number
  no_travel_miles: number
  average_risk: number | null
  duration_seconds: number
  duration_minutes: number
  owned_miles_total: number
}

export interface PlanCheckpoint {
  index: number
  distance_miles: number
  latitude: number
  longitude: number
  elapsed_seconds: number
  eta_utc: string
  owned_miles: number
  is_start: boolean
  is_destination: boolean
  weather: WeatherReading
  weather_available: boolean
  risk: RiskResult
  risk_level: RiskLevel | null
  risk_reason: string
  risk_available: boolean
  load_rule_applied: boolean
  load_rule_effect: string | null
}

export interface PlanGeometry {
  type: 'LineString'
  /** Display coordinates in [latitude, longitude] order, simplified by the API. */
  coordinates: [number, number][]
}

export interface PlanRoute {
  id: string
  route_id: string
  label: string | null
  distance_m: number
  distance_miles: number
  duration_seconds: number
  duration_minutes: number
  last_eta_utc: string
  checkpoint_count: number
  owned_miles_total: number
  complete: boolean
  metrics: RouteMetrics
  geometry: PlanGeometry
  geometry_point_count: number
  original_geometry_point_count: number
  checkpoints: PlanCheckpoint[]
}

export type RecommendationAction =
  | 'recommend_route'
  | 'delay_departure'
  | 'no_complete_route'

export interface Recommendation {
  recommended_route_id: string | null
  action: RecommendationAction
  reason: string
  ranked_route_ids: string[]
  incomplete_route_ids: string[]
}

export interface HeatmapHour {
  offset_hours: number
  time_utc: string
  risk_level: RiskLevel | null
  risk_reason: string
  available: boolean
}

export interface HeatmapPoint {
  latitude: number
  longitude: number
  route_ids: string[]
  hourly: HeatmapHour[]
}

export interface PlanTimings {
  geocoding: number
  routing: number
  sampling_weather: number
  risk_recommendation: number
  geometry_simplification: number
  total: number
}

export interface GeometrySimplification {
  tolerance_m: number
  original_points: number
  response_points: number
}

export interface PlanResponse {
  origin: PlanPlace
  destination: PlanPlace
  departure_utc: string
  load_lbs: number
  checkpoint_interval_miles: number
  forecast_window: ForecastWindow
  routes: PlanRoute[]
  ranking: string[]
  recommendation: Recommendation
  recommended_route_id: string | null
  heatmap_points: HeatmapPoint[]
  heatmap_point_count: number
  warnings: string[]
  geometry_simplification: GeometrySimplification
  generated_at: string
  elapsed_ms: number
  timings_ms: PlanTimings
  route_cache_hit: boolean
  ors_calls_used: number | null
  response_size_bytes: number
}

interface ApiErrorOptions {
  status?: number
  code?: string
  retryAfter?: string | null
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly retryAfter: string | null

  constructor(message: string, options: ApiErrorOptions = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = options.status ?? 0
    this.code = options.code ?? 'request_failed'
    this.retryAfter = options.retryAfter ?? null
  }
}

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  return `${API_BASE_URL}${normalizedPath}`
}

async function errorFromResponse(response: Response): Promise<ApiError> {
  let code = 'http_error'
  let message = 'The request could not be completed. Please try again.'
  try {
    const payload = (await response.json()) as {
      error?: { code?: unknown; message?: unknown }
    }
    if (typeof payload.error?.code === 'string') {
      code = payload.error.code
    }
    if (typeof payload.error?.message === 'string') {
      message = payload.error.message
    }
  } catch {
    // Keep the HTTP status fallback when the error body is not JSON.
  }
  const retryAfter = response.headers?.get?.('Retry-After') ?? null
  return new ApiError(message, {
    status: response.status,
    code,
    retryAfter,
  })
}

async function requestJson(
  path: string,
  init: RequestInit = {},
): Promise<{ payload: unknown; status: number }> {
  let response: Response
  try {
    response = await fetch(apiUrl(path), init)
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      (error as { name?: unknown }).name === 'AbortError'
    ) {
      throw error
    }
    throw new ApiError(
      'Could not reach the API. The server may be waking up—wait a moment and try again.',
      { status: 0, code: 'network_error' },
    )
  }

  if (!response.ok) {
    throw await errorFromResponse(response)
  }

  try {
    return { payload: await response.json(), status: response.status }
  } catch {
    throw new ApiError('The API returned an unreadable response.', {
      status: response.status,
      code: 'invalid_response',
    })
  }
}

export async function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(apiUrl('/health/'), {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal,
  })

  if (!response.ok) {
    throw new Error('The service health check failed.')
  }

  const payload = (await response.json()) as HealthResponse
  if (payload.status !== 'ok') {
    throw new Error('The API responded but reported an unhealthy status.')
  }

  return payload
}

export async function geocodePlaces(
  query: string,
  signal?: AbortSignal,
): Promise<GeocodeResult[]> {
  const text = query.trim()
  if (!text) {
    throw new ApiError('Enter a city, address, or place name to search.', {
      code: 'empty_query',
    })
  }
  const path = `/geocode?q=${encodeURIComponent(text)}&limit=5`
  const { payload, status } = await requestJson(path, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal,
  })
  if (
    typeof payload !== 'object' ||
    payload === null ||
    !Array.isArray((payload as GeocodeResponse).results)
  ) {
    throw new ApiError('The geocoding response had an unexpected shape.', {
      status,
      code: 'invalid_response',
    })
  }
  return (payload as GeocodeResponse).results
}

export async function planTrip(
  request: PlanRequest,
  signal?: AbortSignal,
): Promise<PlanResponse> {
  const { payload, status } = await requestJson('/trips/plan/', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
    body: JSON.stringify(request),
    signal,
  })
  if (
    typeof payload !== 'object' ||
    payload === null ||
    !Array.isArray((payload as PlanResponse).routes)
  ) {
    throw new ApiError('The trip plan response had an unexpected shape.', {
      status,
      code: 'invalid_response',
    })
  }
  return payload as PlanResponse
}

export type CurrentWeatherIcon =
  | 'clear'
  | 'mainly-clear'
  | 'partly-cloudy'
  | 'overcast'
  | 'fog'
  | 'drizzle'
  | 'freezing-drizzle'
  | 'rain'
  | 'freezing-rain'
  | 'snow'
  | 'rain-showers'
  | 'snow-showers'
  | 'thunderstorm'
  | 'unknown'

export interface CurrentWeatherReading {
  temperature: number | null
  feels_like: number | null
  humidity: number | null
  precipitation: number | null
  rain: number | null
  showers: number | null
  rainfall: number | null
  snowfall: number | null
  cloud_cover: number | null
  wind_speed: number | null
  wind_direction: number | null
  wind_direction_label: string | null
  weather_code: number | null
  condition: string
  icon: CurrentWeatherIcon
}

export interface CurrentWeatherUnits {
  temperature: string
  wind_speed: string
  precipitation: string
}

export interface CurrentWeatherResponse {
  location: {
    latitude: number
    longitude: number
  }
  observed_at: string
  fetched_at: string
  timezone: string
  timezone_abbreviation: string
  units: CurrentWeatherUnits
  weather: CurrentWeatherReading
}

export async function getCurrentWeather(
  latitude: number,
  longitude: number,
  signal?: AbortSignal,
): Promise<CurrentWeatherResponse> {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
  })
  const { payload, status } = await requestJson(
    `/weather/current/?${params.toString()}`,
    {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal,
    },
  )
  if (
    typeof payload !== 'object' ||
    payload === null ||
    typeof (payload as CurrentWeatherResponse).weather !== 'object' ||
    (payload as CurrentWeatherResponse).weather === null
  ) {
    throw new ApiError('The current weather response had an unexpected shape.', {
      status,
      code: 'invalid_response',
    })
  }
  return payload as CurrentWeatherResponse
}
