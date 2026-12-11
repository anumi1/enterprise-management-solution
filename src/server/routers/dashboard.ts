import { db } from "@/lib/db"
import { protectedProcedure, router } from "@/server/trpc"
import { getDashboardSummary } from "@/server/dashboard"

export const dashboardRouter = router({
  summary: protectedProcedure.query(() => getDashboardSummary(db, new Date())),
})
