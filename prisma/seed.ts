import { PrismaClient, Priority, CaseStatus, Role } from "@prisma/client"
import bcrypt from "bcryptjs"

const db = new PrismaClient()

async function main() {
  const password = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe-Now-123"
  const passwordHash = await bcrypt.hash(password, 12)

  const admin = await db.user.upsert({
    where: { email: process.env.SEED_ADMIN_EMAIL ?? "admin@example.com" },
    update: {},
    create: {
      email: process.env.SEED_ADMIN_EMAIL ?? "admin@example.com",
      name: "Admin User",
      passwordHash,
      role: Role.ADMIN,
    },
  })

  const agent = await db.user.upsert({
    where: { email: "agent@example.com" },
    update: {},
    create: {
      email: "agent@example.com",
      name: "Sam Agent",
      passwordHash,
      role: Role.AGENT,
    },
  })

  const acme =
    (await db.client.findFirst({ where: { name: "Acme Corp" } })) ??
    (await db.client.create({ data: { name: "Acme Corp", tier: "enterprise" } }))
  await db.client.upsert({
    where: { id: "00000000-0000-0000-0000-000000000001" },
    update: {},
    create: { id: "00000000-0000-0000-0000-000000000001", name: "Globex Ltd", tier: "standard" },
  })

  // SLA profiles: one per case type (response and resolution windows, in minutes).
  const profiles = [
    { caseType: "Investigation", responseMinutes: 60, resolutionMinutes: 480 },
    { caseType: "Support ticket", responseMinutes: 30, resolutionMinutes: 240 },
    { caseType: "Compliance review", responseMinutes: 240, resolutionMinutes: 2880 },
    { caseType: "Client request", responseMinutes: 120, resolutionMinutes: 1440 },
    { caseType: "Other", responseMinutes: 240, resolutionMinutes: 2880 },
  ]
  for (const p of profiles) {
    await db.slaProfile.upsert({ where: { caseType: p.caseType }, update: p, create: p })
  }

  const profileFor = (caseType: string) => db.slaProfile.findUniqueOrThrow({ where: { caseType } })
  const supportProfile = await profileFor("Support ticket")
  const complianceProfile = await profileFor("Compliance review")

  if ((await db.case.count()) === 0) {
    const now = Date.now()
    await db.case.create({
      data: {
        clientId: acme.id,
        type: "Support ticket",
        status: CaseStatus.IN_PROGRESS,
        priority: Priority.HIGH,
        title: "Login failures for EU users",
        description: "Several EU customers report repeated login failures since Tuesday.",
        ownerId: agent.id,
        sla: {
          create: {
            profileId: supportProfile.id,
            responseDue: new Date(now + supportProfile.responseMinutes * 60_000),
            resolutionDue: new Date(now + supportProfile.resolutionMinutes * 60_000),
          },
        },
        events: {
          create: [
            {
              eventType: "case.created",
              actorId: admin.id,
              payload: { title: "Login failures for EU users", type: "Support ticket", priority: "HIGH" },
            },
            { eventType: "case.claimed", actorId: agent.id, payload: {} },
            {
              eventType: "case.status_changed",
              actorId: agent.id,
              payload: { from: "OPEN", to: "IN_PROGRESS", note: "Investigating session store" },
            },
          ],
        },
      },
    })

    await db.case.create({
      data: {
        clientId: acme.id,
        type: "Compliance review",
        status: CaseStatus.OPEN,
        priority: Priority.MEDIUM,
        title: "Quarterly access review",
        description: "Review user access for the finance tooling.",
        sla: {
          create: {
            profileId: complianceProfile.id,
            responseDue: new Date(now + complianceProfile.responseMinutes * 60_000),
            resolutionDue: new Date(now + complianceProfile.resolutionMinutes * 60_000),
          },
        },
        events: {
          create: [
            {
              eventType: "case.created",
              actorId: admin.id,
              payload: { title: "Quarterly access review", type: "Compliance review", priority: "MEDIUM" },
            },
          ],
        },
      },
    })
  }

  // Default escalation rules, created only if the table is empty.
  if ((await db.escalationRule.count()) === 0) {
    await db.escalationRule.createMany({
      data: [
        { name: "Warn case owner when at risk", trigger: "AT_RISK", recipient: "OWNER" },
        { name: "Escalate breaches to supervisors", trigger: "BREACHED", recipient: "SUPERVISORS" },
        { name: "Critical breaches to admins", trigger: "BREACHED", minPriority: "CRITICAL", recipient: "ADMINS" },
      ],
    })
  }

  console.log("Seed complete: admin, agent, clients and sample cases are in place.")
}

main()
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
