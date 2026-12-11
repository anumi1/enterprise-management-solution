// Knowledge base rules shared by the server and the browser. No Prisma or Node imports.
import { z } from "zod"

export const KB_STATUSES = ["DRAFT", "REVIEW", "PUBLISHED"] as const
export type KbStatusValue = (typeof KB_STATUSES)[number]

export const KB_STATUS_LABEL: Record<KbStatusValue, string> = {
  DRAFT: "Draft",
  REVIEW: "In review",
  PUBLISHED: "Published",
}

/** Governance: draft -> review -> published. A reviewer can send an article back to draft. */
export const KB_TRANSITIONS: Record<KbStatusValue, readonly KbStatusValue[]> = {
  DRAFT: ["REVIEW"],
  REVIEW: ["PUBLISHED", "DRAFT"],
  PUBLISHED: [],
}

export function canTransitionKb(from: KbStatusValue, to: KbStatusValue): boolean {
  return KB_TRANSITIONS[from].includes(to)
}

/** Markers around matched words in search snippets. The UI splits on these, so text is never injected as HTML. */
export const SNIPPET_START = "«"
export const SNIPPET_STOP = "»"

export const KB_MAX_TAGS = 10
export const KB_MAX_TAG_LENGTH = 30

export const kbArticleSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(200),
  rootCause: z.string().trim().min(10, "Describe the root cause in at least 10 characters").max(5000),
  resolutionSteps: z
    .string()
    .trim()
    .min(10, "Describe the resolution steps in at least 10 characters")
    .max(10000),
  tags: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .min(1)
        .max(KB_MAX_TAG_LENGTH)
        .regex(/^[a-z0-9][a-z0-9-]*$/, "Tags use lowercase letters, numbers and hyphens"),
    )
    .max(KB_MAX_TAGS, `Use at most ${KB_MAX_TAGS} tags`)
    .transform((tags) => [...new Set(tags)]),
  sourceCaseId: z.string().uuid().optional(),
})

export type KbArticleInput = z.infer<typeof kbArticleSchema>

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "are", "was", "were", "not",
  "has", "have", "into", "after", "before", "over", "under", "again", "its", "our", "your",
])

/** Words from free text, safe to join into a `to_tsquery` OR-query. Drops short words and common stop words. */
export function orQueryFromText(text: string, maxTerms = 12): string {
  const terms = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w))
  return [...new Set(terms)].slice(0, maxTerms).join(" | ")
}

export type ArticleViewer = { id: string; role: "ADMIN" | "SUPERVISOR" | "AGENT" }
export type ArticleForView = { status: KbStatusValue; authorId: string }

/** Published articles are visible to everyone; drafts and reviews only to their author and supervisors. */
export function canViewArticle(viewer: ArticleViewer, article: ArticleForView): boolean {
  if (article.status === "PUBLISHED") return true
  if (viewer.role === "ADMIN" || viewer.role === "SUPERVISOR") return true
  return viewer.id === article.authorId
}
