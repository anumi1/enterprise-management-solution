import { z } from "zod"
import { db } from "@/lib/db"
import { ROLES_INPUT, escalationRuleSchema } from "@/lib/notification-rules"
import { protectedProcedure, router } from "@/server/trpc"
import * as admin from "@/server/admin-service"

const actorOf = (ctx: { userId: string; role: "ADMIN" | "SUPERVISOR" | "AGENT" }) => ({
  id: ctx.userId,
  role: ctx.role,
})

export const adminRouter = router({
  users: protectedProcedure.query(({ ctx }) => admin.listUsers(db, actorOf(ctx))),

  createUser: protectedProcedure
    .input(
      z.object({
        email: z.string().trim().email(),
        name: z.string().trim().min(2).max(120),
        password: z.string().min(10, "Password must be at least 10 characters").max(200),
        role: z.enum(ROLES_INPUT),
      }),
    )
    .mutation(({ ctx, input }) => admin.createUser(db, actorOf(ctx), input)),

  setUserRole: protectedProcedure
    .input(z.object({ userId: z.string().uuid(), role: z.enum(ROLES_INPUT) }))
    .mutation(({ ctx, input }) => admin.setUserRole(db, actorOf(ctx), input.userId, input.role)),

  setUserActive: protectedProcedure
    .input(z.object({ userId: z.string().uuid(), active: z.boolean() }))
    .mutation(({ ctx, input }) => admin.setUserActive(db, actorOf(ctx), input.userId, input.active)),

  rules: protectedProcedure.query(({ ctx }) => admin.listRules(db, actorOf(ctx))),

  createRule: protectedProcedure
    .input(escalationRuleSchema)
    .mutation(({ ctx, input }) => admin.createRule(db, actorOf(ctx), input)),

  setRuleActive: protectedProcedure
    .input(z.object({ id: z.string().uuid(), active: z.boolean() }))
    .mutation(({ ctx, input }) => admin.setRuleActive(db, actorOf(ctx), input.id, input.active)),

  slaProfiles: protectedProcedure.query(({ ctx }) => admin.listSlaProfiles(db, actorOf(ctx))),

  updateSlaProfile: protectedProcedure
    .input(
      z.object({
        id: z.string().uuid(),
        responseMinutes: z.number().int().min(1).max(60 * 24 * 365),
        resolutionMinutes: z.number().int().min(1).max(60 * 24 * 365),
      }),
    )
    .mutation(({ ctx, input }) =>
      admin.updateSlaProfile(db, actorOf(ctx), input.id, input.responseMinutes, input.resolutionMinutes),
    ),
})
