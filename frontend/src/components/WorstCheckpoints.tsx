import { useId, useMemo } from 'react'
import { AlertTriangle } from 'lucide-react'

import type { PlanCheckpoint, PlanRoute } from '../lib/api'
import {
  formatLocalDateTime,
  formatNumber,
} from '../lib/planForm'
import { rankWorstCheckpoints } from '../lib/weatherInsights'
import {
  RiskBadge,
  microLabel,
  weatherValueOrUnavailable,
} from './RouteDetails'

function checkpointPlaceLabel(
  checkpoint: PlanCheckpoint,
  originLabel: string,
  destinationLabel: string,
): string {
  if (checkpoint.is_start) return `Start — ${originLabel}`
  if (checkpoint.is_destination) return `Destination — ${destinationLabel}`
  return `Checkpoint ${checkpoint.index}`
}

function checkpointWeatherSummary(checkpoint: PlanCheckpoint): string {
  if (!checkpoint.weather_available) return 'Weather reading unavailable'
  const wind = weatherValueOrUnavailable(
    checkpoint.weather.wind_speed_mph,
    'mph',
    1,
  )
  const rain = weatherValueOrUnavailable(checkpoint.weather.rain_inches, 'in')
  const snow = weatherValueOrUnavailable(
    checkpoint.weather.snowfall_inches,
    'in',
  )
  return `Wind ${wind.text} · Rain ${rain.text} · Snow ${snow.text}`
}

export function WorstCheckpoints({
  route,
  originLabel,
  destinationLabel,
  timeZone,
  limit = 3,
}: {
  route: PlanRoute
  originLabel: string
  destinationLabel: string
  timeZone: string
  limit?: number
}) {
  const headingId = useId()
  const ranking = useMemo(
    () => rankWorstCheckpoints(route, limit),
    [route, limit],
  )

  return (
    <section
      aria-labelledby={headingId}
      data-weather-section="worst-checkpoints"
      data-route-id={route.route_id}
      className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5"
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
        Worst checkpoints
      </p>
      <h2
        id={headingId}
        className="mt-0.5 break-words text-base font-semibold tracking-[-0.01em] text-foreground"
      >
        Highest reported risk on Route {route.route_id}
        {route.label ? ` — ${route.label}` : ''}
      </h2>
      <p className="mt-1 max-w-2xl text-[11px] leading-5 text-muted">
        Ranked by the backend-reported risk level, with route order breaking
        ties. Unavailable readings are counted separately and are never treated
        as Low.
      </p>

      {ranking.totalCount === 0 ? (
        <p
          role="status"
          className="mt-3 rounded-xl border border-dashed border-border bg-surface/60 p-3 text-[11px] leading-5 text-muted"
        >
          No checkpoints were returned for Route {route.route_id}, so there are
          no worst checkpoints to show.
        </p>
      ) : ranking.items.length === 0 ? (
        <div
          role="status"
          className="mt-3 flex items-start gap-2 rounded-xl border border-border bg-surface/60 p-3"
        >
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-muted"
          />
          <p className="break-words text-[11px] leading-5 text-muted">
            {ranking.ratedCount === 0
              ? `No checkpoint risk levels are available for Route ${route.route_id}. ${ranking.unavailableCount} checkpoint${
                  ranking.unavailableCount === 1 ? '' : 's'
                } had unavailable weather or risk and ${
                  ranking.unavailableCount === 1 ? 'is' : 'are'
                } not classified as Low.`
              : `No worst checkpoints were selected to display for Route ${route.route_id}.`}
          </p>
        </div>
      ) : (
        <>
          <ol
            aria-label={`Worst checkpoints on Route ${route.route_id}`}
            className="mt-3 grid gap-2 md:grid-cols-3"
          >
            {ranking.items.map(({ checkpoint, riskLevel }, position) => (
              <li
                key={`${checkpoint.index}-${checkpoint.distance_miles}-${position}`}
                data-checkpoint-index={checkpoint.index}
                className="min-w-0 rounded-xl border border-border bg-surface/55 p-3"
              >
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-[12px] font-semibold leading-5 text-foreground">
                      {checkpointPlaceLabel(
                        checkpoint,
                        originLabel,
                        destinationLabel,
                      )}
                    </p>
                    <p className="mt-0.5 text-[10px] leading-4 text-muted">
                      Mile {formatNumber(checkpoint.distance_miles, 1)} ·{' '}
                      {formatLocalDateTime(checkpoint.eta_utc, { timeZone })}
                    </p>
                  </div>
                  <RiskBadge level={riskLevel} />
                </div>
                <p className="mt-2 break-words text-[10px] leading-4 text-muted">
                  {checkpointWeatherSummary(checkpoint)}
                </p>
                <p className="mt-2 break-words text-[10px] leading-4 text-muted">
                  {checkpoint.risk_reason ||
                    'No risk summary was returned for this checkpoint.'}
                </p>
              </li>
            ))}
          </ol>

          <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className={microLabel}>
              Showing {ranking.items.length} of {ranking.ratedCount} rated
              checkpoint{ranking.ratedCount === 1 ? '' : 's'}
            </p>
            {ranking.unavailableCount > 0 && (
              <p className="break-words text-[10px] leading-4 text-muted">
                {ranking.unavailableCount} checkpoint
                {ranking.unavailableCount === 1 ? '' : 's'} not ranked because
                weather or risk is unavailable
              </p>
            )}
          </div>
        </>
      )}
    </section>
  )
}
