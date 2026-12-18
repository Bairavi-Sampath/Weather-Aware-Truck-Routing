import {
  AlertTriangle,
  Route as RouteIcon,
  ShieldAlert,
} from 'lucide-react'

import type { PlanResponse, PlanRoute, RiskLevel } from '../lib/api'
import { displayedCheckpointRisk, riskColor } from '../lib/mapDisplay'
import { formatLocalDateTime, formatNumber } from '../lib/planForm'
import {
  checkpointLoadRuleText,
  checkpointPlaceLabel,
  checkpointSafetyGuidance,
} from '../lib/routeGuidance'
import { RiskBadge, microLabel } from './RouteDetails'

interface DrivingSafetyInstructionsProps {
  data: PlanResponse
  route: PlanRoute
  timeZone: string
}

function rowBackgroundClass(level: RiskLevel | null): string {
  switch (level) {
    case 'No Travel':
      return 'bg-danger/[0.08]'
    case 'Severe':
      return 'bg-danger/[0.05]'
    case 'High':
      return 'bg-warning/[0.06]'
    default:
      return 'bg-card/40'
  }
}

function checkpointReference(
  checkpoint: PlanResponse['routes'][number]['checkpoints'][number],
): string {
  return `checkpoint ${checkpoint.index} (${formatNumber(checkpoint.distance_miles, 1)} mi)`
}

