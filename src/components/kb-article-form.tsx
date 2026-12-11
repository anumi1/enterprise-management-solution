"use client"

import { useState, type FormEvent } from "react"
import { kbArticleSchema, KB_MAX_TAGS, type KbArticleInput } from "@/lib/kb-rules"

export type ArticleDraft = {
  title: string
  rootCause: string
  resolutionSteps: string
  tags: string[]
}

/** Form for writing an article. Validation uses the same schema as the server. */
export function KbArticleForm({
  initial,
  sourceCaseId,
  submitLabel,
  pending,
  serverError,
  onSubmit,
}: {
  initial: ArticleDraft
  sourceCaseId?: string
  submitLabel: string
  pending: boolean
  serverError: string | null
  onSubmit: (input: KbArticleInput) => void
}) {
  const [title, setTitle] = useState(initial.title)
  const [rootCause, setRootCause] = useState(initial.rootCause)
  const [steps, setSteps] = useState(initial.resolutionSteps)
  const [tagText, setTagText] = useState(initial.tags.join(", "))
  const [errors, setErrors] = useState<Record<string, string>>({})

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const tags = tagText
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean)
    const parsed = kbArticleSchema.safeParse({
      title,
      rootCause,
      resolutionSteps: steps,
      tags,
      sourceCaseId,
    })
    if (!parsed.success) {
      const next: Record<string, string> = {}
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form")
        next[key] ??= issue.message
      }
      setErrors(next)
      return
    }
    setErrors({})
    onSubmit(parsed.data)
  }

  return (
    <form onSubmit={handleSubmit} className="card space-y-4" noValidate>
      <div>
        <label htmlFor="kb-title" className="label">Title</label>
        <input id="kb-title" className="field" value={title} onChange={(e) => setTitle(e.target.value)} />
        {errors.title && <p className="mt-1 text-sm text-red-600">{errors.title}</p>}
      </div>

      <div>
        <label htmlFor="kb-root" className="label">Root cause</label>
        <textarea id="kb-root" rows={4} className="field" value={rootCause} onChange={(e) => setRootCause(e.target.value)} />
        {errors.rootCause && <p className="mt-1 text-sm text-red-600">{errors.rootCause}</p>}
      </div>

      <div>
        <label htmlFor="kb-steps" className="label">Resolution steps</label>
        <textarea id="kb-steps" rows={6} className="field" value={steps} onChange={(e) => setSteps(e.target.value)} />
        {errors.resolutionSteps && <p className="mt-1 text-sm text-red-600">{errors.resolutionSteps}</p>}
      </div>

      <div>
        <label htmlFor="kb-tags" className="label">
          Tags <span className="font-normal text-muted-foreground">(comma separated, up to {KB_MAX_TAGS})</span>
        </label>
        <input id="kb-tags" className="field" value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="login, session-store" />
        {errors.tags && <p className="mt-1 text-sm text-red-600">{errors.tags}</p>}
      </div>

      {serverError && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{serverError}</p>
      )}

      <div className="flex justify-end">
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  )
}
