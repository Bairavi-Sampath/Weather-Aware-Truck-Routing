import { useId, useMemo } from 'react'

import type { PlanRoute, RiskLevel } from '../lib/api'
import {
  RISK_COLORS,
  UNAVAILABLE_COLOR,
  riskColor,
} from '../lib/mapDisplay'
import { formatNumber, riskLabel } from '../lib/planForm'
import { buildRiskDistanceSeries } from '../lib/weatherInsights'

export const RISK_CHART_GEOMETRY = {
  width: 720,
  height: 272,
  top: 20,
  right: 24,
  bottom: 48,
  left: 104,
  plotWidth: 592,
  plotHeight: 204,
  rowHeight: 34,
} as const

export const RISK_CHART_BANDS: readonly {
  level: RiskLevel | null
  label: string
}[] = [
  { level: 'No Travel', label: 'No Travel' },
  { level: 'Severe', label: 'Severe' },
  { level: 'High', label: 'High' },
  { level: 'Moderate', label: 'Moderate' },
  { level: 'Low', label: 'Low' },
  { level: null, label: 'Unavailable' },
]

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

export function riskChartX(distanceMiles: number, totalMiles: number): number {
  return (
    RISK_CHART_GEOMETRY.left +
    clampedRatio(distanceMiles, totalMiles) *
      RISK_CHART_GEOMETRY.plotWidth
  )
}

export function riskChartY(level: RiskLevel | null): number {
  const bandIndex = RISK_CHART_BANDS.findIndex((band) => band.level === level)
  const safeIndex = bandIndex >= 0 ? bandIndex : RISK_CHART_BANDS.length - 1
  return (
    RISK_CHART_GEOMETRY.top +
    safeIndex * RISK_CHART_GEOMETRY.rowHeight +
    RISK_CHART_GEOMETRY.rowHeight / 2
  )
}

