import { TRPCError } from "@trpc/server"
import { Prisma, type PrismaClient, type Role } from "@prisma/client"
import {
  canTransitionKb,
  canViewArticle,
  orQueryFromText,
  SNIPPET_START,
  SNIPPET_STOP,
  type ArticleViewer,
  type KbArticleInput,
  type KbStatusValue,
} from "@/lib/kb-rules"

type Db = PrismaClient
type Tx = Prisma.TransactionClient

export type Actor = { id: string; role: Role }

const viewerOf = (actor: Actor): ArticleViewer => ({
  id: actor.id,
  role: actor.role,
})

function isSupervisor(actor: Actor): boolean {
  return actor.role === "SUPERVISOR" || actor.role === "ADMIN"
}

/**
 * Keep the full-text search vector in step with the text. Weights: title and tags
 * highest, then root cause, then resolution steps.
 */
async function refreshSearchVector(tx: Tx, id: string, input: KbArticleInput | { title: string; rootCause: string; resolutionSteps: string; tags: string[] }) {
  await tx.$executeRaw`
    UPDATE kb_articles
    SET search_vector =
        setweight(to_tsvector('english', ${input.title}), 'A') ||
        setweight(to_tsvector('english', ${input.tags.join(" ")}), 'A') ||
        setweight(to_tsvector('english', ${input.rootCause}), 'B') ||
        setweight(to_tsvector('english', ${input.resolutionSteps}), 'C')
    WHERE id = ${id}`
}

async function loadArticle(db: Db | Tx, id: string) {
  const article = await db.kbArticle.findUnique({
    where: { id },
    include: { author: { select: { id: true, name: true } } },
  })
  if (!article) throw new TRPCError({ code: "NOT_FOUND", message: "Article not found" })
  return article
}

export async function createArticle(db: Db, actor: Actor, input: KbArticleInput) {
  if (input.sourceCaseId) {
    const source = await db.case.findUnique({ where: { id: input.sourceCaseId }, select: { id: true } })
    if (!source) throw new TRPCError({ code: "NOT_FOUND", message: "Source case not found" })
  }

  return db.$transaction(async (tx) => {
    const article = await tx.kbArticle.create({
      data: {
        sourceCaseId: input.sourceCaseId ?? null,
        title: input.title,
        rootCause: input.rootCause,
        resolutionSteps: input.resolutionSteps,
        tags: input.tags,
        authorId: actor.id,
        status: "DRAFT",
      },
    })
    await refreshSearchVector(tx, article.id, input)

    if (input.sourceCaseId) {
      await tx.caseEvent.create({
        data: {
          caseId: input.sourceCaseId,
          actorId: actor.id,
          eventType: "kb.article_drafted",
          payload: { articleId: article.id, title: input.title },
        },
      })
    }
    return article
  })
}

export async function updateDraft(db: Db, actor: Actor, id: string, input: KbArticleInput) {
  return db.$transaction(async (tx) => {
    const current = await loadArticle(tx, id)
    if (current.authorId !== actor.id) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Only the author can edit this article" })
    }
    if (current.status !== "DRAFT") {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Only drafts can be edited" })
    }

    const updated = await tx.kbArticle.update({
      where: { id },
      data: {
        title: input.title,
        rootCause: input.rootCause,
        resolutionSteps: input.resolutionSteps,
        tags: input.tags,
      },
    })
    await refreshSearchVector(tx, id, input)
    return updated
  })
}

async function moveStatus(
  db: Db | Tx,
  id: string,
  from: KbStatusValue,
  to: KbStatusValue,
  data: Prisma.KbArticleUncheckedUpdateManyInput,
) {
  if (!canTransitionKb(from, to)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: `An article cannot move from ${from} to ${to}` })
  }
  const result = await db.kbArticle.updateMany({ where: { id, status: from }, data: { ...data, status: to } })
  if (result.count === 0) {
    throw new TRPCError({ code: "CONFLICT", message: "The article changed while you were working. Reload and try again." })
  }
  return loadArticle(db, id)
}

