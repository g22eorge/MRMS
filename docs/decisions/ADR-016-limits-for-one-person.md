# ADR-016: Limits for one person

Date: 2026-12-23
Status: accepted (owner answered the four questions below on 2026-12-23)

## Context

A role decided everything a person saw. Extra permissions could add to it, but
nothing could take away. The owner has senior people who should not see the
business's money, people who only enter expenses, and salaries that nobody but
a few should see.

## Decision

1. An administrator sets six **limits** on a person, in the Limits card at
   Settings > Users > (person) > Role and access: financials, expenses,
   salaries, discounts and price changes, refunds and cancelling, downloads.
2. They are keys in `UserPermission` (`PERSON_LIMITS` in `lib/permissions.ts`),
   so every check that is given a person's permissions is given these too. No
   migration. Groups cannot carry one. Saving a role leaves them as they are.
3. **Never on an administrator** (owner). `limited()` ignores them for ADMIN.
4. **Financials hidden** (owner) keeps the price and payments on a single job,
   sale, quotation or invoice (`can.viewFinancials`). It takes away totals
   (`viewTotals`), costs and profit (`viewCosts`), finance, bank and reports
   (`viewBusinessMoney`), and the buying pages (`manageBuying`), because every
   one of those shows what things cost. Stock counts, transfers and purchase
   requests stay, without costs.
5. **Own expenses only** (owner): any staff member can be given it. They enter
   expenses and see only those they entered (`lib/finance/expense-scope.ts`).
   Finance, reports, Ask Duukar and the expense part of payables close for
   them, because each one adds up everyone's.
6. **No discounts** also refuses lowering a job's bill or a saved line, an
   Adjustment payment, and tax withheld above 6% of the invoice.
7. **Salaries** (owner) are hidden from everyone but administrators until one
   gives them. Elsewhere they are added into other costs, so totals stay true
   and no line says what they were (`lib/finance/salary-privacy.ts`).

## Consequences

- Costs are taken out on the server, never only on the screen
  (`lib/inventory/cost-privacy.ts`, `lib/jobs/history-costs.ts`).
- In the ledger and the bank a salary still shows its amount, as "Other costs",
  because the balance must agree with the bank.
- Someone who sees both the expense list and the profit report can work out
  what the hidden salaries come to.
- The Claude connector has one key and no person behind it: whoever holds it
  reads care as an administrator, salaries included.
- A line written by hand has no price to compare with, so one removed from a
  quotation or invoice and typed again cheaper is not refused.
- A new screen, file or alert with a total asks `viewTotals`, one with a cost
  asks `viewCosts`, one that gives money back asks `undoSales`, and a new
  download asks `exportData` (`exportMoney` when it carries amounts).
  `tests/unit/person-limits.test.ts` fails on a download that does not.
