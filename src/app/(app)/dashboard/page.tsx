"use client"

import Link from "next/link"
import { trpc } from "@/lib/trpc"
import { PRIORITY_LABEL, type PriorityValue } from "@/lib/case-rules"
import { formatDateTime, StatusBadge } from "@/components/badges"
import {
  ChartCard,
  CountColumnChart,
  DataTable,
  SlaHealthBar,
  SLA_LABEL,
  WorkloadBarChart,
} from "@/components/dashboard-charts"

const REFRESH_MS = 60_000

function percent(value: number | null): string {
  return value === null ? "—" : `${Math.round(value * 100)}%`
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export default function DashboardPage() {
  const summary = trpc.dashboard.summary.useQuery(undefined, { refetchInterval: REFRESH_MS })

  if (summary.isError) {
    return <p role="alert" className="text-red-600">{summary.error.message}</p>
  }
  const s = summary.data
  if (!s) return <p className="text-muted-foreground">Loading dashboard…</p>

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Updated {formatDateTime(s.generatedAt)} · refreshes every minute
          </p>
        </div>
        <Link href="/cases/new" className="btn-primary">
          New case
        </Link>
      </div>

      {/* Hero figure: the one number this view leads with. */}
      <section className="card flex flex-wrap items-end gap-x-10 gap-y-4">
        <div>
          <p className="text-sm text-muted-foreground">Active cases</p>
          <p className="text-5xl font-semibold leading-none">{s.kpis.activeCount}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            {s.totals.total} total · {s.totals.resolved} resolved · {s.totals.closed} closed
          </p>
        </div>
        <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-3">
          <Tile label="At risk" value={String(s.kpis.atRiskCount)} hint="75% of the window elapsed" />
          <Tile label="Breached" value={String(s.kpis.breachedCount)} hint="Past an SLA deadline" />
          <Tile
            label="SLA met rate"
            value={percent(s.kpis.slaMetRate)}
            hint="Met ÷ (met + breached), all tracked cases"
          />
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartCard
          title="Cases by status"
          description="Every case, in workflow order"
          table={
            <DataTable
              headers={["Status", "Cases"]}
              rows={s.statusBreakdown.map((r) => [r.label, r.count])}
            />
          }
        >
          <CountColumnChart
            seriesName="Cases"
            data={s.statusBreakdown.map((r) => ({ label: r.label, count: r.count }))}
          />
        </ChartCard>

        <ChartCard
          title="SLA health"
          description="Active cases by SLA state"
          table={
            <DataTable
              headers={["State", "Active cases"]}
              rows={s.slaHealth.map((r) => [SLA_LABEL[r.state], r.count])}
            />
          }
        >
          <SlaHealthBar data={s.slaHealth} />
        </ChartCard>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartCard
          title="Aging of active cases"
          description="Time since each active case was opened"
          table={
            <DataTable
              headers={["Age", "Active cases"]}
              rows={s.aging.map((r) => [r.bucket, r.count])}
            />
          }
        >
          <CountColumnChart
            seriesName="Active cases"
            data={s.aging.map((r) => ({ label: r.bucket, count: r.count }))}
          />
        </ChartCard>

        <ChartCard
          title="Workload"
          description="Active cases per owner"
          table={
            <DataTable
              headers={["Owner", "Active", "At risk", "Breached"]}
              rows={s.workload.map((w) => [w.name, w.active, w.atRisk, w.breached])}
            />
          }
        >
          {s.workload.length === 0 ? (
            <p className="text-sm text-muted-foreground">No active cases.</p>
          ) : (
            <WorkloadBarChart rows={s.workload} />
          )}
        </ChartCard>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card overflow-x-auto p-0 lg:col-span-2">
          <div className="px-5 pt-5">
            <h2 className="font-semibold">Oldest active cases</h2>
            <p className="text-sm text-muted-foreground">The aging report: longest-open work first</p>
          </div>
          <table className="mt-3 min-w-full divide-y divide-border text-sm">
            <thead className="bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2">Case</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Owner</th>
                <th className="px-4 py-2 text-right">Age</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {s.oldestActive.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-muted-foreground">
                    No active cases.
                  </td>
                </tr>
              )}
              {s.oldestActive.map((c) => (
                <tr key={c.id} className="hover:bg-accent/40">
                  <td className="px-4 py-2">
                    <Link href={`/cases/${c.id}`} className="font-medium text-primary hover:underline">
                      #{c.caseNumber} {c.title}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <StatusBadge status={c.status} />
                  </td>
                  <td className="px-4 py-2">{c.ownerName ?? "Unassigned"}</td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {c.ageDays === 0 ? "Today" : `${c.ageDays}d`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card space-y-3">
          <h2 className="font-semibold">By priority</h2>
          <p className="text-sm text-muted-foreground">All cases</p>
          <ul className="space-y-2 text-sm">
            {s.priorityBreakdown.map((p) => (
              <li key={p.priority} className="flex items-center justify-between">
                <span>{PRIORITY_LABEL[p.priority as PriorityValue] ?? p.priority}</span>
                <span className="tabular-nums font-medium">{p.count}</span>
              </li>
            ))}
            {s.priorityBreakdown.length === 0 && <li className="text-muted-foreground">No cases yet.</li>}
          </ul>
        </section>
      </div>
    </div>
  )
}
