"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { trpc } from "@/lib/trpc"
import { KbArticleForm } from "@/components/kb-article-form"

/** Capture a resolution. Pass ?caseId= to link the article to the case it came from. */
export default function NewArticlePage({ searchParams }: { searchParams: { caseId?: string } }) {
  const router = useRouter()
  const caseId = searchParams.caseId
  const sourceCase = trpc.cases.byId.useQuery({ id: caseId ?? "" }, { enabled: !!caseId })
  const create = trpc.kb.create.useMutation({
    onSuccess: (article) => router.push(`/kb/${article.id}`),
  })

  const initialTitle = sourceCase.data ? `Resolution: ${sourceCase.data.title}` : ""

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <Link href={caseId ? `/cases/${caseId}` : "/kb"} className="text-sm text-muted-foreground hover:text-foreground">
          ← Back
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Write article</h1>
        {sourceCase.data && (
          <p className="text-sm text-muted-foreground">
            From case #{sourceCase.data.caseNumber}. It stays a draft until a supervisor publishes it.
          </p>
        )}
      </div>

      <KbArticleForm
        key={sourceCase.data?.id ?? "blank"}
        initial={{ title: initialTitle, rootCause: "", resolutionSteps: "", tags: [] }}
        sourceCaseId={caseId}
        submitLabel="Save draft"
        pending={create.isPending}
        serverError={create.error?.message ?? null}
        onSubmit={(input) => create.mutate(input)}
      />
    </div>
  )
}
