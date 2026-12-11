import { describe, expect, it } from "vitest"
import type { PrismaClient } from "@prisma/client"
import { changeStatus, claimCase } from "@/server/case-service"

const CASE_ID = "11111111-1111-1111-1111-111111111111"

type Row = {
  id: string
  status: string
  ownerId: string | null
  resolvedAt: Date | null
}

/** Minimal in-memory stand-in for the Prisma calls the service makes. */
function fakeDb(initial: Partial<Row>) {
  const row: Row = {
    id: CASE_ID,
    status: "OPEN",
    ownerId: null,
    resolvedAt: null,
    ...initial,
  }
  const events: Array<Record<string, unknown>> = []

  const tx = {
    case: {
      findUnique: async () => ({ ...row }),
      findUniqueOrThrow: async () => ({ ...row }),
      updateMany: async ({
        where,
        data,
      }: {
        where: { status?: string; ownerId?: null }
        data: Partial<Row>
      }) => {
        if (where.status !== undefined && where.status !== row.status) return { count: 0 }
        if (where.ownerId === null && row.ownerId !== null) return { count: 0 }
        Object.assign(row, data)
        return { count: 1 }
      },
    },
    caseEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        events.push(data)
        return data
      },
      findFirst: async () => null,
    },
    // These cases have no SLA profile, so there is no tracking row to update.
    slaTracking: {
      findUnique: async () => null,
    },
  }

  const db = {
    ...tx,
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as PrismaClient

  return { db, row, events }
}

const agent = { id: "agent-1", role: "AGENT" as const }
const otherAgent = { id: "agent-2", role: "AGENT" as const }
const supervisor = { id: "sup-1", role: "SUPERVISOR" as const }

describe("changeStatus", () => {
  it("lets the owner move an open case to in progress and records the event", async () => {
    const { db, row, events } = fakeDb({ status: "OPEN", ownerId: agent.id })

    await changeStatus(db, agent, CASE_ID, "IN_PROGRESS", "Started work")

    expect(row.status).toBe("IN_PROGRESS")
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      eventType: "case.status_changed",
      actorId: agent.id,
      payload: { from: "OPEN", to: "IN_PROGRESS", note: "Started work" },
    })
  })

  it("sets resolvedAt when a case is resolved", async () => {
    const { db, row } = fakeDb({ status: "IN_PROGRESS", ownerId: agent.id })
    await changeStatus(db, agent, CASE_ID, "RESOLVED")
    expect(row.resolvedAt).toBeInstanceOf(Date)
  })

  it("stops an agent from changing a case they do not own", async () => {
    const { db, row } = fakeDb({ status: "OPEN", ownerId: otherAgent.id })
    await expect(changeStatus(db, agent, CASE_ID, "IN_PROGRESS")).rejects.toMatchObject({
      code: "FORBIDDEN",
    })
    expect(row.status).toBe("OPEN")
  })

  it("lets a supervisor change any case", async () => {
    const { db, row } = fakeDb({ status: "OPEN", ownerId: otherAgent.id })
    await changeStatus(db, supervisor, CASE_ID, "IN_PROGRESS")
    expect(row.status).toBe("IN_PROGRESS")
  })

  it("rejects moves the state machine does not allow", async () => {
    const { db, row } = fakeDb({ status: "CLOSED", ownerId: agent.id })
    await expect(changeStatus(db, supervisor, CASE_ID, "OPEN")).rejects.toMatchObject({
      code: "BAD_REQUEST",
    })
    expect(row.status).toBe("CLOSED")
  })

  it("reports a conflict when the status changed underneath the request", async () => {
    const { db, row } = fakeDb({ status: "OPEN", ownerId: agent.id })
    const caseApi = (db as unknown as { case: { findUnique: () => Promise<Row> } }).case
    // Our read sees OPEN, but another request moves the case to IN_PROGRESS before our update.
    caseApi.findUnique = async () => {
      const stale = { ...row }
      row.status = "IN_PROGRESS"
      return stale
    }
    await expect(changeStatus(db, agent, CASE_ID, "IN_PROGRESS")).rejects.toMatchObject({
      code: "CONFLICT",
    })
  })
})

describe("claimCase", () => {
  it("assigns an unowned case to the claiming agent", async () => {
    const { db, row, events } = fakeDb({ ownerId: null })
    await claimCase(db, agent, CASE_ID)
    expect(row.ownerId).toBe(agent.id)
    expect(events[0]).toMatchObject({ eventType: "case.claimed" })
  })

  it("refuses to take a case someone else owns", async () => {
    const { db, row } = fakeDb({ ownerId: otherAgent.id })
    await expect(claimCase(db, agent, CASE_ID)).rejects.toMatchObject({ code: "CONFLICT" })
    expect(row.ownerId).toBe(otherAgent.id)
  })
})
