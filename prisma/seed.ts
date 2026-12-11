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

  if ((await db.case.count()) === 0) {
    await db.case.create({
      data: {
        clientId: acme.id,
        type: "Support ticket",
        status: CaseStatus.IN_PROGRESS,
        priority: Priority.HIGH,
        title: "Login failures for EU users",
        description: "Several EU customers report repeated login failures since Tuesday.",
        ownerId: agent.id,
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

  console.log("Seed complete: admin, agent, clients and sample cases are in place.")
}

main()
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
