# ADR-013: The basic plan is free with no end date

Date: 2026-12-13
Status: accepted (owner's decision) and built

## Context

The website offers a free plan (`STARTER`, shown as "Duukar"). Every new
business was given a 30-day trial date whatever its plan, so one on the free
plan became read-only after a month, and Billing offered no way to stay on it.

## Decision

- **Free means free.** `getOrgAccess` never makes `STARTER` read-only for a
  date or a billing status. Only switching the organisation off does. Its plan
  limits (2 team members, 20 jobs a month and so on) still apply.
- **Sign-up.** A business whose modules fit the free plan starts with no trial
  date. One that picks a paid module gets a 30-day trial of that plan, as before.
- **Moving to it.** When a trial or paid time is over, or during a trial, an
  administrator can move to the free plan in Settings, Billing
  (`lib/billing/free-plan.ts`). It is a choice, never automatic, and it is
  refused while paid time is left. Modules the free plan does not cover switch
  off in the same transaction; no record is deleted.
- **One trial.** The 14-day trial is for a free business with no trial date.
  The date is kept when a business moves to the free plan, so nobody can take
  one trial after another.

- **One way on.** The platform console setting the plan to free goes through the
  same function, so paid modules never stay on. Module switches lock the
  business's row and re-read its plan.

- **Quotations and invoices** (owner, 2026-12-13). Invoicing is part of the
  free plan, with 10 quotations and invoices a month
  (`PLAN_LIMITS.maxDocumentsPerMonth`, `claimDocument`); paid plans have no
  limit. Finance comes with it, because it is the same module. Receipts,
  delivery notes and credit notes do not count, nor does an invoice from a job
  or from a quotation. They are counted from the audit record, so deleting or
  voiding one gives nothing back. Clients are not limited: a name can be typed
  on a document, so a client limit would not hold and would discourage saving
  them. For the same reason the customer on a document is fixed once it is sent
  or paid, on the free plan only (`lib/billing/document-customer.ts`).
  A business that picks Invoicing at sign-up still starts with the 30-day trial
  (`signUpPlanForModules`), and can move to the free plan during or after it.
  Invoicing was switched on once for every business already on the free plan
  (migration `20261213180000`). A receipt, refund or delivery note for a repair job opens with
  Repairs alone (`moneyDocumentDenied`).

## Consequences

- The free plan is stored as `STARTER` with status `TRIALING`. Show it with
  `platformStatus`, and never count it as a trial.
- People already in the business stay when it moves to the free plan, even
  above the limit of 2; no one can be added until it is under the limit. Branches and an uploaded
  logo stay too.
