import { useMemo, useState, type CSSProperties } from 'react'
import {
  ChevronDown,
  ChevronUp,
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
  RouteMetrics,
} from '../lib/api'
import {
  displayedCheckpointRisk,
  formatDuration,
  formatWeatherValue,
  RISK_LEVELS,
  riskColor,
  routeLineColor,
  routeRiskMiles,
  routeWeatherExtremes,
  type RouteWeatherExtreme,
} from '../lib/mapDisplay'
import {
  formatLocalDateTime,
  formatNumber,
  riskLabel,
} from '../lib/planForm'
import { plainLanguageWarnings } from '../lib/warnings'

interface PlanResultsProps {
  data: PlanResponse
  selectedRouteId: string | null
  onSelectRoute: (routeId: string) => void
  timeZone: string
}

const badgeBase =
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold'

const STATUS_COLORS = {
  success: '#22c55e',
  warning: '#eab308',
  danger: '#ef4444',
} as const

function cssVars(vars: Record<string, string>): CSSProperties {
  return vars as CSSProperties
}

function recommendationHeading(data: PlanResponse): string {
  const recommendation = data.recommendation
  if (recommendation.action === 'recommend_route') {
    const route = data.routes.find(
      (item) => item.route_id === recommendation.recommended_route_id,
    )
    const id = recommendation.recommended_route_id
    return route?.label ? `Route ${id} — ${route.label}` : `Route ${id}`
  }
  if (recommendation.action === 'delay_departure') {
    return 'Delay departure recommended'
  }
  if (recommendation.action === 'no_complete_route') {
    return 'No complete route available'
  }
  return 'Recommendation'
}

function RecommendationPanel({
  data,
  timeZone,
}: {
  data: PlanResponse
  timeZone: string
}) {
  const recommendation = data.recommendation
  const isRecommendedRoute = recommendation.action === 'recommend_route'
  const isDelay = recommendation.action === 'delay_departure'
  const statusColor = isRecommendedRoute
    ? STATUS_COLORS.success
    : isDelay
      ? STATUS_COLORS.warning
      : STATUS_COLORS.danger
  const badgeLabel = isRecommendedRoute
    ? 'Recommended route'
    : isDelay
      ? 'Delay departure'
      : recommendation.action === 'no_complete_route'
        ? 'No complete route'
        : 'Recommendation'
  const recommendedRoute = isRecommendedRoute
    ? data.routes.find(
        (route) => route.route_id === recommendation.recommended_route_id,
      )
    : undefined

  return (
    <section
      aria-labelledby="recommendation-heading"
      className="wr-status-panel rounded-2xl border p-4 shadow-[var(--shadow-card)]"
      style={cssVars({ '--status-color': statusColor })}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted">
          Recommendation
        </p>
        <span
          className={`wr-status-badge inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold`}
        >
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: statusColor }}
          />
          {badgeLabel}
        </span>
      </div>
      <h2
        id="recommendation-heading"
        className="mt-2 break-words text-lg font-bold tracking-tight text-foreground sm:text-xl"
      >
        {recommendationHeading(data)}
      </h2>
      <p className="mt-2 break-words text-xs leading-5 text-foreground/85 sm:text-sm">
        {recommendation.reason}
      </p>
      {recommendedRoute && (
        <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3 text-xs sm:grid-cols-3">
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted">
              Travel time
            </dt>
            <dd className="mt-0.5 font-semibold text-foreground">
              {formatDuration(recommendedRoute.duration_minutes)}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted">
              Distance
            </dt>
            <dd className="mt-0.5 font-semibold text-foreground">
              {formatNumber(recommendedRoute.distance_miles, 1)} mi
            </dd>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted">
              Arrival
            </dt>
            <dd className="mt-0.5 break-words font-semibold text-foreground">
              {formatLocalDateTime(recommendedRoute.last_eta_utc, { timeZone })}
            </dd>
          </div>
        </dl>
      )}
    </section>
  )
}

function riskMilesForLevel(
  metrics: RouteMetrics,
  level: RiskLevel,
): number {
  return routeRiskMiles(metrics, level)
}

