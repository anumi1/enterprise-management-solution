// Pure portfolio metrics for the dashboard. No Prisma imports: the server feeds in rows,
// the browser only renders the result.
import { CASE_STATUSES, STATUS_LABEL, type CaseStatusValue } from "@/lib/case-rules"
import type { SlaStateValue } from "@/lib/sla"

const DAY_MS = 24 * 60 * 60 * 1000

/** Active = work still in progress. RESOLVED and CLOSED cases are no longer active. */
export const ACTIVE_STATUSES: readonly CaseStatusValue[] = ["OPEN", "IN_PROGRESS"]

export const AGING_BUCKETS = [
  { label: "Under 1 day", maxDays: 1 },
  { label: "1–3 days", maxDays: 3 },
  { label: "3–7 days", maxDays: 7 },
  { label: "7–14 days", maxDays: 14 },
  { label: "Over 14 days", maxDays: Number.POSITIVE_INFINITY },
] as const

export type AgingBucketLabel = (typeof AGING_BUCKETS)[number]["label"]

export function agingBucketFor(ageMs: number): AgingBucketLabel {
  const days = ageMs / DAY_MS
  const bucket = AGING_BUCKETS.find((b) => days < b.maxDays)
  return (bucket ?? AGING_BUCKETS[AGING_BUCKETS.length - 1]!).label
}

export type DashboardCase = {
  id: string
  caseNumber: number
  title: string
  status: CaseStatusValue
  priority: string
  createdAt: Date
  ownerId: string | null
  ownerName: string | null
  slaStatus: SlaStateValue | null
}

export type DashboardSummary = {
  generatedAt: Date
  totals: { total: number; active: number; resolved: number; closed: number }
  kpis: {
    activeCount: number
    atRiskCount: number
    breachedCount: number
    /** MET / (MET + BREACHED) across all cases with an SLA. Null when there are none. */
    slaMetRate: number | null
  }
  statusBreakdown: { status: CaseStatusValue; label: string; count: number }[]
  priorityBreakdown: { priority: string; count: number }[]
  aging: { bucket: AgingBucketLabel; count: number }[]
  workload: { ownerId: string | null; name: string; active: number; atRisk: number; breached: number }[]
  slaHealth: { state: SlaStateValue; count: number }[]
  oldestActive: {
    id: string
    caseNumber: number
    title: string
    status: CaseStatusValue
    ownerName: string | null
    ageDays: number
  }[]
}

const SLA_ORDER: SlaStateValue[] = ["ON_TRACK", "AT_RISK", "BREACHED", "MET"]

export function buildDashboardSummary(cases: DashboardCase[], now: Date): DashboardSummary {
  const active = cases.filter((c) => ACTIVE_STATUSES.includes(c.status))
  const activeCount = active.length

  const count = <T,>(items: T[], pick: (item: T) => string): Map<string, number> => {
    const map = new Map<string, number>()
    for (const item of items) map.set(pick(item), (map.get(pick(item)) ?? 0) + 1)
    return map
  }

  const statusCounts = count(cases, (c) => c.status)
  const priorityCounts = count(cases, (c) => c.priority)

  const agingCounts = new Map<AgingBucketLabel, number>(AGING_BUCKETS.map((b) => [b.label, 0]))
  for (const c of active) {
    const label = agingBucketFor(now.getTime() - c.createdAt.getTime())
    agingCounts.set(label, (agingCounts.get(label) ?? 0) + 1)
  }

  const byOwner = new Map<string, DashboardSummary["workload"][number]>()
  for (const c of active) {
    const key = c.ownerId ?? "unassigned"
    const row = byOwner.get(key) ?? {
      ownerId: c.ownerId,
      name: c.ownerName ?? "Unassigned",
      active: 0,
      atRisk: 0,
      breached: 0,
    }
    row.active += 1
    if (c.slaStatus === "AT_RISK") row.atRisk += 1
    if (c.slaStatus === "BREACHED") row.breached += 1
    byOwner.set(key, row)
  }

  const activeWithSla = active.filter((c) => c.slaStatus !== null)
  const slaCounts = count(activeWithSla, (c) => c.slaStatus ?? "")

  const tracked = cases.filter((c) => c.slaStatus !== null)
  const met = tracked.filter((c) => c.slaStatus === "MET").length
  const breachedAll = tracked.filter((c) => c.slaStatus === "BREACHED").length
  const slaMetRate = met + breachedAll === 0 ? null : met / (met + breachedAll)

  const oldestActive = [...active]
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .slice(0, 10)
    .map((c) => ({
      id: c.id,
      caseNumber: c.caseNumber,
      title: c.title,
      status: c.status,
      ownerName: c.ownerName,
      ageDays: Math.floor((now.getTime() - c.createdAt.getTime()) / DAY_MS),
    }))

  return {
    generatedAt: now,
    totals: {
      total: cases.length,
      active: activeCount,
      resolved: statusCounts.get("RESOLVED") ?? 0,
      closed: statusCounts.get("CLOSED") ?? 0,
    },
    kpis: {
      activeCount,
      atRiskCount: active.filter((c) => c.slaStatus === "AT_RISK").length,
      breachedCount: active.filter((c) => c.slaStatus === "BREACHED").length,
      slaMetRate,
    },
    statusBreakdown: CASE_STATUSES.map((status) => ({
      status,
      label: STATUS_LABEL[status],
      count: statusCounts.get(status) ?? 0,
    })),
    priorityBreakdown: [...priorityCounts.entries()]
      .map(([priority, n]) => ({ priority, count: n }))
      .sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority)),
    aging: AGING_BUCKETS.map((b) => ({ bucket: b.label, count: agingCounts.get(b.label) ?? 0 })),
    workload: [...byOwner.values()].sort((a, b) => b.active - a.active || a.name.localeCompare(b.name)),
    slaHealth: SLA_ORDER.map((state) => ({ state, count: slaCounts.get(state) ?? 0 })),
    oldestActive,
  }
}

const PRIORITY_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW"]
function priorityRank(p: string): number {
  const i = PRIORITY_ORDER.indexOf(p)
  return i === -1 ? PRIORITY_ORDER.length : i
}
