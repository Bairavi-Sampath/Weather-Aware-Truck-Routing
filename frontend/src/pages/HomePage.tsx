import { BookOpen, ChevronRight, Route } from 'lucide-react'

import { HomeDecisionBanner } from '../components/HomeDecisionBanner'
import { navigateToPage } from '../lib/hashRoute'
import { EXAMPLE_TRIPS, formatNumber } from '../lib/planForm'
import { useTripState } from '../state/TripContext'

export function HomePage() {
  const { applyExampleTrip, loading } = useTripState()

  return (
    <main className="min-h-0 flex-1 overflow-y-auto bg-background">
      <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 sm:py-5">
        <section
          aria-labelledby="home-heading"
          className="rounded-xl border border-border bg-card px-4 py-3.5 shadow-[var(--shadow-card)] sm:px-5 sm:py-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h1
                id="home-heading"
                className="text-xl font-semibold leading-tight tracking-[-0.02em] text-foreground sm:text-2xl"
              >
                Truck Dispatch Overview
              </h1>
              <p className="mt-1 max-w-2xl text-[12px] leading-5 text-muted sm:text-[13px]">
                Weather-aware HGV routing with route comparisons, checkpoint
                ETAs, and weather risk context for dispatch.
              </p>
            </div>

            <a
              href="#/guide"
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-field px-3 py-2 text-xs font-semibold text-foreground transition hover:border-primary/40 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <BookOpen aria-hidden="true" className="h-4 w-4" />
              Routing Guide
            </a>
          </div>
        </section>

        <HomeDecisionBanner />

        <section aria-labelledby="home-examples-heading" className="mt-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-0.5">
            <h2
              id="home-examples-heading"
              className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted"
            >
              Example Trips
            </h2>
            <p className="text-[10px] leading-4 text-muted">
              Loads the planner form only — no request until you submit.
            </p>
          </div>

          <div className="mt-1.5 grid gap-1.5 sm:grid-cols-3">
            {EXAMPLE_TRIPS.map((trip) => (
              <button
                key={trip.id}
                type="button"
                disabled={loading}
                onClick={() => {
                  applyExampleTrip(trip)
                  navigateToPage('planner')
                }}
                className="group flex min-h-11 min-w-0 items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2 text-left transition hover:border-primary/40 hover:bg-soft/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-primary-text">
                  <Route aria-hidden="true" className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-[11px] font-semibold leading-4 text-foreground">
                    {trip.origin.label}
                    <span aria-hidden="true" className="px-1 text-muted">
                      →
                    </span>
                    {trip.destination.label}
                  </span>
                  <span className="mt-0.5 block break-words text-[10px] leading-4 text-muted">
                    {formatNumber(Number(trip.loadInput), 0)} lb · every{' '}
                    {trip.interval} mi
                  </span>
                </span>
                <ChevronRight
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-foreground"
                />
              </button>
            ))}
          </div>
        </section>
      </div>
    </main>
  )
}
