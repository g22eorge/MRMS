# WhatsApp messages about money, to hand to Meta

The wording lives in `lib/notifications/money-messages.ts`; the blocks below are
what to paste into Meta, for Eagle Info Solutions.

## How to put them in use

1. In WhatsApp Manager, Message templates, make each one: category Utility,
   language English, the name and body as below. Where it says PDF, add a
   header of type Document and give any PDF as the example.
2. `bun scripts/seed-money-messages.ts --org=ID` writes them for the business,
   switched off.
3. As Meta approves each one, switch it on: Settings, Notifications, Templates,
   or the same script with `--activate=KEY`. One that is on before Meta has
   approved it fails every time.

Meta may move the quotation follow up to Marketing, which costs more a message.

## Payment received: `payment_received_v1`

Key `PAYMENT_RECEIVED`.

```
Hello {{1}},

We have received your payment of {{2}} for job {{3}}. Thank you.

Eagle Info Solutions
```

Examples: {{1}} Sarah; {{2}} UGX 150,000; {{3}} EIS-JOB-2612-0001

## Payment due soon: `payment_reminder_upcoming_v1`

Key `PAYMENT_REMINDER_UPCOMING`.

```
Hello {{1}},

Invoice {{2}} for {{3}} is due on {{4}}.

If you have already paid, thank you, and please ignore this message.

Eagle Info Solutions
```

Examples: {{1}} Sarah; {{2}} EIS-INV-2612-0001; {{3}} UGX 150,000; {{4}} 15 Jan 2027

## Payment overdue: `payment_reminder_overdue_v1`

Key `PAYMENT_REMINDER_OVERDUE`.

```
Hello {{1}},

Invoice {{2}} for {{3}} was due on {{4}}, and we have not received the payment yet.

Please tell us when you will pay, or reply if something is wrong with the invoice.

Eagle Info Solutions
```

Examples: {{1}} Sarah; {{2}} EIS-INV-2612-0001; {{3}} UGX 150,000; {{4}} 15 Jan 2027

## Statement of what is owed: `payment_reminder_statement_v1`

Key `PAYMENT_REMINDER_STATEMENT`. Header: Document (PDF).

```
Hello {{1}},

Your statement is attached.
Unpaid invoices: {{2}}
Total: {{3}}
Oldest: {{4}}

Please tell us when you will pay, or reply if something looks wrong.

Eagle Info Solutions
```

Examples: {{1}} Sarah; {{2}} 3; {{3}} UGX 450,000; {{4}} 2 Nov 2026

## Invoice, with the PDF: `invoice_ready_v1`

Key `INVOICE_READY`. Header: Document (PDF).

```
Hello {{1}},

Your invoice {{2}} is attached.

Reply to this message if you have a question about it.

Eagle Info Solutions
```

Examples: {{1}} Sarah; {{2}} EIS-INV-2612-0001

## Quotation, with the PDF: `quotation_ready_v1`

Key `QUOTATION_READY`. Header: Document (PDF).

```
Hello {{1}},

Your quotation {{2}} is attached.

Reply to this message to go ahead, or to ask us a question.

Eagle Info Solutions
```

Examples: {{1}} Sarah; {{2}} EIS-QTN-2612-0001

## Quotation, asking if they want to go ahead: `quotation_follow_up_v1`

Key `QUOTATION_FOLLOW_UP`.

```
Hello {{1}},

We sent you {{2}} for {{3}}. Would you like to go ahead?

Reply yes, or tell us what you would like to change.

Eagle Info Solutions
```

Examples: {{1}} Sarah; {{2}} quotation EIS-QTN-2612-0001; {{3}} UGX 150,000

## Receipt, with the PDF: `receipt_ready_v1`

Key `RECEIPT_READY`. Header: Document (PDF).

```
Hello {{1}},

Thank you for your payment of {{2}}. Your receipt is attached.

Eagle Info Solutions
```

Examples: {{1}} Sarah; {{2}} UGX 150,000
