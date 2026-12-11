"use client"

import { useState, type FormEvent } from "react"
import { useSession } from "next-auth/react"
import { trpc } from "@/lib/trpc"
import { CASE_TYPES, PRIORITIES, PRIORITY_LABEL, type PriorityValue } from "@/lib/case-rules"
import {
  RECIPIENTS,
  RECIPIENT_LABEL,
  TRIGGERS,
  describeRule,
  type RecipientValue,
  type TriggerValue,
} from "@/lib/notification-rules"

const ROLE_LABEL: Record<string, string> = { ADMIN: "Admin", SUPERVISOR: "Supervisor", AGENT: "Agent" }

export default function AdminPage() {
  const { data: session, status } = useSession()
  if (status === "loading") return <p className="text-muted-foreground">Loading…</p>
  if (session?.user?.role !== "ADMIN") {
    return <p className="text-muted-foreground">Only admins can open this page.</p>
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold">Admin</h1>
        <p className="text-sm text-muted-foreground">Users, escalation rules and SLA windows.</p>
      </div>
      <UsersSection currentUserId={session.user.id} />
      <RulesSection />
      <SlaSection />
    </div>
  )
}

function UsersSection({ currentUserId }: { currentUserId: string }) {
  const utils = trpc.useUtils()
  const users = trpc.admin.users.useQuery()
  const refresh = () => void utils.admin.users.invalidate()
  const setRole = trpc.admin.setUserRole.useMutation({ onSuccess: refresh })
  const setActive = trpc.admin.setUserActive.useMutation({ onSuccess: refresh })
  const create = trpc.admin.createUser.useMutation({ onSuccess: refresh })
  const error = setRole.error ?? setActive.error

  const [email, setEmail] = useState("")
  const [name, setName] = useState("")
  const [password, setPassword] = useState("")
  const [role, setRoleValue] = useState<"AGENT" | "SUPERVISOR" | "ADMIN">("AGENT")

  function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    create.mutate(
      { email, name, password, role },
      {
        onSuccess: () => {
          setEmail("")
          setName("")
          setPassword("")
        },
      },
    )
  }

  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">Users</h2>
      {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error.message}</p>}

      <div className="card overflow-x-auto p-0">
        <table className="min-w-full divide-y divide-border text-sm">
          <thead className="bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2">Name</th>
              <th className="px-4 py-2">Email</th>
              <th className="px-4 py-2">Role</th>
              <th className="px-4 py-2">Status</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {users.data?.map((u) => (
              <tr key={u.id}>
                <td className="px-4 py-2">{u.name}</td>
                <td className="px-4 py-2 text-muted-foreground">{u.email}</td>
                <td className="px-4 py-2">
                  <select
                    aria-label={`Role for ${u.name}`}
                    className="field w-auto"
                    value={u.role}
                    disabled={u.id === currentUserId || setRole.isPending}
                    onChange={(e) => setRole.mutate({ userId: u.id, role: e.target.value as "AGENT" | "SUPERVISOR" | "ADMIN" })}
                  >
                    {Object.entries(ROLE_LABEL).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-2">{u.active ? "Active" : "Deactivated"}</td>
                <td className="px-4 py-2 text-right">
                  {u.id !== currentUserId && (
                    <button
                      type="button"
                      className="text-sm text-primary hover:underline"
                      disabled={setActive.isPending}
                      onClick={() => setActive.mutate({ userId: u.id, active: !u.active })}
                    >
                      {u.active ? "Deactivate" : "Reactivate"}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form onSubmit={onCreate} className="card grid gap-4 sm:grid-cols-2">
        <h3 className="sm:col-span-2 font-semibold">Add a user</h3>
        <div>
          <label htmlFor="new-name" className="label">Name</label>
          <input id="new-name" className="field" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="new-email" className="label">Email</label>
          <input id="new-email" type="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <label htmlFor="new-password" className="label">Temporary password</label>
          <input id="new-password" type="password" className="field" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} />
        </div>
        <div>
          <label htmlFor="new-role" className="label">Role</label>
          <select id="new-role" className="field" value={role} onChange={(e) => setRoleValue(e.target.value as typeof role)}>
            <option value="AGENT">Agent</option>
            <option value="SUPERVISOR">Supervisor</option>
            <option value="ADMIN">Admin</option>
          </select>
        </div>
        {create.error && <p role="alert" className="text-sm text-red-600 sm:col-span-2">{create.error.message}</p>}
        <div className="sm:col-span-2 flex justify-end">
          <button type="submit" className="btn-primary" disabled={create.isPending}>
            {create.isPending ? "Adding…" : "Add user"}
          </button>
        </div>
      </form>
    </section>
  )
}

function RulesSection() {
  const utils = trpc.useUtils()
  const rules = trpc.admin.rules.useQuery()
  const refresh = () => void utils.admin.rules.invalidate()
  const toggle = trpc.admin.setRuleActive.useMutation({ onSuccess: refresh })
  const create = trpc.admin.createRule.useMutation({ onSuccess: refresh })

  const [name, setName] = useState("")
  const [trigger, setTrigger] = useState<TriggerValue>("AT_RISK")
  const [caseType, setCaseType] = useState<string>("")
  const [minPriority, setMinPriority] = useState<string>("")
  const [recipient, setRecipient] = useState<RecipientValue>("OWNER")

  function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    create.mutate(
      {
        name,
        trigger,
        caseType: (caseType || null) as (typeof CASE_TYPES)[number] | null,
        minPriority: (minPriority || null) as PriorityValue | null,
        recipient,
      },
      { onSuccess: () => setName("") },
    )
  }

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Escalation rules</h2>
        <p className="text-sm text-muted-foreground">
          When an SLA reaches the trigger, every matching rule notifies its recipients. Each person hears about a case once per trigger.
        </p>
      </div>

      <ul className="space-y-2">
        {rules.data?.map((r) => (
          <li key={r.id} className="card flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-medium">{r.name}</p>
              <p className="text-sm text-muted-foreground">
                {describeRule({
                  trigger: r.trigger,
                  caseType: r.caseType,
                  minPriority: r.minPriority as PriorityValue | null,
                  recipient: r.recipient,
                })}
              </p>
            </div>
            <button
              type="button"
              className="btn-outline"
              disabled={toggle.isPending}
              onClick={() => toggle.mutate({ id: r.id, active: !r.active })}
            >
              {r.active ? "Turn off" : "Turn on"}
            </button>
          </li>
        ))}
        {rules.data?.length === 0 && <li className="text-sm text-muted-foreground">No rules yet.</li>}
      </ul>

      <form onSubmit={onCreate} className="card grid gap-4 sm:grid-cols-2">
        <h3 className="sm:col-span-2 font-semibold">New rule</h3>
        <div className="sm:col-span-2">
          <label htmlFor="rule-name" className="label">Name</label>
          <input id="rule-name" className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Warn owners of critical cases" required />
        </div>
        <div>
          <label htmlFor="rule-trigger" className="label">When</label>
          <select id="rule-trigger" className="field" value={trigger} onChange={(e) => setTrigger(e.target.value as TriggerValue)}>
            {TRIGGERS.map((t) => (
              <option key={t} value={t}>{t === "AT_RISK" ? "Becomes at risk" : "Breaches SLA"}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="rule-type" className="label">Case type</label>
          <select id="rule-type" className="field" value={caseType} onChange={(e) => setCaseType(e.target.value)}>
            <option value="">Any case type</option>
            {CASE_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="rule-priority" className="label">Minimum priority</label>
          <select id="rule-priority" className="field" value={minPriority} onChange={(e) => setMinPriority(e.target.value)}>
            <option value="">Any priority</option>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>{PRIORITY_LABEL[p]} or higher</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="rule-recipient" className="label">Notify</label>
          <select id="rule-recipient" className="field" value={recipient} onChange={(e) => setRecipient(e.target.value as RecipientValue)}>
            {RECIPIENTS.map((r) => (
              <option key={r} value={r}>{RECIPIENT_LABEL[r]}</option>
            ))}
          </select>
        </div>
        {create.error && <p role="alert" className="text-sm text-red-600 sm:col-span-2">{create.error.message}</p>}
        <div className="sm:col-span-2 flex justify-end">
          <button type="submit" className="btn-primary" disabled={create.isPending || name.trim().length < 3}>
            Add rule
          </button>
        </div>
      </form>
    </section>
  )
}

function SlaSection() {
  const utils = trpc.useUtils()
  const profiles = trpc.admin.slaProfiles.useQuery()
  const update = trpc.admin.updateSlaProfile.useMutation({
    onSuccess: () => void utils.admin.slaProfiles.invalidate(),
  })

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">SLA windows</h2>
        <p className="text-sm text-muted-foreground">
          Changes apply to cases opened from now on. Open cases keep the deadlines they were given.
        </p>
      </div>
      {update.error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{update.error.message}</p>}
      <div className="card overflow-x-auto p-0">
        <table className="min-w-full divide-y divide-border text-sm">
          <thead className="bg-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2">Case type</th>
              <th className="px-4 py-2">Response (minutes)</th>
              <th className="px-4 py-2">Resolution (minutes)</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {profiles.data?.map((p) => (
              <ProfileRow key={`${p.id}-${p.responseMinutes}-${p.resolutionMinutes}`} profile={p} onSave={(r, s) => update.mutate({ id: p.id, responseMinutes: r, resolutionMinutes: s })} saving={update.isPending} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function ProfileRow({
  profile,
  onSave,
  saving,
}: {
  profile: { id: string; caseType: string; responseMinutes: number; resolutionMinutes: number }
  onSave: (response: number, resolution: number) => void
  saving: boolean
}) {
  const [response, setResponse] = useState(String(profile.responseMinutes))
  const [resolution, setResolution] = useState(String(profile.resolutionMinutes))
  const changed = response !== String(profile.responseMinutes) || resolution !== String(profile.resolutionMinutes)

  return (
    <tr>
      <td className="px-4 py-2">{profile.caseType}</td>
      <td className="px-4 py-2">
        <input aria-label={`Response minutes for ${profile.caseType}`} type="number" min={1} className="field w-32" value={response} onChange={(e) => setResponse(e.target.value)} />
      </td>
      <td className="px-4 py-2">
        <input aria-label={`Resolution minutes for ${profile.caseType}`} type="number" min={1} className="field w-32" value={resolution} onChange={(e) => setResolution(e.target.value)} />
      </td>
      <td className="px-4 py-2 text-right">
        <button type="button" className="btn-outline" disabled={!changed || saving} onClick={() => onSave(Number(response), Number(resolution))}>
          Save
        </button>
      </td>
    </tr>
  )
}
