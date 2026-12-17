import { useEffect, useRef, useState } from 'react'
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

const fieldClass =
  'mt-1.5 w-full min-w-0 rounded-xl border border-border bg-field px-3 py-2 text-base text-foreground placeholder:text-field-placeholder focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm'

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
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null)
  const [selectedHour, setSelectedHour] = useState(0)
  const [timeZone] = useState(getBrowserTimeZone)
  const requestRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => requestRef.current?.abort()
  }, [])

  const loading = planState.status === 'loading'
  const planData = planState.status === 'success' ? planState.data : null

  const clearFieldError = (field: PlanFormField) => {
    setFieldErrors((current) => {
      if (!(field in current)) return current
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  const clearPlanForPlaceChange = () => {
    requestRef.current?.abort()
    requestRef.current = null
    setPlanState((current) =>
      current.status === 'idle' ? current : { status: 'idle' },
    )
    setSelectedRouteId(null)
    setSelectedHour(0)
  }

  const handleOriginSelect = (place: PlanPlaceInput | null) => {
    clearPlanForPlaceChange()
    setOrigin(place)
    setFieldErrors((current) => {
      const next = { ...current }
      delete next.origin
      delete next.destination
      return next
    })
  }

  const handleDestinationSelect = (place: PlanPlaceInput | null) => {
    clearPlanForPlaceChange()
    setDestination(place)
    clearFieldError('destination')
  }

  const applyExampleTrip = (trip: ExampleTrip) => {
    clearPlanForPlaceChange()
    setOrigin(trip.origin)
    setDestination(trip.destination)
    setDepartureLocal(defaultDepartureLocalValue())
    setLoadInput(trip.loadInput)
    setInterval(trip.interval)
    setFieldErrors({})
  }

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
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
    setPlanState({ status: 'loading' })

    planTrip(validation.request, controller.signal)
      .then((data) => {
        if (requestRef.current !== controller) return
        setSelectedRouteId(
          initialRouteId(data.routes, data.recommended_route_id),
        )
        setSelectedHour(0)
        setPlanState({ status: 'success', data })
      })
      .catch((error: unknown) => {
        if (requestRef.current !== controller) return
        if (error instanceof Error && error.name === 'AbortError') return
        setPlanState({ status: 'error', error })
      })
  }

  const waitHint =
    planState.status === 'error' ? retryWaitHint(planState.error) : null

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground lg:h-screen lg:flex-row lg:overflow-hidden">
      <section
        aria-label="Interactive route and weather risk map"
        className="relative order-1 h-[50vh] min-h-[340px] w-full shrink-0 border-b border-border bg-map lg:order-2 lg:h-full lg:flex-1 lg:border-b-0"
      >
        <TripMap
          data={planData}
          origin={origin}
          destination={destination}
          selectedRouteId={selectedRouteId}
          selectedHour={selectedHour}
          timeZone={timeZone}
          onSelectRoute={setSelectedRouteId}
        />

        {loading && (
          <div className="pointer-events-none absolute top-3 left-1/2 z-[650] -translate-x-1/2">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/40 bg-card/90 px-3.5 py-1.5 text-xs font-medium text-foreground shadow-[var(--shadow-float)] backdrop-blur-md">
              <span
                aria-hidden="true"
                className="h-3 w-3 motion-safe:animate-spin rounded-full border-2 border-primary border-t-transparent"
              />
              Updating routes and weather…
            </div>
          </div>
        )}

        <MapBottomOverlay
          data={planData}
          selectedHour={selectedHour}
          onSelectedHourChange={setSelectedHour}
          timeZone={timeZone}
        />
      </section>

      <aside className="order-2 flex w-full flex-col border-border bg-sidebar lg:order-1 lg:h-full lg:w-[400px] lg:shrink-0 lg:overflow-y-auto lg:border-r xl:w-[430px]">
        <div className="flex-1 space-y-4 p-4 sm:p-5">
          <header className="space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-soft text-primary-text ring-1 ring-border">
                    <CloudSun aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-primary-text">
                    WeatherRoute
                  </p>
                </div>
                <h1 className="mt-2 text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                  Weather-aware truck routing
                </h1>
              </div>
              <ThemeSelector
                preference={themePreference}
                onChange={setThemePreference}
              />
            </div>
            <p className="text-xs leading-5 text-muted">
              Compare up to three truck routes with checkpoint weather risk and
              a 48-hour forecast heatmap.
            </p>
          </header>

          <section className="rounded-2xl border border-border bg-card p-3.5 shadow-[var(--shadow-card)]">
            <form
              onSubmit={handleSubmit}
              noValidate
              aria-busy={loading}
              className="space-y-3.5"
            >
              <div>
                <p
                  id="example-trips-heading"
                  className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted"
                >
                  Example trips
                </p>
                <div
                  role="group"
                  aria-labelledby="example-trips-heading"
                  className="mt-2 grid gap-1.5 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3"
                >
                  {EXAMPLE_TRIPS.map((trip) => (
                    <button
                      key={trip.id}
                      type="button"
                      onClick={() => applyExampleTrip(trip)}
                      disabled={loading}
                      className="flex flex-col items-start rounded-xl border border-border bg-field/70 px-2.5 py-2 text-left transition hover:border-primary/60 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <span className="text-xs font-semibold text-foreground">
                        {trip.name}
                      </span>
                      <span className="mt-0.5 text-[10px] leading-3.5 text-muted">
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

              <div className="grid grid-cols-2 gap-3">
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

              <div className="space-y-2 border-t border-border pt-3">
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex w-full items-center justify-center rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-primary/40 focus:ring-offset-2 focus:ring-offset-card disabled:cursor-not-allowed disabled:bg-border disabled:text-muted"
                >
                  {loading ? 'Planning trip…' : 'Plan trip'}
                </button>
                <p className="text-[11px] leading-4 text-muted">
                  All times are entered and displayed in your local timezone (
                  {timeZone}).
                </p>
              </div>
            </form>
          </section>

          {planState.status === 'loading' && (
            <section
              role="status"
              aria-live="polite"
              aria-busy="true"
              className="rounded-2xl border border-primary/30 bg-primary/10 p-4"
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
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-soft">
                <div className="h-full w-2/3 motion-safe:animate-pulse rounded-full bg-primary" />
              </div>
              <p className="mt-3 text-xs leading-5 text-foreground/85">
                Finding truck routes, checking weather along the corridor, and
                calculating risk. The server may be waking up, so the first
                request can take up to a minute.
              </p>
              <p className="mt-1.5 text-[11px] leading-4 text-muted">
                The form is locked while planning.
              </p>
            </section>
          )}

          {planState.status === 'error' && (
            <section
              role="alert"
              className="rounded-2xl border border-danger/30 bg-danger/10 p-4"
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
                If the server was asleep, wait a moment and press Plan trip
                again. Check the form fields above for any missing details.
              </p>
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
    </div>
  )
}