function RouteCard({
  route,
  index,
  data,
  timeZone,
  selected,
  onSelect,
}: {
  route: PlanRoute
  index: number
  data: PlanResponse
  timeZone: string
  selected: boolean
  onSelect: (routeId: string) => void
}) {
  const rankIndex = data.ranking.indexOf(route.route_id)
  const isRecommended = data.recommended_route_id === route.route_id
  const metrics = route.metrics
  const rankLabel =
    rankIndex >= 0
      ? `Ranked #${rankIndex + 1}`
      : route.complete
        ? 'Not ranked'
        : 'Incomplete — cannot be ranked'
  const lineColor = routeLineColor(index, isRecommended)

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(route.route_id)}
      className={`block w-full min-w-0 rounded-2xl border bg-card p-3.5 text-left shadow-[var(--shadow-card)] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
        selected
          ? 'border-primary ring-2 ring-primary/25'
          : isRecommended
            ? 'border-success/50 hover:border-success/70'
            : 'border-border hover:border-primary/50'
      }`}
    >
      <span className="flex flex-wrap items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-primary-text">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-4 shrink-0 rounded-full"
              style={{ backgroundColor: lineColor }}
            />
            Route {route.route_id}
          </span>
          <span className="mt-0.5 block break-words text-base font-bold text-foreground">
            {route.label || 'Unnamed route'}
          </span>
        </span>
        <span className="flex shrink-0 flex-wrap gap-1">
          {isRecommended && (
            <span className="inline-flex items-center rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success-text">
              Recommended
            </span>
          )}
          {selected && (
            <span className="inline-flex items-center rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary-text">
              Selected on map
            </span>
          )}
        </span>
      </span>

      <span className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <span className="block min-w-0">
          <span className="block text-[10px] uppercase tracking-wider text-muted">
            Time
          </span>
          <span className="mt-0.5 block font-medium text-foreground">
            {formatDuration(route.duration_minutes)}
          </span>
        </span>
        <span className="block min-w-0">
          <span className="block text-[10px] uppercase tracking-wider text-muted">
            Miles
          </span>
          <span className="mt-0.5 block font-medium text-foreground">
            {formatNumber(route.distance_miles, 1)} mi
          </span>
        </span>
        <span className="block min-w-0">
          <span className="block text-[10px] uppercase tracking-wider text-muted">
            ETA
          </span>
          <span className="mt-0.5 block break-words font-medium leading-4 text-foreground">
            {formatLocalDateTime(route.last_eta_utc, { timeZone })}
          </span>
        </span>
      </span>

      {metrics.complete ? (
        <span className="mt-3 block rounded-xl border border-border bg-surface p-2.5 text-xs leading-5 text-muted">
          <span className="block">
            Average risk:{' '}
            <strong className="text-foreground">
              {metrics.average_risk === null
                ? 'Unavailable'
                : metrics.average_risk.toFixed(2)}
            </strong>
          </span>
          <span className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-1 text-[11px]">
            {RISK_LEVELS.map((level) => (
              <span
                key={level}
                className="inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: riskColor(level) }}
                />
                {level}:{' '}
                <strong className="text-foreground">
                  {formatNumber(riskMilesForLevel(metrics, level), 0)} mi
                </strong>
              </span>
            ))}
          </span>
        </span>
      ) : (
        <span className="mt-3 block rounded-xl border border-warning/30 bg-warning/10 p-2.5 text-xs leading-5 text-warning-text">
          Incomplete route: weather data is unavailable at{' '}
          {metrics.unavailable_checkpoint_count} of {metrics.checkpoint_count}{' '}
          checkpoints. Average risk and risk-level miles are unavailable, and
          this route cannot be recommended.
        </span>
      )}

      <span className="mt-2 block text-[11px] leading-4 text-muted">
        {rankLabel} · Click to select on map
      </span>
    </button>
  )
}

function CheckpointRow({
  checkpoint,
  data,
  timeZone,
}: {
  checkpoint: PlanCheckpoint
  data: PlanResponse
  timeZone: string
}) {
  const displayedLevel = displayedCheckpointRisk(checkpoint)
  const level = riskLabel(displayedLevel)
  const placeLabel = checkpoint.is_start
    ? `Start — ${data.origin.label}`
    : checkpoint.is_destination
      ? `Destination — ${data.destination.label}`
      : `Checkpoint ${checkpoint.index}`

  return (
    <li className="min-w-0 rounded-xl border border-border bg-surface p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words text-sm font-medium text-foreground">
            {placeLabel}
          </p>
          <p className="mt-0.5 text-[11px] leading-4 text-muted">
            {formatNumber(checkpoint.distance_miles, 1)} mi from start
          </p>
        </div>
        <p className="text-xs font-medium text-foreground">
          {formatLocalDateTime(checkpoint.eta_utc, { timeZone })}
        </p>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted">
        <span
          className={`${badgeBase} wr-risk-badge`}
          style={cssVars({ '--risk-color': riskColor(displayedLevel) })}
        >
          <span
            aria-hidden="true"
            className="inline-block h-2 w-2 rounded-full"
            style={{
              backgroundColor: riskColor(displayedLevel),
            }}
          />
          {level}
        </span>
        <span>
          Wind: {formatWeatherValue(checkpoint.weather.wind_speed_mph, 'mph', 1)}
        </span>
        <span>
          Rain: {formatWeatherValue(checkpoint.weather.rain_inches, 'in')}
        </span>
        <span>
          Snow: {formatWeatherValue(checkpoint.weather.snowfall_inches, 'in')}
        </span>
      </div>

      <p className="mt-2 break-words text-xs leading-5 text-foreground/80">
        {checkpoint.risk_reason || 'No risk summary was returned for this checkpoint.'}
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
    <div className="rounded-xl border border-border bg-surface p-2.5">
      <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
        <Icon aria-hidden="true" className="h-3.5 w-3.5 text-primary-text" />
        {label}
      </p>
      <p className="mt-1 text-sm font-bold text-foreground">
        {available
          ? formatWeatherValue(extreme.value, unit, maximumFractionDigits)
          : 'Unavailable'}
      </p>
      {available ? (
        <p className="mt-0.5 text-[11px] leading-4 text-muted">
          Mile {formatNumber(extreme.distanceMiles ?? 0, 1)} ·{' '}
          {extreme.etaUtc
            ? formatLocalDateTime(extreme.etaUtc, { timeZone })
            : 'ETA unavailable'}
        </p>
      ) : (
        <p className="mt-0.5 text-[11px] leading-4 text-muted">
          No weather reading available
        </p>
      )}
    </div>
  )
}

