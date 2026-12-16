import type {
  GeocodeResult,
  PlanPlaceInput,
  PlanRequest,
  RiskLevel,
} from './api'

export const CHECKPOINT_INTERVALS = [10, 25, 50] as const
export type CheckpointInterval = (typeof CHECKPOINT_INTERVALS)[number]

export interface ExampleTrip {
  id: string
  name: string
  summary: string
  origin: PlanPlaceInput
  destination: PlanPlaceInput
  loadInput: string
  interval: CheckpointInterval
}

export const EXAMPLE_TRIPS: readonly ExampleTrip[] = [
  {
    id: 'dallas-kansas-city',
    name: 'Dallas → Kansas City',
    summary: '30,000 lb · checkpoints every 50 mi',
    origin: { lat: 32.7767, lon: -96.797, label: 'Dallas, TX, USA' },
    destination: {
      lat: 39.0997,
      lon: -94.5786,
      label: 'Kansas City, MO, USA',
    },
    loadInput: '30000',
    interval: 50,
  },
  {
    id: 'denver-salt-lake-city',
    name: 'Denver → Salt Lake City',
    summary: '36,000 lb · checkpoints every 50 mi',
    origin: { lat: 39.7392, lon: -104.9903, label: 'Denver, CO, USA' },
    destination: {
      lat: 40.7608,
      lon: -111.891,
      label: 'Salt Lake City, UT, USA',
    },
    loadInput: '36000',
    interval: 50,
  },
  {
    id: 'chicago-detroit',
    name: 'Chicago → Detroit',
    summary: '15,000 lb · checkpoints every 25 mi',
    origin: { lat: 41.8781, lon: -87.6298, label: 'Chicago, IL, USA' },
    destination: { lat: 42.3314, lon: -83.0458, label: 'Detroit, MI, USA' },
    loadInput: '15000',
    interval: 25,
  },
]

export interface PlanFormValues {
  origin: PlanPlaceInput | null
  destination: PlanPlaceInput | null
  departureLocal: string
  loadInput: string
  interval: CheckpointInterval
}

export type PlanFormField =
  | 'origin'
  | 'destination'
  | 'departure'
  | 'load'
  | 'interval'

export interface PlanFormValidation {
  errors: Partial<Record<PlanFormField, string>>
  request: PlanRequest | null
}

export function placeFromGeocode(result: GeocodeResult): PlanPlaceInput {
  return {
    lat: result.lat,
    lon: result.lon,
    label: result.label,
  }
}

export function toLocalDateTimeInputValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  )
}

export function defaultDepartureLocalValue(now: Date = new Date()): string {
  const departure = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000)
  departure.setMinutes(0, 0, 0)
  return toLocalDateTimeInputValue(departure)
}

/**
 * Convert a browser-local datetime-local value to a UTC ISO timestamp.
 * Returns null for malformed or non-existent local times.
 */
export function localDateTimeToUtcIso(value: string): string | null {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value)
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = match[6] ? Number(match[6]) : 0

  const date = new Date(year, month - 1, day, hour, minute, second, 0)
  if (Number.isNaN(date.getTime())) return null

  // Reject dates that JavaScript normalized (for example Feb 31 or a DST gap).
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute ||
    date.getSeconds() !== second
  ) {
    return null
  }
  return date.toISOString()
}

export function validatePlanForm(
  values: PlanFormValues,
  nowMs: number = Date.now(),
): PlanFormValidation {
  const errors: Partial<Record<PlanFormField, string>> = {}

  if (!values.origin) {
    errors.origin = 'Search for and select an origin.'
  }
  if (!values.destination) {
    errors.destination = 'Search for and select a destination.'
  }
  if (
    values.origin &&
    values.destination &&
    values.origin.lat === values.destination.lat &&
    values.origin.lon === values.destination.lon
  ) {
    errors.destination = 'Destination must be different from origin.'
  }

  const departureUtc = localDateTimeToUtcIso(values.departureLocal)
  if (!values.departureLocal.trim()) {
    errors.departure = 'Choose a departure date and time.'
  } else if (!departureUtc) {
    errors.departure = 'Enter a valid local departure date and time.'
  } else if (new Date(departureUtc).getTime() <= nowMs) {
    errors.departure = 'Departure must be in the future.'
  }

  const loadText = values.loadInput.trim()
  const loadLbs = Number(loadText)
  if (!loadText) {
    errors.load = 'Enter the load weight in pounds.'
  } else if (!Number.isFinite(loadLbs) || loadLbs <= 0) {
    errors.load = 'Load must be a number greater than 0 lb.'
  }

  if (
    !CHECKPOINT_INTERVALS.includes(
      values.interval as (typeof CHECKPOINT_INTERVALS)[number],
    )
  ) {
    errors.interval = 'Checkpoint interval must be 10, 25, or 50 miles.'
  }

  if (Object.keys(errors).length > 0 || !values.origin || !values.destination) {
    return { errors, request: null }
  }

  return {
    errors,
    request: {
      origin: values.origin,
      destination: values.destination,
      departure: departureUtc as string,
      load_lbs: loadLbs,
      interval_miles: values.interval,
    },
  }
}

export function getBrowserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local time'
  } catch {
    return 'Local time'
  }
}

export function formatLocalDateTime(
  isoTimestamp: string,
  options: { timeZone?: string; locale?: string } = {},
): string {
  const date = new Date(isoTimestamp)
  if (Number.isNaN(date.getTime())) return 'Unknown time'

  const formatOptions: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }
  if (options.timeZone) {
    formatOptions.timeZone = options.timeZone
  }
  try {
    return new Intl.DateTimeFormat(options.locale, formatOptions).format(date)
  } catch {
    delete formatOptions.timeZone
    return new Intl.DateTimeFormat(options.locale, formatOptions).format(date)
  }
}

export function formatNumber(value: number, maximumFractionDigits = 1): string {
  if (!Number.isFinite(value)) return '—'
  return value.toLocaleString(undefined, { maximumFractionDigits })
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function riskLabel(
  level: RiskLevel | null,
): RiskLevel | 'Unavailable' {
  return level ?? 'Unavailable'
}
