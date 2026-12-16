import type {
  PlanCheckpoint,
  PlanResponse,
  PlanRoute,
  RiskLevel,
} from '../lib/api'
import {
  formatBytes,
  formatLocalDateTime,
  formatNumber,
  riskLabel,
} from '../lib/planForm'

interface PlanResultsProps {
  data: PlanResponse
  timeZone: string
}

type BadgeLevel = RiskLevel | 'Unavailable'

const riskStyles: Record<BadgeLevel, string> = {
  Low: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200',
  Moderate: 'border-amber-500/30 bg-amber-500/10 text-amber-200',
  High: 'border-orange-500/30 bg-orange-500/10 text-orange-200',
  Severe: 'border-rose-500/30 bg-rose-500/10 text-rose-200',
  'No Travel': 'border-rose-500/60 bg-rose-500/20 text-rose-100',
  Unavailable: 'border-slate-600 bg-slate-800 text-slate-300',
}

const badgeBase =
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold'

function weatherValue(
  value: number | null,
  unit: string,
  maximumFractionDigits = 2,
): string {
  if (value === null || !Number.isFinite(value)) return 'Missing'
  return `${formatNumber(value, maximumFractionDigits)} ${unit}`
}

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

function CheckpointRow({
  checkpoint,
  data,
  timeZone,
}: {
  checkpoint: PlanCheckpoint
  data: PlanResponse
  timeZone: string
}) {
  const level = riskLabel(checkpoint.risk_available ? checkpoint.risk_level : null)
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
        <span className={`${badgeBase} ${riskStyles[level]}`}>{level}</span>
        <span>Wind: {weatherValue(checkpoint.weather.wind_speed_mph, 'mph', 1)}</span>
        <span>Rain: {weatherValue(checkpoint.weather.rain_inches, 'in')}</span>
        <span>Snow: {weatherValue(checkpoint.weather.snowfall_inches, 'in')}</span>
      </div>

      <p className="mt-2 text-xs leading-5 text-slate-300">
        {checkpoint.risk_reason || 'No risk reason was returned for this checkpoint.'}
      </p>
    </li>
  )
}

function RouteSummary({
  route,
  data,
  timeZone,
}: {
  route: PlanRoute
  data: PlanResponse
  timeZone: string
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

  return (
    <section
      aria-labelledby={`route-${route.route_id}-heading`}
      className={`rounded-2xl border bg-slate-900/80 p-6 shadow-xl ${
        isRecommended
          ? 'border-emerald-500/40'
          : 'border-slate-800'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">
            Route {route.route_id}
          </p>
          <h2
            id={`route-${route.route_id}-heading`}
            className="mt-1 text-lg font-bold text-slate-50"
          >
            {route.label || 'Unnamed route'}
          </h2>
        </div>
        <div className="flex flex-wrap gap-2">
          {isRecommended && (
            <span className="inline-flex items-center rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-200">
              Recommended
            </span>
          )}
          <span className="inline-flex items-center rounded-full border border-slate-700 bg-slate-950 px-2.5 py-0.5 text-xs font-semibold text-slate-300">
            {rankLabel}
          </span>
        </div>
      </div>

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-xs uppercase tracking-wider text-slate-500">Distance</dt>
          <dd className="mt-1 font-medium text-slate-200">
            {formatNumber(route.distance_miles, 1)} mi
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-slate-500">Duration</dt>
          <dd className="mt-1 font-medium text-slate-200">
            {formatNumber(route.duration_minutes, 1)} min
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-slate-500">Checkpoints</dt>
          <dd className="mt-1 font-medium text-slate-200">
            {route.checkpoint_count}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-slate-500">Arrival (local)</dt>
          <dd className="mt-1 font-medium text-slate-200">
            {formatLocalDateTime(route.last_eta_utc, { timeZone })}
          </dd>
        </div>
      </dl>

      {metrics.complete ? (
        <p className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-sm leading-6 text-slate-300">
          No Travel: <strong>{metrics.no_travel_miles} mi</strong> · Severe:{' '}
          <strong>{metrics.severe_miles} mi</strong> · High:{' '}
          <strong>{metrics.high_miles} mi</strong> · Average risk:{' '}
          <strong>
            {metrics.average_risk === null
              ? 'Unavailable'
              : metrics.average_risk.toFixed(2)}
          </strong>
        </p>
      ) : (
        <p className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm leading-6 text-amber-100">
          This route is incomplete: weather data is unavailable at{' '}
          {metrics.unavailable_checkpoint_count} of {metrics.checkpoint_count}{' '}
          checkpoints, so it has no average risk and cannot be recommended.
        </p>
      )}

      <details className="mt-4" open>
        <summary className="cursor-pointer text-sm font-semibold text-slate-200">
          Checkpoint weather and risk ({route.checkpoints.length})
        </summary>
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
      </details>
    </section>
  )
}

export function PlanResults({ data, timeZone }: PlanResultsProps) {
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

      <div className="space-y-4">
        {data.routes.map((route) => (
          <RouteSummary
            key={route.route_id}
            route={route}
            data={data}
            timeZone={timeZone}
          />
        ))}
      </div>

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
          Server time: {formatNumber(data.elapsed_ms, 0)} ms · Response size:{' '}
          {formatBytes(data.response_size_bytes)} · Geometry:{' '}
          {data.geometry_simplification.original_points} →{' '}
          {data.geometry_simplification.response_points} points · Heatmap sample
          points: {data.heatmap_point_count}
        </p>
        <p className="mt-2 text-slate-500">
          Map and corridor heatmap will be added in the next step. Heatmap risk
          values were calculated by the server for all 49 hourly forecast slots.
        </p>
      </section>
    </div>
  )
}
