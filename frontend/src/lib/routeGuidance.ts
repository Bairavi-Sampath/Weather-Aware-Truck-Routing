import type {
  PlanCheckpoint,
  PlanResponse,
  PlanRoute,
} from './api'
import { displayedCheckpointRisk } from './mapDisplay'

export function checkpointPlaceLabel(
  checkpoint: Pick<PlanCheckpoint, 'index' | 'is_start' | 'is_destination'>,
  data: Pick<PlanResponse, 'origin' | 'destination'>,
): string {
  if (checkpoint.is_start) return `Start — ${data.origin.label}`
  if (checkpoint.is_destination) return `Destination — ${data.destination.label}`
  return `Checkpoint ${checkpoint.index}`
}

export interface CheckpointSafetyGuidance {
  title: string
  instruction: string
}

export function checkpointSafetyGuidance(
  checkpoint: Pick<
    PlanCheckpoint,
    'weather_available' | 'risk_available' | 'risk_level'
  >,
): CheckpointSafetyGuidance {
  const level = displayedCheckpointRisk(checkpoint)
  if (!checkpoint.weather_available) {
    return {
      title: 'Weather unavailable — proceed with caution',
      instruction:
        'Weather information is unavailable at this checkpoint, so risk cannot be confirmed. Proceed with caution and check conditions before departure.',
    }
  }
  if (level === null) {
    return {
      title: 'Risk unavailable — proceed with caution',
      instruction:
        'Risk information is unavailable at this checkpoint. Proceed with caution and review conditions before departure.',
    }
  }

  switch (level) {
    case 'Low':
      return {
        title: 'Low risk',
        instruction:
          'Low risk was reported for this checkpoint. Continue monitoring conditions.',
      }
    case 'Moderate':
      return {
        title: 'Moderate risk — monitor conditions',
        instruction:
          'Moderate risk was reported for this checkpoint. Monitor conditions and use caution.',
      }
    case 'High':
      return {
        title: 'High risk — use caution',
        instruction:
          'High risk was reported for this checkpoint. Use caution and review the backend-provided risk reason below before departure.',
      }
    case 'Severe':
      return {
        title: 'Severe risk — review before departure',
        instruction:
          'Severe risk was reported for this checkpoint. Review this checkpoint and the backend-provided risk reason below before departure.',
      }
    case 'No Travel':
      return {
        title: 'No Travel — do not travel',
        instruction:
          'Do not travel through this checkpoint while No Travel risk is reported.',
      }
  }
}

export function checkpointLoadRuleText(
  checkpoint: Pick<PlanCheckpoint, 'load_rule_applied' | 'load_rule_effect'>,
): string {
  const effect = checkpoint.load_rule_effect?.trim()
  if (effect) return effect
  if (checkpoint.load_rule_applied) {
    return 'A load rule was applied to this checkpoint, but no effect explanation was returned.'
  }
  return 'No load-rule increase applied at this checkpoint.'
}

export function upcomingCheckpoint(
  route: Pick<PlanRoute, 'checkpoints'>,
): PlanCheckpoint | null {
  return (
    route.checkpoints.find((checkpoint) => !checkpoint.is_start) ??
    route.checkpoints[0] ??
    null
  )
}
