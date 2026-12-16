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
      <div className="pointer-events-auto w-full max-w-3xl rounded-2xl border border-slate-700/80 bg-slate-950/90 px-3 py-2.5 shadow-2xl backdrop-blur-md sm:px-4 sm:py-3">
        {data && formattedHour && (
          <div className="mb-2.5 border-b border-slate-800/90 pb-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <label
                htmlFor="heatmap-hour"
                className="text-xs font-semibold text-slate-100 sm:text-sm"
              >
                Heatmap forecast: departure + {selectedHour} h
              </label>
              <p className="text-xs text-slate-300">
                {formattedHour}{' '}
                <span className="text-slate-500">({timeZone})</span>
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
              className="mt-1.5 w-full cursor-pointer accent-sky-400"
            />
            <div className="flex justify-between text-[10px] text-slate-500">
              <span>Departure +0 h</span>
              <span>+24 h</span>
              <span>+48 h</span>
            </div>
            {heatNotice && (
              <p
                role="status"
                className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] leading-4 text-amber-100"
              >
                {heatNotice}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Risk legend
            </span>
            <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-200">
              {RISK_LEVELS.map((level) => (
                <li key={level} className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block h-2.5 w-2.5 rounded-full border border-white/25"
                    style={{ backgroundColor: riskColor(level) }}
                  />
                  {level}
                </li>
              ))}
              <li className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 rounded-full border border-white/25"
                  style={{ backgroundColor: riskColor(null) }}
                />
                Unavailable
              </li>
            </ul>
          </div>

          <p className="text-[11px] text-slate-400">
            {data ? (
              <>
                Data:{' '}
                <a
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noreferrer"
                  className="text-sky-300 underline decoration-sky-500/40 underline-offset-2 hover:text-sky-200"
                >
                  OpenStreetMap
                </a>{' '}
                ·{' '}
                <a
                  href="https://openrouteservice.org/"
                  target="_blank"
                  rel="noreferrer"
                  className="text-sky-300 underline decoration-sky-500/40 underline-offset-2 hover:text-sky-200"
                >
                  openrouteservice
                </a>{' '}
                ·{' '}
                <a
                  href="https://open-meteo.com/"
                  target="_blank"
                  rel="noreferrer"
                  className="text-sky-300 underline decoration-sky-500/40 underline-offset-2 hover:text-sky-200"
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
