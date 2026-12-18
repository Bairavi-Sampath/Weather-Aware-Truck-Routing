// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  HeatmapPoint,
  PlanCheckpoint,
  PlanResponse,
  PlanRoute,
  RiskLevel,
} from '../lib/api'
import { RISK_COLORS } from '../lib/mapDisplay'
import { TripMap } from './TripMap'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

const fake = vi.hoisted(() => {
  const state = {
    maps: [] as any[],
    tileLayers: [] as any[],
    layerGroups: [] as any[],
    polylines: [] as any[],
    markers: [] as any[],
    heatLayers: [] as any[],
    fitBoundsCalls: [] as any[],
    setViewCalls: [] as any[],
  }

  function reset() {
    state.maps.length = 0
    state.tileLayers.length = 0
    state.layerGroups.length = 0
    state.polylines.length = 0
    state.markers.length = 0
    state.heatLayers.length = 0
    state.fitBoundsCalls.length = 0
    state.setViewCalls.length = 0
  }

  function map(container: any, options: any) {
    const panes: Record<string, { style: Record<string, string> }> = {}
    const mapObject: any = {
      container,
      options,
      panes,
      invalidateSizeCount: 0,
      removed: false,
      createPane(name: string) {
        panes[name] = { style: {} }
        return panes[name]
      },
      getPane(name: string) {
        return panes[name]
      },
      fitBounds(bounds: any, fitOptions: any) {
        state.fitBoundsCalls.push({ bounds, options: fitOptions })
      },
      setView(center: any, zoom: any, options?: any) {
        state.setViewCalls.push({ center, zoom, options })
        return mapObject
      },
      invalidateSize() {
        mapObject.invalidateSizeCount += 1
      },
      remove() {
        mapObject.removed = true
      },
      addLayer() {},
    }
    state.maps.push(mapObject)
    return mapObject
  }

  function tileLayer(url: string, options: any) {
    const layer: any = {
      url,
      options,
      addTo() {
        state.tileLayers.push(layer)
        return layer
      },
    }
    return layer
  }

  function layerGroup() {
    const group: any = {
      layers: [] as any[],
      addLayer(layer: any) {
        group.layers.push(layer)
        return group
      },
      clearLayers() {
        group.layers.length = 0
        return group
      },
      addTo() {
        return group
      },
    }
    state.layerGroups.push(group)
    return group
  }

  function polyline(latlngs: any, options: any) {
    const line: any = {
      kind: 'polyline',
      latlngs,
      options: { ...options },
      styleHistory: [] as any[],
      bringToFrontCount: 0,
      handlers: {} as Record<string, () => void>,
      tooltip: null as any,
      setStyle(next: any) {
        Object.assign(line.options, next)
        line.styleHistory.push({ ...next })
        return line
      },
      bringToFront() {
        line.bringToFrontCount += 1
        return line
      },
      bindTooltip(text: string, tooltipOptions: any) {
        line.tooltip = { text, options: tooltipOptions }
        return line
      },
      on(event: string, handler: () => void) {
        line.handlers[event] = handler
        return line
      },
      off() {
        line.handlers = {}
        return line
      },
      addTo(target: any) {
        target?.addLayer?.(line)
        return line
      },
    }
    state.polylines.push(line)
    return line
  }

  function circleMarker(latlng: any, options: any) {
    const marker: any = {
      kind: 'circle-marker',
      latlng,
      options: { ...options },
      popup: null as any,
      tooltip: null as any,
      bindPopup(content: any, popupOptions: any) {
        marker.popup = { content, options: popupOptions }
        return marker
      },
      bindTooltip(text: string, tooltipOptions: any) {
        marker.tooltip = { text, options: tooltipOptions }
        return marker
      },
      addTo(target: any) {
        target?.addLayer?.(marker)
        return marker
      },
    }
    state.markers.push(marker)
    return marker
  }

  function latLngBounds(coordinates: any[]) {
    return {
      coordinates,
      isValid: () => coordinates.length > 0,
    }
  }

  function heatLayer(latlngs: any[], options: any) {
    const layer: any = {
      kind: 'heat',
      latlngs,
      options,
      setLatLngsCalls: [] as any[],
      addToCalls: 0,
      setLatLngs(next: any[]) {
        layer.latlngs = next
        layer.setLatLngsCalls.push(next)
        return layer
      },
      addTo() {
        layer.addToCalls += 1
        return layer
      },
    }
    state.heatLayers.push(layer)
    return layer
  }

  return {
    state,
    reset,
    map,
    tileLayer,
    layerGroup,
    polyline,
    circleMarker,
    latLngBounds,
    heatLayer,
  }
})

