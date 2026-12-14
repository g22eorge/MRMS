/**
 * ADR-012: the bulk buttons on the invoice and quotation lists act on exactly
 * the branch the list shows. An administrator with a branch picked reminds,
 * follows up and expires that branch's records only; a person limited to a
 * branch always gets their own, whatever branch the form sends. Every action
 * returns to the list with the same branch.
 *
 * The real server actions run against the scratch database with the session
 * stubbed. Run this file on its own (bun test <file>): the module mocks below
 * are process-global. No message is sent: the invoices and quotations have no
 * client or lead, so each one the action reaches is counted as failed.
 */
import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { countOverdueInvoiceRemindersForBucket } from "@/lib/commercial/invoice-reminders";
import { countQuoteFollowUpTargets, countStaleQuotationDrafts } from "@/lib/commercial/quote-followups";
import { prisma } from "@/lib/prisma";

const stamp = `${Date.now()}`;
const orgId = `org_bpba_${stamp}`;
const otherOrgId = `org_bpba_x_${stamp}`;
const northId = `br_bpba_n_${stamp}`;
const southId = `br_bpba_s_${stamp}`;
const otherBranchId = `br_bpba_x_${stamp}`;

// Who is signed in, and in which business: changed per test.
let viewer: { id: string; role: string; branchId: string | null } = { id: "", role: "ADMIN", branchId: null };
let activeOrg = orgId;
const sessionUser = () => ({ ...viewer, orgId: activeOrg, accessMode: "FULL", permissions: [] as string[], email: "x@test.local", name: "T" });

mock.module("@/lib/org-context", () => ({
  requireOrgSession: async () => ({ user: sessionUser(), orgId: activeOrg, org: { name: "Bulk Org", baseCurrency: "UGX", timezone: "Africa/Kampala", access: {} } }),
}));
mock.module("@/lib/org-write", () => ({ assertOrgCanMutate: () => undefined }));
mock.module("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: <T,>(fn: T) => fn }));

class Redirected extends Error {
  constructor(readonly url: string) {
    super(`redirect ${url}`);
  }
}
mock.module("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Redirected(url);
  },
  permanentRedirect: (url: string) => {
    throw new Redirected(url);
  },
  notFound: () => {
    throw new Error("notFound");
  },
}));

type Action = (formData: FormData) => Promise<void>;
let remindBulk: Action;
let remindOne: Action;
let followUpBulk: Action;
let expireDrafts: Action;

const admin = () => { activeOrg = orgId; viewer = { id: `u_admin_${stamp}`, role: "ADMIN", branchId: null }; };
const limitedNorth = () => { activeOrg = orgId; viewer = { id: `u_ops_${stamp}`, role: "OPS", branchId: northId }; };

/** Run an action and read back the query of the page it returns to. */
async function run(action: Action, fields: Record<string, string>): Promise<URLSearchParams & { path: string }> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  try {
    await action(form);
  } catch (err) {
    if (err instanceof Redirected) {
      const [path, qs] = err.url.split("?");
      return Object.assign(new URLSearchParams(qs ?? ""), { path });
    }
    throw err;
  }
  throw new Error("the action did not redirect");
}

const day = 86400000;
const draftIds = { north: [`q_d_n_${stamp}`], south: [`q_d_s1_${stamp}`, `q_d_s2_${stamp}`] };

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name: "Bulk Org", slug: orgId } });
  await prisma.organization.create({ data: { id: otherOrgId, name: "Other", slug: otherOrgId } });
  await prisma.branch.create({ data: { id: northId, orgId, name: "North", isDefault: true } });
  await prisma.branch.create({ data: { id: southId, orgId, name: "South" } });
  await prisma.branch.create({ data: { id: otherBranchId, orgId: otherOrgId, name: "Elsewhere", isDefault: true } });

  // Overdue 31-60 days: one in North, two in South.
  const overdue = (id: string, branchId: string) => ({
    id, orgId, branchId, invoiceNumber: `T-BPBA-${id}`, totalAmount: 100, status: "ISSUED",
    issuedAt: new Date(Date.now() - 50 * day), dueDate: new Date(Date.now() - 45 * day),
  });
  await prisma.invoice.createMany({
    data: [overdue(`i_n_${stamp}`, northId), overdue(`i_s1_${stamp}`, southId), overdue(`i_s2_${stamp}`, southId)] as never,
  });

  // Sent quotations: one in North, two in South.
  const sent = (id: string, branchId: string) => ({ id, orgId, branchId, quoteNumber: `T-BPBA-${id}`, status: "SENT", sentAt: new Date(Date.now() - 10 * day) });
  // Stale drafts (past their validity): one in North, two in South.
  const draft = (id: string, branchId: string) => ({ id, orgId, branchId, quoteNumber: `T-BPBA-${id}`, status: "DRAFT", validUntil: new Date(Date.now() - 5 * day) });
  await prisma.quotation.createMany({
    data: [
      sent(`q_s_n_${stamp}`, northId), sent(`q_s_s1_${stamp}`, southId), sent(`q_s_s2_${stamp}`, southId),
      draft(draftIds.north[0], northId), draft(draftIds.south[0], southId), draft(draftIds.south[1], southId),
    ] as never,
  });

  ({ sendOverdueInvoiceRemindersBulkAction: remindBulk, sendOverdueInvoiceReminderAction: remindOne } = await import("@/app/(app)/documents/invoices/reminder-actions"));
  ({ sendQuoteFollowUpsBulkAction: followUpBulk, expireStaleQuotationDraftsAction: expireDrafts } = await import("@/app/(app)/documents/quotations/followup-actions"));
});

