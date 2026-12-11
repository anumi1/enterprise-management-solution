"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { trpc } from "@/lib/trpc"
import {
  CASE_TYPES,
  PRIORITIES,
  PRIORITY_LABEL,
  createCaseSchema,
  type CreateCaseInput,
} from "@/lib/case-rules"

export default function NewCasePage() {
  const router = useRouter()
  const clients = trpc.cases.clients.useQuery()
  const create = trpc.cases.create.useMutation({
    onSuccess: (created) => router.push(`/cases/${created.id}`),
  })

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateCaseInput>({
    resolver: zodResolver(createCaseSchema),
    defaultValues: {
      clientId: "",
      type: "Investigation",
      priority: "MEDIUM",
      title: "",
      description: "",
      dueAt: "",
    },
  })

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">
          ← Back to cases
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">New case</h1>
      </div>

      <form
        className="card space-y-4"
        onSubmit={handleSubmit((values) => create.mutate(values))}
        noValidate
      >
        <div>
          <label htmlFor="clientId" className="label">
            Client
          </label>
          <select id="clientId" className="field" {...register("clientId")}>
            <option value="">Select a client…</option>
            {clients.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {errors.clientId && <p className="mt-1 text-sm text-red-600">{errors.clientId.message}</p>}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="type" className="label">
              Case type
            </label>
            <select id="type" className="field" {...register("type")}>
              {CASE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="priority" className="label">
              Priority
            </label>
            <select id="priority" className="field" {...register("priority")}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="title" className="label">
            Title
          </label>
          <input id="title" className="field" {...register("title")} />
          {errors.title && <p className="mt-1 text-sm text-red-600">{errors.title.message}</p>}
        </div>

        <div>
          <label htmlFor="description" className="label">
            Description
          </label>
          <textarea id="description" rows={5} className="field" {...register("description")} />
          {errors.description && (
            <p className="mt-1 text-sm text-red-600">{errors.description.message}</p>
          )}
        </div>

        <div>
          <label htmlFor="dueAt" className="label">
            Due date <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <input id="dueAt" type="datetime-local" className="field" {...register("dueAt")} />
        </div>

        {create.error && (
          <p role="alert" className="text-sm text-red-600">
            {create.error.message}
          </p>
        )}

        <div className="flex justify-end">
          <button type="submit" className="btn-primary" disabled={isSubmitting || create.isPending}>
            {create.isPending ? "Creating…" : "Create case"}
          </button>
        </div>
      </form>
    </div>
  )
}