vi.mock('leaflet', () => ({
  map: fake.map,
  tileLayer: fake.tileLayer,
  layerGroup: fake.layerGroup,
  polyline: fake.polyline,
  circleMarker: fake.circleMarker,
  latLngBounds: fake.latLngBounds,
  heatLayer: fake.heatLayer,
}))

vi.mock('../lib/leafletHeat', () => ({
  ensureHeatPlugin: vi.fn(async () => fake.heatLayer),
}))

function risk(level: RiskLevel | null) {
  return {
    level,
    available: level !== null,
    status: level !== null ? ('available' as const) : ('unavailable' as const),
    reason: level
      ? `Weather risk is ${level}.`
      : 'Weather data is unavailable: wind speed missing.',
    base_level: level,
    load_rule_applied: false,
    load_rule_effect: null,
  }
}

function checkpoint(
  index: number,
  latitude: number,
  longitude: number,
  level: RiskLevel | null,
  options: { start?: boolean; destination?: boolean; eta?: string } = {},
): PlanCheckpoint {
  return {
    index,
    distance_miles: index === 0 ? 0 : 40,
    latitude,
    longitude,
    elapsed_seconds: index === 0 ? 0 : 7_200,
    eta_utc: options.eta ?? '2026-12-19T21:00:00+00:00',
    owned_miles: 20,
    is_start: Boolean(options.start),
    is_destination: Boolean(options.destination),
    weather:
      level === null
        ? { wind_speed_mph: null, rain_inches: 1.2, snowfall_inches: 0 }
        : { wind_speed_mph: 12.5, rain_inches: 0.1, snowfall_inches: 0 },
    weather_available: level !== null,
    risk: risk(level),
    risk_level: level,
    risk_reason: level
      ? `Weather risk is ${level}.`
      : 'Weather data is unavailable: wind speed missing.',
    risk_available: level !== null,
    load_rule_applied: false,
    load_rule_effect: null,
  }
}

function heatPoint(
  latitude: number,
  longitude: number,
  routeIds: string[],
  levels: Record<number, RiskLevel | null>,
): HeatmapPoint {
  return {
    latitude,
    longitude,
    route_ids: routeIds,
    hourly: Array.from({ length: 49 }, (_, offset) => {
      const level = offset in levels ? levels[offset] : 'Low'
      return {
        offset_hours: offset,
        time_utc: new Date(
          Date.parse('2026-12-19T21:00:00+00:00') + offset * 3_600_000,
        ).toISOString(),
        risk_level: level,
        risk_reason: level
          ? `Weather risk is ${level}.`
          : 'Weather data is unavailable: wind speed missing.',
        available: level !== null,
      }
    }),
  }
}

function makeRoute(
  routeId: string,
  label: string,
  coordinates: [number, number][],
  checkpoints: PlanCheckpoint[],
  complete: boolean,
): PlanRoute {
  return {
    id: routeId,
    route_id: routeId,
    label,
    distance_m: 64_373.76,
    distance_miles: 40,
    duration_seconds: 7_200,
    duration_minutes: 120,
    last_eta_utc: '2026-12-19T23:00:00+00:00',
    checkpoint_count: checkpoints.length,
    owned_miles_total: 40,
    complete,
    metrics: {
      complete,
      checkpoint_count: checkpoints.length,
      unavailable_checkpoint_count: complete ? 0 : 1,
      low_miles: 20,
      moderate_miles: 20,
      high_miles: 0,
      severe_miles: 0,
      no_travel_miles: 0,
      average_risk: complete ? 0.5 : null,
      duration_seconds: 7_200,
      duration_minutes: 120,
      owned_miles_total: 40,
    },
    geometry: { type: 'LineString', coordinates },
    geometry_point_count: coordinates.length,
    original_geometry_point_count: coordinates.length,
    checkpoints,
  }
}

