# Enterprise Case Management Platform

A professional-grade case management system for professional services firms handling high-volume client engagements, investigations, support tickets, and compliance reviews.

---

## Table of Contents

1. [Business Overview](#business-overview)
2. [Design Decisions](#design-decisions)
3. [System Architecture](#system-architecture)
4. [AWS Infrastructure Architecture](#aws-infrastructure-architecture)
5. [Component Reference](#component-reference)
6. [Scalability Design](#scalability-design)
7. [Resilience & Reliability](#resilience--reliability)
8. [Monitoring & Observability](#monitoring--observability)
9. [Data Architecture](#data-architecture)
10. [Security Architecture](#security-architecture)
11. [Infrastructure & Deployment](#infrastructure--deployment)
12. [Getting Started](#getting-started)
13. [Technology Stack](#technology-stack)
14. [Architecture As Built](#architecture-as-built)
15. [Things to Know](#things-to-know)

---

---

## Design Decisions

Five architectural questions answered before a line of infrastructure was written.

---

### Q1: How do you keep AI routing/prioritization accurate and overridable?

**Rules are data, not code.** The routing engine reads from `ai_routing_rules` — a versioned DB table, not a config file or hardcoded logic. Every rule has a version, author, and effective date. Changing routing behavior is an INSERT, not a deployment.

**Every AI decision is inspectable.** Each decision record stores: `suggested_action`, `confidence_score` (0.0–1.0), `reasoning_tags[]`, and `model_version`. Nothing is a black box.

**Accuracy feedback loop:**
```
AI Decision ──▶ Stored with case ──▶ Human outcome recorded
                                          │
                     weekly job: compare AI decision vs actual outcome
                                          │
                     accuracy report per case type per rule
                                          │
                     if accuracy < threshold ──▶ flag rule for review
```

**Override mechanism — always available, always audited:**
- Any user with Supervisor+ role can override an AI decision at any time
- Override requires a reason (required field — not optional)
- Override stored: `{user_id, original_ai_decision, override_decision, reason, timestamp}`
- Override rate tracked: if >15% of decisions for a rule are overridden over 30 days → CloudWatch alarm fires → `AIRoutingOverrideRate` metric → model review triggered

**Shadow mode for new routing models:**
- New model runs in parallel, records `shadow_decisions` without acting
- Accuracy compared against live model for 2 weeks
- Promoted manually by a supervisor — no silent model replacement

**Confidence threshold gates (configurable per case type):**
```
confidence >= 0.85  → AI acts automatically
confidence 0.70–0.84 → AI suggests, supervisor sees flag on case
confidence < 0.70   → AI draft placed in human review queue
```

---

### Q2: Where is human judgment required before an AI-draft reply goes out?

Human gates are defined in `case_type_configs.human_approval_required_for[]` — a per-case-type configuration, not hardcoded. Gates apply to any action in that list regardless of confidence score.

**Mandatory human review triggers:**

| Trigger | Why |
|---|---|
| `action_type IN human_approval_required_for` | Per-case-type config: e.g. all "external_reply" actions for Compliance Review cases |
| `confidence_score < case_type.confidence_threshold` | AI is uncertain — human must decide |
| `case.tags CONTAINS ('legal', 'vip', 'sensitive', 'compliance')` | High-stakes cases never go out without review |
| First interaction with a new client | Human sets the tone; AI hasn't learned this client yet |
| AI decision deviates from last 5 similar-case outcomes by >2 standard deviations | Anomaly detection — flag for review |

**Gate mechanics:**
```
AI produces draft ──▶ gate check
                           │
              gate fires ──▶ placed in pending_human_review queue
                           │            │
                           │      assigned reviewer
                           │      has N hours (configurable)
                           │            │
                           │      APPROVE ──▶ send (edit diff stored → accuracy credit)
                           │      REJECT  ──▶ return to case with note
                           │      EDIT    ──▶ send edited version (edit diff stored → training signal)
                           │
              no gate ──▶ AI acts, action logged with ai_acted=true
                                   │
                              any user can flag post-hoc ──▶ creates override record
```

**Human review queue depth** is a CloudWatch metric. When it exceeds threshold, an alarm fires to prevent reviewers from being silently overloaded.

---

### Q3: How do you model many case types without a rigid, brittle workflow engine?

**State machines as data, evaluated by a pure function.** There is no BPMN engine, no Camunda, no hardcoded state transition maps.

The state machine evaluator is:
```typescript
evaluate(currentState: string, event: CaseEvent, config: CaseTypeConfig): TransitionResult
```

`CaseTypeConfig` is a DB record. It contains:
```json
{
  "type_id": "compliance-review",
  "states": ["intake", "assigned", "evidence-collection", "legal-review",
             "draft-report", "client-review", "approved", "closed"],
  "transitions": [
    {
      "from": "intake",
      "to": "assigned",
      "conditions": [{"field": "owner_id", "operator": "is_set"}],
      "allowed_roles": ["supervisor", "admin"],
      "side_effects": ["emit:sla.start", "emit:notification.assignment"]
    }
  ],
  "required_fields": ["client_id", "engagement_type", "priority"],
  "sla_profile_id": "compliance-7day",
  "human_approval_required_for": ["external_reply", "close", "escalate"]
}
```

**Adding a new case type = INSERT one row. Zero code changes. Zero deployments.**

**Why this beats a workflow engine:**
- Workflow engines (Camunda, Activiti) are correct for sequential batch processes. Case management is *ad-hoc* — a case can skip states, revisit states, have parallel threads. Data-driven state machines handle this; BPMN diagrams become maintenance debt.
- Transitions are validated by a JSON Schema before saving — same safety guarantees as compile-time checks, without coupling to code.
- Event sourcing: `case_events` is the source of truth. Current state = replay of events. If a transition rule changes, old cases stay on their current state; the new logic applies only to future transitions.

---

### Q4: How do you enforce least-privilege access across teams and clients?

Three independent enforcement layers — a request must pass all three.

**Layer 1 — Network (AWS)**
```
Internet ──▶ WAF ──▶ ALB (public subnet)
                      │
                 App servers (private subnet — no public IP)
                      │
              Security groups: app can reach DB:5432 and cache:6379 only
              DB subnet: no internet route at all
```

**Layer 2 — AWS IAM (per-service task roles)**
```
app-server task role      → SQS publish, S3 read/write, CloudWatch metrics
sla-worker task role      → SQS consume/publish only
notification-worker role  → SQS consume, SES send (scoped to sender address)
kb-indexer task role      → SQS consume only
```
No task can read another service's secrets. Secrets Manager paths are scoped:
`/prod/app-server/*` — only `app-server` task role has `secretsmanager:GetSecretValue` on this path.

**Layer 3 — PostgreSQL Row-Level Security (data isolation)**

Every query is automatically scoped to the calling tenant and team. No application-level `WHERE tenant_id = ?` required — the DB enforces it.

```sql
-- Set at connection open by the connection pool
SET app.current_tenant = 'tenant_acme';
SET app.current_team   = 'team_investigations';

-- Policy: case workers see only their team's cases by default
CREATE POLICY cases_team_isolation ON cases
  USING (
    tenant_id = current_setting('app.current_tenant')::uuid
    AND (
      current_setting('app.current_role') IN ('admin', 'supervisor')
      OR team_id = current_setting('app.current_team')::uuid
    )
  );
```

**Role permission matrix enforced at API middleware:**

| Permission | Admin | Supervisor | Case Worker | Read-Only |
|---|---|---|---|---|
| View all team cases | ✓ | ✓ | Own only | ✓ |
| Reassign cases | ✓ | ✓ | — | — |
| Override AI decision | ✓ | ✓ | — | — |
| Publish KB articles | ✓ | ✓ | Draft only | — |
| Configure SLA profiles | ✓ | — | — | — |
| View audit logs | ✓ | Own team | — | — |

---

### Q5: How does a new case type or team onboard without re-architecting?

**The answer is: configuration, not deployment.**

**Onboarding a new case type (zero infrastructure changes, zero deployments):**
1. Admin opens the Case Type Builder in the admin UI
2. Defines: name, states, transitions, required fields, SLA profile, routing rules, human gate config
3. Config validated against JSON Schema — errors surfaced in UI before save
4. INSERT into `case_type_configs` — immediately available for intake
5. SLA engine reads config dynamically — no restart, no code change
6. KB indexer picks up new case type automatically — same index, additional facet
7. Dashboard includes new type in portfolio view automatically

**Onboarding a new team (zero infrastructure changes):**
1. Admin creates team: `{name, tenant_id, members[], case_type_access[], sla_profile_id}`
2. Members' app roles scoped via RBAC — users authenticate through the app, not direct AWS
3. PostgreSQL RLS policies use `current_setting('app.current_team')` — no new policies needed
4. SLA profiles assigned at team level — inherited by all cases under that team
5. Dashboard auto-includes team cases in workload view

**Onboarding a new client (zero infrastructure changes):**
1. Create client record: `{name, tier, team_id, sla_profile_id, custom_routing_rules[]}`
2. Client-tier overrides applied by the routing engine automatically
3. No separate infrastructure per client — all tenants share the same multi-tenant cluster

**When DOES new infrastructure get created?**
Only when genuinely new infrastructure requirements arise — a new external integration requiring a dedicated VPC endpoint, a video-conferencing service, a data warehouse for analytics. Routine business operations (new case type, team, client) are purely operational config changes, not infrastructure events.

---

## Business Overview

| Problem | Solution |
|---|---|
| Cases tracked in email/spreadsheets | Centralized Case Registry with structured records |
| Manual, inconsistent intake | Guided intake + auto-classification engine |
| No clear ownership or status | Assignment engine + live status board |
| No single case history | Immutable timeline/audit log per case |
| SLAs & deadlines missed | SLA Engine with breach alerts + escalation rules |
| Late escalations | Risk scoring + proactive escalation triggers |
| Knowledge not captured/reused | Resolution Knowledge Base with AI-assisted suggestions |
| No portfolio/workload view | Executive Dashboard + workload analytics |

---

## AWS Infrastructure Architecture

```
╔══════════════════════════════════════════════════════════════════════════════════╗
║                          AWS INFRASTRUCTURE                                      ║
║                     Region: us-east-1  (3 Availability Zones)                   ║
║                                                                                  ║
║  ┌─────────────────────────────────────────────────────────────────────────────┐ ║
║  │  GLOBAL EDGE                                                                │ ║
║  │  Route 53 (DNS + health checks) ──▶ CloudFront (CDN + DDoS) ──▶ WAF v2    │ ║
║  └────────────────────────────────────────┬────────────────────────────────────┘ ║
║                                            │ HTTPS :443                          ║
║  ┌─────────────────────────────────────────▼────────────────────────────────────┐ ║
║  │  VPC  10.0.0.0/16                                                           │ ║
║  │                                                                              │ ║
║  │  PUBLIC SUBNETS  (10.0.0.0/24, 10.0.1.0/24, 10.0.2.0/24)                  │ ║
║  │  ┌───────────────────────────────────────────────────────────────────────┐  │ ║
║  │  │  Application Load Balancer (multi-AZ)                                 │  │ ║
║  │  │  • Listener :443 HTTPS → Blue/Green TG (CodeDeploy-managed)          │  │ ║
║  │  │  • Listener :8443 HTTPS → Test TG (canary validation)                │  │ ║
║  │  │  • Listener :80 → HTTP 301 redirect to HTTPS                         │  │ ║
║  │  │  • Access logs → S3 bucket (90-day retention)                        │  │ ║
║  │  └────────────────────────────┬──────────────────────────────────────────┘  │ ║
║  │                               │                                              │ ║
║  │       NAT GW (AZ-a)  NAT GW (AZ-b)  NAT GW (AZ-c)  ← one per AZ           │ ║
║  │                                                                              │ ║
║  │  PRIVATE SUBNETS  (10.0.10.0/24, 10.0.11.0/24, 10.0.12.0/24)              │ ║
║  │  ┌───────────────────────────────────────────────────────────────────────┐  │ ║
║  │  │  ECS FARGATE CLUSTER                                                  │  │ ║
║  │  │                                                                       │  │ ║
║  │  │  ┌─────────────────────┐  ┌─────────────────────┐                   │  │ ║
║  │  │  │  app-server         │  │  app-server         │  ... (3–30 tasks) │  │ ║
║  │  │  │  Next.js :3000      │  │  Next.js :3000      │                   │  │ ║
║  │  │  │  FARGATE (2vCPU/4G) │  │  FARGATE (2vCPU/4G) │  HPA: CPU+RPS    │  │ ║
║  │  │  └─────────────────────┘  └─────────────────────┘                   │  │ ║
║  │  │                                                                       │  │ ║
║  │  │  ┌─────────────────┐  ┌──────────────────────┐  ┌────────────────┐  │  │ ║
║  │  │  │  sla-worker     │  │  notification-worker │  │  kb-indexer    │  │  │ ║
║  │  │  │  FARGATE SPOT   │  │  FARGATE SPOT        │  │  FARGATE SPOT  │  │  │ ║
║  │  │  │  HPA: SQS depth │  │  HPA: SQS depth      │  │  1 task        │  │  │ ║
║  │  │  └─────────────────┘  └──────────────────────┘  └────────────────┘  │  │ ║
║  │  └───────────────────────────────────────────────────────────────────────┘  │ ║
║  │                                │                                             │ ║
║  │       ┌────────────────────────▼──────────────────────────────────┐         │ ║
║  │       │  SQS QUEUES  (KMS-encrypted, long polling, DLQ on all)    │         │ ║
║  │       │  sla-checks | notifications | kb-indexing | escalations   │         │ ║
║  │       │  audit-events | email-dispatch  (all with dead-letter Q)  │         │ ║
║  │       └───────────────────────────────────────────────────────────┘         │ ║
║  │                                                                              │ ║
║  │  DATABASE SUBNETS  (10.0.20.0/24, 10.0.21.0/24, 10.0.22.0/24)             │ ║
║  │  ┌──────────────────────────────────────────────────────────────────────┐   │ ║
║  │  │  RDS PostgreSQL 15                                                   │   │ ║
║  │  │  ┌──────────────────┐  streaming  ┌──────────────────┐              │   │ ║
║  │  │  │  Primary (R/W)   │ ──────────▶ │  Read Replica 1  │  (same-AZ)  │   │ ║
║  │  │  │  Multi-AZ        │             └──────────────────┘              │   │ ║
║  │  │  │  r6g.xlarge      │ ──────────▶ ┌──────────────────┐             │   │ ║
║  │  │  │  KMS encrypted   │             │  Read Replica 2  │  (cross-AZ) │   │ ║
║  │  │  │  PI + Enhanced   │             └──────────────────┘             │   │ ║
║  │  │  │  Monitoring      │  RPO < 5min  RTO < 30min                     │   │ ║
║  │  │  └──────────────────┘                                               │   │ ║
║  │  │                                                                      │   │ ║
║  │  │  ElastiCache Redis 7  (cluster mode: 2 shards × 2 replicas)        │   │ ║
║  │  │  ┌──────────────┐  ┌──────────────┐  Multi-AZ  TLS  KMS encrypted │   │ ║
║  │  │  │  Shard 1     │  │  Shard 2     │  Session cache, job queues,   │   │ ║
║  │  │  │  + 2 replicas│  │  + 2 replicas│  rate-limit counters, Pub/Sub │   │ ║
║  │  │  └──────────────┘  └──────────────┘                                │   │ ║
║  │  └──────────────────────────────────────────────────────────────────────┘   │ ║
║  │                                                                              │ ║
║  └──────────────────────────────────────────────────────────────────────────────┘ ║
║                                                                                  ║
║  SUPPORTING SERVICES (outside VPC)                                               ║
║  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────────┐    ║
║  │  ECR         │  │  Secrets Mgr │  │  S3          │  │  CloudWatch      │    ║
║  │  (4 repos)   │  │  (KMS-enc'd) │  │  Attachments │  │  Logs/Metrics/   │    ║
║  │  Scan on push│  │  per-service │  │  + Artifacts │  │  Alarms/X-Ray    │    ║
║  └──────────────┘  └──────────────┘  └──────────────┘  └──────────────────┘    ║
║                                                                                  ║
║  CI/CD PIPELINE                                                                  ║
║  GitHub ──▶ GitHub Actions (OIDC, no long-lived keys)                           ║
║          ├── CI: test → lint → typecheck → integration → security scan          ║
║          ├── Build: docker build → ECR push → Trivy scan                        ║
║          ├── Deploy staging: DB migrate → CodeDeploy Blue/Green (AllAtOnce)     ║
║          ├── HUMAN APPROVAL GATE (GitHub Environment: production)               ║
║          └── Deploy prod: DB migrate → CodeDeploy Canary10%5min → verify → SNS ║
╚══════════════════════════════════════════════════════════════════════════════════╝
```

### Terraform Module Structure

```
terraform/
├── modules/                     # Reusable modules — environment-agnostic
│   ├── vpc/                     # VPC, subnets, NAT GWs, security groups, flow logs
│   ├── rds/                     # PostgreSQL primary + read replicas, KMS, alarms
│   ├── elasticache/             # Redis cluster, KMS, auth token, alarms
│   ├── ecs/                     # Fargate cluster + 4 service task definitions
│   ├── alb/                     # ALB, blue/green target groups, ACM cert, S3 logs
│   ├── iam/                     # Per-service task roles, GitHub OIDC, CodeDeploy
│   ├── secrets/                 # Secrets Manager, KMS keys, S3 buckets
│   ├── monitoring/              # CloudWatch dashboards, alarms, SNS topics
│   ├── autoscaling/             # ECS HPA (CPU/RPS/queue-depth), scheduled scale-to-zero
│   ├── cicd/                    # ECR repos, CodeDeploy blue/green, event notifications
│   ├── waf/                     # WAF v2 ACL, rate limits, managed rule groups
│   └── sqs/                     # 6 queues + DLQ, KMS, TLS-only access policy
│
└── environments/
    ├── staging/                 # 2 AZ, t-class instances, scale-to-zero, no deletion protection
    └── production/              # 3 AZ, r6g instances, multi-AZ, canary deploys, deletion protection
```

### Staging vs Production Differences

| Configuration | Staging | Production |
|---|---|---|
| Availability zones | 2 | 3 |
| RDS instance | db.t3.medium | db.r6g.xlarge |
| RDS Multi-AZ | No | Yes |
| Read replicas | 1 | 2 |
| Redis node type | cache.t3.micro | cache.r6g.large |
| Redis shards | 1 | 2 |
| ECS app desired | 1 | 3 |
| App min capacity | 0 (scale to zero) | 3 (never below 1/AZ) |
| Scheduled scaling | Yes (off evenings) | No (24/7) |
| CodeDeploy strategy | AllAtOnce | Canary10% × 5min |
| Deletion protection | Disabled | Enabled |
| Backup retention | 3 days | 14 days |
| WAF rate limit/IP | 5,000 req/5min | 2,000 req/5min |

---

## System Architecture

### High-Level Architecture

```
╔══════════════════════════════════════════════════════════════════════════════╗
║                          CLIENT LAYER                                        ║
║                                                                              ║
║   ┌─────────────────┐   ┌─────────────────┐   ┌─────────────────┐          ║
║   │   Web Browser   │   │   Mobile PWA    │   │  API Consumers  │          ║
║   │  (Next.js SSR)  │   │  (Responsive)   │   │  (3rd Party)    │          ║
║   └────────┬────────┘   └────────┬────────┘   └────────┬────────┘          ║
╚════════════╪════════════════════╪════════════════════╪═══════════════════════╝
             │                    │                    │
             ▼                    ▼                    ▼
╔══════════════════════════════════════════════════════════════════════════════╗
║                        EDGE / CDN LAYER                                      ║
║                                                                              ║
║   ┌──────────────────────────────────────────────────────────────────────┐  ║
║   │          CDN  (Vercel Edge / CloudFront / Azure Front Door)          │  ║
║   │          • Static asset caching    • DDoS protection                 │  ║
║   │          • TLS/SSL termination     • Geo-routing                     │  ║
║   │          • Bot filtering           • Edge caching (HTML/API)         │  ║
║   └──────────────────────────────┬───────────────────────────────────────┘  ║
╚═══════════════════════════════════╪══════════════════════════════════════════╝
                                    │
                                    ▼
╔══════════════════════════════════════════════════════════════════════════════╗
║                     API GATEWAY / LOAD BALANCER                              ║
║                                                                              ║
║   ┌──────────────────────────────────────────────────────────────────────┐  ║
║   │       API Gateway  (NGINX / AWS ALB / Azure Application Gateway)     │  ║
║   │       • Rate limiting (per IP, per user, per tenant)                 │  ║
║   │       • Request routing & path-based load balancing                  │  ║
║   │       • Auth token validation at edge                                │  ║
║   │       • Circuit breaker (trip at 50% error rate / 5s window)         │  ║
║   │       • Request/response logging → Log Aggregator                    │  ║
║   └───────┬───────────────────────────────────────────────────┬──────────┘  ║
╚═══════════╪═══════════════════════════════════════════════════╪═════════════╝
            │                                                   │
            ▼                                                   ▼
╔══════════════════════════════════════════════════════════════════════════════╗
║                       APPLICATION LAYER                                      ║
║                      (Horizontally Scalable)                                 ║
║                                                                              ║
║   ┌─────────────────┐   ┌─────────────────┐   ┌─────────────────┐          ║
║   │  App Server #1  │   │  App Server #2  │   │  App Server #N  │          ║
║   │  Next.js 14     │   │  Next.js 14     │   │  Next.js 14     │          ║
║   │  + tRPC API     │   │  + tRPC API     │   │  + tRPC API     │  ←─ auto ║
║   │  Port: 3000     │   │  Port: 3000     │   │  Port: 3000     │   scale  ║
║   └────────┬────────┘   └────────┬────────┘   └────────┬────────┘          ║
║            │                     │                      │                   ║
║   ┌─────────────────┐   ┌─────────────────┐             │                   ║
║   │  SSE / WS       │   │  Background     │             │                   ║
║   │  Real-time      │   │  Job Workers    │             │                   ║
║   │  Server         │   │  (SLA, Notif,   │             │                   ║
║   │  (live updates) │   │   KB indexing)  │             │                   ║
║   └────────┬────────┘   └────────┬────────┘             │                   ║
╚════════════╪════════════════════╪══════════════════════╪═══════════════════╝
             │                    │                       │
             └────────────────────┼───────────────────────┘
                                  │
                                  ▼
╔══════════════════════════════════════════════════════════════════════════════╗
║                        MESSAGE BUS / QUEUE                                   ║
║                                                                              ║
║   ┌──────────────────────────────────────────────────────────────────────┐  ║
║   │            Redis Streams / RabbitMQ / Azure Service Bus              │  ║
║   │                                                                      │  ║
║   │   Queue: sla-checks     Queue: notifications    Queue: kb-indexing   │  ║
║   │   Queue: escalations    Queue: email-dispatch   Queue: audit-events  │  ║
║   └───────┬──────────────────────────────────────────────────┬───────────┘  ║
╚═══════════╪══════════════════════════════════════════════════╪══════════════╝
            │                                                  │
            ▼                                                  ▼
╔══════════════════════════════════════════════════════════════════════════════╗
║                       INTERNAL SERVICES LAYER                                ║
║                                                                              ║
║  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐       ║
║  │ Case Service │ │  SLA Engine  │ │  Notif.      │ │  Knowledge   │       ║
║  │              │ │              │ │  Service     │ │  Base Svc    │       ║
║  │ • CRUD       │ │ • Countdown  │ │              │ │              │       ║
║  │ • Assignment │ │ • Breach det.│ │ • Email      │ │ • Indexing   │       ║
║  │ • Timeline   │ │ • Escalation │ │ • In-app     │ │ • Search     │       ║
║  │ • Triage     │ │   triggers   │ │ • Webhooks   │ │ • Suggest    │       ║
║  └──────┬───────┘ └──────┬───────┘ └──────┬───────┘ └──────┬───────┘       ║
║         │                │                │                │                ║
║  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐        │               ║
║  │ Auth Service │ │ Search Svc   │ │ Audit Svc    │        │               ║
║  │              │ │              │ │              │        │               ║
║  │ • JWT        │ │ • Full-text  │ │ • Immutable  │        │               ║
║  │ • RBAC       │ │ • Faceted    │ │   event log  │        │               ║
║  │ • Sessions   │ │ • Ranking    │ │ • Compliance │        │               ║
║  └──────┬───────┘ └──────┬───────┘ └──────┬───────┘        │               ║
╚═════════╪═══════════════╪════════════════╪════════════════╪════════════════╝
          │               │                │                │
          └───────────────┴────────────────┴────────────────┘
                                           │
                                           ▼
╔══════════════════════════════════════════════════════════════════════════════╗
║                           DATA LAYER                                         ║
║                                                                              ║
║  ┌──────────────────────────┐  ┌──────────────┐  ┌────────────────────┐    ║
║  │     PostgreSQL           │  │    Redis     │  │  Object Storage    │    ║
║  │                          │  │              │  │  (S3 / Blob)       │    ║
║  │  ┌──────────────────┐   │  │ • Session    │  │                    │    ║
║  │  │  Primary (R/W)   │   │  │   cache      │  │ • Attachments      │    ║
║  │  └────────┬─────────┘   │  │ • Query      │  │ • Exports          │    ║
║  │           │ streaming   │  │   cache      │  │ • KB documents     │    ║
║  │           │ replication │  │ • Pub/Sub    │  │ • Audit archives   │    ║
║  │  ┌────────▼─────────┐   │  │   (SSE)      │  │                    │    ║
║  │  │  Read Replica 1  │   │  │ • Rate limit │  │ CDN-backed,        │    ║
║  │  └──────────────────┘   │  │   counters   │  │ versioned,         │    ║
║  │  ┌──────────────────┐   │  │ • Job queues │  │ encrypted at rest  │    ║
║  │  │  Read Replica 2  │   │  └──────────────┘  └────────────────────┘    ║
║  │  └──────────────────┘   │                                               ║
║  └──────────────────────────┘  ┌────────────────────────────────────────┐  ║
║                                 │   Search Index (PostgreSQL FTS         │  ║
║                                 │   or Elasticsearch for scale)          │  ║
║                                 │   • Case full-text search              │  ║
║                                 │   • KB article search + ranking        │  ║
║                                 └────────────────────────────────────────┘  ║
╚══════════════════════════════════════════════════════════════════════════════╝
```

---

### Request Flow (End-to-End)

```
  User Browser
      │
      │  HTTPS request
      ▼
  CDN Edge ──── cache hit? ──── YES ──▶ return cached response
      │
      │ cache miss
      ▼
  API Gateway
      │  validate JWT at edge
      │  apply rate limit
      │  route to upstream
      ▼
  App Server (least-connections)
      │
      ├── tRPC handler resolves
      │       │
      │       ├── Redis cache? ── HIT ──▶ return cached data
      │       │
      │       │ cache miss
      │       ▼
      │   PostgreSQL (read replica for queries, primary for writes)
      │       │
      │       ▼
      │   Prisma ORM (connection pool: 10–50 conns per server)
      │
      ├── Mutations emit domain events ──▶ Message Queue
      │                                        │
      │                                        ├──▶ SLA Engine Worker
      │                                        ├──▶ Notification Worker
      │                                        ├──▶ Audit Logger
      │                                        └──▶ KB Indexer
      │
      └── SSE channel pushes real-time update to all subscribed clients
```

---

### SLA Engine Flow

```
  ┌─────────────┐     event: case.created / case.status_changed
  │   App API   │ ──────────────────────────────────────────────▶ Queue
  └─────────────┘
                                                                     │
                                                                     ▼
                                                          ┌──────────────────┐
                                                          │  SLA Worker      │
                                                          │                  │
                                                          │ 1. Load SLA      │
                                                          │    profile       │
                                                          │ 2. Calculate     │
                                                          │    deadline      │
                                                          │ 3. Store in DB   │
                                                          │ 4. Schedule      │
                                                          │    check timers  │
                                                          └────────┬─────────┘
                                                                   │
                               ┌───────────────────────────────────┤
                               │                                   │
                               ▼ at 75% elapsed                   ▼ at breach
                   ┌───────────────────────┐         ┌────────────────────────┐
                   │  AT-RISK notification │         │  BREACH escalation     │
                   │  → Case Owner         │         │  → Supervisor          │
                   │  → Dashboard flag     │         │  → Director (chain)    │
                   └───────────────────────┘         │  → Case status update  │
                                                      └────────────────────────┘
```

---

### Escalation Chain

```
  Trigger Condition Met
  (SLA breach / client tier / no-activity / manual)
         │
         ▼
  Escalation Rule Engine
         │
         │  lookup configured chain for case type + priority
         ▼
  Level 1: Case Owner notified ─── no ack in N min ───▶ Level 2
                                                            │
                                              Supervisor notified
                                              Case flagged on dashboard
                                                            │
                                              no ack in N min ───▶ Level 3
                                                            │
                                                     Director notified
                                                     Case marked CRITICAL
                                                     Ticket logged in audit
```

---

## Component Reference

### Application Server (Next.js 14)

| Responsibility | Detail |
|---|---|
| SSR / SSG | Pages with real-time hydration via React Query |
| API layer | tRPC routers — fully type-safe end-to-end |
| Auth | NextAuth.js — JWT sessions, RBAC middleware |
| Real-time | Server-Sent Events (SSE) for dashboard live updates |
| Stateless | No local state — all state in DB/Redis — horizontally scalable |

### SLA Engine Worker

| Responsibility | Detail |
|---|---|
| Profile evaluation | Loads SLA config per case type (response time, resolution time) |
| Timer scheduling | Stores deadline + check schedule in DB, Redis sorted-set for fast lookup |
| Breach detection | Cron every 60s — compares `NOW()` against stored deadlines |
| Escalation dispatch | Publishes `escalation.triggered` event to queue |

### Notification Service

| Channel | Technology |
|---|---|
| Email | Nodemailer + SMTP / SendGrid / AWS SES |
| In-app | Redis Pub/Sub → SSE push to browser |
| Webhooks | HTTP POST to configured endpoints (3rd party tools) |
| Digest | Daily/weekly summary emails (scheduled job) |

### Knowledge Base Service

| Responsibility | Detail |
|---|---|
| Capture | On case resolution, structured form for root cause + resolution steps |
| Indexing | Full-text index on title, tags, body — updated async via queue |
| Search | Ranked results with snippet highlighting |
| Suggestions | "Similar cases" panel: searches KB on case title + type at open time |
| Governance | Draft → Pending Review → Published workflow before KB articles surface |

---

## Scalability Design

### Horizontal Scaling

```
                          Load Balancer
                               │
            ┌──────────────────┼──────────────────┐
            │                  │                  │
       App Server 1       App Server 2       App Server N
       (stateless)        (stateless)        (stateless)
            │                  │                  │
            └──────────────────┼──────────────────┘
                               │
                        Shared State
                     ┌─────────┴──────────┐
                  PostgreSQL           Redis
               (Primary + Replicas)  (Cluster mode)
```

- App servers are **fully stateless** — sessions in Redis, files in object storage
- Auto-scale horizontally: add/remove app server instances with zero downtime
- Read traffic routed to PostgreSQL **read replicas** — write traffic to primary only
- Redis **cluster mode** — partition by key hash, 3+ node cluster for HA

### Caching Strategy

| Layer | Cache | TTL | Invalidation |
|---|---|---|---|
| Edge (CDN) | Static assets | 1 year | Hash-based filenames |
| Edge (CDN) | API responses (public) | 60s | Surrogate-Key headers |
| App (Redis) | Dashboard aggregates | 30s | Event-driven invalidation |
| App (Redis) | Case list queries | 10s | Write-through on mutation |
| App (Redis) | User session | 24h | On logout / token refresh |
| App (Redis) | SLA deadlines | Until deadline | Updated on status change |
| DB (Postgres) | Query plan cache | Session | Auto |

### Database Connection Pooling

```
  App Server 1 ──┐
  App Server 2 ──┼──▶  PgBouncer / Prisma Pool  ──▶  PostgreSQL Primary
  App Server N ──┘      (max 50 conns per server         (max 200 conns)
                          pool, transaction mode)
```

- PgBouncer in **transaction pooling** mode — multiplexes thousands of app connections onto a small DB pool
- Prisma connection pool: 10 min / 50 max per server instance
- Read replicas receive all `SELECT` queries via Prisma `$replica()` client

---

## Resilience & Reliability

### Failure Modes & Mitigations

| Failure | Detection | Mitigation |
|---|---|---|
| App server crash | Load balancer health check (5s interval) | Traffic re-routed to healthy instances in <10s |
| PostgreSQL primary failure | Replication monitor | Automated failover to replica (promote) in <30s |
| Redis node failure | Redis Sentinel / Cluster heartbeat | Automatic node promotion; cluster re-shards |
| External email provider down | Delivery receipt timeout | Retry queue with exponential backoff (1m, 5m, 30m) |
| Queue worker crash | Heartbeat + dead-letter queue | Unacked messages re-queued after visibility timeout |
| Downstream webhook failure | HTTP 5xx / timeout | Retry up to 5× with jitter; alert on permanent failure |
| Search index lag | Queue depth metric | Degrade gracefully to DB full-text; alert ops |

### Circuit Breaker Pattern

```
  Service A ──▶ Circuit Breaker ──▶ Service B
                     │
              ┌──────┴───────┐
              │              │
           CLOSED          OPEN
        (normal flow)   (fail fast,
                         return fallback)
                              │
                         HALF-OPEN
                      (probe 1 request,
                       close on success)

  Trip condition: >50% error rate in 5-second rolling window
  Recovery probe: 1 request every 30 seconds
```

Applied to: external email provider, webhook delivery, search index writes

### Retry Policy

```
  Failed job enters retry queue:

  Attempt 1 ──▶ fail ──▶ wait 1 min  ──▶ Attempt 2
  Attempt 2 ──▶ fail ──▶ wait 5 min  ──▶ Attempt 3
  Attempt 3 ──▶ fail ──▶ wait 30 min ──▶ Attempt 4
  Attempt 4 ──▶ fail ──▶ wait 2 hrs  ──▶ Attempt 5
  Attempt 5 ──▶ fail ──▶ Dead Letter Queue + Alert
```

### Database Reliability

```
  ┌─────────────────────────────────────────────────────┐
  │                  PostgreSQL Cluster                  │
  │                                                     │
  │  ┌─────────────────┐     streaming replication      │
  │  │  Primary (R/W)  │ ──────────────────────────▶   │
  │  │  Region: US-E   │                               │
  │  └─────────────────┘  ┌──────────────────────────┐ │
  │                        │  Read Replica 1 (R)      │ │
  │                        │  Region: US-E (same AZ)  │ │
  │                        └──────────────────────────┘ │
  │                        ┌──────────────────────────┐ │
  │                        │  Read Replica 2 (R)      │ │
  │                        │  Region: US-W (DR)       │ │
  │                        └──────────────────────────┘ │
  │                                                     │
  │  Backups: Continuous WAL archiving + daily snapshot │
  │  RPO: < 5 minutes    RTO: < 30 minutes             │
  └─────────────────────────────────────────────────────┘
```

### Health Check Endpoints

| Endpoint | Checks |
|---|---|
| `GET /api/health/live` | Process is alive (Kubernetes liveness probe) |
| `GET /api/health/ready` | DB connection, Redis connection, queue reachable (readiness probe) |
| `GET /api/health/deep` | All dependencies + latency metrics (ops/monitoring use) |

---

## Monitoring & Observability

### Observability Stack

```
╔══════════════════════════════════════════════════════════════════════════════╗
║                     OBSERVABILITY PLATFORM                                   ║
║                                                                              ║
║  ┌────────────────────────────────────────────────────────────────────────┐ ║
║  │                        DATA COLLECTION                                 │ ║
║  │                                                                        │ ║
║  │  App Servers ──▶ OpenTelemetry SDK ──▶ OTel Collector                 │ ║
║  │  DB / Redis  ──▶ Prometheus exporters ──▶ Prometheus                  │ ║
║  │  App Servers ──▶ Structured JSON logs ──▶ Loki / ELK                  │ ║
║  │  Browser     ──▶ Sentry SDK ──▶ Sentry Cloud                          │ ║
║  └────────────────────────────────────────────────────────────────────────┘ ║
║                                                                              ║
║  ┌────────────────────────────────────────────────────────────────────────┐ ║
║  │                         STORAGE & QUERY                                │ ║
║  │                                                                        │ ║
║  │   Prometheus TSDB          Loki / Elasticsearch      Tempo             │ ║
║  │   (metrics)                (logs)                    (traces)          │ ║
║  └────────────────────────────────────────────────────────────────────────┘ ║
║                                                                              ║
║  ┌────────────────────────────────────────────────────────────────────────┐ ║
║  │                       VISUALIZATION & ALERTING                         │ ║
║  │                                                                        │ ║
║  │   ┌──────────────┐   ┌────────────────┐   ┌───────────────────────┐  │ ║
║  │   │   Grafana    │   │  AlertManager  │   │  Sentry (errors +     │  │ ║
║  │   │  Dashboards  │   │  (PagerDuty /  │   │   performance)        │  │ ║
║  │   │              │   │   Slack / SMS) │   │                       │  │ ║
║  │   └──────────────┘   └────────────────┘   └───────────────────────┘  │ ║
║  └────────────────────────────────────────────────────────────────────────┘ ║
╚══════════════════════════════════════════════════════════════════════════════╝
```

### The Three Pillars

#### 1. Metrics (Prometheus + Grafana)

| Dashboard | Key Metrics |
|---|---|
| **System Health** | CPU, memory, network I/O per server instance |
| **Application** | Request rate (RPS), p50/p95/p99 latency, error rate |
| **Business** | Cases created/hr, SLA compliance %, escalation rate |
| **Database** | Query latency, connections used, replication lag |
| **Cache** | Redis hit rate, eviction rate, memory usage |
| **Queues** | Queue depth, consumer lag, dead-letter count |
| **SLA Engine** | Checks/min, breaches triggered, escalations fired |

#### 2. Logs (Loki / ELK Stack)

```json
// Structured log format — every log line is queryable JSON
{
  "timestamp": "2026-12-11T10:23:45.123Z",
  "level": "info",
  "service": "case-service",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
  "spanId": "00f067aa0ba902b7",
  "userId": "usr_01HXYZ",
  "tenantId": "tenant_acme",
  "action": "case.status_changed",
  "caseId": "case_01HABC",
  "fromStatus": "triaged",
  "toStatus": "in_progress",
  "durationMs": 42
}
```

Log levels: `ERROR` (alerts immediately) → `WARN` (review daily) → `INFO` (audit trail) → `DEBUG` (dev only, off in prod)

#### 3. Traces (OpenTelemetry + Tempo)

```
Trace: POST /api/trpc/case.updateStatus
│
├── [2ms]  Auth middleware: JWT validation
├── [1ms]  Rate limit check (Redis)
├── [38ms] DB: UPDATE cases SET status = $1 WHERE id = $2
├── [3ms]  DB: INSERT INTO case_events ...
├── [1ms]  Redis: invalidate cache key
└── [4ms]  Queue: publish case.status_changed event
           │
           └── [async] SLA Worker: recalculate deadline
               └── [async] Notification Worker: dispatch in-app alert

Total: 49ms (p95 target: <200ms)
```

### Alert Runbooks

| Alert | Threshold | Severity | Response |
|---|---|---|---|
| `HighErrorRate` | >1% 5xx over 5min | P1 — Page | Check app logs, roll back last deploy |
| `HighLatency` | p95 >500ms over 10min | P2 — Slack | Check DB query plans, Redis hit rate |
| `DatabaseReplicationLag` | >30s | P1 — Page | Check replica health, potential failover |
| `QueueBacklog` | >500 msgs in any queue | P2 — Slack | Scale queue workers, check consumer errors |
| `SLAEngineDown` | 0 SLA checks in 5min | P1 — Page | Restart SLA worker, check queue connectivity |
| `CacheHitRateDropped` | <60% hit rate | P3 — Ticket | Review cache invalidation logic |
| `DiskUsageHigh` | >80% | P2 — Slack | Archive old audit logs, expand volume |
| `DeadLetterQueueGrowing` | >10 msgs | P2 — Slack | Investigate failed job payloads |

### Slack Alerting (as built)

The SLA worker posts SLA breaches and its own health incidents to a Slack channel, routed by severity from the table above.

| Incident | Detected by | Severity | Slack |
|---|---|---|---|
| SLA check fails (`SLAEngineDown`) | Worker, when `runSlaCheck` throws | P1 | Posted with `<!channel>` |
| Email dead-letter backlog above 10 (`DeadLetterQueueGrowing`) | Worker, after each email dispatch | P2 | Posted, no mention |
| Email dispatch throws | Worker | P2 | Posted, no mention |
| Customer case SLA breached (first response or resolution overdue) | Worker, sweeping breached cases each run | P2 (P1 if the case priority is Critical) | Posted; P1 with `<!channel>` |
| Any P3 | — | P3 | Not posted (ticketing not built; logged only) |

- Each incident is posted once when it opens, once more if it escalates to a higher severity, and once when it resolves.
- Enable by setting `SLACK_WEBHOOK_URL` to a Slack incoming-webhook URL. Without it, incidents are logged as `incident (Slack not configured)`.
- Breach posts show the case number, client, type, priority and the missed deadline. They do not include the case title or description.
- A breach is posted once. It is recorded as posted only after Slack accepts the message, so a failed post is retried on the next run.
- Messages carry only the first line of the error, so no code excerpts or file paths are posted.
- Open-incident state is in memory. After a worker restart, an ongoing incident is posted again once.

### Uptime SLA Targets

| Service Tier | Availability Target | Max Downtime/Month |
|---|---|---|
| Core Case Management | 99.9% | 43 minutes |
| Dashboard & Reporting | 99.5% | 3.6 hours |
| Knowledge Base | 99.5% | 3.6 hours |
| Notification Delivery | 99.0% | 7.3 hours |

---

## Data Architecture

### Core Schema

```
┌─────────────────┐       ┌──────────────────────┐
│     clients     │       │        cases          │
├─────────────────┤       ├──────────────────────┤
│ id (PK)         │◀──┐   │ id (PK)              │
│ name            │   └───│ client_id (FK)        │
│ tier            │       │ type                 │
│ sla_profile_id  │       │ status               │
│ created_at      │       │ priority             │
└─────────────────┘       │ owner_id (FK→users)  │
                          │ created_at           │
                          │ due_at               │
                          │ resolved_at          │
                          └──────────┬───────────┘
                                     │
              ┌──────────────────────┼────────────────────────┐
              │                      │                        │
   ┌──────────▼──────────┐  ┌────────▼────────┐  ┌──────────▼──────────┐
   │    case_events      │  │   sla_tracking  │  │  case_assignments   │
   ├─────────────────────┤  ├─────────────────┤  ├─────────────────────┤
   │ id (PK)             │  │ id (PK)         │  │ id (PK)             │
   │ case_id (FK)        │  │ case_id (FK)    │  │ case_id (FK)        │
   │ actor_id (FK→users) │  │ profile_id (FK) │  │ user_id (FK→users)  │
   │ event_type          │  │ response_due    │  │ role                │
   │ payload (JSONB)     │  │ resolution_due  │  │ assigned_at         │
   │ created_at          │  │ status          │  │ assigned_by (FK)    │
   └─────────────────────┘  │ breached_at     │  └─────────────────────┘
                             └─────────────────┘

   ┌─────────────────────────────────────────────┐
   │              kb_articles                    │
   ├─────────────────────────────────────────────┤
   │ id (PK)                                     │
   │ source_case_id (FK→cases)                   │
   │ title                                       │
   │ root_cause                                  │
   │ resolution_steps                            │
   │ tags (TEXT[])                               │
   │ status  (draft|review|published)            │
   │ author_id (FK→users)                        │
   │ search_vector (TSVECTOR)  ← FTS index       │
   │ published_at                                │
   └─────────────────────────────────────────────┘
```

### Partitioning & Archiving

- `case_events` partitioned by `created_at` (monthly partitions) — events table grows unbounded; partitioning keeps queries fast
- Cases closed >2 years moved to `cases_archive` table (identical schema) via scheduled job
- Audit logs streamed to object storage (S3/Blob) in compressed NDJSON after 90 days
- PostgreSQL `pg_partman` manages partition creation/rotation automatically

---

## Security Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    SECURITY LAYERS                          │
│                                                             │
│  1. NETWORK        TLS 1.3 everywhere, no HTTP             │
│                    VPC private subnets for DB/cache         │
│                    Security groups: least-privilege         │
│                                                             │
│  2. AUTHENTICATION  JWT (RS256) — short-lived (15min)       │
│                    Refresh token rotation (7-day)           │
│                    MFA enforced for Admin/Supervisor roles  │
│                                                             │
│  3. AUTHORIZATION   RBAC enforced at API middleware layer   │
│                    Row-level tenant isolation in all queries │
│                    Audit log on all privileged actions      │
│                                                             │
│  4. DATA            Encryption at rest (AES-256)            │
│                    PII fields encrypted at column level     │
│                    Attachments encrypted in object storage  │
│                                                             │
│  5. APPLICATION     OWASP Top 10 mitigations               │
│                    Input validation via Zod at all borders  │
│                    SQL injection: Prisma parameterized only │
│                    XSS: CSP headers + React escaping        │
│                    CSRF: SameSite cookies + CSRF tokens     │
│                    Rate limiting per user + per IP          │
└─────────────────────────────────────────────────────────────┘
```

### Role Permissions Matrix

| Permission | Admin | Supervisor | Case Worker | Read-Only |
|---|---|---|---|---|
| Create cases | ✓ | ✓ | ✓ | — |
| View all cases | ✓ | ✓ | Own only | ✓ |
| Reassign cases | ✓ | ✓ | — | — |
| Close / resolve cases | ✓ | ✓ | ✓ | — |
| Publish KB articles | ✓ | ✓ | Draft only | — |
| View dashboards | ✓ | ✓ | Own workload | ✓ |
| Configure SLA profiles | ✓ | — | — | — |
| Manage users | ✓ | — | — | — |
| View audit logs | ✓ | ✓ (own team) | — | — |

---

## Infrastructure & Deployment

### Container Architecture (Docker / Kubernetes)

```
Kubernetes Cluster
│
├── Namespace: production
│   ├── Deployment: app-server         (replicas: 3–10, HPA on CPU/RPS)
│   ├── Deployment: sla-worker         (replicas: 2, HPA on queue depth)
│   ├── Deployment: notification-worker (replicas: 2)
│   ├── Deployment: kb-indexer         (replicas: 1)
│   ├── Service: app-server-svc        (ClusterIP)
│   ├── Ingress: app-ingress           (TLS, rate-limit annotations)
│   ├── ConfigMap: app-config
│   └── Secret: app-secrets            (sealed with Sealed Secrets / Vault)
│
├── Namespace: data
│   ├── StatefulSet: postgresql        (primary + replicas)
│   ├── StatefulSet: redis-cluster     (3 nodes)
│   └── PersistentVolumeClaims
│
└── Namespace: observability
    ├── Deployment: prometheus
    ├── Deployment: grafana
    ├── Deployment: loki
    ├── Deployment: tempo
    └── Deployment: alertmanager
```

### CI/CD Pipeline

```
  Developer push to feature branch
          │
          ▼
  GitHub Actions: CI
  ├── Type check (tsc --noEmit)
  ├── Lint (ESLint)
  ├── Unit tests (Vitest)
  ├── Integration tests (real DB via Docker Compose)
  └── Security scan (npm audit, Snyk)
          │
          │  all pass
          ▼
  Pull Request → Code Review
          │
          │  approved + merged to main
          ▼
  GitHub Actions: CD
  ├── Build Docker image
  ├── Push to container registry
  ├── Run database migrations (prisma migrate deploy)
  ├── Rolling deploy to Kubernetes (zero-downtime)
  ├── Smoke tests against production
  └── Notify Slack on success/failure
```

### Environment Strategy

| Environment | Purpose | DB | Scaling |
|---|---|---|---|
| `development` | Local dev | SQLite / local PG | Single process |
| `staging` | Pre-prod validation | Shared PG (non-prod) | 1 replica |
| `production` | Live traffic | PG cluster + replicas | Full auto-scale |

---

## Getting Started

### Prerequisites

- Node.js 20+
- Docker + Docker Compose
- PostgreSQL 15+
- Redis 7+

### Local Development

```bash
# Clone repository
git clone <repo-url>
cd enterprise-case-management

# Install dependencies
npm install

# Start infrastructure (PostgreSQL + Redis)
docker-compose up -d

# Configure environment
cp .env.example .env.local
# Edit .env.local with your database URL, Redis URL, auth secret

# Run database migrations
npx prisma migrate dev

# Seed development data
npx prisma db seed

# Start development server
npm run dev
```

### Environment Variables

```bash
# Database
DATABASE_URL="postgresql://user:pass@localhost:5432/casedb"
REDIS_URL="redis://localhost:6379"

# Auth
NEXTAUTH_SECRET="your-secret-here"
NEXTAUTH_URL="http://localhost:3000"

# Email (Nodemailer)
SMTP_HOST="smtp.example.com"
SMTP_PORT="587"
SMTP_USER="notifications@example.com"
SMTP_PASS="your-smtp-password"

# Object Storage
S3_BUCKET="case-attachments"
S3_REGION="us-east-1"
AWS_ACCESS_KEY_ID="..."
AWS_SECRET_ACCESS_KEY="..."

# Monitoring (optional for local dev)
SENTRY_DSN="..."
OTEL_EXPORTER_OTLP_ENDPOINT="http://localhost:4318"
```

### Key Scripts

```bash
npm run dev          # Development server (port 3000)
npm run build        # Production build
npm run start        # Start production server
npm run test         # Run unit tests (Vitest)
npm run test:e2e     # Run integration tests
npm run lint         # ESLint
npm run typecheck    # TypeScript check
npx prisma studio    # Visual DB browser
```

---

## Build Phases

| Phase | Scope | Status |
|---|---|---|
| **1 — Foundation** | Auth, DB schema, case CRUD, intake form, case detail + timeline | Built (unit, integration and API smoke tests passing) |
| **2 — SLA Engine** | SLA profiles, countdown, breach detection, escalation alerts | Built (unit, integration and API smoke tests passing) |
| **3 — Dashboard** | Portfolio view, aging report, workload, SLA health charts | Built (unit, integration and API smoke tests passing) |
| **4 — Knowledge Base** | Resolution capture, search, similar-case suggestions | Built (unit, integration and API smoke tests passing) |
| **5 — Admin & Notifications** | User/role management, rule builder, email alerts | Built (unit, integration and API smoke tests passing) |

---

## Technology Stack

### Used in the Build

**Application and UI**

| Technology | Version | Where | Why |
|---|---|---|---|
| Next.js (App Router) | 14.2 | `src/app/`, `src/middleware.ts` | One framework for server-rendered pages, API routes, middleware and the production build. Route groups share the signed-in layout. Typed routes catch broken links at compile time. |
| React | 18.3 | All UI | The component model Next.js uses. Client components are used only where state or charts need them. |
| TypeScript | 5.5 | Whole project | Strict mode with `noUncheckedIndexedAccess`. Types flow from the database schema through the API to the UI, so a mismatch fails the build, not a user. |
| Tailwind CSS | 3.4 | `globals.css`, `tailwind.config.ts` | Utility classes keep styling in the markup, with a few shared component classes (`.btn`, `.card`, `.field`). `@tailwindcss/forms` and `tailwindcss-animate` are loaded as plugins. |
| Recharts | 2.15 | `src/components/dashboard-charts.tsx` | Simple React charts for the dashboard. Every chart has a table alternative and animations are off, so the data reads the same for everyone. |
| TanStack Query | 5 | `src/app/providers.tsx` | Caching and background refetch. The unread-notification badge polls every 30 seconds through it. |
| react-hook-form + Zod resolver | 7 / 3 | `src/app/(app)/cases/new/page.tsx` | Form state for the new-case form. The same Zod schema validates in the browser and on the server. |

**API and data**

| Technology | Version | Where | Why |
|---|---|---|---|
| tRPC | 11 | `src/server/trpc.ts`, `src/server/routers/` | Typed procedures called from the UI with no code generation and no hand-written REST contracts. `protectedProcedure` enforces sign-in in one place. |
| superjson | 2 | tRPC transformer | Carries `Date` values across the wire. Without it, every date would need manual conversion. |
| Zod | 3 | `src/lib/*-rules.ts` | Input validation shared by client and server. Rule modules are pure, so they run in the browser and in unit tests without a database. |
| PostgreSQL | 15 | All persistent data | Transactions, conditional `UPDATE`s for optimistic concurrency (claims, status changes, SLA transitions), and built-in full-text search for the knowledge base. |
| Prisma | 5.22 | `prisma/schema.prisma`, `prisma/migrations/` | Typed queries from the schema, versioned SQL migrations, and `$executeRaw` for the `tsvector` column and GIN index that Prisma cannot model. |

**Auth and security**

| Technology | Version | Where | Why |
|---|---|---|---|
| NextAuth.js | 4 | `src/lib/auth.ts`, `/api/auth` | Credentials sign-in with JWT sessions. The role is stored in the token, so authorization checks need no database lookup per request. |
| bcryptjs | 2.4 | Password hashing | Pure JavaScript, so it installs without a native build step. Cost 12 for new users. |
| Content-Security-Policy and security headers | — | `next.config.mjs` | Set on every response to limit script injection and framing. |

**Notifications and workers**

| Technology | Version | Where | Why |
|---|---|---|---|
| Nodemailer | 7 | `src/server/email.ts` | Sends email over SMTP. Version 7 is required because `next-auth` declares a peer dependency on it; Nodemailer 10 fails installation. |
| Slack incoming webhooks | — | `src/server/slack.ts` | Posts SLA breaches and worker incidents to a channel with no extra SDK. |
| tsx | 4 | `npm run worker:sla` | Runs the TypeScript worker directly, so the worker shares source with the web app. |

**Tooling and delivery**

| Technology | Version | Where | Why |
|---|---|---|---|
| Vitest | 2.1 | `vitest.config.ts`, `*.test.ts` | Fast unit tests. Integration tests against a real PostgreSQL run in a separate config (`vitest.integration.config.ts`), so `npm test` needs no database. |
| @vitest/coverage-v8 | 2.1 | `npm run test -- --coverage` | Coverage reports from the same test runner. |
| ESLint (`next/core-web-vitals`) | 8 | `.eslintrc.json` | Next.js lint rules, including hook and image checks. |
| Docker Compose | — | `docker-compose.yml` | Runs PostgreSQL 15 and Redis 7 for local development. Not yet verified on this machine. |

### Removed Unused Packages

Thirty packages declared in `package.json` were not imported by any source file and have been removed. They were the AWS SDK clients, the Anthropic SDK and `ai`, `ioredis`, `winston`, the Radix UI primitives, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `@auth/prisma-adapter`, `date-fns`, `@trpc/next`, the Testing Library packages, `@vitejs/plugin-react` and `prettier`. Add them back when the feature that needs them is built. The features they were for (object storage, AI drafting, a Redis queue, structured logging) are still in the README spec and not yet built.

The `worker:notification` and `worker:kb` scripts pointed to files that do not exist and have been removed. The SLA worker (`npm run worker:sla`) is the only worker.

---

## Demo UI

After signing in, open **Demo** in the navigation (`/demo`). It is a guided tour of the seeded sample data:

| Step | Screen | What to look at |
|---|---|---|
| 1 | Dashboard (`/dashboard`) | KPIs, status and priority mix, aging, workload, SLA health |
| 2 | New case (`/cases/new`) | Case type selects the SLA profile; the clocks start on save |
| 3 | Cases (`/cases`) | Claim a case, change status, add notes; the timeline records each action |
| 4 | Case detail | SLA countdown: At risk at 75% of the window, Breached past the deadline |
| 5 | Knowledge base (`/kb`) | Capture a resolution as a draft; a supervisor publishes it |
| 6 | Notifications (`/notifications`) | SLA alerts with an unread count |
| 7 | Admin (`/admin`) | Users, roles, escalation rules, SLA profiles (admins only) |

The tour does not show credentials. Get the seeded sign-in details from whoever set up the environment. The seed password is weak and must be changed before real use.

---

## Architecture As Built

This diagram shows the services that exist in the code today. The full target design (CDN, AWS, Kubernetes, observability stack) is described in the sections above.

```mermaid
flowchart LR
    user(["Browser<br/>(staff user)"])

    subgraph app ["Next.js 14 App Server (src/)"]
        pages["Pages: login, dashboard, cases,<br/>kb, notifications, admin<br/>(App Router, route group app)"]
        auth["Auth service<br/>NextAuth v4, credentials,<br/>JWT sessions, /api/auth"]
        mw["Middleware<br/>protects /dashboard and /cases"]
        trpc["tRPC API service<br/>/api/trpc, superjson, Zod"]
        subgraph domain ["Domain services (src/server)"]
            cases["case-service"]
            sla["sla-engine<br/>(sync on every change)"]
            kbs["kb-service<br/>(drafts, review, publish, search)"]
            notif["notifications<br/>(in-app + email dispatch)"]
            adm["admin-service<br/>(users, rules, SLA profiles)"]
            dash["dashboard<br/>(portfolio metrics)"]
        end
        rules["Pure rule modules (src/lib)<br/>case-rules, sla, kb-rules,<br/>notification-rules, dashboard-metrics"]
    end

    worker["SLA Engine Worker<br/>(workers/sla-engine, every 60 s)<br/>runSlaCheck + dispatchEmails"]
    db[("PostgreSQL 15<br/>cases, sla_tracking, kb_articles<br/>(tsvector + GIN), notifications,<br/>escalation_rules, users")]
    smtp["SMTP server<br/>(optional; Nodemailer 7)"]
    redis["Redis 7<br/>(planned; in docker-compose only)"]

    user -->|HTTPS| mw --> pages
    pages -->|tRPC over HTTP| trpc
    pages -->|sign in| auth
    auth -->|user lookup, bcrypt| db
    trpc --> cases & kbs & notif & adm & dash
    cases --> sla
    cases --> db
    kbs --> db
    notif --> db
    adm --> db
    dash --> db
    sla --> notif
    sla --> rules
    cases --> rules
    kbs --> rules
    worker -->|runSlaCheck| sla
    worker -->|dispatchEmails| notif
    notif -->|send| smtp
    worker --> db
    slack["Slack channel<br/>(incoming webhook, optional)"]
    worker -->|P1 / P2 incidents| slack
    redis -.->|future queue| worker
```

### Service Responsibilities

| Service | Where | Responsibility |
|---|---|---|
| Pages | `src/app/(app)/`, `src/app/login/` | Server-rendered App Router pages and client components |
| Auth service | `src/lib/auth.ts`, `/api/auth/[...nextauth]` | Credentials sign-in; inactive users rejected at sign-in |
| Middleware | `src/middleware.ts` | Redirects anonymous users to `/login` |
| tRPC API | `src/server/trpc.ts`, `/api/trpc/[trpc]` | Typed API; `protectedProcedure` checks the session |
| Case service | `src/server/case-service.ts` | Case lifecycle, ownership, status transitions, timeline |
| SLA engine | `src/server/sla-engine.ts`, `src/lib/sla.ts` | ON_TRACK / AT_RISK / BREACHED / MET; writes timeline events and notifications |
| KB service | `src/server/kb-service.ts` | Draft, review, publish (Supervisor/Admin), keyword search |
| Notifications | `src/server/notifications.ts`, `src/server/email.ts` | In-app notifications; email dispatch with retry, FAILED after 5 attempts |
| Admin service | `src/server/admin-service.ts` | User roles and status, escalation rules, SLA profiles (Admin only) |
| Dashboard | `src/server/dashboard.ts`, `src/lib/dashboard-metrics.ts` | Portfolio KPIs and charts, aggregated in memory |
| SLA worker | `workers/sla-engine/index.ts` | Periodic breach check, email dispatch, breach and incident posts to Slack; a single process |
| Incident routing | `src/lib/incident-rules.ts`, `src/server/slack.ts` | Severity routing (P1/P2/P3), open-incident tracking, Slack posts |
| Database | `prisma/schema.prisma`, `prisma/migrations/` | Single source of truth; migrations 0001–0004 |

---

## Things to Know

These are the current limits of the build. Items marked **Before production** should be resolved before real use.

**Security**
- **Before production:** the seed admin and agent accounts use the password `ChangeMe-Now-123` (set by `SEED_ADMIN_PASSWORD`). Change it or do not seed.
- A deactivated user is rejected at sign-in only. An existing session stays valid until its JWT expires.
- Role changes take effect on the next sign-in, because the role is stored in the JWT.
- `reviewerId` on knowledge base articles is a plain column, not a foreign key.

**Email and notifications**
- Email is sent only when `SMTP_HOST` is set. Without it, `dispatchEmails` leaves rows `PENDING`; in-app notifications still work.
- The SLA worker is the only process that dispatches email. Run it alongside the web app (`npm run worker:sla`).
- Escalation is in-app and email only. There are no webhooks, digests, real-time push (SSE), or acknowledgement-based escalation chains yet.
- Slack receives SLA breaches and worker health incidents. AT_RISK warnings are not sent to Slack, and P1 pages are a channel mention, not a paging service.
- A breach reaches Slack within one worker interval (60 seconds by default), not instantly.
- Breaches recorded before migration `0005_sla_breach_alerts` were marked as already posted, so enabling Slack does not post the old backlog.
- A failed Slack post is logged, not retried.

**SLA**
- SLA tracking starts when a case is created. Cases created before Phase 2 have no SLA record; the two seeded active cases are examples.
- SLA profile changes apply only to newly opened cases.
- The worker checks every 60 seconds, so a breach can be recorded up to a minute late.

**Knowledge base**
- Search is keyword-based (PostgreSQL full-text search). There are no AI suggestions.
- Search indexing is synchronous inside the request. The spec calls for a queue; Redis is not used yet.

**Dashboard and scale**
- Dashboard metrics aggregate in memory from a single query. This is fine for the seeded volume and should move to SQL aggregates before large data sets.
- The `/dashboard` bundle is about 105 kB, mostly Recharts.
- Dark mode is not implemented.

**Infrastructure**
- `docker-compose.yml` (PostgreSQL 15, Redis 7) has not been verified here because Docker is not installed on the build machine.
- Local development used an embedded PostgreSQL 15 on port 54329. Port 5432 was blocked on that machine.
- Terraform, the CI pipeline and the container images from the spec are not built yet.

**Testing**
- Unit tests: `npm test`. Integration tests need a running PostgreSQL: `npm run test:integration` with `DATABASE_URL` set.
- Verified for every phase: typecheck, lint, production build, unit and integration tests, and an API smoke test (26 checks).
- Page screenshots were checked for the dashboard and a case page. The admin and notifications pages were built but not visually reviewed.

---

*Enterprise Case Management Platform — built for scale, resilience, and operational excellence.*
