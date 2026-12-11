"use client"

import Link from "next/link"
import { useState, type FormEvent } from "react"
import { trpc } from "@/lib/trpc"
import { STATUS_LABEL, nextStatuses, type CaseStatusValue } from "@/lib/case-rules"
import { PriorityBadge, SlaBadge, StatusBadge, formatDateTime } from "@/components/badges"
import { SlaCountdown } from "@/components/sla-countdown"
import { KbSnippet } from "@/components/kb-snippet"

type Payload = Record<string, unknown>

function describeEvent(eventType: string, payloadValue: unknown): string {
  const p = (payloadValue ?? {}) as Payload
  switch (eventType) {
    case "case.created":
      return `Case created: ${String(p.title ?? "")}`
    case "case.status_changed": {
      const from = STATUS_LABEL[p.from as CaseStatusValue] ?? String(p.from)
      const to = STATUS_LABEL[p.to as CaseStatusValue] ?? String(p.to)
      const note = typeof p.note === "string" && p.note ? ` — ${p.note}` : ""
      return `Status changed from ${from} to ${to}${note}`
    }
    case "case.claimed":
      return "Claimed the case"
    case "case.note_added":
      return String(p.body ?? "")
    case "sla.at_risk":
      return "SLA at risk: 75% of the window has passed."
    case "sla.breached":
      return "SLA breached: escalation level 2 recorded."
    default:
      return eventType
  }
}

