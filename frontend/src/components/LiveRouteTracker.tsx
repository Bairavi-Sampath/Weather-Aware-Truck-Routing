import { useEffect, useState } from 'react'
import {
  LocateFixed,
  Navigation,
  Pause,
  Play,
  RotateCcw,
  Square,
} from 'lucide-react'

import type { PlanResponse, PlanRoute } from '../lib/api'
import {
  interpolateAlongGeometry,
  nextCheckpointAhead,
  routeProgressForPosition,
  type LivePosition,
} from '../lib/liveTracking'
import { displayedCheckpointRisk } from '../lib/mapDisplay'
import { formatNumber } from '../lib/planForm'
import {
  checkpointPlaceLabel,
  checkpointSafetyGuidance,
} from '../lib/routeGuidance'
import { RiskBadge, microLabel } from './RouteDetails'

interface LiveRouteTrackerProps {
  data: PlanResponse
  route: PlanRoute
  livePosition: LivePosition | null
  followLivePosition: boolean
  onLivePositionChange: (position: LivePosition | null) => void
  onFollowChange: (follow: boolean) => void
  onStopTracking: () => void
}

type TrackingMode = 'gps' | 'simulated'

function hasGeolocation(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'geolocation' in navigator &&
    typeof navigator.geolocation?.watchPosition === 'function'
  )
}

