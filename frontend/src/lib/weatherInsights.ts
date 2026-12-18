import type { PlanCheckpoint, PlanRoute, RiskLevel } from './api'
import { displayedCheckpointRisk, RISK_LEVELS } from './mapDisplay'

/**
 * Wind bands displayed for context only. They mirror the backend's wind
 * thresholds; the UI never recalculates checkpoint risk from them.
 */
export const WIND_THRESHOLDS = [25, 35, 45, 55] as const

export interface WindThresholdBand {
  level: RiskLevel
  rangeLabel: string
}

export const WIND_THRESHOLD_BANDS: readonly WindThresholdBand[] = [
  { level: 'Low', rangeLabel: 'Under 25 mph' },
  { level: 'Moderate', rangeLabel: '25 to under 35 mph' },
  { level: 'High', rangeLabel: '35 to under 45 mph' },
  { level: 'Severe', rangeLabel: '45 to under 55 mph' },
  { level: 'No Travel', rangeLabel: '55 mph or higher' },
]

interface OrderedCheckpoint {
  checkpoint: PlanCheckpoint
  distanceMiles: number
}

function orderedCheckpoints(
  route: Pick<PlanRoute, 'checkpoints'>,
): OrderedCheckpoint[] {
  return route.checkpoints
    .map((checkpoint, order) => ({
      checkpoint,
      order,
      distanceMiles: Number(checkpoint.distance_miles),
    }))
    .filter(
      (entry) =>
        Number.isFinite(entry.distanceMiles) && entry.distanceMiles >= 0,
    )
    .sort(
      (left, right) =>
        left.checkpoint.index - right.checkpoint.index ||
        left.order - right.order,
    )
    .map(({ checkpoint, distanceMiles }) => ({ checkpoint, distanceMiles }))
}

function totalMilesFor(
  route: Pick<PlanRoute, 'distance_miles'>,
  points: readonly { distanceMiles: number }[],
): number {
  const routeMiles = Number(route.distance_miles)
  const checkpointMiles = points.reduce(
    (maximum, point) => Math.max(maximum, point.distanceMiles),
    0,
  )
  const total = Math.max(
    Number.isFinite(routeMiles) && routeMiles > 0 ? routeMiles : 0,
    checkpointMiles,
  )
  return total > 0 ? total : 1
}

export interface RiskDistancePoint {
  checkpointIndex: number
  distanceMiles: number
  riskLevel: RiskLevel | null
}

export interface RatedRiskDistancePoint extends RiskDistancePoint {
  riskLevel: RiskLevel
}

export interface RiskDistanceSeries {
  points: RiskDistancePoint[]
  segments: RatedRiskDistancePoint[][]
  totalMiles: number
  availableCount: number
  unavailableCount: number
}

/**
 * Builds the risk-by-distance series using backend risk levels only.
 * Consecutive available checkpoints form line segments; unavailable points
 * break the line and are kept as separate markers.
 */
export function buildRiskDistanceSeries(
  route: Pick<PlanRoute, 'checkpoints' | 'distance_miles'>,
): RiskDistanceSeries {
  const ordered = orderedCheckpoints(route)
  const points: RiskDistancePoint[] = []
  const segments: RatedRiskDistancePoint[][] = []
  let currentSegment: RatedRiskDistancePoint[] = []

  for (const { checkpoint, distanceMiles } of ordered) {
    const riskLevel = displayedCheckpointRisk(checkpoint)
    if (riskLevel === null) {
      points.push({
        checkpointIndex: checkpoint.index,
        distanceMiles,
        riskLevel: null,
      })
      if (currentSegment.length > 0) {
        segments.push(currentSegment)
        currentSegment = []
      }
      continue
    }

    const point: RatedRiskDistancePoint = {
      checkpointIndex: checkpoint.index,
      distanceMiles,
      riskLevel,
    }
    points.push(point)
    currentSegment.push(point)
  }

  if (currentSegment.length > 0) segments.push(currentSegment)

  const availableCount = points.filter(
    (point) => point.riskLevel !== null,
  ).length
  return {
    points,
    segments,
    totalMiles: totalMilesFor(route, ordered),
    availableCount,
    unavailableCount: points.length - availableCount,
  }
}

