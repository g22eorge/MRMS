# Glossary

Domain terms for Eagle Info Repair Manager, as the code and the issues use
them. Created 2026-12-02. Format: the term, what it means here, and the words
not to use for it.

## Repair quote
The price offered to a client for repairing their device, sent before the work
is approved. A job-level document: its number lives on the job
(`Job.quotationNumber`, set when it is first sent) and the PDF is built from
the job (`lib/pdf/generate-quotation.ts`). One per job. ADR-006.
_Not_ a Quotation; do not call it one in code or issues.

## Quotation
A sales or standalone quote: the `Quotation` model with its `QuotationItem`
lines, created from Documents > Quotations or the sales screens, and
convertible to an invoice. Not linked to repair jobs in practice.
_Avoid_: "quote" on its own where a repair quote could be meant.

## Issued invoice
An `Invoice` record that exists for a job or sale. Issuing is
`issueJobInvoice` for a repair job; downloading or sending a job invoice
issues it. Only issued invoices count in receivables and on client
statements. ADR-006.
_Avoid_: calling a PDF with a number on it an invoice when no record exists.

## Client paid
A job whose issued invoice is paid, or which has nothing to charge. Derived
from the invoice by the payment sync; never set by hand. ADR-006.

## Technician paid
A job whose TechnicianPayout records cover the technician cost. Set only when
a payout is recorded. Jobs flagged paid before 2026-12-02 without payout
records are history, not proof. ADR-006.

## Staff alert
A notification in the bell, for staff (`lib/notifications/staff-alerts.ts`).
ADR-007.
_Avoid_: "notification" for messages to clients.

## Client message
A WhatsApp or email to a client, sent through the outbox
(`lib/notifications/client-messages.ts`, `sendMessage`). ADR-007.