export function RiskByDistanceChart({ route }: { route: PlanRoute }) {
  const baseId = useId().replace(/:/g, '')
  const headingId = `${baseId}-heading`
  const titleId = `${baseId}-title`
  const descriptionId = `${baseId}-description`
  const series = useMemo(() => buildRiskDistanceSeries(route), [route])

  const riskCounts = RISK_CHART_BANDS.map((band) => ({
    ...band,
    count: series.points.filter((point) => point.riskLevel === band.level)
      .length,
  })).filter((band) => band.count > 0)

  const plotRight = RISK_CHART_GEOMETRY.left + RISK_CHART_GEOMETRY.plotWidth
  const plotBottom = RISK_CHART_GEOMETRY.top + RISK_CHART_GEOMETRY.plotHeight

  return (
    <section
      aria-labelledby={headingId}
      data-weather-section="risk-by-distance"
      data-chart="risk-by-distance"
      data-route-id={route.route_id}
      className="min-w-0 rounded-2xl border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5"
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
        Risk by distance
      </p>
      <h2
        id={headingId}
        className="mt-0.5 break-words text-base font-semibold tracking-[-0.01em] text-foreground"
      >
        Route {route.route_id}
        {route.label ? ` — ${route.label}` : ''} risk at each checkpoint
      </h2>
      <p className="mt-1 max-w-2xl text-[11px] leading-5 text-muted">
        Each marker is placed on the risk row returned by the backend for that
        checkpoint. The line joins consecutive checkpoints with available risk
        and breaks wherever data is unavailable.
      </p>

      {series.points.length === 0 ? (
        <p
          role="status"
          className="mt-3 rounded-xl border border-dashed border-border bg-surface/60 p-3 text-[11px] leading-5 text-muted"
        >
          No checkpoint risk data can be charted for Route {route.route_id}.
          The route has no checkpoints with a usable distance.
        </p>
      ) : (
        <>
          <div className="mt-3 overflow-x-auto rounded-xl border border-border bg-surface/35">
            <svg
              viewBox={`0 0 ${RISK_CHART_GEOMETRY.width} ${RISK_CHART_GEOMETRY.height}`}
              role="img"
              aria-labelledby={`${titleId} ${descriptionId}`}
              data-chart-svg="risk"
              className="block h-auto w-full min-w-[560px]"
            >
              <title id={titleId}>
                Risk by distance for Route {route.route_id}
                {route.label ? ` — ${route.label}` : ''}
              </title>
              <desc id={descriptionId}>
                {`Checkpoint risk levels plotted against mile marker from 0 to ${formatNumber(
                  series.totalMiles,
                  1,
                )} miles. ${series.availableCount} rated checkpoint${
                  series.availableCount === 1 ? '' : 's'
                } and ${series.unavailableCount} unavailable checkpoint${
                  series.unavailableCount === 1 ? '' : 's'
                }. Risk labels are shown on the vertical axis and in the legend below the chart.`}
              </desc>

              {RISK_CHART_BANDS.map((band, bandIndex) => {
                const rowTop =
                  RISK_CHART_GEOMETRY.top +
                  bandIndex * RISK_CHART_GEOMETRY.rowHeight
                const rowCenter = rowTop + RISK_CHART_GEOMETRY.rowHeight / 2
                return (
                  <g key={band.label}>
                    <rect
                      x={RISK_CHART_GEOMETRY.left}
                      y={rowTop}
                      width={RISK_CHART_GEOMETRY.plotWidth}
                      height={RISK_CHART_GEOMETRY.rowHeight}
                      fill="var(--surface)"
                      fillOpacity={bandIndex % 2 === 0 ? 0.55 : 0.25}
                    />
                    <line
                      x1={RISK_CHART_GEOMETRY.left}
                      y1={rowTop}
                      x2={plotRight}
                      y2={rowTop}
                      stroke="var(--border)"
                      strokeWidth={1}
                    />
                    <text
                      x={RISK_CHART_GEOMETRY.left - 10}
                      y={rowCenter}
                      textAnchor="end"
                      dominantBaseline="middle"
                      fill={
                        band.level ? 'var(--foreground)' : 'var(--muted)'
                      }
                      fontSize={11}
                      fontWeight={600}
                    >
                      {band.label}
                    </text>
                  </g>
                )
              })}

              <line
                x1={RISK_CHART_GEOMETRY.left}
                y1={plotBottom}
                x2={plotRight}
                y2={plotBottom}
                stroke="var(--border-strong)"
                strokeWidth={1}
              />

              {X_TICK_RATIOS.map((ratio) => {
                const x =
                  RISK_CHART_GEOMETRY.left +
                  ratio * RISK_CHART_GEOMETRY.plotWidth
                return (
                  <g key={ratio}>
                    {ratio > 0 && ratio < 1 && (
                      <line
                        x1={x}
                        y1={RISK_CHART_GEOMETRY.top}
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
                x={RISK_CHART_GEOMETRY.left + RISK_CHART_GEOMETRY.plotWidth / 2}
                y={RISK_CHART_GEOMETRY.height - 7}
                textAnchor="middle"
                fill="var(--muted)"
                fontSize={10}
              >
                Mile marker (total {formatNumber(series.totalMiles, 1)} mi)
              </text>

              {series.segments.map((segment, segmentIndex) => {
                if (segment.length < 2) return null
                const path = segment
                  .map((point, pointIndex) => {
                    const x = riskChartX(point.distanceMiles, series.totalMiles)
                    const y = riskChartY(point.riskLevel)
                    return `${pointIndex === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`
                  })
                  .join(' ')
                return (
                  <path
                    key={`segment-${segmentIndex}`}
                    data-risk-segment={segmentIndex}
                    data-checkpoint-count={segment.length}
                    d={path}
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth={2.25}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={0.85}
                  />
                )
              })}

              {series.points.map((point, pointIndex) => {
                const x = riskChartX(point.distanceMiles, series.totalMiles)
                const y = riskChartY(point.riskLevel)
                const color = riskColor(point.riskLevel)
                const label = riskLabel(point.riskLevel)
                const reading =
                  point.riskLevel === null
                    ? `Checkpoint ${point.checkpointIndex} · mile ${formatNumber(
                        point.distanceMiles,
                        1,
                      )} · risk Unavailable`
                    : `Checkpoint ${point.checkpointIndex} · mile ${formatNumber(
                        point.distanceMiles,
                        1,
                      )} · ${point.riskLevel} risk`
                return (
                  <circle
                    key={`${point.checkpointIndex}-${pointIndex}`}
                    data-checkpoint-index={point.checkpointIndex}
                    data-distance-miles={point.distanceMiles}
                    data-risk-level={label}
                    cx={x}
                    cy={y}
                    r={point.riskLevel === null ? 4.5 : 5.5}
                    fill={point.riskLevel === null ? 'var(--card)' : color}
                    stroke={point.riskLevel === null ? color : 'var(--card)'}
                    strokeWidth={point.riskLevel === null ? 2 : 1.5}
                    strokeDasharray={
                      point.riskLevel === null ? '2.5 2' : undefined
                    }
                  >
                    <title>{reading}</title>
                  </circle>
                )
              })}
            </svg>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[10px] leading-4 text-muted">
              {series.availableCount} rated · {series.unavailableCount}{' '}
              unavailable
            </p>
            <ul
              aria-label="Risk levels shown in this chart"
              className="flex flex-wrap items-center gap-1.5"
            >
              {riskCounts.map((band) => (
                <li
                  key={band.label}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface/60 px-1.5 py-0.5 text-[10px] font-semibold leading-4 text-foreground"
                >
                  <span
                    aria-hidden="true"
                    className="inline-block h-2 w-2 shrink-0 rounded-full"
                    style={{
                      backgroundColor:
                        band.level === null
                          ? UNAVAILABLE_COLOR
                          : RISK_COLORS[band.level],
                    }}
                  />
                  {band.label} {band.count}
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-1.5 text-[10px] leading-4 text-muted">
            Risk labels come from the API response. Unavailable checkpoints sit
            in their own row and do not connect to rated checkpoints.
            {series.unavailableCount > 0
              ? ` ${series.unavailableCount} unavailable checkpoint${
                  series.unavailableCount === 1 ? ' is' : 's are'
                } shown separately.`
              : ''}
          </p>
        </>
      )}
    </section>
  )
}
