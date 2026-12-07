import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import { listJobsAwaitingInvoice, resolveJobAwaitingInvoice } from "../../lib/commercial/legacy-job-invoices";
import { prisma } from "../../lib/prisma";
import { mainBranch } from "./helpers";

const orgId = `org_lji_${Date.now().toString(36)}`;
const userId = `${orgId}_u`;
const completedAt = new Date("2026-09-10T09:00:00Z");
let clientId = "";

async function legacyJob(n: number, bill: number) {
  return prisma.job.create({
    data: {
      orgId, branchId: await mainBranch(prisma, orgId), jobNumber: `${orgId}-J${n}`, clientId, createdById: userId,
      deviceType: "PHONE_ANDROID", brand: "X", model: "Y", issueDescription: "Z",
      status: "COMPLETED", completedAt, clientBill: bill,
      // The old send path: a number on the job, no Invoice.
      invoiceNumber: `${orgId}/INV/${n}`,
    } as never,
    select: { id: true },
  });
}

const resolve = (jobId: string, decision: "PAID" | "OWED" | "WRITE_OFF", extra: { paidOn?: Date } = {}) =>
  prisma.$transaction((tx) => resolveJobAwaitingInvoice(tx, { orgId, userId, baseCurrency: "UGX", jobId, decision, ...extra }));

describe("jobs awaiting an invoice (issue #11)", () => {
  beforeAll(async () => {
    await prisma.organization.create({ data: { id: orgId, name: "Legacy invoices", slug: orgId } });
    await prisma.user.create({ data: { id: userId, orgId, email: `${orgId}@example.test`, name: "LJI", role: "ADMIN" } });
    clientId = (await prisma.client.create({ data: { orgId, fullName: "LJI client", phone: "0700000001" } })).id;
  });
  afterAll(async () => {
    // Journal lines hold their accounts (RESTRICT), so they go first.
    await prisma.journalLine.deleteMany({ where: { journalEntry: { orgId } } });
    await prisma.journalEntry.deleteMany({ where: { orgId } });
    await prisma.organization.delete({ where: { id: orgId } });
  });

  it("lists only jobs with a number, a bill and no invoice, in this organisation", async () => {
    const job = await legacyJob(1, 100_000);
    const listed = await listJobsAwaitingInvoice(prisma, orgId);
    expect(listed.map((j) => j.id)).toEqual([job.id]);
    expect(await listJobsAwaitingInvoice(prisma, "org_someone_else")).toEqual([]);
  });

  it("PAID issues the invoice under the job's number and records the payment on the date given", async () => {
    const job = await legacyJob(2, 250_000);
    const paidOn = new Date("2026-09-12T12:00:00Z");
    const result = await resolve(job.id, "PAID", { paidOn });
    expect(result).toEqual({ status: "RESOLVED", decision: "PAID", invoiceNumber: `${orgId}/INV/2` });
    const invoice = await prisma.invoice.findFirst({ where: { orgId, jobId: job.id }, include: { payments: true } });
    expect(invoice?.status).toBe("PAID");
    expect(invoice?.payments).toHaveLength(1);
    expect(invoice?.payments[0]?.amount).toBe(250_000);
    expect(invoice?.payments[0]?.method).toBe("CASH");
    expect(invoice?.payments[0]?.receivedAt?.toISOString()).toBe(paidOn.toISOString());
    expect((await prisma.job.findUnique({ where: { id: job.id }, select: { clientPaid: true } }))?.clientPaid).toBe(true);
  });

  it("PAID with no date uses the day the job was completed", async () => {
    const job = await legacyJob(3, 80_000);
    await resolve(job.id, "PAID");
    const payment = await prisma.payment.findFirst({ where: { orgId, invoice: { jobId: job.id } } });
    expect(payment?.receivedAt?.toISOString()).toBe(completedAt.toISOString());
  });

  it("OWED issues the invoice unpaid", async () => {
    const job = await legacyJob(4, 120_000);
    expect((await resolve(job.id, "OWED")).status).toBe("RESOLVED");
    const invoice = await prisma.invoice.findFirst({ where: { orgId, jobId: job.id }, include: { payments: true } });
    expect(invoice?.status).toBe("ISSUED");
    expect(invoice?.totalAmount).toBe(120_000);
    expect(invoice?.payments).toHaveLength(0);
  });

  it("WRITE_OFF cancels the invoice with a credit note and records no money", async () => {
    const job = await legacyJob(5, 40_000);
    expect((await resolve(job.id, "WRITE_OFF")).status).toBe("RESOLVED");
    const invoice = await prisma.invoice.findFirst({ where: { orgId, jobId: job.id }, include: { payments: true, creditNotes: true } });
    expect(invoice?.status).toBe("PAID");
    expect(invoice?.payments).toHaveLength(0);
    expect(invoice?.creditNotes.map((c) => c.totalAmount)).toEqual([40_000]);
    expect(invoice?.creditNotes[0]?.reason).toBe("Written off");
  });

  it("a second decision on the same job finds nothing to resolve", async () => {
    const job = await legacyJob(6, 60_000);
    await resolve(job.id, "OWED");
    expect(await resolve(job.id, "PAID")).toEqual({ status: "NOT_FOUND" });
    expect(await prisma.payment.count({ where: { orgId, invoice: { jobId: job.id } } })).toBe(0);
  });

  it("refuses a job in another organisation", async () => {
    const job = await legacyJob(7, 60_000);
    const result = await prisma.$transaction((tx) =>
      resolveJobAwaitingInvoice(tx, { orgId: "org_someone_else", userId, baseCurrency: "UGX", jobId: job.id, decision: "PAID" }),
    );
    expect(result).toEqual({ status: "NOT_FOUND" });
    expect(await prisma.invoice.count({ where: { jobId: job.id } })).toBe(0);
  });

  it("a finished job never invoiced is listed and invoiced under a new number; an open one is not (owner 2026-12-08)", async () => {
    const make = async (n: number, status: string) =>
      (await prisma.job.update({ where: { id: (await legacyJob(n, 70_000)).id }, data: { invoiceNumber: null, status: status as never }, select: { id: true } })).id;
    const finished = await make(8, "DELIVERED");
    const open = await make(9, "IN_REPAIR");

    const listed = (await listJobsAwaitingInvoice(prisma, orgId)).map((j) => j.id);
    expect(listed).toContain(finished);
    expect(listed).not.toContain(open);
    expect((await listJobsAwaitingInvoice(prisma, orgId)).find((j) => j.id === finished)?.invoiceNumber).toBe("");

    const result = await resolve(finished, "OWED");
    expect(result.status).toBe("RESOLVED");
    const invoice = await prisma.invoice.findFirst({ where: { orgId, jobId: finished }, select: { status: true, totalAmount: true, invoiceNumber: true } });
    expect(invoice).toMatchObject({ status: "ISSUED", totalAmount: 70_000 });
    expect(result.status === "RESOLVED" && result.invoiceNumber).toBe(invoice?.invoiceNumber);
    expect(await resolve(open, "OWED")).toEqual({ status: "NOT_FOUND" });
  });
});
