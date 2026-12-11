// Pure case rules shared by the server (tRPC) and the browser (forms, buttons).
// Keep this file free of Prisma/Node imports so it can be bundled for the client.
import { z } from "zod"

export const CASE_STATUSES = ["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"] as const
export type CaseStatusValue = (typeof CASE_STATUSES)[number]

export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const
export type PriorityValue = (typeof PRIORITIES)[number]

export const CASE_TYPES = [
  "Investigation",
  "Support ticket",
  "Compliance review",
  "Client request",
  "Other",
] as const

export const STATUS_LABEL: Record<CaseStatusValue, string> = {
  OPEN: "Open",
  IN_PROGRESS: "In progress",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
}

export const PRIORITY_LABEL: Record<PriorityValue, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  CRITICAL: "Critical",
}

/** Which status moves are allowed. CLOSED is terminal. */
export const CASE_TRANSITIONS: Record<CaseStatusValue, readonly CaseStatusValue[]> = {
  OPEN: ["IN_PROGRESS", "CLOSED"],
  IN_PROGRESS: ["OPEN", "RESOLVED"],
  RESOLVED: ["IN_PROGRESS", "CLOSED"],
  CLOSED: [],
}

export function canTransition(from: CaseStatusValue, to: CaseStatusValue): boolean {
  return CASE_TRANSITIONS[from].includes(to)
}

export function nextStatuses(from: CaseStatusValue): readonly CaseStatusValue[] {
  return CASE_TRANSITIONS[from]
}

export const createCaseSchema = z.object({
  clientId: z.string().uuid("Choose a client"),
  type: z.enum(CASE_TYPES),
  priority: z.enum(PRIORITIES),
  title: z
    .string()
    .trim()
    .min(3, "Title must be at least 3 characters")
    .max(200, "Title must be 200 characters or fewer"),
  description: z.string().trim().max(5000, "Description must be 5000 characters or fewer"),
  // Value from <input type="datetime-local">; empty string means "no due date".
  dueAt: z.string(),
})

export type CreateCaseInput = z.infer<typeof createCaseSchema>
