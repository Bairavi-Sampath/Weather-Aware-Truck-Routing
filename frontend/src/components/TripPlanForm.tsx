import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  Copy,
  LoaderCircle,
  Pencil,
  Route,
} from 'lucide-react'

import { copyTextToClipboard } from '../lib/clipboard'
import {
  CHECKPOINT_INTERVALS,
  EXAMPLE_TRIPS,
  formatNumber,
} from '../lib/planForm'
import { buildTripSummary } from '../lib/planSummary'
import { useTripState } from '../state/TripContext'
import { PlaceSearch } from './PlaceSearch'

function formatSummaryDeparture(isoTimestamp: string, timeZone: string): string {
  const date = new Date(isoTimestamp)
  if (Number.isNaN(date.getTime())) return 'Date unavailable'
  const options: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }
  try {
    return new Intl.DateTimeFormat(undefined, options).format(date)
  } catch {
    delete options.timeZone
    return new Intl.DateTimeFormat(undefined, options).format(date)
  }
}

const fieldClass =
  'mt-1.5 block min-h-11 w-full min-w-0 rounded-lg border border-border bg-field px-3 py-2 text-base text-foreground shadow-[0_1px_1px_rgb(52_72_59_/_0.03)] transition placeholder:text-field-placeholder focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:bg-surface disabled:text-muted sm:text-sm'

const labelClass =
  'block text-[11px] font-medium leading-4 text-foreground'

