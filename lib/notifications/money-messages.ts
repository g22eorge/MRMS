/**
 * The WhatsApp messages about money a business has Meta approve, so they
 * reach a client who has not written in the last 24 hours: payment received,
 * payment reminders, and invoices, quotations, receipts and statements sent
 * as a PDF. The repair messages have their own (shared-templates).
 *
 * Meta approves each word for word in the business's own account. Until one
 * is approved and switched on, its message goes as plain text, as before,
 * and reaches only a client who wrote that day. scripts/seed-money-messages.ts
 * writes them switched off; docs/whatsapp-money-messages.md is the wording to
 * hand to Meta.
 *
 * Meta's rules these follow: no message starts or ends with a blank, no two
 * blanks stand side by side, and none is sent empty. {businessName} is not a
 * blank: it is the name itself, written in when the message is made.
 *
 * Pure: no database.
 */
export type MoneyMessage = {
  /** The template key the code asks for. */
  key: string;
  /** The name to give it in Meta. */
  name: string;
  /** What staff read in Settings. */
  label: string;
  /** A PDF goes with it: a Document header in Meta. */
  document: boolean;
  body: string;
  /** Subject and body for email, where one is sent. Email needs no approval. */
  email?: { subject: string };
  /** An example for each blank, which Meta asks for. */
  samples: Record<string, string>;
};

const SIGNED = "\n\n{businessName}";

export const MONEY_MESSAGES: readonly MoneyMessage[] = [
  {
    key: "PAYMENT_RECEIVED",
    name: "payment_received_v1",
    label: "Payment received",
    document: false,
    body: `Hello {customerName},\n\nWe have received your payment of {amount} for job {jobNumber}. Thank you.${SIGNED}`,
    samples: { customerName: "Sarah", amount: "UGX 150,000", jobNumber: "EIS-JOB-2612-0001" },
  },
  {
    key: "PAYMENT_REMINDER_UPCOMING",
    name: "payment_reminder_upcoming_v1",
    label: "Payment due soon",
    document: false,
    body: `Hello {customerName},\n\nInvoice {invoiceNumber} for {amount} is due on {dueDate}.\n\nIf you have already paid, thank you, and please ignore this message.${SIGNED}`,
    email: { subject: "Invoice {invoiceNumber} is due on {dueDate}" },
    samples: { customerName: "Sarah", invoiceNumber: "EIS-INV-2612-0001", amount: "UGX 150,000", dueDate: "15 Jan 2027" },
  },
  {
    key: "PAYMENT_REMINDER_OVERDUE",
    name: "payment_reminder_overdue_v1",
    label: "Payment overdue",
    document: false,
    body: `Hello {customerName},\n\nInvoice {invoiceNumber} for {amount} was due on {dueDate}, and we have not received the payment yet.\n\nPlease tell us when you will pay, or reply if something is wrong with the invoice.${SIGNED}`,
    email: { subject: "Invoice {invoiceNumber}: {amount} is overdue" },
    samples: { customerName: "Sarah", invoiceNumber: "EIS-INV-2612-0001", amount: "UGX 150,000", dueDate: "15 Jan 2027" },
  },
  {
    key: "PAYMENT_REMINDER_STATEMENT",
    name: "payment_reminder_statement_v1",
    label: "Statement of what is owed",
    document: true,
    body: `Hello {customerName},\n\nYour statement is attached.\nUnpaid invoices: {documentCount}\nTotal: {amount}\nOldest: {oldestDate}\n\nPlease tell us when you will pay, or reply if something looks wrong.${SIGNED}`,
    samples: { customerName: "Sarah", documentCount: "3", amount: "UGX 450,000", oldestDate: "2 Nov 2026" },
  },
  {
    key: "INVOICE_READY",
    name: "invoice_ready_v1",
    label: "Invoice, with the PDF",
    document: true,
    body: `Hello {customerName},\n\nYour invoice {invoiceNumber} is attached.\n\nReply to this message if you have a question about it.${SIGNED}`,
    samples: { customerName: "Sarah", invoiceNumber: "EIS-INV-2612-0001" },
  },
  {
    key: "QUOTATION_READY",
    name: "quotation_ready_v1",
    label: "Quotation, with the PDF",
    document: true,
    body: `Hello {customerName},\n\nYour quotation {quoteNumber} is attached.\n\nReply to this message to go ahead, or to ask us a question.${SIGNED}`,
    samples: { customerName: "Sarah", quoteNumber: "EIS-QTN-2612-0001" },
  },
  {
    key: "QUOTATION_FOLLOW_UP",
    name: "quotation_follow_up_v1",
    label: "Quotation, asking if they want to go ahead",
    document: false,
    body: `Hello {customerName},\n\nWe sent you {quote} for {amount}. Would you like to go ahead?\n\nReply yes, or tell us what you would like to change.${SIGNED}`,
    samples: { customerName: "Sarah", quote: "quotation EIS-QTN-2612-0001", amount: "UGX 150,000" },
  },
  {
    key: "RECEIPT_READY",
    name: "receipt_ready_v1",
    label: "Receipt, with the PDF",
    document: true,
    body: `Hello {customerName},\n\nThank you for your payment of {amount}. Your receipt is attached.${SIGNED}`,
    samples: { customerName: "Sarah", amount: "UGX 150,000" },
  },
];

/** The body as one business sends it, its own name written in. */
export function moneyMessageBody(message: MoneyMessage, businessName: string): string {
  return message.body.replaceAll("{businessName}", businessName.trim());
}

/** The blanks in the order they stand: Meta's {{1}}, {{2}} and so on. */
export function moneyMessageBlanks(message: MoneyMessage): string[] {
  return [...message.body.matchAll(/\{([a-zA-Z0-9]+)\}/g)].map((m) => m[1]).filter((name) => name !== "businessName");
}

/** The wording to paste into Meta. */
export function moneyMessageForMeta(message: MoneyMessage, businessName: string): string {
  const blanks = moneyMessageBlanks(message);
  return moneyMessageBody(message, businessName).replace(/\{([a-zA-Z0-9]+)\}/g, (_, name: string) => `{{${blanks.indexOf(name) + 1}}}`);
}
