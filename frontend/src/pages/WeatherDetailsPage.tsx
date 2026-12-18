import {
  AlertTriangle,
  ArrowRight,
  CloudSun,
  LoaderCircle,
  Route,
  type LucideIcon,
} from 'lucide-react'

import {
  CheckpointRow,
  SelectedRouteWeatherHighlights,
  cssVars,
  microLabel,
} from '../components/RouteDetails'
import { RiskByDistanceChart } from '../components/RiskByDistanceChart'
import { WindSpeedChart } from '../components/WindSpeedChart'
import { WorstCheckpoints } from '../components/WorstCheckpoints'
import {
  formatDuration,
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
import { useTripState } from '../state/TripContext'

function planErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message
  return 'The trip plan request did not complete. Return to the Trip Planner and try again.'
}

function WeatherStatusCard({
  headingId,
  title,
  description,
  Icon,
  iconClassName,
  actionLabel,
  role,
  live,
  busy = false,
}: {
  headingId: string
  title: string
  description: string
  Icon: LucideIcon
  iconClassName?: string
  actionLabel: string
  role?: 'status' | 'alert'
  live?: 'polite' | 'assertive'
  busy?: boolean
}) {
  return (
    <section
      aria-labelledby={headingId}
      aria-live={live}
      aria-busy={busy || undefined}
      role={role}
      className="rounded-2xl border border-dashed border-border-strong bg-card/70 p-6 text-center shadow-[var(--shadow-card)] sm:p-10"
    >
      <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-xl bg-soft text-primary-text">
        <Icon
          aria-hidden="true"
          className={`h-5 w-5 ${iconClassName ?? ''}`}
        />
      </span>
      <h2
        id={headingId}
        className="mt-4 text-lg font-semibold tracking-[-0.01em] text-foreground"
      >
        {title}
      </h2>
      <p className="mx-auto mt-2 max-w-lg break-words text-sm leading-6 text-muted">
        {description}
      </p>
      <a
        href="#/planner"
        className="mt-5 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
      >
        {actionLabel}
        <ArrowRight aria-hidden="true" className="h-4 w-4" />
      </a>
    </section>
  )
}

function EmptyWeatherDetails({ hasPlan }: { hasPlan: boolean }) {
  return (
    <WeatherStatusCard
      headingId="weather-empty-heading"
      title={hasPlan ? 'No routes to inspect' : 'No trip plan to inspect yet'}
      description={
        hasPlan
          ? 'The planner returned no route options for this trip. Return to the Trip Planner to adjust the trip or try another departure.'
          : 'Plan a trip to see the selected route’s checkpoint ETAs, wind, rain, snow, risk, and highest reported values.'
      }
      Icon={CloudSun}
      actionLabel={hasPlan ? 'Back to Trip Planner' : 'Go to Trip Planner'}
    />
  )
}