function planFixture(): PlanResponse {
  const routeA = makeRoute(
    'A',
    'Direct',
    [
      [47.6062, -122.3321],
      [46.5, -122.5],
      [45.5231, -122.6765],
    ],
    [
      checkpoint(0, 47.6062, -122.3321, 'Low', {
        start: true,
        eta: '2026-12-19T21:00:00+00:00',
      }),
      checkpoint(1, 45.5231, -122.6765, 'Moderate', {
        destination: true,
        eta: '2026-12-19T23:00:00+00:00',
      }),
    ],
    true,
  )
  const routeB = makeRoute(
    'B',
    'Longer alternative',
    [
      [47.6062, -122.3321],
      [46.8, -122.9],
      [45.5231, -122.6765],
    ],
    [
      checkpoint(0, 47.6062, -122.3321, 'Low', { start: true }),
      checkpoint(1, 45.5231, -122.6765, null, { destination: true }),
    ],
    false,
  )
  return {
    origin: { lat: 47.6062, lon: -122.3321, label: 'Seattle, WA, USA' },
    destination: { lat: 45.5231, lon: -122.6765, label: 'Portland, OR, USA' },
    departure_utc: '2026-12-19T21:00:00+00:00',
    load_lbs: 20_000,
    checkpoint_interval_miles: 50,
    forecast_window: {
      start_utc: '2026-12-19T21:00:00+00:00',
      end_utc: '2026-12-22T00:00:00+00:00',
      hours: 52,
      last_route_eta_utc: '2026-12-19T23:30:00+00:00',
    },
    routes: [routeA, routeB],
    ranking: ['A'],
    recommendation: {
      recommended_route_id: 'A',
      action: 'recommend_route',
      reason: 'Route A is recommended.',
      ranked_route_ids: ['A'],
      incomplete_route_ids: ['B'],
    },
    recommended_route_id: 'A',
    heatmap_points: [
      heatPoint(47.3, -122.3, ['A', 'B'], { 0: 'Low', 1: 'Moderate' }),
      heatPoint(46.4, -122.6, ['A'], { 0: 'High', 1: null }),
    ],
    heatmap_point_count: 2,
    warnings: [],
    geometry_simplification: {
      tolerance_m: 25,
      original_points: 6,
      response_points: 6,
    },
    generated_at: '2026-12-16T12:00:00+00:00',
    elapsed_ms: 100,
    timings_ms: {
      geocoding: 1,
      routing: 2,
      sampling_weather: 3,
      risk_recommendation: 1,
      geometry_simplification: 1,
      total: 100,
    },
    route_cache_hit: false,
    ors_calls_used: 4,
    response_size_bytes: 2048,
  }
}

