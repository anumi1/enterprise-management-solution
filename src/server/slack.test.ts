import { describe, expect, it } from "vitest"
import { postToSlack } from "@/server/slack"

const URL = "https://hooks.slack.test/services/T000/B000/secret"

function fakeFetch(status: number) {
  const calls: { url: string; init: RequestInit }[] = []
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init })
    return new Response("ok", { status })
  }) as unknown as typeof fetch
  return { impl, calls }
}

describe("postToSlack", () => {
  it("posts the text as JSON to the webhook", async () => {
    const { impl, calls } = fakeFetch(200)
    await postToSlack("hello", impl, URL)
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe(URL)
    expect(calls[0]?.init.method).toBe("POST")
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ text: "hello" })
  })

  it("throws on a non-2xx response without including the webhook URL", async () => {
    const { impl } = fakeFetch(404)
    const error = await postToSlack("hello", impl, URL).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe("Slack webhook responded 404")
    expect((error as Error).message).not.toContain("secret")
  })

  it("refuses to send without a webhook URL", async () => {
    const { impl, calls } = fakeFetch(200)
    await expect(postToSlack("hello", impl, undefined)).rejects.toThrow("SLACK_WEBHOOK_URL is not set")
    expect(calls).toHaveLength(0)
  })
})
