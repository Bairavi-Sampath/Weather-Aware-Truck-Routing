import { useId, useMemo } from 'react'

import type { PlanRoute, RiskLevel } from '../lib/api'
import { riskColor } from '../lib/mapDisplay'
import { formatNumber, riskLabel } from '../lib/planForm'
import {
  WIND_THRESHOLDS,
  WIND_THRESHOLD_BANDS,
  buildWindDistanceSeries,
} from '../lib/weatherInsights'
import { RiskBadge } from './RouteDetails'

export const WIND_CHART_GEOMETRY = {
  width: 720,
  height: 272,
  top: 20,
  right: 74,
  bottom: 48,
  left: 56,
  plotWidth: 590,
  plotHeight: 204,
} as const

const X_TICK_RATIOS = [0, 0.25, 0.5, 0.75, 1] as const

function clampedRatio(value: number, maximum: number): number {
  if (
    !Number.isFinite(value) ||
    !Number.isFinite(maximum) ||
    maximum <= 0
  ) {
    return 0
  }
  return Math.min(1, Math.max(0, value / maximum))
}

export function windChartX(distanceMiles: number, totalMiles: number): number {
  return (
    WIND_CHART_GEOMETRY.left +
    clampedRatio(distanceMiles, totalMiles) *
      WIND_CHART_GEOMETRY.plotWidth
  )
}

export function windChartY(windSpeedMph: number, axisMaxMph: number): number {
  return (
    WIND_CHART_GEOMETRY.top +
    (1 - clampedRatio(windSpeedMph, axisMaxMph)) *
      WIND_CHART_GEOMETRY.plotHeight
  )
}

