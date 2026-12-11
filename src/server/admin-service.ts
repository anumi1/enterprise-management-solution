import { TRPCError } from "@trpc/server"
import bcrypt from "bcryptjs"
import type { PrismaClient, Role } from "@prisma/client"
import type { EscalationRuleInput } from "@/lib/notification-rules"

type Db = PrismaClient
export type Actor = { id: string; role: Role }

function requireAdmin(actor: Actor) {
  if (actor.role !== "ADMIN") {
    throw new TRPCError({ code: "FORBIDDEN", message: "Only admins can do this" })
  }
}

export async function listUsers(db: Db, actor: Actor) {
  requireAdmin(actor)
  return db.user.findMany({
    orderBy: [{ active: "desc" }, { name: "asc" }],
    select: { id: true, email: true, name: true, role: true, active: true, createdAt: true },
  })
}

export async function createUser(
  db: Db,
  actor: Actor,
  input: { email: string; name: string; password: string; role: Role },
) {
  requireAdmin(actor)
  const email = input.email.trim().toLowerCase()
  const exists = await db.user.count({ where: { email } })
  if (exists > 0) throw new TRPCError({ code: "CONFLICT", message: "A user with this email already exists" })

  const passwordHash = await bcrypt.hash(input.password, 12)
  return db.user.create({
    data: { email, name: input.name.trim(), passwordHash, role: input.role },
    select: { id: true, email: true, name: true, role: true, active: true },
  })
}

export async function setUserRole(db: Db, actor: Actor, userId: string, role: Role) {
  requireAdmin(actor)
  if (userId === actor.id && role !== "ADMIN") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "You cannot remove your own admin role" })
  }
  return db.user.update({ where: { id: userId }, data: { role }, select: { id: true, role: true } })
}

export async function setUserActive(db: Db, actor: Actor, userId: string, active: boolean) {
  requireAdmin(actor)
  if (userId === actor.id && !active) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "You cannot deactivate your own account" })
  }
  return db.user.update({ where: { id: userId }, data: { active }, select: { id: true, active: true } })
}

export async function listRules(db: Db, actor: Actor) {
  requireAdmin(actor)
  return db.escalationRule.findMany({ orderBy: { createdAt: "asc" } })
}

export async function createRule(db: Db, actor: Actor, input: EscalationRuleInput) {
  requireAdmin(actor)
  return db.escalationRule.create({
    data: {
      name: input.name,
      trigger: input.trigger,
      caseType: input.caseType,
      minPriority: input.minPriority,
      recipient: input.recipient,
    },
  })
}

export async function setRuleActive(db: Db, actor: Actor, id: string, active: boolean) {
  requireAdmin(actor)
  return db.escalationRule.update({ where: { id }, data: { active } })
}

export async function listSlaProfiles(db: Db, actor: Actor) {
  requireAdmin(actor)
  return db.slaProfile.findMany({ orderBy: { caseType: "asc" } })
}

/**
 * Change an SLA window. New deadlines use the new values; cases already open keep the
 * deadlines they were given when they were opened.
 */
export async function updateSlaProfile(
  db: Db,
  actor: Actor,
  id: string,
  responseMinutes: number,
  resolutionMinutes: number,
) {
  requireAdmin(actor)
  if (responseMinutes < 1 || resolutionMinutes < 1) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Windows must be at least one minute" })
  }
  if (responseMinutes > resolutionMinutes) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "The response window cannot be longer than the resolution window" })
  }
  return db.slaProfile.update({
    where: { id },
    data: { responseMinutes, resolutionMinutes },
  })
}
