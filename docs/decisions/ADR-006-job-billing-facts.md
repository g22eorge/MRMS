# ADR-006: Where a job's billing facts live

## Context
`Job` stores its own copies of facts that other records own
(`prisma/schema.prisma:681-704`): `clientPaid*`, `clientPaymentRef`,
`externalPaid*`, `externalPaymentRef`, `invoiceNumber`, `invoiceIssuedAt`,
`quotationNumber`, `quotedAt`.

Each copy has several writers:

- `clientPaid`: a manual flag in `updateJobAction`
  (`app/(app)/jobs/[id]/actions.ts:588-598`), an automatic "nothing to collect"
  settle on close (`:632-663`), and the derived value from
  `lib/commercial/payment-sync.ts:201-215`.
- `externalPaid`: a manual flag (`actions.ts:578-586`) that records no
  `TechnicianPayout`, the derived value in `recordTechnicianPayoutAction`
  (`:1282-1289`), and `app/(app)/payout-followups/actions.ts:78,449`.
- `invoiceNumber`: `lib/pdf/generate-invoice.ts:215` and `:241-270` (the
  render-and-send path stamps a number on the job without creating an Invoice),
  `actions.ts:1033,1157`, `lib/commercial/document-workflow.ts:298`,
  `lib/document-number-heal.ts:147`.
- `quotationNumber`: `lib/pdf/generate-quotation.ts:73-97` allocates a job-level
  quotation number that is unrelated to the `Quotation` model, while
  `lib/inventory/consume-repair-parts.ts` reads ACCEPTED `QuotationItem` rows.

Development data (imported production, read 2026-12-02): 23 jobs carry an
invoice number with no Invoice; 22 carry a quotation number with no Quotation;
58 are `externalPaid`, of which 32 have no `TechnicianPayout`; 2 are
`clientPaid` with a bill and no Invoice.

## Problem
The job and its documents can disagree, and nothing says which one is right.
Reports that read the job and reports that read the documents give different
answers.

## Questions to decide
1. **Quotation.** Is a repair job's quotation (a) the job-level quote PDF with
   its own number, or (b) a `Quotation` document? If (b), the job quote path
   must create one.
2. **Paid without an invoice.** May a job be "paid" with no Invoice and Payment
   behind it? If not, the manual `clientPaid` flag goes.
3. **Technician paid without a payout.** May a technician be "paid" with no
   `TechnicianPayout`? If not, the manual `externalPaid` flag goes, and the 32
   existing rows need a payout record or a recorded exception.
4. **A sent invoice PDF.** Does sending or downloading a job invoice issue an
   Invoice, or only render one? Today it burns a number without a record.

## Options Considered
1. Keep the columns as caches, but give each one a single writer that derives it
   from the owning record.
2. Derive the facts on read from Invoice, Payment, CreditNote, Quotation and
   TechnicianPayout, then drop the columns with a checked migration.

## Decision
Decided by the owner 2026-12-02.

1. **A repair job's quotation is a job-level document, the repair quote.**
   `Job.quotationNumber` and `Job.quotedAt` are its rightful home, not copies
   of a Quotation. `Quotation` stays the sales and standalone quote. The two
   are named apart in `GLOSSARY.md`. Nothing to migrate.
2. **"Client paid" follows the job's Invoice.** A job is paid when its Invoice
   is paid (or it has nothing to charge, which issues a PAID zero invoice).
   No manual flag: `Job.clientPaid` is written only by the payment sync.
3. **A technician is paid only by recording a payout.** The TechnicianPayout
   records are the proof; `Job.externalPaid` is written only when payouts are
   recorded, and only true once they cover the technician cost. The 32 jobs
   already flagged paid with no payout record keep their flag as history: no
   payout rows or ledger postings are created for them.
4. **Sending a job invoice issues it** (issue #12, done in `86d32cf5`).
   `issueJobInvoice` is the one place a job's Invoice is created or updated.

Overall: option 1 now (one writer per cached column), option 2 (derive on
read, drop the columns) later, once nothing reads them.

### Slice 5 (2026-12-03): reads stay on the columns, for now

The owner approved switching reads to the records while keeping the columns.
On doing it, each switch either changed nothing or undid an owner decision:

- `clientPaid` is written only by the payment sync, from the invoice, so
  reading the invoice gives the same answer with an extra join on every list
  and dashboard.
- `externalPaid` carries the 32 pre-ADR flags the owner chose to keep as
  history; reading payout records would hide them.
- `invoiceNumber` carries the 18 numbers awaiting the owner's check with the
  shop; reading the Invoice would hide them before that decision.

So slice 5 enforces the invariant that makes the columns safe to read
instead: one writer per fact, guarded by
`tests/unit/job-billing-fact-writers.test.ts`. Revisit switching reads (and
option 2) once the 18 jobs are resolved.

### The jobs awaiting an invoice (2026-12-03)

The owner marks each of the remaining jobs (a number and a bill, no Invoice,
not paid) on Settings > Data Heal: paid (invoice issued, payment recorded on
the date given), owed (invoice issued unpaid) or write off (invoice issued
and cancelled by a credit note). `lib/commercial/legacy-job-invoices.ts`.
The job columns stay: each has one writer, and the owner chose to keep them.

## Consequences
- Tracked in the GitHub issues for job billing facts and for moving invoice
  issuing out of the PDF renderer.
- Dropping columns follows the rule in AGENTS.md: check the data and stop if
  rows would be lost or orphaned.

## Date
2026-12-02

## Status
ACCEPTED by owner 2026-12-02.
