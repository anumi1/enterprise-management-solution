import { describe, expect, it } from "vitest"
import { describeRule, kindFor, notificationText, ruleApplies, escalationRuleSchema } from "@/lib/notification-rules"

const base = {
  trigger: "AT_RISK" as const,
  caseType: null,
  minPriority: null,
  active: true,
}
const facts = { type: "Support ticket", priority: "HIGH" as const }

describe("ruleApplies", () => {
  it("fires for a matching trigger on any case when unscoped", () => {
    expect(ruleApplies(base, "AT_RISK", facts)).toBe(true)
  })

  it("ignores other triggers", () => {
    expect(ruleApplies(base, "BREACHED", facts)).toBe(false)
  })

  it("ignores inactive rules", () => {
    expect(ruleApplies({ ...base, active: false }, "AT_RISK", facts)).toBe(false)
  })

  it("respects the case type scope", () => {
    expect(ruleApplies({ ...base, caseType: "Support ticket" }, "AT_RISK", facts)).toBe(true)
    expect(ruleApplies({ ...base, caseType: "Investigation" }, "AT_RISK", facts)).toBe(false)
  })

  it("treats minimum priority as a floor, not an exact match", () => {
    expect(ruleApplies({ ...base, minPriority: "HIGH" }, "AT_RISK", facts)).toBe(true)
    expect(ruleApplies({ ...base, minPriority: "CRITICAL" }, "AT_RISK", facts)).toBe(false)
    expect(ruleApplies({ ...base, minPriority: "LOW" }, "AT_RISK", { ...facts, priority: "LOW" })).toBe(true)
  })
})

describe("kindFor and notificationText", () => {
  it("gives each trigger its own kind", () => {
    expect(kindFor("AT_RISK")).toBe("sla.at_risk")
    expect(kindFor("BREACHED")).toBe("sla.breached")
  })

  it("names the case in the notification title", () => {
    expect(notificationText("BREACHED", 42, "Login outage").title).toBe("Case #42 breached its SLA")
  })
})

describe("describeRule", () => {
  it("reads as a sentence for the rule list", () => {
    expect(
      describeRule({ trigger: "AT_RISK", caseType: null, minPriority: "HIGH", recipient: "OWNER" }),
    ).toBe("Becomes at risk (75% of window) · any case type · High priority or higher → Case owner")
  })
})

describe("escalationRuleSchema", () => {
  it("requires a name and a recipient", () => {
    expect(
      escalationRuleSchema.safeParse({ name: "x", trigger: "AT_RISK", caseType: null, minPriority: null, recipient: "OWNER" }).success,
    ).toBe(false)
    expect(
      escalationRuleSchema.safeParse({ name: "Warn owners", trigger: "AT_RISK", caseType: null, minPriority: null, recipient: "NOBODY" }).success,
    ).toBe(false)
  })
})
