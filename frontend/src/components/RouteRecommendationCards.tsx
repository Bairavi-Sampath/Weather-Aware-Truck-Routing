import { AlertTriangle, Check, ChevronRight } from 'lucide-react'

import type { PlanResponse, PlanRoute } from '../lib/api'
import {
  formatDuration,
  RISK_LEVELS,
  riskColor,
  routeLineColor,
  routeRiskMiles,
} from '../lib/mapDisplay'
import { formatLocalDateTime, formatNumber } from '../lib/planForm'

interface RouteRecommendationCardsProps {
  data: PlanResponse
  selectedRouteId: string | null
  trackingRouteId?: string | null
  onSelectRoute: (routeId: string) => void
  onStartTracking?: (routeId: string) => void
  timeZone: string
}

const microLabel =
  'text-[9px] font-semibold uppercase tracking-[0.12em] text-muted'

function RouteCard({
  route,
  index,
  data,
  selected,
  tracking,
  timeZone,
  onSelect,
  onStartTracking,
}: {
  route: PlanRoute
  index: number
  data: PlanResponse
  selected: boolean
  tracking: boolean
  timeZone: string
  onSelect: (routeId: string) => void
  onStartTracking?: (routeId: string) => void
}) {
  const rankIndex = data.ranking.indexOf(route.route_id)
  const isRecommended = data.recommended_route_id === route.route_id
  const metrics = route.metrics
  const rankLabel =
    rankIndex >= 0
      ? `Ranked #${rankIndex + 1}`
      : route.complete
        ? 'Not ranked'
        : 'Incomplete — cannot be ranked'
  const lineColor = routeLineColor(index, isRecommended)

  const hasRiskData =
    metrics.complete &&
    metrics.average_risk !== null &&
    RISK_LEVELS.some((level) => routeRiskMiles(metrics, level) > 0)
  const unavailableMiles = Math.max(
    0,
    metrics.owned_miles_total > 0
      ? metrics.owned_miles_total
      : route.distance_miles,
  )
  const barSegments = hasRiskData
    ? RISK_LEVELS.map((level) => ({
        key: level,
        miles: Math.max(0, routeRiskMiles(metrics, level)),
        color: riskColor(level),
      })).filter((segment) => segment.miles > 0)
    : [
        {
          key: 'Unavailable',
          miles: unavailableMiles > 0 ? unavailableMiles : 1,
          color: riskColor(null),
        },
      ]
  const barTotal = barSegments.reduce(
    (total, segment) => total + segment.miles,
    0,
  )
  const barLabel = hasRiskData
    ? `Risk miles: ${RISK_LEVELS.map(
        (level) =>
          `${level} ${formatNumber(routeRiskMiles(metrics, level), 0)} miles`,
      ).join(', ')}`
    : `Unavailable: ${formatNumber(unavailableMiles, 0)} miles`

  const cardStateClass = selected
    ? 'border-primary bg-soft/50 ring-2 ring-primary/20'
    : isRecommended
      ? 'border-primary/50 bg-soft/20 hover:border-primary/70 hover:bg-soft/30'
      : 'border-border bg-card hover:border-primary/40 hover:bg-surface/60'

  return (
    <button
      type="button"
      aria-pressed={selected}
      data-testid="route-recommendation-card"
      data-route-id={route.route_id}
      data-selected={String(selected)}
      data-recommended={String(isRecommended)}
      onClick={() => {
        onSelect(route.route_id)
        if (isRecommended) {
          onStartTracking?.(route.route_id)
        }
      }}
      className={`group block w-full min-w-0 rounded-xl border p-3.5 text-left shadow-[var(--shadow-card)] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${cardStateClass}`}
    >
      <span className="flex min-w-0 items-start gap-2.5">
        <span
          aria-hidden="true"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-xs font-bold"
          style={{
            borderColor: `color-mix(in srgb, ${lineColor} 40%, var(--border))`,
            backgroundColor: `color-mix(in srgb, ${lineColor} 10%, var(--card))`,
            color: lineColor,
          }}
        >
          {route.route_id}
        </span>

        <span className="min-w-0 flex-1">
          <span className="block break-words text-[13px] font-semibold leading-5 text-foreground">
            Route {route.route_id}
            {route.label ? ` — ${route.label}` : ''}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center rounded-md border border-border bg-surface/70 px-1.5 py-0.5 text-[9px] font-semibold leading-4 text-muted">
              {rankLabel}
            </span>
            {isRecommended && (
              <span className="inline-flex items-center rounded-md border border-primary/30 bg-soft px-1.5 py-0.5 text-[9px] font-semibold leading-4 text-primary-text">
                Recommended
              </span>
            )}
            {selected && (
              <span className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-card px-1.5 py-0.5 text-[9px] font-semibold leading-4 text-primary-text">
                <Check aria-hidden="true" className="h-3 w-3" />
                Selected
              </span>
            )}
          </span>
        </span>
      </span>

      <span className="mt-3 grid grid-cols-2 overflow-hidden rounded-lg border border-border bg-surface/60">
        <span className="block min-w-0 border-b border-r border-border px-2.5 py-2">
          <span className={microLabel}>Distance</span>
          <span className="mt-1 block break-words text-[12px] font-semibold leading-4 tabular-nums text-foreground">
            {formatNumber(route.distance_miles, 1)} mi
          </span>
        </span>
        <span className="block min-w-0 border-b border-border px-2.5 py-2">
          <span className={microLabel}>Duration</span>
          <span className="mt-1 block break-words text-[12px] font-semibold leading-4 tabular-nums text-foreground">
            {formatDuration(route.duration_minutes)}
          </span>
        </span>
        <span className="block min-w-0 border-b border-r border-border px-2.5 py-2">
          <span className={microLabel}>Average risk</span>
          <span
            className="mt-1 block break-words text-[12px] font-semibold leading-4 tabular-nums"
            style={{ color: hasRiskData ? undefined : riskColor(null) }}
          >
            {hasRiskData && metrics.average_risk !== null
              ? metrics.average_risk.toFixed(2)
              : 'Unavailable'}
          </span>
        </span>
        <span className="block min-w-0 border-b border-border px-2.5 py-2">
          <span className={microLabel}>Checkpoints</span>
          <span className="mt-1 block break-words text-[12px] font-semibold leading-4 tabular-nums text-foreground">
            {formatNumber(route.checkpoint_count, 0)}
          </span>
        </span>
        <span className="col-span-2 block min-w-0 px-2.5 py-2">
          <span className={microLabel}>Estimated arrival</span>
          <span className="mt-1 block break-words text-[12px] font-semibold leading-4 tabular-nums text-foreground">
            {formatLocalDateTime(route.last_eta_utc, { timeZone })}
          </span>
        </span>
      </span>

      <span className="mt-2.5 block">
        <span className="flex items-baseline justify-between gap-2">
          <span className={microLabel}>Risk by mile</span>
          <span className="text-[10px] tabular-nums text-muted">
            {formatNumber(barTotal, 0)} mi
          </span>
        </span>
        <span
          role="img"
          aria-label={barLabel}
          className="mt-1.5 flex h-2 w-full min-w-0 overflow-hidden rounded-full bg-border"
        >
          {barSegments.map((segment) => (
            <span
              key={segment.key}
              aria-hidden="true"
              className="block h-full"
              style={{
                width: `${(segment.miles / barTotal) * 100}%`,
                backgroundColor: segment.color,
              }}
            />
          ))}
        </span>

        {hasRiskData ? (
          <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] leading-4 text-muted">
            {RISK_LEVELS.map((level) => (
              <span
                key={level}
                className="inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: riskColor(level) }}
                />
                <span>
                  {level}:{' '}
                  <strong className="font-semibold tabular-nums text-foreground">
                    {formatNumber(routeRiskMiles(metrics, level), 0)} mi
                  </strong>
                </span>
              </span>
            ))}
          </span>
        ) : (
          <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] leading-4">
            <span
              className="inline-flex items-center gap-1.5 whitespace-nowrap"
              style={{ color: riskColor(null) }}
            >
              <span
                aria-hidden="true"
                className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: riskColor(null) }}
              />
              <span>
                Unavailable:{' '}
                <strong className="font-semibold tabular-nums">
                  {formatNumber(unavailableMiles, 0)} mi
                </strong>
              </span>
            </span>
          </span>
        )}
      </span>

      {!hasRiskData && (
        <span className="mt-2.5 flex items-start gap-2 rounded-lg border border-border bg-surface p-2.5">
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 h-3.5 w-3.5 shrink-0"
            style={{ color: riskColor(null) }}
          />
          <span className="min-w-0">
            <span
              className="block text-[9px] font-semibold uppercase tracking-[0.12em]"
              style={{ color: riskColor(null) }}
            >
              Unavailable
            </span>
            <span className="mt-1 block text-[10px] leading-4 text-muted">
              {!metrics.complete ? (
                <>
                  Incomplete route: weather data is unavailable at{' '}
                  {metrics.unavailable_checkpoint_count} of{' '}
                  {metrics.checkpoint_count} checkpoints. Average risk and
                  risk-level miles are unavailable, and this route cannot be
                  recommended.
                </>
              ) : (
                <>
                  Weather data is unavailable for this route. Average risk and
                  risk-level miles are unavailable.
                </>
              )}
            </span>
          </span>
        </span>
      )}

      <span
        className={`mt-2 flex items-center justify-end gap-1 text-[10px] font-semibold ${
          selected ? 'text-primary-text' : 'text-muted'
        }`}
      >
        {tracking
          ? 'Tracking live'
          : isRecommended
            ? 'Click to track live'
            : selected
              ? 'Selected on map'
              : 'Select on map'}
        <ChevronRight
          aria-hidden="true"
          className={`h-3 w-3 transition ${
            selected ? '' : 'group-hover:translate-x-0.5'
          }`}
        />
      </span>
    </button>
  )
}

