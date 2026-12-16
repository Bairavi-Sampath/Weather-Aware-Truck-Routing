function joinRouteIds(ids: readonly string[]): string {
  if (ids.length <= 1) return ids[0] ?? ''
  if (ids.length === 2) return `${ids[0]} and ${ids[1]}`
  return `${ids.slice(0, -1).join(', ')} and ${ids[ids.length - 1]}`
}

function isTechnicalRouteDetail(message: string): boolean {
  return [
    /^Alternative candidates rejected:/i,
    /candidate routes was reached/i,
    /\bORS call limit\b/i,
    /\bwaypoint\b/i,
    /\bsnap radius\b/i,
    /\bout-and-back spur\b/i,
    /\boverlapped an accepted route\b/i,
    /\bORS rejected\b/i,
  ].some((pattern) => pattern.test(message))
}

/**
 * Turn server warnings into short, user-facing notes. Technical details about
 * why candidate routes were rejected stay out of the interface.
 */
export function plainLanguageWarnings(
  warnings: readonly string[] | null | undefined,
): string[] {
  const translated: string[] = []
  const seen = new Set<string>()

  for (const rawWarning of warnings ?? []) {
    const warning = rawWarning.trim()
    if (!warning) continue

    let message: string | null = null

    const routeCountMatch = /^Only (\d+) valid routes? could be generated\.$/i.exec(
      warning,
    )
    if (routeCountMatch) {
      const count = Number(routeCountMatch[1])
      message =
        count === 1
          ? 'Only one route option is available for this trip.'
          : `Only ${count} route options are available for this trip.`
    }

    const incompleteMatch =
      /^Incomplete routes cannot be recommended because weather data is unavailable:\s*(.+?)\.?$/i.exec(
        warning,
      )
    if (!message && incompleteMatch) {
      const ids = incompleteMatch[1]
        .split(/[,\s]+/)
        .map((id) => id.trim())
        .filter(Boolean)
      if (ids.length === 1) {
        message = `Route ${ids[0]} has missing weather data and cannot be recommended.`
      } else if (ids.length > 1) {
        message = `Routes ${joinRouteIds(ids)} have missing weather data and cannot be recommended.`
      }
    }

    if (!message) {
      if (isTechnicalRouteDetail(warning)) continue
      message = warning
    }

    if (!seen.has(message)) {
      seen.add(message)
      translated.push(message)
    }
  }

  return translated
}
