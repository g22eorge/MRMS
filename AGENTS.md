# AGENTS.md - Eagle Info Repair Manager Current Runbook

This file is the operating guide for AI agents and developers working in this repo. It describes the current system, the desired production behavior, and the checks to run when troubleshooting reliability, security, tenant isolation, and performance.

Last updated: 2026-12-23 (salaries: ADR-017).

## Current System State

Eagle Info Repair Manager is no longer a simple repair-only scaffold. It is a Next.js App Router business system covering:

- Repair jobs, intake, clients, technicians, diagnosis, status flow, pricing, payouts, and job documents.
- Client-facing WhatsApp/email communications with an outbox, retry paths, templates, policies, and inbound message logging.
- Quotations, invoices, receipts, delivery notes, credit notes, refunds, and shared document numbering.
- Sales/POS, leads, campaigns, finance, expenses, inventory, procurement, stock, suppliers, and reports.
- Admin settings for users, orgs, branches, groups, branding, notifications, WhatsApp, billing, audit, and data health.
- Commercial multi-tenant behavior for subscription customers.

Primary stack:

- Next.js 16 App Router, React 19, TypeScript.
- Prisma 6.19 with the `postgresql` provider. One `DATABASE_URL` everywhere; there is no per-environment driver switch.
- Local development runs entirely in containers (`bun run dev:up`); the databases are published on 5433 and 5434 for host tooling.
- Production is Docker Compose on a single VPS, database included. See `docs/deployment.md`.
- BetterAuth for auth/session.
- Tailwind/shadcn-style UI, Sonner/toasts, and Zod for validation. Forms are server actions with native validation, not a client form library — React Hook Form was listed here but never imported, and has been removed along with @hookform/resolvers, kysely and a stray `install` package.
- Bun is the package/runtime command used by this repo.

Migrated from SQLite/Turso in 2026-08. If you find code that probes the schema
before using it — `sqlite_master`, `PRAGMA table_info`, `"no such table"` string
matching, `ALTER TABLE` at runtime — it is a leftover, not a pattern to copy.
Schema changes reach a database exactly one way: `prisma migrate deploy`.

## Branch Policy

The owner's current workflow is:

- `main` is priority production work.
- **Pushing `main` deploys to production.** `.github/workflows/deploy.yml` runs
  the quality gate and builds the images side by side, then restarts the stack
  on the VPS once both have passed; it takes about 6 minutes (5m36s on the
  first run, 2026-11-23) and the site returns 502 briefly while it restarts.
  There is no staging step in between, so verify before you push.
- The quality gate is typecheck, lint and unit tests. It does **not** run
  `next build`; the `app` image build is the only production build in the
  pipeline, and a build failure there stops the deploy. Run `bun run build`
  yourself before pushing, as the verification list below says.
- `.github/workflows/ci.yml` (build, data checks, browser tests) runs only when
  started by hand, to save Actions minutes (2026-12-14). Nothing on GitHub runs
  those checks for you on a push, so run them locally first.
- A push that changes only Markdown or `docs/` deploys nothing
  (`docs/pg-migration/` excepted: it is baked into the `migrate` image). Use
  `workflow_dispatch` to deploy by hand.
- `feat/postgres-docker-migration` was merged into `main` on 2026-11-22. It is
  still in the deploy trigger, so a push there deploys too. Do new work on
  `main`.
- Vercel no longer serves anything: both projects are paused and their Git
  links removed. See the status section of `docs/cutover-runbook.md`.
- Commit and push `main` after verified fixes.
- `main` is the only branch. The `commercial` branch was retired on
  2026-12-07: care and app run the same code from `main`, and which brand a
  page shows follows the address and the signed-in account, not a branch.
- Do not revert user or other-agent changes unless explicitly asked.

Before code work:

```bash
git status --short --branch
```

If changing code for production, work from `main` unless the owner explicitly says otherwise.

## Deployment Domains And Tenant Intent

The same codebase supports two deployment intents:

- `care.eagleinfosolutions.com`: Eagle Info's own repair business. Treat as effectively single tenant, but still keep server-side `orgId` filters where the data model requires them. Do not remove tenant safety just because care is single tenant.
- `app.eagleinfosolutions.com`: Commercial subscription product. Must enforce `orgId` everywhere commercial/customer data is accessed.

