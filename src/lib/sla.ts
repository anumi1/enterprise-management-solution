// Pure SLA rules shared by the SLA worker (server) and the countdown UI (browser).
// No Prisma or Node imports: everything here is a function of its inputs and `now`.

export const SLA_STATES = ["ON_TRACK", "AT_RISK", "BREACHED", "MET"] as const
export type SlaStateValue = (typeof SLA_STATES)[number]

/** A case becomes AT_RISK once this share of its window has elapsed (README: 75%). */
export const AT_RISK_FRACTION = 0.75

export type SlaInput = {
  now: Date
  createdAt: Date
  responseDue: Date
  resolutionDue: Date
  firstResponseAt: Date | null
  resolvedAt: Date | null
}

function fractionElapsed(start: Date, end: Date, now: Date): number {
  const total = end.getTime() - start.getTime()
  if (total <= 0) return 1
  return (now.getTime() - start.getTime()) / total
}

/**
 * Works out the SLA state for a case at time `now`.
 *
 * - Resolved cases are MET unless the response or the resolution deadline was missed.
 * - Open cases are BREACHED once the response or resolution deadline has passed.
 * - Open cases are AT_RISK once 75% of the resolution window (or of the response
 *   window, while still waiting for a first response) has elapsed.
 * - Otherwise ON_TRACK.
 */
export function deriveSlaState(input: SlaInput): SlaStateValue {
  const { now, createdAt, responseDue, resolutionDue, firstResponseAt, resolvedAt } = input

  // When the first response happened: the actual response, or the resolution if it was
  // resolved without a recorded response, or now while the case is still waiting.
  const respondedAt = firstResponseAt ?? resolvedAt ?? now
  const responseMissed = respondedAt.getTime() > responseDue.getTime()

  if (resolvedAt) {
    const resolutionMissed = resolvedAt.getTime() > resolutionDue.getTime()
    return responseMissed || resolutionMissed ? "BREACHED" : "MET"
  }

  if (responseMissed || now.getTime() > resolutionDue.getTime()) return "BREACHED"

  const resolutionNearlyDue =
    fractionElapsed(createdAt, resolutionDue, now) >= AT_RISK_FRACTION
  const responseNearlyDue =
    firstResponseAt === null && fractionElapsed(createdAt, responseDue, now) >= AT_RISK_FRACTION

  return resolutionNearlyDue || responseNearlyDue ? "AT_RISK" : "ON_TRACK"
}

/**
 * Time left until `due`, in milliseconds. Negative means overdue.
 */
export function remainingMs(now: Date, due: Date): number {
  return due.getTime() - now.getTime()
}

/** Human-readable countdown, e.g. "3h 20m left" or "Overdue by 2h 5m". */
export function formatCountdown(ms: number): string {
  const overdue = ms < 0
  const abs = Math.abs(ms)
  const totalMinutes = Math.floor(abs / 60_000)
  const days = Math.floor(totalMinutes / (60 * 24))
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60)
  const minutes = totalMinutes % 60

  const parts: string[] = []
  if (days > 0) parts.push(`${days}d`)
  if (hours > 0 || days > 0) parts.push(`${hours}h`)
  parts.push(`${minutes}m`)
  const text = parts.join(" ")

  return overdue ? `Overdue by ${text}` : `${text} left`
}
