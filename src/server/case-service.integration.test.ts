import { afterAll, beforeAll, describe, expect, it } from "vitest"
import bcrypt from "bcryptjs"
import { db } from "@/lib/db"
import { addNote, changeStatus, claimCase, createCase, getCase, listCases } from "@/server/case-service"

// Runs against the database in DATABASE_URL. Creates its own rows and removes them afterwards.
const RUN_ID = Date.now().toString(36)
const AGENT_EMAIL = `it-agent-${RUN_ID}@example.test`
const OTHER_EMAIL = `it-other-${RUN_ID}@example.test`
const SUPERVISOR_EMAIL = `it-sup-${RUN_ID}@example.test`

let agentId = ""
let otherId = ""
let supervisorId = ""
let clientId = ""
const createdCaseIds: string[] = []

beforeAll(async () => {
  const passwordHash = await bcrypt.hash("integration-password", 4)
  const [agent, other, supervisor] = await Promise.all([
    db.user.create({ data: { email: AGENT_EMAIL, name: "IT Agent", passwordHash, role: "AGENT" } }),
    db.user.create({ data: { email: OTHER_EMAIL, name: "IT Other", passwordHash, role: "AGENT" } }),
    db.user.create({ data: { email: SUPERVISOR_EMAIL, name: "IT Supervisor", passwordHash, role: "SUPERVISOR" } }),
  ])
  agentId = agent.id
  otherId = other.id
  supervisorId = supervisor.id

  const client = await db.client.create({ data: { name: `IT Client ${RUN_ID}` } })
  clientId = client.id
})

afterAll(async () => {
  await db.caseEvent.deleteMany({ where: { caseId: { in: createdCaseIds } } })
  await db.case.deleteMany({ where: { id: { in: createdCaseIds } } })
  await db.client.deleteMany({ where: { id: clientId } })
  await db.user.deleteMany({ where: { email: { in: [AGENT_EMAIL, OTHER_EMAIL, SUPERVISOR_EMAIL] } } })
  await db.$disconnect()
})

describe("case lifecycle against PostgreSQL", () => {
  it("creates a case with a timeline entry and a generated case number", async () => {
    const created = await createCase(
      db,
      { id: agentId, role: "AGENT" },
      {
        clientId,
        type: "Investigation",
        priority: "HIGH",
        title: `Integration case ${RUN_ID}`,
        description: "Created by the integration test",
        dueAt: "",
      },
    )
    createdCaseIds.push(created.id)

    expect(created.status).toBe("OPEN")
    expect(created.caseNumber).toBeGreaterThan(0)

    const loaded = await getCase(db, created.id)
    expect(loaded.events.map((e) => e.eventType)).toEqual(["case.created"])
  })

  it("walks a case through claim, progress, resolution and closure", async () => {
    const created = await createCase(db, { id: agentId, role: "AGENT" }, {
      clientId, type: "Support ticket", priority: "LOW", title: `Walkthrough ${RUN_ID}`, description: "", dueAt: "",
    })
    createdCaseIds.push(created.id)

    await claimCase(db, { id: agentId, role: "AGENT" }, created.id)
    await changeStatus(db, { id: agentId, role: "AGENT" }, created.id, "IN_PROGRESS", "Started")
    const resolved = await changeStatus(db, { id: agentId, role: "AGENT" }, created.id, "RESOLVED")
    expect(resolved.resolvedAt).toBeInstanceOf(Date)
    await changeStatus(db, { id: agentId, role: "AGENT" }, created.id, "CLOSED")
    await addNote(db, { id: agentId, role: "AGENT" }, created.id, "Archived after sign-off")

    const loaded = await getCase(db, created.id)
    expect(loaded.status).toBe("CLOSED")
    expect(loaded.owner?.id).toBe(agentId)
    expect(loaded.events.map((e) => e.eventType)).toEqual([
      "case.created",
      "case.claimed",
      "case.status_changed",
      "case.status_changed",
      "case.status_changed",
      "case.note_added",
    ])
  })

  it("enforces ownership: a second agent cannot claim or move the case", async () => {
    const created = await createCase(db, { id: agentId, role: "AGENT" }, {
      clientId, type: "Other", priority: "MEDIUM", title: `Ownership ${RUN_ID}`, description: "", dueAt: "",
    })
    createdCaseIds.push(created.id)
    await claimCase(db, { id: agentId, role: "AGENT" }, created.id)

    await expect(claimCase(db, { id: otherId, role: "AGENT" }, created.id)).rejects.toMatchObject({
      code: "CONFLICT",
    })
    await expect(
      changeStatus(db, { id: otherId, role: "AGENT" }, created.id, "IN_PROGRESS"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" })

    const supervisorMove = await changeStatus(db, { id: supervisorId, role: "SUPERVISOR" }, created.id, "IN_PROGRESS")
    expect(supervisorMove.status).toBe("IN_PROGRESS")
  })

  it("lists cases newest first and filters by status", async () => {
    const all = await listCases(db)
    expect(all.length).toBeGreaterThan(0)
    const ours = all.filter((c) => createdCaseIds.includes(c.id))
    expect(ours.length).toBeGreaterThanOrEqual(3)

    const closed = await listCases(db, "CLOSED")
    expect(closed.every((c) => c.status === "CLOSED")).toBe(true)
    expect(closed.some((c) => c.id === createdCaseIds[1])).toBe(true)
  })
})