export function TripPlanForm() {
  const {
    origin,
    destination,
    departureLocal,
    loadInput,
    interval,
    fieldErrors,
    timeZone,
    loading,
    planData,
    showSummary,
    setDepartureLocal,
    setLoadInput,
    setInterval: setCheckpointInterval,
    setFormExpanded,
    clearFieldError,
    handleOriginSelect,
    handleDestinationSelect,
    applyExampleTrip,
    handleSubmit,
  } = useTripState()
  const copyResetRef = useRef<number | null>(null)
  const [copyState, setCopyState] = useState<
    'idle' | 'copying' | 'copied' | 'error'
  >('idle')

  useEffect(() => {
    setCopyState('idle')
  }, [planData])

  useEffect(
    () => () => {
      if (copyResetRef.current !== null) {
        window.clearTimeout(copyResetRef.current)
      }
    },
    [],
  )

  const handleCopySummary = async () => {
    if (!planData) return
    if (copyResetRef.current !== null) {
      window.clearTimeout(copyResetRef.current)
      copyResetRef.current = null
    }
    setCopyState('copying')
    try {
      await copyTextToClipboard(buildTripSummary(planData, timeZone))
      setCopyState('copied')
      copyResetRef.current = window.setTimeout(() => {
        setCopyState('idle')
        copyResetRef.current = null
      }, 2_500)
    } catch {
      setCopyState('error')
    }
  }

  const summaryRoute = planData
    ? `${planData.origin.label} → ${planData.destination.label}`
    : ''
  const summaryMeta = planData
    ? `${formatSummaryDeparture(planData.departure_utc, timeZone)} · ${formatNumber(planData.load_lbs, 0)} lb · Every ${planData.checkpoint_interval_miles} mi`
    : ''

  if (showSummary && planData) {
    return (
      <section
        aria-label="Current trip summary"
        className="rounded-xl border border-border bg-card p-3 shadow-[var(--shadow-card)]"
      >
        <div className="flex min-w-0 items-start gap-3">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-soft text-primary-text">
            <Route aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
              Current trip
            </p>
            <p className="mt-0.5 break-words text-[13px] font-semibold leading-5 text-foreground">
              {summaryRoute}
            </p>
            <p className="mt-0.5 break-words text-[11px] leading-4 text-muted">
              {summaryMeta}
            </p>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2 sm:pl-11">
          <button
            type="button"
            onClick={() => void handleCopySummary()}
            disabled={copyState === 'copying'}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border bg-field px-2.5 text-xs font-semibold text-foreground transition hover:border-primary/40 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {copyState === 'copying' ? (
              <LoaderCircle
                aria-hidden="true"
                className="h-3.5 w-3.5 motion-safe:animate-spin"
              />
            ) : copyState === 'copied' ? (
              <Check aria-hidden="true" className="h-3.5 w-3.5 text-success" />
            ) : (
              <Copy aria-hidden="true" className="h-3.5 w-3.5" />
            )}
            {copyState === 'copying' ? 'Copying…' : 'Copy summary'}
          </button>
          <button
            type="button"
            onClick={() => setFormExpanded(true)}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-border bg-field px-2.5 text-xs font-semibold text-foreground transition hover:border-primary/40 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
            Edit
          </button>
          {copyState === 'copied' && (
            <span
              role="status"
              aria-live="polite"
              className="text-[11px] font-medium leading-4 text-success-text"
            >
              Trip summary copied.
            </span>
          )}
          {copyState === 'error' && (
            <span
              role="alert"
              className="text-[11px] leading-4 text-danger-text"
            >
              Could not copy. Select the trip details and copy them manually.
            </span>
          )}
        </div>
      </section>
    )
  }

  return (
    <section
      aria-label="Trip planner"
      className="overflow-hidden rounded-xl border border-border bg-card shadow-[var(--shadow-card)]"
    >
      <div className="border-b border-border px-4 py-3.5">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-soft text-primary-text">
            <Route aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold tracking-[-0.01em] text-foreground">
              Plan a trip
            </h2>
            <p className="mt-0.5 text-[11px] leading-4 text-muted">
              Compare up to three truck routes with checkpoint weather risk and
              a 48-hour forecast heatmap.
            </p>
          </div>
        </div>
      </div>

      <div className="p-4">
        <form
          onSubmit={handleSubmit}
          noValidate
          aria-busy={loading}
          className="space-y-4"
        >
          <div>
            <p
              id="example-trips-heading"
              className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted"
            >
              Example trips
            </p>
            <div
              role="group"
              aria-labelledby="example-trips-heading"
              className="mt-1.5 grid gap-0.5"
            >
              {EXAMPLE_TRIPS.map((trip) => (
                <button
                  key={trip.id}
                  type="button"
                  onClick={() => applyExampleTrip(trip)}
                  disabled={loading}
                  className="group flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-left transition hover:border-border hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-card text-primary-text transition group-hover:border-primary/30 group-hover:bg-soft">
                    <Route aria-hidden="true" className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-foreground">
                      {trip.name}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] leading-4 text-muted">
                      {trip.summary}
                    </span>
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-foreground"
                  />
                </button>
              ))}
            </div>
          </div>

          <div className="h-px bg-border" />

          <div className="space-y-3">
            <PlaceSearch
              label="Origin"
              placeholder="City, address, or place"
              selected={origin}
              onSelect={handleOriginSelect}
              error={fieldErrors.origin}
              disabled={loading}
            />
            <PlaceSearch
              label="Destination"
              placeholder="City, address, or place"
              selected={destination}
              onSelect={handleDestinationSelect}
              error={fieldErrors.destination}
              disabled={loading}
            />
          </div>

          <div>
            <label htmlFor="departure-local" className={labelClass}>
              Departure (local time, {timeZone})
            </label>
            <input
              id="departure-local"
              type="datetime-local"
              value={departureLocal}
              onChange={(event) => {
                setDepartureLocal(event.target.value)
                clearFieldError('departure')
              }}
              disabled={loading}
              aria-invalid={Boolean(fieldErrors.departure)}
              aria-describedby={
                fieldErrors.departure ? 'departure-error' : undefined
              }
              className={fieldClass}
            />
            {fieldErrors.departure && (
              <p
                id="departure-error"
                role="alert"
                className="mt-1.5 text-[11px] leading-4 text-danger-text"
              >
                {fieldErrors.departure}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="load-lbs" className={labelClass}>
                Load weight (lb)
              </label>
              <input
                id="load-lbs"
                type="number"
                inputMode="decimal"
                min="1"
                step="any"
                value={loadInput}
                onChange={(event) => {
                  setLoadInput(event.target.value)
                  clearFieldError('load')
                }}
                placeholder="e.g. 20000"
                disabled={loading}
                aria-invalid={Boolean(fieldErrors.load)}
                aria-describedby={fieldErrors.load ? 'load-error' : undefined}
                className={fieldClass}
              />
              {fieldErrors.load && (
                <p
                  id="load-error"
                  role="alert"
                  className="mt-1.5 text-[11px] leading-4 text-danger-text"
                >
                  {fieldErrors.load}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="checkpoint-interval" className={labelClass}>
                Checkpoint interval
              </label>
              <select
                id="checkpoint-interval"
                value={interval}
                onChange={(event) => {
                  setCheckpointInterval(
                    Number(event.target.value) as typeof interval,
                  )
                  clearFieldError('interval')
                }}
                disabled={loading}
                aria-invalid={Boolean(fieldErrors.interval)}
                aria-describedby={
                  fieldErrors.interval ? 'interval-error' : undefined
                }
                className={fieldClass}
              >
                {CHECKPOINT_INTERVALS.map((miles) => (
                  <option key={miles} value={miles}>
                    Every {miles} miles
                  </option>
                ))}
              </select>
              {fieldErrors.interval && (
                <p
                  id="interval-error"
                  role="alert"
                  className="mt-1.5 text-[11px] leading-4 text-danger-text"
                >
                  {fieldErrors.interval}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2 border-t border-border pt-4">
            <button
              type="submit"
              disabled={loading}
              className="group inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-[0_1px_2px_rgb(197_138_75_/_0.28)] transition hover:bg-primary-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:cursor-not-allowed disabled:bg-border disabled:text-muted disabled:shadow-none"
            >
              {loading ? (
                <>
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0 motion-safe:animate-spin rounded-full border-2 border-current border-t-transparent"
                  />
                  Planning trip…
                </>
              ) : (
                <>
                  Plan trip
                  <ArrowRight
                    aria-hidden="true"
                    className="h-4 w-4 transition group-hover:translate-x-0.5"
                  />
                </>
              )}
            </button>
            <p className="text-[10px] leading-4 text-muted">
              Times are entered and shown in your local timezone ({timeZone}).
            </p>
          </div>
        </form>
      </div>
    </section>
  )
}