function WindThresholdGuide({
  thresholdsId,
}: {
  thresholdsId: string
}) {
  return (
    <div
      aria-labelledby={thresholdsId}
      role="group"
      className="mt-3 border-t border-border pt-3"
    >
      <h3
        id={thresholdsId}
        className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted"
      >
        Wind thresholds (context only)
      </h3>
      <ul
        aria-label="Wind speed risk bands"
        className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-5"
      >
        {WIND_THRESHOLD_BANDS.map((band) => (
          <li
            key={band.level}
            className="flex min-w-0 flex-wrap items-center gap-1.5 rounded-lg border border-border bg-surface/55 px-2 py-1.5"
          >
            <RiskBadge level={band.level} />
            <span className="break-words text-[10px] leading-4 text-muted">
              {band.rangeLabel}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[10px] leading-4 text-muted">
        The dashed lines mark 25, 35, 45, and 55 mph. These bands are shown for
        context only: backend risk labels on this page are never recalculated
        from wind alone.
      </p>
    </div>
  )
}

export function WindSpeedChart({ route }: { route: PlanRoute }) {
  const baseId = useId().replace(/:/g, '')
  const headingId = `${baseId}-heading`
  const titleId = `${baseId}-title`
  const descriptionId = `${baseId}-description`
  const thresholdsId = `${baseId}-thresholds`
  const series = useMemo(() => buildWindDistanceSeries(route), [route])

  const pointsByRisk = new Map<RiskLevel | null, number>()
  for (const point of series.points) {
    pointsByRisk.set(
      point.riskLevel,
      (pointsByRisk.get(point.riskLevel) ?? 0) + 1,
    )
  }
  const riskLegend = Array.from(pointsByRisk.entries()).map(
    ([level, count]) => ({ level, count }),
  )

  const plotRight = WIND_CHART_GEOMETRY.left + WIND_CHART_GEOMETRY.plotWidth
  const plotBottom = WIND_CHART_GEOMETRY.top + WIND_CHART_GEOMETRY.plotHeight
  const plotCenterX =
    WIND_CHART_GEOMETRY.left + WIND_CHART_GEOMETRY.plotWidth / 2
  const plotCenterY =
    WIND_CHART_GEOMETRY.top + WIND_CHART_GEOMETRY.plotHeight / 2
  const yTicks = [0, series.axisMaxMph / 2, series.axisMaxMph]

  return (
    <section
      aria-labelledby={headingId}
      data-weather-section="wind-speed"
      data-chart="wind-speed"
      data-route-id={route.route_id}
      className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5"
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
        Wind speed by distance
      </p>
      <h2
        id={headingId}
        className="mt-0.5 break-words text-base font-semibold tracking-[-0.01em] text-foreground"
      >
        Route {route.route_id}
        {route.label ? ` — ${route.label}` : ''} reported wind
      </h2>
      <p className="mt-1 max-w-2xl text-[11px] leading-5 text-muted">
        Only available checkpoint wind readings are plotted. Missing or
        unavailable readings are never drawn as zero and break the line.
      </p>

      {series.checkpointCount === 0 ? (
        <p
          role="status"
          className="mt-3 rounded-xl border border-dashed border-border bg-surface/60 p-3 text-[11px] leading-5 text-muted"
        >
          No checkpoints were returned for Route {route.route_id}, so there are
          no wind readings to chart.
        </p>
      ) : (
        <>
          <div className="mt-3 overflow-x-auto rounded-xl border border-border bg-surface/35">
            <svg
              viewBox={`0 0 ${WIND_CHART_GEOMETRY.width} ${WIND_CHART_GEOMETRY.height}`}
              role="img"
              aria-labelledby={`${titleId} ${descriptionId}`}
              data-chart-svg="wind"
              className="block h-auto w-full min-w-[580px]"
            >
              <title id={titleId}>
                Wind speed by distance for Route {route.route_id}
                {route.label ? ` — ${route.label}` : ''}
              </title>
              <desc id={descriptionId}>
                {`Reported wind speed in mph plotted against mile marker from 0 to ${formatNumber(
                  series.totalMiles,
                  1,
                )} miles, with dashed threshold lines at 25, 35, 45, and 55 mph. ${series.availableCount} of ${series.checkpointCount} checkpoints have an available wind reading.`}
              </desc>

              <rect
                x={WIND_CHART_GEOMETRY.left}
                y={WIND_CHART_GEOMETRY.top}
                width={WIND_CHART_GEOMETRY.plotWidth}
                height={WIND_CHART_GEOMETRY.plotHeight}
                fill="var(--surface)"
                fillOpacity={0.35}
                stroke="var(--border)"
                strokeWidth={1}
              />

              {yTicks.map((tick) => {
                const y = windChartY(tick, series.axisMaxMph)
                return (
                  <g key={tick}>
                    <line
                      x1={WIND_CHART_GEOMETRY.left}
                      y1={y}
                      x2={plotRight}
                      y2={y}
                      stroke="var(--border)"
                      strokeWidth={1}
                    />
                    <text
                      x={WIND_CHART_GEOMETRY.left - 7}
                      y={y}
                      textAnchor="end"
                      dominantBaseline="middle"
                      fill="var(--muted)"
                      fontSize={10}
                    >
                      {formatNumber(tick, 0)}
                    </text>
                  </g>
                )
              })}

              <text
                x={14}
                y={plotCenterY}
                textAnchor="middle"
                transform={`rotate(-90 14 ${plotCenterY})`}
                fill="var(--muted)"
                fontSize={10}
              >
                Wind speed (mph)
              </text>

              {X_TICK_RATIOS.map((ratio) => {
                const x =
                  WIND_CHART_GEOMETRY.left +
                  ratio * WIND_CHART_GEOMETRY.plotWidth
                return (
                  <g key={ratio}>
                    {ratio > 0 && ratio < 1 && (
                      <line
                        x1={x}
                        y1={WIND_CHART_GEOMETRY.top}
                        x2={x}
                        y2={plotBottom}
                        stroke="var(--border)"
                        strokeDasharray="2 4"
                        strokeWidth={1}
                      />
                    )}
                    <text
                      x={x}
                      y={plotBottom + 19}
                      textAnchor={
                        ratio === 0 ? 'start' : ratio === 1 ? 'end' : 'middle'
                      }
                      fill="var(--muted)"
                      fontSize={10}
                    >
                      {formatNumber(series.totalMiles * ratio, 1)} mi
                    </text>
                  </g>
                )
              })}

              <text
                x={plotCenterX}
                y={WIND_CHART_GEOMETRY.height - 7}
                textAnchor="middle"
                fill="var(--muted)"
                fontSize={10}
              >
                Mile marker (total {formatNumber(series.totalMiles, 1)} mi)
              </text>

              {WIND_THRESHOLDS.map((threshold) => {
                const y = windChartY(threshold, series.axisMaxMph)
                return (
                  <g key={threshold} data-wind-threshold={threshold}>
                    <line
                      x1={WIND_CHART_GEOMETRY.left}
                      y1={y}
                      x2={plotRight}
                      y2={y}
                      stroke="var(--muted)"
                      strokeWidth={1}
                      strokeDasharray="5 4"
                      opacity={0.75}
                    />
                    <text
                      x={plotRight + 7}
                      y={y}
                      dominantBaseline="middle"
                      fill="var(--muted)"
                      fontSize={10}
                      fontWeight={600}
                    >
                      {threshold} mph
                    </text>
                  </g>
                )
              })}

              {series.availableCount === 0 && (
                <text
                  x={plotCenterX}
                  y={plotCenterY}
                  textAnchor="middle"
                  fill="var(--muted)"
                  fontSize={12}
                  fontWeight={600}
                >
                  No available wind readings
                </text>
              )}

              {series.segments.map((segment, segmentIndex) => {
                if (segment.length < 2) return null
                const path = segment
                  .map((point, pointIndex) => {
                    const x = windChartX(point.distanceMiles, series.totalMiles)
                    const y = windChartY(point.windSpeedMph, series.axisMaxMph)
                    return `${pointIndex === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`
                  })
                  .join(' ')
                return (
                  <path
                    key={`wind-segment-${segmentIndex}`}
                    data-wind-segment={segmentIndex}
                    data-checkpoint-count={segment.length}
                    d={path}
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth={2.25}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )
              })}

              {series.points.map((point, pointIndex) => {
                const x = windChartX(point.distanceMiles, series.totalMiles)
                const y = windChartY(point.windSpeedMph, series.axisMaxMph)
                const label = riskLabel(point.riskLevel)
                return (
                  <circle
                    key={`${point.checkpointIndex}-${pointIndex}`}
                    data-checkpoint-index={point.checkpointIndex}
                    data-distance-miles={point.distanceMiles}
                    data-wind-mph={point.windSpeedMph}
                    data-risk-level={label}
                    cx={x}
                    cy={y}
                    r={5}
                    fill={riskColor(point.riskLevel)}
                    stroke="var(--card)"
                    strokeWidth={1.5}
                  >
                    <title>
                      {`Checkpoint ${point.checkpointIndex} · mile ${formatNumber(
                        point.distanceMiles,
                        1,
                      )} · ${formatNumber(
                        point.windSpeedMph,
                        1,
                      )} mph · risk ${label}`}
                    </title>
                  </circle>
                )
              })}
            </svg>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <p
              role={series.availableCount === 0 ? 'status' : undefined}
              className="break-words text-[10px] leading-4 text-muted"
            >
              {series.availableCount === 0
                ? `No available wind readings for Route ${route.route_id}. ${series.unavailableCount} checkpoint${
                    series.unavailableCount === 1 ? '' : 's'
                  } had missing or unavailable weather and ${
                    series.unavailableCount === 1 ? 'was' : 'were'
                  } not plotted as zero.`
                : `Plotted ${series.availableCount} of ${series.checkpointCount} checkpoints from returned wind readings.`}
              {series.availableCount > 0 && series.unavailableCount > 0
                ? ` ${series.unavailableCount} unavailable checkpoint${
                    series.unavailableCount === 1 ? ' is' : 's are'
                  } not plotted.`
                : ''}
            </p>
            {riskLegend.length > 0 && (
              <ul
                aria-label="Checkpoint risk levels for plotted wind readings"
                className="flex flex-wrap items-center gap-1.5"
              >
                {riskLegend.map(({ level, count }) => (
                  <li
                    key={riskLabel(level)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface/60 px-1.5 py-0.5 text-[10px] font-semibold leading-4 text-foreground"
                  >
                    <span
                      aria-hidden="true"
                      className="inline-block h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: riskColor(level) }}
                    />
                    {riskLabel(level)} {count}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}

      <WindThresholdGuide thresholdsId={thresholdsId} />
    </section>
  )
}
