# System map: how the modules connect, what was broken, and what is left

One document for the review that began on 2026-12-07: how the modules join
up, the 46 findings, the owner's decisions, and the batches that fixed them.
It replaces `docs/pending-batches.md`.

A finding struck through is fixed, with the batch that fixed it. Findings
marked ✔ were re-checked in the code by hand when found.

## Still pending

All 46 findings are fixed in code. What is left:

| What | Who | Where it stands |
| --- | --- | --- |
| Deploy batch 6 | Owner says when | Committed (bc72b759), not pushed. |
| Commit and deploy batch 7 | Owner says when | Working tree, checked: typecheck, lint, 2731 unit tests, build, audit. Three migrations, rehearsed on a copy of the data. |
| Finding 5: Meta webhook URL and app secret | Owner | Eagle's number is linked in code; the Meta app settings are yours to check. |
| Finding 14: 24 finished repairs never invoiced (about 7.3M) | Owner | Listed in Settings > Data health, "Jobs waiting for an invoice", to mark paid, owed or written off one by one. Issuing them all blind would queue 17 reminders and 7 statements at once. |
| Eagle's two old till shifts (opened June and July, never counted) | Owner | The new Till count page offers "Set it aside without a count". |
| Edit windows log a React hydration error | Not yet in a batch | `components/ui/EditDialog.tsx` (the Expenses page and others) renders through a portal the server cannot match. Harmless to the data, noisy in the console. |

## The goal, and the chain that serves it

A business takes in work (repairs, sales, leads), turns it into documents
(quotations, invoices, receipts), collects money, pays its costs (technicians,
suppliers, expenses), and reads the result (dashboards, Reports, Finance,
Targets, the assistant). Every screen that shows a figure should get it from
the same records, by the same rule, as every other screen.

```
 Leads ──► Quotation ──► Invoice ──► Payment ──► Receipt ──► Books (ledger)
   │           │            │           │                        │
   │           │            ├─ stock out (Inventory)             │
   │           │            └─ Credit note ─► Refund ────────────┤
 Intake ──► Job ──► status flow ──► Job invoice ──► Payment ─────┤
   │         ├─ parts reserved/consumed (Inventory)              │
   │         ├─ technician cost ──► Payout ──────────────────────┤
   │         └─ client messages (Outbox ─► WhatsApp/email)       │
 POS sale ──► stock out ──► Payment ─────────────────────────────┤
 Purchase request ─► PO ─► Goods received (stock in) ─► Supplier bill ─► Supplier payment ─┤
 Expense ─► Expense payment ─────────────────────────────────────┘
                                   │
     Dashboards · Reports · Finance home · Targets · AI Insights · Portal
```

Gates around everything: organisation (`orgId`), role and extra permissions
(`lib/permissions.ts`), branch (ADR-012), module switches and plan limits,
read-only and impersonation (`assertOrgCanMutate`), audit (`recordAudit`).

## Module by module

| Module | Takes from | Feeds |
| --- | --- | --- |
| Leads (`lib/leads`) | users (owner), branches, campaigns | quotations, targets (leads won), daily reminders, AI pipeline |
| Campaigns (`lib/campaigns`) | leads, clients, outbox, WhatsApp template | outbox; replies and STOP come back through the WhatsApp webhook |
| Quotations | leads or clients, parts (price, tax, cost) | invoices on conversion, follow-ups, portal approval |
| Invoices | quotations, jobs, recurring templates, parts | stock out, receivables, payments, reminders, portal, targets |
| Payments and receipts | invoices, sales, jobs | books (`pay:`), cash collections, Job.clientPaid, targets |
| Credit notes and refunds | invoices, sales | stock back in, balances, books (`refund:`) |
| Repair jobs | intake, clients, technicians, parts, branding | job invoice, client messages, payouts, warranty, feedback, revenue |
| Technician payouts | job technician cost (`resolveTechCost`) | books (`techpay:`), payables, Job.externalPaid |
| POS | parts, till | stock out, receipts, books, revenue |
| Inventory | goods received, transfers, counts | cost of goods (profit), stock value, low-stock alerts |
| Purchasing | requests, suppliers | stock in, supplier bills, payables, books (`supplier-pay:`) |
| Expenses | categories (ledger accounts), recurring templates | books (`expense:`/`expensepay:`), profit, payables |
| Books | every money event above | balance sheet, P&L, trial balance, books check |
| Messaging | job status, documents, reminders, campaigns | outbox rows, staff bell, scheduled retries |
| Targets | revenue by person, leads by person | dashboard "My leads and targets", team chart |
| Dashboards, Reports, AI | all of the above | what people read |