Auth trusted origins are the care and app domains (plus localhost outside production) in `lib/auth.ts`; the old Vercel hosts were removed on 2026-12-07.

Critical tenant rule:

- Every business query that reads or writes customer/org data must scope by the authenticated user's `orgId`, except platform-admin flows that intentionally operate across orgs.
- External technicians must never receive client PII or pricing history from server queries. UI hiding is not enough.

## Core Security Invariants

Always preserve these:

- Server-side role checks before DB writes and sensitive reads.
- External techs see only allowed job/device/diagnosis fields.
- `orgId` isolation for commercial routes and APIs.
- An administrator can limit one person below their role (ADR-016): hidden
  financials, own expenses only, no discounts, refunds or downloads. Salaries
  are hidden from everyone but administrators until given. The keys are
  `PERSON_LIMITS` in `lib/permissions.ts`. A new screen, file or alert with a
  total asks `can.viewTotals`, one with a cost `can.viewCosts`, a download
  `can.exportData`, a refund or cancel `can.undoSales`. Never check a role list
  alone for these, and strip the value on the server, not on the screen.
- Append-only audit logs, kept forever: no scheduled job or cleanup deletes
  audit entries (`tests/unit/audit-append-only.test.ts`).
- File uploads must validate file type and size.
- A password set by someone else is temporary. All three reset paths
  (Settings → Users, Settings → Profile, and the platform console's
  `resetOrgAdminPasswordAction`) set `User.mustChangePassword`, and `requireOrgSession` in `lib/org-context.ts`
  sends a flagged user to `/change-password` until they choose their own. A new
  reset path must set the flag; a new page guard must not bypass
  `requireOrgSession`. Portal logins have the same rule on `PortalUser`.
- `getCurrentUserRole` (pages, server actions) and `getCurrentUserRoleOptional`
  (API routes) in `lib/session.ts` enforce the same flag: the first redirects,
  the second returns no user. A route that reads the session directly must
  check `mustChangePassword` itself.
- A platform-admin address (`PLATFORM_ADMIN_EMAIL`) is reserved: sign-up, user
  creation, invites and invite acceptance all refuse it, because the console
  trusts the address plus the ADMIN role. Create such an account with
  `scripts/ensure-platform-admin.ts`.
- Two-step sign-in is the BetterAuth `twoFactor` plugin, opt-in per user. A
  two-step account gets no session from `/api/login`: the response carries
  `twoFactorRedirect` and the code step at `/login/verify` completes it. Any new
  sign-in path must honour that. Recovery is an administrator switching it off
  (`resetUserTwoFactor`) or a platform password reset, never a bypass.
- Sign in with Google (`lib/auth/google.ts`) is another way into an existing
  account, never a way to make one. The person connects it in Settings ->
  Profile with their password; accounts are never joined by matching email.
  The library asks for the two-step code only after a password, so
  `lib/auth/google-two-step.ts` adds it after Google. Deactivated
  accounts, and platform accounts without two-step sign-in, are refused
  (`validateUserInfo` in `lib/auth.ts`), and every password
  change or reset disconnects it (`disconnectGoogle`).
- Production auth must set `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` or `NEXT_PUBLIC_APP_URL`.
- Production runtime must set `DATABASE_URL`, and `CRON_SECRET` for the scheduled jobs.

## Job Status And Desired Messaging Behavior

Status changes are handled in `app/(app)/jobs/[id]/actions.ts`. When the persisted status changes, it calls `notifyStatusChange(...)` in `lib/notifications/index.ts`.

Desired behavior:

