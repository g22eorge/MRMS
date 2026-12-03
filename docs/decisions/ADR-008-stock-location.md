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
4. Stock in transit between two locations is at neither. It leaves the
   part's total on dispatch and returns on receipt.

## How it is reached
- `lib/inventory/stock.ts` (`moveStock`) is the only writer of a part's total,
  its location stock and the stock ledger (#18). It resolves the default
  location, refuses a movement that would take the location or the total below
  zero, and writes one ledger row per movement.
- `lib/inventory/locations.ts` owns the default: `StockLocation.isDefault`,
  one per organisation. An organisation's first location becomes its default;
  the default cannot be deactivated while it is the default.
- Migration `20261203120000_stock_default_location` stored the default (the
  oldest active location), took stock in transit off the totals, assigned
  stock on no location row to the default location, and gave
  `PartLocationStock.qtyOnHand` the same type as `Part.qtyOnHand`. It stops
  without changing anything if a location row would go negative.
- Stock counts (`lib/inventory/stock-count.ts`) are measured against the
  location row and corrected through `moveStock`.
- A sale or adjustment names no location yet, so it draws on the default
  location. Stock received at another location must be transferred before it
  can be sold. Letting a branch's till draw on its own location is future work.

## Rejected
- Locations for transfers only, counts on the total: location figures keep
  drifting from the shelf.
- Dropping location stock: removes transfers and per-location counts that
  exist today.
