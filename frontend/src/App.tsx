import { useEffect, useRef, useState } from 'react'

import { PlaceSearch } from './components/PlaceSearch'
import { PlanResults } from './components/PlanResults'
import {
  ApiError,
  planTrip,
  type PlanPlaceInput,
  type PlanResponse,
} from './lib/api'
import {
  CHECKPOINT_INTERVALS,
  defaultDepartureLocalValue,
  getBrowserTimeZone,
  validatePlanForm,
  type CheckpointInterval,
  type PlanFormField,
} from './lib/planForm'

type PlanState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: PlanResponse }
  | { status: 'error'; error: unknown }

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return 'Unknown error while planning the trip.'
}

const fieldClass =
  'mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400/30 disabled:cursor-not-allowed disabled:opacity-60'

export default function App() {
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
  const [timeZone] = useState(getBrowserTimeZone)
  const requestRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => requestRef.current?.abort()
  }, [])

  const loading = planState.status === 'loading'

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
        setPlanState({ status: 'success', data })
      })
      .catch((error: unknown) => {
        if (requestRef.current !== controller) return
        if (error instanceof Error && error.name === 'AbortError') return
        setPlanState({ status: 'error', error })
      })
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-5xl px-6 py-12">
        <header>
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-sky-400">
            WeatherRoute
          </p>
          <h1 className="mt-4 text-4xl font-bold tracking-tight">
            Weather-aware truck routing
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-slate-400">
            Search for an origin and destination, choose a departure time, load,
            and checkpoint interval, and let the Django API plan the trip. See
            up to three routes on a map, checkpoint weather risk, a 0–48 hour
            corridor heatmap, and a server-calculated recommendation.
          </p>
        </header>

        <section className="mt-8 rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl">
          <form onSubmit={handleSubmit} noValidate className="space-y-6">
            <div className="grid gap-6 md:grid-cols-2">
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

            <div className="grid gap-6 md:grid-cols-3">
              <div>
                <label
                  htmlFor="departure-local"
                  className="block text-sm font-medium text-slate-200"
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
                    className="mt-2 text-xs text-rose-300"
                  >
                    {fieldErrors.departure}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="load-lbs"
                  className="block text-sm font-medium text-slate-200"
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
                  aria-describedby={fieldErrors.load ? 'load-error' : undefined}
                  className={fieldClass}
                />
                {fieldErrors.load && (
                  <p
                    id="load-error"
                    role="alert"
                    className="mt-2 text-xs text-rose-300"
                  >
                    {fieldErrors.load}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="checkpoint-interval"
                  className="block text-sm font-medium text-slate-200"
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
                    className="mt-2 text-xs text-rose-300"
                  >
                    {fieldErrors.interval}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 pt-5">
              <p className="max-w-xl text-xs leading-5 text-slate-400">
                Departure is entered in your local timezone ({timeZone}) and
                sent to the server as a UTC timestamp. Every displayed time uses
                local time with its zone.
              </p>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center justify-center rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-300 focus:ring-offset-2 focus:ring-offset-slate-900 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
              >
                {loading ? 'Planning trip…' : 'Plan trip'}
              </button>
            </div>
          </form>
        </section>

        {planState.status === 'loading' && (
          <section
            role="status"
            aria-live="polite"
            className="mt-8 rounded-2xl border border-sky-500/30 bg-sky-500/10 p-6"
          >
            <div className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="h-4 w-4 animate-spin rounded-full border-2 border-sky-300 border-t-transparent"
              />
              <h2 className="text-lg font-semibold text-sky-100">
                Planning your trip…
              </h2>
            </div>
            <p className="mt-3 text-sm leading-6 text-sky-100/80">
              The server is geocoding places, generating up to three truck
              routes, sampling corridor weather, and calculating risk. The
              server may be waking up, so the first request can take up to a
              minute.
            </p>
          </section>
        )}

        {planState.status === 'error' && (
          <section
            role="alert"
            className="mt-8 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6"
          >
            <h2 className="text-lg font-semibold text-rose-100">
              Could not plan the trip
            </h2>
            <p className="mt-2 text-sm leading-6 text-rose-100/90">
              {errorMessage(planState.error)}
            </p>
            {planState.error instanceof ApiError && (
              <p className="mt-2 font-mono text-xs text-rose-200/70">
                {planState.error.status > 0
                  ? `HTTP ${planState.error.status} · ${planState.error.code}`
                  : planState.error.code}
                {planState.error.retryAfter
                  ? ` · Retry-After: ${planState.error.retryAfter}`
                  : ''}
              </p>
            )}
            <p className="mt-3 text-xs leading-5 text-rose-200/70">
              If the server was asleep, wait a moment and press Plan trip again.
              Check the form fields above for validation details.
            </p>
          </section>
        )}

        {planState.status === 'success' && (
          <PlanResults
            key={planState.data.generated_at}
            data={planState.data}
            timeZone={timeZone}
          />
        )}

        <footer className="mt-10 text-xs text-slate-600">
          WeatherRoute assessment · {new Date().getFullYear()}
        </footer>
      </div>
    </main>
  )
}
