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
    return route?.label
      ? `Recommended route: Route ${id} — ${route.label}`
      : `Recommended route: Route ${id}`
  }
  if (recommendation.action === 'delay_departure') {
    return 'Delay departure recommended'
  }
  if (recommendation.action === 'no_complete_route') {
    return 'No complete route available'
  }
  return 'Recommendation'
}

function RecommendationPanel({ data }: { data: PlanResponse }) {
  const recommendation = data.recommendation
  const styles =
    recommendation.action === 'recommend_route'
      ? 'border-emerald-500/30 bg-emerald-500/10'
      : recommendation.action === 'delay_departure'
        ? 'border-amber-500/30 bg-amber-500/10'
        : 'border-rose-500/30 bg-rose-500/10'

  return (
    <section
      aria-labelledby="recommendation-heading"
      className={`rounded-2xl border p-6 ${styles}`}
    >
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-400">
        Recommendation
      </p>
      <h2
        id="recommendation-heading"
        className="mt-2 text-xl font-bold text-slate-50"
      >
        {recommendationHeading(data)}
      </h2>
      <p className="mt-2 text-sm leading-6 text-slate-200">
        {recommendation.reason}
      </p>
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
      ? `Server rank #${rankIndex + 1}`
      : route.complete
        ? 'Not ranked'
        : 'Incomplete — cannot be ranked'
  const lineColor = routeLineColor(index, isRecommended)

  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(route.route_id)}
      className={`block w-full rounded-2xl border bg-slate-900/80 p-4 text-left shadow-xl transition focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 sm:p-5 ${
        selected
          ? 'border-sky-400 ring-2 ring-sky-400/25'
          : isRecommended
            ? 'border-emerald-500/50 hover:border-emerald-400/70'
            : 'border-slate-800 hover:border-slate-600'
      }`}
    >
      <span className="flex flex-wrap items-start justify-between gap-2">
        <span>
          <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-5 rounded-full"
              style={{ backgroundColor: lineColor }}
            />
            Route {route.route_id}
          </span>
          <span className="mt-1 block text-lg font-bold text-slate-50">
            {route.label || 'Unnamed route'}
          </span>
        </span>
        <span className="flex flex-wrap gap-1.5">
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

      <span className="mt-4 grid grid-cols-3 gap-2 text-xs">
        <span className="block">
          <span className="block uppercase tracking-wider text-slate-500">
            Time
          </span>
          <span className="mt-1 block font-medium text-slate-200">
            {formatDuration(route.duration_minutes)}
          </span>
        </span>
        <span className="block">
          <span className="block uppercase tracking-wider text-slate-500">
            Miles
          </span>
          <span className="mt-1 block font-medium text-slate-200">
            {formatNumber(route.distance_miles, 1)} mi
          </span>
        </span>
        <span className="block">
          <span className="block uppercase tracking-wider text-slate-500">
            ETA
          </span>
          <span className="mt-1 block font-medium leading-5 text-slate-200">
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
  const level = riskLabel(
    checkpoint.risk_available ? checkpoint.risk_level : null,
  )
  const placeLabel = checkpoint.is_start
    ? `Start — ${data.origin.label}`
    : checkpoint.is_destination
      ? `Destination — ${data.destination.label}`
      : `Checkpoint ${checkpoint.index}`

  return (
    <li className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-slate-100">{placeLabel}</p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500">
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
              backgroundColor: riskColor(
                checkpoint.risk_available ? checkpoint.risk_level : null,
              ),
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

      <p className="mt-2 text-xs leading-5 text-slate-300">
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
          All routes are fitted on the map. Select a route card to highlight it
          and show its checkpoint markers. The heatmap shows all route
          corridors at the selected hour from departure.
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
          Moving the slider updates the existing heatmap layer locally. It makes
          no API requests and does not rebuild the map.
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
      <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6 text-sm text-slate-400">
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
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">
            Checkpoint timeline
          </p>
          <h2
            id="checkpoint-timeline-heading"
            className="mt-1 text-lg font-bold text-slate-50"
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

  return (
    <div className="mt-8 space-y-6" aria-live="polite">
      <RecommendationPanel data={data} />

      {data.warnings.length > 0 && (
        <section
          aria-labelledby="warnings-heading"
          className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5"
        >
          <h2
            id="warnings-heading"
            className="text-sm font-semibold text-amber-100"
          >
            Warnings
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-amber-100/90">
            {data.warnings.map((warning, index) => (
              <li key={`${index}-${warning}`}>{warning}</li>
            ))}
          </ul>
        </section>
      )}

      <HeatmapSection
        data={data}
        selectedRouteId={selectedRouteId}
        selectedHour={selectedHour}
        onSelectedHourChange={setSelectedHour}
        onSelectRoute={setSelectedRouteId}
        timeZone={timeZone}
      />

      <section aria-labelledby="routes-heading" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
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
          <p className="text-xs text-slate-400">
            ETA times use your local timezone ({timeZone})
          </p>
        </div>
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
      </section>

      <CheckpointTimeline
        route={selectedRoute}
        data={data}
        timeZone={timeZone}
      />

      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 text-xs leading-6 text-slate-400">
        <h2 className="text-sm font-semibold text-slate-200">Trip details</h2>
        <p className="mt-2">
          {data.origin.label} → {data.destination.label} · Load:{' '}
          {formatNumber(data.load_lbs, 1)} lb · Checkpoint interval:{' '}
          {data.checkpoint_interval_miles} mi
        </p>
        <p className="mt-1">
          Departure: {formatLocalDateTime(data.departure_utc, { timeZone })} (
          {timeZone}) · Generated:{' '}
          {formatLocalDateTime(data.generated_at, { timeZone })} ({timeZone})
        </p>
        <p className="mt-1">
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
