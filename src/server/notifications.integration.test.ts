import { afterAll, beforeAll, describe, expect, it } from "vitest"
import bcrypt from "bcryptjs"
import { db } from "@/lib/db"
import { claimCase, createCase, addNote } from "@/server/case-service"
import { runSlaCheck } from "@/server/sla-engine"
import * as notifications from "@/server/notifications"
import * as admin from "@/server/admin-service"

// Runs against the database in DATABASE_URL. Creates its own users, rules and cases, then removes them.
const RUN = Date.now().toString(36)
const HOUR = 60 * 60_000
const EMAIL = (tag: string) => `notif-${tag}-${RUN}@example.test`

let ownerId = ""
let supId = ""
let adminId = ""
let clientId = ""
let caseId = ""
const ruleIds: string[] = []

const owner = () => ({ id: ownerId, role: "AGENT" as const })
const supervisor = () => ({ id: supId, role: "SUPERVISOR" as const })
const adminActor = () => ({ id: adminId, role: "ADMIN" as const })

beforeAll(async () => {
  await db.slaProfile.upsert({
    where: { caseType: "Other" },
    update: {},
    create: { caseType: "Other", responseMinutes: 240, resolutionMinutes: 2880 },
  })
  const passwordHash = await bcrypt.hash("integration-password", 4)
  ownerId = (await db.user.create({ data: { email: EMAIL("owner"), name: "Notif Owner", passwordHash, role: "AGENT" } })).id
  supId = (await db.user.create({ data: { email: EMAIL("sup"), name: "Notif Supervisor", passwordHash, role: "SUPERVISOR" } })).id
  adminId = (await db.user.create({ data: { email: EMAIL("admin"), name: "Notif Admin", passwordHash, role: "ADMIN" } })).id
  clientId = (await db.client.create({ data: { name: `Notif Client ${RUN}` } })).id

  const warn = await db.escalationRule.create({
    data: { name: `warn ${RUN}`, trigger: "AT_RISK", caseType: "Other", recipient: "OWNER" },
  })
  const escalate = await db.escalationRule.create({
    data: { name: `escalate ${RUN}`, trigger: "BREACHED", caseType: "Other", minPriority: "HIGH", recipient: "SUPERVISORS" },
  })
  ruleIds.push(warn.id, escalate.id)

  const created = await createCase(db, owner(), {
    clientId, type: "Other", priority: "HIGH", title: `Notif case ${RUN}`, description: "", dueAt: "",
  })
  caseId = created.id
  await claimCase(db, owner(), caseId)
})

afterAll(async () => {
  await db.notification.deleteMany({ where: { userId: { in: [ownerId, supId, adminId] } } })
  await db.caseEvent.deleteMany({ where: { caseId } })
  await db.slaTracking.deleteMany({ where: { caseId } })
  await db.case.deleteMany({ where: { id: caseId } })
  await db.escalationRule.deleteMany({ where: { id: { in: ruleIds } } })
  await db.client.deleteMany({ where: { id: clientId } })
  await db.user.deleteMany({ where: { id: { in: [ownerId, supId, adminId] } } })
  await db.$disconnect()
})

describe("escalation rules and notifications", () => {
  it("notifies the owner when the case becomes at risk, and nobody else", async () => {
    // A response first, so the case becomes AT_RISK rather than BREACHED.
    await addNote(db, supervisor(), caseId, "Taking a look")
    const created = await db.case.findUniqueOrThrow({ where: { id: caseId } })
    await runSlaCheck(db, new Date(created.createdAt.getTime() + 37 * HOUR))

    const mine = await db.notification.findMany({ where: { caseId } })
    expect(mine.map((n) => [n.userId, n.kind])).toEqual([[ownerId, "sla.at_risk"]])
    expect(mine[0]?.title).toContain("at risk")
  })

  it("notifies supervisors once on breach, and not the owner", async () => {
    const created = await db.case.findUniqueOrThrow({ where: { id: caseId } })
    await runSlaCheck(db, new Date(created.createdAt.getTime() + 49 * HOUR))
    await runSlaCheck(db, new Date(created.createdAt.getTime() + 50 * HOUR))

    const breach = await db.notification.findMany({ where: { caseId, kind: "sla.breached" } })
    expect(breach.some((n) => n.userId === supId)).toBe(true)
    expect(breach.filter((n) => n.userId === supId)).toHaveLength(1)
    expect(breach.some((n) => n.userId === ownerId)).toBe(false)
  })

  it("does not notify admins for this case, since no admin rule matches a HIGH-priority Other case", async () => {
    const adminRows = await db.notification.count({ where: { userId: adminId, caseId } })
    expect(adminRows).toBe(0)
  })

  it("counts and marks notifications read for the recipient only", async () => {
    const before = await notifications.unreadCount(db, supId)
    expect(before).toBeGreaterThan(0)
    const first = await db.notification.findFirstOrThrow({ where: { userId: supId, readAt: null } })

    await expect(notifications.markRead(db, ownerId, first.id)).rejects.toMatchObject({ code: "NOT_FOUND" })
    await notifications.markRead(db, supId, first.id)
    expect(await notifications.unreadCount(db, supId)).toBe(before - 1)
  })
})

