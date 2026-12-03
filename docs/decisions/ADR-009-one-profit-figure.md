# ADR-009: A period has one profit figure

Status: accepted (owner, 2026-12-03). Issue #26.

## Context
Four screens each computed a month's profit by their own rules: the ledger
Profit & Loss, the Reports page, the finance home and the cash flow report.
They disagreed on whether refunds, technician cost and the cost of stock
count, and on where a month starts. The same month showed four results.

The ledger recognises stock cost when a supplier is paid. Supplier payments
are rarely recorded, so on the ledger stock sold costs nothing. The ledger
also has no entries for payments received before it was introduced.

## Decision
1. Profit is money in less the cost of what was sold:

   money in (payments received, and old jobs marked paid with no invoice)
   - cost of external repairs
   - cost of goods sold (cost of the items sold, at the cost when sold, less returns)
   = gross profit
   - operating expenses (when paid)
   - refunds
   = net profit

2. Cost of external repairs is the technician payouts recorded in the period.
   A job marked "technician paid" with no payout rows counts its full cost on
   the date it was marked, so months before payouts were recorded keep their
   cost.
3. Periods follow the organisation's calendar, never the server's.
4. The ledger is left as it is: no entries are added for earlier payments,
   and posting is unchanged.

## How it is reached
- `lib/finance/period-figures.ts` (`loadPeriodFigures`) is the only place the
  rule is written. Reports (period and year to date), the finance home
  ("Profit this month") and the headline of the Profit & Loss screen read it.
- The Profit & Loss screen lists the ledger accounts below the headline as
  the ledger view. Its total differs from the profit figure wherever the
  ledger's rules do (stock cost at supplier payment; no entries before the
  ledger began).
- Cash flow stays a report of cash in less cash out. It now counts what was
  paid to external technicians, by the same rule as 2.
- `statementPeriod` in `lib/date-ranges.ts` gives the Profit & Loss and cash
  flow screens their period in the organisation's calendar.

## Rejected
- The ledger as the profit figure: it would need cost of goods posted at the
  sale and entries added for past payments, both of which change what the
  books say for past months.
- Technician cost only when paid out: months before payouts were recorded
  would lose their cost.

## Also follows the rule
- The dashboard's sales trend takes its cost of goods from the same events
  (`loadCostOfGoodsEvents`, sales channel only), bucketed by month.
- The six-month trend on the Profit & Loss screen buckets ledger entries by
  the organisation's months.
