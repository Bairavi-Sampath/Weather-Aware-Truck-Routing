import { useMemo, type CSSProperties } from 'react'
import {
  CloudRain,
  Snowflake,
  Wind,
  type LucideIcon,
} from 'lucide-react'

import type {
  PlanCheckpoint,
  PlanResponse,
  PlanRoute,
  RiskLevel,
} from '../lib/api'
import {
  displayedCheckpointRisk,
  formatWeatherValue,
  riskColor,
  routeWeatherExtremes,
  type RouteWeatherExtreme,
} from '../lib/mapDisplay'
import {
  formatLocalDateTime,
  formatNumber,
  riskLabel,
} from '../lib/planForm'

export const badgeBase =
  'inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-4'

export const microLabel =
  'text-[9px] font-semibold uppercase tracking-[0.12em] text-muted'

export function cssVars(vars: Record<string, string>): CSSProperties {
  return vars as CSSProperties
}

export function weatherValueOrUnavailable(
  value: number | null,
  unit: string,
  maximumFractionDigits = 2,
): { text: string; unavailable: boolean } {
  if (value === null || !Number.isFinite(value)) {
    return { text: 'Unavailable', unavailable: true }
  }
  return {
    text: formatWeatherValue(value, unit, maximumFractionDigits),
    unavailable: false,
  }
}

export function RiskBadge({ level }: { level: RiskLevel | null }) {
  const label = riskLabel(level)
  const color = riskColor(level)
  return (
    <span
      className={`${badgeBase} wr-risk-badge shrink-0`}
      style={cssVars({ '--risk-color': color })}
    >
      <span
        aria-hidden="true"
        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
      />
      {label}
    </span>
  )
}

export function CheckpointRow({
  checkpoint,
  data,
  timeZone,
}: {
  checkpoint: PlanCheckpoint
  data: PlanResponse
  timeZone: string
}) {
  const displayedLevel = displayedCheckpointRisk(checkpoint)
  const placeLabel = checkpoint.is_start
    ? `Start — ${data.origin.label}`
    : checkpoint.is_destination
      ? `Destination — ${data.destination.label}`
      : `Checkpoint ${checkpoint.index}`

  const weatherAvailable = checkpoint.weather_available
  const wind = weatherAvailable
    ? weatherValueOrUnavailable(checkpoint.weather.wind_speed_mph, 'mph', 1)
    : { text: 'Unavailable', unavailable: true }
  const rain = weatherAvailable
    ? weatherValueOrUnavailable(checkpoint.weather.rain_inches, 'in')
    : { text: 'Unavailable', unavailable: true }
  const snow = weatherAvailable
    ? weatherValueOrUnavailable(checkpoint.weather.snowfall_inches, 'in')
    : { text: 'Unavailable', unavailable: true }

  const valueColor = (unavailable: boolean) =>
    unavailable ? { color: riskColor(null) } : undefined

  return (
    <li className="min-w-0 px-3 py-3">
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <span
            aria-hidden="true"
            className="mt-1.5 inline-block h-2 w-2 shrink-0 rounded-full ring-2 ring-card"
            style={{ backgroundColor: riskColor(displayedLevel) }}
          />
          <div className="min-w-0">
            <p className="break-words text-[13px] font-semibold leading-5 text-foreground">
              {placeLabel}
            </p>
            <p className="mt-0.5 text-[10px] leading-4 text-muted">
              {formatNumber(checkpoint.distance_miles, 1)} mi from start
            </p>
          </div>
        </div>
        <RiskBadge level={displayedLevel} />
      </div>

      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 pl-4">
        <div className="min-w-0">
          <dt className={microLabel}>Arrival</dt>
          <dd className="mt-0.5 break-words text-[11px] leading-4 text-foreground">
            {formatLocalDateTime(checkpoint.eta_utc, { timeZone })}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className={microLabel}>Mile marker</dt>
          <dd className="mt-0.5 break-words text-[11px] leading-4 tabular-nums text-foreground">
            {formatNumber(checkpoint.distance_miles, 1)} mi
          </dd>
        </div>
        <div className="min-w-0">
          <dt className={microLabel}>Wind</dt>
          <dd
            className="mt-0.5 break-words text-[11px] leading-4 tabular-nums"
            style={valueColor(wind.unavailable)}
          >
            {wind.text}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className={microLabel}>Rain</dt>
          <dd
            className="mt-0.5 break-words text-[11px] leading-4 tabular-nums"
            style={valueColor(rain.unavailable)}
          >
            {rain.text}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className={microLabel}>Snow</dt>
          <dd
            className="mt-0.5 break-words text-[11px] leading-4 tabular-nums"
            style={valueColor(snow.unavailable)}
          >
            {snow.text}
          </dd>
        </div>
      </dl>

      <p className="mt-2 break-words pl-4 text-[10px] leading-4 text-muted">
        {checkpoint.risk_reason ||
          'No risk summary was returned for this checkpoint.'}
      </p>
    </li>
  )
}

