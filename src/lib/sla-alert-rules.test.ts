import { describe, expect, it } from "vitest"
import { breachSeverity, formatBreachMessage, missedDeadline } from "@/lib/sla-alert-rules"

const DUE = new Date("2026-12-10T10:00:00.000Z")

describe("breachSeverity", () => {
  it("is P1 for CRITICAL priority and P2 for everything else", () => {
    expect(breachSeverity("CRITICAL")).toBe("P1")
    expect(breachSeverity("HIGH")).toBe("P2")
    expect(breachSeverity("MEDIUM")).toBe("P2")
    expect(breachSeverity("LOW")).toBe("P2")
  })
})

describe("missedDeadline", () => {
  const responseDue = new Date("2026-12-10T08:00:00.000Z")
  const resolutionDue = DUE

  it("reports the response deadline when no response has been made", () => {
    expect(missedDeadline(null, responseDue, resolutionDue)).toEqual({ missed: "response", dueAt: responseDue })
  })

  it("reports the resolution deadline once a response exists", () => {
    expect(missedDeadline(new Date(), responseDue, resolutionDue)).toEqual({
      missed: "resolution",
      dueAt: resolutionDue,
    })
  })
})

describe("formatBreachMessage", () => {
  it("names the case, client, type, priority and missed deadline", () => {
    const text = formatBreachMessage({
      caseNumber: 112,
      clientName: "Acme Corp",
      type: "Investigation",
      priority: "HIGH",
      missed: "resolution",
      dueAt: DUE,
    })
    expect(text).toContain("[P2] SLA breached: case #112 (Acme Corp, Investigation, priority High)")
    expect(text).toContain("resolution overdue, due 2026-12-10T10:00:00.000Z")
    expect(text.startsWith("<!channel>")).toBe(false)
  })

  it("mentions the channel for a CRITICAL breach", () => {
    const text = formatBreachMessage({
      caseNumber: 7,
      clientName: "Globex Ltd",
      type: "Compliance review",
      priority: "CRITICAL",
      missed: "response",
      dueAt: DUE,
    })
    expect(text.startsWith("<!channel> ")).toBe(true)
    expect(text).toContain("[P1]")
    expect(text).toContain("first response overdue")
  })
})
