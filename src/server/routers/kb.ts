import { z } from "zod"
import { db } from "@/lib/db"
import { KB_STATUSES, kbArticleSchema } from "@/lib/kb-rules"
import { protectedProcedure, router } from "@/server/trpc"
import * as kb from "@/server/kb-service"

const actorOf = (ctx: { userId: string; role: "ADMIN" | "SUPERVISOR" | "AGENT" }) => ({
  id: ctx.userId,
  role: ctx.role,
})

const idInput = z.object({ id: z.string().uuid() })

export const kbRouter = router({
  list: protectedProcedure
    .input(z.object({ status: z.enum(KB_STATUSES).optional() }).optional())
    .query(({ ctx, input }) => kb.listArticles(db, actorOf(ctx), input?.status)),

  byId: protectedProcedure
    .input(idInput)
    .query(({ ctx, input }) => kb.getArticle(db, actorOf(ctx), input.id)),

  create: protectedProcedure
    .input(kbArticleSchema)
    .mutation(({ ctx, input }) => kb.createArticle(db, actorOf(ctx), input)),

  update: protectedProcedure
    .input(idInput.extend({ article: kbArticleSchema }))
    .mutation(({ ctx, input }) => kb.updateDraft(db, actorOf(ctx), input.id, input.article)),

  submit: protectedProcedure
    .input(idInput)
    .mutation(({ ctx, input }) => kb.submitForReview(db, actorOf(ctx), input.id)),

  publish: protectedProcedure
    .input(idInput)
    .mutation(({ ctx, input }) => kb.publish(db, actorOf(ctx), input.id)),

  returnToDraft: protectedProcedure
    .input(idInput)
    .mutation(({ ctx, input }) => kb.returnToDraft(db, actorOf(ctx), input.id)),

  search: protectedProcedure
    .input(z.object({ query: z.string().trim().max(200) }))
    .query(({ input }) => kb.searchPublished(db, input.query)),

  suggestForCase: protectedProcedure
    .input(z.object({ caseId: z.string().uuid() }))
    .query(({ input }) => kb.suggestForCase(db, input.caseId)),
})
