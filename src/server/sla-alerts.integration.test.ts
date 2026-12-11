import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { db } from "@/lib/db"
import { createCase } from "@/server/case-service"
import { sendPendingBreachAlerts } from "@/server/sla-alerts"

// Runs against the database in DATABASE_URL. Uses the "Other" SLA profile (seeded or upserted here).
const RUN_ID = Date.now().toString(36)
const AGENT_EMAIL = `slack-agent-${RUN_ID}@example.test`
let agentId = ""
let clientId = ""
const createdCaseIds: string[] = []

beforeAll(async () => {
  await db.slaProfile.upsert({
    where: { caseType: "Other" },
    update: {},
    create: { caseType: "Other", responseMinutes: 240, resolutionMinutes: 2880 },
  })
  const agent = await db.user.create({
    data: { email: AGENT_EMAIL, name: "Slack Agent", passwordHash: "x", role: "AGENT" },
  })
  agentId = agent.id
  const client = await db.client.create({ data: { name: `Slack Client ${RUN_ID}` } })
  clientId = client.id
})

afterAll(async () => {
  await db.caseEvent.deleteMany({ where: { caseId: { in: createdCaseIds } } })
  await db.slaTracking.deleteMany({ where: { caseId: { in: createdCaseIds } } })
  await db.case.deleteMany({ where: { id: { in: createdCaseIds } } })
  await db.client.deleteMany({ where: { id: clientId } })
  await db.user.deleteMany({ where: { email: AGENT_EMAIL } })
  await db.$disconnect()
})

/** Open a case and mark its SLA as breached, as the SLA engine would. */
async function breachedCase(priority: "MEDIUM" | "CRITICAL", title: string) {
  const created = await createCase(db, { id: agentId, role: "AGENT" }, {
    clientId,
    type: "Other",
    priority,
    title: `${title} ${RUN_ID}`,
    description: "",
    dueAt: "",
  })
  createdCaseIds.push(created.id)
  await db.slaTracking.update({
    where: { caseId: created.id },
    data: { status: "BREACHED", breachedAt: new Date(), slackAlertedAt: null },
  })
  return created
}

describe("SLA breach alerts against PostgreSQL", () => {
  it("does nothing when Slack is not configured, and leaves breaches unmarked", async () => {
    const created = await breachedCase("MEDIUM", "Not configured")
    const posts: string[] = []
    const result = await sendPendingBreachAlerts(db, async (t) => void posts.push(t), 50, false)
    expect(result).toEqual({ status: "not-configured" })
    expect(posts).toHaveLength(0)
    const tracking = await db.slaTracking.findUniqueOrThrow({ where: { caseId: created.id } })
    expect(tracking.slackAlertedAt).toBeNull()
  })

  it("posts each breach once, with the case details, and marks it", async () => {
    const created = await breachedCase("MEDIUM", "Breach once")
    const posts: string[] = []
    const post = async (text: string) => void posts.push(text)

    const first = await sendPendingBreachAlerts(db, post, 500, true)
    expect(first.status).toBe("ok")
    expect(posts.some((t) => t.includes(`case #${created.caseNumber}`))).toBe(true)
    const line = posts.find((t) => t.includes(`case #${created.caseNumber}`)) ?? ""
    expect(line).toContain(`Slack Client ${RUN_ID}`)
    expect(line).toContain("[P2]")
    expect(line).not.toContain("<!channel>")

    const tracking = await db.slaTracking.findUniqueOrThrow({ where: { caseId: created.id } })
    expect(tracking.slackAlertedAt).not.toBeNull()

    const countAfterFirst = posts.length
    await sendPendingBreachAlerts(db, post, 500, true)
    expect(posts.length).toBe(countAfterFirst) // not posted again
  })

  it("posts a CRITICAL breach as P1 with a channel mention", async () => {
    const created = await breachedCase("CRITICAL", "Critical breach")
    const posts: string[] = []
    await sendPendingBreachAlerts(db, async (t) => void posts.push(t), 500, true)
    const line = posts.find((t) => t.includes(`case #${created.caseNumber}`)) ?? ""
    expect(line.startsWith("<!channel> ")).toBe(true)
    expect(line).toContain("[P1]")
  })

  it("keeps the breach unmarked when the post fails, so it is retried", async () => {
    const created = await breachedCase("MEDIUM", "Failing post")
    const result = await sendPendingBreachAlerts(
      db,
      async () => {
        throw new Error("Slack webhook responded 500")
      },
      500,
      true,
    )
    expect(result.status === "ok" && result.failed).toBe(1)
    const tracking = await db.slaTracking.findUniqueOrThrow({ where: { caseId: created.id } })
    expect(tracking.slackAlertedAt).toBeNull()

    const posts: string[] = []
    await sendPendingBreachAlerts(db, async (t) => void posts.push(t), 500, true)
    expect(posts.some((t) => t.includes(`case #${created.caseNumber}`))).toBe(true)
  })
})
