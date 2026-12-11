import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  type CaseStatusValue,
  type PriorityValue,
} from "@/lib/case-rules"
import type { SlaStateValue } from "@/lib/sla"

const STATUS_STYLE: Record<CaseStatusValue, string> = {
  OPEN: "bg-blue-50 text-blue-700 ring-blue-200",
  IN_PROGRESS: "bg-amber-50 text-amber-700 ring-amber-200",
  RESOLVED: "bg-green-50 text-green-700 ring-green-200",
  CLOSED: "bg-gray-100 text-gray-600 ring-gray-200",
}

const PRIORITY_STYLE: Record<PriorityValue, string> = {
  LOW: "text-gray-600",
  MEDIUM: "text-blue-700",
  HIGH: "text-orange-700",
  CRITICAL: "text-red-700 font-semibold",
}

export function StatusBadge({ status }: { status: CaseStatusValue }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLE[status]}`}
    >
      {STATUS_LABEL[status]}
    </span>
  )
}

export function PriorityBadge({ priority }: { priority: PriorityValue }) {
  return <span className={`text-sm ${PRIORITY_STYLE[priority]}`}>{PRIORITY_LABEL[priority]}</span>
}

const SLA_LABEL: Record<SlaStateValue, string> = {
  ON_TRACK: "On track",
  AT_RISK: "At risk",
  BREACHED: "Breached",
  MET: "Met",
}

const SLA_STYLE: Record<SlaStateValue, string> = {
  ON_TRACK: "bg-green-50 text-green-700 ring-green-200",
  AT_RISK: "bg-amber-50 text-amber-700 ring-amber-200",
  BREACHED: "bg-red-50 text-red-700 ring-red-200",
  MET: "bg-gray-100 text-gray-600 ring-gray-200",
}

export function SlaBadge({ status }: { status: SlaStateValue }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${SLA_STYLE[status]}`}
    >
      {SLA_LABEL[status]}
    </span>
  )
}

export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—"
  return new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  })
}