- Dashboard notification is created for ADMIN/OPS users whose preferences allow status-change notifications.
- Client WhatsApp/email messages use `CommunicationPolicy` when enabled for the new status.
- Whether clients get WhatsApp status updates at all is the org setting `Organization.clientStatusWhatsApp` (Settings > Notifications > WhatsApp, on by default; ADR-007). Staff notification preferences do not affect clients. Where no `CommunicationPolicy` enables WhatsApp for the status, the built-in update still goes through `OutboundMessage` so the job Messages tab shows the attempt.
- When a job is completed the client message carries a link to rate it 1 to 5 (`lib/feedback/`, ADR-010). A 1 or 2 opens a complaint linked to the job; a 4 or 5 is then offered the public review link. Every way a complaint is opened calls `complaintOpened` in `lib/complaint-loop.ts`, which alerts staff and tells the client it arrived; resolving one tells the client and asks whether it is settled.
- Campaigns (`lib/campaigns/`, ADR-011) send by WhatsApp, SMS or email through the outbox, by the Send button or at their send time (`/api/cron/campaigns`). A person who replied STOP (`campaignOptOutAt`) is never sent one. STOP in answer to anything but an offer, or STOP ALL, puts the number on `WhatsAppOptOut`: the outbox then holds back every automatic WhatsApp to it (`lib/notifications/whatsapp-opt-out-rules.ts`), but not a staff reply or a document staff send. WhatsApp free text goes only to someone who wrote in the last 24 hours; everyone else needs the org's approved template (`Organization.campaignWhatsAppTemplate`) and is otherwise left pending with the reason. A campaign goes to a chosen group (`lib/campaigns/audience.ts`); a test send (`lib/campaigns/test-send.ts`) is the same message through the same rules and adds no contact; only a draft can be edited.
- The public repair form takes up to 3 photos per request (`lib/repair-requests/photos.ts`). They move to the job on conversion; `/api/cron/request-photos` deletes the rest after 30 days, on the live site only.
- A page that crashes in a browser reports itself to `/api/crash`: listed under Errors in the console and emailed to `REPAIR_REQUEST_ALERT_EMAIL` at most once a day per crash. A new error screen calls `useReportCrash(error)`.
- "Ask Duukar" is the page at `/ai-insights`. `lib/ai/findings.ts` is the one list of what needs attention; the page, the line on the dashboard and the morning email all read it, and each link in it is checked against the module and the reader's role. The morning summary (`lib/morning-summary.ts`, `/api/cron/morning-summary`) emails each administrator once a day unless they switched it off in Settings > Notifications. It sends only from production.
- Leads: `/api/cron/leads` reminds each owner once a day of follow-ups due and marks open leads stale after 30 quiet days. Interest (Hot, Warm, Cold) is calculated in `lib/leads/score.ts`, not stored. Follow-up dates go in many at a time three ways, all through `lib/leads/follow-up-dates.ts` (midday Kampala, Sundays and fixed public holidays skipped): the lead import's date column (a dated line for a number already in care sets that lead's date and adds nothing), the leads list's "Spread follow ups" (`spreadLeadFollowUpsAction`), and the connector's `set_lead_follow_ups`.
- Ready-for-pickup nudges are scheduled only when configured and should be cancelled when a job leaves `READY_FOR_PICKUP`.
- Status-triggered outbound messages must be linked to `jobId` and `orgId`.

Troubleshooting missing status messages:

1. Confirm the status actually changed in the DB, not just in the form state.
2. Confirm `notifyStatusChange` ran from `app/(app)/jobs/[id]/actions.ts`.
3. Check `Organization.clientStatusWhatsApp` for the org (Settings > Notifications > WhatsApp).
4. Check `CommunicationPolicy` for the target status if expecting a template-specific send.
5. Check `OutboundMessage` rows for the job:

```sql
SELECT id, channel, status, type, jobId, orgId, to, lastError, createdAt
FROM OutboundMessage
WHERE jobId = '<jobId>'
ORDER BY createdAt DESC;
```

6. If a row exists but is `FAILED` or `DEAD`, inspect WhatsApp configuration and provider errors.
7. If no row exists, inspect preference/policy gates and whether the job has a client phone.

The job Messages tab reads outbound rows by `jobId` plus linked repair request rows. If the row exists with the right `jobId`, the UI should show it even when delivery failed.

## WhatsApp And Outbox Behavior

Key files:

- `lib/notifications/whatsapp.ts`: Meta WhatsApp configuration and direct provider calls.
- `lib/notifications/whatsapp-outbox.ts`: `enqueueWhatsAppMessage`, `enqueueEmailMessage`, and `deliverOutboundMessage`.
- `lib/notifications/index.ts`: business notification triggers.
- `app/api/cron/whatsapp-retry/route.ts`: retry path.
- `app/(app)/settings/notifications/outbox/page.tsx`: admin visibility.
- `app/(app)/settings/notifications/whatsapp/page.tsx`: WhatsApp config.

Desired behavior:

