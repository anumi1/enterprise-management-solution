// Incident severity routing for monitoring alerts. Pure: no network, no database.
// Routing follows the "Alert Runbooks" table in the README:
//   P1 pages on-call  -> here: Slack with a channel mention
//   P2 Slack          -> Slack
//   P3 ticket         -> no Slack message (ticketing is not built yet; logged only)

export const SEVERITIES = ["P1", "P2", "P3"] as const
export type Severity = (typeof SEVERITIES)[number]

export type Route = { slack: boolean; mentionChannel: boolean }

export const ROUTE_FOR: Record<Severity, Route> = {
  P1: { slack: true, mentionChannel: true },
  P2: { slack: true, mentionChannel: false },
  P3: { slack: false, mentionChannel: false },
}

export type Problem = { severity: Severity; summary: string }

export type IncidentEvent =
  | { kind: "opened"; key: string; severity: Severity; summary: string }
  | { kind: "escalated"; key: string; severity: Severity; previous: Severity; summary: string }
  | { kind: "resolved"; key: string; severity: Severity; summary: string }

/**
 * Tracks open incidents by key so a problem that persists is reported once,
 * not on every check. Reports the opening, an escalation to a higher severity,
 * and the resolution.
 *
 * State is in memory: a restart forgets open incidents, so an ongoing problem
 * is reported again once after the restart.
 */
export class IncidentTracker {
  private open = new Map<string, Problem>()

  /** Pass the current problem for `key`, or null when the key is healthy. */
  observe(key: string, problem: Problem | null): IncidentEvent | null {
    const current = this.open.get(key)

    if (problem === null) {
      if (!current) return null
      this.open.delete(key)
      return { kind: "resolved", key, severity: current.severity, summary: current.summary }
    }

    if (!current) {
      this.open.set(key, problem)
      return { kind: "opened", key, ...problem }
    }

    if (rank(problem.severity) < rank(current.severity)) {
      this.open.set(key, problem)
      return {
        kind: "escalated",
        key,
        severity: problem.severity,
        previous: current.severity,
        summary: problem.summary,
      }
    }

    // Same or lower severity while open: keep the original report, update the summary silently.
    this.open.set(key, { severity: current.severity, summary: problem.summary })
    return null
  }
}

/** P1 is the most severe, so it has the lowest rank. */
function rank(severity: Severity): number {
  return SEVERITIES.indexOf(severity)
}

export function formatIncidentMessage(event: IncidentEvent): string {
  const route = ROUTE_FOR[event.severity]
  const prefix = route.mentionChannel ? "<!channel> " : ""
  if (event.kind === "resolved") {
    return `:white_check_mark: [${event.severity}] resolved: ${event.summary}`
  }
  if (event.kind === "escalated") {
    return `${prefix}:rotating_light: [${event.severity}] escalated from ${event.previous}: ${event.summary}`
  }
  return `${prefix}:rotating_light: [${event.severity}] opened: ${event.summary}`
}
