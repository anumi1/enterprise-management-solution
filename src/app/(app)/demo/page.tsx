import Link from "next/link"
import type { Route } from "next"

type Step = { title: string; href: Route; cta: string; body: string; roles?: string }

const STEPS: Step[] = [
  {
    title: "1. See the portfolio",
    href: "/dashboard",
    cta: "Open dashboard",
    body: "KPIs, status and priority mix, aging buckets, workload by owner, and SLA health. Every chart has a table view below it.",
  },
  {
    title: "2. Open a case",
    href: "/cases/new",
    cta: "New case",
    body: "Pick a client and case type. The case type sets the SLA profile, so the response and resolution clocks start the moment the case is saved.",
  },
  {
    title: "3. Work the case",
    href: "/cases",
    cta: "Browse cases",
    body: "Claim an unowned case, move it through Open, In progress, Resolved and Closed, and add notes. The timeline records every action with who did it.",
  },
  {
    title: "4. Watch the SLA",
    href: "/cases",
    cta: "Find a case with a countdown",
    body: "Each open case shows a countdown. At 75% of the window it turns At risk; past the deadline it turns Breached. A breach can notify the owner, supervisors or admins, and posts to Slack.",
  },
  {
    title: "5. Capture knowledge",
    href: "/kb",
    cta: "Knowledge base",
    body: "Resolve a case, then capture the root cause and resolution steps as a draft. Other agents see similar published articles on related cases. A supervisor reviews and publishes.",
  },
  {
    title: "6. Get notified",
    href: "/notifications",
    cta: "Notifications",
    body: "SLA alerts for your cases land here with an unread count in the navigation. Email goes out too once SMTP is configured.",
  },
  {
    title: "7. Configure alerts and users",
    href: "/admin",
    cta: "Admin console",
    body: "Admins manage users and roles, build escalation rules (who hears about an at-risk or breached case), and edit SLA profiles.",
    roles: "Admins only",
  },
]

export default function DemoPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">Demo tour</h1>
        <p className="text-muted-foreground">
          A guided walk through the platform with the seeded sample data. Follow the steps in order, or jump to any
          area from the navigation.
        </p>
      </header>

      <ol className="space-y-4">
        {STEPS.map((step) => (
          <li key={step.title} className="card flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <h2 className="font-semibold">
                {step.title}
                {step.roles && <span className="ml-2 text-xs font-normal text-muted-foreground">({step.roles})</span>}
              </h2>
              <p className="text-sm text-muted-foreground">{step.body}</p>
            </div>
            <Link href={step.href} className="btn-outline shrink-0 self-start whitespace-nowrap">
              {step.cta}
            </Link>
          </li>
        ))}
      </ol>

      <section className="card space-y-2">
        <h2 className="font-semibold">Demo accounts</h2>
        <p className="text-sm text-muted-foreground">
          Sign in as an agent to try the case workflow, or as the admin to see the admin console. Ask the person who set
          up the environment for the credentials; they are not shown in the app.
        </p>
      </section>
    </div>
  )
}
