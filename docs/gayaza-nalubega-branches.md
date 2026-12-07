# Plan: Gayaza and Nalubega as branches

Status: proposed, 2026-12-07. Nothing has been changed.

## Where things stand

Eagle Info (`org_eis_01`) has one branch, "Eagle Info Solutions". Under it are
three stock locations:

| Location | Stock on hand | Note |
| --- | --- | --- |
| Nalubega | 68 parts, 3,733 units | the default location; the shop address on the public page is Nalubega Complex |
| Gayaza | none | |
| QA Test Store | 1 part, 2 units | a test leftover in live data |

A **branch** is a shop: jobs, sales, quotations, invoices, payments, expenses,
leads, tills, stock counts and staff belong to one, and a person on a branch
sees only that branch (ADR-012). A **stock location** is where stock sits
(ADR-008); it may belong to a branch. Today both shops are one branch, so every
figure, list and target mixes the two.

## What changes, all from existing screens (no code)

1. Settings > Branches: rename "Eagle Info Solutions" to **Nalubega**. Every
   past job, sale, invoice and payment stays on it.
2. Settings > Branches: add **Gayaza**.
3. Inventory > Locations: move the Gayaza location to the Gayaza branch.
4. Settings > Users: put each Gayaza staff member on Gayaza and each Nalubega
   one on Nalubega. Administrators stay on no branch and see both, with a
   branch picker on the dashboard, Finance and Reports.
5. QA Test Store: move its 2 units to Nalubega (or write them off), then switch
   it off.

From then on, new records follow the person who makes them, Reports and
Targets can be read per shop, and each shop can have its own branch target.

## Decisions needed from the owner

- Is renaming the current branch to Nalubega right, with all past records
  counted as Nalubega's? (The other way is to keep a neutral name.)
- Which staff work at Gayaza, and which at Nalubega?
- Does anyone work at both? They stay on no branch and see everything.
- QA Test Store's 2 units: move to Nalubega, or write off?
- Should Gayaza stock its own parts now, or keep receiving everything at
  Nalubega and transfer it?
