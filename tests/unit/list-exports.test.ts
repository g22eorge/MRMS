/**
 * The list and statement downloads (app/api/lists/export and
 * app/api/finance/statements/export).
 *
 * Two kinds of check. The source of each route is read, so a new download
 * cannot be added without a rule for who may have it and an organisation
 * filter on its queries. Then each download is asked for against a real
 * database: it answers, it carries plain headings, it holds this
 * organisation's rows and no other's, and an external technician gets no
 * jobs file.
 */
import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";

import { setupTestDb, teardownTestDb, createOrg, createUser, createPart, createLocation, mainBranch } from "./helpers";

const LISTS_SOURCE = readFileSync("app/api/lists/export/route.ts", "utf8");
const STATEMENTS_SOURCE = readFileSync("app/api/finance/statements/export/route.ts", "utf8");

const LIST_TYPES = [
  "clients", "jobs", "payments", "quotations", "credit-notes", "refunds", "delivery-notes",
  "stock-movements", "suppliers", "technician-payouts", "journal", "bank-transactions",
];
const STATEMENT_TYPES = ["profit-and-loss", "vat", "balance-sheet", "cash-flow", "trial-balance", "aged-receivables"];

/** The source of one entry of EXPORTS: from its key to the next entry's banner comment. */
function listEntry(type: string): string {
  const key = /^[a-z]+$/.test(type) ? `  ${type}: {` : `  "${type}": {`;
  const start = LISTS_SOURCE.indexOf(`\n${key}\n`);
  if (start < 0) throw new Error(`No entry for ${type}`);
  const next = LISTS_SOURCE.indexOf("\n  // ── ", start + 1);
  const end = next < 0 ? LISTS_SOURCE.indexOf("\nexport async function GET") : next;
  return LISTS_SOURCE.slice(start, end);
}