export async function submitForReview(db: Db, actor: Actor, id: string) {
  const current = await loadArticle(db, id)
  if (current.authorId !== actor.id) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Only the author can submit this article" })
  }
  return moveStatus(db, id, current.status, "REVIEW", {})
}

/** Publishing needs a supervisor or admin, and never by the article's own author. */
export async function publish(db: Db, actor: Actor, id: string) {
  if (!isSupervisor(actor)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Only a supervisor or admin can publish" })
  }
  const current = await loadArticle(db, id)
  if (current.authorId === actor.id) {
    throw new TRPCError({ code: "FORBIDDEN", message: "You cannot publish your own article" })
  }

  return db.$transaction(async (tx) => {
    const published = await moveStatus(tx, id, current.status, "PUBLISHED", {
      reviewerId: actor.id,
      publishedAt: new Date(),
    })
    if (current.sourceCaseId) {
      await tx.caseEvent.create({
        data: {
          caseId: current.sourceCaseId,
          actorId: actor.id,
          eventType: "kb.article_published",
          payload: { articleId: id, title: current.title },
        },
      })
    }
    return published
  })
}

export async function returnToDraft(db: Db, actor: Actor, id: string) {
  if (!isSupervisor(actor)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Only a supervisor or admin can return an article" })
  }
  const current = await loadArticle(db, id)
  return moveStatus(db, id, current.status, "DRAFT", { reviewerId: actor.id })
}

export async function getArticle(db: Db, actor: Actor, id: string) {
  const article = await loadArticle(db, id)
  // Hide drafts from people who may not see them, as if they did not exist.
  if (!canViewArticle(viewerOf(actor), article)) {
    throw new TRPCError({ code: "NOT_FOUND", message: "Article not found" })
  }
  return article
}

export async function listArticles(db: Db, actor: Actor, status?: KbStatusValue) {
  const statusFilter = status ? { status } : {}
  const visibility = isSupervisor(actor)
    ? {}
    : { OR: [{ status: "PUBLISHED" as const }, { authorId: actor.id }] }

  return db.kbArticle.findMany({
    where: { AND: [statusFilter, visibility] },
    orderBy: [{ publishedAt: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }],
    take: 200,
    include: { author: { select: { id: true, name: true } } },
  })
}

export type SearchHit = {
  id: string
  title: string
  rank: number
  snippet: string
}

async function searchWith(db: Db, tsquery: Prisma.Sql, limit: number): Promise<SearchHit[]> {
  return db.$queryRaw<SearchHit[]>`
    SELECT
      a.id::text AS id,
      a.title,
      ts_rank(a.search_vector, q.query) AS rank,
      ts_headline(
        'english',
        a.root_cause,
        q.query,
        ${`StartSel=${SNIPPET_START}, StopSel=${SNIPPET_STOP}, MaxWords=35, MinWords=12`}
      ) AS snippet
    FROM kb_articles a, (SELECT ${tsquery} AS query) q
    WHERE a.status = 'PUBLISHED'
      AND a.search_vector @@ q.query
    ORDER BY rank DESC
    LIMIT ${limit}`
}

/** Ranked search over published articles. Plain words are ANDed, as in a web search box. */
export async function searchPublished(db: Db, text: string, limit = 20): Promise<SearchHit[]> {
  const trimmed = text.trim()
  if (!trimmed) return []
  return searchWith(db, Prisma.sql`websearch_to_tsquery('english', ${trimmed})`, limit)
}

/** "Similar cases" for a case: published articles matching its title and type (any word). */
export async function suggestForCase(db: Db, caseId: string, limit = 5): Promise<SearchHit[]> {
  const found = await db.case.findUnique({ where: { id: caseId }, select: { title: true, type: true } })
  if (!found) throw new TRPCError({ code: "NOT_FOUND", message: "Case not found" })

  const orQuery = orQueryFromText(`${found.title} ${found.type}`)
  if (!orQuery) return []
  return searchWith(db, Prisma.sql`to_tsquery('english', ${orQuery})`, limit)
}
