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
      <div className="min-w-0">
        <p className="text-xs font-medium text-foreground">{label}</p>
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-field px-3 py-2">
          <p className="min-w-0 flex-1 break-words text-sm font-medium text-foreground">
            {selected.label}
          </p>
          <button
            type="button"
            onClick={handleChangePlace}
            disabled={disabled}
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-foreground transition hover:border-primary/60 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Change {label.toLowerCase()}
          </button>
        </div>
        {error && (
          <p id={errorId} role="alert" className="mt-1.5 text-xs text-danger-text">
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
    <div className="min-w-0">
      <label
        htmlFor={inputId}
        className="block text-xs font-medium text-foreground"
      >
        {label}
      </label>
      <div className="mt-1.5 flex min-w-0 gap-2">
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
          className="block min-h-11 min-w-0 flex-1 rounded-lg border border-border bg-field px-3 py-2 text-base text-foreground placeholder:text-field-placeholder focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
        />
        <button
          type="button"
          onClick={runSearch}
          disabled={disabled || searching}
          className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-foreground transition hover:border-primary/60 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
        >
          {searching ? 'Searching…' : 'Search'}
        </button>
      </div>

      {(searchError || error) && (
        <p
          id={errorId}
          role="alert"
          className="mt-1.5 break-words text-xs leading-5 text-danger-text"
        >
          {searchError ?? error}
        </p>
      )}

      {searched && !searching && !searchError && results.length === 0 && (
        <p
          role="status"
          className="mt-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs leading-5 text-muted"
        >
          No matching places found. Try a city, address, or landmark.
        </p>
      )}

      {results.length > 0 && (
        <ul
          aria-label={`${label} search results`}
          className="mt-2 max-h-56 space-y-0.5 overflow-y-auto rounded-lg border border-border bg-card p-1"
        >
          {results.map((result, index) => (
            <li key={`${result.id ?? 'place'}-${result.lat}-${result.lon}-${index}`}>
              <button
                type="button"
                onClick={() => handleSelect(result)}
                disabled={disabled}
                className="flex min-h-11 w-full min-w-0 items-center rounded-md px-3 py-2 text-left text-sm text-foreground transition hover:bg-soft focus:bg-soft focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="block min-w-0 break-words font-medium">
                  {result.label}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
