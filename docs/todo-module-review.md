# Module review: open items

Review of 2026-11-29, after the documents work. Four read-only reviews (repairs/clients/portal, sales/finance/reports, inventory/procurement, settings/auth/API) and a crawl of every screen as an admin. Each item below was checked against the code; `file:line` references are as of that date.

Fixed in the same pass: see "Fixed" at the end. Everything else is listed here by priority, with why it was not fixed straight away.

## High

- [x] **Job parts can leave stock twice, or not at all.** Fitting a reserved part writes `REPAIR_CONSUME`; completing the job (`lib/inventory/consume-repair-parts.ts:29-33`) then decrements every quoted part unless a consume row already exists, and never looks at the job's reservations. Reserve X, complete the job (X out), then mark it fitted (X out again). Or fit one part, complete, and the other quoted parts never leave stock. Needs one rule for which path consumes, with reservations consumed or released at completion. *Why open:* changes stock movements for every repair; needs a decision on the intended flow and a data check of past jobs. **Done 2026-12-03 (#19):** `lib/inventory/job-parts.ts` is the one path; completion no longer consumes from the quotation and releases what the job still holds.
- [x] **Completion consume skips location stock.** `lib/inventory/consume-repair-parts.ts:56-59` decrements `Part.qtyOnHand` only, so per-location stock drifts above the total and transfers/reservations can use stock already fitted. Fix with the item above (go through `issueStock` with a location). **Done 2026-12-03 (#19):** the completion consume is gone; fitted parts leave stock through `moveStock` at the reservation's location.
- [x] **Reservations do not record their location.** **Done 2026-12-03 (#19).** `app/(app)/jobs/[id]/parts-actions.ts:190-234` consume/release at whatever location the form sends (the page passes "first active location"). If that changes, the old location keeps a phantom reservation and the new one goes negative. *Why open:* needs a `locationId` column on `PartReservation` (migration).

## Medium

- [x] **Anyone can register an allowlisted platform-admin email that has no account yet.** **Done 2026-12-03:** sign-up, invites and invite acceptance refuse a platform-admin address; such accounts come from `scripts/ensure-platform-admin.ts`. `lib/auth.ts:93` has no email verification; onboarding makes the creator ADMIN, and the console trusts email + ADMIN. Block sign-up for `PLATFORM_ADMIN_EMAIL` addresses (BetterAuth `before` hook) or require verified email for the console. *Why open:* auth flow change; needs an email provider for verification.
- [x] **Audit log rows are deleted after a year.** **Done 2026-12-03:** owner chose keep forever; the nightly delete is removed. `lib/commercial/audit-retention.ts:23` (`app/api/cron/audit-prune`) runs `deleteMany` on audit events for every org, against the append-only rule in AGENTS.md. *Owner decision:* keep forever, archive to cold storage, or confirm deletion is intended.
- [x] **Two orgs can claim the same WhatsApp phone number id.** **Done 2026-12-03:** unique in the database, refused on save. Not done: proving ownership of the number with the token. `prisma/schema.prisma` has only an index on `phoneNumberId`; inbound messages go to whichever org `findFirst` returns (`lib/org-whatsapp-config.ts:72-82`). Add a unique constraint, reject duplicates on save, and check ownership with the token. *Why open:* migration, plus a duplicate check on live data first.
- [x] **Forced password change not enforced on some API routes.** **Done 2026-12-03:** enforced in `getCurrentUserRole` (redirect) and `getCurrentUserRoleOptional` (no user), and in the reports export. Routes and actions on `getCurrentUserRole()` / direct session reads skip `mustChangePassword`: `app/api/admin/backups/[name]`, `settings/backups` and `settings/data-heal` actions, `app/api/audit/export`, `app/api/ai-*`, `app/api/reports/export`. The mutating invoice and quotation routes were moved to `requireOrgSession` in this pass. Enforce it inside `getCurrentUserRole` once checked that `/change-password` itself does not use it.
- [x] **Revenue figures can double-count.** **Done 2026-12-03:** owner chose money received; both read `lib/finance/staff-revenue.ts`. `SalesDashboard.tsx:50-53,84-86` and the staff-sales export add repair revenue (from `clientBill`) and PAID REPAIR invoices, and a fully credited invoice now reads PAID. Base revenue on payment rows (`loadCashCollectionsByChannel`). *Why open:* changes headline numbers; needs agreement on what "revenue" means on each dashboard.
- [x] **POS cashier dashboard reads a table nothing writes.** **Done 2026-12-03:** it shows the cashier's takings and sales today; session wording removed. The unused `PosSession` table is out of the schema. Production still has it (it holds one row and the owner chose to keep it, 2026-12-03); development no longer does. `CashierShift` stays. `SalesPosDashboard.tsx:13-27` and `SalesRoleDashboards.tsx:169` use `PosSession`, which no code creates, so "Today's Sales" is always 0 and "Open New Session" leads nowhere. Compute from today's sale payments and drop the session wording, or build sessions.
- [x] **GRN reversal uses today's pack size.** **Done 2026-12-03:** it reverses what the ledger recorded (`lib/inventory/grn-reversal.ts`). `app/(app)/inventory/purchase-orders/actions.ts:509-513` re-reads `purchaseUomFactor`; if it changed since receipt, reversal takes out the wrong quantity. Reverse the recorded stock transaction quantities instead.
- [x] **Stock adjustments ignore locations.** `app/(app)/inventory/actions.ts:190-208` (and opening quantity on create) change the part total only, so the stock cannot be transferred and removals overstate the location. Require a location and use `lib/inventory-service.ts`. **Done 2026-12-03 (#18, ADR-008):** adjustments go through `lib/inventory/stock.ts` at the default location.
- [x] **Staff portal replies do not notify the customer.** **Done 2026-12-03:** WhatsApp, else email, through the outbox (`lib/notifications/portal-reply.ts`). The customer only sees a reply if they happen to log in. Send a "you have a reply" WhatsApp/email.
- [x] **Day boundaries ignore each org's time zone outside the admin dashboard.** **Done 2026-12-03** for dashboards, reports, finance, document lists, POS, exports and plan limits: they use `Organization.timezone` through `lib/date-ranges.ts`. The jobs list date filter follows it too. Still Kampala time: displayed dates and the default day in date inputs (`formatEAT*`, `eatDateKey`). Finance, reports, other dashboards and exports use server time (Kampala). Fine for Uganda; wrong for a commercial org elsewhere.
- [x] **Concurrency gaps.** **Done 2026-12-03:** the invoice is locked and re-measured inside the payment transaction; campaign contacts are claimed before sending. `app/api/invoices/add-payment/route.ts` checks the overpay limit outside its transaction; campaign send has only a client-side guard against two tabs messaging the same contacts.

## Low

- [x] **Dispatched stock transfers cannot be returned** (**done 2026-12-03:** "Return to source", `lib/inventory/transfer-return.ts`) (`app/(app)/inventory/transfers/actions.ts:112-115`). Add "return to source".
- [x] **Settings that do nothing.** **Done 2026-12-03:** the quote format field and its preview are removed (the column stays). `quoteFormat` in Branding is saved but numbering ignores it (`lib/documents.ts:6` has no callers); ~~`AUDIT_RETENTION_DAYS`~~ (removed 2026-12-03). Wire them up or remove them.
- [x] **Ad hoc dates remain** (**done 2026-12-03**) on the public status page (`app/status/[...jobNumber]/page.tsx:109`, can show the previous day after 21:00), intake (`components/intake/IntakeClient.tsx:44`) and the job screen (`components/jobs/JobDetailTabs.tsx:994`). Use `lib/date-eat.ts`.
- [x] **Errors that look like empty data.** **Done 2026-12-03:** intake no longer hides a database error; the payables catches are outside their transactions since the supplier-payment refactor. `app/(app)/intake/page.tsx:20-28` shows an empty queue on a database error; `app/(app)/payout-followups/actions.ts:61,93` catch failures inside a transaction, where a failed statement aborts it anyway.
- [x] **Sent receipts are named by payment id** (**done 2026-12-03**), not receipt number (`lib/notifications/share-document.ts`, receipt send). Downloads already use the receipt number.

## Environment and performance

- [ ] **The dev container restarts under a long crawl.** Opening 80-odd screens in a row in development grew memory until the app container restarted (three times). Each screen loads fine on its own; this is the dev server compiling every route, not production. Consider a higher memory limit for `mrms-app-dev`, or crawl in batches.
- [x] **Slow screens in development:** **Measured 2026-12-03:** once compiled, every listed screen answers in 0.2 to 0.5 s in development (receipts 0.85 s), so the long times were first compiles. One real unbounded read fixed: the chart of accounts summed every journal line in memory and now sums in the database. Still loading slim whole-period rows for currency-converted totals: expenses and receipts. finance expenses (14 s), accounts (11 s), finance (9 s), technicians payouts (11 s), settings profile (12 s), notification templates (10 s). Most of this is first compile; re-measure on a production build and look for unbounded queries on the slowest.

## Owner actions carried over

- [ ] Run **Data Heal** on live once, so invoices fully credited before 2026-11-29 move from Issued to Paid.
- [ ] Enter DFCU and ABSA in Settings → Branding → Terms & footer.
- [ ] Save a valid Anthropic key in the platform console.
- [ ] Test PDF download and share from the iPhone home-screen app.
- [ ] Add the TIN in Branding if VAT-registered; set up WhatsApp and email sending.


## Found while fixing (open)

- [x] **Invoice list "Outstanding" still counts drafts** **Done 2026-12-03 (owner: leave drafts out).**, which the dashboard receivables now leave out (`app/(app)/documents/invoices/page.tsx`). Changing it also moves the aging table.
- [x] **Env currency still on some dashboards:** **Done 2026-12-03** (also leads, new quotation, targets, sales, technician payouts, payables, service). ExternalTechDashboard, InternalTechDashboard, SalesPosDashboard, TechManagerDashboard, and the supplier-bill message in `app/(app)/payout-followups/actions.ts`, use `getAppCurrency()` instead of the org's base currency.
- [x] **Purchase order list "Pending" adds up POs in different currencies** **Done 2026-12-03.** (`app/(app)/inventory/purchase-orders/page.tsx:158`). Convert to base first.
- [x] **Supplier payment deletion** (**done 2026-12-03:** atomic, and a missing bill now says so; the PO number is now taken only after the request is claimed) recomputes the paid amount from an earlier read, not atomically; `createSupplierPaymentAction` still returns silently on a missing bill. A refused double submit on request → PO conversion still uses up a PO number.
- [x] **Public complaint page finds the job by number across all organisations** (**checked 2026-12-03, no change:** `Job.jobNumber` is unique across the database and the public page has no organisation to scope by, so the lookup cannot return another organisation's job) (`app/(public)/feedback/page.tsx`); numbers are unique, but scoping by org is safer.
- [x] **Admin WhatsApp tools** (**checked 2026-12-03:** every route under `app/api/admin/whatsapp` and `app/api/admin/probe` calls `assertPlatformAdmin`) (`app/api/admin/whatsapp/*`, `app/api/admin/probe`) use the global account on purpose; confirm they are limited to platform admins.

## Decisions for the owner

- [x] **An admin can still reset their own account** (**decided 2026-12-03: refused.** A platform admin changes their own password with the current one, or recovers through the platform) from Settings even when they are a platform admin (care's admin is both). Other people's platform-admin accounts are now refused. Refuse self-reset too?
- [x] **Campaign messages that fail are closed as DEAD** (**decided 2026-12-03: keep as is**) rather than left for the retry job, so a later re-send cannot reach the customer twice. Prefer automatic retry instead?
- [x] **Front desk and finance no longer manage assessment reports.** **Decided 2026-12-03: added back** (reports, not warranty). Drafting, publishing and deleting reports now need diagnosis or approval rights (admin, manager, ops, tech manager, technicians on their own jobs). If front desk publishes reports to customers in practice, they need adding back.
- [x] **Internal technicians can only download quotation and job card PDFs for jobs assigned to them** (**decided 2026-12-03: any job in the organisation**), as for assessment reports. Exempt technicians with wider permissions?

## Fixed (2026-11-29, in the working tree)

Security
- Platform console refuses users who must change their password; a company admin can no longer reset a platform admin's password or two-step sign-in.
- Mutating invoice and quotation API routes (bulk void, add payment, invoice actions, bulk email / WhatsApp / convert, create quotation) check read-only and suspended workspaces and the forced password change; creating a quotation is gated by the Invoicing module.
- A company without its own WhatsApp setup no longer sends from Eagle Info's number (including the old-schema fallback sends); the settings page no longer shows Eagle's number to other companies.
- Public repair requests: an unknown shop link returns "not found" instead of filing under Eagle Info; confirmations carry the right organisation; Eagle's alert email only receives Eagle's requests.
- Photo upload gated by the Jobs module; cron secret compared in constant time; branch list passed as plain data.

Finance and reports
- Bank screen totals only the company's own transactions (they summed every company).
- Receivables and overdue totals convert foreign invoices properly and count credit notes; drafts are no longer owed or overdue.
- Overdue reminders never go out for draft invoices.
- Editing a receipt is capped at what is actually owed (credits and currency included), for sales too.
- Invoice list "Outstanding" sums in the base currency.
- Cash flow and Reports no longer count refunds as money in; refunds show as money out.
- Finance dashboard: collections not double-converted, overdue by due date and balance, payments by date received.
- Admin dashboard "Repairs" figure is repairs only.
- Dashboards, cash flow, reports export and receipt detail use the company's currency; the export no longer turns a database error into an empty file.
- Campaign sends report failures and do not mark failed contacts as sent; campaign actions check the role and refuse to delete a campaign that has sent messages.
- Quotation "View invoice" opens the actual invoice.
- Bulk invoice email / WhatsApp / void report real counts and say when nothing went; the invoice WhatsApp action reports a failed send.

Repairs, clients and portal
- Job payments and payout follow-up payments are recorded in the right currency; job screen labels and the job list use the company's currency.
- Job list shows the amount actually owed; running balances on the job subtract credits.
- Portal receipt balance counts credit notes.
- Portal quote approval moves the job to approved; portal message limit and stale quotes show an error instead of failing silently.
- Only admin, ops and front desk can reply to customers in the portal.
- Complaint page shows the shop's own name.
- Sending a statement reports success or failure.
- Assessment reports and warranty need the right permissions; internal technicians download quotation and job card PDFs only for their jobs.
- Portal complaint links open the repair; dates use East Africa time.

Inventory and procurement
- Reversing a goods-received note is all or nothing.
- A part reservation cannot be fitted or released twice.
- Supplier bill payments cannot overpay under concurrent use, and refusals are shown.
- A purchase request cannot be converted to two purchase orders.
- Part and branch ids from forms are checked against the company.
- New purchase orders take the company's currency; procurement documents fall back to the company's own name and currency.
- Errors from stock adjustments and stock counts reach the user.