- User-visible sends should create an outbox row before provider delivery when the outbox schema exists.
- Delivery success updates status to `SENT`.
- Provider/config/network failures update status to `FAILED` or eventually `DEAD`, with `lastError`.
- PDF sends from jobs should also log a row before upload/send, so failed document sends remain visible.
- What is stopping WhatsApp for a business is worked out in one place, `lib/notifications/whatsapp-renewal.ts`, from the outbox and Meta's delivery reports; the settings page, the dashboard line and the morning email read it.
- Messages about money (`lib/notifications/money-messages.ts`) go as Meta approved wording once the business has it switched on; see `docs/whatsapp-money-messages.md`.
- Org-specific WhatsApp configuration must be resolved by `orgId`; do not use a global config when an org-specific config applies.

Troubleshooting:

- No outbox row: trigger did not enqueue, the outbox table is missing/stale, or the code fell back because Prisma client is stale.
- Row pending forever: the `scheduler` service not running the retry cron, `nextAttemptAt` is future, or row is locked.
- Failed row: inspect `lastError`, `lastErrorCode`, provider credentials, phone format, Meta template approval, media upload, and org WhatsApp config.
- Messages tab empty: ensure row has the correct `jobId`; repair-request-only rows appear only when the request is linked to the job.

## Database And Prisma Runbook

The provider is `postgresql` and `DATABASE_URL` is the only database
configuration. The schema validates without a reachable database, so the build
needs no connection at all.

Important files:

- `prisma/schema.prisma`: source of model truth. 130 models, 72 enums.
- `prisma/migrations/0_init`: the Postgres baseline. The 48 SQLite migrations are
  archived in `prisma/migrations-sqlite-archive/` and are **not** applied — they
  contain `PRAGMA` statements and cannot be replayed.
- `lib/prisma.ts`: the client, plus the `Db` / `TxClient` / `Row` types that
  helpers must be typed against (an extended client is not assignable to
  `PrismaClient` or `Prisma.TransactionClient`).
- `lib/prisma-decimal.ts`: **generated** — regenerate with
  `node scripts/pg/generate-decimal-extension.mjs`, never edit by hand.
- `lib/db-introspect.ts` / `lib/db-errors.ts`: `information_schema` queries and
  portable missing-table/column detection.
- `scripts/build.mjs`: `prisma generate`, model assertion, `next build`.
- `scripts/pg/`: migration tooling — importer, verifier, drift report, baseline.

### Money is `Decimal` in the database and `number` in the application

120 columns are `numeric` (money `(18,2)`, rates `(12,6)`, UoM factors `(18,6)`,
quantities `(18,3)`). Two Prisma extensions in `lib/prisma.ts` convert them to
`number` at the boundary: a `result` extension for model reads — which changes
the *declared type* as well as the value — and a `query` extension for
`aggregate`, `groupBy` and `$queryRaw`, which the first cannot see.

So: write plain numbers, read plain numbers, and never call `.toNumber()` on a
money field — it is already a number and the call will throw. If you add a money
column, add it to `docs/pg-migration/numeric-classification.json` and regenerate
the extension, or its type and its value will disagree.

### Common errors and what they mean

- `relation "X" does not exist` / Prisma `P2021`: migrations have not been applied
  to this database. Run `prisma migrate deploy`; do not patch the schema by hand.
- `column "x" does not exist` / Prisma `P2022`: same cause. Use
  `isMissingTableError` / `isMissingColumnError` from `lib/db-errors.ts` if code
  needs to detect it — never match on message text, which differs per dialect.
- `Missing DATABASE_URL`: the runtime started without a connection string.
- Unique-constraint failure on import: the source data violates a constraint the
  datamodel declares. See `docs/pg-migration/import-map.json`.

### Commands

```bash
bun run dev:up           # the whole dev stack in containers; app on :3000
bun run dev:logs         # follow the app
bun run dev:check        # tsc + lint, in the container
bun run dev:test         # unit tests, in the container
bun run dev:migrate      # prisma migrate dev, in the container
bun run pg:drift <db>    # drift report against a SQLite dump (host tool)
bun run build            # production build
```

**Development runs in Docker.** Editing a file on the host reloads the running
container — the app through Next's dev server, the scheduler through a file
watcher. The exception is `prisma/schema.prisma`: the client is generated
inside the container, so run `bun run dev:migrate` after a schema change. Full
detail in `docs/development.md`.

