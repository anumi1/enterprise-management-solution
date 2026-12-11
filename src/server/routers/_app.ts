import { router } from "@/server/trpc"
import { casesRouter } from "@/server/routers/cases"
import { dashboardRouter } from "@/server/routers/dashboard"

export const appRouter = router({
  cases: casesRouter,
  dashboard: dashboardRouter,
})

export type AppRouter = typeof appRouter
