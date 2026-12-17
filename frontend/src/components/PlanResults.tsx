import { useMemo, useState, type CSSProperties } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CloudRain,
  ListChecks,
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
  'inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-4'

const microLabel =
  'text-[9px] font-semibold uppercase tracking-[0.12em] text-muted'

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
        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
      />
      {label}
    </span>
  )
}

function RecommendationPanel({ data }: { data: PlanResponse }) {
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
      className="wr-status-panel overflow-hidden rounded-xl border shadow-[var(--shadow-card)]"
      style={cssVars({ '--status-color': statusColor })}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
          Recommendation
        </p>
        <span className="wr-status-badge inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-4">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: statusColor }}
          />
          {badgeLabel}
        </span>
      </div>

      <div className="p-4">
        <h2
          id="recommendation-heading"
          className="break-words text-base font-semibold tracking-[-0.01em] text-foreground"
        >
          {recommendationHeading(data)}
        </h2>
        <p className="mt-1.5 break-words text-xs leading-5 text-muted">
          {recommendation.reason}
        </p>

        {recommendedRoute && (
          <dl className="mt-3 grid grid-cols-3 divide-x divide-border overflow-hidden rounded-lg border border-border bg-surface/70">
            <div className="min-w-0 px-3 py-2.5">
              <dt className={microLabel}>Total duration</dt>
              <dd className="mt-1 break-words text-[13px] font-semibold leading-4 tabular-nums text-foreground">
                {formatDuration(recommendedRoute.duration_minutes)}
              </dd>
            </div>
            <div className="min-w-0 px-3 py-2.5">
              <dt className={microLabel}>Total miles</dt>
              <dd className="mt-1 break-words text-[13px] font-semibold leading-4 tabular-nums text-foreground">
                {formatNumber(recommendedRoute.distance_miles, 1)} mi
              </dd>
            </div>
            <div className="min-w-0 px-3 py-2.5">
              <dt className={microLabel}>Worst risk</dt>
              <dd className="mt-1 flex items-center gap-1.5 text-[13px] font-semibold leading-4 text-foreground">
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 shrink-0 rounded-full"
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
      </div>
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
      className={`group block w-full min-w-0 rounded-xl border bg-card p-3.5 text-left shadow-[var(--shadow-card)] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
        selected
          ? 'border-primary bg-soft/40 ring-1 ring-primary/15'
          : isRecommended
            ? 'border-primary/35 hover:border-primary/60 hover:bg-soft/20'
            : 'border-border hover:border-primary/40 hover:bg-surface/60'
      }`}
    >
      <span className="flex min-w-0 items-start gap-2.5">
        <span
          aria-hidden="true"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-xs font-bold"
          style={{
            borderColor: `color-mix(in srgb, ${lineColor} 40%, var(--border))`,
            backgroundColor: `color-mix(in srgb, ${lineColor} 10%, var(--card))`,
            color: lineColor,
          }}
        >
          {route.route_id}
        </span>

        <span className="min-w-0 flex-1">
          <span className="block break-words text-[13px] font-semibold leading-5 text-foreground">
            {route.label || 'Unnamed route'}
          </span>
          <span className="mt-0.5 block text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">
            Route {route.route_id} · {rankLabel}
          </span>
        </span>

        <span className="flex shrink-0 flex-col items-end gap-1">
          {isRecommended && (
            <span className="inline-flex items-center rounded-md border border-primary/30 bg-soft px-1.5 py-0.5 text-[9px] font-semibold leading-4 text-primary-text">
              Recommended
            </span>
          )}
          {selected && (
            <span className="inline-flex items-center rounded-md border border-border bg-card px-1.5 py-0.5 text-[9px] font-semibold leading-4 text-muted">
              On map
            </span>
          )}
        </span>
      </span>

      <span className="mt-3 grid grid-cols-3 divide-x divide-border overflow-hidden rounded-lg border border-border bg-surface/60">
        <span className="block min-w-0 px-2.5 py-2">
          <span className={microLabel}>Duration</span>
          <span className="mt-1 block break-words text-[12px] font-semibold leading-4 tabular-nums text-foreground">
            {formatDuration(route.duration_minutes)}
          </span>
        </span>
        <span className="block min-w-0 px-2.5 py-2">
          <span className={microLabel}>Miles</span>
          <span className="mt-1 block break-words text-[12px] font-semibold leading-4 tabular-nums text-foreground">
            {formatNumber(route.distance_miles, 1)} mi
          </span>
        </span>
        <span className="block min-w-0 px-2.5 py-2">
          <span className={microLabel}>Average risk</span>
          <span
            className="mt-1 block break-words text-[12px] font-semibold leading-4 tabular-nums"
            style={{ color: hasRiskData ? undefined : riskColor(null) }}
          >
            {hasRiskData && metrics.average_risk !== null
              ? metrics.average_risk.toFixed(2)
              : 'Unavailable'}
          </span>
        </span>
      </span>

      <span className="mt-2.5 block">
        <span className="flex items-baseline justify-between gap-2">
          <span className={microLabel}>Risk by mile</span>
          <span className="text-[10px] tabular-nums text-muted">
            {formatNumber(barTotal, 0)} mi
          </span>
        </span>
        <span
          role="img"
          aria-label={barLabel}
          className="mt-1.5 flex h-2 w-full min-w-0 overflow-hidden rounded-full bg-border"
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
          <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] leading-4 text-muted">
            {RISK_LEVELS.map((level) => (
              <span
                key={level}
                className="inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: riskColor(level) }}
                />
                <span>
                  {level}:{' '}
                  <strong className="font-semibold tabular-nums text-foreground">
                    {formatNumber(routeRiskMiles(metrics, level), 0)} mi
                  </strong>
                </span>
              </span>
            ))}
          </span>
        ) : (
          <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] leading-4">
            <span
              className="inline-flex items-center gap-1.5 whitespace-nowrap"
              style={{ color: riskColor(null) }}
            >
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: riskColor(null) }}
              />
              <span>
                Unavailable:{' '}
                <strong className="font-semibold tabular-nums">
                  {formatNumber(unavailableMiles, 0)} mi
                </strong>
              </span>
            </span>
          </span>
        )}
      </span>

      {!hasRiskData && (
        <span className="mt-2 block rounded-lg border border-border bg-surface p-2.5">
          <span
            className="flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-[0.12em]"
            style={{ color: riskColor(null) }}
          >
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: riskColor(null) }}
            />
            Unavailable
          </span>
          <span className="mt-1 block text-[10px] leading-4 text-muted">
            Incomplete route: weather data is unavailable at{' '}
            {metrics.unavailable_checkpoint_count} of{' '}
            {metrics.checkpoint_count} checkpoints. Average risk and risk-level
            miles are unavailable, and this route cannot be recommended.
          </span>
        </span>
      )}

      <span className="mt-2 flex items-center justify-between gap-2 text-[9px] font-medium text-muted">
        <span className="tabular-nums">{rankLabel}</span>
        <span className="inline-flex items-center gap-0.5 text-primary-text opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
          Select on map
          <ChevronRight aria-hidden="true" className="h-3 w-3" />
        </span>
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
      className="overflow-hidden rounded-xl border border-border bg-card shadow-[var(--shadow-card)]"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
        className="flex min-h-12 w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-surface/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-soft text-primary-text">
            <ListChecks aria-hidden="true" className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              Checkpoint timeline
            </span>
            <span
              id="checkpoint-timeline-heading"
              className="mt-0.5 block break-words text-[13px] font-semibold leading-5 text-foreground"
            >
              {route
                ? `Route ${route.route_id}${route.label ? ` — ${route.label}` : ''} (${route.checkpoints.length} checkpoints)`
                : 'Select a route to see its checkpoint timeline.'}
            </span>
          </span>
        </span>
        <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-border bg-field px-2 text-[11px] font-semibold text-foreground">
          {open ? 'Hide' : 'Show'}
          {open ? (
            <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
          )}
        </span>
      </button>

      {open && (
        <div
          id={panelId}
          className="min-w-0 border-t border-border p-4 animate-fade-in"
        >
          {!route ? (
            <p className="text-[11px] leading-5 text-muted">
              Select a route to see its checkpoint timeline.
            </p>
          ) : (
            <>
              <SelectedRouteWeatherHighlights
                route={route}
                timeZone={timeZone}
              />
              <p className="mt-4 text-[10px] leading-4 text-muted">
                Times shown in your local timezone ({timeZone}). Select any
                checkpoint marker on the map for details as well.
              </p>
              <ol
                aria-label="Checkpoint timeline"
                className="mt-2 divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface/50"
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
    <div className="space-y-3">
      <RecommendationPanel data={data} />

      {warnings.length > 0 && (
        <section
          aria-labelledby="warnings-heading"
          className="rounded-xl border border-warning/30 bg-warning/[0.06] p-3.5"
        >
          <div className="flex items-start gap-2.5">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-warning/10 text-warning-text">
              <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <h2
                id="warnings-heading"
                className="text-[10px] font-semibold uppercase tracking-[0.14em] text-warning-text"
              >
                Route notes
              </h2>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[10px] leading-4 text-warning-text/90">
                {warnings.map((warning, index) => (
                  <li key={`${index}-${warning}`} className="break-words">
                    {warning}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      <section aria-labelledby="routes-heading" className="space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              Route options
            </p>
            <h2
              id="routes-heading"
              className="mt-0.5 text-sm font-semibold tracking-[-0.01em] text-foreground"
            >
              Compare routes
            </h2>
          </div>
          <p className="text-[10px] text-muted">Times in {timeZone}</p>
        </div>

        {data.routes.length === 0 ? (
          <p
            role="status"
            className="rounded-xl border border-border bg-card p-4 text-[11px] leading-5 text-muted"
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
