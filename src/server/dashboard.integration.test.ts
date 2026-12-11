import { describe, expect, it } from "vitest"
import { db } from "@/lib/db"
import { getDashboardSummary } from "@/server/dashboard"

// Checks the dashboard numbers against the database directly, so the aggregation
// cannot drift from the stored data.
describe("dashboard summary against PostgreSQL", () => {
  it("agrees with the database on totals, statuses and SLA counts", async () => {
    const now = new Date()
    const summary = await getDashboardSummary(db, now)

    const [total, active, atRisk, breached] = await Promise.all([
      db.case.count(),
      db.case.count({ where: { status: { in: ["OPEN", "IN_PROGRESS"] } } }),
      db.case.count({ where: { status: { in: ["OPEN", "IN_PROGRESS"] }, sla: { status: "AT_RISK" } } }),
      db.case.count({ where: { status: { in: ["OPEN", "IN_PROGRESS"] }, sla: { status: "BREACHED" } } }),
    ])

    expect(summary.totals.total).toBe(total)
    expect(summary.totals.active).toBe(active)
    expect(summary.kpis.atRiskCount).toBe(atRisk)
    expect(summary.kpis.breachedCount).toBe(breached)

    // Internal consistency: every breakdown adds back up to its total.
    const statusSum = summary.statusBreakdown.reduce((n, r) => n + r.count, 0)
    expect(statusSum).toBe(total)
    expect(summary.aging.reduce((n, b) => n + b.count, 0)).toBe(active)
    expect(summary.workload.reduce((n, w) => n + w.active, 0)).toBe(active)
    expect(summary.oldestActive.length).toBeLessThanOrEqual(10)
  })
})
