"use client"

import Link from "next/link"
import { useState } from "react"
import { trpc } from "@/lib/trpc"
import { CASE_STATUSES, STATUS_LABEL, type CaseStatusValue } from "@/lib/case-rules"
import { PriorityBadge, SlaBadge, StatusBadge, formatDateTime } from "@/components/badges"
import { SlaCountdown } from "@/components/sla-countdown"

export default function DashboardPage() {
  const [status, setStatus] = useState<CaseStatusValue | "">("")
  const cases = trpc.cases.list.useQuery(status ? { status } : undefined)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Cases</h1>
        <div className="flex items-center gap-3">
          <select
            aria-label="Filter by status"
            className="field w-auto"
            value={status}
            onChange={(e) => setStatus(e.target.value as CaseStatusValue | "")}
          >
            <option value="">All statuses</option>
            {CASE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
          <Link href="/cases/new" className="btn-primary">
            New case
          </Link>
        </div>
      </div>

      <div className="card overflow-x-auto p-0">
        <table className="min-w-full divide-y divide-border text-sm">
          <thead className="bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2">Case</th>
              <th className="px-4 py-2">Client</th>
              <th className="px-4 py-2">Type</th>
              <th className="px-4 py-2">Status</th>
              <th className="px-4 py-2">Priority</th>
              <th className="px-4 py-2">SLA</th>
              <th className="px-4 py-2">Owner</th>
              <th className="px-4 py-2">Created</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {cases.isLoading && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-muted-foreground">
                  Loading cases…
                </td>
              </tr>
            )}
            {cases.isError && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-red-600">
                  {cases.error.message}
                </td>
              </tr>
            )}
            {cases.data?.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-muted-foreground">
                  No cases yet.
                </td>
              </tr>
            )}
            {cases.data?.map((c) => (
              <tr key={c.id} className="hover:bg-accent/40">
                <td className="px-4 py-2">
                  <Link href={`/cases/${c.id}`} className="font-medium text-primary hover:underline">
                    #{c.caseNumber} {c.title}
                  </Link>
                </td>
                <td className="px-4 py-2">{c.client.name}</td>
                <td className="px-4 py-2">{c.type}</td>
                <td className="px-4 py-2">
                  <StatusBadge status={c.status} />
                </td>
                <td className="px-4 py-2">
                  <PriorityBadge priority={c.priority} />
                </td>
                <td className="px-4 py-2">
                  {c.sla ? (
                    <div className="space-y-0.5">
                      <SlaBadge status={c.sla.status} />
                      {c.sla.status !== "MET" && c.status !== "RESOLVED" && c.status !== "CLOSED" && (
                        <div className="text-xs text-muted-foreground">
                          <SlaCountdown due={c.sla.firstResponseAt ? c.sla.resolutionDue : c.sla.responseDue} />
                        </div>
                      )}
                    </div>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-4 py-2">{c.owner?.name ?? "Unassigned"}</td>
                <td className="px-4 py-2 text-muted-foreground">{formatDateTime(c.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
