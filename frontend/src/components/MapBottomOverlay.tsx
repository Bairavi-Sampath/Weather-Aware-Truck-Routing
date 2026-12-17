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
    <div className="shrink-0 border-t border-border bg-card">
      <div className="mx-auto flex w-full min-w-0 max-w-5xl flex-col gap-2 px-3 py-2 sm:px-4">
        {data && formattedHour && (
          <div className="min-w-0 border-b border-border pb-1.5">
            <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <label
                htmlFor="heatmap-hour"
                className="text-xs font-semibold text-foreground"
              >
                Heatmap forecast: departure + {selectedHour} h
              </label>
              <p className="min-w-0 break-words text-[11px] text-muted sm:text-xs">
                <span className="text-foreground">{formattedHour}</span>{' '}
                <span>({timeZone})</span>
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
              className="mt-0.5 block h-11 w-full min-w-0 cursor-pointer accent-primary"
            />
            <div
              aria-hidden="true"
              className="flex justify-between text-[10px] leading-4 text-muted"
            >
              <span>Departure +0 h</span>
              <span>+24 h</span>
              <span>+48 h</span>
            </div>
            {heatNotice && (
              <p
                role="status"
                className="mt-1.5 rounded-md border border-border bg-surface px-2.5 py-1.5 text-[11px] leading-4 text-muted"
              >
                {heatNotice}
              </p>
            )}
          </div>
        )}

        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Risk legend
            </span>
            <ul className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[11px] leading-4 text-foreground">
              {RISK_LEVELS.map((level) => (
                <li key={level} className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-foreground/20"
                    style={{ backgroundColor: riskColor(level) }}
                  />
                  {level}
                </li>
              ))}
              <li className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-foreground/20"
                  style={{ backgroundColor: riskColor(null) }}
                />
                Unavailable
              </li>
            </ul>
          </div>

          <p className="min-w-0 break-words text-[11px] leading-4 text-muted">
            {data ? (
              <>
                Data:{' '}
                <a
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center text-primary-text underline decoration-primary/40 underline-offset-2 hover:text-primary-hover lg:min-h-0"
                >
                  OpenStreetMap
                </a>{' '}
                ·{' '}
                <a
                  href="https://openrouteservice.org/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center text-primary-text underline decoration-primary/40 underline-offset-2 hover:text-primary-hover lg:min-h-0"
                >
                  openrouteservice
                </a>{' '}
                ·{' '}
                <a
                  href="https://open-meteo.com/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center text-primary-text underline decoration-primary/40 underline-offset-2 hover:text-primary-hover lg:min-h-0"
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
