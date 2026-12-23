import { Prisma } from "@prisma/client";

import { can, type PermissionUser } from "@/lib/permissions";
import { prisma, type Db } from "@/lib/prisma";

/**
 * Salaries are for administrators and the people they pick (owner,
 * 2026-12-23, ADR-016). Everyone else sees them joined into other costs: the
 * totals stay true, with no line, account or entry that says what it was.
 */

/** What a salary reads as to someone who may not see it. */
export const HIDDEN_COST = "Other costs";

const SALARY_CODES = ["2300", "5200"];
const SALARY_WORDS = /\b(salar(y|ies)|wages?|payroll|paye|nssf)\b/i;
/** The same words for Postgres, which writes a word edge as \y. */
const SALARY_WORDS_SQL = "\\y(salar(y|ies)|wages?|payroll|paye|nssf)\\y";

/** The accounts salaries go to: the two in the default chart, and any a business named for them. */
export function isSalaryAccount(account: { code: string; name: string }): boolean {
  return SALARY_CODES.includes(account.code) || SALARY_WORDS.test(account.name);
}

type AccountRow = { code: string; name: string };

/**
 * Statement rows with the salary accounts added into Operating Expenses (or
 * Accounts Payable, for what is owed). Every number on the row is added, so
 * the totals under the rows still hold.
 */
export function joinSalaryAccounts<T extends AccountRow>(user: PermissionUser, rows: T[]): T[] {
  if (can.viewSalaries(user) || !rows.some(isSalaryAccount)) return rows;
  const kept = rows.filter((row) => !isSalaryAccount(row)).map((row) => ({ ...row }));
  for (const row of rows.filter(isSalaryAccount)) {
    const into = row.code.startsWith("2") ? { code: "2000", name: "Accounts Payable" } : { code: "6000", name: "Operating Expenses" };
    const target = kept.find((r) => r.code === into.code);
    if (!target) {
      kept.push({ ...row, ...into });
      continue;
    }
    for (const key of Object.keys(row) as (keyof T)[]) {
      const [a, b] = [target[key], row[key]];
      if (typeof a === "number" && typeof b === "number") target[key] = (a + b) as T[keyof T];
    }
  }
  return kept.sort((a, b) => a.code.localeCompare(b.code));
}

/** Spending by category with salaries added into Other, largest first. */
export function joinSalaryCategory(user: PermissionUser, rows: [category: string, amount: number][]): [string, number][] {
  if (can.viewSalaries(user)) return rows;
  const sums = new Map<string, number>();
  for (const [category, amount] of rows) {
    const key = category === "SALARIES" ? "OTHER" : category;
    sums.set(key, (sums.get(key) ?? 0) + amount);
  }
  return [...sums].sort(([, a], [, b]) => b - a);
}

const salaryRecordIds = (orgId: string) => Prisma.sql`
  SELECT id FROM "Expense" WHERE "orgId" = ${orgId} AND category::text = 'SALARIES'
  UNION ALL
  SELECT p.id FROM "ExpensePayment" p JOIN "Expense" e ON e.id = p."expenseId"
  WHERE e."orgId" = ${orgId} AND e.category::text = 'SALARIES'`;

/**
 * The journal entries this person may not see: any that touches a salary
 * account, and every entry a salary expense wrote (owed, paid, taken back).
 * Empty for someone who may see salaries.
 */
export async function hiddenSalaryEntryIds(user: PermissionUser, orgId: string, db: Db = prisma): Promise<string[]> {
  if (can.viewSalaries(user)) return [];
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT je.id FROM "JournalEntry" je
    WHERE je."orgId" = ${orgId} AND (
      EXISTS (
        SELECT 1 FROM "JournalLine" l JOIN "ChartOfAccount" a ON a.id = l."accountId"
        WHERE l."journalEntryId" = je.id AND (a.code IN (${Prisma.join(SALARY_CODES)}) OR a.name ~* ${SALARY_WORDS_SQL})
      )
      OR (
        split_part(je.reference, ':', 1) IN ('expense', 'expense-owed', 'expensepay')
        AND split_part(je.reference, ':', 2) IN (${salaryRecordIds(orgId)})
      )
    )`;
  return rows.map((row) => row.id);
}

/**
 * Bank and till lines with a salary's words taken off. The amount stays: the
 * balance has to agree with the bank.
 */
export async function maskSalaryBankLines<T extends { description: string; reference: string | null }>(
  user: PermissionUser,
  orgId: string,
  lines: T[],
  db: Db = prisma,
): Promise<T[]> {
  if (can.viewSalaries(user) || lines.length === 0) return lines;
  const [records, entries] = await Promise.all([
    db.$queryRaw<{ id: string }[]>`${salaryRecordIds(orgId)}`,
    hiddenSalaryEntryIds(user, orgId, db),
  ]);
  const hidden = new Set([...records.map((r) => r.id), ...entries]);
  return lines.map((line) => {
    // The system's references are bank:<what wrote it>:<its id>[:...].
    const id = line.reference?.startsWith("bank:") ? line.reference.split(":")[2] : null;
    if (!(id && hidden.has(id)) && !SALARY_WORDS.test(`${line.description} ${line.reference ?? ""}`)) return line;
    return { ...line, description: HIDDEN_COST, reference: null };
  });
}
