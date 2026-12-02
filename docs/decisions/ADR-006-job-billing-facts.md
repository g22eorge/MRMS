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
Questions 1 to 3 and the overall option: OPEN. Recommendation: option 2,
reached through option 1 (single writer first, columns dropped once nothing
reads them).

Question 4, decided by the owner 2026-12-02: **sending a job invoice issues
it.** Downloading already did. Sending by WhatsApp or email now creates the
Invoice record first, so a sent invoice is always in receivables and on the
client's statement. The PDF renderer never writes; `issueJobInvoice` in
`lib/commercial/job-invoice.ts` is the one place a job's Invoice is created
or updated (issue #12). The 23 jobs already carrying a number with no
Invoice record are left untouched and belong to issue #11.

## Consequences
- Tracked in the GitHub issues for job billing facts and for moving invoice
  issuing out of the PDF renderer.
- Dropping columns follows the rule in AGENTS.md: check the data and stop if
  rows would be lost or orphaned.

## Date
2026-12-02

## Status
PROPOSED. Question 4 accepted by owner 2026-12-02; questions 1 to 3 open.
