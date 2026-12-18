import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as L from 'leaflet'

import type {
  PlanCheckpoint,
  PlanPlaceInput,
  PlanResponse,
  RiskLevel,
} from '../lib/api'
import {
  ensureHeatPlugin,
  type HeatLayerLike,
} from '../lib/leafletHeat'
import type { LivePosition } from '../lib/liveTracking'
import {
  displayedCheckpointRisk,
  formatWeatherValue,
  heatDataForHour,
  heatLayerOptionsForLevel,
  RISK_LEVELS,
  riskColor,
  riskSegmentsForRoute,
  routeLineColor,
  type HeatDataForHour,
} from '../lib/mapDisplay'
import { formatLocalDateTime, formatNumber, riskLabel } from '../lib/planForm'

interface TripMapProps {
  data: PlanResponse | null
  origin?: PlanPlaceInput | null
  destination?: PlanPlaceInput | null
  selectedRouteId: string | null
  selectedHour: number
  timeZone: string
  layoutKey?: string | number
  livePosition?: LivePosition | null
  followLivePosition?: boolean
  onSelectRoute: (routeId: string) => void
}

const DEFAULT_CENTER: [number, number] = [22.5937, 78.9629]
const DEFAULT_ZOOM = 5

const OSM_TILES = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const MAP_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors' +
  ' · Routing &amp; geocoding: <a href="https://openrouteservice.org/" target="_blank" rel="noreferrer">openrouteservice</a>' +
  ' · Weather: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>'

interface RouteLineEntry {
  routeId: string
  index: number
  isRecommended: boolean
  line: L.Polyline
}

function checkpointPlaceLabel(
  checkpoint: PlanCheckpoint,
  data: PlanResponse,
): string {
  if (checkpoint.is_start) return `Origin — ${data.origin.label}`
  if (checkpoint.is_destination) return `Destination — ${data.destination.label}`
  return `Checkpoint ${checkpoint.index}`
}

function appendPopupLine(
  container: HTMLElement,
  className: string,
  text: string,
): HTMLParagraphElement {
  const line = document.createElement('p')
  line.className = className
  line.textContent = text
  container.appendChild(line)
  return line
}

function popupWeatherValue(
  value: number | null,
  unit: string,
  maximumFractionDigits = 2,
): string {
  if (value === null || !Number.isFinite(value)) return 'Unavailable'
  return formatWeatherValue(value, unit, maximumFractionDigits)
}

function createCheckpointPopup(
  checkpoint: PlanCheckpoint,
  data: PlanResponse,
  timeZone: string,
): HTMLElement {
  const container = document.createElement('div')
  container.className = 'wr-popup'

  const heading = document.createElement('p')
  heading.className = 'wr-popup-title'
  heading.textContent = checkpointPlaceLabel(checkpoint, data)
  container.appendChild(heading)

  appendPopupLine(
    container,
    'wr-popup-meta',
    `${formatNumber(checkpoint.distance_miles, 1)} mi from start`,
  )

  const etaLine = document.createElement('p')
  etaLine.className = 'wr-popup-eta'
  const etaLabel = document.createElement('strong')
  etaLabel.textContent = 'ETA: '
  etaLine.appendChild(etaLabel)
  etaLine.appendChild(
    document.createTextNode(formatLocalDateTime(checkpoint.eta_utc, { timeZone })),
  )
  container.appendChild(etaLine)

  const weatherAvailable = checkpoint.weather_available
  const windText = weatherAvailable
    ? popupWeatherValue(checkpoint.weather.wind_speed_mph, 'mph', 1)
    : 'Unavailable'
  const rainText = weatherAvailable
    ? popupWeatherValue(checkpoint.weather.rain_inches, 'in')
    : 'Unavailable'
  const snowText = weatherAvailable
    ? popupWeatherValue(checkpoint.weather.snowfall_inches, 'in')
    : 'Unavailable'
  const weatherText = `Wind: ${windText} · Rain: ${rainText} · Snow: ${snowText}`
  appendPopupLine(container, 'wr-popup-weather', weatherText)

  const displayedLevel = displayedCheckpointRisk(checkpoint)
  const level = riskLabel(displayedLevel)
  const riskLine = document.createElement('p')
  riskLine.className = 'wr-popup-risk'
  const swatch = document.createElement('span')
  swatch.className = 'wr-popup-swatch'
  swatch.style.backgroundColor = riskColor(displayedLevel)
  swatch.setAttribute('aria-hidden', 'true')
  const riskText = document.createElement('strong')
  riskText.textContent = `Risk level: ${level}`
  riskLine.appendChild(swatch)
  riskLine.appendChild(riskText)
  container.appendChild(riskLine)

  appendPopupLine(
    container,
    'wr-popup-reason',
    checkpoint.risk_reason || 'No risk reason was returned for this checkpoint.',
  )

  return container
}

