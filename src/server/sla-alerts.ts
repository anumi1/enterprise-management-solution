import type { PrismaClient } from "@prisma/client"
import { formatBreachMessage, missedDeadline } from "@/lib/sla-alert-rules"
import type { PriorityValue } from "@/lib/case-rules"
import { postToSlack, slackConfigured } from "@/server/slack"

export type BreachAlertResult = { status: "not-configured" } | { status: "ok"; sent: number; failed: number }

/**
 * Post every breached case that has not been announced yet. A case is marked only after
 * its Slack post succeeds, so a failed post is retried on the next run. Stops at the first
 * failure, because if Slack rejects one post it will likely reject the rest.
 *
 * Called by the SLA worker. Breaches recorded by the web app are picked up here too, so
 * the Slack post never runs inside a request.
 */
export async function sendPendingBreachAlerts(
  db: PrismaClient,
  post: (text: string) => Promise<void> = (text) => postToSlack(text),
  limit = 50,
  configured: boolean = slackConfigured(),
): Promise<BreachAlertResult> {
  if (!configured) return { status: "not-configured" }

  const rows = await db.slaTracking.findMany({
    where: { status: "BREACHED", slackAlertedAt: null },
    orderBy: { breachedAt: "asc" },
    take: limit,
    select: {
      id: true,
      responseDue: true,
      resolutionDue: true,
      firstResponseAt: true,
      case: {
        select: {
          caseNumber: true,
          type: true,
          priority: true,
          client: { select: { name: true } },
        },
      },
    },
  })

  let sent = 0
  for (const row of rows) {
    const deadline = missedDeadline(row.firstResponseAt, row.responseDue, row.resolutionDue)
    const text = formatBreachMessage({
      caseNumber: row.case.caseNumber,
      clientName: row.case.client.name,
      type: row.case.type,
      priority: row.case.priority as PriorityValue,
      missed: deadline.missed,
      dueAt: deadline.dueAt,
    })
    try {
      await post(text)
    } catch {
      return { status: "ok", sent, failed: 1 }
    }
    await db.slaTracking.update({ where: { id: row.id }, data: { slackAlertedAt: new Date() } })
    sent += 1
  }
  return { status: "ok", sent, failed: 0 }
}
