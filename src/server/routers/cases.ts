import { z } from "zod"
import { db } from "@/lib/db"
import { CASE_STATUSES, createCaseSchema } from "@/lib/case-rules"
import { protectedProcedure, router } from "@/server/trpc"
import * as cases from "@/server/case-service"

export const casesRouter = router({
  clients: protectedProcedure.query(() =>
    db.client.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ),

  list: protectedProcedure
    .input(z.object({ status: z.enum(CASE_STATUSES).optional() }).optional())
    .query(({ input }) => cases.listCases(db, input?.status)),

  byId: protectedProcedure
    .input(z.object({ id: z.string().uuid() }))
    .query(({ input }) => cases.getCase(db, input.id)),

  create: protectedProcedure
    .input(createCaseSchema)
    .mutation(({ ctx, input }) =>
      cases.createCase(db, { id: ctx.userId, role: ctx.role }, input),
    ),

  claim: protectedProcedure
    .input(z.object({ caseId: z.string().uuid() }))
    .mutation(({ ctx, input }) => cases.claimCase(db, { id: ctx.userId, role: ctx.role }, input.caseId)),

  changeStatus: protectedProcedure
    .input(
      z.object({
        caseId: z.string().uuid(),
        status: z.enum(CASE_STATUSES),
        note: z.string().trim().max(2000).optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      cases.changeStatus(
        db,
        { id: ctx.userId, role: ctx.role },
        input.caseId,
        input.status,
        input.note,
      ),
    ),

  addNote: protectedProcedure
    .input(
      z.object({
        caseId: z.string().uuid(),
        body: z.string().trim().min(1, "Note cannot be empty").max(5000),
      }),
    )
    .mutation(({ ctx, input }) =>
      cases.addNote(db, { id: ctx.userId, role: ctx.role }, input.caseId, input.body),
    ),
})
