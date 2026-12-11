"use client"

import Link from "next/link"
import { signOut, useSession } from "next-auth/react"

export function AppNav() {
  const { data: session } = useSession()

  return (
    <header className="border-b border-border bg-card">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
        <div className="flex items-center gap-6">
          <Link href="/dashboard" className="font-semibold">
            Case Management
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            <Link href="/dashboard" className="text-muted-foreground hover:text-foreground">
              Dashboard
            </Link>
            <Link href="/cases" className="text-muted-foreground hover:text-foreground">
              Cases
            </Link>
            <Link href="/kb" className="text-muted-foreground hover:text-foreground">
              Knowledge
            </Link>
            <Link href="/cases/new" className="text-muted-foreground hover:text-foreground">
              New case
            </Link>
          </nav>
        </div>
        <div className="flex items-center gap-4 text-sm">
          {session?.user && (
            <span className="text-muted-foreground">
              {session.user.name} · {session.user.role.toLowerCase()}
            </span>
          )}
          <button
            type="button"
            className="btn-outline"
            onClick={() => signOut({ callbackUrl: "/login" })}
          >
            Sign out
          </button>
        </div>
      </div>
    </header>
  )
}
