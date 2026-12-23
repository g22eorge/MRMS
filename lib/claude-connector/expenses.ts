import type { ExpenseCategory, PaymentMethod } from "@prisma/client";

import type { Db } from "@/lib/prisma";

import { ToolInputError, type ToolDef } from "./tools-shared";

/**
 * Expenses for the Claude connector: `record_expense` writes one through the
 * same code as Finance > Expenses (lib/finance/record-expense), so it is
 * numbered and, when paid, posted to the ledger against the cash, mobile money
 * or bank channel it came from. `list_expenses` reads them back, to check for
 * one already recorded before adding it.
 */
export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  "RENT", "UTILITIES", "SALARIES", "SUPPLIES", "MARKETING", "TRAVEL", "EQUIPMENT", "MAINTENANCE", "TAXES", "OTHER",
];

/** Where the money came from, as the person says it, and the method care records. */
export const PAID_FROM: Record<string, PaymentMethod> = {
  cash: "CASH",
  mobile_money: "MOBILE_MONEY",
  bank: "BANK_TRANSFER",
  card: "CARD",
  other: "OTHER",
};

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

export type ExpenseArgs = {
  description: string;
  amount: number;
  category: ExpenseCategory;
  method: PaymentMethod | null;
  paidOn: string | null;
  currency: string;
  exchangeRateToBase: number | null;
  reference: string | null;
  notes: string | null;
};

const textArg = (args: Record<string, unknown>, key: string, max: number): string | null => {
  const v = args[key];
  if (v == null || v === "") return null;
  if (typeof v !== "string") throw new ToolInputError(`${key} must be text`);
  return v.replace(/\s+/g, " ").trim().slice(0, max) || null;
};

/**
 * Checks what Claude sends. `todayKey` is today in the business's own time
 * zone; a paid expense with no date is paid today, and one dated in the future
 * is refused. `owed` records it as not paid yet.
 */
