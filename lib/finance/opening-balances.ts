import type { TxClient } from "@/lib/prisma";

import {
  ensureCoreAccounts,
  postJournalEntry,
  recordCashAccountMovement,
  reversePosting,
} from "@/lib/accounting/post";
import { DEFAULT_COA } from "@/lib/default-coa";

/**
 * Where the business stood when it started keeping its books here.
 *
 * The books are cash-basis (lib/accounting/post.ts): an entry is written only
 * when money moves, so nothing ever records the till, bank, stock or loan the
 * business already had. These are entered once, on one date, against Owner's
 * Equity. Each figure is its own entry, `opening:<code>`, so the till, mobile
 * money and bank balances move with it exactly as a payment would move them,
 * and saving again reverses the old figure and posts the new one.
 *
 * Money customers owe and money owed to suppliers are left out on purpose: a
 * payment is booked as a sale when it arrives, so an opening debt would count
 * that money twice.
 */

export const OPENING_FIELDS = [
  { key: "till", code: "1010", label: "Cash in the till", side: "ASSET" },
  { key: "mobile", code: "1020", label: "Mobile money", side: "ASSET" },
  { key: "bank", code: "1030", label: "Money in the bank", side: "ASSET" },
  { key: "stock", code: "1200", label: "Stock, at what you paid for it", side: "ASSET" },
  { key: "loan", code: "2400", label: "Loans the business owes", side: "LIABILITY" },
] as const;

export type OpeningKey = (typeof OPENING_FIELDS)[number]["key"];
export type OpeningAmounts = Record<OpeningKey, number>;

const EQUITY = "3000";
const CHANNEL_CODES = new Set(["1010", "1020", "1030"]);

export const openingReference = (code: string) => `opening:${code}`;

type Entry = { reference: string | null; date: Date; totalAmount: number };

/** The live (not reversed) entry of one figure, if any. */
function liveEntry(entries: Entry[], code: string): Entry | null {
  const base = openingReference(code);
  const reversed = new Set(
    entries.filter((e) => e.reference?.endsWith(":reversal")).map((e) => e.reference!.slice(0, -":reversal".length)),
  );
  const family = entries.filter(
    (e) => e.reference && (e.reference === base || e.reference.startsWith(`${base}:amend:`)) && !reversed.has(e.reference),
  );
  return family.at(-1) ?? null;
}

export type OpeningPosition = {
  date: Date | null;
  amounts: OpeningAmounts;
  entered: boolean;
};

/** What has been entered so far. Every figure is zero until the owner saves. */
export async function loadOpeningBalances(db: TxClient, orgId: string): Promise<OpeningPosition> {
  const entries = await db.journalEntry.findMany({
    where: { orgId, status: "POSTED", reference: { startsWith: "opening:" } },
    select: { reference: true, date: true, totalAmount: true },
    orderBy: { createdAt: "asc" },
  });
  const amounts = Object.fromEntries(OPENING_FIELDS.map((f) => [f.key, 0])) as OpeningAmounts;
  let date: Date | null = null;
  for (const f of OPENING_FIELDS) {
    const live = liveEntry(entries, f.code);
    if (!live) continue;
    amounts[f.key] = Number(live.totalAmount);
    date ??= live.date;
  }
  return { date, amounts, entered: date !== null };
}

/** Make sure the accounts the starting position uses exist. */
async function ensureOpeningAccounts(tx: TxClient, orgId: string): Promise<void> {
  await ensureCoreAccounts(tx, orgId);
  const existing = new Set(
    (await tx.chartOfAccount.findMany({ where: { orgId }, select: { code: true } })).map((a) => a.code),
  );
  for (const f of OPENING_FIELDS) {
    if (existing.has(f.code)) continue;
    const def = DEFAULT_COA.find((a) => a.code === f.code);
    if (!def) throw new Error(`Opening balances: no standard account ${f.code}`);
    await tx.chartOfAccount.create({
      data: { orgId, code: def.code, name: def.name, type: def.type, description: def.description ?? null, isSystem: true, isActive: true },
    });
  }
}

export type SaveOpeningResult = { changed: number };

/**
 * Write the starting position. A figure that has not changed is left alone; a
 * changed one is reversed and posted again, on the new date. Run inside a
 * transaction.
 */
export async function saveOpeningBalances(
  tx: TxClient,
  input: { orgId: string; userId: string; date: Date; amounts: OpeningAmounts },
): Promise<SaveOpeningResult> {
  const { orgId, userId, date } = input;
  for (const f of OPENING_FIELDS) {
    const value = input.amounts[f.key];
    if (!Number.isFinite(value) || value < 0) throw new Error(`Opening balances: ${f.label} must be zero or more`);
  }
  await ensureOpeningAccounts(tx, orgId);

  const entries = await tx.journalEntry.findMany({
    where: { orgId, status: "POSTED", reference: { startsWith: "opening:" } },
    select: { reference: true, date: true, totalAmount: true },
    orderBy: { createdAt: "asc" },
  });

  let changed = 0;
  for (const f of OPENING_FIELDS) {
    const amount = input.amounts[f.key];
    const live = liveEntry(entries, f.code);
    const sameAmount = live ? Number(live.totalAmount) === amount : amount === 0;
    const sameDate = live ? live.date.getTime() === date.getTime() : true;
    if (sameAmount && sameDate) continue;

    const base = openingReference(f.code);
    const description = `Starting position: ${f.label.toLowerCase()}`;
    if (live) {
      await reversePosting(tx, { orgId, userId, reference: base, date: live.date, description: `Reversal: ${description}` });
    }
    changed += 1;
    if (amount === 0) continue;

    const amendments = entries.filter((e) => e.reference?.startsWith(`${base}:amend:`) && !e.reference.endsWith(":reversal")).length;
    const reference = live || amendments > 0 || entries.some((e) => e.reference === base)
      ? `${base}:amend:${amendments + 1}`
      : base;

    const lines =
      f.side === "ASSET"
        ? [{ code: f.code, debit: amount, memo: f.label }, { code: EQUITY, credit: amount, memo: "Owner's equity" }]
        : [{ code: EQUITY, debit: amount, memo: "Owner's equity" }, { code: f.code, credit: amount, memo: f.label }];

    const posted = await postJournalEntry(tx, { orgId, userId, date, description, reference, lines });
    if (posted && CHANNEL_CODES.has(f.code)) {
      await recordCashAccountMovement(tx, { orgId, code: f.code, amount, date, description, reference });
    }
  }
  return { changed };
}

/** Stock at cost, from the stock items: a suggestion the owner can change. */
export async function suggestStockValue(db: TxClient, orgId: string): Promise<number> {
  const parts = await db.part.findMany({
    where: { orgId, isActive: true, qtyOnHand: { gt: 0 } },
    select: { qtyOnHand: true, unitCost: true },
  });
  let total = 0;
  for (const p of parts) total += Number(p.qtyOnHand) * Number(p.unitCost ?? 0);
  return Math.round(total);
}
