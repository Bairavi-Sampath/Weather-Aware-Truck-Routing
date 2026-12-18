import {
  AlertTriangle,
  CloudSun,
  Snowflake,
  Thermometer,
  Wind,
  CloudRain,
  type LucideIcon,
} from 'lucide-react'

import type { PlanResponse, PlanRoute } from '../lib/api'
import { displayedCheckpointRisk, riskColor } from '../lib/mapDisplay'
import { formatLocalDateTime, formatNumber } from '../lib/planForm'
import { checkpointPlaceLabel, upcomingCheckpoint } from '../lib/routeGuidance'
import {
  RiskBadge,
  microLabel,
  weatherValueOrUnavailable,
} from './RouteDetails'

interface RouteWeatherSummaryProps {
  data: PlanResponse
  route: PlanRoute
  timeZone: string
}

const UNAVAILABLE_VALUE = {
  text: 'Unavailable',
  unavailable: true,
} as const

function WeatherMetric({
  label,
  value,
  unavailable,
  Icon,
  helper,
}: {
  label: string
  value: string
  unavailable: boolean
  Icon: LucideIcon
  helper?: string
}) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-surface/60 px-2.5 py-2">
      <dt className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">
        <Icon aria-hidden="true" className="h-3 w-3 shrink-0" />
        {label}
      </dt>
      <dd
        className="mt-1 break-words text-[12px] font-semibold leading-4 tabular-nums"
        style={{ color: unavailable ? riskColor(null) : undefined }}
      >
        {value}
      </dd>
      {helper && (
        <dd className="mt-0.5 text-[9px] leading-3 text-muted">{helper}</dd>
      )}
    </div>
  )
}

export function RouteWeatherSummary({
  data,
  route,
  timeZone,
}: RouteWeatherSummaryProps) {
  const checkpoint = upcomingCheckpoint(route)

  return (
    <section
      aria-labelledby="dashboard-weather-summary-heading"
      data-testid="route-weather-summary"
      data-route-id={route.route_id}
      className="rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-card)]"
    >
      <div className="flex items-start gap-2.5">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-soft text-primary-text">
          <CloudSun aria-hidden="true" className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            Weather summary
          </p>
          <h2
            id="dashboard-weather-summary-heading"
            className="mt-0.5 text-sm font-semibold tracking-[-0.01em] text-foreground"
          >
            Upcoming checkpoint weather
          </h2>
          <p className="mt-0.5 break-words text-[10px] leading-4 text-muted">
            Route {route.route_id}
            {route.label ? ` — ${route.label}` : ''} · Times in {timeZone}
          </p>
        </div>
      </div>

      {!checkpoint ? (
        <p
          role="status"
          className="mt-3 rounded-lg border border-border bg-surface p-3 text-[11px] leading-5 text-muted"
        >
          No checkpoint weather is available for this route. Temperature:
          Unavailable because the planning API does not provide checkpoint
          temperature.
        </p>
      ) : (
        <div className="mt-3 rounded-lg border border-border bg-surface/40 p-3">
          <div className="flex min-w-0 items-start justify-between gap-2">
            <div className="min-w-0">
              <p className={microLabel}>Upcoming checkpoint</p>
              <p className="mt-0.5 break-words text-[13px] font-semibold leading-5 text-foreground">
                {checkpointPlaceLabel(checkpoint, data)}
              </p>
              <p className="mt-0.5 text-[10px] leading-4 text-muted">
                Checkpoint {checkpoint.index}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <span className={microLabel}>Weather risk</span>
              <RiskBadge level={displayedCheckpointRisk(checkpoint)} />
            </div>
          </div>

          <WeatherSummaryMetrics
            checkpoint={checkpoint}
            route={route}
            timeZone={timeZone}
          />
        </div>
      )}
    </section>
  )
}

function WeatherSummaryMetrics({
  checkpoint,
  route,
  timeZone,
}: {
  checkpoint: NonNullable<ReturnType<typeof upcomingCheckpoint>>
  route: PlanRoute
  timeZone: string
}) {
  const weatherAvailable = checkpoint.weather_available
  const wind = weatherAvailable
    ? weatherValueOrUnavailable(checkpoint.weather.wind_speed_mph, 'mph', 1)
    : UNAVAILABLE_VALUE
  const rain = weatherAvailable
    ? weatherValueOrUnavailable(
        checkpoint.weather.rain_inches,
        'in/hr',
        2,
      )
    : UNAVAILABLE_VALUE
  const snow = weatherAvailable
    ? weatherValueOrUnavailable(
        checkpoint.weather.snowfall_inches,
        'in/hr',
        2,
      )
    : UNAVAILABLE_VALUE
  const displayedLevel = displayedCheckpointRisk(checkpoint)
  const hasMissingWeatherValue =
    wind.unavailable || rain.unavailable || snow.unavailable

  return (
    <>
      <dl className="mt-3 grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded-lg border border-border bg-surface/60 px-2.5 py-2">
          <dt className={microLabel}>Checkpoint distance</dt>
          <dd className="mt-1 break-words text-[12px] font-semibold leading-4 tabular-nums text-foreground">
            {formatNumber(checkpoint.distance_miles, 1)} mi from start
          </dd>
        </div>
        <div className="min-w-0 rounded-lg border border-border bg-surface/60 px-2.5 py-2">
          <dt className={microLabel}>Estimated arrival</dt>
          <dd className="mt-1 break-words text-[12px] font-semibold leading-4 tabular-nums text-foreground">
            {formatLocalDateTime(checkpoint.eta_utc, { timeZone })}
          </dd>
        </div>
        <WeatherMetric
          label="Wind speed"
          value={wind.text}
          unavailable={wind.unavailable}
          Icon={Wind}
        />
        <WeatherMetric
          label="Rain rate"
          value={rain.text}
          unavailable={rain.unavailable}
          Icon={CloudRain}
        />
        <WeatherMetric
          label="Snowfall rate"
          value={snow.text}
          unavailable={snow.unavailable}
          Icon={Snowflake}
        />
        <WeatherMetric
          label="Temperature"
          value="Unavailable"
          unavailable
          Icon={Thermometer}
          helper="Not provided by planning API"
        />
        <div className="col-span-2 flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border bg-surface/60 px-2.5 py-2">
          <dt className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">
            Weather availability
          </dt>
          <dd
            className="text-[11px] font-semibold leading-4"
            style={{
              color: weatherAvailable ? undefined : riskColor(null),
            }}
          >
            {weatherAvailable ? 'Available' : 'Unavailable'}
          </dd>
        </div>
      </dl>

      {(!weatherAvailable ||
        hasMissingWeatherValue ||
        displayedLevel === null) && (
        <div
          role="status"
          data-testid="weather-summary-warning"
          className="mt-2.5 flex items-start gap-2 rounded-lg border border-border bg-surface p-2.5"
        >
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-text"
          />
          <p className="min-w-0 break-words text-[10px] leading-4 text-muted">
            {!weatherAvailable
              ? 'Weather data is unavailable for this checkpoint. Missing values are shown as Unavailable and are not treated as zero or Low risk.'
              : hasMissingWeatherValue
                ? 'Some weather values are unavailable for this checkpoint. Missing values are shown as Unavailable and are not treated as zero or Low risk.'
                : 'Risk information is unavailable for this checkpoint and is not treated as Low risk.'}
          </p>
        </div>
      )}

      <p className="mt-2 break-words text-[9px] leading-4 text-muted">
        Summary for Route {route.route_id} · Upcoming checkpoint is the first
        checkpoint after departure.
      </p>
    </>
  )
}
