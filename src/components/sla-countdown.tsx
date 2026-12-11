"use client"

import { useEffect, useState } from "react"
import { formatCountdown, remainingMs } from "@/lib/sla"

/** Live "time left" for a deadline. Refreshes every 30 seconds. */
export function SlaCountdown({ due }: { due: Date | string }) {
  const dueDate = new Date(due)
  const [now, setNow] = useState<Date | null>(null)

  useEffect(() => {
    setNow(new Date())
    const id = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(id)
  }, [])

  // Render nothing until mounted, so server and client markup match.
  if (!now) return null
  const ms = remainingMs(now, dueDate)
  return <span className={ms < 0 ? "text-red-700" : undefined}>{formatCountdown(ms)}</span>
}
