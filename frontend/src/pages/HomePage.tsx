import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  CloudSun,
  Map,
  Route,
  ShieldAlert,
} from 'lucide-react'

import { navigateToPage } from '../lib/hashRoute'
import { EXAMPLE_TRIPS } from '../lib/planForm'
import { useTripState } from '../state/TripContext'

const FEATURES = [
  {
    title: 'Compare HGV routes',
    description:
      'See up to three truck routes with duration, mileage, risk-by-mile breakdown, and a clear recommendation.',
    Icon: Route,
  },
  {
    title: 'Inspect checkpoint weather',
    description:
      'Review each checkpoint’s ETA, wind, rain, snow, risk level, and the risk reason returned by the planner.',
    Icon: CloudSun,
  },
  {
    title: 'Scrub the corridor forecast',
    description:
      'Move the forecast slider from departure through +48 hours to see corridor heatmap risk hour by hour.',
    Icon: Map,
  },
] as const

export function HomePage() {
  const { applyExampleTrip, loading } = useTripState()

  return (
    <main className="min-h-0 flex-1 overflow-y-auto bg-background">
      <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-10 lg:py-14">
        <section
          aria-labelledby="home-heading"
          className="relative overflow-hidden rounded-2xl border border-border bg-card p-6 shadow-[var(--shadow-card)] sm:p-8 lg:p-10"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-soft opacity-80 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-accent/10 blur-3xl"
          />
          <div className="relative max-w-2xl">
            <p className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-primary-text">
              <CloudSun aria-hidden="true" className="h-3.5 w-3.5" />
              Weather-aware truck routing
            </p>
            <h1
              id="home-heading"
              className="mt-4 text-3xl font-semibold leading-[1.1] tracking-[-0.03em] text-foreground sm:text-4xl lg:text-5xl"
            >
              Plan truck routes around the weather.
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-6 text-muted sm:text-base">
              Compare up to three HGV routes, check checkpoint weather and
              risk, and review a 48-hour corridor forecast before you depart.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a
                href="#/planner"
                className="group inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-[0_1px_2px_rgb(197_138_75_/_0.28)] transition hover:bg-primary-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                Plan a trip
                <ArrowRight
                  aria-hidden="true"
                  className="h-4 w-4 transition group-hover:translate-x-0.5"
                />
              </a>
              <a
                href="#/guide"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-field px-4 py-2.5 text-sm font-semibold text-foreground transition hover:border-primary/40 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <BookOpen aria-hidden="true" className="h-4 w-4" />
                Read the routing guide
              </a>
            </div>
          </div>
        </section>

        <section aria-labelledby="features-heading" className="mt-6">
          <h2 id="features-heading" className="sr-only">
            What WeatherRoute shows
          </h2>
          <ul className="grid gap-3 md:grid-cols-3">
            {FEATURES.map(({ title, description, Icon }) => (
              <li
                key={title}
                className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-card)]"
              >
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-soft text-primary-text">
                  <Icon aria-hidden="true" className="h-4 w-4" />
                </span>
                <h3 className="mt-3 text-sm font-semibold text-foreground">
                  {title}
                </h3>
                <p className="mt-1.5 text-[12px] leading-5 text-muted">
                  {description}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section
          aria-labelledby="home-examples-heading"
          className="mt-6 rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                Example trips
              </p>
              <h2
                id="home-examples-heading"
                className="mt-0.5 text-base font-semibold tracking-[-0.01em] text-foreground"
              >
                Start from a sample lane
              </h2>
            </div>
            <p className="flex max-w-sm items-center gap-1.5 text-[11px] leading-4 text-muted">
              <ShieldAlert aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              Loads the planner form only. No trip is planned until you submit.
            </p>
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {EXAMPLE_TRIPS.map((trip) => (
              <button
                key={trip.id}
                type="button"
                disabled={loading}
                onClick={() => {
                  applyExampleTrip(trip)
                  navigateToPage('planner')
                }}
                className="group flex min-h-11 min-w-0 items-center gap-3 rounded-xl border border-border bg-surface/60 p-3 text-left transition hover:border-primary/40 hover:bg-soft/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-primary-text">
                  <Route aria-hidden="true" className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-[12px] font-semibold leading-5 text-foreground">
                    {trip.name}
                  </span>
                  <span className="mt-0.5 block text-[10px] leading-4 text-muted">
                    {trip.summary}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-foreground"
                />
              </button>
            ))}
          </div>
        </section>
      </div>
    </main>
  )
}