async function flushEffects() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('TripMap', () => {
  let container: HTMLDivElement
  let root: Root
  let fetchMock: ReturnType<typeof vi.fn>
  let fixture: PlanResponse

  beforeEach(() => {
    fake.reset()
    fixture = planFixture()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
    vi.unstubAllGlobals()
  })

  function renderMap(
    props: Partial<{
      data: PlanResponse | null
      origin: PlanResponse['origin'] | null
      destination: PlanResponse['destination'] | null
      selectedRouteId: string | null
      selectedHour: number
      timeZone: string
      layoutKey: string | number
      onSelectRoute: (routeId: string) => void
    }> = {},
  ) {
    const data = props.data === undefined ? fixture : props.data
    act(() => {
      root.render(
        <TripMap
          data={data}
          origin={props.origin ?? null}
          destination={props.destination ?? null}
          selectedRouteId={props.selectedRouteId ?? 'A'}
          selectedHour={props.selectedHour ?? 0}
          timeZone={props.timeZone ?? 'America/Los_Angeles'}
          layoutKey={props.layoutKey}
          onSelectRoute={props.onSelectRoute ?? vi.fn()}
        />,
      )
    })
  }

  it('creates one map, fits the selected route, and highlights its risk segments and markers', async () => {
    renderMap()
    await flushEffects()

    const state = fake.state
    expect(state.maps).toHaveLength(1)
    expect(state.maps[0].panes['weatherroute-routes'].style.zIndex).toBe('420')
    expect(state.maps[0].panes['weatherroute-checkpoints'].style.zIndex).toBe(
      '450',
    )
    expect(state.tileLayers).toHaveLength(1)
    expect(state.tileLayers[0].url).toContain('openstreetmap.org')
    expect(state.tileLayers[0].options.attribution).toContain('OpenStreetMap')
    expect(state.tileLayers[0].options.attribution).toContain('openrouteservice')
    expect(state.tileLayers[0].options.attribution).toContain('Open-Meteo')

    expect(state.fitBoundsCalls).toHaveLength(1)
    expect(state.fitBoundsCalls[0].bounds.coordinates).toEqual([
      [47.6062, -122.3321],
      [46.5, -122.5],
      [45.5231, -122.6765],
    ])
    expect(state.fitBoundsCalls[0].options.maxZoom).toBe(12)
    expect(state.fitBoundsCalls[0].options.paddingBottomRight).toEqual([32, 44])

    expect(state.polylines).toHaveLength(4)
    expect(state.polylines[0].options.color).toBe('#526F5C')
    expect(state.polylines[0].options.weight).toBe(7)
    expect(state.polylines[0].options.opacity).toBe(0)
    expect(state.polylines[1].options.weight).toBe(3)
    expect(state.polylines[1].options.opacity).toBe(0.45)
    expect(state.polylines[1].tooltip.text).toBe(
      'Route B — Longer alternative',
    )

    const segmentGroup = state.layerGroups[2]
    expect(segmentGroup.layers).toHaveLength(2)
    expect(segmentGroup.layers[0].options.color).toBe(RISK_COLORS.Low)
    expect(segmentGroup.layers[1].options.color).toBe(RISK_COLORS.Moderate)
    expect(segmentGroup.layers[0].options.weight).toBe(7)
    expect(segmentGroup.layers[0].options.opacity).toBe(1)
    expect(segmentGroup.layers[0].latlngs[0]).toEqual([47.6062, -122.3321])
    expect(
      segmentGroup.layers[1].latlngs[
        segmentGroup.layers[1].latlngs.length - 1
      ],
    ).toEqual([45.5231, -122.6765])
    expect(segmentGroup.layers[0].latlngs[segmentGroup.layers[0].latlngs.length - 1]).toEqual(
      segmentGroup.layers[1].latlngs[0],
    )

    expect(state.heatLayers).toHaveLength(5)
    expect(state.heatLayers.map((layer) => layer.addToCalls)).toEqual([
      1, 1, 1, 1, 1,
    ])
    for (const level of ['Low', 'Moderate', 'High', 'Severe', 'No Travel'] as const) {
      const layer = state.heatLayers.find(
        (item) =>
          item.options.gradient[0] === RISK_COLORS[level] &&
          item.options.gradient[1] === RISK_COLORS[level],
      )
      expect(layer).toBeTruthy()
      expect(layer.options.max).toBe(1)
    }
    const lowLayer = state.heatLayers.find(
      (layer) => layer.options.gradient[0] === RISK_COLORS.Low,
    )
    const highLayer = state.heatLayers.find(
      (layer) => layer.options.gradient[0] === RISK_COLORS.High,
    )
    expect(lowLayer.latlngs).toEqual([[47.3, -122.3, 1]])
    expect(highLayer.latlngs).toEqual([[46.4, -122.6, 1]])

    const checkpointGroup = state.layerGroups[1]
    expect(checkpointGroup.layers).toHaveLength(2)
    const startMarker = checkpointGroup.layers[0]
    const destinationMarker = checkpointGroup.layers[1]
    expect(startMarker.options.fillColor).toBe(RISK_COLORS.Low)
    expect(startMarker.options.radius).toBe(8)
    expect(startMarker.tooltip.text).toBe('Origin · Low')
    expect(destinationMarker.options.fillColor).toBe(RISK_COLORS.Moderate)
    expect(destinationMarker.tooltip.text).toBe('Destination · Moderate')

    const startPopupText = startMarker.popup.content.textContent as string
    expect(startPopupText).toContain('Origin — Seattle, WA, USA')
    expect(startPopupText).toContain('ETA:')
    expect(startPopupText).toContain('Wind: 12.5 mph')
    expect(startPopupText).toContain('Rain: 0.1 in')
    expect(startPopupText).toContain('Snow: 0 in')
    expect(startPopupText).toContain('Risk level: Low')
    expect(startPopupText).toContain('Weather risk is Low.')
    expect(destinationMarker.popup.content.textContent).toContain(
      'Risk level: Moderate',
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('updates heat and route selection without rebuilding the map or making API calls', async () => {
    const onSelectRoute = vi.fn()
    renderMap({ selectedRouteId: 'A', selectedHour: 0, onSelectRoute })
    await flushEffects()

    const state = fake.state
    expect(state.maps).toHaveLength(1)
    expect(state.polylines).toHaveLength(4)
    expect(state.heatLayers).toHaveLength(5)
    expect(state.markers).toHaveLength(2)
    for (const layer of state.heatLayers) {
      expect(layer.setLatLngsCalls).toHaveLength(1)
    }

    renderMap({ selectedRouteId: 'A', selectedHour: 1, onSelectRoute })
    await flushEffects()

    expect(state.maps).toHaveLength(1)
    expect(state.heatLayers).toHaveLength(5)
    expect(state.fitBoundsCalls).toHaveLength(1)
    for (const layer of state.heatLayers) {
      expect(layer.setLatLngsCalls).toHaveLength(2)
    }
    const moderateLayer = state.heatLayers.find(
      (layer) => layer.options.gradient[0] === RISK_COLORS.Moderate,
    )
    const lowLayer = state.heatLayers.find(
      (layer) => layer.options.gradient[0] === RISK_COLORS.Low,
    )
    const highLayer = state.heatLayers.find(
      (layer) => layer.options.gradient[0] === RISK_COLORS.High,
    )
    expect(moderateLayer.latlngs).toEqual([[47.3, -122.3, 1]])
    expect(lowLayer.latlngs).toEqual([])
    expect(highLayer.latlngs).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()

    // Clicking the route line also selects that route.
    state.polylines[1].handlers.click()
    expect(onSelectRoute).toHaveBeenCalledWith('B')

    renderMap({ selectedRouteId: 'B', selectedHour: 1, onSelectRoute })
    await flushEffects()

    expect(state.maps).toHaveLength(1)
    expect(state.polylines.length).toBeGreaterThanOrEqual(4)
    expect(state.fitBoundsCalls).toHaveLength(2)
    expect(state.fitBoundsCalls[1].bounds.coordinates).toEqual([
      [47.6062, -122.3321],
      [46.8, -122.9],
      [45.5231, -122.6765],
    ])
    expect(state.heatLayers).toHaveLength(5)
    expect(state.polylines[0].options.weight).toBe(5)
    expect(state.polylines[0].options.opacity).toBe(0.9)
    expect(state.polylines[1].options.weight).toBe(8)
    expect(state.polylines[1].options.opacity).toBe(0)
    const routeBSegments = state.layerGroups[2].layers
    expect(routeBSegments).toHaveLength(2)
    expect(routeBSegments[0].options.color).toBe(RISK_COLORS.Low)
    expect(routeBSegments[1].options.color).toBe('#94A3A8')
    expect(routeBSegments[0].options.weight).toBe(8)

    const checkpointGroup = state.layerGroups[1]
    expect(checkpointGroup.layers).toHaveLength(2)
    const routeBStart = checkpointGroup.layers[0]
    const routeBDestination = checkpointGroup.layers[1]
    expect(routeBStart.tooltip.text).toBe('Origin · Low')
    expect(routeBDestination.options.fillColor).toBe('#94A3A8')
    expect(routeBDestination.tooltip.text).toBe('Destination · Unavailable')
    expect(routeBDestination.popup.content.textContent).toContain(
      'Risk level: Unavailable',
    )
    expect(routeBDestination.popup.content.textContent).toContain(
      'Weather data is unavailable: wind speed missing.',
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows missing weather as unavailable even if a risk level is present', async () => {
    const routeB = fixture.routes[1]
    routeB.checkpoints[1] = {
      ...routeB.checkpoints[1],
      weather: {
        wind_speed_mph: null,
        rain_inches: null,
        snowfall_inches: null,
      },
      weather_available: false,
      risk_available: true,
      risk_level: 'Low',
      risk: risk('Low'),
    }
    renderMap({ selectedRouteId: 'B', selectedHour: 0 })
    await flushEffects()

    const checkpointGroup = fake.state.layerGroups[1]
    const destinationMarker = checkpointGroup.layers[1]
    expect(destinationMarker.options.fillColor).toBe('#94A3A8')
    expect(destinationMarker.tooltip.text).toBe('Destination · Unavailable')
    const popupText = destinationMarker.popup.content.textContent as string
    expect(popupText).toContain('Wind: Unavailable')
    expect(popupText).toContain('Rain: Unavailable')
    expect(popupText).toContain('Snow: Unavailable')
    expect(popupText).toContain('Risk level: Unavailable')
    expect(popupText).not.toContain('Risk level: Low')
  })

  it('invalidates map size on layout changes and window resize without rebuilding the map', async () => {
    renderMap({ layoutKey: 'form' })
    await flushEffects()

    const state = fake.state
    expect(state.maps).toHaveLength(1)
    const map = state.maps[0]
    const initialInvalidations = map.invalidateSizeCount

    renderMap({ layoutKey: 'summary' })
    await flushEffects()
    expect(state.maps).toHaveLength(1)
    expect(map.invalidateSizeCount).toBeGreaterThan(initialInvalidations)

    const afterLayoutChange = map.invalidateSizeCount
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    expect(state.maps).toHaveLength(1)
    expect(map.invalidateSizeCount).toBeGreaterThan(afterLayoutChange)
  })

  it('renders a full-height empty map on initial load when data is null', async () => {
    renderMap({ data: null, selectedRouteId: null, selectedHour: 0 })
    await flushEffects()

    expect(fake.state.maps).toHaveLength(1)
    expect(fake.state.maps[0].options.zoom).toBe(5)
    expect(fake.state.polylines).toHaveLength(0)
    expect(fake.state.markers).toHaveLength(0)
    expect(fake.state.fitBoundsCalls).toHaveLength(0)
    expect(fake.state.heatLayers).toHaveLength(5)
    for (const layer of fake.state.heatLayers) {
      expect(layer.latlngs).toEqual([])
    }
  })

  it('shows selected place markers and focuses the map before planning', async () => {
    const origin = fixture.origin
    const destination = fixture.destination
    renderMap({ data: null, origin, destination: null })
    await flushEffects()

    const state = fake.state
    const placeGroup = state.layerGroups[3]
    expect(placeGroup.layers).toHaveLength(1)
    expect(placeGroup.layers[0].tooltip.text).toBe(
      'Origin · Seattle, WA, USA',
    )
    expect(placeGroup.layers[0].options.fillColor).toBe('#22A06B')
    expect(state.setViewCalls).toEqual([
      { center: [origin.lat, origin.lon], zoom: 9, options: undefined },
    ])
    expect(state.fitBoundsCalls).toHaveLength(0)

    renderMap({ data: null, origin, destination })
    await flushEffects()

    expect(placeGroup.layers).toHaveLength(2)
    expect(placeGroup.layers[1].tooltip.text).toBe(
      'Destination · Portland, OR, USA',
    )
    expect(placeGroup.layers[1].options.fillColor).toBe('#E5484D')
    expect(state.fitBoundsCalls).toHaveLength(1)
    expect(state.fitBoundsCalls[0].bounds.coordinates).toEqual([
      [origin.lat, origin.lon],
      [destination.lat, destination.lon],
    ])
    expect(state.fitBoundsCalls[0].options.maxZoom).toBe(10)

    renderMap({ data: fixture })
    await flushEffects()

    expect(placeGroup.layers).toHaveLength(0)
    expect(state.fitBoundsCalls).toHaveLength(2)
    expect(state.fitBoundsCalls[1].bounds.coordinates).toEqual(
      fixture.routes[0].geometry.coordinates,
    )
    expect(state.layerGroups[1].layers).toHaveLength(2)
    expect(state.layerGroups[2].layers).toHaveLength(2)
  })

  it('clears route and checkpoint layers when plan data is cleared', async () => {
    renderMap()
    await flushEffects()

    const state = fake.state
    expect(state.layerGroups[0].layers).toHaveLength(2)
    expect(state.layerGroups[1].layers).toHaveLength(2)
    expect(state.layerGroups[2].layers).toHaveLength(2)

    renderMap({
      data: null,
      origin: fixture.origin,
      destination: fixture.destination,
    })
    await flushEffects()

    expect(state.layerGroups[0].layers).toHaveLength(0)
    expect(state.layerGroups[1].layers).toHaveLength(0)
    expect(state.layerGroups[2].layers).toHaveLength(0)
    expect(state.layerGroups[3].layers).toHaveLength(2)
    expect(state.fitBoundsCalls).toHaveLength(2)
    expect(state.fitBoundsCalls[1].bounds.coordinates).toEqual([
      [fixture.origin.lat, fixture.origin.lon],
      [fixture.destination.lat, fixture.destination.lon],
    ])
  })
})
