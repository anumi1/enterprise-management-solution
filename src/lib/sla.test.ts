import { describe, expect, it } from "vitest"
import { deriveSlaState, formatCountdown, type SlaInput } from "@/lib/sla"

const MIN = 60_000
const created = new Date("2027-01-01T09:00:00Z")

// 2-hour response window, 8-hour resolution window.
function base(overrides: Partial<SlaInput> = {}): SlaInput {
  return {
    now: created,
    createdAt: created,
    responseDue: new Date(created.getTime() + 120 * MIN),
    resolutionDue: new Date(created.getTime() + 480 * MIN),
    firstResponseAt: null,
    resolvedAt: null,
    ...overrides,
  }
}

const at = (minutes: number) => new Date(created.getTime() + minutes * MIN)

describe("deriveSlaState", () => {
  it("is ON_TRACK early in the window", () => {
    expect(deriveSlaState(base({ now: at(30) }))).toBe("ON_TRACK")
  })

  it("is AT_RISK once 75% of the resolution window has passed and a response is in", () => {
    const state = deriveSlaState(base({ now: at(360), firstResponseAt: at(10) }))
    expect(state).toBe("AT_RISK")
  })

  it("is AT_RISK while still waiting for a response near the response deadline", () => {
    // 90 of 120 response minutes elapsed (75%), resolution still early.
    expect(deriveSlaState(base({ now: at(90) }))).toBe("AT_RISK")
  })

  it("is BREACHED when no response arrives by the response deadline", () => {
    expect(deriveSlaState(base({ now: at(121) }))).toBe("BREACHED")
  })

  it("is BREACHED when the resolution deadline passes while open", () => {
    expect(deriveSlaState(base({ now: at(481), firstResponseAt: at(5) }))).toBe("BREACHED")
  })

  it("is BREACHED when the first response came after the response deadline", () => {
    expect(deriveSlaState(base({ now: at(200), firstResponseAt: at(150) }))).toBe("BREACHED")
  })

  it("is MET when resolved within both windows", () => {
    const state = deriveSlaState(
      base({ now: at(200), firstResponseAt: at(10), resolvedAt: at(200) }),
    )
    expect(state).toBe("MET")
  })

  it("is BREACHED when resolved after the resolution deadline", () => {
    const state = deriveSlaState(
      base({ now: at(500), firstResponseAt: at(10), resolvedAt: at(500) }),
    )
    expect(state).toBe("BREACHED")
  })

  it("counts a resolution with no recorded response as responded, if it came before the response deadline", () => {
    const state = deriveSlaState(base({ now: at(60), resolvedAt: at(60) }))
    expect(state).toBe("MET")

    const late = deriveSlaState(base({ now: at(130), resolvedAt: at(130) }))
    expect(late).toBe("BREACHED")
  })
})

describe("formatCountdown", () => {
  it("formats time remaining", () => {
    expect(formatCountdown(3 * 60 * MIN + 20 * MIN)).toBe("3h 20m left")
  })

  it("includes days for long windows", () => {
    expect(formatCountdown(2 * 24 * 60 * MIN + 5 * MIN)).toBe("2d 0h 5m left")
  })

  it("reports overdue time", () => {
    expect(formatCountdown(-(2 * 60 + 5) * MIN)).toBe("Overdue by 2h 5m")
  })
})
