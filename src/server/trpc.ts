import { initTRPC, TRPCError } from "@trpc/server"
import superjson from "superjson"
import { getServerSession } from "next-auth"
import type { Role } from "@prisma/client"
import { authOptions } from "@/lib/auth"

export async function createContext() {
  const session = await getServerSession(authOptions)
  return {
    session,
    userId: session?.user?.id ?? null,
    role: session?.user?.role ?? null,
  }
}

export type Context = Awaited<ReturnType<typeof createContext>>

const t = initTRPC.context<Context>().create({ transformer: superjson })

export const router = t.router
export const publicProcedure = t.procedure

/** Requires a signed-in user; narrows ctx to a non-null userId and role. */
export const protectedProcedure = t.procedure.use(({ ctx, next }) => {
  if (!ctx.userId || !ctx.role) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in to continue" })
  }
  return next({ ctx: { ...ctx, userId: ctx.userId, role: ctx.role as Role } })
})
