/**
 * The questions Ask Duukar offers, and what a new business records to get an
 * answer. Each belongs to a module, so nobody is offered a question about
 * something they switched off.
 *
 * The answers come from totals, never from client records, so no question here
 * may ask for a name: "How much am I owed?", not "Who owes me?".
 */
type Starter = { module: string | null; question: string };

/** The business's word for its work: "repair" for repair, "job" for every other trade (lib/trades/screen-words). */
type WorkWords = { work: string; works: string };
const REPAIR_WORK: WorkWords = { work: "repair", works: "repairs" };

const starters = (w: WorkWords): Starter[] => [
  { module: null, question: "What should I focus on today?" },
  { module: null, question: "How much have I collected today?" },
  { module: "INVOICING", question: "How much am I owed, and how much is overdue?" },
  { module: "JOBS", question: `Which ${w.works} are blocked or overdue?` },
  { module: "INVENTORY", question: "What stock is running low?" },
  { module: null, question: "Why might income be down?" },
  { module: "SALES", question: "How are sales and open leads doing?" },
];

export function starterQuestions(modules: Set<string>, words: WorkWords = REPAIR_WORK): string[] {
  return starters(words).filter((s) => !s.module || modules.has(s.module)).map((s) => s.question);
}

export type FirstRecord = { question: string; record: string; href: string; linkLabel: string; module: string };

const firstRecordList = (w: WorkWords): FirstRecord[] => [
  { module: "POS", question: "How much have I collected today?", record: "Record a sale", href: "/pos", linkLabel: "Make a sale" },
  { module: "INVOICING", question: "How much am I owed?", record: "Send an invoice with a due date", href: "/documents/invoices", linkLabel: "Create an invoice" },
  { module: "JOBS", question: `Which ${w.works} are overdue?`, record: `Book in a ${w.work} and how long it will take`, href: "/jobs/new", linkLabel: "Create a job" },
  { module: "INVENTORY", question: "What stock is running low?", record: "Add your stock with a reorder level", href: "/inventory", linkLabel: "Add stock" },
  { module: "SALES", question: "How are open leads doing?", record: "Record each enquiry as a lead", href: "/sales", linkLabel: "Add a lead" },
  { module: "INVOICING", question: "Am I spending more than I make?", record: "Record what you spend", href: "/finance/expenses", linkLabel: "Add an expense" },
];

/** What to record first, for the modules the business has. */
export function firstRecords(modules: Set<string>, words: WorkWords = REPAIR_WORK): FirstRecord[] {
  return firstRecordList(words).filter((r) => modules.has(r.module));
}