describe("email dispatch", () => {
  it("does nothing when SMTP is not configured, and leaves mail pending", async () => {
    const result = await notifications.dispatchEmails(db, 50, async () => {}, false)
    expect(result).toEqual({ status: "not-configured" })
    const pending = await db.notification.count({ where: { userId: ownerId, emailStatus: "PENDING" } })
    expect(pending).toBeGreaterThan(0)
  })

  it("sends pending mail and marks it SENT", async () => {
    const sent: string[] = []
    const result = await notifications.dispatchEmails(
      db,
      50,
      async (to) => {
        sent.push(to)
      },
      true,
    )
    expect(result.status === "ok" && result.sent).toBeGreaterThan(0)
    expect(sent).toContain(EMAIL("owner"))
    const row = await db.notification.findFirstOrThrow({ where: { userId: ownerId } })
    expect(row.emailStatus).toBe("SENT")
    expect(row.emailedAt).toBeInstanceOf(Date)
  })

  it("counts failed attempts and gives up after five", async () => {
    const row = await db.notification.create({
      data: { userId: supId, caseId, kind: "test.failure", title: "t", body: "b" },
    })
    const failing = async () => {
      throw new Error("smtp down")
    }
    for (let i = 0; i < 5; i++) {
      await notifications.dispatchEmails(db, 50, failing, true)
    }
    const after = await db.notification.findUniqueOrThrow({ where: { id: row.id } })
    expect(after.emailAttempts).toBe(5)
    expect(after.emailStatus).toBe("FAILED")
  })
})

describe("admin permissions", () => {
  it("refuses user management to non-admins", async () => {
    await expect(
      admin.createUser(db, supervisor(), { email: EMAIL("x"), name: "X Person", password: "long-enough-password", role: "AGENT" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" })
    await expect(admin.listUsers(db, owner())).rejects.toMatchObject({ code: "FORBIDDEN" })
  })

  it("lets an admin create a user, and refuses a duplicate email", async () => {
    const email = EMAIL("created")
    const user = await admin.createUser(db, adminActor(), { email, name: "Created Person", password: "long-enough-password", role: "AGENT" })
    expect(user.email).toBe(email)
    await expect(
      admin.createUser(db, adminActor(), { email, name: "Again", password: "long-enough-password", role: "AGENT" }),
    ).rejects.toMatchObject({ code: "CONFLICT" })
    await db.user.delete({ where: { id: user.id } })
  })

  it("stops an admin from demoting or deactivating themselves", async () => {
    await expect(admin.setUserRole(db, adminActor(), adminId, "AGENT")).rejects.toMatchObject({ code: "BAD_REQUEST" })
    await expect(admin.setUserActive(db, adminActor(), adminId, false)).rejects.toMatchObject({ code: "BAD_REQUEST" })
  })

  it("keeps SLA windows sensible", async () => {
    const profile = await db.slaProfile.findUniqueOrThrow({ where: { caseType: "Other" } })
    await expect(admin.updateSlaProfile(db, adminActor(), profile.id, 500, 100)).rejects.toMatchObject({ code: "BAD_REQUEST" })
    const ok = await admin.updateSlaProfile(db, adminActor(), profile.id, 240, 2880)
    expect(ok.resolutionMinutes).toBe(2880)
  })
})
