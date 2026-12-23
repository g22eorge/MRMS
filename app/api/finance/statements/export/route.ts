/**
 * Spreadsheet downloads of the finance statements:
 * GET /api/finance/statements/export?type=...&year=&month=&mode=
 *
 * Each statement here calls the same loader as its page under
 * app/(app)/finance/reports, with the same period, so the file holds the
 * figures on screen. Who may download is who may open the pages: the finance
 * hub (app/(app)/finance/layout.tsx) and can.viewFinancials. Every loader is
 * given the signed-in user's `orgId`.
 *
 * Cash flow and aged receivables follow the branch as their pages do
 * (ADR-012): the person's own branch when they are limited to one, else
 * every branch or the one picked with `branch=<id>`, and the file then says
 * which branch. Profit and loss and VAT cover a branch-limited person's own
 * branch; the trial balance and balance sheet are refused to them (finding
 * 98). Otherwise the statements are the whole business's.
 */
import { apiModuleDenied, OrgModule } from "@/lib/module-access";
import { NextRequest, NextResponse } from "next/server";

import { csvDate, csvMoney, csvResponse, toCsv, type CsvCell, type CsvColumn } from "@/lib/csv";
import { parsePeriodInt } from "@/lib/date-eat";
import { statementPeriod } from "@/lib/date-ranges";
import { AGE_BUCKETS, AGE_BUCKET_LABEL, loadAgedReceivables } from "@/lib/finance/aged-receivables";
import { canAccessFinanceHub } from "@/lib/finance/routes";
import { expenseCategoryLabel, loadBalanceSheet, loadCashFlow, loadProfitAndLoss, loadTrialBalance } from "@/lib/finance/statement-figures";
import { loadVatFigures } from "@/lib/finance/vat";
import { can, type PermissionUser } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { branchAbout, resolveBranchView, type BranchView } from "@/lib/reports/branch-view";
import { getCurrentUserRoleOptional } from "@/lib/session";
import { WHOLE_BUSINESS_STATEMENTS, WHOLE_BUSINESS_BOOKS_CLOSED, wholeBusinessBooksClosed } from "@/lib/finance/branch-books";
import { zoneOrDefault } from "@/lib/zoned-time";
import { joinSalaryAccounts, joinSalaryCategory } from "@/lib/finance/salary-privacy";

export const dynamic = "force-dynamic";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

type Cells = Record<string, CsvCell>;
type Built = {
  name: string;
  /** The period or date, in words. */
  period: string;
  columns: CsvColumn<Cells>[];
  rows: Cells[];
  about?: Array<[string, CsvCell]>;
  totals?: Cells;
};
type Context = {
  orgId: string;
  user: PermissionUser;
  currency: string;
  zone: string;
  year: number;
  month: number;
  mode: "month" | "ytd";
  /** Used only by the statements that follow the branch. */
  branch: BranchView;
};

const AMOUNT_COLUMNS: CsvColumn<Cells>[] = [
  { key: "section", label: "Section" },
  { key: "line", label: "Line" },
  { key: "amount", label: "Amount" },
];
const COMPARED_COLUMNS: CsvColumn<Cells>[] = [...AMOUNT_COLUMNS, { key: "prior", label: "Earlier period" }];

const periodWords = ({ year, month, mode }: Context) =>
  mode === "ytd" ? `January to ${MONTHS[month - 1]} ${year}` : `${MONTHS[month - 1]} ${year}`;
const priorWords = ({ year, month, mode }: Context) =>
  mode === "ytd"
    ? `January to ${MONTHS[month - 1]} ${year - 1}`
    : month === 1 ? `December ${year - 1}` : `${MONTHS[month - 2]} ${year}`;
/** The last moment of the chosen month, as the statement pages work it out. */
const endOfMonth = ({ year, month }: Context) => new Date(year, month, 0, 23, 59, 59);

