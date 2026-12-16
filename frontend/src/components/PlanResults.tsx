import { useMemo, useState } from 'react'

import type {
  PlanCheckpoint,
  PlanResponse,
  PlanRoute,
  RiskLevel,
  RouteMetrics,
} from '../lib/api'
import {
  addHoursUtc,
  displayedCheckpointRisk,
  formatDuration,
  formatWeatherValue,
  heatDataForHour,
  initialRouteId,
  RISK_LEVELS,
  riskColor,
  routeLineColor,
  routeRiskMiles,
} from '../lib/mapDisplay'
import {
  formatBytes,
  formatLocalDateTime,
  formatNumber,
  riskLabel,
} from '../lib/planForm'
import { plainLanguageWarnings } from '../lib/warnings'
import { TripMap } from './TripMap'

interface PlanResultsProps {
  data: PlanResponse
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
      className={`rounded-2xl border p-5 shadow-xl sm:p-7 ${panelStyles}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-300">
          Recommendation
        </p>
        <span
          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold ${badgeStyles}`}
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
        className="mt-3 break-words text-2xl font-bold tracking-tight text-slate-50 sm:text-3xl"
      >
        {recommendationHeading(data)}
      </h2>
      <p className="mt-3 max-w-3xl break-words text-sm leading-6 text-slate-100/90 sm:text-base">
        {recommendation.reason}
      </p>
      {recommendedRoute && (
        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-white/10 pt-4 text-sm sm:flex sm:flex-wrap sm:gap-x-8">
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Travel time
            </dt>
            <dd className="mt-1 font-semibold text-slate-50">
              {formatDuration(recommendedRoute.duration_minutes)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Distance
            </dt>
            <dd className="mt-1 font-semibold text-slate-50">
              {formatNumber(recommendedRoute.distance_miles, 1)} mi
            </dd>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Arrival
            </dt>
            <dd className="mt-1 break-words font-semibold text-slate-50">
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
      className={`block w-full min-w-0 rounded-2xl border bg-slate-900/80 p-4 text-left shadow-xl transition focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 sm:p-5 ${
        selected
          ? 'border-sky-400 ring-2 ring-sky-400/25'
          : isRecommended
            ? 'border-emerald-500/50 hover:border-emerald-400/70'
            : 'border-slate-800 hover:border-slate-600'
      }`}
    >
      <span className="flex flex-wrap items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-5 shrink-0 rounded-full"
              style={{ backgroundColor: lineColor }}
            />
            Route {route.route_id}
          </span>
          <span className="mt-1 block break-words text-lg font-bold text-slate-50">
            {route.label || 'Unnamed route'}
          </span>
        </span>
        <span className="flex shrink-0 flex-wrap gap-1.5">
          {isRecommended && (
            <span className="inline-flex items-center rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-200">
              Recommended
            </span>
          )}
          {selected && (
            <span className="inline-flex items-center rounded-full border border-sky-400/40 bg-sky-400/10 px-2.5 py-0.5 text-xs font-semibold text-sky-200">
              Selected on map
            </span>
          )}
        </span>
      </span>

      <span className="mt-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 sm:gap-2">
        <span className="block min-w-0">
          <span className="block uppercase tracking-wider text-slate-500">
            Time
          </span>
          <span className="mt-1 block font-medium text-slate-200">
            {formatDuration(route.duration_minutes)}
          </span>
        </span>
        <span className="block min-w-0">
          <span className="block uppercase tracking-wider text-slate-500">
            Miles
          </span>
          <span className="mt-1 block font-medium text-slate-200">
            {formatNumber(route.distance_miles, 1)} mi
          </span>
        </span>
        <span className="col-span-2 block min-w-0 sm:col-span-1">
          <span className="block uppercase tracking-wider text-slate-500">
            ETA
          </span>
          <span className="mt-1 block break-words font-medium leading-5 text-slate-200">
            {formatLocalDateTime(route.last_eta_utc, { timeZone })}
          </span>
        </span>
      </span>

      {metrics.complete ? (
        <span className="mt-4 block rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs leading-5 text-slate-300">
          <span className="block">
            Average risk:{' '}
            <strong className="text-slate-100">
              {metrics.average_risk === null
                ? 'Unavailable'
                : metrics.average_risk.toFixed(2)}
            </strong>
          </span>
          <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
            {RISK_LEVELS.map((level) => (
              <span
                key={level}
                className="inline-flex items-center gap-1.5 whitespace-nowrap"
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
        <span className="mt-4 block rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-5 text-amber-100">
          Incomplete route: weather data is unavailable at{' '}
          {metrics.unavailable_checkpoint_count} of {metrics.checkpoint_count}{' '}
          checkpoints. Average risk and risk-level miles are unavailable, and
          this route cannot be recommended.
        </span>
      )}

      <span className="mt-3 block text-[11px] leading-5 text-slate-500">
        {rankLabel} · Click to select this route on the map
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
          <p className="mt-0.5 break-words font-mono text-[11px] leading-4 text-slate-500">
            {formatNumber(checkpoint.distance_miles, 1)} mi from start · owns{' '}
            {formatNumber(checkpoint.owned_miles, 1)} mi ·{' '}
            {checkpoint.latitude.toFixed(4)}, {checkpoint.longitude.toFixed(4)}
          </p>
        </div>
        <p className="text-sm font-medium text-slate-200">
          {formatLocalDateTime(checkpoint.eta_utc, { timeZone })}
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-400">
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
        {checkpoint.risk_reason || 'No risk reason was returned for this checkpoint.'}
      </p>
    </li>
  )
}

function HeatmapSection({
  data,
  selectedRouteId,
  selectedHour,
  onSelectedHourChange,
  onSelectRoute,
  timeZone,
}: {
  data: PlanResponse
  selectedRouteId: string | null
  selectedHour: number
  onSelectedHourChange: (hour: number) => void
  onSelectRoute: (routeId: string) => void
  timeZone: string
}) {
  const heatData = useMemo(
    () => heatDataForHour(data.heatmap_points, selectedHour),
    [data.heatmap_points, selectedHour],
  )
  const hourTimeUtc =
    heatData.hourTimeUtc ?? addHoursUtc(data.departure_utc, selectedHour)
  const formattedHour = formatLocalDateTime(hourTimeUtc, { timeZone })

  let heatNotice: string | null = null
  let heatNoticeTone = 'border-slate-800 bg-slate-950/60 text-slate-300'
  if (data.heatmap_points.length === 0) {
    heatNotice = 'Corridor heatmap data is unavailable for this trip.'
    heatNoticeTone = 'border-amber-500/30 bg-amber-500/10 text-amber-100'
  } else if (heatData.availableCount === 0) {
    heatNotice = `Corridor heatmap unavailable at this hour: weather data is missing for all ${heatData.totalCount} corridor points.`
    heatNoticeTone = 'border-amber-500/30 bg-amber-500/10 text-amber-100'
  } else if (heatData.unavailableCount > 0) {
    heatNotice = `Partial heatmap: weather data is unavailable for ${heatData.unavailableCount} of ${heatData.totalCount} corridor points at this hour. Unavailable points are not shown.`
    heatNoticeTone = 'border-amber-500/30 bg-amber-500/10 text-amber-100'
  }

  return (
    <section
      aria-labelledby="map-heading"
      className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 shadow-xl sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">
            Map &amp; corridor heatmap
          </p>
          <h2
            id="map-heading"
            className="mt-1 text-xl font-bold text-slate-50"
          >
            Routes and weather risk
          </h2>
        </div>
        <p className="max-w-md text-xs leading-5 text-slate-400">
          All routes are shown on the map. Select a route card to highlight it
          and show its checkpoint markers. The heatmap shows all route
          corridors for the selected hour after departure.
        </p>
      </div>

      <div className="mt-4">
        <TripMap
          data={data}
          selectedRouteId={selectedRouteId}
          selectedHour={selectedHour}
          timeZone={timeZone}
          onSelectRoute={onSelectRoute}
        />
      </div>

      <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <label
            htmlFor="heatmap-hour"
            className="text-sm font-semibold text-slate-100"
          >
            Heatmap forecast: departure + {selectedHour} h
          </label>
          <p className="text-sm text-slate-300">
            {formattedHour}{' '}
            <span className="text-slate-500">({timeZone})</span>
          </p>
        </div>
        <input
          id="heatmap-hour"
          type="range"
          min={0}
          max={48}
          step={1}
          value={selectedHour}
          onChange={(event) => onSelectedHourChange(Number(event.target.value))}
          aria-valuetext={`Departure plus ${selectedHour} hours, ${formattedHour}`}
          className="mt-3 w-full cursor-pointer accent-sky-400"
        />
        <div className="mt-1 flex justify-between text-[11px] text-slate-500">
          <span>Departure +0 h</span>
          <span>+24 h</span>
          <span>+48 h</span>
        </div>
        <p className="mt-2 text-xs leading-5 text-slate-400">
          Drag the slider to preview corridor risk for each hour after
          departure. The map updates instantly without starting a new plan.
        </p>
      </div>

      {heatNotice && (
        <p
          role="status"
          className={`mt-4 rounded-xl border p-3 text-xs leading-5 ${heatNoticeTone}`}
        >
          {heatNotice}
        </p>
      )}

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
          <h3 className="text-sm font-semibold text-slate-100">Risk legend</h3>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-300">
            {RISK_LEVELS.map((level) => (
              <li key={level} className="inline-flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="inline-block h-3 w-3 rounded-full border border-white/20"
                  style={{ backgroundColor: riskColor(level) }}
                />
                {level}
              </li>
            ))}
            <li className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-block h-3 w-3 rounded-full border border-white/20"
                style={{ backgroundColor: riskColor(null) }}
              />
              Unavailable
            </li>
          </ul>
          <p className="mt-3 text-xs leading-5 text-slate-400">
            Marker and heatmap colors show server-calculated risk levels.
            Unavailable data is gray and is never shown as Low.
          </p>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs leading-5 text-slate-400">
          <h3 className="text-sm font-semibold text-slate-100">
            Map data and services
          </h3>
          <p className="mt-2">
            Map data ©{' '}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
              className="text-sky-300 underline decoration-sky-500/40 underline-offset-2 hover:text-sky-200"
            >
              OpenStreetMap
            </a>{' '}
            contributors · Routing and geocoding:{' '}
            <a
              href="https://openrouteservice.org/"
              target="_blank"
              rel="noreferrer"
              className="text-sky-300 underline decoration-sky-500/40 underline-offset-2 hover:text-sky-200"
            >
              openrouteservice
            </a>{' '}
            · Weather:{' '}
            <a
              href="https://open-meteo.com/"
              target="_blank"
              rel="noreferrer"
              className="text-sky-300 underline decoration-sky-500/40 underline-offset-2 hover:text-sky-200"
            >
              Open-Meteo
            </a>
          </p>
          <p className="mt-2">
            Checkpoint circles are colored by risk; larger labeled markers show
            the origin and destination. Select any marker for its ETA, weather,
            risk level, and reason.
          </p>
        </div>
      </div>
    </section>
  )
}

function CheckpointTimeline({
  route,
  data,
  timeZone,
}: {
  route: PlanRoute | null
  data: PlanResponse
  timeZone: string
}) {
  if (!route) {
    return (
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 text-sm leading-6 text-slate-400 sm:p-6">
        Select a route to see its checkpoint timeline.
      </section>
    )
  }

  return (
    <section
      aria-labelledby="checkpoint-timeline-heading"
      className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 shadow-xl sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">
            Checkpoint timeline
          </p>
          <h2
            id="checkpoint-timeline-heading"
            className="mt-1 break-words text-lg font-bold text-slate-50"
          >
            Route {route.route_id}
            {route.label ? ` — ${route.label}` : ''}
          </h2>
        </div>
        <p className="text-xs text-slate-400">
          Times in your local timezone ({timeZone})
        </p>
      </div>
      <p className="mt-2 text-xs leading-5 text-slate-400">
        The map shows the same checkpoints as risk-colored markers for the
        selected route. Select a marker for ETA, wind, rain, snow, risk level,
        and reason.
      </p>
      <ol className="mt-4 grid gap-2 md:grid-cols-2">
        {route.checkpoints.map((checkpoint) => (
          <CheckpointRow
            key={checkpoint.index}
            checkpoint={checkpoint}
            data={data}
            timeZone={timeZone}
          />
        ))}
      </ol>
    </section>
  )
}

export function PlanResults({ data, timeZone }: PlanResultsProps) {
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(() =>
    initialRouteId(data.routes, data.recommended_route_id),
  )
  const [selectedHour, setSelectedHour] = useState(0)
  const selectedRoute =
    data.routes.find((route) => route.route_id === selectedRouteId) ??
    data.routes[0] ??
    null
  const warnings = useMemo(
    () => plainLanguageWarnings(data.warnings),
    [data.warnings],
  )

  return (
    <div className="mt-6 space-y-5 sm:mt-8 sm:space-y-6">
      <RecommendationPanel data={data} timeZone={timeZone} />

      {warnings.length > 0 && (
        <section
          aria-labelledby="warnings-heading"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 sm:p-5"
        >
          <h2
            id="warnings-heading"
            className="text-sm font-semibold text-amber-100"
          >
            Route notes
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-amber-100/90">
            {warnings.map((warning, index) => (
              <li key={`${index}-${warning}`} className="break-words">
                {warning}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="routes-heading" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">
              Route options
            </p>
            <h2
              id="routes-heading"
              className="mt-1 text-xl font-bold text-slate-50"
            >
              Compare routes
            </h2>
          </div>
          <p className="max-w-md text-xs leading-5 text-slate-400">
            {data.routes.length > 0
              ? `Select a route to highlight it on the map and show its checkpoints. ETA times use your local timezone (${timeZone}).`
              : `ETA times use your local timezone (${timeZone}).`}
          </p>
        </div>
        {data.routes.length === 0 ? (
          <p
            role="status"
            className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 text-sm leading-6 text-slate-400 sm:p-6"
          >
            No route options were returned for this trip.
          </p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-3">
            {data.routes.map((route, index) => (
              <RouteCard
                key={route.route_id}
                route={route}
                index={index}
                data={data}
                timeZone={timeZone}
                selected={route.route_id === selectedRouteId}
                onSelect={setSelectedRouteId}
              />
            ))}
          </div>
        )}
      </section>

      <HeatmapSection
        data={data}
        selectedRouteId={selectedRouteId}
        selectedHour={selectedHour}
        onSelectedHourChange={setSelectedHour}
        onSelectRoute={setSelectedRouteId}
        timeZone={timeZone}
      />

      <CheckpointTimeline
        route={selectedRoute}
        data={data}
        timeZone={timeZone}
      />

      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 text-xs leading-6 text-slate-400 sm:p-5">
        <h2 className="text-sm font-semibold text-slate-200">Trip details</h2>
        <p className="mt-2 break-words">
          {data.origin.label} → {data.destination.label} · Load:{' '}
          {formatNumber(data.load_lbs, 1)} lb · Checkpoint interval:{' '}
          {data.checkpoint_interval_miles} mi
        </p>
        <p className="mt-1 break-words">
          Departure: {formatLocalDateTime(data.departure_utc, { timeZone })} (
          {timeZone}) · Generated:{' '}
          {formatLocalDateTime(data.generated_at, { timeZone })} ({timeZone})
        </p>
        <p className="mt-1 break-words">
          Server time: {formatNumber(data.elapsed_ms, 0)} ms · Uncompressed
          response size: {formatBytes(data.response_size_bytes)} · Geometry:{' '}
          {data.geometry_simplification.original_points} →{' '}
          {data.geometry_simplification.response_points} points · Heatmap sample
          points: {data.heatmap_point_count}
        </p>
        <p className="mt-2 text-slate-500">
          All risk levels, checkpoint values, and heatmap values are calculated
          by the Django API. The browser only displays those server results.
        </p>
      </section>
    </div>
  )
}
