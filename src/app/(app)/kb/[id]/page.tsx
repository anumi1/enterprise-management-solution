"use client"

import Link from "next/link"
import { useState } from "react"
import { trpc } from "@/lib/trpc"
import { KB_STATUS_LABEL } from "@/lib/kb-rules"
import { formatDateTime } from "@/components/badges"
import { KbArticleForm } from "@/components/kb-article-form"
import { useSession } from "next-auth/react"

export default function ArticlePage({ params }: { params: { id: string } }) {
  const { data: session } = useSession()
  const utils = trpc.useUtils()
  const article = trpc.kb.byId.useQuery({ id: params.id })
  const [editing, setEditing] = useState(false)

  const refresh = () => {
    void utils.kb.byId.invalidate({ id: params.id })
    void utils.kb.list.invalidate()
  }
  const update = trpc.kb.update.useMutation({
    onSuccess: () => {
      setEditing(false)
      refresh()
    },
  })
  const submit = trpc.kb.submit.useMutation({ onSuccess: refresh })
  const publish = trpc.kb.publish.useMutation({ onSuccess: refresh })
  const returnToDraft = trpc.kb.returnToDraft.useMutation({ onSuccess: refresh })

  if (article.isError) {
    return <p role="alert" className="text-red-600">{article.error.message}</p>
  }
  const a = article.data
  if (!a) return <p className="text-muted-foreground">Loading article…</p>

  const me = session?.user?.id
  const isAuthor = me === a.authorId
  const isSupervisor = session?.user?.role === "SUPERVISOR" || session?.user?.role === "ADMIN"
  const error = update.error ?? submit.error ?? publish.error ?? returnToDraft.error

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link href="/kb" className="text-sm text-muted-foreground hover:text-foreground">
          ← Knowledge base
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{a.title}</h1>
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">{KB_STATUS_LABEL[a.status]}</span>
        </div>
        <p className="text-sm text-muted-foreground">
          By {a.author.name} · updated {formatDateTime(a.updatedAt)}
          {a.publishedAt && ` · published ${formatDateTime(a.publishedAt)}`}
        </p>
      </div>

      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error.message}</p>
      )}

      <div className="flex flex-wrap gap-2">
        {a.status === "DRAFT" && isAuthor && !editing && (
          <button type="button" className="btn-outline" onClick={() => setEditing(true)}>Edit draft</button>
        )}
        {a.status === "DRAFT" && isAuthor && (
          <button type="button" className="btn-primary" disabled={submit.isPending} onClick={() => submit.mutate({ id: a.id })}>
            Submit for review
          </button>
        )}
        {a.status === "REVIEW" && isSupervisor && !isAuthor && (
          <>
            <button type="button" className="btn-primary" disabled={publish.isPending} onClick={() => publish.mutate({ id: a.id })}>
              Publish
            </button>
            <button type="button" className="btn-outline" disabled={returnToDraft.isPending} onClick={() => returnToDraft.mutate({ id: a.id })}>
              Return to draft
            </button>
          </>
        )}
        {a.status === "REVIEW" && isAuthor && (
          <p className="text-sm text-muted-foreground">Waiting for a supervisor to review. Authors cannot publish their own articles.</p>
        )}
      </div>

      {editing && a.status === "DRAFT" ? (
        <KbArticleForm
          initial={{ title: a.title, rootCause: a.rootCause, resolutionSteps: a.resolutionSteps, tags: a.tags }}
          sourceCaseId={a.sourceCaseId ?? undefined}
          submitLabel="Save changes"
          pending={update.isPending}
          serverError={update.error?.message ?? null}
          onSubmit={(input) => update.mutate({ id: a.id, article: input })}
        />
      ) : (
        <article className="card space-y-5">
          <section>
            <h2 className="font-semibold">Root cause</h2>
            <p className="mt-1 whitespace-pre-wrap text-sm">{a.rootCause}</p>
          </section>
          <section>
            <h2 className="font-semibold">Resolution steps</h2>
            <p className="mt-1 whitespace-pre-wrap text-sm">{a.resolutionSteps}</p>
          </section>
          {a.tags.length > 0 && (
            <section className="flex flex-wrap gap-2">
              {a.tags.map((t) => (
                <span key={t} className="rounded-full bg-accent px-2.5 py-0.5 text-xs">{t}</span>
              ))}
            </section>
          )}
          {a.sourceCaseId && (
            <p className="border-t border-border pt-3 text-sm">
              From case: <Link href={`/cases/${a.sourceCaseId}`} className="text-primary hover:underline">open the case</Link>
            </p>
          )}
        </article>
      )}
    </div>
  )
}