afterAll(async () => {
  await prisma.systemAuditEvent.deleteMany({ where: { orgId } }).catch(() => undefined);
  await prisma.quotation.deleteMany({ where: { orgId } });
  await prisma.invoice.deleteMany({ where: { orgId } });
  await prisma.branch.deleteMany({ where: { orgId: { in: [orgId, otherOrgId] } } });
  await prisma.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } }).catch(() => undefined);
  await prisma.$disconnect();
});

describe("remind all in bucket", () => {
  test("an administrator with a branch picked reminds that branch's invoices only, and comes back to it", async () => {
    admin();
    const back = await run(remindBulk, { aging: "31-60", returnTo: "/documents/invoices", branch: southId });
    expect(back.path).toBe("/documents/invoices");
    expect(back.get("reminderFailed")).toBe("2");
    expect(back.get("remindedBulk")).toBe("0");
    expect(back.get("branch")).toBe(southId);

    const north = await run(remindBulk, { aging: "31-60", returnTo: "/documents/invoices", branch: northId });
    expect(north.get("reminderFailed")).toBe("1");
  });

  test("with no branch, or an id that is not one of the business's branches, every branch", async () => {
    admin();
    for (const branch of ["", "no-such-branch", otherBranchId]) {
      const back = await run(remindBulk, { aging: "31-60", returnTo: "/documents/invoices", branch });
      expect(back.get("reminderFailed")).toBe("3");
      expect(back.get("branch")).toBeNull();
    }
  });

  test("a limited person's picked id is ignored: their own branch", async () => {
    limitedNorth();
    const back = await run(remindBulk, { aging: "31-60", returnTo: "/documents/invoices", branch: southId });
    expect(back.get("reminderFailed")).toBe("1");
    expect(back.get("branch")).toBeNull();
  });

  test("one invoice's reminder also comes back to the picked branch", async () => {
    admin();
    const back = await run(remindOne, { invoiceId: `i_s1_${stamp}`, returnTo: "/documents/invoices", branch: southId });
    expect(back.get("reminderError")).toBe("No client contact on invoice");
    expect(back.get("branch")).toBe(southId);
  });
});

describe("follow up all awaiting", () => {
  test("an administrator with a branch picked follows up that branch's quotations only, and comes back to it", async () => {
    admin();
    const back = await run(followUpBulk, { returnTo: "/documents/quotations", branch: southId });
    expect(back.path).toBe("/documents/quotations");
    expect(back.get("followupFailed")).toBe("2");
    expect(back.get("failed")).toStartWith("No reminders sent. 2 could not go: ");
    expect(back.get("branch")).toBe(southId);
    expect((await run(followUpBulk, { returnTo: "/documents/quotations" })).get("followupFailed")).toBe("3");
  });

  test("a limited person's picked id is ignored: their own branch", async () => {
    limitedNorth();
    const back = await run(followUpBulk, { returnTo: "/documents/quotations", branch: southId });
    expect(back.get("followupFailed")).toBe("1");
    expect(back.get("branch")).toBeNull();
  });
});