export function TripMap({
  data,
  origin = null,
  destination = null,
  selectedRouteId,
  selectedHour,
  timeZone,
  layoutKey,
  livePosition = null,
  followLivePosition = true,
  onSelectRoute,
}: TripMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const routeGroupRef = useRef<L.LayerGroup | null>(null)
  const routeSegmentGroupRef = useRef<L.LayerGroup | null>(null)
  const checkpointGroupRef = useRef<L.LayerGroup | null>(null)
  const placeGroupRef = useRef<L.LayerGroup | null>(null)
  const liveGroupRef = useRef<L.LayerGroup | null>(null)
  const routeLinesRef = useRef<RouteLineEntry[]>([])
  const heatLayersRef = useRef<Partial<Record<RiskLevel, HeatLayerLike>> | null>(
    null,
  )
  const initialCenterRef = useRef<[number, number]>(
    data ? [data.origin.lat, data.origin.lon] : DEFAULT_CENTER,
  )
  const initialZoomRef = useRef<number>(data ? 6 : DEFAULT_ZOOM)
  const onSelectRouteRef = useRef(onSelectRoute)
  const [heatError, setHeatError] = useState<string | null>(null)

  const heatData = useMemo(
    () => heatDataForHour(data?.heatmap_points ?? [], selectedHour),
    [data, selectedHour],
  )
  const heatDataRef = useRef<HeatDataForHour>(heatData)

  useEffect(() => {
    onSelectRouteRef.current = onSelectRoute
  }, [onSelectRoute])

  const applyHeatData = useCallback((nextHeatData: HeatDataForHour) => {
    const layers = heatLayersRef.current
    if (!layers) return
    for (const level of RISK_LEVELS) {
      layers[level]?.setLatLngs(nextHeatData.byLevel[level])
    }
  }, [])

  // Create the Leaflet map once per mounted result. Route selection and slider
  // changes update existing layers below; they never recreate the map.
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const map = L.map(container, {
      center: initialCenterRef.current,
      zoom: initialZoomRef.current,
      minZoom: 3,
      worldCopyJump: true,
    })

    map.createPane('weatherroute-routes')
    const routePane = map.getPane('weatherroute-routes')
    if (routePane) routePane.style.zIndex = '420'
    map.createPane('weatherroute-checkpoints')
    const checkpointPane = map.getPane('weatherroute-checkpoints')
    if (checkpointPane) checkpointPane.style.zIndex = '450'

    L.tileLayer(OSM_TILES, {
      maxZoom: 19,
      attribution: MAP_ATTRIBUTION,
    }).addTo(map)

    routeGroupRef.current = L.layerGroup().addTo(map)
    checkpointGroupRef.current = L.layerGroup().addTo(map)
    routeSegmentGroupRef.current = L.layerGroup().addTo(map)
    placeGroupRef.current = L.layerGroup().addTo(map)
    liveGroupRef.current = L.layerGroup().addTo(map)
    mapRef.current = map

    let cancelled = false
    ensureHeatPlugin()
      .then((createHeatLayer) => {
        if (cancelled || mapRef.current !== map) return
        const layers: Partial<Record<RiskLevel, HeatLayerLike>> = {}
        // Lowest to highest: later layers sit on top, so overlapping risk
        // levels display the highest actual risk rather than a blended one.
        for (const level of RISK_LEVELS) {
          const layer = createHeatLayer(
            [],
            heatLayerOptionsForLevel(level),
          )
          layer.addTo(map)
          layers[level] = layer
        }
        heatLayersRef.current = layers
        applyHeatData(heatDataRef.current)
      })
      .catch(() => {
        if (!cancelled) {
          setHeatError('The corridor heatmap layer could not be loaded.')
        }
      })

    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize()
      })
      resizeObserver.observe(container)
    }
    const handleWindowResize = () => {
      map.invalidateSize()
    }
    window.addEventListener('resize', handleWindowResize)
    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 0)

    return () => {
      cancelled = true
      window.clearTimeout(resizeTimer)
      window.removeEventListener('resize', handleWindowResize)
      resizeObserver?.disconnect()
      heatLayersRef.current = null
      routeLinesRef.current = []
      routeGroupRef.current = null
      routeSegmentGroupRef.current = null
      checkpointGroupRef.current = null
      placeGroupRef.current = null
      mapRef.current = null
      map.remove()
    }
  }, [applyHeatData])

  useEffect(() => {
    heatDataRef.current = heatData
    applyHeatData(heatData)
  }, [heatData, applyHeatData])

  // Invalidate the map after layout changes such as form collapse/expand and
  // the mobile/desktop switch. ResizeObserver and window resize cover actual
  // container changes; this covers same-size layout transitions as well.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const layoutTimer = window.setTimeout(() => map.invalidateSize(), 0)
    return () => window.clearTimeout(layoutTimer)
  }, [layoutKey])

  // Fit the map to the selected route whenever a new plan is provided or the
  // selected route changes. Slider changes do not refit the map.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !data) return
    const selectedRoute =
      data.routes.find((route) => route.route_id === selectedRouteId) ??
      data.routes.find(
        (route) => route.route_id === data.recommended_route_id,
      ) ??
      data.routes[0]
    const coordinates: L.LatLngTuple[] = []
    if (selectedRoute) {
      for (const [latitude, longitude] of selectedRoute.geometry.coordinates) {
        coordinates.push([latitude, longitude])
      }
    }
    if (coordinates.length === 0) {
      coordinates.push([data.origin.lat, data.origin.lon])
      coordinates.push([data.destination.lat, data.destination.lon])
    }
    if (coordinates.length === 0) return
    const bounds = L.latLngBounds(coordinates)
    if (!bounds.isValid()) return
    map.fitBounds(bounds, {
      paddingTopLeft: [32, 32],
      paddingBottomRight: [32, 44],
      maxZoom: 12,
    })
  }, [data, selectedRouteId])

  // Create the base route polylines for the plan.
  useEffect(() => {
    const group = routeGroupRef.current
    if (!group) return
    if (!data) {
      group.clearLayers()
      routeLinesRef.current = []
      return
    }
    const entries: RouteLineEntry[] = []
    data.routes.forEach((route, index) => {
      const coordinates = route.geometry.coordinates.map(
        ([latitude, longitude]) => [latitude, longitude] as L.LatLngTuple,
      )
      if (coordinates.length < 2) return
      const isRecommended = data.recommended_route_id === route.route_id
      const line = L.polyline(coordinates, {
        pane: 'weatherroute-routes',
        color: routeLineColor(index, isRecommended),
        weight: isRecommended ? 5 : 3,
        opacity: isRecommended ? 0.9 : 0.45,
        lineCap: 'round',
        lineJoin: 'round',
      })
      line.bindTooltip(
        `Route ${route.route_id}${route.label ? ` — ${route.label}` : ''}`,
        { sticky: true },
      )
      line.on('click', () => onSelectRouteRef.current(route.route_id))
      line.addTo(group)
      entries.push({
        routeId: route.route_id,
        index,
        isRecommended,
        line,
      })
    })
    routeLinesRef.current = entries

    return () => {
      for (const entry of entries) {
        entry.line.off()
      }
      group.clearLayers()
      routeLinesRef.current = []
    }
  }, [data])

  // Update base route visibility and draw the selected route as checkpoint
  // risk-coloured segments using backend risk levels and owned distances.
  useEffect(() => {
    const segmentGroup = routeSegmentGroupRef.current
    if (!segmentGroup) return
    segmentGroup.clearLayers()

    for (const entry of routeLinesRef.current) {
      const isSelected = entry.routeId === selectedRouteId
      const isRecommended = entry.isRecommended
      entry.line.setStyle({
        color: routeLineColor(entry.index, isRecommended),
        weight: isSelected ? (isRecommended ? 7 : 8) : isRecommended ? 5 : 3,
        opacity: isSelected ? 0 : isRecommended ? 0.9 : 0.45,
      })
      // Keep the selected route and recommended route visible in layer order;
      // risk segments are added below before being brought to front.
      if (isSelected) entry.line.bringToFront()
      if (isRecommended) entry.line.bringToFront()
    }

    if (!data || !selectedRouteId) return
    const selectedRoute = data.routes.find(
      (route) => route.route_id === selectedRouteId,
    )
    if (!selectedRoute) return

    const segments = riskSegmentsForRoute(selectedRoute)
    const weight =
      data.recommended_route_id === selectedRoute.route_id ? 7 : 8
    for (const segment of segments) {
      const line = L.polyline(segment.coordinates, {
        pane: 'weatherroute-routes',
        color: segment.color,
        weight,
        opacity: 1,
        lineCap: 'round',
        lineJoin: 'round',
      })
      line.bindTooltip(
        `Route ${selectedRoute.route_id}${selectedRoute.label ? ` — ${selectedRoute.label}` : ''} · ${riskLabel(segment.level)} · ${formatNumber(segment.ownedMiles, 1)} mi owned`,
        { sticky: true },
      )
      line.on('click', () =>
        onSelectRouteRef.current(selectedRoute.route_id),
      )
      line.addTo(segmentGroup)
      line.bringToFront()
    }
  }, [data, selectedRouteId])

  // Rebuild checkpoint markers only when the selected route changes. Each
  // marker's color and text come directly from the server's risk fields.
  useEffect(() => {
    const group = checkpointGroupRef.current
    if (!group) return
    group.clearLayers()
    if (!data) return

    const route = data.routes.find(
      (item) => item.route_id === selectedRouteId,
    )
    if (!route) return

    for (const checkpoint of route.checkpoints) {
      const displayedLevel = displayedCheckpointRisk(checkpoint)
      const level = riskLabel(displayedLevel)
      const isEndpoint = checkpoint.is_start || checkpoint.is_destination
      const marker = L.circleMarker(
        [checkpoint.latitude, checkpoint.longitude],
        {
          pane: 'weatherroute-checkpoints',
          radius: isEndpoint ? 8 : 5.5,
          color: '#f8fafc',
          weight: isEndpoint ? 2.5 : 1.5,
          fillColor: riskColor(displayedLevel),
          fillOpacity: 0.95,
          opacity: 1,
        },
      )
      marker.bindPopup(createCheckpointPopup(checkpoint, data, timeZone), {
        maxWidth: 330,
        className: 'weatherroute-popup',
        autoPanPaddingTopLeft: [64, 12],
        autoPanPaddingBottomRight: [12, 12],
      })
      if (checkpoint.is_start) {
        marker.bindTooltip(`Origin · ${level}`, {
          permanent: true,
          direction: 'top',
          offset: [0, -10],
          className: 'weatherroute-endpoint-label',
        })
      } else if (checkpoint.is_destination) {
        marker.bindTooltip(`Destination · ${level}`, {
          permanent: true,
          direction: 'top',
          offset: [0, -10],
          className: 'weatherroute-endpoint-label',
        })
      } else {
        marker.bindTooltip(`Checkpoint ${checkpoint.index} · ${level}`, {
          direction: 'top',
          offset: [0, -8],
          className: 'weatherroute-checkpoint-label',
        })
      }
      marker.addTo(group)
    }
  }, [data, selectedRouteId, timeZone])

  // Show selected trip places before planning and clear them once a plan is
  // displayed (the plan's checkpoint markers represent origin/destination).
  useEffect(() => {
    const group = placeGroupRef.current
    if (!group) return
    group.clearLayers()
    if (data) return

    const places: {
      kind: string
      place: PlanPlaceInput
      fillColor: string
    }[] = []
    if (origin) {
      places.push({ kind: 'Origin', place: origin, fillColor: '#22A06B' })
    }
    if (destination) {
      places.push({
        kind: 'Destination',
        place: destination,
        fillColor: '#E5484D',
      })
    }

    for (const { kind, place, fillColor } of places) {
      const marker = L.circleMarker([place.lat, place.lon], {
        pane: 'weatherroute-checkpoints',
        radius: 8,
        color: '#ffffff',
        weight: 2.5,
        fillColor,
        fillOpacity: 0.95,
        opacity: 1,
      })
      marker.bindTooltip(`${kind} · ${place.label || kind}`, {
        permanent: true,
        direction: 'top',
        offset: [0, -10],
        className: 'weatherroute-endpoint-label',
      })
      marker.addTo(group)
    }
  }, [data, origin, destination])

  // Before planning, focus the selected place or fit both selected places.
  // Once a plan exists, the route-fitting effect above owns the viewport.
  useEffect(() => {
    const map = mapRef.current
    if (!map || data) return
    if (origin && destination) {
      const bounds = L.latLngBounds([
        [origin.lat, origin.lon],
        [destination.lat, destination.lon],
      ])
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [48, 48], maxZoom: 10 })
      }
      return
    }
    const place = origin ?? destination
    if (place) {
      map.setView([place.lat, place.lon], 9)
    }
  }, [data, origin, destination])

  useEffect(() => {
    const group = liveGroupRef.current
    const map = mapRef.current
    if (!group) return
    group.clearLayers()
    if (!livePosition) return

    const marker = L.circleMarker([livePosition.lat, livePosition.lon], {
      pane: 'weatherroute-checkpoints',
      radius: 9,
      color: '#FFFFFF',
      weight: 3,
      fillColor: '#C58A4B',
      fillOpacity: 1,
      opacity: 1,
    })
    marker.bindTooltip(
      livePosition.source === 'gps' ? 'Live location' : 'Simulated truck',
      {
        direction: 'top',
        offset: [0, -10],
      },
    )
    marker.addTo(group)

    if (followLivePosition && map) {
      map.panTo([livePosition.lat, livePosition.lon])
    }
  }, [livePosition, followLivePosition])

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        role="region"
        aria-label="Map showing all routes, checkpoint risk markers, and the corridor heatmap"
        className="h-full w-full bg-map"
      />
      {heatError && (
        <p
          role="status"
          className="absolute top-3 left-1/2 z-[650] w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 rounded-md border border-border bg-card px-3 py-2 text-xs text-warning-text"
        >
          {heatError}
        </p>
      )}
    </div>
  )
}
