import {
  AlertTriangle,
  ArrowRight,
  LoaderCircle,
  Route,
} from 'lucide-react'

import { formatDuration } from '../lib/mapDisplay'
import { formatLocalDateTime, formatNumber } from '../lib/planForm'
import { recommendationSummary } from '../lib/planSummary'
import { useTripState } from '../state/TripContext'
import { RiskBadge, cssVars } from './RouteDetails'

const primaryLink =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-xs font-semibold text-primary-foreground shadow-[0_1px_2px_rgb(197_138_75_/_0.28)] transition hover:bg-primary-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-card'

const secondaryLink =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-field px-4 py-2.5 text-xs font-semibold text-foreground transition hover:border-primary/40 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40'

const microLabel =
  'text-[9px] font-semibold uppercase tracking-[0.12em] text-muted'

function planErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message
  return 'The trip plan request did not complete. Open the Trip Planner and try again.'
}

function DispatchMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-card/70 px-3 py-2.5">
      <dt className={microLabel}>{label}</dt>
      <dd className="mt-1 break-words text-[13px] font-semibold leading-5 tabular-nums text-foreground">
        {value}
      </dd>
    </div>
  )
}

export function HomeDecisionBanner() {
  const { planState, planData, timeZone } = useTripState()
  const loading = planState.status === 'loading'
  const error = planState.status === 'error'
  const data = planState.status === 'success' ? planData : null
  const summary = data ? recommendationSummary(data) : null
  const recommendedRoute = summary?.recommendedRoute ?? null
  const routeOptions = data
    ? `${data.routes.length} route option${data.routes.length === 1 ? '' : 's'}`
    : ''

  return (
    <section
      aria-labelledby="home-decision-heading"
      aria-busy={loading}
      className={`mt-4 rounded-xl border border-border shadow-[var(--shadow-card)] ${
        summary ? 'wr-status-panel' : 'bg-card'
      }`}
      style={
        summary
          ? cssVars({ '--status-color': summary.statusColor })
          : undefined
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            Dispatch overview
          </p>
          <h2
            id="home-decision-heading"
            className="mt-0.5 break-words text-sm font-semibold tracking-[-0.01em] text-foreground"
          >
            Current trip decision
          </h2>
        </div>
        {summary && (
          <span className="wr-status-badge inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-4">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full"
              style={{ backgroundColor: summary.statusColor }}
            />
            {summary.badgeLabel}
          </span>
        )}
      </div>

      <div className="p-4">
        {loading && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-start gap-3"
          >
            <LoaderCircle
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-primary-text motion-safe:animate-spin"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">
                Planning trip…
              </p>
              <p className="mt-1 text-[11px] leading-5 text-muted">
                Route and weather checks are in progress. This overview updates
                when the plan is ready.
              </p>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex min-w-0 items-start gap-3">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-danger/10 text-danger-text">
                <AlertTriangle aria-hidden="true" className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  Trip planning needs attention
                </p>
                <p className="mt-1 break-words text-[11px] leading-5 text-muted">
                  {planErrorMessage(planState.error)}
                </p>
              </div>
            </div>
            <a href="#/planner" className={`${primaryLink} shrink-0`}>
              Review and retry
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </a>
          </div>
        )}

        {!loading && !error && data && (
          <div className="min-w-0">
            <div>
              <p className={microLabel}>Lane</p>
              <p className="mt-0.5 break-words text-[13px] font-semibold leading-5 text-foreground">
                {data.origin.label}
                <span aria-hidden="true" className="px-1 text-muted">
                  →
                </span>
                {data.destination.label}
              </p>
            </div>

            <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className={microLabel}>Decision</p>
                <h3 className="mt-0.5 break-words text-base font-semibold tracking-[-0.01em] text-foreground">
                  {summary?.title}
                </h3>
                <p className="mt-1 max-w-2xl break-words text-xs leading-5 text-muted">
                  {data.recommendation.reason}
                </p>
              </div>
              {recommendedRoute && (
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <span className={microLabel}>Worst risk</span>
                  <RiskBadge level={summary?.worstRisk ?? null} />
                </div>
              )}
            </div>

            {recommendedRoute ? (
              <>
                <dl className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
                  <DispatchMetric
                    label="Duration"
                    value={formatDuration(recommendedRoute.duration_minutes)}
                  />
                  <DispatchMetric
                    label="Distance"
                    value={`${formatNumber(recommendedRoute.distance_miles, 1)} mi`}
                  />
                  <DispatchMetric
                    label="ETA"
                    value={formatLocalDateTime(recommendedRoute.last_eta_utc, {
                      timeZone,
                    })}
                  />
                  <DispatchMetric
                    label="Load"
                    value={`${formatNumber(data.load_lbs, 0)} lb`}
                  />
                </dl>
                <p className="mt-2 break-words text-[10px] leading-4 text-muted">
                  Departure{' '}
                  {formatLocalDateTime(data.departure_utc, { timeZone })} ·
                  Checkpoints every {data.checkpoint_interval_miles} mi ·{' '}
                  {routeOptions}
                </p>
              </>
            ) : (
              <>
                <p className="mt-3 rounded-lg border border-border bg-card/70 p-3 text-[11px] leading-5 text-muted">
                  No recommended route metrics are available for this decision.
                  Review the trip inputs in the planner or inspect available
                  weather details.
                </p>
                <p className="mt-2 break-words text-[10px] leading-4 text-muted">
                  Departure{' '}
                  {formatLocalDateTime(data.departure_utc, { timeZone })} · Load{' '}
                  {formatNumber(data.load_lbs, 0)} lb · Checkpoints every{' '}
                  {data.checkpoint_interval_miles} mi · {routeOptions}
                </p>
              </>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <a href="#/planner" className={primaryLink}>
                Review trip
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </a>
              {data.routes.length > 0 && (
                <a href="#/weather" className={secondaryLink}>
                  Weather details
                </a>
              )}
            </div>
          </div>
        )}

        {!loading && !error && !data && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-soft text-primary-text">
                <Route aria-hidden="true" className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  No trip planned
                </p>
                <p className="mt-1 text-[11px] leading-5 text-muted">
                  Plan a trip to see the recommended route, ETA, load, and worst
                  weather risk in one dispatch summary.
                </p>
              </div>
            </div>
            <a href="#/planner" className={`${primaryLink} shrink-0`}>
              Plan a trip
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </a>
          </div>
        )}
      </div>
    </section>
  )
}