## Findings by kind

### A. Looks wired, is not (the `SalesTarget.actualValue` kind)

1. ~~✔ Sales dashboard team and personal target bars look targets up in the old way (`period = "2026-12"`), so targets set on the Targets page never appear there (`SalesDashboard.tsx:53-55`). AI Insights sums the never-filled `actualValue` and reads 0%.~~ **Done, Batch 1.**
2. ~~Six of eight target measures (jobs completed, number of sales, quotations sent, POS sales, satisfaction, response time) have no calculation; they show 0% for ever.~~ **Done, Batch 2.**
3. ~~✔ Ready-for-pickup reminders only go out when "Send by WhatsApp" is ticked on the policy; Eagle's is unticked, so none have gone since May (`lib/notifications/index.ts:70`).~~ **Done, Batch 1.**
4. ~~✔ Message retries and every "send later" message run once a day at 10:00 Kampala, 25 at most (`scripts/scheduler.mjs:22`).~~ **Done, Batch 1.**
5. ~~The WhatsApp webhook has never stored a reply, receipt or STOP: Eagle's own number is not mapped to its organisation.~~ **Done, Batch 1.** Still yours: the Meta webhook settings are yours to check.
6. ~~The background worker (Redis + BullMQ) runs with no job producers; overdue-repair, approval and PO-overdue alerts never fire.~~ **Done, Batch 2.**
7. ~~"Approval needed" and "Estimate sent in" notification switches: nothing ever sends them. "Job given to you" switch is ignored.~~ **Done, Batch 6.**
8. ~~Low-stock alerts fire only on manual stock adjustments, not on sales, invoices or job parts.~~ **Done, Batch 6.**
9. ~~Six extra permissions offered in Settings → Groups are checked nowhere.~~ **Done, Batch 2.**
10. ~~Brand colours are saved and never used on documents. Both "AI model" settings are never read. Departments cannot be created.~~ **Done, Batch 2.**
11. ~~✔ A one-time external technician's agreed cost never becomes the job's technician cost.~~ **Done, Batch 3.**

### B. Same figure, different answers

12. ~~Revenue per person: four rules (Reports screen, its CSV, Sales dashboard, Sales Manager tile). ✔ Invoice money with no job is credited to nobody on the Sales dashboard and CSV (`staff-revenue.ts:98`).~~ **Done, Batch 1.**
13. ~~Revenue this month: six rules, two on the Admin dashboard.~~ **Done, Batch 4.**
14. ~~Owed to you: four rules; DRAFT invoices and open till carts counted in some; 27 finished, unpaid, uninvoiced jobs (about 6.4M) in none.~~ **Done, Batch 4.** Still yours: 24 finished repairs wait in Settings > Data health for you to mark paid, owed or written off.
15. ~~Payables and technician payouts due: three status lists and two currency treatments.~~ **Done, Batch 4.**
16. ~~Overdue jobs: four rules; Manager and Tech Manager cap the count at 8.~~ **Done, Batch 4.**
17. ~~✔ Assistant counts 49 stale leads as open and adds won and lost into pipeline value (`business-metrics.ts:208-210`).~~ **Done, Batch 1.**
18. ~~✔ Reports "Leads by stage" uses `PROPOSAL`, which does not exist (`reports/page.tsx:103`).~~ **Done, Batch 1.**

### C. Money logic faults (the finance kind)

