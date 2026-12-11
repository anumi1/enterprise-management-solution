import { describe, expect, it } from "vitest"
import { canTransitionKb, canViewArticle, kbArticleSchema, orQueryFromText } from "@/lib/kb-rules"

const valid = {
  title: "Login failures after session store change",
  rootCause: "The session store TTL was shorter than the token refresh interval.",
  resolutionSteps: "1. Raise the TTL to 24h. 2. Clear stale sessions. 3. Confirm logins.",
  tags: ["Login", "session-store"],
}

describe("kb workflow", () => {
  it("moves draft to review to published", () => {
    expect(canTransitionKb("DRAFT", "REVIEW")).toBe(true)
    expect(canTransitionKb("REVIEW", "PUBLISHED")).toBe(true)
  })

  it("lets a reviewer send an article back to draft", () => {
    expect(canTransitionKb("REVIEW", "DRAFT")).toBe(true)
  })

  it("does not allow skipping review or un-publishing", () => {
    expect(canTransitionKb("DRAFT", "PUBLISHED")).toBe(false)
    expect(canTransitionKb("PUBLISHED", "DRAFT")).toBe(false)
  })
})

describe("kbArticleSchema", () => {
  it("accepts a complete article and normalises tags", () => {
    const parsed = kbArticleSchema.parse({ ...valid, tags: ["Login", "login", "session-store"] })
    expect(parsed.tags).toEqual(["login", "session-store"])
  })

  it("requires a root cause and resolution steps", () => {
    expect(kbArticleSchema.safeParse({ ...valid, rootCause: "short" }).success).toBe(false)
    expect(kbArticleSchema.safeParse({ ...valid, resolutionSteps: "tbd" }).success).toBe(false)
  })

  it("rejects tags with spaces or symbols", () => {
    expect(kbArticleSchema.safeParse({ ...valid, tags: ["two words"] }).success).toBe(false)
    expect(kbArticleSchema.safeParse({ ...valid, tags: ["bad$tag"] }).success).toBe(false)
  })

  it("caps the number of tags", () => {
    const tags = Array.from({ length: 11 }, (_, i) => `tag-${i}`)
    expect(kbArticleSchema.safeParse({ ...valid, tags }).success).toBe(false)
  })
})

describe("orQueryFromText", () => {
  it("builds an OR query from meaningful words only", () => {
    expect(orQueryFromText("Login failures for EU users")).toBe("login | failures | users")
  })

  it("strips punctuation and returns empty for stop-word-only input", () => {
    expect(orQueryFromText("a! to?")).toBe("")
    expect(orQueryFromText("Payment-gateway (timeout)")).toBe("payment | gateway | timeout")
  })
})

describe("canViewArticle", () => {
  const agent = { id: "a1", role: "AGENT" as const }
  const supervisor = { id: "s1", role: "SUPERVISOR" as const }

  it("shows published articles to everyone", () => {
    expect(canViewArticle(agent, { status: "PUBLISHED", authorId: "a2" })).toBe(true)
  })

  it("hides drafts from other agents but not from the author or supervisors", () => {
    expect(canViewArticle(agent, { status: "DRAFT", authorId: "a2" })).toBe(false)
    expect(canViewArticle({ id: "a2", role: "AGENT" }, { status: "DRAFT", authorId: "a2" })).toBe(true)
    expect(canViewArticle(supervisor, { status: "REVIEW", authorId: "a2" })).toBe(true)
  })
})
