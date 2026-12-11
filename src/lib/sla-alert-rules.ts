// Severity and message rules for SLA breach alerts to Slack. Pure: no network, no database.
import { PRIORITY_LABEL, type PriorityValue } from "@/lib/case-rules"
import { ROUTE_FOR, type Severity } from "@/lib/incident-rules"

export type BreachFacts = {
  caseNumber: number
  clientName: string
  type: string
  priority: PriorityValue
  /** Which deadline was missed: the first response, or the resolution. */
  missed: "response" | "resolution"
  dueAt: Date
}

/**
 * A breach on a CRITICAL-priority case is P1 (channel mention); every other breach is P2.
 */
export function breachSeverity(priority: PriorityValue): Severity {
  return priority === "CRITICAL" ? "P1" : "P2"
}

/** The missed deadline is the first response when no response has been made yet. */
export function missedDeadline(firstResponseAt: Date | null, responseDue: Date, resolutionDue: Date) {
  return firstResponseAt === null
    ? { missed: "response" as const, dueAt: responseDue }
    : { missed: "resolution" as const, dueAt: resolutionDue }
}

export function formatBreachMessage(facts: BreachFacts): string {
  const severity = breachSeverity(facts.priority)
  const prefix = ROUTE_FOR[severity].mentionChannel ? "<!channel> " : ""
  const what = facts.missed === "response" ? "first response overdue" : "resolution overdue"
  return (
    `${prefix}:rotating_light: [${severity}] SLA breached: case #${facts.caseNumber} ` +
    `(${facts.clientName}, ${facts.type}, priority ${PRIORITY_LABEL[facts.priority]}) — ` +
    `${what}, due ${facts.dueAt.toISOString()}`
  )
}
