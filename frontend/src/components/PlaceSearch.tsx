import { useEffect, useId, useRef, useState } from 'react'
import { MapPin, Search } from 'lucide-react'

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
      setSearchError(
        `Enter a city, address, or place name for ${label.toLowerCase()}.`,
      )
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
        <p className="flex items-center gap-1.5 text-[11px] font-medium leading-4 text-foreground">
          <span
            aria-hidden="true"
            className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
          />
          {label}
        </p>
        <div className="mt-1.5 flex min-w-0 items-center gap-2 rounded-lg border border-border bg-field py-1.5 pl-3 pr-1.5">
          <MapPin
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0 text-muted"
          />
          <p className="min-w-0 flex-1 break-words py-1.5 text-[13px] font-medium leading-5 text-foreground">
            {selected.label}
          </p>
          <button
            type="button"
            onClick={handleChangePlace}
            disabled={disabled}
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-md border border-border bg-card px-2.5 text-[11px] font-semibold text-foreground transition hover:border-primary/40 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Change {label.toLowerCase()}
          </button>
        </div>
        {error && (
          <p
            id={errorId}
            role="alert"
            className="mt-1.5 text-[11px] leading-4 text-danger-text"
          >
            {error}
          </p>
        )}
      </div>
    )
  }

  const describedBy =
    [searchError || error ? errorId : null].filter(Boolean).join(' ') ||
    undefined

  return (
    <div className="min-w-0">
      <label
        htmlFor={inputId}
        className="block text-[11px] font-medium leading-4 text-foreground"
      >
        {label}
      </label>
      <div className="relative mt-1.5 flex min-w-0 gap-2">
        <MapPin
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
        />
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
          className="block min-h-11 min-w-0 flex-1 rounded-lg border border-border bg-field py-2 pl-9 pr-3 text-base text-foreground shadow-[0_1px_1px_rgb(11_21_38_/_0.02)] transition placeholder:text-field-placeholder focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:bg-surface disabled:text-muted sm:text-[13px]"
        />
        <button
          type="button"
          onClick={runSearch}
          disabled={disabled || searching}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-[11px] font-semibold text-foreground transition hover:border-primary/40 hover:bg-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60 sm:text-xs"
        >
          {searching ? (
            'Searching…'
          ) : (
            <>
              <Search aria-hidden="true" className="h-3.5 w-3.5" />
              Search
            </>
          )}
        </button>
      </div>

      {(searchError || error) && (
        <p
          id={errorId}
          role="alert"
          className="mt-1.5 break-words text-[11px] leading-4 text-danger-text"
        >
          {searchError ?? error}
        </p>
      )}

      {searched && !searching && !searchError && results.length === 0 && (
        <p
          role="status"
          className="mt-2 rounded-lg border border-border bg-surface px-3 py-2 text-[11px] leading-4 text-muted"
        >
          No matching places found. Try a city, address, or landmark.
        </p>
      )}

      {results.length > 0 && (
        <ul
          aria-label={`${label} search results`}
          className="mt-2 max-h-56 space-y-0.5 overflow-y-auto rounded-lg border border-border bg-card p-1 shadow-[var(--shadow-float)]"
        >
          {results.map((result, index) => (
            <li
              key={`${result.id ?? 'place'}-${result.lat}-${result.lon}-${index}`}
            >
              <button
                type="button"
                onClick={() => handleSelect(result)}
                disabled={disabled}
                className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] text-foreground transition hover:bg-soft focus:bg-soft focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                <MapPin
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0 text-muted"
                />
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
