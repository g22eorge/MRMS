/**
 * A journal entry has a page of its own (design review R10): reached from each
 * row of the journal list, guarded the same way, and scoped to the business.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { createManualEntry, ensureCoreAccounts, postSalePayment, voidManualEntry } from "@/lib/accounting/post";
import { loadJournalEntry, resolveEntrySource } from "@/lib/accounting/journal-entry";

import { setupTestDb, teardownTestDb, createOrg, createUser } from "./helpers";

const PAGE = "app/(app)/finance/journal/[id]/page.tsx";
const LIST = "app/(app)/finance/journal/page.tsx";
const ACTIONS = "app/(app)/finance/journal/actions.ts";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let otherOrgId = "";
let userId = "";
let otherUserId = "";
let accounts: Record<string, string> = {};

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "journal-entry-page")).id;
  otherOrgId = (await createOrg(db, "journal-entry-page-other")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  otherUserId = (await createUser(db, otherOrgId, { role: "ADMIN" })).id;
  accounts = await db.$transaction((tx) => ensureCoreAccounts(tx, orgId));
});

afterAll(async () => {
  for (const id of [orgId, otherOrgId]) {
    if (!id) continue;
    await db.supplierPayment.deleteMany({ where: { orgId: id } });
    await db.supplierBill.deleteMany({ where: { orgId: id } });
    await db.supplier.deleteMany({ where: { orgId: id } });
    await db.expensePayment.deleteMany({ where: { orgId: id } });
    await db.expense.deleteMany({ where: { orgId: id } });
    await db.refund.deleteMany({ where: { orgId: id } });
    await db.payment.deleteMany({ where: { orgId: id } });
    await db.journalLine.deleteMany({ where: { journalEntry: { orgId: id } } });
    await db.journalEntry.deleteMany({ where: { orgId: id } });
    await db.bankTransaction.deleteMany({ where: { orgId: id } }).catch(() => {});
    await db.bankAccount.deleteMany({ where: { orgId: id } }).catch(() => {});
    await db.chartOfAccount.deleteMany({ where: { orgId: id } });
  }
  for (const id of [orgId, otherOrgId]) if (id) await db.branch.deleteMany({ where: { orgId: id } });
  await db.user.deleteMany({ where: { id: { in: [userId, otherUserId].filter(Boolean) } } });
  await db.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId].filter(Boolean) } } });
  await teardownTestDb();
});

async function manualEntry(reference?: string) {
  const [a, b] = Object.keys(accounts);
  const created = await db.$transaction((tx) =>
    createManualEntry(tx, {
      orgId,
      userId,
      date: new Date("2026-06-15T09:00:00Z"),
      description: "Year-end adjustment",
      reference,
      lines: [
        { accountId: accounts[a], debit: 1250, credit: 0, description: "moved in" },
        { accountId: accounts[b], debit: 0, credit: 1250 },
      ],
    }),
  );
  if (created.status !== "CREATED") throw new Error(`not created: ${created.status}`);
  return created;
}

test("lines, totals, reference and who recorded it load for the entry's own business", async () => {
  const created = await manualEntry("ADJ-7");
  const view = await loadJournalEntry(orgId, created.id);
  expect(view).not.toBeNull();
  expect(view!.entryNumber).toBe(created.entryNumber);
  expect(view!.description).toBe("Year-end adjustment");
  expect(view!.shownReference).toBe("ADJ-7");
  expect(view!.status).toBe("DRAFT");
  expect(view!.createdByName).toBe("Test User");
  expect(view!.lines.length).toBe(2);
  expect(view!.lines[0].debit).toBe(1250);
  expect(typeof view!.lines[0].accountCode).toBe("string");
  expect(view!.lines[0].description).toBe("moved in");
  expect(view!.totalDebit).toBe(1250);
  expect(view!.totalCredit).toBe(1250);
  expect(view!.balanced).toBe(true);
});

test("another business's entry is not found, nor is an unknown id", async () => {
  const created = await manualEntry();
  expect(await loadJournalEntry(otherOrgId, created.id)).toBeNull();
  expect(await loadJournalEntry(orgId, "not-an-entry")).toBeNull();
  expect(await loadJournalEntry("", created.id)).toBeNull();
});

test("a voided entry names the entry that cancelled it, and that one points back", async () => {
  const created = await manualEntry();
  await db.journalEntry.update({ where: { id: created.id }, data: { status: "POSTED", postedAt: new Date() } });
  const voided = await db.$transaction((tx) => voidManualEntry(tx, { orgId, userId, entryId: created.id }));
  expect(voided.status).toBe("VOIDED");

  const view = await loadJournalEntry(orgId, created.id);
  expect(view!.status).toBe("VOID");
  expect(view!.voidedBy).not.toBeNull();

  const reversal = await loadJournalEntry(orgId, view!.voidedBy!.id);
  expect(reversal!.reverses?.id).toBe(created.id);
  // The system's own reference is not printed.
  expect(reversal!.shownReference).toBeNull();
  expect(reversal!.isSystemEntry).toBe(true);
});

test("an entry written by a payment shows no system reference", async () => {
  await db.$transaction((tx) =>
    postSalePayment(tx, { orgId, userId, amount: 300, method: "CASH", date: new Date(), reference: "pay:journal-entry-page-test", description: "Payment" }),
  );
  const row = await db.journalEntry.findFirstOrThrow({ where: { orgId, reference: "pay:journal-entry-page-test" }, select: { id: true } });
  const view = await loadJournalEntry(orgId, row.id);
  expect(view!.shownReference).toBeNull();
  expect(view!.isSystemEntry).toBe(true);
  expect(view!.balanced).toBe(true);
});

test("the page uses the list's access checks and scopes by organisation", () => {
  const page = readFileSync(PAGE, "utf8");
  const list = readFileSync(LIST, "utf8");
  for (const check of ["canAccessFinanceHub(user)", "canAccessAccountantFinance(user)", "if (!user.orgId)"]) {
    expect(list).toContain(check);
    expect(page).toContain(check);
  }
  expect(page).toMatch(/loadJournalEntry\(orgId, id, user\)/);
  expect(page).toMatch(/if \(!entry \|\| \(await hiddenSalaryEntryIds\(user, orgId\)\)\.includes\(entry\.id\)\) notFound\(\)/);
  const loader = readFileSync("lib/accounting/journal-entry.ts", "utf8");
  // Every lookup: the entry, its void, what it voids, and each record a reference names.
  const queries = loader.match(/\.findFirst\(\{\s*where: \{[^}]*\}/g) ?? [];
  expect(queries.length).toBe(13);
  for (const q of queries) expect(q).toContain("orgId");
});

test("the list rows link to the entry's page, and both void through the same action", () => {
  const list = readFileSync(LIST, "utf8");
  const page = readFileSync(PAGE, "utf8");
  expect(list).toContain("`/finance/journal/${entry.id}`");
  expect(list).toMatch(/<Link href=\{entryHref\(entry\)\}/);
  expect(list).toContain("voidJournalEntryAction");
  expect(page).toContain("voidJournalEntryAction");
  expect(page).toContain("ConfirmSubmitButton");
  // Offered only when the list offers it: a posted entry the system did not write.
  expect(page).toMatch(/entry\.status === "POSTED" && !entry\.isSystemEntry/);
  const actions = readFileSync(ACTIONS, "utf8");
  expect(actions).toContain("canAccessAccountantFinance(_u)");
  expect(actions).toContain("voidManualEntry(tx, { orgId: _u.orgId");
});

// ---------------------------------------------------------------------------
// What wrote an entry, and where it links
// ---------------------------------------------------------------------------

const admin = () => ({ id: userId, role: "ADMIN" as const, branchId: null });

test("each system reference reads as words and links to its record; the raw reference never shows", async () => {
  const branch = await db.branch.create({ data: { orgId, name: "Main" } });
  const payment = await db.payment.create({ data: { orgId, amount: 100, branchId: branch.id, createdById: userId } });
  const refund = await db.refund.create({ data: { orgId, amount: 50, branchId: branch.id, createdById: userId, refundNumber: `RF-${Date.now()}` } });
  const expense = await db.expense.create({
    data: { orgId, amount: 70, branchId: branch.id, createdById: userId, description: "Rent", expenseNumber: `EXP-JEP-${Date.now()}` },
  });
  const expensePayment = await db.expensePayment.create({ data: { orgId, expenseId: expense.id, branchId: branch.id, amount: 70, createdById: userId } });
  const supplier = await db.supplier.create({ data: { orgId, name: "Parts Ltd" } });
  const bill = await db.supplierBill.create({
    data: { orgId, supplierId: supplier.id, billNumber: `BILL-JEP-${Date.now()}`, subtotal: 90, totalAmount: 90, createdById: userId, branchId: branch.id },
  });
  const supplierPayment = await db.supplierPayment.create({ data: { orgId, billId: bill.id, amount: 90, createdById: userId, branchId: branch.id } });

  const cases: [string, string, string | null][] = [
    [`pay:${payment.id}`, "Payment received", `/documents/receipts/${payment.id}`],
    [`pay:${payment.id}:amend:1:reversal`, "Reversal: payment received, corrected", `/documents/receipts/${payment.id}`],
    [`refund:${refund.id}`, "Refund", `/documents/refunds/${refund.id}`],
    [`expense:${expense.id}`, "Expense paid", `/finance/expenses?q=${encodeURIComponent(expense.expenseNumber)}`],
    [`expensepay:${expensePayment.id}`, "Expense payment", `/finance/expenses?q=${encodeURIComponent(expense.expenseNumber)}`],
    [`supplier-pay:${supplierPayment.id}`, "Supplier payment", `/inventory/supplier-bills/${bill.id}`],
    [`supplier-fee:${supplierPayment.id}`, "Supplier payment transfer fee", `/inventory/supplier-bills/${bill.id}`],
    ["techpay:some-payout", "Technician payout", null],
  ];
  for (const [reference, label, href] of cases) {
    const source = await resolveEntrySource(orgId, reference, admin());
    expect(source?.label).toBe(label);
    expect(source?.href ?? null).toBe(href);
    expect(JSON.stringify(source)).not.toContain(reference);
  }
  expect((await resolveEntrySource(orgId, `refund:${refund.id}`, admin()))?.record).toBe(`Refund ${refund.refundNumber}`);
  expect((await resolveEntrySource(orgId, `supplier-pay:${supplierPayment.id}`, admin()))?.record).toBe(`Supplier bill ${bill.billNumber}`);
  // A hand-written reference is not a source.
  expect(await resolveEntrySource(orgId, "ADJ-7", admin())).toBeNull();

  // Someone limited to another branch gets the words without a link.
  const elsewhere = await db.branch.create({ data: { orgId, name: "Branch two" } });
  const limited = { id: userId, role: "FINANCE" as const, branchId: elsewhere.id };
  for (const reference of [`pay:${payment.id}`, `refund:${refund.id}`, `expensepay:${expensePayment.id}`, `supplier-pay:${supplierPayment.id}`]) {
    const source = await resolveEntrySource(orgId, reference, limited);
    expect(source?.label).toBeTruthy();
    expect(source?.href).toBeNull();
  }
  // On the bill's own branch, finance staff (who do not manage stock) are sent to payables.
  const sameBranch = { id: userId, role: "FINANCE" as const, branchId: branch.id };
  expect((await resolveEntrySource(orgId, `supplier-pay:${supplierPayment.id}`, sameBranch))?.href).toBe("/payables");

  // Another business's records are never found, so nothing links.
  for (const reference of [`pay:${payment.id}`, `refund:${refund.id}`, `expense:${expense.id}`, `supplier-pay:${supplierPayment.id}`]) {
    const source = await resolveEntrySource(otherOrgId, reference, { id: otherUserId, role: "ADMIN", branchId: null });
    expect(source?.record).toBeNull();
    expect(source?.href).toBeNull();
  }

  // The loader carries the source when given a viewer.
  await db.$transaction((tx) =>
    postSalePayment(tx, { orgId, userId, amount: 100, method: "CASH", date: new Date(), reference: `pay:${payment.id}`, description: "Payment" }),
  );
  const row = await db.journalEntry.findFirstOrThrow({ where: { orgId, reference: `pay:${payment.id}` }, select: { id: true } });
  const view = await loadJournalEntry(orgId, row.id, admin());
  expect(view!.source?.href).toBe(`/documents/receipts/${payment.id}`);
  expect(view!.shownReference).toBeNull();
});

test("a draft offers Post entry and Delete draft through the list's actions, and deleting goes back to the list", () => {
  const list = readFileSync(LIST, "utf8");
  const page = readFileSync(PAGE, "utf8");
  const actions = readFileSync(ACTIONS, "utf8");
  for (const name of ["postJournalEntryAction", "deleteJournalEntryAction"]) {
    expect(list).toContain(name);
    expect(page).toContain(name);
    expect(actions).toContain(`export async function ${name}`);
  }
  // The list no longer keeps its own copies.
  expect(list).not.toMatch(/async function (postEntry|deleteEntry|voidEntry)/);
  expect(page).toContain('const isDraft = entry.status === "DRAFT"');
  expect(page).toContain("Delete this draft entry? This cannot be undone.");
  expect(list).toContain("Delete this draft entry? This cannot be undone.");
  expect(page).toContain('<input type="hidden" name="back" value="list" />');
  expect(actions).toMatch(/if \(fd\.get\("back"\) === "list"\) redirect\("\/finance\/journal"\)/);
  // Both draft actions keep the journal's own role check.
  expect(actions.match(/canAccessAccountantFinance\(_u\)/g)?.length).toBe(3);
});

test("the account ledger links each entry number to the entry's page", () => {
  const ledger = readFileSync("app/(app)/finance/accounts/[id]/page.tsx", "utf8");
  expect(ledger).toContain("`/finance/journal/${entryId}`");
  // A salary's entry has no id for someone who may not see it, so no link.
  expect(ledger).toContain("entry.id ? <Link href={entryHref(entry.id)}");
  expect(ledger.match(/entryLink\(row\.journalEntry, /g)?.length).toBe(3);
});
