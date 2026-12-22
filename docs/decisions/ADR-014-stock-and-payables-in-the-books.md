# ADR-014: Stock, supplier bills and cost of sales in the books

Date: 2026-12-23
Status: accepted (owner asked for it on 2026-12-23, decided by the agent
while the owner was away; review welcome) and built

## Context

ADR-009 gave a month one profit figure, worked out from documents, and left
the ledger as it was. The ledger counted a supplier payment as cost of sales
the day it was paid, VAT inside, and never booked a cost when goods were sold.
So the ledger lines under the Profit & Loss headline, the trial balance and the
balance sheet told a different story from the headline: on the care data for
September 2026 the headline net profit was 2,617,300 and the ledger's 8,982,400.
The balance sheet had no stock, no money owed to suppliers and no purchase VAT.

## Decision

From a month the business chooses (`Organization.stockBooksFrom`, always the
first day of a month), the ledger keeps stock and supplier bills like this,
all in base currency:

| Event | Entry |
| --- | --- |
| Bill posted | Dr 1200 Stock (before tax), Dr 2100 VAT (the bill's tax), Cr 2000 Owed to suppliers |
| Bill changed while unpaid | its entry reversed and posted again |
| Bill cancelled | its entry reversed |
| Supplier payment | Dr 2000 (the bill's share, at the bill's rate), Cr cash (what left the account); a difference in rate goes to 1200 |
| Transfer charge | unchanged: Dr 6100, Cr cash |
| Supplier credit note | Dr 2000, Cr 1200 (before tax), Cr 2100 (its tax) |
| Credit used on a bill | nothing: it nets inside 2000 |
| Refund from a supplier | Dr cash, Cr 2000 |
| Goods sold | Dr 5000 Cost of sales, Cr 1200, by day, from the same events as the headline (`loadCostOfGoodsEvents`) |

- **One opening entry** on the first day: Dr 1200 the value of stock on hand
  (quantity times average cost), Cr 2000 what is still owed on bills dated
  before that day, and the difference to 3000 Owner's equity.
- **Months before stay as they are.** Nothing earlier is reposted. A
  supplier payment dated before the start month keeps its old entry.
- **Cost of sales by day.** `/api/cron/books` posts each day's cost of goods
  sold as one entry, `cogs:<day>`. When a day's figure changes (a payment
  recorded late, a return), its entry is reversed and posted again. A day in a
  closed period is left alone.
- **Dates.** A bill's entry is dated on the bill. One dated in a closed period
  is dated on the first open day instead, so a late bill can still be entered.
- **Who gets it.** A business created after this change starts with it on from
  its first day. An existing business keeps the old way until an administrator
  picks the start month in Finance, Set up. For care the suggestion is January
  2027, the first month not yet under way.

## Consequences

- From the start month, the ledger's net profit is the headline profit, less
  what the headline leaves out by its own rule (exchange differences, and the
  few jobs marked paid with no invoice), and the balance sheet shows stock,
  money owed to suppliers and purchase VAT.
- Money owed to suppliers is only right if supplier payments are recorded.
  Bills paid but never recorded as paid will show as owed in the opening entry;
  clear them first.
- Stock on the books drifts from the stock list's value wherever stock is
  adjusted, counted or transferred without a bill. A later change can post
  those movements too.

## Rejected

- Reposting every month since the ledger began: it changes months already
  reported and, where the books are closed, cannot be done.
- Booking cost of sales inside each sale, invoice and credit note flow: about a
  dozen code paths, each of which would have to agree with
  `loadCostOfGoodsEvents`. Posting from that one function keeps one rule.
