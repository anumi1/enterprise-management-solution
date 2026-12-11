import { TRPCError } from "@trpc/server"
import type { PrismaClient, Role } from "@prisma/client"
import { canTransition, type CaseStatusValue, type CreateCaseInput } from "@/lib/case-rules"
import { recordResponseIfFirst, syncSlaTracking } from "@/server/sla-engine"

export type Actor = { id: string; role: Role }
type Db = PrismaClient

const SLA_LIST_SELECT = {
  select: { status: true, responseDue: true, resolutionDue: true, firstResponseAt: true },
} as const

function parseDueAt(value: string): Date | undefined {
  if (!value) return undefined
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Due date is not a valid date" })
  }
  return date
}

export async function listCases(db: Db, status?: CaseStatusValue) {
  return db.case.findMany({
    where: status ? { status } : undefined,
    orderBy: { createdAt: "desc" },
    take: 200,
    include: {
      client: { select: { id: true, name: true } },
      owner: { select: { id: true, name: true } },
      sla: SLA_LIST_SELECT,
    },
  })
}

export async function getCase(db: Db, id: string) {
  const found = await db.case.findUnique({
    where: { id },
    include: {
      client: { select: { id: true, name: true } },
      owner: { select: { id: true, name: true } },
      sla: true,
      events: {
        orderBy: { createdAt: "asc" },
        include: { actor: { select: { id: true, name: true } } },
      },
    },
  })
  if (!found) throw new TRPCError({ code: "NOT_FOUND", message: "Case not found" })
  return found
}

export async function createCase(db: Db, actor: Actor, input: CreateCaseInput) {
  const dueAt = parseDueAt(input.dueAt)

  const client = await db.client.findUnique({
    where: { id: input.clientId },
    select: { id: true },
  })
  if (!client) throw new TRPCError({ code: "NOT_FOUND", message: "Client not found" })

  return db.$transaction(async (tx) => {
    const created = await tx.case.create({
      data: {
        clientId: input.clientId,
        type: input.type,
        priority: input.priority,
        title: input.title,
        description: input.description,
        dueAt,
      },
    })
    await tx.caseEvent.create({
      data: {
        caseId: created.id,
        actorId: actor.id,
        eventType: "case.created",
        payload: { title: input.title, type: input.type, priority: input.priority },
      },
    })

    // Start the SLA clock if this case type has a profile.
    const profile = await tx.slaProfile.findUnique({ where: { caseType: input.type } })
    if (profile) {
      const opened = created.createdAt.getTime()
      await tx.slaTracking.create({
        data: {
          caseId: created.id,
          profileId: profile.id,
          responseDue: new Date(opened + profile.responseMinutes * 60_000),
          resolutionDue: new Date(opened + profile.resolutionMinutes * 60_000),
        },
      })
    }
    return created
  })
}

/**
 * Claim an unowned case. Claiming a case you already own is a no-op.
 * Uses a conditional update so two agents cannot both win the race.
 */
export async function claimCase(db: Db, actor: Actor, caseId: string) {
  return db.$transaction(async (tx) => {
    const current = await tx.case.findUnique({
      where: { id: caseId },
      select: { id: true, ownerId: true },
    })
    if (!current) throw new TRPCError({ code: "NOT_FOUND", message: "Case not found" })

    if (current.ownerId === actor.id) {
      return tx.case.findUniqueOrThrow({ where: { id: caseId } })
    }
    if (current.ownerId) {
      throw new TRPCError({ code: "CONFLICT", message: "Case already has an owner" })
    }

    const result = await tx.case.updateMany({
      where: { id: caseId, ownerId: null },
      data: { ownerId: actor.id },
    })
    if (result.count === 0) {
      throw new TRPCError({ code: "CONFLICT", message: "Case was claimed by someone else" })
    }

    await tx.caseEvent.create({
      data: { caseId, actorId: actor.id, eventType: "case.claimed", payload: {} },
    })
    return tx.case.findUniqueOrThrow({ where: { id: caseId } })
  })
}

/**
 * Move a case to a new status.
 * - Agents may only change cases they own; supervisors and admins may change any case.
 * - The move must be allowed by CASE_TRANSITIONS.
 * - The status check is repeated in the UPDATE so concurrent edits cannot skip a step.
 */
export async function changeStatus(
  db: Db,
  actor: Actor,
  caseId: string,
  to: CaseStatusValue,
  note?: string,
) {
  return db.$transaction(async (tx) => {
    const current = await tx.case.findUnique({
      where: { id: caseId },
      select: { id: true, status: true, ownerId: true, resolvedAt: true },
    })
    if (!current) throw new TRPCError({ code: "NOT_FOUND", message: "Case not found" })

    if (actor.role === "AGENT" && current.ownerId !== actor.id) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Only the case owner or a supervisor can change its status",
      })
    }

    if (!canTransition(current.status, to)) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `A ${current.status} case cannot move to ${to}`,
      })
    }

    const resolvedAt =
      to === "RESOLVED" ? new Date() : to === "CLOSED" ? current.resolvedAt : null

    const result = await tx.case.updateMany({
      where: { id: caseId, status: current.status },
      data: { status: to, resolvedAt },
    })
    if (result.count === 0) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "The case was changed by someone else. Reload and try again.",
      })
    }

    await tx.caseEvent.create({
      data: {
        caseId,
        actorId: actor.id,
        eventType: "case.status_changed",
        payload: { from: current.status, to, note: note ?? null },
      },
    })

    const now = new Date()
    await recordResponseIfFirst(tx, caseId, actor.id, now)
    await syncSlaTracking(tx, caseId, now)

    return tx.case.findUniqueOrThrow({ where: { id: caseId } })
  })
}

export async function addNote(db: Db, actor: Actor, caseId: string, body: string) {
  const exists = await db.case.count({ where: { id: caseId } })
  if (exists === 0) throw new TRPCError({ code: "NOT_FOUND", message: "Case not found" })

  return db.$transaction(async (tx) => {
    const now = new Date()
    const event = await tx.caseEvent.create({
      data: {
        caseId,
        actorId: actor.id,
        eventType: "case.note_added",
        payload: { body },
      },
    })
    await recordResponseIfFirst(tx, caseId, actor.id, now)
    return event
  })
}
