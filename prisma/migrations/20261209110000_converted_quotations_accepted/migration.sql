-- Review finding 66 (owner 2026-12-08): quotations converted to an invoice
-- before converting began to accept them (finding 31) still read Expired or
-- Sent, so the win rate under-reports. Each becomes Accepted on the date its
-- invoice was raised, and its lead, if any, Won on that date. On the
-- development copy: four quotations, none with a lead. A fifth (QT-2026-0003)
-- points at an invoice later voided, so it was not won and stays as it is.
-- Only rows that point at a live invoice are touched; nothing is removed.

UPDATE "Lead" l
SET status = 'WON', "convertedAt" = i."issuedAt", "closedAt" = NULL, "lostReason" = NULL
FROM "Quotation" q
JOIN "Invoice" i ON i.id = q."convertedToInvoiceId" AND i.status <> 'VOID'
WHERE q."leadId" = l.id
  AND q."orgId" = l."orgId"
  AND q.status <> 'ACCEPTED'
  AND l.status <> 'WON';

UPDATE "Quotation" q
SET status = 'ACCEPTED', "acceptedAt" = COALESCE(q."acceptedAt", i."issuedAt")
FROM "Invoice" i
WHERE i.id = q."convertedToInvoiceId"
  AND i.status <> 'VOID'
  AND q.status <> 'ACCEPTED';
