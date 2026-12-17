import type { ReactNode } from 'react'
import {
  AlertTriangle,
  Clock3,
  Info,
  ListChecks,
  Route,
  Scale,
} from 'lucide-react'

function GuideSection({
  id,
  eyebrow,
  title,
  children,
}: {
  id: string
  eyebrow: string
  title: string
  children: ReactNode
}) {
  return (
    <section
      aria-labelledby={id}
      className="rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-6"
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
        {eyebrow}
      </p>
      <h2
        id={id}
        className="mt-0.5 text-lg font-semibold tracking-[-0.01em] text-foreground"
      >
        {title}
      </h2>
      <div className="mt-3 space-y-3 text-[12px] leading-5 text-muted">
        {children}
      </div>
    </section>
  )
}

function BulletList({ items }: { items: readonly ReactNode[] }) {
  return (
    <ul className="space-y-2">
      {items.map((item, index) => (
        <li key={index} className="flex items-start gap-2">
          <span
            aria-hidden="true"
            className="mt-2 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
          />
          <span className="min-w-0 break-words">{item}</span>
        </li>
      ))}
    </ul>
  )
}

const THRESHOLD_ROWS = [
  {
    metric: 'Wind (mph)',
    low: '< 25',
    moderate: '25 to < 35',
    high: '35 to < 45',
    severe: '45 to < 55',
    noTravel: '≥ 55',
  },
  {
    metric: 'Rain (in/hr)',
    low: '< 0.10',
    moderate: '0.10 to < 0.25',
    high: '0.25 to < 0.50',
    severe: '0.50 to 1.00',
    noTravel: '> 1.00',
  },
  {
    metric: 'Snow (in/hr)',
    low: '< 0.5',
    moderate: '0.5 to < 1.0',
    high: '1.0 to < 2.0',
    severe: '2.0 to 3.0',
    noTravel: '> 3.0',
  },
] as const

