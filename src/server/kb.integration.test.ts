import { afterAll, beforeAll, describe, expect, it } from "vitest"
import bcrypt from "bcryptjs"
import { db } from "@/lib/db"
import { SNIPPET_START, type KbArticleInput } from "@/lib/kb-rules"
import { createCase } from "@/server/case-service"
import * as kb from "@/server/kb-service"

// Runs against the database in DATABASE_URL. Creates its own rows and removes them afterwards.
const RUN = Date.now().toString(36)
const TOKEN = `kbtoken${RUN}`
const AUTHOR_EMAIL = `kb-author-${RUN}@example.test`
const OTHER_EMAIL = `kb-other-${RUN}@example.test`
const SUP_EMAIL = `kb-sup-${RUN}@example.test`

let authorId = ""
let otherId = ""
let supId = ""
let clientId = ""
const caseIds: string[] = []
const articleIds: string[] = []

const author = () => ({ id: authorId, role: "AGENT" as const })
const other = () => ({ id: otherId, role: "AGENT" as const })
const supervisor = () => ({ id: supId, role: "SUPERVISOR" as const })

const input = (overrides: Partial<KbArticleInput> = {}): KbArticleInput => ({
  title: `Resolution for ${TOKEN} timeouts`,
  rootCause: `The ${TOKEN} gateway dropped idle connections after 30 seconds.`,
  resolutionSteps: "Raise the idle timeout to 120 seconds and restart the gateway pool.",
  tags: ["gateway", "timeouts"],
  ...overrides,
})

beforeAll(async () => {
  const passwordHash = await bcrypt.hash("integration-password", 4)
  const [a, o, s] = await Promise.all([
    db.user.create({ data: { email: AUTHOR_EMAIL, name: "KB Author", passwordHash, role: "AGENT" } }),
    db.user.create({ data: { email: OTHER_EMAIL, name: "KB Other", passwordHash, role: "AGENT" } }),
    db.user.create({ data: { email: SUP_EMAIL, name: "KB Supervisor", passwordHash, role: "SUPERVISOR" } }),
  ])
  authorId = a.id
  otherId = o.id
  supId = s.id
  clientId = (await db.client.create({ data: { name: `KB Client ${RUN}` } })).id
})

afterAll(async () => {
  await db.caseEvent.deleteMany({ where: { caseId: { in: caseIds } } })
  await db.kbArticle.deleteMany({ where: { id: { in: articleIds } } })
  await db.slaTracking.deleteMany({ where: { caseId: { in: caseIds } } })
  await db.case.deleteMany({ where: { id: { in: caseIds } } })
  await db.client.deleteMany({ where: { id: clientId } })
  await db.user.deleteMany({ where: { email: { in: [AUTHOR_EMAIL, OTHER_EMAIL, SUP_EMAIL] } } })
  await db.$disconnect()
})

describe("knowledge base against PostgreSQL", () => {
  it("captures a draft linked to its source case, and hides it from search", async () => {
    const source = await createCase(db, author(), {
      clientId, type: "Support ticket", priority: "HIGH", title: `Gateway ${TOKEN} outage`, description: "", dueAt: "",
    })
    caseIds.push(source.id)

    const draft = await kb.createArticle(db, author(), input({ sourceCaseId: source.id }))
    articleIds.push(draft.id)
    expect(draft.status).toBe("DRAFT")

    const events = await db.caseEvent.findMany({ where: { caseId: source.id, eventType: "kb.article_drafted" } })
    expect(events).toHaveLength(1)

    expect(await kb.searchPublished(db, TOKEN)).toEqual([])
  })

  it("does not show a draft to another agent", async () => {
    const draft = await db.kbArticle.findFirstOrThrow({ where: { authorId, title: { contains: TOKEN } } })
    await expect(kb.getArticle(db, other(), draft.id)).rejects.toMatchObject({ code: "NOT_FOUND" })
    expect((await kb.getArticle(db, author(), draft.id)).id).toBe(draft.id)
  })

  it("enforces the workflow: author submits, nobody publishes their own article", async () => {
    const draft = await db.kbArticle.findFirstOrThrow({ where: { authorId, title: { contains: TOKEN } } })

    await expect(kb.publish(db, supervisor(), draft.id)).rejects.toMatchObject({ code: "BAD_REQUEST" })
    await expect(kb.submitForReview(db, other(), draft.id)).rejects.toMatchObject({ code: "FORBIDDEN" })

    const inReview = await kb.submitForReview(db, author(), draft.id)
    expect(inReview.status).toBe("REVIEW")

    await expect(kb.publish(db, other(), draft.id)).rejects.toMatchObject({ code: "FORBIDDEN" })

    const admin = { id: authorId, role: "ADMIN" as const }
    await expect(kb.publish(db, admin, draft.id)).rejects.toMatchObject({ code: "FORBIDDEN" })
  })

  it("publishes after review, then search and the source case see it", async () => {
    const draft = await db.kbArticle.findFirstOrThrow({ where: { authorId, title: { contains: TOKEN } } })
    const published = await kb.publish(db, supervisor(), draft.id)
    expect(published.status).toBe("PUBLISHED")
    expect(published.publishedAt).toBeInstanceOf(Date)
    expect(published.reviewerId).toBe(supId)

    const hits = await kb.searchPublished(db, TOKEN)
    expect(hits.map((h) => h.id)).toContain(draft.id)
    const hit = hits.find((h) => h.id === draft.id)
    expect(hit?.snippet).toContain(SNIPPET_START)

    const sourceCaseId = draft.sourceCaseId!
    const events = await db.caseEvent.findMany({ where: { caseId: sourceCaseId, eventType: "kb.article_published" } })
    expect(events).toHaveLength(1)
  })

  it("suggests the published article for a new case with a matching title", async () => {
    const similar = await createCase(db, other(), {
      clientId, type: "Other", priority: "LOW", title: `Gateway ${TOKEN} timeouts again`, description: "", dueAt: "",
    })
    caseIds.push(similar.id)

    const suggestions = await kb.suggestForCase(db, similar.id)
    expect(suggestions.length).toBeGreaterThan(0)
    expect(suggestions.some((s) => s.title.includes(TOKEN))).toBe(true)
  })

  it("does not let a published article be edited, and returns a review to draft", async () => {
    const published = await db.kbArticle.findFirstOrThrow({ where: { authorId, title: { contains: TOKEN } } })
    await expect(kb.updateDraft(db, author(), published.id, input())).rejects.toMatchObject({ code: "BAD_REQUEST" })

    const second = await kb.createArticle(db, author(), input({ title: `Second ${TOKEN} note` }))
    articleIds.push(second.id)
    await kb.submitForReview(db, author(), second.id)
    const back = await kb.returnToDraft(db, supervisor(), second.id)
    expect(back.status).toBe("DRAFT")
  })
})