19. ~~✔ Adjustment (write-off) payments count as money in on profit, Reports, cash flow, targets and the portal (`payment-kinds.ts:20`), though nothing was received and the books never post them.~~ **Done, Batch 1.**
20. ~~Supplier transfer charges never reduce the headline profit.~~ **Done, Batch 5.**
21. ~~A later refund rewrites a closed month's profit (cost of goods follows the invoice's current status).~~ **Done, Batch 5.**
22. ~~Returned goods come off cost of goods at today's cost.~~ **Done, Batch 5.**
23. ~~✔ Goods sold through quotation → invoice never leave stock, yet their cost is counted (`document-workflow.ts:216-233`).~~ **Done, Batch 1.**
24. ~~Credit notes can put back more stock than was sold.~~ **Done, Batch 5.**
25. ~~✔ Warranty cost counts the technician twice (`lib/warranty/cost.ts:121`).~~ **Done, Batch 1.**
26. ~~Bank page cash ≠ balance sheet cash; manual bank transactions on automatic accounts bypass the books; automatic bank accounts can be deleted.~~ **Done, Batch 6.**
27. ~~Any account code can still be created with a different meaning.~~ **Done, Batch 6.**
28. ~~Recurring invoices in a foreign currency get no exchange rate.~~ **Done, Batch 6.**
29. ~~Part-paid expenses can get stuck for good when the amount is lowered.~~ **Done, Batch 5.**
30. ~~✔ Repair VAT always 18%, ignoring the business's VAT settings.~~ **Done, Batch 3.**

### D. Workflow breaks

31. ~~✔ Converting a quotation never accepts it (`document-workflow.ts:259`): it gets follow-ups, expires, and its lead never becomes Won. Sending one never marks it Sent. Lead quotations cannot be sent and become invoices with no client.~~ **Done, Batch 1.**
32. ~~✔ A job marked Delivered cannot be invoiced (`lib/documents.ts:21`) and is not counted as finished anywhere.~~ **Done, Batch 1.**
33. ~~✔ Changing a repair bill after completion leaves the invoice stale; opening the PDF later rewrites it.~~ **Done, Batch 3.**
34. ~~✔ Converting a web repair request twice makes two jobs (the Intake action skips the guarded converter).~~ **Done, Batch 3.**
35. ~~✔ A voided invoice can never be replaced (job or quotation stuck).~~ **Done, Batch 3.**
36. ~~✔ Walk-in jobs never send the client the "job received" message.~~ **Done, Batch 3.**
37. ~~Portal quotation download shows the job's bill, not the quotation.~~ **Done, Batch 4.**
38. ~~Re-saving a won lead moves its win into this month.~~ **Done, Batch 4.**
39. ~~Till sales cannot be voided though the app says to; there is no till close.~~ **Done, Batch 7.**

### E. Security and tenancy

40. ~~✔ On care, an organisation ADMIN can run Data heal across every organisation in the shared database (`settings/data-heal/page.tsx:44`, `lib/platform-admin.ts:116`).~~ **Done, Batch 1.**
41. ~~Password reset from Profile writes no audit; three admin actions go to a third audit table nobody reads, which is deleted with the user.~~ **Done, Batch 1.**
42. ~~Command palette search ignores the branch limit.~~ **Done, Batch 1.**
43. ~~Module switches guard pages, not server actions or four API routes.~~ **Done, Batch 7.**
44. ~~Currencies and document template settings skip the read-only / impersonation guard.~~ **Done, Batch 1.**
45. ~~Campaigns ignore branches.~~ **Done, Batch 7.**
46. ~~Workspace delete either fails or removes audit history.~~ **Done, Batch 7.**

## Owner decisions

### 2026-12-07

- Revenue per person, everywhere (Targets, Reports, Sales dashboard, CSV):
  **money received** — repairs, shop sales and invoices when paid, less refunds.
- **Delivered counts as finished** like Completed: invoiceable, counted in
  repair figures, finish date falls back to the delivery date.
- Targets: **calculate** jobs completed, number of sales, quotations sent and
  POS sales; **stop offering** satisfaction and response time.
- Dead parts: **remove** the idle worker and Redis, colour pickers, AI model
  fields, departments option and unchecked permissions; **rebuild** overdue
  alerts as a scheduled check.
- A lead's quotation accepted or converted **creates or matches the client**.
- The 27 finished, uninvoiced repairs are **invoiced** (rehearsed on a copy).
- Till: **fix the wording**; a till close is planned separately (done in
  batch 7 as the daily till count, which uses the till-shift records).
