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
  'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold'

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

function worstRiskForRoute(route: PlanRoute): RiskLevel | null {
  if (!route.metrics.complete || route.metrics.average_risk === null) return null
  for (const level of [...RISK_LEVELS].reverse()) {
    if (routeRiskMiles(route.metrics, level) > 0) return level
  }
  return null
}

function weatherValueOrUnavailable(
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

function RiskBadge({ level }: { level: RiskLevel | null }) {
  const label = riskLabel(level)
  const color = riskColor(level)
  return (
    <span
      className={`${badgeBase} wr-risk-badge shrink-0`}
      style={cssVars({ '--risk-color': color })}
    >
      <span
        aria-hidden="true"
        className="inline-block h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
      />
      {label}
    </span>
  )
}

function RecommendationPanel({
  data,
}: {
  data: PlanResponse
}) {
  const recommendation = data.recommendation
  const isRecommendedRoute = recommendation.action === 'recommend_route'
  const isDelay = recommendation.action === 'delay_departure'
  const statusColor = isRecommendedRoute
    ? 'var(--primary)'
    : isDelay
      ? 'var(--warning)'
      : 'var(--danger)'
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
  const worstRisk = recommendedRoute ? worstRiskForRoute(recommendedRoute) : null

  return (
    <section
      aria-labelledby="recommendation-heading"
      className="wr-status-panel rounded-lg border p-4"
      style={cssVars({ '--status-color': statusColor })}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">
          Recommendation
        </p>
        <span className="wr-status-badge inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold">
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: statusColor }}
          />
          {badgeLabel}
        </span>
      </div>
      <h2
        id="recommendation-heading"
        className="mt-2 break-words text-base font-semibold tracking-tight text-foreground sm:text-lg"
      >
        {recommendationHeading(data)}
      </h2>
      <p className="mt-1.5 break-words text-sm leading-6 text-muted">
        {recommendation.reason}
      </p>
      {recommendedRoute && (
        <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3 text-xs sm:grid-cols-3">
          <div className="min-w-0">
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted">
              Total duration
            </dt>
            <dd className="mt-0.5 break-words font-semibold text-foreground">
              {formatDuration(recommendedRoute.duration_minutes)}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted">
              Total miles
            </dt>
            <dd className="mt-0.5 break-words font-semibold text-foreground">
              {formatNumber(recommendedRoute.distance_miles, 1)} mi
            </dd>
          </div>
          <div className="col-span-2 min-w-0 sm:col-span-1">
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted">
              Worst risk
            </dt>
            <dd className="mt-0.5 flex items-center gap-1.5 font-semibold text-foreground">
              <span
                aria-hidden="true"
                className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: riskColor(worstRisk) }}
              />
              <span
                className="break-words"
                style={worstRisk ? undefined : { color: riskColor(null) }}
              >
                {riskLabel(worstRisk)}
              </span>
            </dd>
          </div>
        </dl>
      )}
    </section>
  )
}

