// SLA worker: checks open cases every minute, records AT_RISK and BREACHED transitions,
// dispatches notification emails, posts SLA breaches and its own health incidents to Slack.
// Run with: npm run worker:sla
import { db } from "@/lib/db"
import { runSlaCheck } from "@/server/sla-engine"
import { dispatchEmails } from "@/server/notifications"
import { IncidentTracker, formatIncidentMessage, ROUTE_FOR, type Problem } from "@/lib/incident-rules"
import { postToSlack, slackConfigured } from "@/server/slack"
import { sendPendingBreachAlerts } from "@/server/sla-alerts"

const INTERVAL_MS = Number(process.env.SLA_CHECK_INTERVAL_MS ?? 60_000)
/** Runbook: DeadLetterQueueGrowing fires above 10 messages. */
const DEAD_LETTER_THRESHOLD = 10

let running = false
const incidents = new IncidentTracker()

function log(level: "info" | "warn" | "error", msg: string, extra: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level, msg, at: new Date().toISOString(), ...extra }))
}

function errorMessage(error: unknown): string {
  // Only the first line, shortened: the full message can contain code excerpts and file paths,
  // and it goes to Slack.
  const text = error instanceof Error ? error.message : String(error)
  const firstLine = text.split("\n").map((line) => line.trim()).find(Boolean) ?? "unknown error"
  return firstLine.slice(0, 160)
}

/** Feed the current state of one check into the tracker and route any resulting event. */
async function report(key: string, problem: Problem | null) {
  const event = incidents.observe(key, problem)
  if (!event) return

  const details = { key, severity: event.severity, kind: event.kind, summary: event.summary }
  if (!ROUTE_FOR[event.severity].slack) {
    log("warn", "incident (no Slack route)", details)
    return
  }
  if (!slackConfigured()) {
    log("warn", "incident (Slack not configured)", details)
    return
  }
  try {
    await postToSlack(formatIncidentMessage(event))
    log("info", "incident sent to Slack", { key, severity: event.severity, kind: event.kind })
  } catch (error) {
    log("error", "Slack post failed", { key, severity: event.severity, error: errorMessage(error) })
  }
}

/** Returns true when the SLA check itself succeeded. */
async function checkSla(): Promise<boolean> {
  try {
    const result = await runSlaCheck(db, new Date())
    log("info", "sla check complete", {
      checked: result.checked,
      transitions: result.transitions.length,
    })
    for (const t of result.transitions) {
      log("info", "sla transition", { caseId: t.caseId, from: t.from, to: t.to })
    }
    await report("sla-check", null)
    return true
  } catch (error) {
    log("error", "sla check failed", { error: errorMessage(error) })
    // SLAEngineDown runbook: P1.
    await report("sla-check", { severity: "P1", summary: `SLA check failed: ${errorMessage(error)}` })
    return false
  }
}

async function dispatchNotificationEmails() {
  try {
    const mail = await dispatchEmails(db)
    if (mail.status === "ok" && mail.sent + mail.failed + mail.skipped > 0) {
      log("info", "notification emails", { sent: mail.sent, failed: mail.failed, skipped: mail.skipped })
    }
    const deadLetters = await db.notification.count({ where: { emailStatus: "FAILED" } })
    await report(
      "email-dead-letter",
      deadLetters > DEAD_LETTER_THRESHOLD
        ? {
            severity: "P2",
            summary: `${deadLetters} notification emails failed permanently (threshold ${DEAD_LETTER_THRESHOLD})`,
          }
        : null,
    )
  } catch (error) {
    log("error", "email dispatch failed", { error: errorMessage(error) })
    await report("email-dispatch", { severity: "P2", summary: `Email dispatch failed: ${errorMessage(error)}` })
  }
}

async function sendBreachAlerts() {
  try {
    const result = await sendPendingBreachAlerts(db)
    if (result.status === "ok" && result.sent > 0) {
      log("info", "breach alerts sent to Slack", { sent: result.sent })
    }
    await report(
      "sla-breach-alerts",
      result.status === "ok" && result.failed > 0
        ? { severity: "P2", summary: "SLA breach alerts could not be posted to Slack; retrying on the next run" }
        : null,
    )
  } catch (error) {
    log("error", "breach alert check failed", { error: errorMessage(error) })
    await report("sla-breach-alerts", { severity: "P2", summary: `SLA breach alert check failed: ${errorMessage(error)}` })
  }
}

async function tick() {
  // Skip a tick if the previous one is still running, so checks never overlap.
  if (running) return
  running = true
  try {
    const slaOk = await checkSla()
    // Without a working database there is nothing to dispatch; the P1 above already covers it.
    if (slaOk) {
      await dispatchNotificationEmails()
      await sendBreachAlerts()
    }
  } finally {
    running = false
  }
}

const timer = setInterval(tick, INTERVAL_MS)
void tick()

async function shutdown(signal: string) {
  log("info", "shutting down", { signal })
  clearInterval(timer)
  await db.$disconnect()
  process.exit(0)
}

process.on("SIGTERM", () => void shutdown("SIGTERM"))
process.on("SIGINT", () => void shutdown("SIGINT"))