Do not start a host dev server alongside it. Both would bind :3000, and the one
that loses is not obvious — the symptom is stale HTML served from whichever
process won.

### The database is in Docker. There is no local one.

Every database this app uses runs in a container. Nothing is installed on the
host, nothing reads a `file:` URL, and there is no `prisma/dev.db` to fall back
on. Point tooling at the published ports:

| | host port | database | credentials |
| --- | --- | --- | --- |
| development | **5433** | `mrms` | `mrms` / `mrms_dev_password` |
| scratch (tests, QA, import rehearsals) | **5434** | `mrms_scratch` | same |

```bash
bun run dev:psql     # psql against the development database
docker exec mrms-postgres-dev psql -U mrms -d mrms -c '<sql>'
```

**Port 5432 is not this app.** A native Postgres commonly holds it on a
developer machine — on this one it serves carecheck, credopo and eaglestays, and
has no `mrms` database at all. `psql -p 5432 -d mrms` at least fails loudly; a
GUI client pointed at the server just lists the other projects' databases and
shows nothing belonging to this one, which reads as "the import never ran" while
the data sits in 5433 untouched. That has already cost one debugging session.
If the data looks missing, check the port before checking the data.

The development database holds **imported production data**, not seed data. Its
users are the real staff accounts, on org `org_eis_01`, with their real sign-in
details; ask the owner which account to use rather than guessing. The seed
accounts (`admin@eagle.test` / `password123`, note the TLD)
exist only in a database that has had `bun run seed` run against it, which the
development one has not. Offering seed credentials for it sends someone to a
login screen that will never accept them.

`bun run seed` refuses to run where business tables already hold rows, and needs
`ALLOW_DESTRUCTIVE_SEED=1` to proceed. That guard is there for the database
described above. Seed the scratch database, or a throwaway one, never this.

Never use `prisma db push` against a database that matters: it is what produced
the drift this migration had to reconcile (51 columns the datamodel expected and
the database lacked, 16 the reverse, six undeclared tables). Generate a migration
instead.

If the sandbox blocks Google Fonts, rerun the build with network access rather
than treating it as an app error.

## Documents And Numbering

The document workflow includes quotations, invoices, receipts, delivery notes, credit notes, refunds, and POS/sales documents. Shared document numbering logic lives under `lib/commercial/document-workflow` and related document modules.

Desired behavior:

- Winning/approved work should be convertible through the relevant document chain without losing job/sale/org context.
- Documents must be org-scoped.
- Numbers are `TAG-TYPE-YYMM-NNNN` (e.g. `EIS-INV-2612-0037`) since 2026-12;
  older ones keep `TAG/TYPE/YYYY/MM/NNNN`. Staff screens print them through
  `docNo()` (`lib/document-number-display.ts`), which drops the business code;
  PDFs, messages and client-facing pages (portal, status, feedback) keep the
  whole number.
- Generated PDFs must use branding settings for the org.
- WhatsApp/email PDF sends must log through outbox before provider delivery.
- Payments and refunds must update document status and totals consistently.

Troubleshooting document issues:

1. Confirm the source entity has `orgId`.
2. Confirm the document number sequence is using the correct org/year/type.
3. Confirm the document row links back to job, sale, invoice, credit note, or refund as expected.
4. Confirm the PDF route can fetch the same row server-side with `orgId`.
5. Confirm WhatsApp PDF send creates an `OutboundMessage` even if provider delivery fails.

## UI And Browser Troubleshooting

