import { describe, expect, it } from "vitest"
import { CASE_STATUSES, canTransition, createCaseSchema } from "@/lib/case-rules"

const validInput = {
  clientId: "00000000-0000-0000-0000-000000000001",
  type: "Investigation" as const,
  priority: "HIGH" as const,
  title: "Suspicious payments",
  description: "",
  dueAt: "",
}

describe("canTransition", () => {
  it("allows the documented moves", () => {
    expect(canTransition("OPEN", "IN_PROGRESS")).toBe(true)
    expect(canTransition("IN_PROGRESS", "RESOLVED")).toBe(true)
    expect(canTransition("RESOLVED", "IN_PROGRESS")).toBe(true)
    expect(canTransition("RESOLVED", "CLOSED")).toBe(true)
  })

  it("blocks skipping steps", () => {
    expect(canTransition("OPEN", "RESOLVED")).toBe(false)
  })

  it("treats CLOSED as terminal", () => {
    for (const to of CASE_STATUSES) {
      expect(canTransition("CLOSED", to)).toBe(false)
    }
  })
})

describe("createCaseSchema", () => {
  it("accepts a valid case", () => {
    expect(createCaseSchema.safeParse(validInput).success).toBe(true)
  })

  it("trims the title and rejects titles shorter than 3 characters", () => {
    expect(createCaseSchema.safeParse({ ...validInput, title: "  ab  " }).success).toBe(false)
    const ok = createCaseSchema.parse({ ...validInput, title: "  abc  " })
    expect(ok.title).toBe("abc")
  })

  it("requires a client", () => {
    expect(createCaseSchema.safeParse({ ...validInput, clientId: "" }).success).toBe(false)
  })

  it("rejects unknown priorities", () => {
    expect(createCaseSchema.safeParse({ ...validInput, priority: "URGENT" }).success).toBe(false)
  })
})
