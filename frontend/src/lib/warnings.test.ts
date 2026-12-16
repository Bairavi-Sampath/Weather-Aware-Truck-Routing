import { describe, expect, it } from 'vitest'

import { plainLanguageWarnings } from './warnings'

describe('plainLanguageWarnings', () => {
  it('turns route-count and incomplete-route warnings into plain language', () => {
    expect(
      plainLanguageWarnings([
        'Only 2 valid routes could be generated.',
        'Incomplete routes cannot be recommended because weather data is unavailable: B.',
      ]),
    ).toEqual([
      'Only 2 route options are available for this trip.',
      'Route B has missing weather data and cannot be recommended.',
    ])

    expect(
      plainLanguageWarnings([
        'Only 1 valid route could be generated.',
        'Incomplete routes cannot be recommended because weather data is unavailable: B, C.',
      ]),
    ).toEqual([
      'Only one route option is available for this trip.',
      'Routes B and C have missing weather data and cannot be recommended.',
    ])
  })

  it('hides technical route rejection details', () => {
    expect(
      plainLanguageWarnings([
        'Alternative candidates rejected: route mostly overlapped an accepted route (3), waypoint had no road within the snap radius (6), route contained an out-and-back spur at the waypoint (8).',
        'The limit of 12 candidate routes was reached.',
        'The ORS call limit of 14 was reached.',
        'Only 2 valid routes could be generated.',
      ]),
    ).toEqual(['Only 2 route options are available for this trip.'])
  })

  it('keeps already-plain warnings, removes blanks, and deduplicates', () => {
    expect(
      plainLanguageWarnings([
        '  Weather along the route may change.  ',
        '',
        'Weather along the route may change.',
        'Only 1 valid route could be generated.',
        'Only 1 valid route could be generated.',
      ]),
    ).toEqual([
      'Weather along the route may change.',
      'Only one route option is available for this trip.',
    ])
    expect(plainLanguageWarnings(null)).toEqual([])
  })
})