export function LiveRouteTracker({
  data,
  route,
  livePosition,
  followLivePosition,
  onLivePositionChange,
  onFollowChange,
  onStopTracking,
}: LiveRouteTrackerProps) {
  const [mode, setMode] = useState<TrackingMode>(() =>
    hasGeolocation() ? 'gps' : 'simulated',
  )
  const [gpsError, setGpsError] = useState<string | null>(null)
  const [simRunning, setSimRunning] = useState(true)
  const [simRatio, setSimRatio] = useState(0)

  // Live GPS watcher when in 'gps' mode.
  useEffect(() => {
    if (mode !== 'gps') return
    if (!hasGeolocation()) {
      setGpsError('Browser geolocation is unavailable.')
      return
    }

    setGpsError(null)
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        setGpsError(null)
        onLivePositionChange({
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          source: 'gps',
          accuracyMeters: position.coords.accuracy,
        })
      },
      (error) => {
        setGpsError(
          error.message || 'Location access was denied or unavailable.',
        )
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5_000,
        timeout: 15_000,
      },
    )

    return () => {
      navigator.geolocation.clearWatch?.(watchId)
    }
  }, [mode, onLivePositionChange])

  // Simulated drive along route geometry when in 'simulated' mode.
  useEffect(() => {
    if (mode !== 'simulated') return
    const point = interpolateAlongGeometry(route.geometry, simRatio)
    if (point) {
      onLivePositionChange({
        lat: point[0],
        lon: point[1],
        source: 'simulated',
      })
    }
  }, [mode, simRatio, route.geometry, onLivePositionChange])

  useEffect(() => {
    if (mode !== 'simulated' || !simRunning) return
    const timer = window.setInterval(() => {
      setSimRatio((prev) => (prev >= 1 ? 1 : Math.min(1, prev + 0.04)))
    }, 800)
    return () => window.clearInterval(timer)
  }, [mode, simRunning])

  const progress = livePosition
    ? routeProgressForPosition(livePosition.lat, livePosition.lon, route)
    : {
        progressMiles: 0,
        totalMiles: route.distance_miles,
        offRouteMiles: 0,
        nearestIndex: 0,
        progressRatio: 0,
      }

  const { checkpoint: nextCp, milesRemaining } = nextCheckpointAhead(
    progress.progressMiles,
    route.checkpoints,
  )
  const nextCpGuidance = nextCp ? checkpointSafetyGuidance(nextCp) : null
  const percent = Math.round(progress.progressRatio * 100)

  return (
    <section
      aria-labelledby="live-tracking-heading"
      data-testid="live-route-tracker"
      data-route-id={route.route_id}
      className="rounded-xl border-2 border-primary bg-soft/35 p-4 shadow-[var(--shadow-card)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Navigation aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-primary-text">
              <span
                aria-hidden="true"
                className="inline-block h-2 w-2 motion-safe:animate-pulse rounded-full bg-primary"
              />
              Live route tracking
            </p>
            <h2
              id="live-tracking-heading"
              className="mt-0.5 break-words text-sm font-semibold tracking-[-0.01em] text-foreground"
            >
              Route {route.route_id}
              {route.label ? ` — ${route.label}` : ''}
            </h2>
          </div>
        </div>

        <button
          type="button"
          onClick={onStopTracking}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-semibold text-foreground transition hover:border-danger/50 hover:text-danger-text focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <Square aria-hidden="true" className="h-3 w-3" />
          Stop tracking
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          aria-pressed={mode === 'gps'}
          onClick={() => setMode('gps')}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
            mode === 'gps'
              ? 'border-primary bg-card text-primary-text'
              : 'border-border bg-surface text-muted hover:text-foreground'
          }`}
        >
          <LocateFixed aria-hidden="true" className="h-3.5 w-3.5" />
          Live GPS
        </button>
        <button
          type="button"
          aria-pressed={mode === 'simulated'}
          onClick={() => {
            setGpsError(null)
            setMode('simulated')
          }}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
            mode === 'simulated'
              ? 'border-primary bg-card text-primary-text'
              : 'border-border bg-surface text-muted hover:text-foreground'
          }`}
        >
          <Play aria-hidden="true" className="h-3.5 w-3.5" />
          Simulate drive
        </button>

        {mode === 'simulated' && (
          <>
            <button
              type="button"
              onClick={() => setSimRunning((v) => !v)}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-semibold text-foreground transition hover:bg-surface"
            >
              {simRunning ? (
                <>
                  <Pause aria-hidden="true" className="h-3 w-3" />
                  Pause
                </>
              ) : (
                <>
                  <Play aria-hidden="true" className="h-3 w-3" />
                  Resume
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setSimRatio(0)
                setSimRunning(true)
              }}
              aria-label="Restart simulated drive"
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 text-[11px] font-semibold text-muted transition hover:text-foreground"
            >
              <RotateCcw aria-hidden="true" className="h-3 w-3" />
              Reset
            </button>
          </>
        )}

        <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-foreground">
          <input
            type="checkbox"
            checked={followLivePosition}
            onChange={(e) => onFollowChange(e.target.checked)}
            className="h-3.5 w-3.5 accent-[var(--primary)]"
          />
          Follow on map
        </label>
      </div>

      {mode === 'gps' && gpsError && (
        <div
          role="status"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-2.5 text-[11px] text-muted"
        >
          <span className="min-w-0 flex-1">
            GPS unavailable ({gpsError}). You can preview live tracking with
            route simulation.
          </span>
          <button
            type="button"
            onClick={() => {
              setGpsError(null)
              setMode('simulated')
            }}
            className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary-hover"
          >
            Use simulation
          </button>
        </div>
      )}

      {mode === 'gps' && !gpsError && !livePosition && (
        <p role="status" className="mt-3 text-[11px] text-muted">
          Waiting for GPS fix…
        </p>
      )}

      {livePosition && (
        <div className="mt-3 space-y-2.5">
          <div>
            <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums text-foreground">
              <span>
                {formatNumber(progress.progressMiles, 1)} /{' '}
                {formatNumber(progress.totalMiles, 1)} mi
              </span>
              <span className="text-muted">{percent}%</span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={percent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Route tracking progress"
              className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-2">
            <div className="min-w-0 rounded-lg border border-border bg-card px-2.5 py-2">
              <dt className={microLabel}>Coordinates</dt>
              <dd className="mt-1 truncate text-[11px] font-semibold tabular-nums text-foreground">
                {livePosition.lat.toFixed(4)}, {livePosition.lon.toFixed(4)}
              </dd>
            </div>
            <div className="min-w-0 rounded-lg border border-border bg-card px-2.5 py-2">
              <dt className={microLabel}>Distance from route</dt>
              <dd className="mt-1 text-[11px] font-semibold tabular-nums text-foreground">
                {formatNumber(progress.offRouteMiles, 1)} mi
              </dd>
            </div>
          </dl>

          {nextCp && nextCpGuidance && (
            <div className="rounded-lg border border-border bg-card p-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className={microLabel}>Next checkpoint ahead</p>
                  <p className="mt-0.5 truncate text-[12px] font-semibold text-foreground">
                    {checkpointPlaceLabel(nextCp, data)} ·{' '}
                    {formatNumber(milesRemaining, 1)} mi ahead
                  </p>
                </div>
                <RiskBadge level={displayedCheckpointRisk(nextCp)} />
              </div>
              <p className="mt-1 text-[11px] leading-4 text-muted">
                {nextCpGuidance.title}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