const STATEMENTS: Record<string, (ctx: Context) => Promise<Built>> = {
  "profit-and-loss": async (ctx) => {
    const { orgId, currency } = ctx;
    const period = statementPeriod(ctx.year, ctx.month, ctx.mode, ctx.zone);
    // A branch-limited person's own branch, as the page shows (finding 98).
    const branchId = ctx.branch.limited ? ctx.branch.where.branchId ?? null : null;
    const s = await loadProfitAndLoss({ orgId, baseCurrency: currency, period, branchId });
    const line = (section: string, label: string, amount: number, prior?: number): Cells => ({
      section, line: label, amount: csvMoney(amount), prior: prior === undefined ? "" : csvMoney(prior),
    });
    return {
      name: "Profit and loss",
      period: periodWords(ctx),
      about: [
        ...(branchId ? branchAbout(ctx.branch) : []),
        ["Earlier period", priorWords(ctx)],
        ["Profit", "Money in less refunds, the VAT in it, external repairs, cost of goods sold and expenses"],
        ["Ledger accounts", "What the ledger accounts add up to. Stock cost counts here when a supplier is paid, so this can differ from Profit."],
      ],
      columns: COMPARED_COLUMNS,
      rows: [
        line("Profit", "Payments received", s.figures.moneyIn),
        line("Profit", "Refunds", s.figures.refunds),
        line("Profit", "Money in", s.figures.moneyReceived),
        line("Profit", "VAT owed", s.figures.vatCollected),
        line("Profit", "Revenue (excluding VAT)", s.figures.revenue),
        line("Profit", "External repairs", s.figures.technicianCost),
        line("Profit", "Cost of goods sold", s.figures.costOfGoods),
        line("Profit", "Gross profit", s.figures.grossProfit),
        line("Profit", "Expenses", s.figures.expenses),
        line("Profit", "Bank and transfer charges", s.figures.bankCharges),
        line("Profit", "Profit", s.figures.netProfit),
        ...(s.fxDifference !== 0
          ? [line("Profit", `Exchange ${s.fxDifference > 0 ? "gain" : "loss"} (already part of Money in)`, Math.abs(s.fxDifference))]
          : []),
        // The ledger is the whole business's: left out of one branch's file.
        ...(s.ledgerShown
          ? [
              ...s.revenues.map((r) => line("Ledger revenue", `${r.code} ${r.name}`, r.amount, r.priorAmount)),
              line("Ledger revenue", "Total revenue", s.totalRevenue, s.priorRevenue),
              ...joinSalaryAccounts(ctx.user, s.expenses).map((e) => line("Ledger expenses", `${e.code} ${e.name}`, e.amount, e.priorAmount)),
              line("Ledger expenses", "Total expenses", s.totalExpense, s.priorExpense),
              line("Ledger result", s.netIncome >= 0 ? "Net income" : "Net loss", s.netIncome, s.priorNetIncome),
            ]
          : []),
      ],
    };
  },

  vat: async (ctx) => {
    const { orgId, currency, year, month, mode } = ctx;
    // The same dates as the VAT page.
    const from = mode === "ytd" ? new Date(year, 0, 1) : new Date(year, month - 1, 1);
    const branchId = ctx.branch.limited ? ctx.branch.where.branchId ?? null : null;
    const figures = await loadVatFigures({ orgId, baseCurrency: currency, from, to: endOfMonth(ctx), branchId });
    const row = (section: string, label: string, gross: number, vat: number, net: number): Cells => ({
      section, line: label, gross: csvMoney(gross), vat: csvMoney(vat), net: csvMoney(net),
    });
    return {
      name: "VAT",
      period: periodWords(ctx),
      about: [
        ...(branchId ? branchAbout(ctx.branch) : []),
        ["Output VAT", "Sales and invoices paid in the period, less credit notes issued in it"],
        ["Input VAT", "Supplier bills issued in the period"],
      ],
      columns: [
        { key: "section", label: "Section" },
        { key: "line", label: "Line" },
        { key: "gross", label: "Gross (with VAT)" },
        { key: "vat", label: "VAT" },
        { key: "net", label: "Net (without VAT)" },
      ],
      rows: [
        row("Output VAT", "Point of Sale", figures.pos.gross, figures.pos.vat, figures.pos.gross - figures.pos.vat),
        row("Output VAT", "Invoices", figures.invoices.gross, figures.invoices.vat, figures.invoices.gross - figures.invoices.vat),
        ...(figures.credits.count > 0
          ? [row("Output VAT", "Less credit notes", -figures.credits.gross, -figures.credits.vat, -(figures.credits.gross - figures.credits.vat))]
          : []),
        row("Output VAT", "Total output", figures.output.gross, figures.output.vat, figures.output.net),
        row("Input VAT", "Supplier bills", figures.purchases.net + figures.purchases.vat, figures.purchases.vat, figures.purchases.net),
        {
          section: "Result",
          line: figures.netPayable >= 0 ? "Net VAT payable" : "Net VAT reclaimable",
          gross: "",
          vat: csvMoney(Math.abs(figures.netPayable)),
          net: "",
        },
      ],
    };
  },

  "balance-sheet": async (ctx) => {
    const s = await loadBalanceSheet({ orgId: ctx.orgId, asOf: endOfMonth(ctx) });
    const line = (section: string, label: string, amount: number): Cells => ({ section, line: label, amount: csvMoney(amount) });
    return {
      name: "Balance sheet",
      period: `As at the end of ${MONTHS[ctx.month - 1]} ${ctx.year}`,
      about: [["Balanced", s.balanced ? "Yes" : "No: assets do not equal liabilities and equity"]],
      columns: AMOUNT_COLUMNS,
      rows: [
        ...s.assets.map((a) => line("Assets", `${a.code} ${a.name}`, a.balance)),
        line("Assets", "Total assets", s.totalAssets),
        ...joinSalaryAccounts(ctx.user, s.liabilities).map((a) => line("Liabilities", `${a.code} ${a.name}`, a.balance)),
        line("Liabilities", "Total liabilities", s.totalLiabilities),
        ...s.equity.map((a) => line("Equity", `${a.code} ${a.name}`, a.balance)),
        line("Equity", "Retained earnings", s.retainedEarnings),
        line("Equity", "Total equity", s.totalEquityAndRetained),
        line("Total", "Liabilities and equity", s.totalLiabEquity),
      ],
    };
  },

  "cash-flow": async (ctx) => {
    const { orgId, currency } = ctx;
    const period = statementPeriod(ctx.year, ctx.month, ctx.mode, ctx.zone);
    const s = await loadCashFlow({ orgId, baseCurrency: currency, period, branchId: ctx.branch.where.branchId });
    const line = (section: string, label: string, amount: number, prior?: number): Cells => ({
      section, line: label, amount: csvMoney(amount), prior: prior === undefined ? "" : csvMoney(prior),
    });
    return {
      name: "Cash flow",
      period: periodWords(ctx),
      about: [
        ...branchAbout(ctx.branch),
        ["Earlier period", priorWords(ctx)],
        ["Money out", "Shown as positive amounts"],
        ...(s.bankIsWholeBusiness && s.bankAccountsCount > 0
          ? [["Bank accounts", "Whole business: bank accounts are not kept per branch"] as [string, CsvCell]]
          : []),
      ],
      columns: COMPARED_COLUMNS,
      rows: [
        line("Money in", "Repair invoice receipts", s.invoicePaymentsTotal, s.priorInvoiceTotal),
        line("Money in", "Point of Sale receipts", s.salePaymentsTotal, s.priorSaleTotal),
        line("Money in", "Total cash inflows", s.totalInflow, s.priorInflow),
        line("Money out", "Operating expenses paid", s.expensesTotal, s.priorExpensesTotal),
        line("Money out", "Supplier payments", s.supplierPaymentsTotal, s.priorSupplierTotal),
        line("Money out", "External technicians paid", s.technicianTotal, s.priorTechnicianTotal),
        line("Money out", "Refunds paid to customers", s.refundsTotal, s.priorRefundsTotal),
        line("Money out", "Total cash outflows", s.totalOutflow, s.priorOutflow),
        line("Result", "Net operating cash flow", s.netOperating, s.priorNet),
        ...(s.bankAccountsCount > 0
          ? [
              line("Bank accounts", "Bank deposits / credits", s.bankCreditTotal),
              line("Bank accounts", "Bank withdrawals / debits", s.bankDebitTotal),
              line("Bank accounts", "Net bank movement", s.netBank),
            ]
          : []),
        ...joinSalaryCategory(ctx.user, s.topExpenseCategories).map(([category, amount]) =>
          line("Expenses by type", expenseCategoryLabel(category), amount)),
      ],
    };
  },

  "trial-balance": async (ctx) => {
    const s = await loadTrialBalance({ orgId: ctx.orgId, asOf: endOfMonth(ctx) });
    const TYPE_WORDS: Record<string, string> = { ASSET: "Asset", LIABILITY: "Liability", EQUITY: "Equity", REVENUE: "Revenue", EXPENSE: "Expense" };
    return {
      name: "Trial balance",
      period: `As at the end of ${MONTHS[ctx.month - 1]} ${ctx.year}`,
      about: [["Balanced", s.balanced ? "Yes" : `No: debits and credits differ by ${csvMoney(Math.abs(s.difference))}`]],
      columns: [
        { key: "code", label: "Code" },
        { key: "account", label: "Account" },
        { key: "type", label: "Type" },
        { key: "debit", label: "Debit" },
        { key: "credit", label: "Credit" },
      ],
      rows: joinSalaryAccounts(ctx.user, s.rows).map((r) => ({
        code: r.code,
        account: r.name,
        type: TYPE_WORDS[r.type] ?? r.type,
        debit: r.debit ? csvMoney(r.debit) : "",
        credit: r.credit ? csvMoney(r.credit) : "",
      })),
      totals: { debit: csvMoney(s.totalDebit), credit: csvMoney(s.totalCredit) },
    };
  },

  "aged-receivables": async (ctx) => {
    const asAt = new Date();
    const aged = await loadAgedReceivables({ orgId: ctx.orgId, baseCurrency: ctx.currency, zone: ctx.zone, asAt, branchId: ctx.branch.where.branchId });
    const money = (row: Record<(typeof AGE_BUCKETS)[number] | "total", number>): Cells => ({
      ...Object.fromEntries(AGE_BUCKETS.map((bucket) => [bucket, csvMoney(row[bucket])])),
      total: csvMoney(row.total),
    });
    return {
      name: "Aged receivables",
      period: `As at ${csvDate(asAt, ctx.zone)}`,
      about: [
        ...branchAbout(ctx.branch),
        ["Counted", "Issued invoices and sales that still owe something, after credit notes and part payments"],
        ["Ageing", "By due date. A document with no due date ages from the day it was issued."],
      ],
      columns: [
        { key: "client", label: "Client" },
        { key: "documents", label: "Documents" },
        ...AGE_BUCKETS.map((bucket) => ({ key: bucket as string, label: bucket === "notDue" ? AGE_BUCKET_LABEL[bucket] : `${AGE_BUCKET_LABEL[bucket]} overdue` })),
        { key: "total", label: "Total owed" },
      ],
      rows: aged.rows.map((row) => ({ client: row.client, documents: row.documents, ...money(row) })),
      totals: { documents: aged.totals.documents, ...money(aged.totals) },
    };
  },
};

