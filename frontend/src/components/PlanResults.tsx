import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'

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

type BadgeLevel = RiskLevel | 'Unavailable'

const riskBadgeStyles: Record<BadgeLevel, string> = {
  Low: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200',
  Moderate: 'border-amber-500/30 bg-amber-500/10 text-amber-200',
  High: 'border-orange-500/30 bg-orange-500/10 text-orange-200',
  Severe: 'border-rose-500/30 bg-rose-500/10 text-rose-200',
  'No Travel': 'border-rose-500/60 bg-rose-500/20 text-rose-100',
  Unavailable: 'border-slate-600 bg-slate-800 text-slate-300',
}

const badgeBase =
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold'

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
  const panelStyles = isRecommendedRoute
    ? 'border-emerald-500/40 bg-gradient-to-br from-emerald-500/15 via-slate-900 to-slate-900'
    : isDelay
      ? 'border-amber-500/40 bg-gradient-to-br from-amber-500/15 via-slate-900 to-slate-900'
      : 'border-rose-500/40 bg-gradient-to-br from-rose-500/15 via-slate-900 to-slate-900'
  const badgeLabel = isRecommendedRoute
    ? 'Recommended route'
    : isDelay
      ? 'Delay departure'
      : recommendation.action === 'no_complete_route'
        ? 'No complete route'
        : 'Recommendation'
  const badgeStyles = isRecommendedRoute
    ? 'border-emerald-400/50 bg-emerald-400/15 text-emerald-100'
    : isDelay
      ? 'border-amber-400/50 bg-amber-400/15 text-amber-100'
      : 'border-rose-400/50 bg-rose-400/15 text-rose-100'
  const dotStyles = isRecommendedRoute
    ? 'bg-emerald-300'
    : isDelay
      ? 'bg-amber-300'
      : 'bg-rose-300'
  const recommendedRoute = isRecommendedRoute
    ? data.routes.find(
        (route) => route.route_id === recommendation.recommended_route_id,
      )
    : undefined

  return (
    <section
      aria-labelledby="recommendation-heading"
      className={`rounded-2xl border p-4 shadow-lg ${panelStyles}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-300">
          Recommendation
        </p>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badgeStyles}`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${dotStyles}`}
          />
          {badgeLabel}
        </span>
      </div>
      <h2
        id="recommendation-heading"
        className="mt-2 break-words text-lg font-bold tracking-tight text-slate-50 sm:text-xl"
      >
        {recommendationHeading(data)}
      </h2>
      <p className="mt-2 break-words text-xs leading-5 text-slate-100/90 sm:text-sm">
        {recommendation.reason}
      </p>
      {recommendedRoute && (
        <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-white/10 pt-3 text-xs sm:grid-cols-3">
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Travel time
            </dt>
            <dd className="mt-0.5 font-semibold text-slate-50">
              {formatDuration(recommendedRoute.duration_minutes)}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Distance
            </dt>
            <dd className="mt-0.5 font-semibold text-slate-50">
              {formatNumber(recommendedRoute.distance_miles, 1)} mi
            </dd>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Arrival
            </dt>
            <dd className="mt-0.5 break-words font-semibold text-slate-50">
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
      className={`block w-full min-w-0 rounded-2xl border bg-slate-900/80 p-3.5 text-left shadow-lg transition focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 ${
        selected
          ? 'border-sky-400 ring-2 ring-sky-400/25'
          : isRecommended
            ? 'border-emerald-500/50 hover:border-emerald-400/70'
            : 'border-slate-800 hover:border-slate-600'
      }`}
    >
      <span className="flex flex-wrap items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-sky-400">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-4 shrink-0 rounded-full"
              style={{ backgroundColor: lineColor }}
            />
            Route {route.route_id}
          </span>
          <span className="mt-0.5 block break-words text-base font-bold text-slate-50">
            {route.label || 'Unnamed route'}
          </span>
        </span>
        <span className="flex shrink-0 flex-wrap gap-1">
          {isRecommended && (
            <span className="inline-flex items-center rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-200">
              Recommended
            </span>
          )}
          {selected && (
            <span className="inline-flex items-center rounded-full border border-sky-400/40 bg-sky-400/10 px-2 py-0.5 text-[11px] font-semibold text-sky-200">
              Selected on map
            </span>
          )}
        </span>
      </span>

      <span className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <span className="block min-w-0">
          <span className="block text-[10px] uppercase tracking-wider text-slate-500">
            Time
          </span>
          <span className="mt-0.5 block font-medium text-slate-200">
            {formatDuration(route.duration_minutes)}
          </span>
        </span>
        <span className="block min-w-0">
          <span className="block text-[10px] uppercase tracking-wider text-slate-500">
            Miles
          </span>
          <span className="mt-0.5 block font-medium text-slate-200">
            {formatNumber(route.distance_miles, 1)} mi
          </span>
        </span>
        <span className="block min-w-0">
          <span className="block text-[10px] uppercase tracking-wider text-slate-500">
            ETA
          </span>
          <span className="mt-0.5 block break-words font-medium leading-4 text-slate-200">
            {formatLocalDateTime(route.last_eta_utc, { timeZone })}
          </span>
        </span>
      </span>

      {metrics.complete ? (
        <span className="mt-3 block rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 text-xs leading-5 text-slate-300">
          <span className="block">
            Average risk:{' '}
            <strong className="text-slate-100">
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
                <strong className="text-slate-100">
                  {formatNumber(riskMilesForLevel(metrics, level), 0)} mi
                </strong>
              </span>
            ))}
          </span>
        </span>
      ) : (
        <span className="mt-3 block rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs leading-5 text-amber-100">
          Incomplete route: weather data is unavailable at{' '}
          {metrics.unavailable_checkpoint_count} of {metrics.checkpoint_count}{' '}
          checkpoints. Average risk and risk-level miles are unavailable, and
          this route cannot be recommended.
        </span>
      )}

      <span className="mt-2 block text-[11px] leading-4 text-slate-500">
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
    <li className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words text-sm font-medium text-slate-100">
            {placeLabel}
          </p>
          <p className="mt-0.5 text-[11px] leading-4 text-slate-400">
            {formatNumber(checkpoint.distance_miles, 1)} mi from start
          </p>
        </div>
        <p className="text-xs font-medium text-slate-200">
          {formatLocalDateTime(checkpoint.eta_utc, { timeZone })}
        </p>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-400">
        <span className={`${badgeBase} ${riskBadgeStyles[level]}`}>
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

      <p className="mt-2 break-words text-xs leading-5 text-slate-300">
        {checkpoint.risk_reason || 'No risk summary was returned for this checkpoint.'}
      </p>
    </li>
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
      className="rounded-2xl border border-slate-800 bg-slate-900/80 shadow-lg"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center justify-between gap-3 rounded-2xl p-4 text-left transition hover:bg-slate-800/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
      >
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-sky-400">
            Checkpoint timeline
          </p>
          <h2
            id="checkpoint-timeline-heading"
            className="mt-0.5 break-words text-sm font-bold text-slate-50"
          >
            {route
              ? `Route ${route.route_id}${route.label ? ` — ${route.label}` : ''} (${route.checkpoints.length} stops)`
              : 'Select a route to see its checkpoint timeline.'}
          </h2>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-semibold text-slate-200">
          {open ? 'Hide' : 'Show'}
          {open ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </span>
      </button>

      {open && (
        <div id={panelId} className="border-t border-slate-800 p-4 pt-3">
          {!route ? (
            <p className="text-xs leading-5 text-slate-400">
              Select a route to see its checkpoint timeline.
            </p>
          ) : (
            <>
              <p className="text-xs leading-5 text-slate-400">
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
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5"
        >
          <h2
            id="warnings-heading"
            className="text-xs font-semibold uppercase tracking-wider text-amber-100"
          >
            Route notes
          </h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-5 text-amber-100/90">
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
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-sky-400">
              Route options
            </p>
            <h2
              id="routes-heading"
              className="mt-0.5 text-base font-bold text-slate-50"
            >
              Compare routes
            </h2>
          </div>
          <p className="text-[11px] text-slate-400">
            Times in {timeZone}
          </p>
        </div>

        {data.routes.length === 0 ? (
          <p
            role="status"
            className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 text-xs leading-5 text-slate-400"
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

      <CollapsibleCheckpointTimeline
        route={selectedRoute}
        data={data}
        timeZone={timeZone}
      />
    </div>
  )
}
