import type { PrismaClient } from "@prisma/client"
import { buildDashboardSummary, type DashboardSummary } from "@/lib/dashboard-metrics"

/**
 * Portfolio summary for the dashboard. Reads every case once and aggregates in memory.
 * Fine at current volumes; move the counts into SQL GROUP BY queries before the table
 * grows into the hundreds of thousands (README: partitioning and archiving).
 */
export async function getDashboardSummary(db: PrismaClient, now: Date): Promise<DashboardSummary> {
  const rows = await db.case.findMany({
    select: {
      id: true,
      caseNumber: true,
      title: true,
      status: true,
      priority: true,
      createdAt: true,
      ownerId: true,
      owner: { select: { name: true } },
      sla: { select: { status: true } },
    },
  })

  return buildDashboardSummary(
    rows.map((r) => ({
      id: r.id,
      caseNumber: r.caseNumber,
      title: r.title,
      status: r.status,
      priority: r.priority,
      createdAt: r.createdAt,
      ownerId: r.ownerId,
      ownerName: r.owner?.name ?? null,
      slaStatus: r.sla?.status ?? null,
    })),
    now,
  )
}
