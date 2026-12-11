"use client"

import Link from "next/link"
import { trpc } from "@/lib/trpc"
import { formatDateTime } from "@/components/badges"

export default function NotificationsPage() {
  const utils = trpc.useUtils()
  const list = trpc.notifications.list.useQuery(undefined, { refetchInterval: 30_000 })
  const refresh = () => {
    void utils.notifications.list.invalidate()
    void utils.notifications.unreadCount.invalidate()
  }
  const markRead = trpc.notifications.markRead.useMutation({ onSuccess: refresh })
  const markAll = trpc.notifications.markAllRead.useMutation({ onSuccess: refresh })

  const unread = list.data?.filter((n) => !n.readAt).length ?? 0

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Notifications</h1>
          <p className="text-sm text-muted-foreground">
            {unread > 0 ? `${unread} unread` : "All caught up"} · you also get an email when SMTP is set up
          </p>
        </div>
        {unread > 0 && (
          <button type="button" className="btn-outline" disabled={markAll.isPending} onClick={() => markAll.mutate()}>
            Mark all as read
          </button>
        )}
      </div>

      {list.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {list.data?.length === 0 && <p className="text-muted-foreground">Nothing yet. SLA alerts for your cases appear here.</p>}

      <ul className="space-y-3">
        {list.data?.map((n) => (
          <li key={n.id} className={`card flex items-start justify-between gap-4 ${n.readAt ? "opacity-70" : "border-primary/40"}`}>
            <div className="space-y-1">
              <p className="font-medium">
                {!n.readAt && <span aria-label="unread" className="mr-2 inline-block h-2 w-2 rounded-full bg-primary align-middle" />}
                {n.caseId ? (
                  <Link href={`/cases/${n.caseId}`} className="hover:underline">{n.title}</Link>
                ) : (
                  n.title
                )}
              </p>
              <p className="text-sm text-muted-foreground">{n.body}</p>
              <p className="text-xs text-muted-foreground">{formatDateTime(n.createdAt)}</p>
            </div>
            {!n.readAt && (
              <button type="button" className="text-sm text-primary hover:underline" onClick={() => markRead.mutate({ id: n.id })}>
                Mark read
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
