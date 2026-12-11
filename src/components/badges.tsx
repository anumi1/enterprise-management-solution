import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  type CaseStatusValue,
  type PriorityValue,
} from "@/lib/case-rules"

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

export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—"
  return new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  })
}
