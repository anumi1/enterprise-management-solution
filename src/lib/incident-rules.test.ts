import { describe, expect, it } from "vitest"
import { IncidentTracker, ROUTE_FOR, formatIncidentMessage } from "@/lib/incident-rules"

describe("incident routing", () => {
  it("routes P1 and P2 to Slack and P3 only to tickets (no Slack)", () => {
    expect(ROUTE_FOR.P1.slack).toBe(true)
    expect(ROUTE_FOR.P2.slack).toBe(true)
    expect(ROUTE_FOR.P3.slack).toBe(false)
  })

  it("mentions the channel only for P1", () => {
    expect(ROUTE_FOR.P1.mentionChannel).toBe(true)
    expect(ROUTE_FOR.P2.mentionChannel).toBe(false)
  })
})

describe("IncidentTracker", () => {
  it("reports an incident once while it stays open", () => {
    const t = new IncidentTracker()
    const first = t.observe("sla-check", { severity: "P1", summary: "down" })
    expect(first).toEqual({ kind: "opened", key: "sla-check", severity: "P1", summary: "down" })
    expect(t.observe("sla-check", { severity: "P1", summary: "still down" })).toBeNull()
    expect(t.observe("sla-check", { severity: "P1", summary: "still down" })).toBeNull()
  })

  it("reports a resolution with the severity it was opened at", () => {
    const t = new IncidentTracker()
    t.observe("email", { severity: "P2", summary: "backlog" })
    expect(t.observe("email", null)).toEqual({
      kind: "resolved",
      key: "email",
      severity: "P2",
      summary: "backlog",
    })
  })

  it("does not report a resolution for an incident that was never open", () => {
    const t = new IncidentTracker()
    expect(t.observe("email", null)).toBeNull()
  })

  it("reports an escalation when severity goes up, and a later reopen after resolution", () => {
    const t = new IncidentTracker()
    t.observe("x", { severity: "P2", summary: "slow" })
    expect(t.observe("x", { severity: "P1", summary: "down" })).toEqual({
      kind: "escalated",
      key: "x",
      severity: "P1",
      previous: "P2",
      summary: "down",
    })
    t.observe("x", null)
    expect(t.observe("x", { severity: "P2", summary: "slow again" })?.kind).toBe("opened")
  })

  it("does not report a downgrade while open", () => {
    const t = new IncidentTracker()
    t.observe("x", { severity: "P1", summary: "down" })
    expect(t.observe("x", { severity: "P2", summary: "partly up" })).toBeNull()
    // The resolution still uses the original severity.
    expect(t.observe("x", null)).toMatchObject({ kind: "resolved", severity: "P1" })
  })

  it("tracks keys independently", () => {
    const t = new IncidentTracker()
    t.observe("a", { severity: "P2", summary: "a" })
    expect(t.observe("b", { severity: "P2", summary: "b" })?.kind).toBe("opened")
  })
})

describe("formatIncidentMessage", () => {
  it("prefixes P1 messages with a channel mention", () => {
    const text = formatIncidentMessage({ kind: "opened", key: "k", severity: "P1", summary: "SLA check failed" })
    expect(text.startsWith("<!channel> ")).toBe(true)
    expect(text).toContain("[P1] opened: SLA check failed")
  })

  it("does not mention the channel for P2", () => {
    const text = formatIncidentMessage({ kind: "opened", key: "k", severity: "P2", summary: "backlog" })
    expect(text).not.toContain("<!channel>")
    expect(text).toContain("[P2] opened: backlog")
  })

  it("describes escalation and resolution", () => {
    expect(
      formatIncidentMessage({ kind: "escalated", key: "k", severity: "P1", previous: "P2", summary: "down" }),
    ).toContain("[P1] escalated from P2: down")
    expect(formatIncidentMessage({ kind: "resolved", key: "k", severity: "P1", summary: "down" })).toContain(
      "[P1] resolved: down",
    )
  })
})
