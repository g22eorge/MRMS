# ADR-008: Every stock movement has a location

Status: accepted (owner, 2026-12-03). Issue #17; shapes #18.

## Context
`Part.qtyOnHand` is a part's total stock. `PartLocationStock` holds the same
stock per location. Purchase receipts, transfers, stock counts and job
reservations update the location row. Sales, invoices, credit notes, manual
adjustments and repair consumption update only the total. So the two figures
drift apart as soon as both kinds of movement touch a part.

A stock count showed the damage this can do. It measured the count against the
location row and then corrected the total by that variance, so stock sold since
receipt was subtracted a second time, and a part with no location row had its
whole count added to the total.

## Decision
1. Every stock movement names a location. A part's total is the sum of its
   location stock.
2. Each organisation has a default location. A movement that does not say
   where it happened (a sale, an invoice, a manual adjustment) uses it.
3. Stock that is on a part's total and on no location row is at the default
   location. The same holds for a shortfall: stock sold without a location was
   sold from the default location.

## How it is reached
- Now (#17): stock counts follow rule 3. `lib/inventory/stock-count.ts`
  measures a count against the location row plus, at the default location,
  the unlocated remainder; approving a count corrects the location row and the
  total by the same amount. Until the default is stored, it is the
  organisation's oldest active location.
- Next (#18): one stock module is the only writer of totals, location rows and
  ledger rows, and resolves the default location itself. A checked migration
  assigns existing unlocated stock to each organisation's default location and
  stores which location is the default.
- `PartLocationStock.qtyOnHand` is `Int` and `Part.qtyOnHand` is
  `Decimal(18,3)`. #18 makes them the same type; until then a count that would
  need a fractional location quantity is refused.

## Rejected
- Locations for transfers only, counts on the total: location figures keep
  drifting from the shelf.
- Dropping location stock: removes transfers and per-location counts that
  exist today.