function RouteCard({
  route,
  index,
  data,
  selected,
  onSelect,
}: {
  route: PlanRoute
  index: number
  data: PlanResponse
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

  const hasRiskData =
    metrics.complete &&
    metrics.average_risk !== null &&
    RISK_LEVELS.some((level) => routeRiskMiles(metrics, level) > 0)
  const unavailableMiles = Math.max(
    0,
    metrics.owned_miles_total > 0
      ? metrics.owned_miles_total
      : route.distance_miles,
  )
  const barSegments = hasRiskData
    ? RISK_LEVELS.map((level) => ({
        key: level,
        miles: Math.max(0, routeRiskMiles(metrics, level)),
        color: riskColor(level),
      })).filter((segment) => segment.miles > 0)
    : [
        {
          key: 'Unavailable',
          miles: unavailableMiles > 0 ? unavailableMiles : 1,
          color: riskColor(null),
        },
      ]
  const barTotal = barSegments.reduce(
    (total, segment) => total + segment.miles,
    0,
  )
  const barLabel = hasRiskData
    ? `Risk miles: ${RISK_LEVELS.map(
        (level) =>
          `${level} ${formatNumber(routeRiskMiles(metrics, level), 0)} miles`,
      ).join(', ')}`
    : `Unavailable: ${formatNumber(unavailableMiles, 0)} miles`

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(route.route_id)}
      className={`block w-full min-w-0 rounded-lg border bg-card p-3.5 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 ${
        selected
          ? 'border-primary bg-soft/35'
          : isRecommended
            ? 'border-primary/45 hover:border-primary/75 hover:bg-soft/20'
            : 'border-border hover:border-primary/50 hover:bg-soft/20'
      }`}
    >
      <span className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-4 shrink-0 rounded-full"
              style={{ backgroundColor: lineColor }}
            />
            Route {route.route_id}
          </span>
          <span className="mt-0.5 block break-words text-sm font-semibold text-foreground">
            {route.label || 'Unnamed route'}
          </span>
        </span>
        <span className="flex shrink-0 flex-wrap gap-1">
          {isRecommended && (
            <span className="inline-flex items-center rounded-md border border-primary/35 bg-soft px-2 py-0.5 text-[11px] font-semibold text-primary-text">
              Recommended
            </span>
          )}
          {selected && (
            <span className="inline-flex items-center rounded-md border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground">
              Selected on map
            </span>
          )}
        </span>
      </span>

      <span className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <span className="block min-w-0">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted">
            Duration
          </span>
          <span className="mt-0.5 block break-words font-medium text-foreground">
            {formatDuration(route.duration_minutes)}
          </span>
        </span>
        <span className="block min-w-0">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted">
            Miles
          </span>
          <span className="mt-0.5 block break-words font-medium text-foreground">
            {formatNumber(route.distance_miles, 1)} mi
          </span>
        </span>
        <span className="block min-w-0">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted">
            Average risk
          </span>
          <span
            className="mt-0.5 block break-words font-medium"
            style={{ color: hasRiskData ? undefined : riskColor(null) }}
          >
            {hasRiskData && metrics.average_risk !== null
              ? metrics.average_risk.toFixed(2)
              : 'Unavailable'}
          </span>
        </span>
      </span>

      <span className="mt-3 block rounded-lg border border-border bg-surface p-2.5">
        <span
          role="img"
          aria-label={barLabel}
          className="flex h-2.5 w-full min-w-0 overflow-hidden rounded-full bg-border"
        >
          {barSegments.map((segment) => (
            <span
              key={segment.key}
              aria-hidden="true"
              className="block h-full"
              style={{
                width: `${(segment.miles / barTotal) * 100}%`,
                backgroundColor: segment.color,
              }}
            />
          ))}
        </span>

        {hasRiskData ? (
          <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] leading-4 text-muted">
            {RISK_LEVELS.map((level) => (
              <span
                key={level}
                className="inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: riskColor(level) }}
                />
                <span>
                  {level}:{' '}
                  <strong className="font-semibold text-foreground">
                    {formatNumber(routeRiskMiles(metrics, level), 0)} mi
                  </strong>
                </span>
              </span>
            ))}
          </span>
        ) : (
          <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] leading-4">
            <span
              className="inline-flex items-center gap-1.5 whitespace-nowrap"
              style={{ color: riskColor(null) }}
            >
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: riskColor(null) }}
              />
              <span>
                Unavailable:{' '}
                <strong className="font-semibold">
                  {formatNumber(unavailableMiles, 0)} mi
                </strong>
              </span>
            </span>
          </span>
        )}
      </span>

      {!hasRiskData && (
        <span className="mt-2 block rounded-lg border border-border bg-surface p-2.5 text-xs leading-5 text-muted">
          <span
            className="block font-semibold"
            style={{ color: riskColor(null) }}
          >
            Unavailable
          </span>
          <span className="mt-0.5 block">
            Incomplete route: weather data is unavailable at{' '}
            {metrics.unavailable_checkpoint_count} of{' '}
            {metrics.checkpoint_count} checkpoints. Average risk and risk-level
            miles are unavailable, and this route cannot be recommended.
          </span>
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
    <li className="min-w-0 p-3">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 break-words text-sm font-medium text-foreground">
          {placeLabel}
        </p>
        <RiskBadge level={displayedLevel} />
      </div>

      <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-xs min-[420px]:grid-cols-3 xl:grid-cols-5">
        <div className="min-w-0">
          <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted">
            Arrival
          </dt>
          <dd className="mt-0.5 break-words text-foreground">
            {formatLocalDateTime(checkpoint.eta_utc, { timeZone })}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted">
            Mile marker
          </dt>
          <dd className="mt-0.5 break-words text-foreground">
            {formatNumber(checkpoint.distance_miles, 1)} mi
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted">
            Wind
          </dt>
          <dd className="mt-0.5 break-words" style={valueColor(wind.unavailable)}>
            {wind.text}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted">
            Rain
          </dt>
          <dd className="mt-0.5 break-words" style={valueColor(rain.unavailable)}>
            {rain.text}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[10px] font-semibold uppercase tracking-wider text-muted">
            Snow
          </dt>
          <dd className="mt-0.5 break-words" style={valueColor(snow.unavailable)}>
            {snow.text}
          </dd>
        </div>
      </dl>

      <p className="mt-2 break-words text-xs leading-5 text-muted">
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
    <div className="min-w-0 rounded-lg border border-border bg-surface p-2.5">
      <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
        <Icon aria-hidden="true" className="h-3.5 w-3.5 text-primary-text" />
        {label}
      </p>
      <p
        className="mt-1 break-words text-sm font-semibold"
        style={{ color: available ? undefined : riskColor(null) }}
      >
        {available
          ? formatWeatherValue(extreme.value, unit, maximumFractionDigits)
          : 'Unavailable'}
      </p>
      {available ? (
        <p className="mt-0.5 break-words text-[11px] leading-4 text-muted">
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
    <section aria-labelledby="weather-highlights-heading" className="min-w-0">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted">
        Route weather highs
      </p>
      <h3
        id="weather-highlights-heading"
        className="mt-0.5 break-words text-sm font-semibold text-foreground"
      >
        Route {route.route_id}
        {route.label ? ` — ${route.label}` : ''}
      </h3>
      <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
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
      className="rounded-lg border border-border bg-card"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg p-4 text-left transition hover:bg-soft/35 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
      >
        <span className="min-w-0">
          <span className="block text-xs font-semibold uppercase tracking-wider text-muted">
            Checkpoint timeline
          </span>
          <span
            id="checkpoint-timeline-heading"
            className="mt-0.5 block break-words text-sm font-semibold text-foreground"
          >
            {route
              ? `Route ${route.route_id}${route.label ? ` — ${route.label}` : ''} (${route.checkpoints.length} checkpoints)`
              : 'Select a route to see its checkpoint timeline.'}
          </span>
        </span>
        <span className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-md border border-border bg-field px-2.5 text-xs font-semibold text-foreground">
          {open ? 'Hide' : 'Show'}
          {open ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </span>
      </button>

      {open && (
        <div id={panelId} className="min-w-0 border-t border-border p-4">
          {!route ? (
            <p className="text-xs leading-5 text-muted">
              Select a route to see its checkpoint timeline.
            </p>
          ) : (
            <>
              <SelectedRouteWeatherHighlights
                route={route}
                timeZone={timeZone}
              />
              <p className="mt-4 text-xs leading-5 text-muted">
                Times shown in your local timezone ({timeZone}). Select any
                checkpoint marker on the map for details as well.
              </p>
              <ol
                aria-label="Checkpoint timeline"
                className="mt-2.5 divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface"
              >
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
      <RecommendationPanel data={data} />

      {warnings.length > 0 && (
        <section
          aria-labelledby="warnings-heading"
          className="rounded-lg border border-warning/30 bg-warning/10 p-3.5"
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
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">
              Route options
            </p>
            <h2
              id="routes-heading"
              className="mt-0.5 text-base font-semibold text-foreground"
            >
              Compare routes
            </h2>
          </div>
          <p className="text-[11px] text-muted">Times in {timeZone}</p>
        </div>

        {data.routes.length === 0 ? (
          <p
            role="status"
            className="rounded-lg border border-border bg-card p-4 text-xs leading-5 text-muted"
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
                selected={route.route_id === selectedRouteId}
                onSelect={onSelectRoute}
              />
            ))}
          </div>
        )}
      </section>

      <CollapsibleCheckpointTimeline
        route={selectedRoute}
        data={data}
        timeZone={timeZone}
      />
    </div>
  )
}
