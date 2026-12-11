import { afterAll, beforeAll, describe, expect, it } from "vitest"
import bcrypt from "bcryptjs"
import { db } from "@/lib/db"
import { addNote, changeStatus, claimCase, createCase, getCase } from "@/server/case-service"
import { runSlaCheck } from "@/server/sla-engine"

// Runs against the database in DATABASE_URL. Uses the "Other" SLA profile
// (4h response, 48h resolution), the same values the seed script creates.
const RUN_ID = Date.now().toString(36)
const AGENT_EMAIL = `sla-agent-${RUN_ID}@example.test`
const SUPERVISOR_EMAIL = `sla-sup-${RUN_ID}@example.test`
const HOUR = 60 * 60_000

let agentId = ""
let supervisorId = ""
let clientId = ""
const createdCaseIds: string[] = []

beforeAll(async () => {
  await db.slaProfile.upsert({
    where: { caseType: "Other" },
    update: {},
    create: { caseType: "Other", responseMinutes: 240, resolutionMinutes: 2880 },
  })
  const passwordHash = await bcrypt.hash("integration-password", 4)
  const [agent, supervisor] = await Promise.all([
    db.user.create({ data: { email: AGENT_EMAIL, name: "SLA Agent", passwordHash, role: "AGENT" } }),
    db.user.create({ data: { email: SUPERVISOR_EMAIL, name: "SLA Supervisor", passwordHash, role: "SUPERVISOR" } }),
  ])
  agentId = agent.id
  supervisorId = supervisor.id
  const client = await db.client.create({ data: { name: `SLA Client ${RUN_ID}` } })
  clientId = client.id
})

afterAll(async () => {
  await db.caseEvent.deleteMany({ where: { caseId: { in: createdCaseIds } } })
  await db.slaTracking.deleteMany({ where: { caseId: { in: createdCaseIds } } })
  await db.case.deleteMany({ where: { id: { in: createdCaseIds } } })
  await db.client.deleteMany({ where: { id: clientId } })
  await db.user.deleteMany({ where: { email: { in: [AGENT_EMAIL, SUPERVISOR_EMAIL] } } })
  await db.$disconnect()
})

async function openCase(title: string) {
  const created = await createCase(db, { id: agentId, role: "AGENT" }, {
    clientId,
    type: "Other",
    priority: "MEDIUM",
    title: `${title} ${RUN_ID}`,
    description: "",
    dueAt: "",
  })
  createdCaseIds.push(created.id)
  return created
}

describe("SLA engine against PostgreSQL", () => {
  it("starts the SLA clock from the profile when a case is opened", async () => {
    const created = await openCase("SLA start")
    const tracking = await db.slaTracking.findUniqueOrThrow({ where: { caseId: created.id } })

    expect(tracking.status).toBe("ON_TRACK")
    expect(tracking.responseDue.getTime() - created.createdAt.getTime()).toBe(4 * HOUR)
    expect(tracking.resolutionDue.getTime() - created.createdAt.getTime()).toBe(48 * HOUR)
  })

  it("moves to AT_RISK and then BREACHED as the deadlines pass, recording events once each", async () => {
    const created = await openCase("SLA progression")
    // A response from someone other than the case opener counts as the first response.
    await addNote(db, { id: supervisorId, role: "SUPERVISOR" }, created.id, "Looking into it")

    const atRiskAt = new Date(created.createdAt.getTime() + 37 * HOUR) // 37h of 48h > 75%
    const first = await runSlaCheck(db, atRiskAt)
    expect(first.transitions).toContainEqual({ caseId: created.id, from: "ON_TRACK", to: "AT_RISK" })

    const again = await runSlaCheck(db, new Date(atRiskAt.getTime() + HOUR))
    expect(again.transitions.filter((t) => t.caseId === created.id)).toHaveLength(0)

    const breachedAt = new Date(created.createdAt.getTime() + 49 * HOUR)
    const breach = await runSlaCheck(db, breachedAt)
    expect(breach.transitions).toContainEqual({ caseId: created.id, from: "AT_RISK", to: "BREACHED" })

    const loaded = await getCase(db, created.id)
    expect(loaded.sla?.status).toBe("BREACHED")
    const slaEvents = loaded.events.filter((e) => e.eventType.startsWith("sla."))
    expect(slaEvents.map((e) => e.eventType)).toEqual(["sla.at_risk", "sla.breached"])
    expect(slaEvents[1]?.payload).toMatchObject({ level: 2, from: "AT_RISK", to: "BREACHED" })
  })

  it("breaches a case that gets no response by the response deadline", async () => {
    const created = await openCase("SLA no response")
    const result = await runSlaCheck(db, new Date(created.createdAt.getTime() + 5 * HOUR))
    expect(result.transitions).toContainEqual({ caseId: created.id, from: "ON_TRACK", to: "BREACHED" })
  })

  it("records MET when the case is resolved inside its windows, and no SLA events", async () => {
    const created = await openCase("SLA met")
    await addNote(db, { id: supervisorId, role: "SUPERVISOR" }, created.id, "Responding")
    await claimCase(db, { id: agentId, role: "AGENT" }, created.id)
    await changeStatus(db, { id: agentId, role: "AGENT" }, created.id, "IN_PROGRESS")
    await changeStatus(db, { id: agentId, role: "AGENT" }, created.id, "RESOLVED")

    const tracking = await db.slaTracking.findUniqueOrThrow({ where: { caseId: created.id } })
    expect(tracking.status).toBe("MET")
    expect(tracking.firstResponseAt).toBeInstanceOf(Date)

    const loaded = await getCase(db, created.id)
    expect(loaded.events.some((e) => e.eventType.startsWith("sla."))).toBe(false)
  })

  it("keeps a breach final even after the case is resolved late", async () => {
    const created = await openCase("SLA late resolve")
    await claimCase(db, { id: agentId, role: "AGENT" }, created.id)
    await runSlaCheck(db, new Date(created.createdAt.getTime() + 5 * HOUR)) // breach on response
    await changeStatus(db, { id: agentId, role: "AGENT" }, created.id, "IN_PROGRESS")
    await changeStatus(db, { id: agentId, role: "AGENT" }, created.id, "RESOLVED")

    const tracking = await db.slaTracking.findUniqueOrThrow({ where: { caseId: created.id } })
    expect(tracking.status).toBe("BREACHED")
  })
})
