import { useMemo, type CSSProperties } from 'react'
import { AlertTriangle } from 'lucide-react'

import type { PlanResponse } from '../lib/api'
import { formatDuration, riskColor } from '../lib/mapDisplay'
import { formatNumber, riskLabel } from '../lib/planForm'
import { recommendationSummary } from '../lib/planSummary'
import { plainLanguageWarnings } from '../lib/warnings'
import { DrivingSafetyInstructions } from './DrivingSafetyInstructions'
import { RouteRecommendationCards } from './RouteRecommendationCards'
import { RouteWeatherSummary } from './RouteWeatherSummary'

interface PlanResultsProps {
  data: PlanResponse
  selectedRouteId: string | null
  onSelectRoute: (routeId: string) => void
  timeZone: string
}

const microLabel =
  'text-[9px] font-semibold uppercase tracking-[0.12em] text-muted'

function cssVars(vars: Record<string, string>): CSSProperties {
  return vars as CSSProperties
}

function RecommendationPanel({ data }: { data: PlanResponse }) {
  const { recommendation } = data
  const summary = recommendationSummary(data)
  const { recommendedRoute, worstRisk } = summary

  return (
    <section
      aria-labelledby="recommendation-heading"
      className="wr-status-panel overflow-hidden rounded-xl border shadow-[var(--shadow-card)]"
      style={cssVars({ '--status-color': summary.statusColor })}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
          Recommendation
        </p>
        <span className="wr-status-badge inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold leading-4">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: summary.statusColor }}
          />
          {summary.badgeLabel}
        </span>
      </div>

      <div className="p-4">
        <h2
          id="recommendation-heading"
          className="break-words text-base font-semibold tracking-[-0.01em] text-foreground"
        >
          {summary.title}
        </h2>
        <p className="mt-1.5 break-words text-xs leading-5 text-muted">
          {recommendation.reason}
        </p>

        {recommendedRoute && (
          <dl className="mt-3 grid grid-cols-3 divide-x divide-border overflow-hidden rounded-lg border border-border bg-surface/70">
            <div className="min-w-0 px-3 py-2.5">
              <dt className={microLabel}>Total duration</dt>
              <dd className="mt-1 break-words text-[13px] font-semibold leading-4 tabular-nums text-foreground">
                {formatDuration(recommendedRoute.duration_minutes)}
              </dd>
            </div>
            <div className="min-w-0 px-3 py-2.5">
              <dt className={microLabel}>Total miles</dt>
              <dd className="mt-1 break-words text-[13px] font-semibold leading-4 tabular-nums text-foreground">
                {formatNumber(recommendedRoute.distance_miles, 1)} mi
              </dd>
            </div>
            <div className="min-w-0 px-3 py-2.5">
              <dt className={microLabel}>Worst risk</dt>
              <dd className="mt-1 flex items-center gap-1.5 text-[13px] font-semibold leading-4 text-foreground">
                <span
                  aria-hidden="true"
                  className="inline-block h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: riskColor(worstRisk) }}
                />
                <span
                  className="break-words"
                  style={worstRisk ? undefined : { color: riskColor(null) }}
                >
                  {riskLabel(worstRisk)}
                </span>
              </dd>
            </div>
          </dl>
        )}
      </div>
    </section>
  )
}

export function PlanResults({
  data,
  selectedRouteId,
  onSelectRoute,
  timeZone,
}: PlanResultsProps) {
  const selectedRoute =
    data.routes.find((route) => route.route_id === selectedRouteId) ??
    data.routes.find(
      (route) => route.route_id === data.recommended_route_id,
    ) ??
    data.routes[0] ??
    null
  const warnings = useMemo(
    () => plainLanguageWarnings(data.warnings),
    [data.warnings],
  )

  return (
    <div className="space-y-3">
      <RecommendationPanel data={data} />

      {warnings.length > 0 && (
        <section
          aria-labelledby="warnings-heading"
          className="rounded-xl border border-warning/30 bg-warning/[0.06] p-3.5"
        >
          <div className="flex items-start gap-2.5">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-warning/10 text-warning-text">
              <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <h2
                id="warnings-heading"
                className="text-[10px] font-semibold uppercase tracking-[0.14em] text-warning-text"
              >
                Route notes
              </h2>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[10px] leading-4 text-warning-text/90">
                {warnings.map((warning, index) => (
                  <li key={`${index}-${warning}`} className="break-words">
                    {warning}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      <RouteRecommendationCards
        data={data}
        selectedRouteId={selectedRouteId}
        onSelectRoute={onSelectRoute}
        timeZone={timeZone}
      />

      {selectedRoute ? (
        <>
          <DrivingSafetyInstructions
            data={data}
            route={selectedRoute}
            timeZone={timeZone}
          />
          <RouteWeatherSummary
            data={data}
            route={selectedRoute}
            timeZone={timeZone}
          />
        </>
      ) : (
        <section
          aria-label="Selected route guidance"
          className="rounded-xl border border-dashed border-border-strong bg-card/60 p-4"
        >
          <h2 className="text-sm font-semibold text-foreground">
            Driving and weather guidance
          </h2>
          <p className="mt-1 text-[11px] leading-5 text-muted">
            Select a route to see driving and safety instructions and the
            upcoming checkpoint weather summary.
          </p>
        </section>
      )}
    </div>
  )
}
