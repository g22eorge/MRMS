# ADR-015: Barcodes, serial numbers, variants and wholesale prices

Date: 2026-12-23
Status: accepted (owner answered the four questions below on 2026-12-23)

## Context

A stock item had one code (its SKU) and one price. Shops asked to scan at the
till, to know which phone was sold to whom, to keep sizes and colours apart,
and to sell by the carton at another price to customers who buy on credit.
Every till sold from the default store whatever branch it was in (ADR-008).

## Decision

1. **Barcode** is its own field on the item, unique in the business. A code is
   looked up as a barcode, then a pack's barcode, then a SKU, then a serial
   number (`lib/inventory/item-code.ts`).
2. **Serial numbers** are rows (`ItemSerial`), one per unit, for items marked
   `trackSerials`. Where a serial is changes with the stock, through
   `moveStock` (`lib/inventory/serials.ts`), which keeps one rule: at each
   location, serials in stock never exceed the stock on hand. Each movement
   keeps the serials it moved, so a serial's history is the stock ledger.
   - Stock may come in before its serials are typed; the item page shows how
     many are missing.
   - Stock may not go out unnamed once every unit left has a serial.
3. **Variants** are ordinary stock items that share an `ItemGroup`. Each has
   its own stock, price, barcode and cost, so nothing that reads an item had to
   learn about variants.
4. **Packs**: an item may have one pack (a carton of 24) with its own barcode.
   A line sold by the pack stores the pack size in `saleUomFactor`, which
   stock, returns and cost of sales already multiply by.
5. **Wholesale price** (owner): a client marked wholesale always gets it;
   anyone else gets it from the item's wholesale quantity. The price that
   applies is also the lowest price for the line (`lib/inventory/item-price.ts`).
6. **Credit limit** (owner): a client may have one. An invoice or till sale
   that would leave them owing more is refused; an administrator can allow it,
   which is written to the audit log. Null means no limit.
7. **Branch stock** (owner): a till sells from its branch's own active
   location, or the default location when the branch has none. The sale line
   keeps the location, so a change or return goes back to the same shelf.

## Not in this decision

Quantities stay whole numbers at the till. Selling 1.5 kg or 2.5 metres is a
later batch (owner).