export function WeatherDetailsPage() {
  const {
    planData,
    planState,
    selectedRoute,
    selectedRouteId,
    setSelectedRouteId,
    timeZone,
  } = useTripState()

  if (!planData) {
    return (
      <main className="min-h-0 flex-1 overflow-y-auto bg-background">
        <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
          <header className="mb-6">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              Weather Details
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
              Checkpoint weather and risk
            </h1>
          </header>
          {planState.status === 'loading' ? (
            <WeatherStatusCard
              headingId="weather-loading-heading"
              title="Planning your trip…"
              description="Routes, checkpoint weather, and risk will appear here when planning finishes. The form stays on the Trip Planner while this runs."
              Icon={LoaderCircle}
              iconClassName="motion-safe:animate-spin"
              actionLabel="Back to Trip Planner"
              role="status"
              live="polite"
              busy
            />
          ) : planState.status === 'error' ? (
            <WeatherStatusCard
              headingId="weather-error-heading"
              title="Trip planning did not finish"
              description={planErrorMessage(planState.error)}
              Icon={AlertTriangle}
              actionLabel="Back to Trip Planner"
              role="alert"
            />
          ) : (
            <EmptyWeatherDetails hasPlan={false} />
          )}
        </div>
      </main>
    )
  }

  if (!selectedRoute) {
    return (
      <main className="min-h-0 flex-1 overflow-y-auto bg-background">
        <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
          <header className="mb-6">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              Weather Details
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
              Checkpoint weather and risk
            </h1>
            <p className="mt-1.5 text-sm text-muted">
              {planData.origin.label} → {planData.destination.label}
            </p>
          </header>
          <EmptyWeatherDetails hasPlan />
        </div>
      </main>
    )
  }

  const route = selectedRoute
  const metrics = route.metrics
  const lineColor = routeLineColor(
    planData.routes.findIndex((item) => item.route_id === route.route_id),
    planData.recommended_route_id === route.route_id,
  )
  const hasRiskData =
    metrics.complete &&
    metrics.average_risk !== null &&
    RISK_LEVELS.some((level) => routeRiskMiles(metrics, level) > 0)
  const worstRisk = hasRiskData
    ? [...RISK_LEVELS]
        .reverse()
        .find((level) => routeRiskMiles(metrics, level) > 0) ?? null
    : null
  const isRecommended = planData.recommended_route_id === route.route_id

  return (
    <main className="min-h-0 flex-1 overflow-y-auto bg-background">
      <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
        <header className="mb-6">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            Weather Details
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
            Checkpoint weather and risk
          </h1>
          <p className="mt-1.5 break-words text-sm leading-6 text-muted">
            {planData.origin.label} → {planData.destination.label}
          </p>
          <p className="mt-1 text-[11px] leading-5 text-muted">
            Departure {formatLocalDateTime(planData.departure_utc, { timeZone })} ·{' '}
            {formatNumber(planData.load_lbs, 0)} lb · Checkpoints every{' '}
            {planData.checkpoint_interval_miles} mi
          </p>
          <p className="mt-2 max-w-2xl text-[11px] leading-5 text-muted">
            Values below are shown exactly as returned by the planning API.
            Unavailable weather or risk is never treated as Low risk.
          </p>
        </header>

        <div className="space-y-4">
          <section
            aria-labelledby="selected-route-heading"
            className="rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span
                  aria-hidden="true"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-sm font-bold"
                  style={{
                    borderColor: `color-mix(in srgb, ${lineColor} 40%, var(--border))`,
                    backgroundColor: `color-mix(in srgb, ${lineColor} 10%, var(--card))`,
                    color: lineColor,
                  }}
                >
                  {route.route_id}
                </span>
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                    Selected route
                  </p>
                  <h2
                    id="selected-route-heading"
                    className="mt-0.5 break-words text-lg font-semibold tracking-[-0.01em] text-foreground"
                  >
                    Route {route.route_id}
                    {route.label ? ` — ${route.label}` : ''}
                  </h2>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {isRecommended && (
                      <span className="inline-flex items-center rounded-md border border-primary/30 bg-soft px-1.5 py-0.5 text-[10px] font-semibold leading-4 text-primary-text">
                        Recommended
                      </span>
                    )}
                    <span
                      className="inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-4 wr-risk-badge"
                      style={cssVars({
                        '--risk-color': riskColor(worstRisk),
                      })}
                    >
                      <span
                        aria-hidden="true"
                        className="inline-block h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: riskColor(worstRisk) }}
                      />
                      {hasRiskData
                        ? `Worst risk: ${riskLabel(worstRisk)}`
                        : 'Risk: Unavailable'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="min-w-0 rounded-lg border border-border bg-surface/60 px-3 py-2.5">
                <dt className={microLabel}>Duration</dt>
                <dd className="mt-1 break-words text-[13px] font-semibold leading-4 tabular-nums text-foreground">
                  {formatDuration(route.duration_minutes)}
                </dd>
              </div>
              <div className="min-w-0 rounded-lg border border-border bg-surface/60 px-3 py-2.5">
                <dt className={microLabel}>Miles</dt>
                <dd className="mt-1 break-words text-[13px] font-semibold leading-4 tabular-nums text-foreground">
                  {formatNumber(route.distance_miles, 1)} mi
                </dd>
              </div>
              <div className="min-w-0 rounded-lg border border-border bg-surface/60 px-3 py-2.5">
                <dt className={microLabel}>Average risk</dt>
                <dd
                  className="mt-1 break-words text-[13px] font-semibold leading-4 tabular-nums"
                  style={{ color: hasRiskData ? undefined : riskColor(null) }}
                >
                  {hasRiskData && metrics.average_risk !== null
                    ? metrics.average_risk.toFixed(2)
                    : 'Unavailable'}
                </dd>
              </div>
              <div className="min-w-0 rounded-lg border border-border bg-surface/60 px-3 py-2.5">
                <dt className={microLabel}>Checkpoints</dt>
                <dd className="mt-1 break-words text-[13px] font-semibold leading-4 tabular-nums text-foreground">
                  {route.checkpoints.length}
                </dd>
              </div>
            </dl>

            {!metrics.complete && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-border bg-surface p-3">
                <AlertTriangle
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0"
                  style={{ color: riskColor(null) }}
                />
                <p className="text-[11px] leading-5 text-muted">
                  Incomplete route: weather data is unavailable at{' '}
                  {metrics.unavailable_checkpoint_count} of{' '}
                  {metrics.checkpoint_count} checkpoints. Average risk and
                  risk-level miles are unavailable, and this route cannot be
                  recommended.
                </p>
              </div>
            )}

            {planData.routes.length > 1 && (
              <div className="mt-4 border-t border-border pt-4">
                <p
                  id="weather-route-selector-label"
                  className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted"
                >
                  Select a route to inspect
                </p>
                <div
                  role="group"
                  aria-labelledby="weather-route-selector-label"
                  className="mt-2 flex flex-wrap gap-2"
                >
                  {planData.routes.map((option, index) => {
                    const active =
                      option.route_id ===
                      (selectedRouteId ?? selectedRoute.route_id)
                    const optionColor = routeLineColor(
                      index,
                      planData.recommended_route_id === option.route_id,
                    )
                    return (
                      <button
                        key={option.route_id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedRouteId(option.route_id)}
                        className={`inline-flex min-h-11 min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                          active
                            ? 'border-primary bg-soft text-primary-text'
                            : 'border-border bg-field text-foreground hover:border-primary/40 hover:bg-soft/50'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="inline-block h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: optionColor }}
                        />
                        <span className="break-words">
                          Route {option.route_id}
                          {option.label ? ` — ${option.label}` : ''}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5">
            <SelectedRouteWeatherHighlights route={route} timeZone={timeZone} />
          </section>

          <WorstCheckpoints
            route={route}
            originLabel={planData.origin.label}
            destinationLabel={planData.destination.label}
            timeZone={timeZone}
          />

          <RiskByDistanceChart route={route} />

          <WindSpeedChart route={route} />

          <section
            aria-labelledby="weather-checkpoints-heading"
            className="rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                  Checkpoint details
                </p>
                <h2
                  id="weather-checkpoints-heading"
                  className="mt-0.5 text-base font-semibold tracking-[-0.01em] text-foreground"
                >
                  Route {route.route_id} checkpoints
                </h2>
              </div>
              <p className="text-[10px] text-muted">
                {route.checkpoints.length} checkpoint
                {route.checkpoints.length === 1 ? '' : 's'} · Times in{' '}
                {timeZone}
              </p>
            </div>

            {route.checkpoints.length === 0 ? (
              <p className="mt-4 rounded-xl border border-border bg-surface p-4 text-[11px] leading-5 text-muted">
                No checkpoints were returned for this route.
              </p>
            ) : (
              <ol
                aria-label="Weather details checkpoints"
                className="mt-3 divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface/50"
              >
                {route.checkpoints.map((checkpoint) => (
                  <CheckpointRow
                    key={checkpoint.index}
                    checkpoint={checkpoint}
                    data={planData}
                    timeZone={timeZone}
                  />
                ))}
              </ol>
            )}

            <p className="mt-3 flex items-start gap-1.5 text-[10px] leading-4 text-muted">
              <Route
                aria-hidden="true"
                className="mt-0.5 h-3 w-3 shrink-0 text-primary-text"
              />
              Checkpoint ETAs use your local timezone ({timeZone}). Risk reasons
              and load-rule effects are reported by the backend.
            </p>
          </section>
        </div>
      </div>
    </main>
  )
}
