import { useEffect, useRef } from 'react'
import { AlertTriangle, Check, Sparkles } from 'lucide-react'

import { MapBottomOverlay } from '../components/MapBottomOverlay'
import { PlanResults } from '../components/PlanResults'
import { TripMap } from '../components/TripMap'
import { TripPlanForm } from '../components/TripPlanForm'
import { ApiError } from '../lib/api'
import { useTripState } from '../state/TripContext'

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return 'Could not plan the trip. Please try again.'
}

function retryWaitHint(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.retryAfter) return null
  const seconds = Number(error.retryAfter)
  if (Number.isFinite(seconds) && seconds > 0) {
    return `Wait about ${Math.ceil(seconds)} seconds before trying again.`
  }
  return 'Wait a moment before trying again.'
}

export function DashboardPage() {
  const {
    origin,
    destination,
    planState,
    selectedRouteId,
    selectedHour,
    timeZone,
    planData,
    showSummary,
    trackingRouteId,
    livePosition,
    followLivePosition,
    setSelectedRouteId,
    setSelectedHour,
    startTracking,
    stopTracking,
    setLivePosition,
    setFollowLivePosition,
    runPlan,
  } = useTripState()
  const statusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (planState.status !== 'loading' && planState.status !== 'error') return
    statusRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [planState.status])

  const waitHint =
    planState.status === 'error' ? retryWaitHint(planState.error) : null

  return (
    <main
      aria-labelledby="dashboard-heading"
      className="flex min-h-0 flex-1 flex-col bg-background"
    >
      <header className="shrink-0 border-b border-border bg-background px-4 py-3 sm:px-6">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            Truck Dispatch Overview
          </p>
          <h1
            id="dashboard-heading"
            className="text-xl font-semibold leading-tight tracking-[-0.02em] text-foreground sm:text-2xl"
          >
            Dashboard
          </h1>
          <p className="text-[12px] leading-5 text-muted">
            Plan safer journeys with weather-aware route risk insights.
          </p>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:grid lg:min-h-0 lg:grid-cols-[480px_minmax(0,1fr)] xl:grid-cols-[540px_minmax(0,1fr)]">
        <section
          aria-label="Interactive route and weather risk map"
          className="order-1 flex w-full min-w-0 flex-col border-b border-border bg-map lg:order-2 lg:h-full lg:min-h-0 lg:border-b-0"
        >
          <div className="h-[55vh] min-h-[220px] w-full min-w-0 shrink-0 lg:h-auto lg:min-h-0 lg:flex-1">
            <TripMap
              data={planData}
              origin={origin}
              destination={destination}
              selectedRouteId={selectedRouteId}
              selectedHour={selectedHour}
              timeZone={timeZone}
              layoutKey={showSummary ? 'summary' : 'form'}
              livePosition={livePosition}
              followLivePosition={followLivePosition}
              onSelectRoute={setSelectedRouteId}
            />
          </div>

          <MapBottomOverlay
            data={planData}
            selectedHour={selectedHour}
            onSelectedHourChange={setSelectedHour}
            timeZone={timeZone}
          />
        </section>

        <aside className="order-2 flex w-full min-w-0 flex-col bg-sidebar lg:order-1 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:border-r lg:border-border">
          <div className="mx-auto w-full max-w-[540px] flex-1 space-y-3 p-4 sm:p-5">
            <TripPlanForm />

            {planState.status === 'idle' && (
              <section
                aria-labelledby="empty-plan-heading"
                className="rounded-xl border border-dashed border-border-strong bg-card/60 p-4"
              >
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-soft text-primary-text">
                    <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                  </span>
                  <h2
                    id="empty-plan-heading"
                    className="text-sm font-semibold text-foreground"
                  >
                    Start planning
                  </h2>
                </div>
                <p className="mt-2 text-[11px] leading-5 text-muted">
                  Choose an example trip or enter an origin and destination to
                  compare routes, weather risk, and the 48-hour forecast
                  heatmap.
                </p>
                <ul className="mt-3 space-y-1.5">
                  {[
                    'Route comparison with risk-mile breakdown',
                    'Driving guidance for the selected route',
                    'Upcoming checkpoint weather summary and forecast heatmap',
                  ].map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-2 text-[11px] leading-4 text-muted"
                    >
                      <Check
                        aria-hidden="true"
                        className="mt-0.5 h-3 w-3 shrink-0 text-success"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {planState.status === 'loading' && (
              <section
                ref={statusRef}
                role="status"
                aria-live="polite"
                aria-busy="true"
                className="rounded-xl border border-border bg-card p-4"
              >
                <div className="flex items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 h-4 w-4 shrink-0 motion-safe:animate-spin rounded-full border-2 border-primary border-t-transparent"
                  />
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-foreground">
                      Planning your trip…
                    </h2>
                    <p className="mt-1 text-[11px] leading-5 text-muted">
                      Finding truck routes, checking weather along the corridor,
                      and calculating risk. The free-tier server may be waking
                      up, so the first request can take up to a minute.
                    </p>
                    <p className="mt-1.5 text-[10px] leading-4 text-muted">
                      The form is locked while planning.
                    </p>
                  </div>
                </div>
                <div aria-hidden="true" className="mt-3 space-y-1.5">
                  <div className="h-1.5 w-3/4 motion-safe:animate-pulse rounded-full bg-surface" />
                  <div className="h-1.5 w-1/2 motion-safe:animate-pulse rounded-full bg-surface" />
                </div>
              </section>
            )}

            {planState.status === 'error' && (
              <section
                ref={statusRef}
                role="alert"
                className="rounded-xl border border-danger/30 bg-danger/[0.04] p-4"
              >
                <div className="flex items-start gap-3">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-danger/10 text-danger-text">
                    <AlertTriangle aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold text-danger-text">
                      Could not plan the trip
                    </h2>
                    <p className="mt-1.5 break-words text-[11px] leading-5 text-foreground">
                      {errorMessage(planState.error)}
                    </p>
                    {waitHint && (
                      <p className="mt-1.5 text-[11px] leading-5 text-danger-text">
                        {waitHint}
                      </p>
                    )}
                    <p className="mt-2 text-[10px] leading-4 text-muted">
                      If the server was asleep, wait a moment, then choose
                      Retry. Check the form fields above for any missing
                      details.
                    </p>
                    <button
                      type="button"
                      onClick={runPlan}
                      className="mt-3 inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                    >
                      Retry
                    </button>
                  </div>
                </div>
              </section>
            )}

            {planState.status === 'success' && (
              <PlanResults
                key={planState.data.generated_at}
                data={planState.data}
                selectedRouteId={selectedRouteId}
                trackingRouteId={trackingRouteId}
                livePosition={livePosition}
                followLivePosition={followLivePosition}
                onSelectRoute={setSelectedRouteId}
                onStartTracking={startTracking}
                onStopTracking={stopTracking}
                onLivePositionChange={setLivePosition}
                onFollowChange={setFollowLivePosition}
                timeZone={timeZone}
              />
            )}
          </div>
        </aside>
      </div>
    </main>
  )
}
