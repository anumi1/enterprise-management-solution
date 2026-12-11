import type { ReactNode } from "react"
import { AppNav } from "@/components/app-nav"

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AppNav />
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </>
  )
}