export default function CasePage({ params }: { params: { id: string } }) {
  const utils = trpc.useUtils()
  const caseQuery = trpc.cases.byId.useQuery({ id: params.id })
  const similar = trpc.kb.suggestForCase.useQuery({ caseId: params.id })

  const refresh = () => {
    void utils.cases.byId.invalidate({ id: params.id })
    void utils.cases.list.invalidate()
  }

  const claim = trpc.cases.claim.useMutation({ onSuccess: refresh })
  const changeStatus = trpc.cases.changeStatus.useMutation({
    onSuccess: () => {
      setStatusNote("")
      refresh()
    },
  })
  const addNote = trpc.cases.addNote.useMutation({
    onSuccess: () => {
      setNoteBody("")
      refresh()
    },
  })

  const [statusNote, setStatusNote] = useState("")
  const [noteBody, setNoteBody] = useState("")

  if (caseQuery.isError) {
    return (
      <div className="space-y-2">
        <Link href="/cases" className="text-sm text-muted-foreground hover:text-foreground">
          ← Back to cases
        </Link>
        <p role="alert" className="text-red-600">
          {caseQuery.error.message}
        </p>
      </div>
    )
  }

  const c = caseQuery.data
  if (!c) return <p className="text-muted-foreground">Loading case…</p>

  const moves = nextStatuses(c.status)
  const mutationError = claim.error ?? changeStatus.error ?? addNote.error

  function onAddNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = noteBody.trim()
    if (!body) return
    addNote.mutate({ caseId: params.id, body })
  }

  return (
    <div className="space-y-6">
      <div>
        <Link href="/cases" className="text-sm text-muted-foreground hover:text-foreground">
          ← Back to cases
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">
            #{c.caseNumber} {c.title}
          </h1>
          <StatusBadge status={c.status} />
          <PriorityBadge priority={c.priority} />
        </div>
      </div>

      {mutationError && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {mutationError.message}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="card space-y-3">
            <h2 className="font-semibold">Details</h2>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <dt className="text-muted-foreground">Client</dt>
              <dd>{c.client.name}</dd>
              <dt className="text-muted-foreground">Type</dt>
              <dd>{c.type}</dd>
              <dt className="text-muted-foreground">Owner</dt>
              <dd>{c.owner?.name ?? "Unassigned"}</dd>
              <dt className="text-muted-foreground">Created</dt>
              <dd>{formatDateTime(c.createdAt)}</dd>
              <dt className="text-muted-foreground">Due</dt>
              <dd>{formatDateTime(c.dueAt)}</dd>
              <dt className="text-muted-foreground">Resolved</dt>
              <dd>{formatDateTime(c.resolvedAt)}</dd>
            </dl>
            {c.description && (
              <p className="whitespace-pre-wrap border-t border-border pt-3 text-sm">{c.description}</p>
            )}
          </section>

          <section className="card space-y-3">
            <h2 className="font-semibold">Timeline</h2>
            {c.events.length === 0 && <p className="text-sm text-muted-foreground">No activity yet.</p>}
            <ol className="space-y-4">
              {c.events.map((e) => (
                <li key={e.id} className="border-l-2 border-border pl-4">
                  <p className="text-sm">{describeEvent(e.eventType, e.payload)}</p>
                  <p className="text-xs text-muted-foreground">
                    {e.actor?.name ?? "System"} · {formatDateTime(e.createdAt)}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="card space-y-3">
            <h2 className="font-semibold">SLA</h2>
            {c.sla ? (
              <>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Status</span>
                  <SlaBadge status={c.sla.status} />
                </div>
                <dl className="grid grid-cols-1 gap-2 text-sm">
                  <div>
                    <dt className="text-muted-foreground">First response due</dt>
                    <dd>
                      {formatDateTime(c.sla.responseDue)}
                      {c.sla.firstResponseAt ? (
                        <span className="ml-2 text-xs text-green-700">
                          responded {formatDateTime(c.sla.firstResponseAt)}
                        </span>
                      ) : c.status !== "RESOLVED" && c.status !== "CLOSED" ? (
                        <span className="ml-2 text-xs">
                          <SlaCountdown due={c.sla.responseDue} />
                        </span>
                      ) : null}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Resolution due</dt>
                    <dd>
                      {formatDateTime(c.sla.resolutionDue)}
                      {c.status !== "RESOLVED" && c.status !== "CLOSED" && c.sla.status !== "MET" && (
                        <span className="ml-2 text-xs">
                          <SlaCountdown due={c.sla.resolutionDue} />
                        </span>
                      )}
                    </dd>
                  </div>
                </dl>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No SLA profile applies to this case type.</p>
            )}
          </section>

          <section className="card space-y-3">
            <h2 className="font-semibold">Knowledge</h2>
            {(c.status === "RESOLVED" || c.status === "CLOSED") && (
              <Link href={`/kb/new?caseId=${c.id}`} className="btn-primary w-full">
                Capture resolution
              </Link>
            )}
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">Similar published articles</p>
              {similar.isLoading && <p className="text-sm text-muted-foreground">Looking…</p>}
              {similar.data?.length === 0 && <p className="text-sm text-muted-foreground">No similar articles yet.</p>}
              <ul className="space-y-3">
                {similar.data?.map((hit) => (
                  <li key={hit.id} className="space-y-1">
                    <Link href={`/kb/${hit.id}`} className="text-sm font-medium text-primary hover:underline">
                      {hit.title}
                    </Link>
                    <KbSnippet text={hit.snippet} />
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section className="card space-y-3">
            <h2 className="font-semibold">Ownership</h2>
            {c.owner ? (
              <p className="text-sm">Owned by {c.owner.name}</p>
            ) : (
              <button
                type="button"
                className="btn-primary w-full"
                onClick={() => claim.mutate({ caseId: c.id })}
                disabled={claim.isPending}
              >
                Claim this case
              </button>
            )}
          </section>

          <section className="card space-y-3">
            <h2 className="font-semibold">Change status</h2>
            {moves.length === 0 ? (
              <p className="text-sm text-muted-foreground">This case is closed.</p>
            ) : (
              <>
                <textarea
                  aria-label="Note for status change"
                  placeholder="Optional note"
                  rows={2}
                  className="field"
                  value={statusNote}
                  onChange={(e) => setStatusNote(e.target.value)}
                />
                <div className="flex flex-col gap-2">
                  {moves.map((to) => (
                    <button
                      key={to}
                      type="button"
                      className="btn-outline w-full"
                      disabled={changeStatus.isPending}
                      onClick={() =>
                        changeStatus.mutate({
                          caseId: c.id,
                          status: to,
                          note: statusNote.trim() || undefined,
                        })
                      }
                    >
                      Move to {STATUS_LABEL[to]}
                    </button>
                  ))}
                </div>
              </>
            )}
          </section>

          <section className="card space-y-3">
            <h2 className="font-semibold">Add note</h2>
            <form onSubmit={onAddNote} className="space-y-2">
              <textarea
                aria-label="Note"
                rows={3}
                maxLength={5000}
                className="field"
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
              />
              <button type="submit" className="btn-primary w-full" disabled={addNote.isPending || !noteBody.trim()}>
                Add note
              </button>
            </form>
          </section>
        </aside>
      </div>
    </div>
  )
}
