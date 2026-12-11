import { router } from "@/server/trpc"
import { adminRouter } from "@/server/routers/admin"
import { casesRouter } from "@/server/routers/cases"
import { dashboardRouter } from "@/server/routers/dashboard"
import { kbRouter } from "@/server/routers/kb"
import { notificationsRouter } from "@/server/routers/notifications"

export const appRouter = router({
  admin: adminRouter,
  cases: casesRouter,
  dashboard: dashboardRouter,
  kb: kbRouter,
  notifications: notificationsRouter,
})

export type AppRouter = typeof appRouter
