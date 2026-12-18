import type { PlanResponse, PlanRoute, RiskLevel } from './api'
import { formatDuration, RISK_LEVELS, routeRiskMiles } from './mapDisplay'
import { formatLocalDateTime, formatNumber } from './planForm'

export type RecommendationStatusColor =
  | 'var(--primary)'
  | 'var(--warning)'
  | 'var(--danger)'

export interface RecommendationSummary {
  title: string
  badgeLabel: string
  statusColor: RecommendationStatusColor
  recommendedRoute: PlanRoute | null
  worstRisk: RiskLevel | null
}

export function worstRiskForRoute(route: PlanRoute): RiskLevel | null {
  if (!route.metrics.complete || route.metrics.average_risk === null) return null
  for (const level of [...RISK_LEVELS].reverse()) {
    if (routeRiskMiles(route.metrics, level) > 0) return level
  }
  return null
}

function recommendationTitle(
  data: PlanResponse,
  recommendedRoute: PlanRoute | null,
): string {
  const recommendation = data.recommendation
  if (recommendation.action === 'recommend_route') {
    const id = recommendation.recommended_route_id
    return recommendedRoute?.label
      ? `Route ${id} — ${recommendedRoute.label}`
      : `Route ${id}`
  }
  if (recommendation.action === 'delay_departure') {
    return 'Delay departure recommended'
  }
  if (recommendation.action === 'no_complete_route') {
    return 'No complete route available'
  }
  return 'Recommendation'
}

export function recommendationSummary(
  data: PlanResponse,
): RecommendationSummary {
  const { recommendation } = data
  const recommendedRoute =
    recommendation.action === 'recommend_route'
      ? (data.routes.find(
          (route) => route.route_id === recommendation.recommended_route_id,
        ) ?? null)
      : null
  const statusColor: RecommendationStatusColor =
    recommendation.action === 'recommend_route'
      ? 'var(--primary)'
      : recommendation.action === 'delay_departure'
        ? 'var(--warning)'
        : 'var(--danger)'
  const badgeLabel =
    recommendation.action === 'recommend_route'
      ? 'Recommended route'
      : recommendation.action === 'delay_departure'
        ? 'Delay departure'
        : recommendation.action === 'no_complete_route'
          ? 'No complete route'
          : 'Recommendation'

  return {
    title: recommendationTitle(data, recommendedRoute),
    badgeLabel,
    statusColor,
    recommendedRoute,
    worstRisk: recommendedRoute ? worstRiskForRoute(recommendedRoute) : null,
  }
}

export function buildTripSummary(
  data: PlanResponse,
  timeZone: string,
): string {
  const summary = recommendationSummary(data)
  const lines = [
    `WeatherRoute trip: ${data.origin.label} → ${data.destination.label}`,
    `Departure: ${formatLocalDateTime(data.departure_utc, { timeZone })}`,
    `Load: ${formatNumber(data.load_lbs, 0)} lb`,
    `Checkpoints: every ${data.checkpoint_interval_miles} mi`,
    `Decision: ${summary.title}`,
  ]

  const reason = data.recommendation.reason.trim()
  if (reason) lines.push(`Reason: ${reason}`)

  if (summary.recommendedRoute) {
    lines.push(
      `Route: ${formatDuration(summary.recommendedRoute.duration_minutes)} · ` +
        `${formatNumber(summary.recommendedRoute.distance_miles, 1)} mi` +
        ` · worst risk ${summary.worstRisk ?? 'Unavailable'}`,
    )
  }

  return lines.join('\n')
}
