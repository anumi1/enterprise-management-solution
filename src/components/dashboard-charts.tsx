"use client"

import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import type { ReactNode } from "react"
import type { SlaStateValue } from "@/lib/sla"

// Palette from the data-viz reference (light surface).
const SERIES_1 = "#257de0" // categorical slot 1: single-series counts
const TEXT_PRIMARY = "#191919"
const TEXT_SECONDARY = "#666666"
const GRID = "#e6e6e6"

// Status palette (fixed, never themed). Each state also carries its label, never colour alone.
export const SLA_COLOR: Record<SlaStateValue, string> = {
  ON_TRACK: "#0aac23", // good
  AT_RISK: "#fbb315", // warning
  BREACHED: "#dc3c3d", // critical
  MET: "#8a8a8a", // neutral: the deadline was met and the case is closed out
}

export const SLA_LABEL: Record<SlaStateValue, string> = {
  ON_TRACK: "On track",
  AT_RISK: "At risk",
  BREACHED: "Breached",
  MET: "Met",
}

/** A chart card with a visible title and a collapsible table of the same numbers. */
export function ChartCard({
  title,
  description,
  table,
  children,
}: {
  title: string
  description?: string
  table: ReactNode
  children: ReactNode
}) {
  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-semibold">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
          View as table
        </summary>
        <div className="mt-2 overflow-x-auto">{table}</div>
      </details>
    </section>
  )
}

export function DataTable({
  headers,
  rows,
}: {
  headers: string[]
  rows: (string | number)[][]
}) {
  return (
    <table className="min-w-full divide-y divide-border">
      <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
        <tr>
          {headers.map((h) => (
            <th key={h} className="px-2 py-1 font-medium">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {rows.map((row, i) => (
          <tr key={i}>
            {row.map((cell, j) => (
              <td key={j} className="px-2 py-1 tabular-nums">
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

type CountDatum = { label: string; count: number }

/** Vertical columns for one series of counts, labelled at the tip. */
export function CountColumnChart({
  data,
  seriesName,
}: {
  data: CountDatum[]
  seriesName: string
}) {
  return (
    <div className="h-60 w-full" role="img" aria-label={`${seriesName}: ${data.map((d) => `${d.label} ${d.count}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={GRID} strokeWidth={1} />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: GRID }} tick={{ fill: TEXT_SECONDARY, fontSize: 12 }} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} tick={{ fill: TEXT_SECONDARY, fontSize: 12 }} />
          <Tooltip
            cursor={{ fill: "rgba(37,125,224,0.08)" }}
            formatter={(value: number) => [value, seriesName]}
            contentStyle={{ fontSize: 12, color: TEXT_PRIMARY }}
          />
          <Bar dataKey="count" name={seriesName} fill={SERIES_1} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            <LabelList dataKey="count" position="top" fill={TEXT_PRIMARY} fontSize={12} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** Horizontal bars, one per owner, with the number of active cases at the end of each bar. */
export function WorkloadBarChart({
  rows,
}: {
  rows: { name: string; active: number; atRisk: number; breached: number }[]
}) {
  const height = Math.max(160, rows.length * 36 + 32)
  return (
    <div className="w-full" style={{ height }} role="img" aria-label={`Active cases per owner: ${rows.map((r) => `${r.name} ${r.active}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 32, left: 8, bottom: 4 }}>
          <CartesianGrid horizontal={false} stroke={GRID} strokeWidth={1} />
          <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: TEXT_SECONDARY, fontSize: 12 }} />
          <YAxis type="category" dataKey="name" width={110} tickLine={false} axisLine={{ stroke: GRID }} tick={{ fill: TEXT_PRIMARY, fontSize: 12 }} />
          <Tooltip
            cursor={{ fill: "rgba(37,125,224,0.08)" }}
            contentStyle={{ fontSize: 12, color: TEXT_PRIMARY }}
            formatter={(value: number, name: string, item) => {
              const p = item.payload as { atRisk: number; breached: number }
              return name === "active"
                ? [`${value} active · ${p.atRisk} at risk · ${p.breached} breached`, "Workload"]
                : [value, name]
            }}
          />
          <Bar dataKey="active" name="active" fill={SERIES_1} maxBarSize={24} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList dataKey="active" position="right" fill={TEXT_PRIMARY} fontSize={12} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/**
 * One whole split into parts: each SLA state's share of the active cases.
 * Thin bar, surface gaps between parts, and a legend that carries the names and counts.
 */
export function SlaHealthBar({ data }: { data: { state: SlaStateValue; count: number }[] }) {
  const total = data.reduce((n, d) => n + d.count, 0)
  const summary = data.map((d) => `${SLA_LABEL[d.state]} ${d.count}`).join(", ")

  return (
    <div className="space-y-3">
      {total === 0 ? (
        <p className="text-sm text-muted-foreground">No active cases with an SLA.</p>
      ) : (
        <div
          role="img"
          aria-label={`SLA health of active cases: ${summary}`}
          className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted"
        >
          {data
            .filter((d) => d.count > 0)
            .map((d) => (
              <div
                key={d.state}
                title={`${SLA_LABEL[d.state]}: ${d.count} (${Math.round((d.count / total) * 100)}%)`}
                style={{ width: `${(d.count / total) * 100}%`, background: SLA_COLOR[d.state] }}
              />
            ))}
        </div>
      )}
      <ul className="grid grid-cols-2 gap-2 text-sm">
        {data.map((d) => (
          <li key={d.state} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: SLA_COLOR[d.state] }} />
              {SLA_LABEL[d.state]}
            </span>
            <span className="tabular-nums font-medium">{d.count}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