function SelectedRouteWeatherHighlights({
  route,
  timeZone,
}: {
  route: PlanRoute
  timeZone: string
}) {
  const extremes = useMemo(() => routeWeatherExtremes(route), [route])

  return (
    <section
      aria-labelledby="weather-highlights-heading"
      className="rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)]"
    >
      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary-text">
        Route weather highs
      </p>
      <h2
        id="weather-highlights-heading"
        className="mt-0.5 break-words text-sm font-bold text-foreground"
      >
        Route {route.route_id}
        {route.label ? ` — ${route.label}` : ''}
      </h2>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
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

function CollapsibleCheckpointTimeline({
  route,
  data,
  timeZone,
}: {
  route: PlanRoute | null
  data: PlanResponse
  timeZone: string
}) {
  const [open, setOpen] = useState(false)
  const panelId = 'checkpoint-timeline-panel'

  return (
    <section
      aria-labelledby="checkpoint-timeline-heading"
      className="rounded-2xl border border-border bg-card shadow-[var(--shadow-card)]"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center justify-between gap-3 rounded-2xl p-4 text-left transition hover:bg-soft/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
      >
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary-text">
            Checkpoint timeline
          </p>
          <h2
            id="checkpoint-timeline-heading"
            className="mt-0.5 break-words text-sm font-bold text-foreground"
          >
            {route
              ? `Route ${route.route_id}${route.label ? ` — ${route.label}` : ''} (${route.checkpoints.length} stops)`
              : 'Select a route to see its checkpoint timeline.'}
          </h2>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-field px-2.5 py-1 text-xs font-semibold text-foreground">
          {open ? 'Hide' : 'Show'}
          {open ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </span>
      </button>

      {open && (
        <div id={panelId} className="border-t border-border p-4 pt-3">
          {!route ? (
            <p className="text-xs leading-5 text-muted">
              Select a route to see its checkpoint timeline.
            </p>
          ) : (
            <>
              <p className="text-xs leading-5 text-muted">
                Times shown in your local timezone ({timeZone}). Select any
                checkpoint marker on the map for details as well.
              </p>
              <ol className="mt-3 space-y-2">
                {route.checkpoints.map((checkpoint) => (
                  <CheckpointRow
                    key={checkpoint.index}
                    checkpoint={checkpoint}
                    data={data}
                    timeZone={timeZone}
                  />
                ))}
              </ol>
            </>
          )}
        </div>
      )}
    </section>
  )
}

export function PlanResults({
  data,
  selectedRouteId,
  onSelectRoute,
  timeZone,
}: PlanResultsProps) {
  const selectedRoute =
    data.routes.find((route) => route.route_id === selectedRouteId) ??
    data.routes[0] ??
    null
  const warnings = useMemo(
    () => plainLanguageWarnings(data.warnings),
    [data.warnings],
  )

  return (
    <div className="space-y-4">
      <RecommendationPanel data={data} timeZone={timeZone} />

      {warnings.length > 0 && (
        <section
          aria-labelledby="warnings-heading"
          className="rounded-xl border border-warning/30 bg-warning/10 p-3.5"
        >
          <h2
            id="warnings-heading"
            className="text-xs font-semibold uppercase tracking-wider text-warning-text"
          >
            Route notes
          </h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-5 text-warning-text/90">
            {warnings.map((warning, index) => (
              <li key={`${index}-${warning}`} className="break-words">
                {warning}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="routes-heading" className="space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary-text">
              Route options
            </p>
            <h2
              id="routes-heading"
              className="mt-0.5 text-base font-bold text-foreground"
            >
              Compare routes
            </h2>
          </div>
          <p className="text-[11px] text-muted">
            Times in {timeZone}
          </p>
        </div>

        {data.routes.length === 0 ? (
          <p
            role="status"
            className="rounded-2xl border border-border bg-card p-4 text-xs leading-5 text-muted"
          >
            No route options were returned for this trip.
          </p>
        ) : (
          <div className="space-y-2.5">
            {data.routes.map((route, index) => (
              <RouteCard
                key={route.route_id}
                route={route}
                index={index}
                data={data}
                timeZone={timeZone}
                selected={route.route_id === selectedRouteId}
                onSelect={onSelectRoute}
              />
            ))}
          </div>
        )}
      </section>

      {selectedRoute && (
        <SelectedRouteWeatherHighlights
          route={selectedRoute}
          timeZone={timeZone}
        />
      )}

      <CollapsibleCheckpointTimeline
        route={selectedRoute}
        data={data}
        timeZone={timeZone}
      />
    </div>
  )
}
