# ADR-012: A staff member's branch applies everywhere

Date: 2026-12-06
Status: accepted (owner's decisions, asked before the build); not built yet

## Context

`User.branchId` exists and no screen sets it. `Job`, `Sale`, `Expense`,
`Receipt`, `Lead`, `FieldVisit`, `CashierShift`, `SalesTarget` and
`StockLocation` carry a `branchId`, but only targets, field visits, the till
and stock locations ever write it, and no list is filtered by it. Quotations,
invoices, payments, refunds, credit notes and delivery notes have no branch
column at all. A business with more than one branch therefore sees one mixed
set of records.

## Decision

- **Who is limited.** A staff member with a branch sees and makes records for
  that branch only. An administrator sees every branch and can pick one to
  look at. A staff member with no branch sees everything, as today.
- **What is shared.** Clients, products, prices and suppliers are one list
  for the whole business. Jobs, sales, quotations, invoices, payments,
  expenses, leads, field visits, tills and stock counts belong to a branch.
- **Old records.** Every existing record goes to the business's main
  (default) branch, by a migration that checks first and stops if a record
  would be left without one.
- **Reports and the dashboard.** A branch-limited staff member's figures,
  reports and downloads cover their branch only. Administrators get a branch
  picker there.

## Consequences

- The limit is a server-side filter, like `orgId`: one helper gives the
  branch condition for the signed-in user and every business query uses it.
  Hiding in the page is not enough.
- New branch columns are needed on the document models that lack one, each
  required after the backfill.
- A record takes the branch of the person who makes it; an administrator
  chooses. A document made from another (invoice from a job, receipt from an
  invoice) takes its source's branch.
- Settings, Users gets a "Branch" box; changing it is audited.
- External technicians stay limited as they are; a branch never widens what
  a role may see.