describe("the list downloads, as written", () => {
  test("the route knows exactly the lists this test knows", () => {
    const keys = [...LISTS_SOURCE.matchAll(/^ {2}(?:"([a-z-]+)"|([a-z]+)): \{$/gm)].map((m) => m[1] ?? m[2]);
    expect(keys.sort()).toEqual([...LIST_TYPES].sort());
  });

  test("the signed-in user is read first, and no user or no organisation is refused", () => {
    const get = LISTS_SOURCE.slice(LISTS_SOURCE.indexOf("export async function GET"));
    const session = get.indexOf("getCurrentUserRoleOptional()");
    const refused = get.indexOf('if (!user?.orgId)');
    expect(session).toBeGreaterThan(-1);
    expect(refused).toBeGreaterThan(session);
    expect(get.indexOf("status: 401")).toBeGreaterThan(refused);
    // Module, then the list's own rule, both before anything is built.
    expect(get.indexOf("list.allowed(user)")).toBeGreaterThan(refused);
    expect(get.indexOf("list.build(")).toBeGreaterThan(get.indexOf("list.allowed(user)"));
    // The organisation comes from the session, never from the address.
    expect(get).toContain("const orgId = user.orgId;");
    expect(LISTS_SOURCE).not.toMatch(/params\.get\("orgId"\)|text\(params, "orgId"\)/);
  });

  for (const type of LIST_TYPES) {
    test(`${type}: has a rule for who may download it, and every query is filtered by orgId`, () => {
      const entry = listEntry(type);
      expect(entry).toMatch(/\n {4}allowed: /);
      // Each Prisma read in the entry names orgId in its where.
      const reads = [...entry.matchAll(/prisma\.\w+\.(?:findMany|findFirst|count|aggregate|groupBy)\(\{/g)];
      expect(reads.length).toBeGreaterThan(0);
      for (const read of reads) {
        const from = read.index ?? 0;
        const call = entry.slice(from, entry.indexOf("\n", entry.indexOf("where", from) + 400));
        const whereAt = call.indexOf("where");
        expect(whereAt).toBeGreaterThan(-1);
        const where = call.slice(whereAt, whereAt + 400);
        // Either the where is written in place with orgId, or it is a variable built with orgId above.
        const inline = /where: \{[\s\S]*?orgId/.test(where);
        const named = /where,/.test(where) && /Where(?:Input)? = \{\s*orgId/.test(entry);
        expect(inline || named).toBe(true);
      }
    });
  }

  test("jobs: an external technician is refused, and the list is the Jobs page's own", () => {
    const entry = listEntry("jobs");
    expect(entry).toContain('allowed: (user) => user.role !== "TECHNICIAN_EXTERNAL"');
    expect(entry).toContain("jobListWhere(prisma, {");
    expect(readFileSync("app/(app)/jobs/page.tsx", "utf8")).toContain("jobListWhere(prisma, {");
  });

  test("quotations and payments keep the own-documents rule of their pages", () => {
    expect(listEntry("quotations")).toContain("ownDocumentsOnly(user) ? { createdById: user.id } : {}");
    expect(listEntry("payments")).toContain("ownDocumentsOnly(user) ? { createdById: user.id } : {}");
  });

  test("one writer: lib/csv, and no other CSV code", () => {
    for (const source of [LISTS_SOURCE, STATEMENTS_SOURCE]) {
      expect(source).toContain('from "@/lib/csv"');
      expect(source).not.toMatch(/function (csvEscape|csv|escape)\(/);
      expect(source).not.toContain(".toNumber()");
    }
  });
});

describe("the statement downloads, as written", () => {
  test("the session, the finance hub and the money permission come before any figure", () => {
    const get = STATEMENTS_SOURCE.slice(STATEMENTS_SOURCE.indexOf("export async function GET"));
    expect(get.indexOf("getCurrentUserRoleOptional()")).toBeGreaterThan(-1);
    expect(get.indexOf("status: 401")).toBeGreaterThan(get.indexOf("if (!user?.orgId)"));
    const guard = get.indexOf("if (!canAccessFinanceHub(user.role) || !can.viewFinancials(user))");
    expect(guard).toBeGreaterThan(-1);
    expect(get.indexOf("await build(")).toBeGreaterThan(guard);
    expect(get).toContain("const orgId = user.orgId;");
  });

  test("every statement is given the session's orgId and calls its page's loader", () => {
    const keys = [...STATEMENTS_SOURCE.matchAll(/^ {2}(?:"([a-z-]+)"|([a-z]+)): async \(ctx\) => \{$/gm)].map((m) => m[1] ?? m[2]);
    expect(keys.sort()).toEqual([...STATEMENT_TYPES].sort());
    const loaders: Record<string, [loader: string, page: string]> = {
      "profit-and-loss": ["loadProfitAndLoss", "pl"],
      vat: ["loadVatFigures", "vat"],
      "balance-sheet": ["loadBalanceSheet", "balance-sheet"],
      "cash-flow": ["loadCashFlow", "cash-flow"],
      "trial-balance": ["loadTrialBalance", "trial-balance"],
      "aged-receivables": ["loadAgedReceivables", "aged-receivables"],
    };
    for (const [type, [loader, page]] of Object.entries(loaders)) {
      expect(STATEMENTS_SOURCE).toMatch(new RegExp(`await ${loader}\\(\\{ orgId`));
      expect(readFileSync(`app/(app)/finance/reports/${page}/page.tsx`, "utf8")).toContain(`${loader}({ orgId`);
      expect(type).toBeTruthy();
    }
  });
});

// ── Asked for, against a database ───────────────────────────────────────────

let orgId = "";
let otherOrgId = "";
let userId = "";
let role = "ADMIN";
const userIds: string[] = [];
const stamp = `${Date.now()}`;

const sessionUser = () => ({ id: userId, orgId, role, accessMode: "FULL", permissions: [] as string[], email: "x@test.local", name: "Ada Admin" });

mock.module("@/lib/session", () => ({
  getCurrentUserRoleOptional: async () => ({ session: {}, user: orgId ? sessionUser() : null }),
  getCurrentUserRole: async () => ({ session: {}, user: sessionUser() }),
  requireSession: async () => ({ user: sessionUser() }),
  getSession: async () => ({ user: sessionUser() }),
}));
mock.module("@/lib/module-access", () => ({
  apiModuleDenied: async () => null,
  getOrgModules: async () => new Set(["JOBS", "INVENTORY", "INVOICING"]),
  OrgModule: { JOBS: "JOBS", INVENTORY: "INVENTORY", INVOICING: "INVOICING" },
}));

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
type Handler = (request: never) => Promise<Response>;
let lists: Handler;
let statements: Handler;

async function file(handler: Handler, url: string) {
  const res = await handler(new NextRequest(`http://localhost${url}`) as never);
  const text = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await res.arrayBuffer());
  const lines = text.replace(/^﻿/, "").split("\r\n").filter((l, i, all) => !(i === all.length - 1 && l === ""));
  const blank = lines.indexOf("");
  const about = Object.fromEntries(lines.slice(0, blank).map((l) => [l.slice(0, l.indexOf(",")), l.slice(l.indexOf(",") + 1)]));
  const table = lines.slice(blank + 1);
  return { res, text, about, headings: table[0]?.split(",") ?? [], rows: table.slice(1) };
}

beforeAll(async () => {
  db = await setupTestDb();
  const org = await createOrg(db, "list-export");
  await db.organization.update({ where: { id: org.id }, data: { name: "List Org" } });
  otherOrgId = (await createOrg(db, "list-export-other")).id;
  userId = (await createUser(db, org.id, { role: "ADMIN" })).id;
  const otherUser = await createUser(db, otherOrgId, { role: "ADMIN" });
  // Someone else in the same business, who raised the quotation.
  const colleague = await createUser(db, org.id, { role: "SALES" });
  userIds.push(userId, otherUser.id, colleague.id);

  const client = await db.client.create({ data: { orgId: org.id, fullName: `Kato ${stamp}`, phone: `+2567${stamp.slice(-8)}` } });
  const otherClient = await db.client.create({ data: { orgId: otherOrgId, fullName: `Stranger ${stamp}`, phone: `+2568${stamp.slice(-8)}` } });
  const job = await db.job.create({
    data: {
      orgId: org.id, branchId: await mainBranch(db, org.id), jobNumber: `LST-${stamp}-A`, clientId: client.id, deviceType: "PHONE_ANDROID", brand: "Tecno", model: "Spark",
      issueDescription: "x", createdById: userId, clientBill: 90000, status: "RECEIVED",
    } as never,
  });
  await db.job.create({
    data: {
      orgId: otherOrgId, branchId: await mainBranch(db, otherOrgId), jobNumber: `LST-${stamp}-OTHER`, clientId: otherClient.id, deviceType: "PHONE_ANDROID", brand: "B", model: "M",
      issueDescription: "x", createdById: otherUser.id,
    } as never,
  });
  await db.technicianPayout.create({ data: { orgId: org.id, jobId: job.id, amount: 15000 } });

  // Issued 50 days ago, due 40 days ago, part paid: 70,000 owed in the 31 to 60 band.
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
  const invoice = await db.invoice.create({
    data: { orgId: org.id, branchId: await mainBranch(db, org.id), invoiceNumber: `LST-INV-${stamp}`, clientId: client.id, totalAmount: 100000, paidAmount: 30000, issuedAt: daysAgo(50), dueDate: daysAgo(40), createdById: userId } as never,
  });
  await db.invoice.create({
    data: { orgId: otherOrgId, branchId: await mainBranch(db, otherOrgId), invoiceNumber: `LST-INV-OTHER-${stamp}`, clientId: otherClient.id, totalAmount: 555000, issuedAt: daysAgo(50) } as never,
  });
  await db.payment.create({ data: { orgId: org.id, branchId: await mainBranch(db, org.id), invoiceId: invoice.id, amount: 30000, method: "MOBILE_MONEY", createdById: userId } as never });
  await db.quotation.create({ data: { orgId: org.id, branchId: await mainBranch(db, org.id), quoteNumber: `LST-Q-${stamp}`, clientId: client.id, totalAmount: 45000, createdById: colleague.id } as never });
  const note = await db.creditNote.create({ data: { orgId: org.id, branchId: await mainBranch(db, org.id), invoiceId: invoice.id, creditNoteNumber: `LST-CN-${stamp}`, totalAmount: 5000, reason: "Goodwill", createdById: userId } as never });
  await db.refund.create({ data: { orgId: org.id, branchId: await mainBranch(db, org.id), invoiceId: invoice.id, creditNoteId: note.id, amount: 5000, method: "CASH", createdById: userId } as never });
  await db.deliveryNote.create({ data: { orgId: org.id, branchId: await mainBranch(db, org.id), invoiceId: invoice.id, deliveryNoteNumber: `LST-DN-${stamp}`, deliveredByName: "Ada", receivedByName: "Kato" } as never });

  const part = await createPart(db, org.id, { sku: `LST-SKU-${stamp}` });
  const location = await createLocation(db, org.id);
  await db.partStockTransaction.create({ data: { orgId: org.id, partId: part.id, type: "IN", quantity: 4, unitCost: 2500, locationId: location.id, createdById: userId } as never });
  await db.supplier.create({ data: { orgId: org.id, name: `Supplier ${stamp}`, phone: "+256700000001" } });

  const cash = await db.chartOfAccount.create({ data: { orgId: org.id, code: "1010", name: "Till", type: "ASSET" } as never });
  const sales = await db.chartOfAccount.create({ data: { orgId: org.id, code: "4000", name: "Sales", type: "REVENUE" } as never });
  await db.journalEntry.create({
    data: {
      orgId: org.id, entryNumber: `JE-${stamp}`, date: new Date(), description: "Cash sale", status: "POSTED", totalAmount: 30000, createdById: userId,
      lines: { create: [{ accountId: cash.id, debit: 30000, credit: 0 }, { accountId: sales.id, debit: 0, credit: 30000 }] },
    } as never,
  });
  const bank = await db.bankAccount.create({ data: { orgId: org.id, name: "Main account", bankName: "Stanbic" } as never });
  await db.bankTransaction.create({ data: { orgId: org.id, bankAccountId: bank.id, date: new Date(), description: "Deposit", amount: 30000, type: "CREDIT" } as never });

  lists = (await import("@/app/api/lists/export/route")).GET as unknown as Handler;
  statements = (await import("@/app/api/finance/statements/export/route")).GET as unknown as Handler;
  orgId = org.id;
});

afterAll(async () => {
  // Journal lines hold their accounts in place, so the entries go first.
  await db.journalEntry.deleteMany({ where: { orgId } });
  await db.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId].filter(Boolean) } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
  await teardownTestDb();
});

const SENTENCE_CASE = /^[A-Z][^A-Z]*$/;

describe("the list downloads, asked for", () => {
  test("every list answers with a file: the business and the list at the top, plain headings, at least one row", async () => {
    for (const type of LIST_TYPES) {
      role = "ADMIN";
      const f = await file(lists, `/api/lists/export?type=${type}`);
      expect([type, f.res.status]).toEqual([type, 200]);
      expect(f.res.headers.get("content-type")).toContain("text/csv");
      expect(f.text.charCodeAt(0)).toBe(0xfeff);
      expect(f.about.Business).toBe("List Org");
      expect(f.about.List).toBeTruthy();
      expect(f.about["Made on"]).toContain("Africa/Kampala");
      for (const heading of f.headings) expect([type, heading, SENTENCE_CASE.test(heading) || heading === "SKU"]).toEqual([type, heading, true]);
      expect([type, f.rows.length > 0]).toEqual([type, true]);
    }
  });

  test("clients: this organisation's clients only, with what they owe", async () => {
    const f = await file(lists, "/api/lists/export?type=clients");
    expect(f.text).toContain(`Kato ${stamp}`);
    expect(f.text).not.toContain(`Stranger ${stamp}`);
    expect(f.headings).toEqual(["Name", "Organisation", "Phone", "Email", "Address", "Account number", "Created", "Jobs", "Amount owed"]);
    // 100,000 less 5,000 credited less 30,000 paid.
    expect(f.rows.find((r) => r.includes(`Kato ${stamp}`))).toMatch(/,1,65000\.00$/);
  });

  test("clients: the search on the page is the search in the file", async () => {
    const f = await file(lists, "/api/lists/export?type=clients&q=no-such-client-anywhere");
    expect(f.rows).toEqual([]);
    expect(f.about.Showing).toBe("Search: no-such-client-anywhere");
  });

  test("jobs: this organisation's jobs, and an external technician gets no file", async () => {
    role = "ADMIN";
    const f = await file(lists, "/api/lists/export?type=jobs");
    expect(f.text).toContain(`LST-${stamp}-A`);
    expect(f.text).not.toContain(`LST-${stamp}-OTHER`);
    expect(f.headings).toEqual(["Job number", "Received", "Status", "Device", "Client", "Client phone", "Assigned to", "Branch", "Client bill", "Paid", "Completed"]);
    role = "TECHNICIAN_EXTERNAL";
    const refused = await file(lists, "/api/lists/export?type=jobs");
    expect(refused.res.status).toBe(403);
    expect(refused.text).not.toContain("Kato");
    role = "ADMIN";
  });

  test("jobs: the status tab on the page narrows the file", async () => {
    const f = await file(lists, "/api/lists/export?type=jobs&status=COMPLETED");
    expect(f.text).not.toContain(`LST-${stamp}-A`);
    expect(f.about.Showing).toBe("Status: Completed");
  });

  test("money lists are closed to a role that does not see the money", async () => {
    role = "TECHNICIAN_INTERNAL";
    for (const type of ["payments", "credit-notes", "refunds", "stock-movements", "suppliers", "technician-payouts", "journal", "bank-transactions"]) {
      const f = await file(lists, `/api/lists/export?type=${type}`);
      expect([type, f.res.status]).toEqual([type, 403]);
    }
    for (const type of STATEMENT_TYPES) {
      const f = await file(statements, `/api/finance/statements/export?type=${type}`);
      expect([type, f.res.status]).toEqual([type, 403]);
    }
    // Quotations are open to a technician, as the page is, but only their own:
    // the one in this business was raised by a colleague.
    const own = await file(lists, "/api/lists/export?type=quotations");
    expect(own.res.status).toBe(200);
    expect(own.rows).toEqual([]);
    expect(own.about.Showing).toBe("Raised by you");
    role = "ADMIN";
  });

  test("an unknown list is refused, and so is nobody signed in", async () => {
    expect((await file(lists, "/api/lists/export?type=everything")).res.status).toBe(400);
    const keep = orgId;
    orgId = "";
    expect((await file(lists, "/api/lists/export?type=clients")).res.status).toBe(401);
    expect((await file(statements, "/api/finance/statements/export?type=vat")).res.status).toBe(401);
    orgId = keep;
  });
});

describe("the statement downloads, asked for", () => {
  test("every statement answers with a file that names the business, the statement, the period and the currency", async () => {
    for (const type of STATEMENT_TYPES) {
      const f = await file(statements, `/api/finance/statements/export?type=${type}`);
      expect([type, f.res.status]).toEqual([type, 200]);
      expect(f.about.Business).toBe("List Org");
      expect(f.about.Statement).toBeTruthy();
      expect(f.about.Period).toBeTruthy();
      expect(f.about.Currency).toBe("UGX");
      expect(f.headings.length).toBeGreaterThan(2);
    }
  });

  test("trial balance: the posted entry, debits equal to credits", async () => {
    const f = await file(statements, "/api/finance/statements/export?type=trial-balance");
    expect(f.rows).toContain("1010,Till,Asset,30000.00,");
    expect(f.rows).toContain("4000,Sales,Revenue,,30000.00");
    expect(f.rows.at(-1)).toBe("Total,,,30000.00,30000.00");
    expect(f.about.Balanced).toBe("Yes");
  });

  test("aged receivables: what is owed after the credit note and the part payment, in its band, this organisation only", async () => {
    const f = await file(statements, "/api/finance/statements/export?type=aged-receivables");
    expect(f.headings).toEqual(["Client", "Documents", "Not yet due", "1 to 30 days overdue", "31 to 60 days overdue", "61 to 90 days overdue", "Over 90 days overdue", "Total owed"]);
    expect(f.rows[0]).toBe(`Kato ${stamp},1,0.00,0.00,65000.00,0.00,0.00,65000.00`);
    expect(f.rows.at(-1)).toBe("Total,1,0.00,0.00,65000.00,0.00,0.00,65000.00");
    expect(f.text).not.toContain("Stranger");
    expect(f.text).not.toContain("555000");
  });
});