export function parseExpenseArgs(args: Record<string, unknown>, opts: { todayKey: string; baseCurrency: string; supportedCurrencies: string[] }): ExpenseArgs {
  const description = textArg(args, "description", 300);
  if (!description) throw new ToolInputError("description is required: what the money was spent on");
  const amount = Number(args.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new ToolInputError("amount must be a number greater than zero");

  const categoryRaw = (textArg(args, "category", 30) ?? "OTHER").toUpperCase();
  if (!(EXPENSE_CATEGORIES as string[]).includes(categoryRaw)) {
    throw new ToolInputError(`category must be one of ${EXPENSE_CATEGORIES.join(", ")}`);
  }

  const owed = args.owed === true;
  const fromRaw = textArg(args, "paid_from", 20)?.toLowerCase().replace(/[\s-]+/g, "_") ?? null;
  let method: PaymentMethod | null = null;
  if (!owed) {
    if (!fromRaw) throw new ToolInputError(`paid_from is required for a paid expense: one of ${Object.keys(PAID_FROM).join(", ")}`);
    method = PAID_FROM[fromRaw] ?? null;
    if (!method) throw new ToolInputError(`paid_from must be one of ${Object.keys(PAID_FROM).join(", ")}`);
  }

  const paidOnRaw = textArg(args, "paid_on", 10);
  if (paidOnRaw && !DAY_KEY.test(paidOnRaw)) throw new ToolInputError("paid_on must be YYYY-MM-DD");
  if (paidOnRaw && paidOnRaw > opts.todayKey) throw new ToolInputError("paid_on cannot be in the future");
  const paidOn = owed ? null : paidOnRaw ?? opts.todayKey;

  const currency = (textArg(args, "currency", 3) ?? opts.baseCurrency).toUpperCase();
  let exchangeRateToBase: number | null = null;
  if (currency !== opts.baseCurrency) {
    if (!opts.supportedCurrencies.includes(currency)) throw new ToolInputError(`${currency} is not switched on in care`);
    exchangeRateToBase = Number(args.exchange_rate_to_base);
    if (!Number.isFinite(exchangeRateToBase) || exchangeRateToBase <= 0 || exchangeRateToBase >= 1_000_000) {
      throw new ToolInputError(`exchange_rate_to_base is required for ${currency}: ${opts.baseCurrency} per 1 ${currency}`);
    }
  }

  return {
    description,
    amount: Math.round(amount * 100) / 100,
    category: categoryRaw as ExpenseCategory,
    method,
    paidOn,
    currency,
    exchangeRateToBase,
    reference: textArg(args, "reference", 120),
    notes: textArg(args, "notes", 1000),
  };
}

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

export function expenseTools(connectorActor: (db: Db, orgId: string) => Promise<{ id: string; name: string | null }>): ToolDef[] {
  const recordExpenseTool: ToolDef = {
    name: "record_expense",
    description:
      "Record one expense in care, the same way Finance > Expenses does: it gets an expense number and, when paid, is posted to the books against where the money came from. " +
      "Give what it was for, the amount, a category, paid_from (cash, mobile_money, bank, card or other) and paid_on (YYYY-MM-DD, defaults to today). " +
      "Set owed true for a bill not paid yet. Add reference for a mobile money or bank transaction id or receipt number. " +
      "Call list_expenses first to check it is not already recorded.",
    inputSchema: {
      type: "object",
      properties: {
        description: { type: "string", description: "What the money was spent on." },
        amount: { type: "number" },
        category: { type: "string", enum: EXPENSE_CATEGORIES },
        paid_from: { type: "string", enum: Object.keys(PAID_FROM) },
        paid_on: { type: "string", description: "YYYY-MM-DD. Defaults to today." },
        owed: { type: "boolean", description: "True when the expense is not paid yet." },
        currency: { type: "string", description: "Defaults to the business's own currency." },
        exchange_rate_to_base: { type: "number", description: "Needed for another currency: how much of the business's own currency 1 unit buys." },
        reference: { type: "string", description: "Transaction id or receipt number." },
        notes: { type: "string" },
      },
      required: ["description", "amount", "category"],
    },
    readOnly: false,
    async run(args, { orgId, db, now = new Date() }) {
      const org = await db.organization.findUnique({
        where: { id: orgId },
        select: { baseCurrency: true, supportedCurrencies: true, timezone: true },
      });
      if (!org) throw new ToolInputError("The care system could not find its business.");
      const { eatDateKey, paidAtFromDayKey } = await import("@/lib/date-eat");
      const parsed = parseExpenseArgs(args, {
        todayKey: eatDateKey(now, org.timezone),
        baseCurrency: org.baseCurrency,
        supportedCurrencies: org.supportedCurrencies.split(",").map((c) => c.trim().toUpperCase()).filter(Boolean),
      });
      const actor = await connectorActor(db, orgId);
      const notes = [parsed.notes, "Recorded through Claude."].filter(Boolean).join(" ");

      const { recordExpense } = await import("@/lib/finance/record-expense");
      const result = await recordExpense({
        orgId,
        baseCurrency: org.baseCurrency,
        actor: { id: actor.id, role: "ADMIN", branchId: null },
        description: parsed.description,
        amount: parsed.amount,
        currency: parsed.currency,
        exchangeRateToBase: parsed.exchangeRateToBase,
        category: parsed.category,
        method: parsed.method,
        supplierId: null,
        reference: parsed.reference,
        notes,
        // Today is now and an earlier day is midday, in the business's zone:
        // midnight UTC fell before the till opened, so the till missed it.
        paidAt: parsed.paidOn ? paidAtFromDayKey(parsed.paidOn, { now, zone: org.timezone }) : null,
        dueAt: null,
        manualNumber: null,
        // A retried tool call can come minutes after the first.
        duplicateWindowMs: 10 * 60_000,
      });
      if (!result.ok) throw new ToolInputError(result.error);
      return {
        expenseNumber: result.expenseNumber,
        description: parsed.description,
        amount: parsed.amount,
        currency: parsed.currency,
        category: parsed.category,
        paidFrom: parsed.method,
        paidOn: parsed.paidOn,
        owed: parsed.paidOn === null,
        recordedUnder: actor.name,
      };
    },
  };

  const listExpenses: ToolDef = {
    name: "list_expenses",
    description:
      "List expenses, newest first, with number, date paid, what for, category, how paid, amount and what is still owed. " +
      "from and to (YYYY-MM-DD) limit the date recorded; search matches the description, number or reference.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string" },
        to: { type: "string" },
        search: { type: "string" },
        unpaid_only: { type: "boolean" },
        limit: { type: "integer", minimum: 1, maximum: 200 },
      },
    },
    readOnly: true,
    async run(args, { orgId, db }) {
      const from = textArg(args, "from", 10);
      const to = textArg(args, "to", 10);
      if ((from && !DAY_KEY.test(from)) || (to && !DAY_KEY.test(to))) throw new ToolInputError("from and to must be YYYY-MM-DD");
      const search = textArg(args, "search", 100);
      const n = Number(args.limit ?? 50);
      const take = Number.isFinite(n) && n >= 1 ? Math.min(Math.floor(n), 200) : 50;
      const like = (v: string) => ({ contains: v, mode: "insensitive" as const });
      const rows = await db.expense.findMany({
        where: {
          orgId,
          // A voided expense was never spent.
          voidedAt: null,
          ...(from || to
            ? { createdAt: { ...(from ? { gte: new Date(`${from}T00:00:00Z`) } : {}), ...(to ? { lt: new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000) } : {}) } }
            : {}),
          ...(search ? { OR: [{ description: like(search) }, { expenseNumber: like(search) }, { reference: like(search) }] } : {}),
          ...(args.unpaid_only ? { paidAt: null } : {}),
        },
        orderBy: { createdAt: "desc" },
        take,
        select: {
          expenseNumber: true, description: true, category: true, method: true, amount: true, paidAmount: true,
          currency: true, paidAt: true, createdAt: true, reference: true, createdBy: { select: { name: true } },
        },
      });
      return rows.map((e) => ({
        expenseNumber: e.expenseNumber,
        recordedOn: day(e.createdAt),
        paidOn: day(e.paidAt),
        description: e.description,
        category: e.category,
        paidFrom: e.method,
        amount: Number(e.amount),
        stillOwed: Math.max(0, Number(e.amount) - Number(e.paidAmount)),
        currency: e.currency,
        reference: e.reference,
        recordedBy: e.createdBy?.name ?? null,
      }));
    },
  };

  return [listExpenses, recordExpenseTool];
}
