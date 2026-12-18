import type { PlanCheckpoint, PlanRoute } from './api'
import type { LatLngPair } from './mapDisplay'

export interface LivePosition {
  lat: number
  lon: number
  source: 'gps' | 'simulated'
  accuracyMeters?: number | null
}

export interface RouteProgress {
  progressMiles: number
  totalMiles: number
  offRouteMiles: number
  nearestIndex: number
  progressRatio: number
}

const EARTH_RADIUS_MILES = 3958.7613

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180
}

export function haversineMiles(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const dLat = toRadians(lat2 - lat1)
  const dLon = toRadians(lon2 - lon1)
  const sinLat = Math.sin(dLat / 2)
  const sinLon = Math.sin(dLon / 2)
  const a =
    sinLat * sinLat +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * sinLon * sinLon
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return EARTH_RADIUS_MILES * c
}

export function routeProgressForPosition(
  lat: number,
  lon: number,
  route: Pick<PlanRoute, 'geometry' | 'distance_miles'>,
): RouteProgress {
  const geometry = route.geometry.coordinates
  if (geometry.length === 0) {
    return {
      progressMiles: 0,
      totalMiles: route.distance_miles,
      offRouteMiles: 0,
      nearestIndex: 0,
      progressRatio: 0,
    }
  }

  let nearestIndex = 0
  let minDistance = Infinity
  const cumulativeMiles: number[] = [0]

  for (let i = 0; i < geometry.length; i += 1) {
    const [ptLat, ptLon] = geometry[i]
    if (i > 0) {
      const [prevLat, prevLon] = geometry[i - 1]
      cumulativeMiles.push(
        cumulativeMiles[i - 1] + haversineMiles(prevLat, prevLon, ptLat, ptLon),
      )
    }
    const dist = haversineMiles(lat, lon, ptLat, ptLon)
    if (dist < minDistance) {
      minDistance = dist
      nearestIndex = i
    }
  }

  const geometryTotal = cumulativeMiles[cumulativeMiles.length - 1] || 0
  const totalMiles = route.distance_miles > 0 ? route.distance_miles : geometryTotal
  const ratio =
    geometryTotal > 0
      ? Math.min(1, Math.max(0, cumulativeMiles[nearestIndex] / geometryTotal))
      : 0

  return {
    progressMiles: totalMiles * ratio,
    totalMiles,
    offRouteMiles: Number.isFinite(minDistance) ? minDistance : 0,
    nearestIndex,
    progressRatio: ratio,
  }
}

export function nextCheckpointAhead(
  progressMiles: number,
  checkpoints: readonly PlanCheckpoint[],
): { checkpoint: PlanCheckpoint | null; milesRemaining: number } {
  if (checkpoints.length === 0) {
    return { checkpoint: null, milesRemaining: 0 }
  }

  const ahead =
    checkpoints.find(
      (cp) => !cp.is_start && cp.distance_miles >= progressMiles - 0.25,
    ) ?? checkpoints[checkpoints.length - 1]

  return {
    checkpoint: ahead,
    milesRemaining: Math.max(0, ahead.distance_miles - progressMiles),
  }
}

export function interpolateAlongGeometry(
  geometry: PlanRoute['geometry'],
  ratio: number,
): LatLngPair | null {
  const coords = geometry.coordinates
  if (coords.length === 0) return null
  if (coords.length === 1 || ratio <= 0) return coords[0]
  if (ratio >= 1) return coords[coords.length - 1]

  const indexFloat = ratio * (coords.length - 1)
  const lower = Math.floor(indexFloat)
  const upper = Math.min(coords.length - 1, lower + 1)
  const t = indexFloat - lower
  const [lat1, lon1] = coords[lower]
  const [lat2, lon2] = coords[upper]
  return [lat1 + (lat2 - lat1) * t, lon1 + (lon2 - lon1) * t]
}
