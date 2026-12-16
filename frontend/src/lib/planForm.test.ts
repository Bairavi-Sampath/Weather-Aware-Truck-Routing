import { describe, expect, it } from 'vitest'

import {
  EXAMPLE_TRIPS,
  defaultDepartureLocalValue,
  formatBytes,
  formatLocalDateTime,
  getBrowserTimeZone,
  localDateTimeToUtcIso,
  placeFromGeocode,
  riskLabel,
  toLocalDateTimeInputValue,
  validatePlanForm,
  type PlanFormValues,
} from './planForm'
import type { GeocodeResult, PlanPlaceInput } from './api'

const SEATTLE: PlanPlaceInput = {
  lat: 47.6062,
  lon: -122.3321,
  label: 'Seattle, WA, USA',
}
const PORTLAND: PlanPlaceInput = {
  lat: 45.5231,
  lon: -122.6765,
  label: 'Portland, OR, USA',
}

function futureLocalValue(nowMs: number): string {
  return toLocalDateTimeInputValue(new Date(nowMs + 24 * 60 * 60 * 1000))
}

describe('local departure conversion', () => {
  it('converts a browser-local datetime value to UTC ISO', () => {
    const value = '2026-12-19T13:45'
    const expected = new Date(2026, 11, 19, 13, 45, 0, 0).toISOString()

    const converted = localDateTimeToUtcIso(value)

    expect(converted).toBe(expected)
    expect(converted?.endsWith('Z')).toBe(true)
    expect(localDateTimeToUtcIso('2026-12-19T13:45:30')).toBe(
      new Date(2026, 11, 19, 13, 45, 30, 0).toISOString(),
    )
  })

  it('rejects malformed and non-existent local dates', () => {
    expect(localDateTimeToUtcIso('')).toBeNull()
    expect(localDateTimeToUtcIso('tomorrow')).toBeNull()
    expect(localDateTimeToUtcIso('2026-12-19')).toBeNull()
    expect(localDateTimeToUtcIso('2026-02-31T10:00')).toBeNull()
    expect(localDateTimeToUtcIso('2026-13-01T10:00')).toBeNull()
  })

  it('formats a local datetime input value with padded fields', () => {
    expect(toLocalDateTimeInputValue(new Date(2026, 0, 5, 7, 3))).toBe(
      '2026-01-05T07:03',
    )
  })

  it('defaults departure to three days ahead with zero minutes', () => {
    const now = new Date(2026, 5, 10, 14, 37, 12)
    const value = defaultDepartureLocalValue(now)

    expect(value).toBe('2026-06-13T14:00')
    expect(new Date(value).getTime()).toBeGreaterThan(now.getTime())
  })
})

describe('validatePlanForm', () => {
  const fixedNow = new Date(2026, 5, 10, 12, 0, 0).getTime()
  const validValues: PlanFormValues = {
    origin: SEATTLE,
    destination: PORTLAND,
    departureLocal: futureLocalValue(fixedNow),
    loadInput: '20000',
    interval: 25,
  }

  it('builds a typed plan request with a UTC departure', () => {
    const result = validatePlanForm(validValues, fixedNow)

    expect(result.errors).toEqual({})
    expect(result.request).toEqual({
      origin: SEATTLE,
      destination: PORTLAND,
      departure: localDateTimeToUtcIso(validValues.departureLocal),
      load_lbs: 20000,
      interval_miles: 25,
    })
    expect(result.request?.departure.endsWith('Z')).toBe(true)
  })

  it('requires selected places and a positive load', () => {
    const result = validatePlanForm(
      {
        ...validValues,
        origin: null,
        destination: null,
        loadInput: '',
      },
      fixedNow,
    )

    expect(result.request).toBeNull()
    expect(result.errors.origin).toMatch(/select an origin/i)
    expect(result.errors.destination).toMatch(/select a destination/i)
    expect(result.errors.load).toMatch(/load weight/i)
  })

  it('rejects the same origin and destination', () => {
    const result = validatePlanForm(
      { ...validValues, destination: SEATTLE },
      fixedNow,
    )

    expect(result.request).toBeNull()
    expect(result.errors.destination).toMatch(/different from origin/i)
  })

  it('rejects past departures and invalid local times', () => {
    const past = validatePlanForm(
      {
        ...validValues,
        departureLocal: toLocalDateTimeInputValue(new Date(fixedNow - 60_000)),
      },
      fixedNow,
    )
    expect(past.errors.departure).toMatch(/future/i)

    const invalid = validatePlanForm(
      { ...validValues, departureLocal: '2026-02-31T10:00' },
      fixedNow,
    )
    expect(invalid.errors.departure).toMatch(/valid local departure/i)

    const missing = validatePlanForm(
      { ...validValues, departureLocal: '' },
      fixedNow,
    )
    expect(missing.errors.departure).toMatch(/choose a departure/i)
  })

  it('rejects non-positive or non-numeric load values', () => {
    for (const loadInput of ['0', '-5', 'heavy', 'Infinity']) {
      const result = validatePlanForm({ ...validValues, loadInput }, fixedNow)
      expect(result.request).toBeNull()
      expect(result.errors.load).toMatch(/greater than 0/i)
    }
  })

  it('rejects unsupported intervals', () => {
    const result = validatePlanForm(
      {
        ...validValues,
        interval: 30 as unknown as PlanFormValues['interval'],
      },
      fixedNow,
    )
    expect(result.request).toBeNull()
    expect(result.errors.interval).toMatch(/10, 25, or 50/i)
  })
})

describe('display helpers', () => {
  it('shows times in the requested local timezone with a zone label', () => {
    const formatted = formatLocalDateTime('2026-12-19T21:00:00Z', {
      timeZone: 'America/Los_Angeles',
      locale: 'en-US',
    })

    expect(formatted).toContain('Dec 19, 2026')
    expect(formatted).toContain('1:00')
    expect(formatted).toMatch(/PST|GMT-8/)
    expect(formatLocalDateTime('not-a-date')).toBe('Unknown time')
  })

  it('never labels missing risk as Low', () => {
    expect(riskLabel(null)).toBe('Unavailable')
    expect(riskLabel('Low')).toBe('Low')
  })

  it('formats bytes and exposes a browser timezone', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(1024 * 1024 * 2)).toBe('2.00 MB')
    expect(getBrowserTimeZone().length).toBeGreaterThan(0)
  })

  it('provides example trips that produce valid plan requests', () => {
    expect(EXAMPLE_TRIPS).toHaveLength(3)
    const nowMs = Date.parse('2026-12-16T12:00:00Z')
    const departureLocal = defaultDepartureLocalValue(new Date(nowMs))
    for (const trip of EXAMPLE_TRIPS) {
      const result = validatePlanForm(
        {
          origin: trip.origin,
          destination: trip.destination,
          departureLocal,
          loadInput: trip.loadInput,
          interval: trip.interval,
        },
        nowMs,
      )
      expect(result.errors).toEqual({})
      expect(result.request).not.toBeNull()
      expect(trip.origin.label).not.toBe(trip.destination.label)
    }
  })

  it('maps a geocode result to the plan place shape', () => {
    const result: GeocodeResult = {
      id: '1',
      label: 'Seattle, WA, USA',
      name: 'Seattle',
      lat: 47.6062,
      lon: -122.3321,
      layer: 'locality',
      country: 'USA',
      region: 'Washington',
      locality: 'Seattle',
      confidence: 0.9,
    }

    expect(placeFromGeocode(result)).toEqual(SEATTLE)
  })
})