describe("expire stale drafts", () => {
  const statuses = async (ids: string[]) =>
    (await prisma.quotation.findMany({ where: { id: { in: ids } }, select: { status: true } })).map((q) => q.status);

  test("a limited person's picked id is ignored: only their own branch's drafts expire", async () => {
    limitedNorth();
    const back = await run(expireDrafts, { returnTo: "/documents/quotations", branch: southId });
    expect(back.get("expiredDrafts")).toBe("1");
    expect(await statuses(draftIds.north)).toEqual(["EXPIRED"]);
    expect(await statuses(draftIds.south)).toEqual(["DRAFT", "DRAFT"]);
  });

  test("an administrator with a branch picked expires that branch's drafts only, and comes back to it", async () => {
    admin();
    const back = await run(expireDrafts, { returnTo: "/documents/quotations", branch: southId });
    expect(back.get("expiredDrafts")).toBe("2");
    expect(back.get("saved")).toBe("2 drafts marked as expired");
    expect(back.get("branch")).toBe(southId);
    expect(await statuses(draftIds.south)).toEqual(["EXPIRED", "EXPIRED"]);
  });
});

// The own-documents rule (lib/nav/page-guards ownDocumentsOnly): someone who
// sees only the documents they raised acts only on those, and every button's
// number is what its action reaches.
describe("own documents, and button counts", () => {
  const ownOrg = `org_bpba_own_${stamp}`;
  const mainId = `br_bpba_own_${stamp}`;
  // SALES and TECH_MANAGER see only their own documents; OPS sees all.
  const seller = { id: `u_bpba_sales_${stamp}`, role: "SALES" };
  const techManager = { id: `u_bpba_tm_${stamp}`, role: "TECH_MANAGER" };
  const ops = { id: `u_bpba_ops_${stamp}`, role: "OPS" };
  const clientId = `c_bpba_${stamp}`;
  const own = { invoice: `i_own_${stamp}`, sent: `q_own_s_${stamp}`, draft: `q_own_d_${stamp}`, job: `j_own_${stamp}` };
  const as = (u: { id: string; role: string }) => { activeOrg = ownOrg; viewer = { id: u.id, role: u.role, branchId: null }; };

  beforeAll(async () => {
    await prisma.organization.create({ data: { id: ownOrg, name: "Own Org", slug: ownOrg } });
    await prisma.branch.create({ data: { id: mainId, orgId: ownOrg, name: "Main", isDefault: true } });
    for (const u of [seller, techManager, ops]) {
      await prisma.user.create({ data: { id: u.id, name: u.role, email: `${u.id}@test.local`, orgId: ownOrg, role: u.role } as never });
    }
    // No phone or email: a follow-up on a job fails without sending anything.
    await prisma.client.create({ data: { id: clientId, orgId: ownOrg, fullName: "No Contact", phone: "" } as never });

    const overdue = (id: string, by: string) => ({
      id, orgId: ownOrg, branchId: mainId, createdById: by, invoiceNumber: `T-BPBA-${id}`, totalAmount: 100, status: "ISSUED",
      issuedAt: new Date(Date.now() - 50 * day), dueDate: new Date(Date.now() - 45 * day),
    });
    await prisma.invoice.createMany({
      data: [overdue(own.invoice, techManager.id), overdue(`i_oth1_${stamp}`, ops.id), overdue(`i_oth2_${stamp}`, ops.id)] as never,
    });
    const quote = (id: string, by: string, status: "SENT" | "DRAFT") => ({
      id, orgId: ownOrg, branchId: mainId, createdById: by, quoteNumber: `T-BPBA-${id}`, status,
      ...(status === "SENT" ? { sentAt: new Date(Date.now() - 10 * day) } : { validUntil: new Date(Date.now() - 5 * day) }),
    });
    await prisma.quotation.createMany({
      data: [
        quote(own.sent, seller.id, "SENT"), quote(`q_oth_s1_${stamp}`, ops.id, "SENT"), quote(`q_oth_s2_${stamp}`, ops.id, "SENT"),
        quote(own.draft, seller.id, "DRAFT"), quote(`q_oth_d1_${stamp}`, ops.id, "DRAFT"), quote(`q_oth_d2_${stamp}`, ops.id, "DRAFT"),
      ] as never,
    });
    const job = (id: string, by: string) => ({
      id, orgId: ownOrg, branchId: mainId, jobNumber: `T-BPBA-${id}`, clientId, createdById: by,
      deviceType: "PHONE_ANDROID", brand: "B", model: "M", issueDescription: "x", status: "AWAITING_APPROVAL",
    });
    await prisma.job.createMany({ data: [job(own.job, seller.id), job(`j_oth_${stamp}`, ops.id)] as never });
  });

  afterAll(async () => {
    await prisma.systemAuditEvent.deleteMany({ where: { orgId: ownOrg } }).catch(() => undefined);
    await prisma.job.deleteMany({ where: { orgId: ownOrg } });
    await prisma.quotation.deleteMany({ where: { orgId: ownOrg } });
    await prisma.invoice.deleteMany({ where: { orgId: ownOrg } });
    await prisma.client.deleteMany({ where: { orgId: ownOrg } });
    await prisma.user.deleteMany({ where: { orgId: ownOrg } });
    await prisma.branch.deleteMany({ where: { orgId: ownOrg } });
    await prisma.organization.deleteMany({ where: { id: ownOrg } }).catch(() => undefined);
  });

  test("reminders: someone who sees only their own invoices reminds only those; the count is what is reached", async () => {
    as(techManager);
    const counted = await countOverdueInvoiceRemindersForBucket({ orgId: ownOrg, bucket: "31-60", createdById: techManager.id });
    const back = await run(remindBulk, { aging: "31-60", returnTo: "/documents/invoices" });
    expect(counted).toBe(1);
    expect(Number(back.get("remindedBulk")) + Number(back.get("reminderFailed"))).toBe(counted);

    as(ops);
    const all = await countOverdueInvoiceRemindersForBucket({ orgId: ownOrg, bucket: "31-60" });
    const backAll = await run(remindBulk, { aging: "31-60", returnTo: "/documents/invoices" });
    expect(all).toBe(3);
    expect(Number(backAll.get("remindedBulk")) + Number(backAll.get("reminderFailed"))).toBe(all);
  });

  test("follow-ups: a sales person follows up only their own quotation and job; the count is what is reached", async () => {
    as(seller);
    const counted = await countQuoteFollowUpTargets({ orgId: ownOrg, createdById: seller.id });
    expect(counted).toEqual({ quotations: 1, jobs: 1 });
    const back = await run(followUpBulk, { returnTo: "/documents/quotations" });
    const reached = ["followupBulk", "followupSkipped", "followupFailed"].reduce((sum, k) => sum + Number(back.get(k)), 0);
    expect(reached).toBe(counted.quotations + counted.jobs);

    as(ops);
    const all = await countQuoteFollowUpTargets({ orgId: ownOrg });
    expect(all).toEqual({ quotations: 3, jobs: 2 });
    const backAll = await run(followUpBulk, { returnTo: "/documents/quotations" });
    expect(["followupBulk", "followupSkipped", "followupFailed"].reduce((sum, k) => sum + Number(backAll.get(k)), 0)).toBe(5);
  });

  test("expire drafts: a sales person expires only their own; the count is what is expired", async () => {
    as(seller);
    const counted = await countStaleQuotationDrafts({ orgId: ownOrg, createdById: seller.id });
    expect(counted).toBe(1);
    const back = await run(expireDrafts, { returnTo: "/documents/quotations" });
    expect(Number(back.get("expiredDrafts"))).toBe(counted);
    const statuses = await prisma.quotation.findMany({ where: { orgId: ownOrg, status: { in: ["DRAFT", "EXPIRED"] } }, select: { id: true, status: true } });
    expect(statuses.filter((q) => q.status === "EXPIRED").map((q) => q.id)).toEqual([own.draft]);
    expect(await countStaleQuotationDrafts({ orgId: ownOrg, createdById: seller.id })).toBe(0);
    expect(await countStaleQuotationDrafts({ orgId: ownOrg })).toBe(2);
  });

  test("the pages count with the same scope the actions use", () => {
    const invoices = readFileSync("app/(app)/documents/invoices/page.tsx", "utf8");
    const quotations = readFileSync("app/(app)/documents/quotations/page.tsx", "utf8");
    expect(invoices).toMatch(/countOverdueInvoiceRemindersForBucket\(\{\s*orgId: user\.orgId,\s*bucket: bulkAgingBucket,\s*branchId: branchView\.where\.branchId \?\? null,\s*createdById: ownDocumentsOnly\(user\) \? user\.id : null,/);
    expect(invoices).toMatch(/<InvoiceOverdueReminderBulkButton aging=\{bulkAgingBucket\} count=\{bulkReminderCount\}/);
    expect(quotations).toMatch(/const bulkScope = \{ orgId: user\.orgId, branchId: branchView\.where\.branchId \?\? null, createdById: ownDocumentsOnly\(user\) \? user\.id : null \};/);
    expect(quotations).toMatch(/countQuoteFollowUpTargets\(bulkScope\)/);
    expect(quotations).toMatch(/countStaleQuotationDrafts\(bulkScope\)/);
    expect(quotations).toMatch(/<QuoteFollowUpBulkButton quotations=\{followUpTargets\.quotations\} jobs=\{followUpTargets\.jobs\}/);
  });
});

describe("a job with a sent quotation is followed up once", () => {
  const onceOrg = `org_bpba_once_${stamp}`;
  const onceBranch = `br_bpba_once_${stamp}`;
  const onceUser = `u_bpba_once_${stamp}`;
  const onceClient = `c_bpba_once_${stamp}`;
  const onceJob = `j_bpba_once_${stamp}`;
  const onceQuote = `q_bpba_once_${stamp}`;

  beforeAll(async () => {
    await prisma.organization.create({ data: { id: onceOrg, name: "Once Org", slug: onceOrg } });
    await prisma.branch.create({ data: { id: onceBranch, orgId: onceOrg, name: "Main", isDefault: true } });
    await prisma.user.create({ data: { id: onceUser, name: "Ops", email: `${onceUser}@test.local`, orgId: onceOrg, role: "OPS" } as never });
    await prisma.client.create({ data: { id: onceClient, orgId: onceOrg, fullName: "No Contact", phone: "" } as never });
    await prisma.job.create({
      data: {
        id: onceJob, orgId: onceOrg, branchId: onceBranch, jobNumber: `T-BPBA-${onceJob}`, clientId: onceClient, createdById: onceUser,
        deviceType: "PHONE_ANDROID", brand: "B", model: "M", issueDescription: "x", status: "AWAITING_APPROVAL",
      } as never,
    });
    await prisma.quotation.create({
      data: { id: onceQuote, orgId: onceOrg, branchId: onceBranch, jobId: onceJob, clientId: onceClient, quoteNumber: `T-BPBA-${onceQuote}`, status: "SENT", sentAt: new Date(Date.now() - 3 * day) } as never,
    });
  });

  afterAll(async () => {
    await prisma.systemAuditEvent.deleteMany({ where: { orgId: onceOrg } }).catch(() => undefined);
    await prisma.quotation.deleteMany({ where: { orgId: onceOrg } });
    await prisma.job.deleteMany({ where: { orgId: onceOrg } });
    await prisma.client.deleteMany({ where: { orgId: onceOrg } });
    await prisma.user.deleteMany({ where: { orgId: onceOrg } });
    await prisma.branch.deleteMany({ where: { orgId: onceOrg } });
    await prisma.organization.deleteMany({ where: { id: onceOrg } }).catch(() => undefined);
  });

  test("counted as 1 quotation and 0 jobs, and the run reaches one record", async () => {
    activeOrg = onceOrg;
    viewer = { id: onceUser, role: "OPS", branchId: null };
    expect(await countQuoteFollowUpTargets({ orgId: onceOrg })).toEqual({ quotations: 1, jobs: 0 });
    const back = await run(followUpBulk, { returnTo: "/documents/quotations" });
    const reached = ["followupBulk", "followupSkipped", "followupFailed"].reduce((sum, k) => sum + Number(back.get(k)), 0);
    expect(reached).toBe(1);
  });
});

describe("the follow-up button says what it reaches", () => {
  test("it names quotations and jobs, and carries the branch", async () => {
    const { QuoteFollowUpBulkButton } = await import("@/components/documents/QuotationFollowUpForms");
    const html = (quotations: number, jobs: number) =>
      renderToStaticMarkup(createElement(QuoteFollowUpBulkButton, { quotations, jobs, context: { returnTo: "/documents/quotations", branch: "br_1" } }));
    expect(html(3, 2)).toContain("Follow up 3 quotations and 2 jobs");
    expect(html(1, 0)).toContain("Follow up 1 quotation");
    expect(html(0, 1)).toContain("Follow up 1 job");
    // It messages customers, so pressing it asks first instead of submitting.
    expect(html(1, 0)).not.toContain('type="submit"');
    expect(html(1, 1)).toContain('<input type="hidden" name="branch" value="br_1"/>');
  });
});
