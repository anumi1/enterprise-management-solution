/** Slack alerts are sent only when an incoming-webhook URL is configured. */
export function slackConfigured(): boolean {
  return Boolean(process.env.SLACK_WEBHOOK_URL)
}

const TIMEOUT_MS = 5000

/**
 * Post a message to the Slack channel behind SLACK_WEBHOOK_URL.
 * The URL is a secret: it is never included in thrown errors or logs.
 */
export async function postToSlack(
  text: string,
  fetchImpl: typeof fetch = fetch,
  url: string | undefined = process.env.SLACK_WEBHOOK_URL,
): Promise<void> {
  if (!url) throw new Error("SLACK_WEBHOOK_URL is not set")
  const response = await fetchImpl(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`Slack webhook responded ${response.status}`)
}
