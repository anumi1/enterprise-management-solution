import { TRPCError } from "@trpc/server"
import type { Prisma, PrismaClient } from "@prisma/client"
import {
  kindFor,
  notificationText,
  ruleApplies,
  type RecipientValue,
  type TriggerValue,
} from "@/lib/notification-rules"
import type { PriorityValue } from "@/lib/case-rules"
import { sendEmail, smtpConfigured } from "@/server/email"

type Db = PrismaClient
type Tx = Prisma.TransactionClient

export type SlaTransitionFacts = {
  caseId: string
  caseNumber: number
  title: string
  type: string
  priority: PriorityValue
  ownerId: string | null
  trigger: TriggerValue
}

const ROLE_FOR_RECIPIENT: Record<Exclude<RecipientValue, "OWNER">, "SUPERVISOR" | "ADMIN"> = {
  SUPERVISORS: "SUPERVISOR",
  ADMINS: "ADMIN",
}

/**
 * Create in-app notifications for every active rule that matches an SLA transition.
 * Runs inside the same transaction as the transition, so a notification exists
 * if and only if the transition was recorded.
 */
export async function notifyForSlaTransition(tx: Tx, facts: SlaTransitionFacts): Promise<number> {
  const rules = await tx.escalationRule.findMany({ where: { active: true, trigger: facts.trigger } })
  const matching = rules.filter((rule) =>
    ruleApplies(
      {
        trigger: rule.trigger,
        caseType: rule.caseType,
        minPriority: rule.minPriority as PriorityValue | null,
        active: rule.active,
      },
      facts.trigger,
      { type: facts.type, priority: facts.priority },
    ),
  )
  if (matching.length === 0) return 0

  const recipients = new Set<string>()
  for (const rule of matching) {
    if (rule.recipient === "OWNER") {
      if (facts.ownerId) recipients.add(facts.ownerId)
      continue
    }
    const role = ROLE_FOR_RECIPIENT[rule.recipient]
    const people = await tx.user.findMany({ where: { active: true, role }, select: { id: true } })
    for (const p of people) recipients.add(p.id)
  }
  if (recipients.size === 0) return 0

  const text = notificationText(facts.trigger, facts.caseNumber, facts.title)
  const result = await tx.notification.createMany({
    data: [...recipients].map((userId) => ({
      userId,
      caseId: facts.caseId,
      kind: kindFor(facts.trigger),
      title: text.title,
      body: text.body,
    })),
    skipDuplicates: true,
  })
  return result.count
}

export async function listForUser(db: Db, userId: string, limit = 50) {
  return db.notification.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, caseId: true, title: true, body: true, createdAt: true, readAt: true },
  })
}

export function unreadCount(db: Db, userId: string) {
  return db.notification.count({ where: { userId, readAt: null } })
}

export async function markRead(db: Db, userId: string, id: string) {
  const result = await db.notification.updateMany({
    where: { id, userId, readAt: null },
    data: { readAt: new Date() },
  })
  if (result.count === 0) {
    const exists = await db.notification.count({ where: { id, userId } })
    if (exists === 0) throw new TRPCError({ code: "NOT_FOUND", message: "Notification not found" })
  }
  return { ok: true }
}

export async function markAllRead(db: Db, userId: string) {
  const result = await db.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  })
  return { updated: result.count }
}

const MAX_EMAIL_ATTEMPTS = 5

export type DispatchResult = { status: "not-configured" } | { status: "ok"; sent: number; skipped: number; failed: number }

/**
 * Send pending notification emails. Without SMTP configured nothing is sent and rows stay
 * PENDING, so they go out once SMTP is set up. Inactive users are marked SKIPPED.
 */
export async function dispatchEmails(
  db: Db,
  limit = 50,
  send: (to: string, subject: string, text: string) => Promise<void> = sendEmail,
  configured: boolean = smtpConfigured(),
): Promise<DispatchResult> {
  if (!configured) return { status: "not-configured" }

  const pending = await db.notification.findMany({
    where: { emailStatus: "PENDING" },
    orderBy: { createdAt: "asc" },
    take: limit,
    include: { user: { select: { email: true, active: true } } },
  })

  let sent = 0
  let skipped = 0
  let failed = 0
  for (const n of pending) {
    if (!n.user.active) {
      await db.notification.update({ where: { id: n.id }, data: { emailStatus: "SKIPPED" } })
      skipped += 1
      continue
    }
    try {
      await send(n.user.email, n.title, `${n.body}\n\nOpen the case management app to act on it.`)
      await db.notification.update({
        where: { id: n.id },
        data: { emailStatus: "SENT", emailedAt: new Date(), emailAttempts: { increment: 1 } },
      })
      sent += 1
    } catch {
      const attempts = n.emailAttempts + 1
      await db.notification.update({
        where: { id: n.id },
        data: {
          emailAttempts: attempts,
          emailStatus: attempts >= MAX_EMAIL_ATTEMPTS ? "FAILED" : "PENDING",
        },
      })
      failed += 1
    }
  }
  return { status: "ok", sent, skipped, failed }
}

