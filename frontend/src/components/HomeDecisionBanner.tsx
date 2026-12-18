import {
  AlertTriangle,
  ArrowRight,
  LoaderCircle,
  Route,
} from 'lucide-react'

import { formatDuration } from '../lib/mapDisplay'
import { formatNumber } from '../lib/planForm'
import { recommendationSummary } from '../lib/planSummary'
import { useTripState } from '../state/TripContext'
import { cssVars, RiskBadge } from './RouteDetails'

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

export function HomeDecisionBanner() {
  const { planState, planData } = useTripState()
  const loading = planState.status === 'loading'
  const error = planState.status === 'error'
  const data = planState.status === 'success' ? planData : null
  const summary = data ? recommendationSummary(data) : null
  const recommendedRoute = summary?.recommendedRoute ?? null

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
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="break-words text-base font-semibold tracking-[-0.01em] text-foreground">
                  {summary?.title}
                </h3>
                <p className="mt-1 break-words text-xs leading-5 text-muted">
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

            {recommendedRoute && (
              <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                <div className="min-w-0 rounded-lg border border-border bg-card/70 px-3 py-2.5">
                  <dt className={microLabel}>Duration</dt>
                  <dd className="mt-1 break-words text-[13px] font-semibold leading-4 tabular-nums text-foreground">
                    {formatDuration(recommendedRoute.duration_minutes)}
                  </dd>
                </div>
                <div className="min-w-0 rounded-lg border border-border bg-card/70 px-3 py-2.5">
                  <dt className={microLabel}>Distance</dt>
                  <dd className="mt-1 break-words text-[13px] font-semibold leading-4 tabular-nums text-foreground">
                    {formatNumber(recommendedRoute.distance_miles, 1)} mi
                  </dd>
                </div>
                <div className="min-w-0 rounded-lg border border-border bg-card/70 px-3 py-2.5">
                  <dt className={microLabel}>Route options</dt>
                  <dd className="mt-1 break-words text-[13px] font-semibold leading-4 tabular-nums text-foreground">
                    {data.routes.length}
                  </dd>
                </div>
              </dl>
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
                  No trip plan yet
                </p>
                <p className="mt-1 text-[11px] leading-5 text-muted">
                  Plan a trip to see the recommended route, weather risk, and
                  checkpoint details here.
                </p>
              </div>
            </div>
            <a href="#/planner" className={`${primaryLink} shrink-0`}>
              Open Trip Planner
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </a>
          </div>
        )}
      </div>
    </section>
  )
}
