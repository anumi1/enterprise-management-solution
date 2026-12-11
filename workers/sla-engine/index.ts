// SLA worker: checks open cases every minute and records AT_RISK and BREACHED transitions.
// Run with: npm run worker:sla
import { db } from "@/lib/db"
import { runSlaCheck } from "@/server/sla-engine"
import { dispatchEmails } from "@/server/notifications"

const INTERVAL_MS = Number(process.env.SLA_CHECK_INTERVAL_MS ?? 60_000)

let running = false

function log(level: "info" | "error", msg: string, extra: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level, msg, at: new Date().toISOString(), ...extra }))
}

async function tick() {
  // Skip a tick if the previous one is still running, so checks never overlap.
  if (running) return
  running = true
  try {
    const result = await runSlaCheck(db, new Date())
    log("info", "sla check complete", {
      checked: result.checked,
      transitions: result.transitions.length,
    })
    for (const t of result.transitions) {
      log("info", "sla transition", { caseId: t.caseId, from: t.from, to: t.to })
    }

    const mail = await dispatchEmails(db)
    if (mail.status === "ok" && mail.sent + mail.failed + mail.skipped > 0) {
      log("info", "notification emails", { sent: mail.sent, failed: mail.failed, skipped: mail.skipped })
    }
  } catch (error) {
    log("error", "sla check failed", { error: error instanceof Error ? error.message : String(error) })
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
