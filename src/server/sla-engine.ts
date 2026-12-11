import type { Prisma, PrismaClient } from "@prisma/client"
import { deriveSlaState, type SlaStateValue } from "@/lib/sla"
import { notifyForSlaTransition } from "@/server/notifications"

type Tx = Prisma.TransactionClient

/** States a time-based check still has to watch. BREACHED and MET never move on their own. */
const WATCHED_STATES: SlaStateValue[] = ["ON_TRACK", "AT_RISK"]

/** Event recorded for each state the SLA moves into. */
const EVENT_FOR_STATE: Partial<Record<SlaStateValue, string>> = {
  AT_RISK: "sla.at_risk",
  BREACHED: "sla.breached",
}

/** Escalation level written into the event payload: 1 = case owner, 2 = supervisor. */
const LEVEL_FOR_STATE: Partial<Record<SlaStateValue, number>> = {
  AT_RISK: 1,
  BREACHED: 2,
}

export type SlaTransition = { caseId: string; from: SlaStateValue; to: SlaStateValue }

/**
 * Recalculate one case's SLA state at `now`. Writes the new state, and records a
 * case event when the state moves to AT_RISK or BREACHED.
 *
 * Returns the transition, or null when nothing changed. The status is compared
 * again in the UPDATE, so two workers cannot both record the same transition.
 */
export async function syncSlaTracking(
  tx: Tx,
  caseId: string,
  now: Date,
): Promise<SlaTransition | null> {
  const tracking = await tx.slaTracking.findUnique({
    where: { caseId },
    include: {
      case: {
        select: {
          createdAt: true,
          resolvedAt: true,
          caseNumber: true,
          title: true,
          type: true,
          priority: true,
          ownerId: true,
        },
      },
    },
  })
  if (!tracking) return null

  const from = tracking.status
  let to = deriveSlaState({
    now,
    createdAt: tracking.case.createdAt,
    responseDue: tracking.responseDue,
    resolutionDue: tracking.resolutionDue,
    firstResponseAt: tracking.firstResponseAt,
    resolvedAt: tracking.case.resolvedAt,
  })
  // A breach is final, even if the case is later resolved.
  if (from === "BREACHED") to = "BREACHED"

  if (to === from) {
    await tx.slaTracking.update({ where: { id: tracking.id }, data: { lastCheckedAt: now } })
    return null
  }

  const updated = await tx.slaTracking.updateMany({
    where: { id: tracking.id, status: from },
    data: {
      status: to,
      lastCheckedAt: now,
      ...(to === "AT_RISK" ? { atRiskAt: now } : {}),
      ...(to === "BREACHED" ? { breachedAt: now } : {}),
    },
  })
  if (updated.count === 0) return null // another worker moved it first

  if (to === "AT_RISK" || to === "BREACHED") {
    await notifyForSlaTransition(tx, {
      caseId,
      caseNumber: tracking.case.caseNumber,
      title: tracking.case.title,
      type: tracking.case.type,
      priority: tracking.case.priority,
      ownerId: tracking.case.ownerId,
      trigger: to,
    })
  }

  const eventType = EVENT_FOR_STATE[to]
  if (eventType) {
    await tx.caseEvent.create({
      data: {
        caseId,
        actorId: null,
        eventType,
        payload: {
          level: LEVEL_FOR_STATE[to] ?? 0,
          from,
          to,
          responseDue: tracking.responseDue.toISOString(),
          resolutionDue: tracking.resolutionDue.toISOString(),
        },
      },
    })
  }

  return { caseId, from, to }
}

/**
 * Record a first response: the first note or status change on a case made by someone
 * other than the person who opened it. Later responses do not change the deadline record.
 */
export async function recordResponseIfFirst(
  tx: Tx,
  caseId: string,
  actorId: string,
  at: Date,
): Promise<void> {
  const tracking = await tx.slaTracking.findUnique({
    where: { caseId },
    select: { id: true, firstResponseAt: true },
  })
  if (!tracking || tracking.firstResponseAt) return

  const opened = await tx.caseEvent.findFirst({
    where: { caseId, eventType: "case.created" },
    select: { actorId: true },
    orderBy: { createdAt: "asc" },
  })
  if (opened?.actorId === actorId) return

  await tx.slaTracking.updateMany({
    where: { id: tracking.id, firstResponseAt: null },
    data: { firstResponseAt: at },
  })
}

export type SlaCheckResult = {
  checked: number
  transitions: SlaTransition[]
}

/**
 * Batch check run by the SLA worker every minute. Looks at every open case
 * that can still move (ON_TRACK or AT_RISK) and records any transitions.
 */
export async function runSlaCheck(
  db: PrismaClient,
  now: Date,
  batchSize = 500,
): Promise<SlaCheckResult> {
  const rows = await db.slaTracking.findMany({
    where: { status: { in: WATCHED_STATES } },
    select: { caseId: true },
    take: batchSize,
    orderBy: { lastCheckedAt: { sort: "asc", nulls: "first" } },
  })

  const transitions: SlaTransition[] = []
  for (const row of rows) {
    const transition = await db.$transaction((tx) => syncSlaTracking(tx, row.caseId, now))
    if (transition) transitions.push(transition)
  }
  return { checked: rows.length, transitions }
}