function WeatherExtremeCard({
  label,
  extreme,
  unit,
  maximumFractionDigits,
  Icon,
  timeZone,
}: {
  label: string
  extreme: RouteWeatherExtreme
  unit: string
  maximumFractionDigits: number
  Icon: LucideIcon
  timeZone: string
}) {
  const available =
    extreme.value !== null &&
    Number.isFinite(extreme.value) &&
    extreme.checkpointIndex !== null

  return (
    <div className="min-w-0 rounded-lg border border-border bg-surface/70 p-2.5">
      <p className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">
        <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-card text-primary-text">
          <Icon aria-hidden="true" className="h-3 w-3" />
        </span>
        {label}
      </p>
      <p
        className="mt-1.5 break-words text-[13px] font-semibold leading-4 tabular-nums"
        style={{ color: available ? undefined : riskColor(null) }}
      >
        {available
          ? formatWeatherValue(extreme.value, unit, maximumFractionDigits)
          : 'Unavailable'}
      </p>
      {available ? (
        <p className="mt-1 break-words text-[10px] leading-4 text-muted">
          Mile {formatNumber(extreme.distanceMiles ?? 0, 1)} ·{' '}
          {extreme.etaUtc
            ? formatLocalDateTime(extreme.etaUtc, { timeZone })
            : 'ETA unavailable'}
        </p>
      ) : (
        <p className="mt-1 text-[10px] leading-4 text-muted">
          No weather reading available
        </p>
      )}
    </div>
  )
}

export function SelectedRouteWeatherHighlights({
  route,
  timeZone,
}: {
  route: PlanRoute
  timeZone: string
}) {
  const extremes = useMemo(() => routeWeatherExtremes(route), [route])

  return (
    <section aria-labelledby="weather-highlights-heading" className="min-w-0">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
        Route weather highs
      </p>
      <h3
        id="weather-highlights-heading"
        className="mt-0.5 break-words text-[13px] font-semibold text-foreground"
      >
        Route {route.route_id}
        {route.label ? ` — ${route.label}` : ''}
      </h3>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <WeatherExtremeCard
          label="Highest wind"
          extreme={extremes.windSpeedMph}
          unit="mph"
          maximumFractionDigits={1}
          Icon={Wind}
          timeZone={timeZone}
        />
        <WeatherExtremeCard
          label="Highest rain"
          extreme={extremes.rainInches}
          unit="in"
          maximumFractionDigits={2}
          Icon={CloudRain}
          timeZone={timeZone}
        />
        <WeatherExtremeCard
          label="Highest snow"
          extreme={extremes.snowfallInches}
          unit="in"
          maximumFractionDigits={2}
          Icon={Snowflake}
          timeZone={timeZone}
        />
      </div>
    </section>
  )
}
