import { describe, expect, it } from "vitest"
import { agingBucketFor, buildDashboardSummary, type DashboardCase } from "@/lib/dashboard-metrics"

const DAY = 24 * 60 * 60 * 1000
const now = new Date("2027-03-01T12:00:00Z")
const ago = (days: number) => new Date(now.getTime() - days * DAY)

function row(overrides: Partial<DashboardCase> & { id: string }): DashboardCase {
  return {
    caseNumber: 1,
    title: "Case",
    status: "OPEN",
    priority: "MEDIUM",
    createdAt: ago(0.5),
    ownerId: null,
    ownerName: null,
    slaStatus: null,
    ...overrides,
  }
}

describe("agingBucketFor", () => {
  it("places ages on the right side of each boundary", () => {
    expect(agingBucketFor(0)).toBe("Under 1 day")
    expect(agingBucketFor(DAY - 1)).toBe("Under 1 day")
    expect(agingBucketFor(DAY)).toBe("1–3 days")
    expect(agingBucketFor(3 * DAY)).toBe("3–7 days")
    expect(agingBucketFor(7 * DAY)).toBe("7–14 days")
    expect(agingBucketFor(14 * DAY)).toBe("Over 14 days")
    expect(agingBucketFor(400 * DAY)).toBe("Over 14 days")
  })

  it("treats a future creation time as the youngest bucket", () => {
    expect(agingBucketFor(-DAY)).toBe("Under 1 day")
  })
})

describe("buildDashboardSummary", () => {
  const cases: DashboardCase[] = [
    row({ id: "a", caseNumber: 1, status: "OPEN", createdAt: ago(0.5), ownerId: "u1", ownerName: "Ana", slaStatus: "ON_TRACK" }),
    row({ id: "b", caseNumber: 2, status: "IN_PROGRESS", createdAt: ago(2), ownerId: "u1", ownerName: "Ana", slaStatus: "AT_RISK", priority: "HIGH" }),
    row({ id: "c", caseNumber: 3, status: "IN_PROGRESS", createdAt: ago(10), ownerId: "u2", ownerName: "Ben", slaStatus: "BREACHED", priority: "CRITICAL" }),
    row({ id: "d", caseNumber: 4, status: "RESOLVED", createdAt: ago(5), ownerId: "u2", ownerName: "Ben", slaStatus: "MET" }),
    row({ id: "e", caseNumber: 5, status: "CLOSED", createdAt: ago(20), slaStatus: "BREACHED" }),
    row({ id: "f", caseNumber: 6, status: "OPEN", createdAt: ago(30), slaStatus: null }),
  ]
  const summary = buildDashboardSummary(cases, now)

  it("counts totals and active work", () => {
    expect(summary.totals).toEqual({ total: 6, active: 4, resolved: 1, closed: 1 })
    expect(summary.kpis.activeCount).toBe(4)
  })

  it("counts SLA risk among active cases only", () => {
    expect(summary.kpis.atRiskCount).toBe(1)
    expect(summary.kpis.breachedCount).toBe(1)
  })

  it("computes the SLA met rate over tracked cases", () => {
    // Tracked: MET (d), BREACHED (c), BREACHED (e) -> 1 met of 3 decided.
    expect(summary.kpis.slaMetRate).toBeCloseTo(1 / 3)
  })

  it("returns a null met rate when nothing is tracked", () => {
    expect(buildDashboardSummary([row({ id: "x" })], now).kpis.slaMetRate).toBeNull()
  })

  it("keeps status breakdown in workflow order with zero counts", () => {
    expect(summary.statusBreakdown.map((s) => [s.status, s.count])).toEqual([
      ["OPEN", 2],
      ["IN_PROGRESS", 2],
      ["RESOLVED", 1],
      ["CLOSED", 1],
    ])
  })

  it("buckets only active cases by age, and every bucket appears", () => {
    expect(summary.aging).toEqual([
      { bucket: "Under 1 day", count: 1 },
      { bucket: "1–3 days", count: 1 },
      { bucket: "3–7 days", count: 0 },
      { bucket: "7–14 days", count: 1 },
      { bucket: "Over 14 days", count: 1 },
    ])
    expect(summary.aging.reduce((n, b) => n + b.count, 0)).toBe(summary.totals.active)
  })

  it("groups active work by owner, with unassigned work labelled", () => {
    expect(summary.workload).toEqual([
      { ownerId: "u1", name: "Ana", active: 2, atRisk: 1, breached: 0 },
      { ownerId: "u2", name: "Ben", active: 1, atRisk: 0, breached: 1 },
      { ownerId: null, name: "Unassigned", active: 1, atRisk: 0, breached: 0 },
    ])
    expect(summary.workload.reduce((n, w) => n + w.active, 0)).toBe(summary.totals.active)
  })

  it("lists the oldest active cases first, with whole-day ages", () => {
    expect(summary.oldestActive.map((c) => c.caseNumber)).toEqual([6, 3, 2, 1])
    expect(summary.oldestActive[0]?.ageDays).toBe(30)
  })

  it("orders priorities from most to least urgent", () => {
    expect(summary.priorityBreakdown.map((p) => p.priority)).toEqual(["CRITICAL", "HIGH", "MEDIUM"])
  })

  it("handles an empty portfolio", () => {
    const empty = buildDashboardSummary([], now)
    expect(empty.totals.total).toBe(0)
    expect(empty.aging.every((b) => b.count === 0)).toBe(true)
    expect(empty.workload).toEqual([])
    expect(empty.oldestActive).toEqual([])
  })
})
