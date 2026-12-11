import { z } from "zod"
import { db } from "@/lib/db"
import { protectedProcedure, router } from "@/server/trpc"
import * as notifications from "@/server/notifications"

export const notificationsRouter = router({
  list: protectedProcedure.query(({ ctx }) => notifications.listForUser(db, ctx.userId)),

  unreadCount: protectedProcedure.query(({ ctx }) => notifications.unreadCount(db, ctx.userId)),

  markRead: protectedProcedure
    .input(z.object({ id: z.string().uuid() }))
    .mutation(({ ctx, input }) => notifications.markRead(db, ctx.userId, input.id)),

  markAllRead: protectedProcedure.mutation(({ ctx }) => notifications.markAllRead(db, ctx.userId)),
})
