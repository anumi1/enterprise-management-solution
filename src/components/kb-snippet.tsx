import { SNIPPET_START, SNIPPET_STOP } from "@/lib/kb-rules"

/**
 * Renders a search snippet with matches highlighted. The text comes from the database
 * and is shown as plain text: no HTML is ever inserted.
 */
export function KbSnippet({ text }: { text: string }) {
  const parts: { text: string; hit: boolean }[] = []
  let rest = text
  while (rest.length > 0) {
    const start = rest.indexOf(SNIPPET_START)
    if (start === -1) {
      parts.push({ text: rest, hit: false })
      break
    }
    if (start > 0) parts.push({ text: rest.slice(0, start), hit: false })
    const stop = rest.indexOf(SNIPPET_STOP, start + 1)
    if (stop === -1) {
      parts.push({ text: rest.slice(start + 1), hit: true })
      break
    }
    parts.push({ text: rest.slice(start + 1, stop), hit: true })
    rest = rest.slice(stop + 1)
  }
  return (
    <p className="text-sm text-muted-foreground">
      {parts.map((p, i) =>
        p.hit ? (
          <mark key={i} className="rounded bg-amber-100 px-0.5 text-foreground">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </p>
  )
}
