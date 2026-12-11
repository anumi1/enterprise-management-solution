// Escalation and notification rules. Pure: no Prisma or Node imports.
import { z } from "zod"
import { CASE_TYPES, PRIORITY_LABEL, type PriorityValue, PRIORITIES } from "@/lib/case-rules"

export const TRIGGERS = ["AT_RISK", "BREACHED"] as const
export type TriggerValue = (typeof TRIGGERS)[number]

export const RECIPIENTS = ["OWNER", "SUPERVISORS", "ADMINS"] as const

export const ROLES_INPUT = ["AGENT", "SUPERVISOR", "ADMIN"] as const
export type RecipientValue = (typeof RECIPIENTS)[number]

export const RECIPIENT_LABEL: Record<RecipientValue, string> = {
  OWNER: "Case owner",
  SUPERVISORS: "All supervisors",
  ADMINS: "All admins",
}

export const TRIGGER_LABEL: Record<TriggerValue, string> = {
  AT_RISK: "Becomes at risk (75% of window)",
  BREACHED: "Breaches SLA",
}

const PRIORITY_RANK: Record<PriorityValue, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 }

export const escalationRuleSchema = z.object({
  name: z.string().trim().min(3, "Name must be at least 3 characters").max(120),
  trigger: z.enum(TRIGGERS),
  caseType: z.enum(CASE_TYPES).nullable(),
  minPriority: z.enum(PRIORITIES).nullable(),
  recipient: z.enum(RECIPIENTS),
})
export type EscalationRuleInput = z.infer<typeof escalationRuleSchema>

export type RuleLike = {
  trigger: TriggerValue
  caseType: string | null
  minPriority: PriorityValue | null
  active: boolean
}

export type CaseFacts = {
  type: string
  priority: PriorityValue
}

/** True when an active rule should fire for this trigger on this case. */
export function ruleApplies(rule: RuleLike, trigger: TriggerValue, facts: CaseFacts): boolean {
  if (!rule.active) return false
  if (rule.trigger !== trigger) return false
  if (rule.caseType !== null && rule.caseType !== facts.type) return false
  if (rule.minPriority !== null && PRIORITY_RANK[facts.priority] < PRIORITY_RANK[rule.minPriority]) {
    return false
  }
  return true
}

/** Notification kind: one per trigger, so a user gets at most one of each per case. */
export function kindFor(trigger: TriggerValue): string {
  return trigger === "AT_RISK" ? "sla.at_risk" : "sla.breached"
}

export function notificationText(
  trigger: TriggerValue,
  caseNumber: number,
  title: string,
): { title: string; body: string } {
  if (trigger === "AT_RISK") {
    return {
      title: `Case #${caseNumber} is at risk`,
      body: `"${title}" has used 75% of its SLA window. Check it before the deadline.`,
    }
  }
  return {
    title: `Case #${caseNumber} breached its SLA`,
    body: `"${title}" has passed an SLA deadline. Escalation level 2.`,
  }
}

export function describeRule(rule: {
  trigger: TriggerValue
  caseType: string | null
  minPriority: PriorityValue | null
  recipient: RecipientValue
}): string {
  const scope = rule.caseType ?? "any case type"
  const priority = rule.minPriority ? `${PRIORITY_LABEL[rule.minPriority]} priority or higher` : "any priority"
  return `${TRIGGER_LABEL[rule.trigger]} · ${scope} · ${priority} → ${RECIPIENT_LABEL[rule.recipient]}`
}