- WhatsApp: Eagle's number is **linked in code**; the owner checks the Meta
  webhook URL and app secret.

### 2026-12-08

- One rule per money figure: revenue is money received; owed is an issued
  invoice or a till sale with money taken; payouts due from Ready for pickup.
- Costs count when paid and stay in that month.
- "Approval needed" is staff-only; the client hears through the status update.
- Recurring invoices in another currency take the day's rate, else their own.
- Void a till sale = return and refund in one step; a daily till count.
- Campaigns belong to a branch (ADR-012); clients stay one list.
- Deleting a workspace removes its records and accounts and keeps its audit
  history, with names kept as text.

## Progress

- **Batch 1** (commit 4f0774f6): findings 1, 3, 4, 5 (in code; the Meta
  webhook settings are the owner's to check), 12, 17, 18, 19, 23, 25, 31, 32,
  38, 40, 41, 42, 44.
- **Batch 2**: finding 2 (jobs finished, quotations sent, POS sales and number
  of sales are counted from the records, in `lib/targets/counts.ts`; customer
  rating and hours to reply are no longer offered), 6 (worker and Redis
  removed; overdue repairs and late purchase orders are a daily scheduled
  check, `/api/cron/overdue`; there was no approval model to escalate), 9 (the
  six unchecked permissions removed, with a test that every offered permission
  is checked somewhere) and 10 (colour pickers, both AI model fields and the
  department target option removed; the columns stay, marked unused).
- **Batch 3** (repair jobs): findings 11 (a one-time technician's agreed
  cost is the job's technician cost), 30 (VAT on new jobs follows the
  business setting; open jobs were reset to it by migration
  `20261208120000_open_jobs_vat_follows_settings`, with a history line each),
  33 (lock once invoiced: once the job is ready and invoiced its bill and VAT
  cannot change, downloading or sending never rewrites the invoice, and its
  PDF prints the invoice as issued), 34 (Intake now uses the one converter,
  which matches the client by either phone form), 35 (voiding an invoice
  frees its job or quotation to be invoiced again under a new number) and 36
  (walk-ins get one "job received" message per visit, under the same switch
  as status updates). The technician cost is locked once a payout is
  recorded. For 14, the finished, never-invoiced jobs join Settings > Data
  health "Jobs waiting for an invoice", with the jobs that have a number
  but no invoice, to be marked paid, owed or written off one by one. On a
  copy of the dev data that is 24 of Eagle's jobs (7.3M). Issuing them all as
  owed would queue 17 payment reminders and 7 statements at once, so it is
  not done blind.
- **Batch 4** (one rule per money figure, owner 2026-12-08):
  - 13, revenue: every "Revenue" and "Money in" figure is money received
    less refunds (`lib/finance/staff-revenue.ts`: `loadMoneyReceived`,
    `loadMoneyReceivedSeries`). Repairs count in the month they were paid.
    Tiles that sum finished repairs' bills are now "Repair value". The P&L,
    its export and Reports take refunds off money in before profit. The
    revenue bar drill-down lists the invoices paid that month.
  - 14, owed to you: an issued invoice, or a till sale (not void or
    returned) that has had money taken on it. Drafts and unpaid carts are not
    debt. One rule in `lib/finance/reconciliation.ts`, read by the finance
    home, Reports, the Admin tile, the aged receivables report, client
    statements, reminders, follow-ups and the AI summary. On a job,
    `jobAmountOwed`: the issued invoice, else the bill.
  - 15, technician payouts due: due from Ready for pickup, cost less payouts
    (`technicianAmountDue` in `lib/finance/payables.ts`). The 32 old jobs
    marked paid with no payout records count as paid in full everywhere,
    the technician's own pages included. The Admin tiles, sidebar badge, job
    list filter, daily digest (now per branch, expenses net of part
    payments) and AI summary use the Payables rule.
  - 16, overdue jobs: one rule (`lib/jobs/overdue.ts`) on every dashboard,
    the "Needs action" row (was "Stuck over 7 days"), the job list rows and
    the AI summary, with no caps on the count.
  - 37: the portal quotation download is the quotation itself, by its id
    (old links by repair still open the newest one); quotations with no
    repair are listed, voided ones are not.
  - 38: "Won this month" counts by the date won, and approving a quotation
    in the portal no longer re-dates a lead already won.
- **Batch 5** (costs dated when paid, owner 2026-12-08):
  - 21, cost of goods: counts in the month a sale or invoice was first fully
    paid, and stays there. `Invoice.costOfGoodsAt` and `Sale.costOfGoodsAt`
    (migration `20261208150000_cost_of_goods_date`, filled from today's paid
    dates) are set once by `lib/commercial/payment-sync.ts` and never
    cleared, so a later refund does not move cost out of a closed month.
  - 22, returns: a credit note takes goods off cost of goods at the cost they
    were sold at (the original line's `costAtSale`), not the product's cost
    today.
  - 24, credit notes: a credit note cannot return more units of a line than
    are left after earlier credit notes.
  - 20, bank charges: transfer charges on supplier payments are their own
    "Bank and transfer charges" line, taken off profit in the month paid, on
    the P&L, its export, Reports and the finance home.
  - 29, expenses: each expense payment counts when it is paid, in profit and
    on the Expenses page (whose "This month", "This year" and trend now use
    the business's months). "Still to pay" is what is left on each expense.
    A part-paid expense can be lowered to no less than what is paid; lowered
    to exactly that, it is paid, dated by its last payment.
- **Batch 6** (switches, stock, bank, accounts, rates, owner 2026-12-08):
  - 7: staff get "Approval needed" when a job moves to Awaiting approval
    (the client hears through the status update) and "Estimate sent in" when
    an external technician enters or changes their price. "Job given to you"
    follows the technician's own switch.
  - 8: the daily check (`/api/cron/overdue`) also sends each manager whose
    stock alerts are on one list of items at or below their reorder level,
    however the stock went out. Hand adjustments still alert at once.
  - 26: automatic bank accounts (till, mobile money, bank) show the books'
    balance, take no typed transactions and cannot be deleted. Posting or
    voiding a manual journal on 1010, 1020 or 1030 moves them too. Found on
    the way: voiding a journal entry undid it twice (the entry left the
    books and a reversal was posted as well). A voided entry now stays in
    the books beside its reversal (`JOURNAL_IN_BOOKS`); Eagle had none.
  - 27: a code the app posts to (core accounts, expense category accounts)
    can only be created with its standard type, and is locked; a duplicate
    code is refused with a message instead of an error page.
  - 28: an invoice raised from a recurring invoice in another currency takes
    the day's published rate, else the rate saved on the recurring invoice,
    which is now required for another currency.
- **Batch 7** (till, module switches, branches, audit, owner 2026-12-08):
  - 39: a manager voids a till sale from its menu in one step
    (`lib/commercial/void-sale.ts`): what is not yet returned goes back into
    stock on a credit note, the money still held is paid back on each method
    it came in on, and the sale is Void. Money received and profit come out
    unchanged in the month voided. A daily till count (`/pos/till`,
    `lib/pos/till-count.ts`): open with the float, count at the end of the
    day; it keeps what should have been there (opening cash, plus cash taken,
    less cash refunds and cash expenses at the branch) and the difference, for
    managers. Migration `20261208190000_till_count`.
  - 43: every server action in a module's area refuses when the module is
    off (`assertModule`, with words on the error page); the routes behind
    switched-off pages answer 403; Finance is closed with Invoicing; public
    repair requests stop when repairs are off; the scheduled jobs pass over a
    business with the module off. Product creation from the line editor stays
    open, as decided before, for shops on point of sale alone.
  - 45: a campaign takes its maker's branch (administrators choose one);
    someone limited to a branch sees, edits and sends only its campaigns, and
    lead groups are that branch's leads. Migration
    `20261208170000_campaign_branch` put Eagle's one campaign on its main
    branch.
  - 46: deleting a workspace now succeeds and keeps its audit history. Audit
    entries no longer depend on the organisation or the accounts; the names
    are kept on the entry (migration `20261208180000_audit_outlives_workspace`,
    1,523 entries and 6 access changes filled on a copy of the data).