export function DrivingSafetyInstructions({
  data,
  route,
  timeZone,
}: DrivingSafetyInstructionsProps) {
  const noTravelCheckpoints = route.checkpoints.filter(
    (checkpoint) => displayedCheckpointRisk(checkpoint) === 'No Travel',
  )
  const severeCheckpoints = route.checkpoints.filter(
    (checkpoint) => displayedCheckpointRisk(checkpoint) === 'Severe',
  )
  const unavailableCheckpoints = route.checkpoints.filter(
    (checkpoint) => displayedCheckpointRisk(checkpoint) === null,
  )
  const weatherUnavailableCount = unavailableCheckpoints.filter(
    (checkpoint) => !checkpoint.weather_available,
  ).length
  const riskUnavailableCount =
    unavailableCheckpoints.length - weatherUnavailableCount

  return (
    <section
      aria-labelledby="driving-instructions-heading"
      data-testid="driving-safety-instructions"
      data-route-id={route.route_id}
      className="rounded-xl border border-border bg-card p-4 shadow-[var(--shadow-card)]"
    >
      <div className="flex items-start gap-2.5">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-soft text-primary-text">
          <RouteIcon aria-hidden="true" className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
            Route guidance
          </p>
          <h2
            id="driving-instructions-heading"
            className="mt-0.5 text-sm font-semibold tracking-[-0.01em] text-foreground"
          >
            Driving &amp; safety instructions
          </h2>
          <p className="mt-0.5 break-words text-[10px] leading-4 text-muted">
            Safety and checkpoint guidance for Route {route.route_id}
            {route.label ? ` — ${route.label}` : ''}. This is not turn-by-turn
            navigation.
          </p>
        </div>
      </div>

      <p className="mt-2.5 break-words text-[11px] font-semibold leading-5 text-foreground">
        {data.origin.label} → {data.destination.label}
      </p>

      {noTravelCheckpoints.length > 0 && (
        <div
          role="alert"
          data-testid="no-travel-alert"
          className="mt-3 flex items-start gap-2.5 rounded-lg border border-danger/40 bg-danger/[0.08] p-3"
        >
          <ShieldAlert
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-danger-text"
          />
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-danger-text">
              Do not travel on Route {route.route_id}
            </p>
            <p className="mt-1 break-words text-[10px] leading-4 text-foreground">
              Backend risk is No Travel at{' '}
              {noTravelCheckpoints
                .map((checkpoint) => checkpointReference(checkpoint))
                .join(', ')}
              . Do not travel on this route while these conditions apply.
            </p>
          </div>
        </div>
      )}

      {severeCheckpoints.length > 0 && (
        <div
          role="status"
          data-testid="severe-risk-alert"
          className="mt-3 flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/[0.08] p-3"
        >
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-warning-text"
          />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-warning-text">
              Severe risk — review this route before departure
            </p>
            <p className="mt-1 break-words text-[10px] leading-4 text-foreground">
              Backend risk is Severe at{' '}
              {severeCheckpoints
                .map((checkpoint) => checkpointReference(checkpoint))
                .join(', ')}
              . Review the affected checkpoints below before departure.
            </p>
          </div>
        </div>
      )}

      {unavailableCheckpoints.length > 0 && (
        <div
          role="status"
          data-testid="unavailable-weather-alert"
          className="mt-3 flex items-start gap-2.5 rounded-lg border border-border bg-surface p-3"
        >
          <AlertTriangle
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-warning-text"
          />
          <div className="min-w-0">
            <p
              className="text-[10px] font-semibold uppercase tracking-[0.12em] text-warning-text"
              data-testid="unavailable-weather-alert-title"
            >
              {weatherUnavailableCount > 0
                ? 'Weather information unavailable'
                : 'Risk information unavailable'}
            </p>
            <p className="mt-1 break-words text-[10px] leading-4 text-muted">
              {weatherUnavailableCount > 0
                ? `Weather information is unavailable at ${weatherUnavailableCount} of ${route.checkpoints.length} checkpoints`
                : `Risk information is unavailable at ${riskUnavailableCount} of ${route.checkpoints.length} checkpoints`}
              {riskUnavailableCount > 0 && weatherUnavailableCount > 0
                ? `, and risk is unavailable at ${riskUnavailableCount} more`
                : ''}
              . Risk cannot be confirmed at those checkpoints; proceed with
              caution.
            </p>
          </div>
        </div>
      )}

      {route.checkpoints.length === 0 ? (
        <p
          role="status"
          className="mt-3 rounded-lg border border-border bg-surface p-3 text-[11px] leading-5 text-muted"
        >
          No checkpoint details were returned for this route.
        </p>
      ) : (
        <ol
          aria-label="Driving and safety instructions by checkpoint"
          className="mt-3 divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface/50"
        >
          {route.checkpoints.map((checkpoint) => {
            const level = displayedCheckpointRisk(checkpoint)
            const guidance = checkpointSafetyGuidance(checkpoint)
            const riskReason =
              checkpoint.risk_reason?.trim() ||
              'No risk reason was returned for this checkpoint.'
            const loadRuleText = checkpointLoadRuleText(checkpoint)
            const loadRuleApplied = Boolean(
              checkpoint.load_rule_effect?.trim() ||
                checkpoint.load_rule_applied,
            )

            return (
              <li
                key={`${route.route_id}-${checkpoint.index}`}
                data-checkpoint-index={checkpoint.index}
                data-risk-level={level ?? 'Unavailable'}
                className={`min-w-0 border-l-4 px-3 py-3 ${rowBackgroundClass(level)}`}
                style={{ borderLeftColor: riskColor(level) }}
              >
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words text-[12px] font-semibold leading-5 text-foreground">
                      {checkpointPlaceLabel(checkpoint, data)}
                    </p>
                    <p className="mt-0.5 break-words text-[10px] leading-4 tabular-nums text-muted">
                      Checkpoint {checkpoint.index} ·{' '}
                      {formatNumber(checkpoint.distance_miles, 1)} mi from start
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className={microLabel}>Risk level</span>
                    <RiskBadge level={level} />
                  </div>
                </div>

                <p className="mt-1.5 break-words text-[10px] leading-4 tabular-nums text-muted">
                  <span className="text-[9px] font-semibold uppercase tracking-[0.12em]">
                    ETA
                  </span>{' '}
                  <span className="font-medium text-foreground">
                    {formatLocalDateTime(checkpoint.eta_utc, { timeZone })}
                  </span>
                </p>

                <div className="mt-2 rounded-md border border-border bg-card/70 p-2">
                  <p
                    className="break-words text-[10px] font-semibold leading-4"
                    style={{
                      color: level ? riskColor(level) : 'var(--warning-text)',
                    }}
                  >
                    {guidance.title}
                  </p>
                  <p className="mt-0.5 break-words text-[10px] leading-4 text-muted">
                    {guidance.instruction}
                  </p>
                </div>

                <dl className="mt-2 grid gap-1.5">
                  <div>
                    <dt className={microLabel}>Risk reason</dt>
                    <dd className="mt-0.5 break-words text-[10px] leading-4 text-foreground">
                      {riskReason}
                    </dd>
                  </div>
                  <div>
                    <dt className={microLabel}>Load-rule effect</dt>
                    <dd
                      className={`mt-0.5 break-words text-[10px] leading-4 ${
                        loadRuleApplied ? 'text-foreground' : 'text-muted'
                      }`}
                    >
                      {loadRuleText}
                    </dd>
                  </div>
                  <div>
                    <dt className={microLabel}>Weather availability</dt>
                    <dd
                      className="mt-0.5 text-[10px] leading-4"
                      style={
                        checkpoint.weather_available
                          ? undefined
                          : { color: riskColor(null) }
                      }
                    >
                      {checkpoint.weather_available
                        ? 'Available'
                        : 'Unavailable'}
                    </dd>
                  </div>
                </dl>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
