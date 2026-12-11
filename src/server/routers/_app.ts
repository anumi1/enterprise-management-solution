import { router } from "@/server/trpc"
import { casesRouter } from "@/server/routers/cases"
import { dashboardRouter } from "@/server/routers/dashboard"
import { kbRouter } from "@/server/routers/kb"

export const appRouter = router({
  cases: casesRouter,
  dashboard: dashboardRouter,
  kb: kbRouter,
})

export type AppRouter = typeof appRouter
