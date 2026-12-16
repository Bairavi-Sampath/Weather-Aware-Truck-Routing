import { useEffect, useState } from 'react'

import {
  apiUrl,
  getHealth,
  type HealthResponse,
} from './lib/api'

type HealthState =
  | { status: 'loading' }
  | { status: 'connected'; data: HealthResponse }
  | { status: 'error'; message: string }

const statusStyles = {
  loading: {
    dot: 'bg-amber-400',
    text: 'text-amber-300',
    label: 'Checking connection',
  },
  connected: {
    dot: 'bg-emerald-400',
    text: 'text-emerald-300',
    label: 'Connected',
  },
  error: {
    dot: 'bg-rose-400',
    text: 'text-rose-300',
    label: 'Connection error',
  },
} as const

export default function App() {
  const [health, setHealth] = useState<HealthState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setHealth({ status: 'loading' })

    getHealth(controller.signal)
      .then((data) => {
        setHealth({ status: 'connected', data })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setHealth({
          status: 'error',
          message:
            error instanceof Error
              ? error.message
              : 'Unknown error while contacting the API.',
        })
      })

    return () => controller.abort()
  }, [attempt])

  const style = statusStyles[health.status]

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-12">
        <p className="text-xs font-semibold uppercase tracking-[0.3em] text-sky-400">
          WeatherRoute
        </p>
        <h1 className="mt-4 text-4xl font-bold tracking-tight">
          Weather-aware truck routing
        </h1>
        <p className="mt-4 max-w-xl text-sm leading-6 text-slate-400">
          Step 1 deployment check. The React app is calling the Django API
          health endpoint below.
        </p>

        <section
          className="mt-8 rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-xl"
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span
                className={`h-3 w-3 rounded-full ${style.dot} ${
                  health.status === 'loading' ? 'animate-pulse' : ''
                }`}
              />
              <span className={`text-sm font-semibold ${style.text}`}>
                {style.label}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:bg-slate-800"
            >
              Check again
            </button>
          </div>

          <p className="mt-4 break-all font-mono text-xs text-slate-500">
            {apiUrl('/health/')}
          </p>

          {health.status === 'loading' && (
            <p className="mt-4 text-sm text-slate-400">
              Waiting for the Django health response…
            </p>
          )}

          {health.status === 'connected' && (
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs uppercase tracking-wider text-slate-500">
                  Service
                </dt>
                <dd className="mt-1 font-medium text-slate-200">
                  {health.data.service}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-slate-500">
                  Server time
                </dt>
                <dd className="mt-1 font-mono text-xs text-slate-300">
                  {health.data.time}
                </dd>
              </div>
            </dl>
          )}

          {health.status === 'error' && (
            <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
              <p className="text-sm font-medium text-rose-200">
                {health.message}
              </p>
              <p className="mt-1 text-xs leading-5 text-rose-200/70">
                Check that Django is running, the API URL is correct, and this
                origin is listed in the backend CORS settings.
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  )
}
