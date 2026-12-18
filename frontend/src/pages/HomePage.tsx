import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  CloudLightning,
  CloudSunRain,
  Route,
  ShieldAlert,
} from 'lucide-react'

import { HomeDecisionBanner } from '../components/HomeDecisionBanner'
import { navigateToPage } from '../lib/hashRoute'
import {
  RISK_COLORS,
  RISK_LEVELS,
  UNAVAILABLE_COLOR,
} from '../lib/mapDisplay'
import { EXAMPLE_TRIPS, formatNumber } from '../lib/planForm'
import { useTripState } from '../state/TripContext'

const CAPABILITIES = [
  {
    title: 'Compare HGV routes',
    description:
      'Generate and compare up to three alternative truck routes using distance, estimated travel time and weather-risk exposure.',
    Icon: Route,
  },
  {
    title: 'Inspect checkpoint weather',
    description:
      'Explore estimated arrival times, wind speed, rainfall, snowfall and risk explanations at individual route checkpoints.',
    Icon: CloudSunRain,
  },
  {
    title: 'Scrub the corridor forecast',
    description:
      'Explore how weather risk changes along the route using an interactive 0–48-hour forecast heatmap.',
    Icon: CloudLightning,
  },
] as const

const RISK_REFERENCE: readonly { label: string; color: string }[] = [
  ...RISK_LEVELS.map((level) => ({
    label: level,
    color: RISK_COLORS[level],
  })),
  { label: 'Unavailable', color: UNAVAILABLE_COLOR },
]

const LOAD_RULES = [
  'Wind ≥55 mph → No Travel, regardless of load.',
  'Wind 45–54 mph + load >30,000 lb → No Travel.',
  'Wind 35–44 mph + load >40,000 lb → Severe.',
] as const

export function HomePage() {
  const { applyExampleTrip, loading } = useTripState()

  return (
    <main className="min-h-0 flex-1 overflow-y-auto bg-background">
      <div className="mx-auto w-full max-w-6xl px-4 py-4 sm:px-6 sm:py-5">
        <section
          aria-labelledby="home-heading"
          className="rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5"
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
            <div className="min-w-0 max-w-3xl">
              <h1
                id="home-heading"
                className="text-[26px] font-semibold leading-[1.1] tracking-[-0.03em] text-foreground sm:text-[30px] lg:text-[32px]"
              >
                Plan truck routes around the weather.
              </h1>
              <p className="mt-2 max-w-2xl text-[13px] leading-5 text-muted sm:text-sm sm:leading-6">
                Compare alternative HGV routes, evaluate weather risks and
                identify safer journeys using weather-aware route intelligence.
              </p>
            </div>

            <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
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

        <HomeDecisionBanner />

        <section aria-labelledby="home-examples-heading" className="mt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2
              id="home-examples-heading"
              className="text-[15px] font-semibold tracking-[-0.01em] text-foreground"
            >
              Example Trips
            </h2>
            <p className="text-[11px] leading-4 text-muted">
              Loads the planner form only. No planning request is made until
              you submit.
            </p>
          </div>

          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {EXAMPLE_TRIPS.map((trip) => (
              <button
                key={trip.id}
                type="button"
                disabled={loading}
                onClick={() => {
                  applyExampleTrip(trip)
                  navigateToPage('planner')
                }}
                className="group flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl border border-border bg-card p-3 text-left shadow-[var(--shadow-card)] transition hover:border-primary/40 hover:bg-soft/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-primary-text">
                  <Route aria-hidden="true" className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-[12px] font-semibold leading-5 text-foreground">
                    {trip.origin.label}
                    <span aria-hidden="true" className="px-1 text-muted">
                      →
                    </span>
                    {trip.destination.label}
                  </span>
                  <span className="mt-0.5 block break-words text-[10px] leading-4 text-muted">
                    Load {formatNumber(Number(trip.loadInput), 0)} lb ·
                    Checkpoints every {trip.interval} mi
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

        <section aria-labelledby="features-heading" className="mt-4">
          <h2
            id="features-heading"
            className="text-[15px] font-semibold tracking-[-0.01em] text-foreground"
          >
            Weather intelligence for safer journeys
          </h2>
          <ul className="mt-2 grid gap-2 md:grid-cols-3">
            {CAPABILITIES.map(({ title, description, Icon }) => (
              <li
                key={title}
                className="min-w-0 rounded-xl border border-border bg-card p-3.5 shadow-[var(--shadow-card)]"
              >
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-soft text-primary-text">
                    <Icon aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <h3 className="min-w-0 text-[13px] font-semibold leading-5 text-foreground">
                    {title}
                  </h3>
                </div>
                <p className="mt-2 text-[11px] leading-[1.55] text-muted">
                  {description}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section
          aria-labelledby="risk-load-rules-heading"
          className="mt-4 rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:px-5"
        >
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:gap-5">
            <div className="flex shrink-0 items-center gap-2 lg:w-40">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-soft text-primary-text">
                <ShieldAlert aria-hidden="true" className="h-3.5 w-3.5" />
              </span>
              <h2
                id="risk-load-rules-heading"
                className="text-[13px] font-semibold leading-5 text-foreground"
              >
                Risk &amp; Load Rules
              </h2>
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">
                Risk levels
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                {RISK_REFERENCE.map(({ label, color }) => (
                  <span
                    key={label}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium leading-4 text-foreground"
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    {label}
                  </span>
                ))}
              </div>
            </div>

            <div className="min-w-0 flex-[1.3]">
              <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-muted">
                Load-aware wind rules
              </p>
              <ul className="mt-1.5 space-y-1 text-[11px] leading-4 text-foreground">
                {LOAD_RULES.map((rule) => (
                  <li key={rule} className="flex items-start gap-1.5">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 inline-block h-1 w-1 shrink-0 rounded-full bg-primary"
                    />
                    <span className="min-w-0 break-words">{rule}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}
