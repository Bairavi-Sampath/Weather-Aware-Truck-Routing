import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CloudSun } from 'lucide-react'

import { MapBottomOverlay } from './components/MapBottomOverlay'
import { PlaceSearch } from './components/PlaceSearch'
import { PlanResults } from './components/PlanResults'
import { ThemeSelector } from './components/ThemeSelector'
import { TripMap } from './components/TripMap'
import {
  ApiError,
  planTrip,
  type PlanPlaceInput,
  type PlanResponse,
} from './lib/api'
import { initialRouteId } from './lib/mapDisplay'
import {
  CHECKPOINT_INTERVALS,
  EXAMPLE_TRIPS,
  defaultDepartureLocalValue,
  formatNumber,
  getBrowserTimeZone,
  validatePlanForm,
  type CheckpointInterval,
  type ExampleTrip,
  type PlanFormField,
} from './lib/planForm'
import { useTheme } from './lib/theme'

type PlanState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: PlanResponse }
  | { status: 'error'; error: unknown }

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return 'Could not plan the trip. Please try again.'
}

function retryWaitHint(error: unknown): string | null {
  if (!(error instanceof ApiError) || !error.retryAfter) return null
  const seconds = Number(error.retryAfter)
  if (Number.isFinite(seconds) && seconds > 0) {
    return `Wait about ${Math.ceil(seconds)} seconds before trying again.`
  }
  return 'Wait a moment before trying again.'
}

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
  'mt-1.5 block min-h-11 w-full min-w-0 rounded-lg border border-border bg-field px-3 py-2 text-base text-foreground placeholder:text-field-placeholder focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm'

