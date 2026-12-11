"use client"

import Link from "next/link"
import { useState } from "react"
import { trpc } from "@/lib/trpc"
import { KB_STATUS_LABEL, type KbStatusValue } from "@/lib/kb-rules"
import { formatDateTime } from "@/components/badges"
import { KbSnippet } from "@/components/kb-snippet"

export default function KnowledgePage() {
  const [text, setText] = useState("")
  const [submitted, setSubmitted] = useState("")
  const [status, setStatus] = useState<KbStatusValue | "">("")

  const searching = submitted.length >= 2
  const search = trpc.kb.search.useQuery({ query: submitted }, { enabled: searching })
  const list = trpc.kb.list.useQuery(status ? { status } : undefined, { enabled: !searching })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Knowledge base</h1>
          <p className="text-sm text-muted-foreground">
            Published resolutions. Search by symptom, cause, or fix.
          </p>
        </div>
        <Link href="/kb/new" className="btn-primary">
          Write article
        </Link>
      </div>

      <form
        className="flex flex-wrap gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          setSubmitted(text.trim())
        }}
      >
        <input
          aria-label="Search articles"
          className="field max-w-xl flex-1"
          placeholder="e.g. login failure, timeout, refund"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="btn-outline">
          Search
        </button>
        {submitted && (
          <button
            type="button"
            className="text-sm text-muted-foreground hover:text-foreground"
            onClick={() => {
              setText("")
              setSubmitted("")
            }}
          >
            Clear
          </button>
        )}
      </form>

      {searching ? (
        <section className="space-y-3">
          <h2 className="font-semibold">Results for “{submitted}”</h2>
          {search.isLoading && <p className="text-muted-foreground">Searching…</p>}
          {search.data?.length === 0 && <p className="text-muted-foreground">No published articles match.</p>}
          <ul className="space-y-3">
            {search.data?.map((hit) => (
              <li key={hit.id} className="card space-y-1">
                <Link href={`/kb/${hit.id}`} className="font-medium text-primary hover:underline">
                  {hit.title}
                </Link>
                <KbSnippet text={hit.snippet} />
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Articles</h2>
            <select
              aria-label="Filter by status"
              className="field w-auto"
              value={status}
              onChange={(e) => setStatus(e.target.value as KbStatusValue | "")}
            >
              <option value="">Published and mine</option>
              <option value="PUBLISHED">Published</option>
              <option value="REVIEW">In review</option>
              <option value="DRAFT">Drafts</option>
            </select>
          </div>
          {list.isLoading && <p className="text-muted-foreground">Loading…</p>}
          {list.isError && <p role="alert" className="text-red-600">{list.error.message}</p>}
          {list.data?.length === 0 && <p className="text-muted-foreground">No articles yet.</p>}
          <div className="card overflow-x-auto p-0">
            <table className="min-w-full divide-y divide-border text-sm">
              <thead className="bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2">Title</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2">Author</th>
                  <th className="px-4 py-2">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {list.data?.map((a) => (
                  <tr key={a.id} className="hover:bg-accent/40">
                    <td className="px-4 py-2">
                      <Link href={`/kb/${a.id}`} className="font-medium text-primary hover:underline">
                        {a.title}
                      </Link>
                    </td>
                    <td className="px-4 py-2">{KB_STATUS_LABEL[a.status]}</td>
                    <td className="px-4 py-2">{a.author.name}</td>
                    <td className="px-4 py-2 text-muted-foreground">{formatDateTime(a.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
