# Plan: set up your books, and a books check

Status: built, 2026-12-07.

## Why

The books are cash-basis: an entry is written only when money moves
(`lib/accounting/post.ts`). Every entry balances, so the trial balance and the
balance sheet always say "balanced" even when the books are far from complete.
A shop owner has no way to enter where the business started, and nothing tells
them what is missing. Explanations alone do not fix that; the app has to ask for
the starting position and show the gaps.

## What the owner will see

1. **"Set up your books"** in the onboarding checklist (`lib/onboarding-checklist.ts`),
   leading to a short page at `/finance/setup` with plain questions:
   - How much cash is in the till today?
   - How much is on mobile money?
   - How much is in the bank?
   - Roughly what is your stock worth at cost? (suggested from stock items, editable)
   - Do you owe a loan? How much?
   - The date these figures are for.

   Saving writes one balanced journal entry on that date: each amount to its
   account (Till 1010, Mobile Money 1020, Bank 1030, Stock 1200, Loan 2400) and
   the difference to Owner's Equity 3000. Each figure is its own entry,
   `opening:<code>`; saving again reverses a changed figure and posts it as
   `opening:<code>:amend:N`, so there is never a second live figure.

2. **A "Books check" page** at `/finance/check`, linked from the finance home.
   It lists plain findings, each with the button that fixes it:
   - No starting position entered.
   - Till, mobile money or bank not checked for 14 days.
   - Payments, refunds or expenses with no books entry (history from before the
     ledger, or items waiting for an exchange rate).
   - Unpaid invoices and unpaid supplier bills: shown with their totals and
     a note that they reach the books when paid, so the owner knows they exist.
   - Bank accounts added by hand that have moved but are outside the books.
   - The trial balance difference, if it is ever not zero.

   "Balanced" on the trial balance stays, but the finance home shows the
   books-check count beside it, so balanced is never read as complete.

3. **One sentence at the top of each finance page** saying what it answers,
   e.g. "Balance Sheet: what the business owns and owes today".

4. The assistant's finance answers already match how the books work
   (`lib/ai-knowledge/finance.ts`, entry `fin-books-balance`). Keep them in step
   with this work.

## Deliberately left out of the starting position

Money customers owe and money owed to suppliers. In cash-basis books a payment
is booked as a sale when it arrives, so entering old debts as opening balances
would count that money twice. Unpaid invoices and bills stay on Aged
Receivables and Payables, and the books check shows them.

## Slices (one push of five)

1. `/finance/setup` page and the opening entry. Stock is suggested from stock
   items (quantity times cost) and can be changed. Unit tests: the entry
   balances, and saving twice keeps one entry.
2. Onboarding checklist step "Set up your books", done once the opening entry
   exists, plus the one-line explanation on each finance page.
3. `lib/finance/books-check.ts` returning the findings, with unit tests per
   finding against the scratch database.
4. `/finance/check` page and the count on the finance home.
5. Each expense category posts to its own expense account (Rent, Salaries,
   Utilities ...), created on first use. Expenses already in the books stay
   on Operating Expenses 6000; nothing is re-posted.

Each slice: typecheck, lint, unit tests, build, and a browser check at laptop
and phone width on the scratch data.

## Decisions (owner, 2026-12-07)

- **Stock at the start:** suggested from stock items, editable.
- **Expense categories:** each category gets its own account.
- **VAT:** not in this plan; decided later, with the accrual question.
- **Teaching outside the app:** short WhatsApp videos, one per task, once the
  setup page exists.

## Larger questions, not in this plan

Moving the books from cash-basis to full accrual (invoices, credit notes,
supplier bills and stock reaching the books when they happen) would make the
balance sheet show debts and stock properly. It touches every money path and
the headline profit rule (ADR-009), so it needs its own decision record first.