export function RoutingGuidePage() {
  return (
    <main className="min-h-0 flex-1 overflow-y-auto bg-background">
      <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
        <header className="mb-6">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            Routing Guide
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-3xl">
            How WeatherRoute builds and ranks routes
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
            This reference describes the rules implemented by the Django
            backend. WeatherRoute displays the backend’s route, risk, and
            recommendation results; it does not recalculate them in the
            browser.
          </p>
        </header>

        <div className="space-y-4">
          <GuideSection
            id="guide-route-generation"
            eyebrow="Route generation"
            title="How the three routes are made"
          >
            <div className="flex items-start gap-3 rounded-xl border border-border bg-surface/60 p-3">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-soft text-primary-text">
                <Route aria-hidden="true" className="h-4 w-4" />
              </span>
              <p>
                Places are resolved through openrouteservice and routes are
                requested with the <strong>driving-hgv</strong> profile. The
                vehicle weight sent to openrouteservice is the entered load
                plus a <strong>35,000 lb</strong> base truck weight, converted
                to metric tonnes.
              </p>
            </div>
            <BulletList
              items={[
                <>
                  <strong>Route A — Direct</strong> is the direct
                  origin-to-destination route.
                </>,
                <>
                  <strong>Routes B and C</strong> are left and right
                  alternatives created with a waypoint offset perpendicular to
                  the direct route’s midpoint. First-pass offsets are 2%, 4%,
                  7%, 12%, 20%, and 30% of the direct distance, clamped between
                  1.5 km and 150 km. Waypoints are snapped to a road within a
                  25 km radius.
                </>,
                <>
                  A candidate is accepted only when its duration is at most{' '}
                  <strong>1.4×</strong> the direct route, it has no
                  out-and-back waypoint spur (spur ratio below 0.5), and its
                  overlap with every accepted route is below <strong>90%</strong>{' '}
                  (sampled every 1 km with a 1 km match threshold).
                </>,
                <>
                  If fewer than three routes are accepted, the backend retries
                  the first-pass candidates under a <strong>1.8×</strong>{' '}
                  duration limit without making new routing calls, then tries
                  waypoints at one-third and two-thirds of the direct route
                  with offsets of 6%, 12%, 22%, and 32%. Accepted second-pass
                  routes are labeled <strong>Longer left alternative</strong>{' '}
                  or <strong>Longer right alternative</strong>.
                </>,
                <>
                  Each request is capped at <strong>14 openrouteservice
                  calls</strong> and at most 12 candidate directions. The
                  result is up to three routes; if candidates are rejected,
                  fewer routes are returned and the planner shows route notes.
                </>,
              ]}
            />
          </GuideSection>

          <GuideSection
            id="guide-risk-thresholds"
            eyebrow="Risk classification"
            title="Weather risk thresholds"
          >
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[640px] border-collapse text-left text-[11px] leading-4">
                <caption className="sr-only">
                  Weather risk thresholds by metric and risk level
                </caption>
                <thead className="bg-surface text-[10px] uppercase tracking-[0.08em] text-muted">
                  <tr>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Metric
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Low
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Moderate
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      High
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      Severe
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">
                      No Travel
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card text-foreground">
                  {THRESHOLD_ROWS.map((row) => (
                    <tr key={row.metric}>
                      <th
                        scope="row"
                        className="whitespace-nowrap px-3 py-2.5 font-semibold text-foreground"
                      >
                        {row.metric}
                      </th>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">
                        {row.low}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">
                        {row.moderate}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">
                        {row.high}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">
                        {row.severe}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">
                        {row.noTravel}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <BulletList
              items={[
                <>
                  Rain is the sum of Open-Meteo rain and showers and is rounded
                  to <strong>three decimal places</strong> before thresholds
                  are checked. Snow is checked directly in inches per hour.
                  Severe bands include the upper bound (rain at exactly 1.00
                  in/hr and snow at exactly 3.0 in/hr are Severe; anything
                  above is No Travel).
                </>,
                <>
                  Overall risk for a checkpoint or a heatmap hour is the{' '}
                  <strong>highest component risk</strong> among wind, rain,
                  and snow. The risk reason lists every component tied at that
                  highest level.
                </>,
                <>
                  Missing, non-numeric, non-finite, or negative weather values
                  produce <strong>Unavailable</strong> with no risk level.
                  Unavailable is never classified as Low.
                </>,
                <>
                  The same risk function is used for checkpoints and every
                  heatmap hour. A route with any unavailable checkpoint is
                  incomplete and is excluded from ranking and recommendation.
                </>,
              ]}
            />
          </GuideSection>

          <GuideSection
            id="guide-load-rules"
            eyebrow="Vehicle load"
            title="Load rules only raise risk"
          >
            <div className="flex items-start gap-3 rounded-xl border border-border bg-surface/60 p-3">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-soft text-primary-text">
                <Scale aria-hidden="true" className="h-4 w-4" />
              </span>
              <p>
                Load rules are applied after the weather-component maximum.
                They can raise the risk level but never lower it. When a rule
                changes the level, the backend marks{' '}
                <code className="rounded bg-card px-1 py-0.5 text-[11px] text-foreground">
                  load_rule_applied
                </code>{' '}
                and appends the load-rule effect to the risk reason.
              </p>
            </div>
            <BulletList
              items={[
                <>
                  Wind <strong>55 mph or higher</strong> requires{' '}
                  <strong>No Travel</strong> regardless of load.
                </>,
                <>
                  Wind <strong>45 to under 55 mph</strong> with a load{' '}
                  <strong>greater than 30,000 lb</strong> raises risk to{' '}
                  <strong>No Travel</strong>. A load of exactly 30,000 lb does
                  not trigger this rule.
                </>,
                <>
                  Wind <strong>35 to under 45 mph</strong> with a load{' '}
                  <strong>greater than 40,000 lb</strong> raises risk to{' '}
                  <strong>Severe</strong>. A load of exactly 40,000 lb does not
                  trigger this rule.
                </>,
                <>
                  The load entered in the planner is cargo load weight in
                  pounds. It must be a finite number greater than 0 lb; the
                  35,000 lb base truck weight is added separately only when
                  calling openrouteservice.
                </>,
              ]}
            />
          </GuideSection>

          <GuideSection
            id="guide-ranking"
            eyebrow="Ranking & recommendation"
            title="Ranking order and recommendation outcomes"
          >
            <div className="flex items-start gap-3 rounded-xl border border-border bg-surface/60 p-3">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-soft text-primary-text">
                <ListChecks aria-hidden="true" className="h-4 w-4" />
              </span>
              <p>
                Only complete routes are ranked. Complete routes are sorted in
                ascending order by the following keys, in this exact order:
              </p>
            </div>
            <ol className="list-decimal space-y-2 pl-5 marker:font-semibold marker:text-primary-text">
              <li>
                <strong>No Travel miles</strong> — fewer is better.
              </li>
              <li>
                <strong>Severe miles</strong> — fewer is better.
              </li>
              <li>
                <strong>High miles</strong> — fewer is better.
              </li>
              <li>
                <strong>Distance-weighted average risk</strong> — Low = 0,
                Moderate = 1, High = 2, Severe = 3, No Travel = 4, weighted by
                each checkpoint’s owned miles.
              </li>
              <li>
                <strong>Duration</strong> — shorter duration in seconds wins.
              </li>
              <li>
                <strong>Route ID</strong> — deterministic tie-breaker (A before
                B before C).
              </li>
            </ol>
            <BulletList
              items={[
                <>
                  Risk-level miles are rounded to whole miles and average risk
                  is rounded half-up to two decimal places before ranking.
                </>,
                <>
                  <strong>No complete routes:</strong> the backend returns the{' '}
                  <code className="rounded bg-card px-1 py-0.5 text-[11px] text-foreground">
                    no_complete_route
                  </code>{' '}
                  outcome and recommends no route.
                </>,
                <>
                  <strong>Every complete route has No Travel miles:</strong> the
                  backend returns{' '}
                  <code className="rounded bg-card px-1 py-0.5 text-[11px] text-foreground">
                    delay_departure
                  </code>{' '}
                  and recommends no route.
                </>,
                <>
                  Otherwise the top-ranked complete route is recommended. The
                  reason compares the winner with the runner-up on the first
                  ranking key that differs.
                </>,
              ]}
            />
          </GuideSection>

          <GuideSection
            id="guide-sampling"
            eyebrow="Sampling & forecast"
            title="Checkpoints, weather timing, and the heatmap"
          >
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-border bg-surface/60 p-3">
                <p className="flex items-center gap-2 text-[11px] font-semibold text-foreground">
                  <Route
                    aria-hidden="true"
                    className="h-4 w-4 text-primary-text"
                  />
                  Checkpoints and ETAs
                </p>
                <p className="mt-2">
                  Checkpoints are placed at the chosen interval (10, 25, or 50
                  miles) plus the destination. ETAs come from openrouteservice
                  step durations. Each checkpoint owns half the distance to its
                  neighbors, so owned miles sum to the route length and drive
                  risk-mile totals and average risk.
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface/60 p-3">
                <p className="flex items-center gap-2 text-[11px] font-semibold text-foreground">
                  <Clock3
                    aria-hidden="true"
                    className="h-4 w-4 text-primary-text"
                  />
                  Weather timing
                </p>
                <p className="mt-2">
                  Open-Meteo provides hourly forecast values. Wind uses the
                  nearest hour (half-up rounding); rain and snow use the
                  preceding-hour total ending at the requested timestamp. A
                  missing value or a time outside the forecast stays
                  unavailable and is never replaced with zero.
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface/60 p-3">
                <p className="flex items-center gap-2 text-[11px] font-semibold text-foreground">
                  <AlertTriangle
                    aria-hidden="true"
                    className="h-4 w-4 text-primary-text"
                  />
                  Heatmap sampling
                </p>
                <p className="mt-2">
                  Corridor points are sampled every 25 miles along each route at
                  the center and at lateral bands of ±12.5 and ±25 miles.
                  Points within 2 miles are deduplicated while keeping every
                  route ID that touches them, and the result is capped at 80
                  points using deterministic even selection. The heatmap covers
                  departure +0 through +48 hours (49 hourly offsets).
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface/60 p-3">
                <p className="flex items-center gap-2 text-[11px] font-semibold text-foreground">
                  <Info
                    aria-hidden="true"
                    className="h-4 w-4 text-primary-text"
                  />
                  Forecast window
                </p>
                <p className="mt-2">
                  The forecast request starts at the current UTC hour and ends
                  at the later of the last route ETA and departure + 48 hours.
                  Open-Meteo provides at most 16 days (384 hours) from now, so
                  trips that need a longer window are rejected with an error.
                </p>
              </div>
            </div>
          </GuideSection>

          <GuideSection
            id="guide-limitations"
            eyebrow="Limitations"
            title="What the planner does not know"
          >
            <BulletList
              items={[
                <>
                  Routes use openrouteservice’s HGV profile with a weight
                  restriction only. Height, width, length, hazmat, and other
                  vehicle restrictions are not sent.
                </>,
                <>
                  The planner does not model live traffic, road closures,
                  construction, chain controls, or real-time incidents.
                </>,
                <>
                  Weather is hourly forecast data, not road-surface
                  observations. Missing forecast data makes a checkpoint or
                  heatmap hour unavailable, and a route with any unavailable
                  checkpoint cannot be ranked or recommended.
                </>,
                <>
                  Route generation is best-effort within the 14-call limit and
                  may return fewer than three routes. Map geometry in the
                  response is simplified for display (25 m tolerance); all
                  calculations use the original openrouteservice geometry.
                </>,
                <>
                  Route results are cached in-process for up to 1 hour and
                  weather results for up to 30 minutes. These caches are
                  best-effort and not shared across server workers.
                </>,
              ]}
            />
          </GuideSection>
        </div>
      </div>
    </main>
  )
}