Screens show things; they do not explain themselves (owner's rule, 2026-12-13).
No paragraph that repeats a label or describes how the system works inside. At
most one short line, and only where a person needs it to fill in a box
correctly. Keep warnings about money, deleting and what clients receive, kept
short. A shortened line must still be true: check it against the code.

Use the in-app browser for local UI checks when the user is already viewing localhost.

Links and the pages they open share one rule (link audit, 2026-12-08):

- A page that turns some roles away takes its rule from `PAGE_RULES` in
  `lib/nav/page-guards.ts` and checks it with `pageAdmits("<href>", user)`.
- Any link to such a page, in a menu, hub, checklist, help guide, tile or
  related-links row, asks `canFollow(href, user)` first and is left out (or
  shown as plain text) when it is false. Never write a separate role list
  for a link.
- `tests/unit/page-rules.test.ts` checks the rules and the pages agree;
  `tests/e2e/every-link-opens.spec.ts` signs in as every seeded role and fails
  on a link that crashes, is missing, or sends the person back.
- Raw SQL compares an enum column as text (`"status"::text IN (...)`);
  `tests/unit/raw-sql-enum-cast.test.ts` enforces it. Reports was down on
  2026-12-08 for want of that cast.

Recent known UI behavior:

- Notification bell popover is expected to stay anchored inside the viewport, not open far off-screen.
- Notifications live inside the bell menu with unread/all behavior.
- Job Messages tab should display outbound and inbound job messages. It is not limited to sent messages.

UI checks:

- Verify mobile and desktop widths.
- Confirm controls do not overlap or overflow.
- Confirm role-hidden data is not present in the rendered page payload for unauthorized roles.
- Confirm buttons/forms have loading/error states for async actions.

## Performance Expectations

When investigating performance:

- Start with server query shape: avoid unscoped org-wide `findMany` with large includes.
- Paginate large lists: jobs, clients, outbound messages, invoices, inventory, audit logs.
- Prefer aggregate/count queries over loading rows for dashboard metrics.
- Keep dashboard calculations fresh by avoiding stale hard-coded values and by scoping all counts to the active org.
- Watch N+1 patterns in job lists, finance reports, inventory tables, and document pages.
- Use indexes already in Prisma schema for `orgId`, status, created dates, and document states.

Performance commands:

```bash
bun run qa:perf
bun run qa:all
```

Use targeted tests when the change is narrow; use broader QA for shared data, finance, documents, auth, or tenant behavior.

## Required Verification Before Commit

For production fixes, run:

```bash
bunx tsc --noEmit
bun run lint
bun audit
bun run build
```

If `bun audit` cannot connect because of sandbox/network restrictions, rerun with network permission. Do not skip it.

For broader system changes, also consider:

```bash
bun run test:unit
bun run qa:data-integrity
bun run qa:concurrency
bun run qa:http-security
bun run qa:pdf-smoke
bun run qa:rate-limit
bun run predeploy:check
```

Run unit tests with `bun run test:unit`, never `bun test tests/unit`. The bare
command provisions no test database and, more importantly, does not isolate
files: several suites call `mock.module("@/lib/prisma", ...)`, Bun's module
mocks are process-global and are never unwound, so the first file to register a
stub poisons every file loaded after it. The bare command reports around 34
failures whose files all pass individually — none of them real. `test:unit`
sets up `prisma/test.db` and runs each file in its own process via
`scripts/run-unit-tests.mjs`; a green run there means something. `bun test
<single-file>` is fine for one file.

`bun run predeploy:check` uses its own database, `mrms_gate_test` on the scratch
server (5434), which it creates and reseeds with the demo data on every run.
It does not share `mrms_scratch` with the unit tests: their leftover `TEST-`
jobs used to fail its data-integrity step. The end-to-end suite (`bun run
qa:e2e`) reseeds `mrms_scratch` and refuses any database not named scratch,
test or e2e.

For deployment gate:

```bash
bun run predeploy:ci
```

## Troubleshooting Checklist By Symptom

Messages not logged:

- Check `OutboundMessage` by `jobId`.
- Check `NotificationPreferences`.
- Check `CommunicationPolicy`.
- Check client phone/email exists.
- Check `orgId` was passed to enqueue/delivery.
- Check stale Prisma client/schema.

WhatsApp not sending:

- Check org WhatsApp settings.
- Check provider credentials, phone number ID, token, and template approval.
- Check outbox `lastError`.
- Check retry cron.
- Check media upload path for PDFs.

Notifications not showing:

- Check `Notification` rows by user/org.
- Check `NotificationBell` API response and unread/all filters.
- Check popover positioning only after data is confirmed present.

DB column missing:

- This means migrations have not been applied. Check `/api/admin/db-health`,
  which diffs the whole datamodel against the live schema and lists applied
  migrations.
- Run `prisma migrate deploy`. Do not add the column by hand: runtime DDL is what
  produced the drift this migration had to reconcile.
- Regenerate the Prisma client after schema changes.

Dashboard wrong/stale:

- Check org filter.
- Check date boundaries/timezone.
- Check status lists include current `JobStatus` values.
- Check aggregate query vs loaded data mismatch.
- Check whether values are cached or statically generated unexpectedly.

External tech privacy issue:

- Inspect server query selects/includes, not just UI.
- Ensure `client`, phone, email, financial fields, invoices, payments, and pricing history are excluded.
- Confirm routes and APIs reject unauthorized roles.

Build fails:

- Use `bun run build`. The build needs no database — a `postgresql` schema
  validates without one — so a build failure is a code or dependency problem.
- Ensure `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` and trusted origins are set in
  the deployed environment (not needed for the build itself).

Container will not start or reports unhealthy:

- `docker compose logs migrate` — `app` only starts once migrations succeed.
  The deploy runs `compose run --rm migrate` before `compose up`, so a failed
  migration stops the deploy with the previous containers still serving and its
  output in the deploy log. A bare `compose up` does not give that: it recreates
  the app containers first, and a migration that then fails leaves nothing
  serving (both sites were down for 14 minutes on 2026-12-03). After a failed
  migration, later ones are refused until it is resolved
  (`prisma migrate resolve --rolled-back <name>`).
- `/api/health` returns 503 when the database is unreachable; that is what the
  healthcheck keys off.
- See `docs/deployment.md`.

## Coding Practices In This Repo

- Prefer existing helpers and patterns over new abstractions.
- Keep edits scoped.
- Use `rg` for search.
- Use `apply_patch` for manual file edits.
- Do not use destructive git commands unless explicitly requested.
- Preserve user/other-agent changes.
- Keep comments useful and sparse.
- Use ASCII in docs/code unless the file already requires Unicode.

## Agent skills

Per-repo configuration for SuperMatt and Skills For Real Engineers, written by
following `setup-supermatt-skills`. Both setup skills look for this heading and
update it in place; keep the name.

### Issue tracker

GitHub Issues on `g22eorge/MRMS`, through the `gh` CLI; external PRs are not
triaged as requests. See `docs/agents/issue-tracker.md`.

### Triage labels

The seven default labels (`bug`, `enhancement`, `needs-triage`, `needs-info`,
`ready-for-agent`, `ready-for-human`, `wontfix`), all present on the repo. See
`docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the root (created lazily) and ADRs in
`docs/decisions/`. See `docs/agents/domain.md`.

### External peers

`host-only`: `code-review` and `jury` start no external CLI. Switch `mode` to
`auto` to let them call the installed `claude` CLI, which costs extra usage. See
`docs/agents/cross-model.json`.

### Which plugin, and the rules

The owner uses Matt Pocock's agent skills to plan, review and restructure this
codebase. Two plugins are installed: **SuperMatt** and **Skills For Real
Engineers**. They share about twenty skill names (`code-review`, `tdd`,
`domain-modeling`, `grill-me`, `to-spec`, `implement-spec`,
`diagnosing-bugs`, ...), so always name the plugin when invoking one:

- Where both have the skill, use **SuperMatt's**.
- Use Skills For Real Engineers only for what SuperMatt lacks:
  `setup-ts-deep-modules`, `teach`, `writing-for-agents`, `claude-handoff`,
  `migrate-to-shoehorn`, `scaffold-exercises`.

The skills are generic. This file wins wherever they disagree with it.

- **Commits, pushes and PRs.** `commit`, `pr`, `ship-pr`, `orchestrate` and any
  skill that ends in a commit follow the Branch Policy above. Commit or push
  only when the owner asks, and remember that pushing `main` deploys to
  production.
- **One source of rules.** If a setup skill (`setup-supermatt-skills` and the
  like) wants to write a context file, decision records or its own agent
  instructions, put that content in this file or under `docs/`
  (`docs/decisions/` for ADRs), not in a second parallel set of rules.
- **Tests.** `tdd` and `improve-tests` run unit tests with `bun run test:unit`
  (or `bun test <single-file>`), never bare `bun test tests/unit`. See Required
  Verification Before Commit.
- **Schema.** A change proposed by `domain-modeling`, `improve-architecture` or
  `refactor` reaches the database only as a migration in `prisma/migrations/`.
  Never `prisma db push`. A migration that drops or tightens anything must
  first check the data and stop if it would lose or orphan rows (see
  `20261202120000_drop_unused_models` and
  `20261202150000_require_org_on_business_records`).
- **Data.** The development database holds production data. No skill seeds it,
  resets it or writes test fixtures into it; use the scratch database on 5434.
- **Invariants.** A refactor keeps the Core Security Invariants: `orgId`
  scoping, server-side role checks, external-tech privacy, the append-only
  audit log and the Decimal boundary in `lib/prisma.ts`.
- **Verification.** A skill's own "done" is not enough. Finish with the checks
  in Required Verification Before Commit, and browser verification for UI.

Which skill for which job:

| Work | Skills |
| --- | --- |
| Larger change touching several areas (e.g. making `Job` read invoice, payment, quotation and payout details from those records) | `grill-me`, then `to-spec`, `to-tickets`, `implement-spec` |
| Data model questions (enums for free-text status fields, overlapping models) | `domain-modeling` |
| Structure (`PosSession` vs `CashierShift`, `AuditLog` vs `SystemAuditEvent`, file layout) | `improve-architecture`, `improve-file-structure` |
| Simplifying existing code without changing behaviour | `refactor` |
| A bug, especially a production one | `diagnosing-bugs` |
| New behaviour or a fix that needs a test | `tdd` |
| Before asking to push `main` | `code-review` |

Work one area at a time. The schema has 130 models across jobs, documents,
finance, inventory and messaging, and a whole-codebase pass produces shallow
findings.

## High-Risk Areas

Be extra careful around:

- Auth/session/role logic.
- Tenant scoping and `orgId`.
- External technician views.
- Prisma schema and production DB compatibility.
- WhatsApp/outbox retry behavior.
- Document numbering and finance totals.
- Payments, refunds, credit notes, and inventory stock changes.
- Dashboard metrics and cross-org aggregation.
- The Decimal boundary in `lib/prisma.ts` and the generated `lib/prisma-decimal.ts`.
- The stock books (ADR-014, `lib/accounting/stock-books.ts`): once a business's
  `stockBooksFrom` has passed, supplier bills, payments, credit notes and
  refunds post through 1200 Stock and 2000 Accounts Payable, and
  `/api/cron/books` posts each day's cost of goods sold from
  `loadCostOfGoodsEvents`. A new path that writes one of those records must
  book it the same way.
- Stock and prices at the till (ADR-015): stock moves only through `moveStock`
  (`lib/inventory/stock.ts`), which keeps an item's serial numbers in step.
  The price a line may be sold at comes from `lib/inventory/item-price.ts`
  (wholesale client, or the item's wholesale quantity). A till sells from its
  branch's own location; invoices take from the default one. A new way to let
  a client owe money must ask `overCreditLimit`
  (`lib/commercial/credit-limit.ts`); job completion and recurring invoices
  deliberately do not.
- Shop trades (`shop: true` in `lib/trades/templates.ts`) start without JOBS;
  their dashboard cards come from `lib/trades/shop-today.ts`.
- Salaries (ADR-017, `lib/payroll/`): paying the team writes ordinary SALARIES
  expenses, with PAYE and NSSF as owed, and only Salaries may change them
  (`refuseSalariesExpense`). Only `can.managePay` sets pay or pays it. Tax
  rates are in `lib/payroll/calculate.ts`; a new year's rates are added there
  by date, never written over the old ones.
- Expenses (`lib/finance/expense-books.ts`): from the same day an unpaid
  expense is booked as owed (`expense-owed:<id>`) and its payments clear 2000.
  VAT goes to 2100 and the 6% withheld to 2210. Profit, cash and the VAT
  return read `loadExpenseEvents`. A wrong expense is voided, never deleted
  once anything is paid; the void takes each entry back on the first open day.
- The importer's duplicate-resolution policies (`docs/pg-migration/import-map.json`).
- The `scheduler` service: if it stops, every scheduled job in `scripts/scheduler.mjs` stops silently, including scheduled campaigns, lead reminders and the daily overdue check.
  There is no background worker or Redis: anything that must happen later is a
  route under `app/api/cron/` on that schedule.

## Production Readiness Standard

A change is not production-ready just because it compiles. It should satisfy:

- Correct behavior for the target workflow.
- Server-side permission and tenant checks.
- Visible audit/outbox/logging where expected.
- No known DB drift for touched models.
- Passing typecheck, lint, audit, and production build.
- Manual/browser verification for UI-facing changes.
- Clear commit on `main` and push when the owner asked for production work.