export function RouteRecommendationCards({
  data,
  selectedRouteId,
  trackingRouteId = null,
  onSelectRoute,
  onStartTracking,
  timeZone,
}: RouteRecommendationCardsProps) {
  const activeRouteId =
    data.routes.find((route) => route.route_id === selectedRouteId)?.route_id ??
    data.routes.find(
      (route) => route.route_id === data.recommended_route_id,
    )?.route_id ??
    data.routes[0]?.route_id ??
    null

  return (
    <section
      aria-labelledby="routes-heading"
      className="space-y-2.5"
      data-testid="route-recommendations"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            Route recommendations
          </p>
          <h2
            id="routes-heading"
            className="mt-0.5 text-sm font-semibold tracking-[-0.01em] text-foreground"
          >
            Compare routes
          </h2>
          <p className="mt-0.5 text-[10px] leading-4 text-muted">
            Select a route card to inspect it on the map. The recommended route
            is chosen by the backend.
          </p>
        </div>
        <p className="text-[10px] text-muted">Times in {timeZone}</p>
      </div>

      {data.routes.length === 0 ? (
        <p
          role="status"
          className="rounded-xl border border-border bg-card p-4 text-[11px] leading-5 text-muted"
        >
          No route options were returned for this trip.
        </p>
      ) : (
        <div className="space-y-2.5">
          {data.routes.map((route, index) => (
            <RouteCard
              key={route.route_id}
              route={route}
              index={index}
              data={data}
              selected={route.route_id === activeRouteId}
              tracking={route.route_id === trackingRouteId}
              timeZone={timeZone}
              onSelect={onSelectRoute}
              onStartTracking={onStartTracking}
            />
          ))}
        </div>
      )}
    </section>
  )
}