export async function GET(request: NextRequest) {
  // The same read of the signed-in user as every other route: active, own
  // password chosen, right deployment, and permissions including groups.
  const { user } = await getCurrentUserRoleOptional();
  if (!user?.orgId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const orgId = user.orgId;
  const moduleOff = await apiModuleDenied(orgId, OrgModule.INVOICING);
  if (moduleOff) return moduleOff;
  if (!canAccessFinanceHub(user) || !can.exportData(user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const params = request.nextUrl.searchParams;
  const type = params.get("type") ?? "";
  const build = Object.prototype.hasOwnProperty.call(STATEMENTS, type) ? STATEMENTS[type] : null;
  if (!build) {
    return NextResponse.json({ error: "Invalid statement" }, { status: 400 });
  }

  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { name: true, baseCurrency: true, timezone: true },
  });
  if (!org) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const zone = zoneOrDefault(org.timezone);

  // The period, read the way the statement pages read it.
  const now = new Date();
  const year = parsePeriodInt(params.get("year") ?? undefined, now.getFullYear());
  const monthRaw = parsePeriodInt(params.get("month") ?? undefined, now.getMonth() + 1);
  const month = monthRaw >= 1 && monthRaw <= 12 ? monthRaw : now.getMonth() + 1;
  const mode = params.get("mode") === "ytd" ? "ytd" : "month";

  if ((WHOLE_BUSINESS_STATEMENTS as readonly string[]).includes(type) && wholeBusinessBooksClosed(user)) {
    return NextResponse.json({ error: WHOLE_BUSINESS_BOOKS_CLOSED }, { status: 403 });
  }

  const branch = await resolveBranchView(orgId, user, params.get("branch"));
  const built = await build({ orgId, user, currency: org.baseCurrency, zone, year, month, mode, branch });
  const csv = toCsv(built.rows, built.columns, {
    about: [
      ["Business", org.name],
      ["Statement", built.name],
      ["Period", built.period],
      ["Currency", org.baseCurrency],
      ...(built.about ?? []),
      ["Made on", `${csvDate(now, zone)} (${zone})`],
    ],
    totals: built.totals,
  });
  return csvResponse(csv, `${built.name.toLowerCase()}-${built.period.toLowerCase()}.csv`);
}