/**
 * Returns a reported wind value only when weather is available and the value
 * is a finite, non-negative number. Stale numbers behind weather_available
 * false are ignored.
 */
export function checkpointWindMph(checkpoint: PlanCheckpoint): number | null {
  if (!checkpoint.weather_available) return null
  const value = checkpoint.weather.wind_speed_mph
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null
  }
  return value
}

export function windAxisMax(maxWindMph: number): number {
  const safeMaximum =
    Number.isFinite(maxWindMph) && maxWindMph > 0 ? maxWindMph : 0
  return Math.max(60, Math.ceil(safeMaximum / 10) * 10)
}

export interface WindDistancePoint {
  checkpointIndex: number
  distanceMiles: number
  windSpeedMph: number
  riskLevel: RiskLevel | null
}

export interface WindDistanceSeries {
  /** Only checkpoints with an available wind reading are plotted. */
  points: WindDistancePoint[]
  segments: WindDistancePoint[][]
  totalMiles: number
  checkpointCount: number
  availableCount: number
  unavailableCount: number
  maxWindMph: number
  axisMaxMph: number
}

/**
 * Builds the wind-speed series from real checkpoint readings. Missing values
 * are skipped and break line segments rather than being plotted as zero.
 */
export function buildWindDistanceSeries(
  route: Pick<PlanRoute, 'checkpoints' | 'distance_miles'>,
): WindDistanceSeries {
  const ordered = orderedCheckpoints(route)
  const points: WindDistancePoint[] = []
  const segments: WindDistancePoint[][] = []
  let currentSegment: WindDistancePoint[] = []
  let maxWindMph = 0

  const flushSegment = () => {
    if (currentSegment.length > 0) {
      segments.push(currentSegment)
      currentSegment = []
    }
  }

  for (const { checkpoint, distanceMiles } of ordered) {
    const windSpeedMph = checkpointWindMph(checkpoint)
    if (windSpeedMph === null) {
      flushSegment()
      continue
    }

    const point: WindDistancePoint = {
      checkpointIndex: checkpoint.index,
      distanceMiles,
      windSpeedMph,
      riskLevel: displayedCheckpointRisk(checkpoint),
    }
    points.push(point)
    currentSegment.push(point)
    maxWindMph = Math.max(maxWindMph, windSpeedMph)
  }
  flushSegment()

  const availableCount = points.length
  return {
    points,
    segments,
    totalMiles: totalMilesFor(route, ordered),
    checkpointCount: ordered.length,
    availableCount,
    unavailableCount: ordered.length - availableCount,
    maxWindMph,
    axisMaxMph: windAxisMax(maxWindMph),
  }
}

export interface RankedCheckpoint {
  checkpoint: PlanCheckpoint
  riskLevel: RiskLevel
}

export interface WorstCheckpointRanking {
  items: RankedCheckpoint[]
  totalCount: number
  ratedCount: number
  unavailableCount: number
}

/**
 * Ranks checkpoints by the backend risk level, highest first, keeping route
 * order for ties. Unavailable checkpoints are counted but never ranked as Low.
 */
export function rankWorstCheckpoints(
  route: Pick<PlanRoute, 'checkpoints'>,
  limit = 3,
): WorstCheckpointRanking {
  const ordered = [...route.checkpoints].sort(
    (left, right) => left.index - right.index,
  )
  const rated: RankedCheckpoint[] = []

  for (const checkpoint of ordered) {
    const riskLevel = displayedCheckpointRisk(checkpoint)
    if (riskLevel !== null) {
      rated.push({ checkpoint, riskLevel })
    }
  }

  const riskRank = (level: RiskLevel) => RISK_LEVELS.indexOf(level)
  rated.sort(
    (left, right) =>
      riskRank(right.riskLevel) - riskRank(left.riskLevel) ||
      left.checkpoint.index - right.checkpoint.index,
  )

  const safeLimit = Number.isFinite(limit)
    ? Math.max(0, Math.floor(limit))
    : 3

  return {
    items: rated.slice(0, safeLimit),
    totalCount: ordered.length,
    ratedCount: rated.length,
    unavailableCount: ordered.length - rated.length,
  }
}
