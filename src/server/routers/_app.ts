import { router } from "@/server/trpc"
import { casesRouter } from "@/server/routers/cases"

export const appRouter = router({
  cases: casesRouter,
})

export type AppRouter = typeof appRouter
