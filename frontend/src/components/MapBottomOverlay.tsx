import { useMemo } from 'react'

import type { PlanResponse } from '../lib/api'
import {
  addHoursUtc,
  heatDataForHour,
  RISK_LEVELS,
  riskColor,
} from '../lib/mapDisplay'
import { formatLocalDateTime } from '../lib/planForm'

interface MapBottomOverlayProps {
  data: PlanResponse | null
  selectedHour: number
  onSelectedHourChange: (hour: number) => void
  timeZone: string
}

export function MapBottomOverlay({
  data,
  selectedHour,
  onSelectedHourChange,
  timeZone,
}: MapBottomOverlayProps) {
  const heatData = useMemo(
    () => (data ? heatDataForHour(data.heatmap_points, selectedHour) : null),
    [data, selectedHour],
  )

  const hourTimeUtc = data
    ? (heatData?.hourTimeUtc ?? addHoursUtc(data.departure_utc, selectedHour))
    : null
  const formattedHour = hourTimeUtc
    ? formatLocalDateTime(hourTimeUtc, { timeZone })
    : null

  let heatNotice: string | null = null
  if (data && heatData) {
    if (data.heatmap_points.length === 0) {
      heatNotice = 'Corridor heatmap data is unavailable for this trip.'
    } else if (heatData.availableCount === 0) {
      heatNotice = `Corridor heatmap unavailable at this hour: weather data is missing for all ${heatData.totalCount} corridor points.`
    } else if (heatData.unavailableCount > 0) {
      heatNotice = `Partial heatmap: weather data is unavailable for ${heatData.unavailableCount} of ${heatData.totalCount} corridor points at this hour. Unavailable points are not shown.`
    }
  }

  return (
    <div className="pointer-events-none absolute right-2 bottom-7 left-2 z-[650] flex justify-center sm:right-4 sm:left-4">
      <div className="pointer-events-auto w-full max-w-3xl rounded-2xl border border-border/80 bg-card/90 px-3 py-2.5 shadow-[var(--shadow-float)] backdrop-blur-md sm:px-4 sm:py-3">
        {data && formattedHour && (
          <div className="mb-2.5 border-b border-border/90 pb-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <label
                htmlFor="heatmap-hour"
                className="text-xs font-semibold text-foreground sm:text-sm"
              >
                Heatmap forecast: departure + {selectedHour} h
              </label>
              <p className="text-xs text-foreground/80">
                {formattedHour}{' '}
                <span className="text-muted">({timeZone})</span>
              </p>
            </div>
            <input
              id="heatmap-hour"
              type="range"
              min={0}
              max={48}
              step={1}
              value={selectedHour}
              onChange={(event) =>
                onSelectedHourChange(Number(event.target.value))
              }
              aria-valuetext={`Departure plus ${selectedHour} hours, ${formattedHour}`}
              className="mt-1.5 w-full cursor-pointer accent-primary"
            />
            <div className="flex justify-between text-[10px] text-muted">
              <span>Departure +0 h</span>
              <span>+24 h</span>
              <span>+48 h</span>
            </div>
            {heatNotice && (
              <p
                role="status"
                className="mt-2 rounded-lg border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-[11px] leading-4 text-warning-text"
              >
                {heatNotice}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Risk legend
            </span>
            <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-foreground">
              {RISK_LEVELS.map((level) => (
                <li key={level} className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block h-2.5 w-2.5 rounded-full border border-foreground/25"
                    style={{ backgroundColor: riskColor(level) }}
                  />
                  {level}
                </li>
              ))}
              <li className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 rounded-full border border-foreground/25"
                  style={{ backgroundColor: riskColor(null) }}
                />
                Unavailable
              </li>
            </ul>
          </div>

          <p className="text-[11px] text-muted">
            {data ? (
              <>
                Data:{' '}
                <a
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary-text underline decoration-primary/40 underline-offset-2 hover:text-primary-hover"
                >
                  OpenStreetMap
                </a>{' '}
                ·{' '}
                <a
                  href="https://openrouteservice.org/"
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary-text underline decoration-primary/40 underline-offset-2 hover:text-primary-hover"
                >
                  openrouteservice
                </a>{' '}
                ·{' '}
                <a
                  href="https://open-meteo.com/"
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary-text underline decoration-primary/40 underline-offset-2 hover:text-primary-hover"
                >
                  Open-Meteo
                </a>
              </>
            ) : (
              'Plan a trip to view routes and the 48-hour forecast heatmap.'
            )}
          </p>
        </div>
      </div>
    </div>
  )
}
