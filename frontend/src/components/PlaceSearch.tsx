import { useEffect, useId, useRef, useState } from 'react'

import {
  ApiError,
  geocodePlaces,
  type GeocodeResult,
  type PlanPlaceInput,
} from '../lib/api'
import { placeFromGeocode } from '../lib/planForm'

interface PlaceSearchProps {
  label: string
  placeholder: string
  selected: PlanPlaceInput | null
  onSelect: (place: PlanPlaceInput | null) => void
  error?: string
  disabled?: boolean
}

export function PlaceSearch({
  label,
  placeholder,
  selected,
  onSelect,
  error,
  disabled = false,
}: PlaceSearchProps) {
  const inputId = useId()
  const errorId = useId()
  const requestRef = useRef<AbortController | null>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GeocodeResult[]>([])
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      const current = requestRef.current
      requestRef.current = null
      current?.abort()
    }
  }, [])

  const runSearch = () => {
    const text = query.trim()
    if (!text) {
      setResults([])
      setSearched(false)
      setSearchError(`Enter a city, address, or place name for ${label.toLowerCase()}.`)
      return
    }

    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    setSearching(true)
    setSearched(false)
    setSearchError(null)
    setResults([])

    geocodePlaces(text, controller.signal)
      .then((places) => {
        if (requestRef.current !== controller) return
        setResults(places)
        setSearched(true)
      })
      .catch((caught: unknown) => {
        if (requestRef.current !== controller) return
        if (caught instanceof Error && caught.name === 'AbortError') return
        if (caught instanceof ApiError) {
          setSearchError(caught.message)
        } else {
          setSearchError('Could not search for places. Try again shortly.')
        }
      })
      .finally(() => {
        if (requestRef.current === controller) {
          setSearching(false)
        }
      })
  }

  const handleSelect = (result: GeocodeResult) => {
    onSelect(placeFromGeocode(result))
    setQuery('')
    setResults([])
    setSearched(false)
    setSearchError(null)
  }

  const handleChangePlace = () => {
    requestRef.current?.abort()
    setSearching(false)
    setSearched(false)
    setSearchError(null)
    setResults([])
    setQuery('')
    onSelect(null)
  }

  if (selected) {
    return (
      <div>
        <p className="text-sm font-medium text-slate-200">{label}</p>
        <div className="mt-2 rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 sm:p-4">
          <p className="break-words text-sm font-medium text-slate-100">
            {selected.label}
          </p>
          <p className="mt-1 font-mono text-xs text-slate-400">
            {selected.lat.toFixed(5)}, {selected.lon.toFixed(5)}
          </p>
          <button
            type="button"
            onClick={handleChangePlace}
            disabled={disabled}
            className="mt-3 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Change {label.toLowerCase()}
          </button>
        </div>
        {error && (
          <p id={errorId} role="alert" className="mt-2 text-xs text-rose-300">
            {error}
          </p>
        )}
      </div>
    )
  }

  const describedBy = [searchError || error ? errorId : null]
    .filter(Boolean)
    .join(' ') || undefined

  return (
    <div>
      <label
        htmlFor={inputId}
        className="block text-sm font-medium text-slate-200"
      >
        {label}
      </label>
      <div className="mt-2 flex gap-2">
        <input
          id={inputId}
          type="text"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            if (searchError) setSearchError(null)
            if (searched) setSearched(false)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              runSearch()
            }
          }}
          placeholder={placeholder}
          autoComplete="off"
          maxLength={200}
          disabled={disabled}
          aria-invalid={Boolean(error || searchError)}
          aria-describedby={describedBy}
          className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-base text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-400/30 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
        />
        <button
          type="button"
          onClick={runSearch}
          disabled={disabled || searching}
          className="shrink-0 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-100 transition hover:border-slate-500 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {searching ? 'Searching…' : 'Search'}
        </button>
      </div>

      {(searchError || error) && (
        <p id={errorId} role="alert" className="mt-2 text-xs leading-5 text-rose-300">
          {searchError ?? error}
        </p>
      )}

      {searched && !searching && !searchError && results.length === 0 && (
        <p
          role="status"
          className="mt-2 rounded-xl border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs leading-5 text-slate-400"
        >
          No matching places found. Try a city, address, or landmark.
        </p>
      )}

      {results.length > 0 && (
        <ul
          aria-label={`${label} search results`}
          className="mt-2 max-h-64 space-y-1 overflow-y-auto rounded-xl border border-slate-700 bg-slate-950 p-1"
        >
          {results.map((result, index) => (
            <li key={`${result.id ?? 'place'}-${result.lat}-${result.lon}-${index}`}>
              <button
                type="button"
                onClick={() => handleSelect(result)}
                disabled={disabled}
                className="w-full rounded-lg px-3 py-2 text-left text-sm text-slate-200 transition hover:bg-slate-800 focus:bg-slate-800 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="block break-words font-medium">
                  {result.label}
                </span>
                <span className="mt-0.5 block font-mono text-[11px] text-slate-500">
                  {result.lat.toFixed(4)}, {result.lon.toFixed(4)}
                  {result.layer ? ` · ${result.layer}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