export default function App() {
  const { preference: themePreference, setPreference: setThemePreference } =
    useTheme()
  const [origin, setOrigin] = useState<PlanPlaceInput | null>(null)
  const [destination, setDestination] = useState<PlanPlaceInput | null>(null)
  const [departureLocal, setDepartureLocal] = useState(() =>
    defaultDepartureLocalValue(),
  )
  const [loadInput, setLoadInput] = useState('')
  const [interval, setInterval] = useState<CheckpointInterval>(25)
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<PlanFormField, string>>
  >({})
  const [planState, setPlanState] = useState<PlanState>({ status: 'idle' })
  const [formExpanded, setFormExpanded] = useState(true)
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null)
  const [selectedHour, setSelectedHour] = useState(0)
  const [timeZone] = useState(getBrowserTimeZone)
  const requestRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => requestRef.current?.abort()
  }, [])

  const loading = planState.status === 'loading'
  const planData = planState.status === 'success' ? planState.data : null
  const showSummary = planState.status === 'success' && !formExpanded

  const clearFieldError = (field: PlanFormField) => {
    setFieldErrors((current) => {
      if (!(field in current)) return current
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  const handleOriginSelect = (place: PlanPlaceInput | null) => {
    setOrigin(place)
    setFieldErrors((current) => {
      const next = { ...current }
      delete next.origin
      delete next.destination
      return next
    })
  }

  const handleDestinationSelect = (place: PlanPlaceInput | null) => {
    setDestination(place)
    clearFieldError('destination')
  }

  const applyExampleTrip = (trip: ExampleTrip) => {
    setOrigin(trip.origin)
    setDestination(trip.destination)
    setDepartureLocal(defaultDepartureLocalValue())
    setLoadInput(trip.loadInput)
    setInterval(trip.interval)
    setFieldErrors({})
    setFormExpanded(true)
  }

  const runPlan = () => {
    const validation = validatePlanForm({
      origin,
      destination,
      departureLocal,
      loadInput,
      interval,
    })
    setFieldErrors(validation.errors)
    if (!validation.request) return

    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    setFormExpanded(true)
    setPlanState({ status: 'loading' })

    planTrip(validation.request, controller.signal)
      .then((data) => {
        if (requestRef.current !== controller) return
        setSelectedRouteId(
          initialRouteId(data.routes, data.recommended_route_id),
        )
        setSelectedHour(0)
        setPlanState({ status: 'success', data })
        setFormExpanded(false)
      })
      .catch((error: unknown) => {
        if (requestRef.current !== controller) return
        if (error instanceof Error && error.name === 'AbortError') return
        setPlanState({ status: 'error', error })
        setFormExpanded(true)
      })
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    runPlan()
  }

  const waitHint =
    planState.status === 'error' ? retryWaitHint(planState.error) : null
  const summaryText = planData
    ? `${planData.origin.label} → ${planData.destination.label} · ${formatSummaryDeparture(planData.departure_utc, timeZone)} · ${formatNumber(planData.load_lbs, 0)} lb · Every ${planData.checkpoint_interval_miles} mi`
    : ''

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground lg:h-screen lg:overflow-hidden">
      <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border bg-sidebar px-4 sm:h-16 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-soft text-primary-text sm:h-9 sm:w-9">
            <CloudSun aria-hidden="true" className="h-4 w-4 sm:h-5 sm:w-5" />
          </span>
          <h1 className="truncate text-base font-bold tracking-tight text-foreground sm:text-lg">
            WeatherRoute
          </h1>
        </div>
        <ThemeSelector
          preference={themePreference}
          onChange={setThemePreference}
        />
      </header>

      <main className="flex min-h-0 flex-1 flex-col lg:grid lg:min-h-0 lg:grid-cols-[400px_minmax(0,1fr)]">
        <section
          aria-label="Interactive route and weather risk map"
          className="order-1 flex w-full min-w-0 flex-col border-b border-border bg-map lg:order-2 lg:h-full lg:min-h-0 lg:border-b-0"
        >
          <div className="h-[55vh] min-h-[220px] w-full min-w-0 shrink-0 lg:h-auto lg:min-h-0 lg:flex-1">
            <TripMap
              data={planData}
              origin={origin}
              destination={destination}
              selectedRouteId={selectedRouteId}
              selectedHour={selectedHour}
              timeZone={timeZone}
              layoutKey={showSummary ? 'summary' : 'form'}
              onSelectRoute={setSelectedRouteId}
            />
          </div>

          <MapBottomOverlay
            data={planData}
            selectedHour={selectedHour}
            onSelectedHourChange={setSelectedHour}
            timeZone={timeZone}
          />
        </section>

        <aside className="order-2 flex w-full min-w-0 flex-col bg-sidebar lg:order-1 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:border-r lg:border-border">
          <div className="flex-1 space-y-4 p-4 sm:p-5 xl:p-6">
            {showSummary && planData ? (
              <section
                aria-label="Current trip summary"
                className="rounded-lg border border-border bg-card p-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <p
                    className="min-w-0 flex-1 break-words text-[13px] font-medium leading-5 text-foreground lg:truncate"
                    title={summaryText}
                  >
                    {summaryText}
                  </p>
                  <button
                    type="button"
                    onClick={() => setFormExpanded(true)}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-border bg-field px-3 text-sm font-semibold text-foreground transition hover:border-primary/50 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  >
                    Edit
                  </button>
                </div>
              </section>
            ) : (
              <section
                aria-label="Trip planner"
                className="rounded-lg border border-border bg-card p-4"
              >
                <div className="mb-4">
                  <h2 className="text-base font-bold tracking-tight text-foreground">
                    Plan a trip
                  </h2>
                  <p className="mt-1 text-xs leading-5 text-muted">
                    Compare up to three truck routes with checkpoint weather
                    risk and a 48-hour forecast heatmap.
                  </p>
                </div>

                <form
                  onSubmit={handleSubmit}
                  noValidate
                  aria-busy={loading}
                  className="space-y-4"
                >
                  <div>
                    <p
                      id="example-trips-heading"
                      className="text-xs font-semibold uppercase tracking-wider text-muted"
                    >
                      Example trips
                    </p>
                    <div
                      role="group"
                      aria-labelledby="example-trips-heading"
                      className="mt-2 grid gap-2 sm:grid-cols-3"
                    >
                      {EXAMPLE_TRIPS.map((trip) => (
                        <button
                          key={trip.id}
                          type="button"
                          onClick={() => applyExampleTrip(trip)}
                          disabled={loading}
                          className="flex min-h-11 min-w-0 flex-col items-start justify-center rounded-lg border border-border bg-surface px-2.5 py-2 text-left transition hover:border-primary/50 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <span className="break-words text-xs font-semibold text-foreground">
                            {trip.name}
                          </span>
                          <span className="mt-0.5 break-words text-[10px] leading-4 text-muted">
                            {trip.summary}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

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
                    <label
                      htmlFor="departure-local"
                      className="block text-xs font-medium text-foreground"
                    >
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
                        className="mt-1.5 text-xs leading-5 text-danger-text"
                      >
                        {fieldErrors.departure}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="load-lbs"
                        className="block text-xs font-medium text-foreground"
                      >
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
                        aria-describedby={
                          fieldErrors.load ? 'load-error' : undefined
                        }
                        className={fieldClass}
                      />
                      {fieldErrors.load && (
                        <p
                          id="load-error"
                          role="alert"
                          className="mt-1.5 text-xs leading-5 text-danger-text"
                        >
                          {fieldErrors.load}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="checkpoint-interval"
                        className="block text-xs font-medium text-foreground"
                      >
                        Checkpoint interval
                      </label>
                      <select
                        id="checkpoint-interval"
                        value={interval}
                        onChange={(event) => {
                          setInterval(
                            Number(event.target.value) as CheckpointInterval,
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
                          className="mt-1.5 text-xs leading-5 text-danger-text"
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
                      className="inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-primary/40 focus:ring-offset-2 focus:ring-offset-card disabled:cursor-not-allowed disabled:bg-border disabled:text-muted"
                    >
                      {loading ? 'Planning trip…' : 'Plan trip'}
                    </button>
                    <p className="text-[11px] leading-4 text-muted">
                      All times are entered and displayed in your local timezone
                      ({timeZone}).
                    </p>
                  </div>
                </form>
              </section>
            )}

            {planState.status === 'idle' && (
              <section
                aria-labelledby="empty-plan-heading"
                className="rounded-lg border border-border bg-card p-4"
              >
                <h2
                  id="empty-plan-heading"
                  className="text-sm font-semibold text-foreground"
                >
                  Start planning
                </h2>
                <p className="mt-1 text-xs leading-5 text-muted">
                  Choose an example trip or enter an origin and destination to
                  compare routes, weather risk, and the 48-hour forecast
                  heatmap.
                </p>
              </section>
            )}

            {planState.status === 'loading' && (
              <section
                role="status"
                aria-live="polite"
                aria-busy="true"
                className="rounded-lg border border-border bg-card p-4"
              >
                <div className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 motion-safe:animate-spin rounded-full border-2 border-primary border-t-transparent"
                  />
                  <h2 className="text-sm font-semibold text-foreground">
                    Planning your trip…
                  </h2>
                </div>
                <p className="mt-2 text-xs leading-5 text-muted">
                  Finding truck routes, checking weather along the corridor, and
                  calculating risk. The free-tier server may be waking up, so the
                  first request can take up to a minute.
                </p>
                <p className="mt-1.5 text-[11px] leading-4 text-muted">
                  The form is locked while planning.
                </p>
              </section>
            )}

            {planState.status === 'error' && (
              <section
                role="alert"
                className="rounded-lg border border-danger/30 bg-danger/10 p-4"
              >
                <h2 className="text-sm font-semibold text-danger-text">
                  Could not plan the trip
                </h2>
                <p className="mt-1.5 break-words text-xs leading-5 text-foreground">
                  {errorMessage(planState.error)}
                </p>
                {waitHint && (
                  <p className="mt-1.5 text-xs leading-5 text-danger-text">
                    {waitHint}
                  </p>
                )}
                <p className="mt-2 text-[11px] leading-4 text-muted">
                  If the server was asleep, wait a moment, then choose Retry.
                  Check the form fields above for any missing details.
                </p>
                <button
                  type="button"
                  onClick={runPlan}
                  className="mt-3 inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  Retry
                </button>
              </section>
            )}

            {planState.status === 'success' && (
              <PlanResults
                key={planState.data.generated_at}
                data={planState.data}
                selectedRouteId={selectedRouteId}
                onSelectRoute={setSelectedRouteId}
                timeZone={timeZone}
              />
            )}
          </div>
        </aside>
      </main>
    </div>
  )
}
