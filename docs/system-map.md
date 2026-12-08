# System map: how the modules connect, what was broken, and what is left

One document for the review that began on 2026-12-07: how the modules join
up, the 46 findings, the owner's decisions, and the batches that fixed them.
It replaces `docs/pending-batches.md`.

Only findings still open are listed; fixed ones are removed, and the
Progress section says which batch fixed each. Findings marked ✔ were
re-checked in the code by hand when found.

## Still pending

All 46 first-pass findings are fixed in code. The second pass found 54
more (47 to 100): batches 8 and 9 fixed 37, and the 17 below are still open.
What is left for the owner:

| What | Who | Where it stands |
| --- | --- | --- |
| Finding 5: Meta webhook URL and app secret | Owner | Eagle's number is linked in code; the Meta app settings are yours to check. |
| Finding 14: 24 finished repairs never invoiced (about 7.3M) | Owner | Listed in Settings > Data health, "Jobs waiting for an invoice", to mark paid, owed or written off one by one. Issuing them all blind would queue 17 reminders and 7 statements at once. |
| Eagle's two old till shifts (opened June and July, never counted) | Owner | The new Till count page offers "Set it aside without a count". |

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

## Second pass (begun 2026-12-08)

Five audits over the whole system after the first 46 were fixed: money
figures; stock, purchasing and the till; documents and the client portal;
repair jobs, messaging and the scheduler; tenancy, roles and branches. Each
finding was reported with file and line and, where it touches money, with
counts from the development data. ✔ marks a claim re-checked by hand.
**Decision** marks one that needs the owner before it is fixed.

### Stock, purchasing and the till

52. **Decision.** Parts fitted on a repair count as cost only if the invoice has a line for them, and at today's cost (`job-invoice-lines.ts:150-171, 245-258`; EIS/JOB/2026/11/0004, 17,000 missing). Cost on the day fitted, or the day paid?
55. **Decision.** Stock always moves at the default location whatever the branch. One store per branch?
57. **Decision.** A supplier bill against an order is capped loosely (`supplier-bills/actions.ts:91-129`). Cap at the order value or at what was received?
58. **Decision.** Old stock adjustments are unsigned: 17 of 82 parts' ledgers disagree with the quantity on hand (+40,673). Approve a checked data correction?

### Documents and the client portal

60. **Decision.** The portal never shows repair quotations (22 jobs have one, stored only as a number), so its Approve button cannot be reached; and a portal approval leaves the job Awaiting approval and records it differently from staff. Should clients approve repairs in the portal, and does that start the repair?
61. **Decision.** A quotation raised from a job sends the job's bill as its PDF, and the assessment PDF prints the newest quotation even when it is a draft or void. None exist yet. Keep "job" as a quotation source, or remove it?
64. **Decision.** The portal ignores the module switches (repair requests still accepted with Jobs off, invoices still shown with Invoicing off) and the organisation's active flag. Should the portal follow the switches?
66. **Decision.** Five quotations converted to invoices still read Expired, so the acceptance rate under-reports wins. Correct them; is the lead's win date the invoice date or today?
68. **Decision.** A repair quotation's amount is never stored, so re-sending prints today's bill under the original number. Store the quoted amount, or number a new quote when the bill changes?
69. **Decision.** Recurring invoices and expenses have no branch (all land on the main branch; anyone can see and change every branch's templates) and recurring invoices carry no VAT. Templates per branch? VAT on recurring invoices?

### Repair jobs, messaging and the scheduler

73. **Decision.** Client messages go out at any hour and on every status flip (8 in four minutes past midnight to one client). A send window for all client messages or automated ones only, and how long to merge quick flips?
77. **Decision.** Intake approve and reject messages skip the outbox; payment confirmations and warranty messages ignore the client-updates switch. Which messages should the switch cover?

### Tenancy, roles and branches

87. **Decision.** A lead given to someone on another branch stays on the maker's branch, and the assignee cannot open it. Lead follows the assignee, the administrator picks, or refuse?
90. **Decision.** Downloads fail during impersonation (closed, no leak); the outbox shows every branch's messages to branch-limited staff. Should the outbox follow the branch limit?

### Money figures

98. **Decision.** The P&L, VAT return, trial balance and balance sheet show the whole business to a branch-limited finance user, against ADR-012. Close the books pages to them, or put the P&L and VAT on their branch?
99. **Decision.** VAT collected counts as revenue and profit, and the books never post VAT owed (account 2100 is empty; 558,000 VAT sits on Eagle's open invoices). Voiding a sale removes its VAT from the month it was reported in. Is profit gross or net of VAT; should payments post VAT to 2100; does a void's VAT come off in the month voided?
100. Lesser: three different "taken today" figures; portal shop purchases show unpaid carts as due, and the portal repair page labels a base-currency amount in the invoice's currency; Reports count only Completed as finished (not Delivered) in technician performance, device insights and turnaround; the assistant's supplier payments ignore currency; old foreign-currency payments without a rate count as 0.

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

### 2026-12-08, second pass (batch 8)

- The till count takes off cash technician payouts, cash supplier payments and
  expenses paid in cash at the branch, as the books' till account does.
- The till count is blind: the expected figure shows only after the count.
  Only people who can process refunds set a till aside, and both are audited.
- A client's WhatsApp reply alerts the job's assignee and the branch's front
  desk; a reply that matches no job alerts front desk and managers.
- A suspended workspace may pay and cancel; read-only accounts and
  impersonation may do neither.
- Sending to customers counts as a change under read-only, as bulk sends and
  invoice email already did.

### 2026-12-08, second pass (batch 9)

- An invoice with a credit note, or whose cost has counted, cannot be voided:
  it stays paid with its credit note, which already undoes it.
- A return comes off cost of goods only when the goods come back; a write-off
  never does.
- Rating, tracking and complaint links travel as template fields; the owner
  submits the new templates to Meta, and the old ones go on without links
  until then.
- Clients get no message for the outsourcing statuses.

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
- **Batch 8** (second pass): findings 47, 54, 59, 62, 72,
  76, 80, 81, 82, 83, 84, 85, 86, 88, 91, 92, 93, 94, 96, 97. Read-only guard
  on data heal, billing, every document send and outbox retry; branch limit on
  staff alerts, job photos and the payouts download; the unused repair
  request PATCH route removed; the till counts every cash payout and is blind
  to cashiers; the Finance dashboard, invoice CSV, refunds, receipts, front
  desk, assistant, cash flow and Admin dashboard follow the one rule for owed,
  write-offs, technician cost and expenses; organisation logos on all PDFs;
  void documents not sent; client replies matched and alerted.
- **Batch 9** (second pass): findings 48, 49, 50, 51, 53, 56, 63, 65, 67,
  70, 71, 74, 75, 78, 79, 89, 95. An invoice with a credit note or a counted
  cost is not voided; a credit note restocks only what the invoice took, and a
  return comes off cost when the goods come back; a received or void-sale
  credit note is not deleted; reversing a goods received note takes its cost
  back out of the average and is refused once billed; till sale edits lock the
  sale and cannot drop below what was paid; expired quotations are not chased;
  the portal opens the issued invoice; manual reminders count against the
  daily limit and the ceiling is compared in the business's currency; a job
  with payouts or held parts is not deleted, and deleting or moving a job
  cancels its queued messages; two status saves cannot both land; daily jobs
  missed in a restart run at start-up and retries follow the module switches;
  nothing goes to the client while a repair is outsourced; delivered jobs get
  the rating link, and the link templates for Meta are drafted in
  `docs/whatsapp-link-templates.md` for the owner to submit.
