/**
 * Follow-up dates for many leads at once, through the real server actions
 * against the scratch database: the import's date column (for new leads and
 * for numbers already in care) and the list's "Spread follow ups".
 *
 * Run this file on its own (bun test <file>): the module mocks below are
 * process-global.
 */
import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

import { prisma } from "@/lib/prisma";

const stamp = `${Date.now()}`;
const orgId = `org_lfub_${stamp}`;
const otherOrgId = `org_lfub_x_${stamp}`;
const northId = `br_lfub_n_${stamp}`;
const southId = `br_lfub_s_${stamp}`;
const adminId = `u_lfub_admin_${stamp}`;
const salesId = `u_lfub_sales_${stamp}`;
const southSalesId = `u_lfub_south_${stamp}`;

let viewer: { id: string; role: string; branchId: string | null } = { id: adminId, role: "ADMIN", branchId: null };
const sessionUser = () => ({ ...viewer, orgId, accessMode: "FULL", permissions: [] as string[], email: "x@test.local", name: "T" });

mock.module("@/lib/org-context", () => ({
  requireOrgSession: async () => ({ user: sessionUser(), orgId, org: { name: "Lead Org", baseCurrency: "UGX", timezone: "Africa/Kampala", access: {} } }),
}));
mock.module("@/lib/org-write", () => ({ assertOrgCanMutate: () => undefined }));
mock.module("@/lib/module-access", () => ({ assertModule: async () => undefined }));
mock.module("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined, unstable_cache: <T,>(fn: T) => fn }));

type Actions = typeof import("@/app/(app)/sales/actions");
let actions: Actions;

const lead = (id: string, phone: string, extra: Record<string, unknown> = {}) => ({
  id: `l_${id}_${stamp}`, orgId, branchId: northId, fullName: `Lead ${id}`, phone, ...extra,
});
const ids = (...names: string[]) => names.map((n) => `l_${n}_${stamp}`);

function csv(text: string): FormData {
  const form = new FormData();
  form.set("file", new File([text], "leads.csv", { type: "text/csv" }));
  return form;
}

// A day well ahead, so the test never runs into "the start date has passed".
const START = `${new Date().getUTCFullYear() + 1}-02-01`;

beforeAll(async () => {
  await prisma.organization.create({ data: { id: orgId, name: "Lead Org", slug: orgId } });
  await prisma.organization.create({ data: { id: otherOrgId, name: "Other", slug: otherOrgId } });
  await prisma.branch.create({ data: { id: northId, orgId, name: "North", isDefault: true } });
  await prisma.branch.create({ data: { id: southId, orgId, name: "South" } });
  await prisma.branch.create({ data: { id: `br_lfub_x_${stamp}`, orgId: otherOrgId, name: "Elsewhere", isDefault: true } });
  await prisma.user.createMany({
    data: [
      { id: adminId, name: "Admin", email: `${adminId}@example.test`, orgId, role: "ADMIN" },
      { id: salesId, name: "Agnes", email: `${salesId}@example.test`, orgId, role: "SALES" },
      { id: southSalesId, name: "South Seller", email: `${southSalesId}@example.test`, orgId, role: "SALES", branchId: southId },
    ] as never,
  });
  await prisma.lead.createMany({
    data: [
      lead("a", "0772100001"), lead("b", "0772100002"), lead("c", "0772100003", { status: "STALE" }),
      lead("d", "0772100004"), lead("e", "0772100005"), lead("won", "0772100006", { status: "WON" }),
      { ...lead("other", "0772100007"), orgId: otherOrgId, branchId: `br_lfub_x_${stamp}` },
    ] as never,
  });
  actions = await import("@/app/(app)/sales/actions");
});

afterAll(async () => {
  await prisma.leadActivity.deleteMany({ where: { lead: { orgId: { in: [orgId, otherOrgId] } } } });
  await prisma.lead.deleteMany({ where: { orgId: { in: [orgId, otherOrgId] } } });
  await prisma.auditLog.deleteMany({ where: { orgId } }).catch(() => undefined);
  await prisma.systemAuditEvent.deleteMany({ where: { orgId } }).catch(() => undefined);
  await prisma.user.deleteMany({ where: { orgId } });
  await prisma.branch.deleteMany({ where: { orgId: { in: [orgId, otherOrgId] } } });
  await prisma.organization.deleteMany({ where: { id: { in: [orgId, otherOrgId] } } }).catch(() => undefined);
  await prisma.$disconnect();
});

const followUpOf = async (id: string) => (await prisma.lead.findUnique({ where: { id }, select: { followUpAt: true } }))?.followUpAt?.toISOString() ?? null;

describe("import with a follow-up date column", () => {
  test("new leads come in with their date, and a known number only gets its new date", async () => {
    viewer = { id: adminId, role: "ADMIN", branchId: null };
    const before = await prisma.lead.count({ where: { orgId } });
    const result = await actions.importLeadsAction(
      {},
      csv(`Name,Phone,Follow up on\nNew Person,0772199001,05/02/${START.slice(0, 4)}\nLead a again,+256772100001,${START}\nLead b,0772100002,\nLead won,0772100006,${START}\n`),
    );
    expect(result).toMatchObject({ created: 1, updated: 1 });
    expect(result.skipped).toEqual([
      { line: 4, reason: "Phone 0772100002 is already a lead" },
      { line: 5, reason: "Phone 0772100006 is a won lead; no date set" },
    ]);
    expect(await prisma.lead.count({ where: { orgId } })).toBe(before + 1);
    const created = await prisma.lead.findFirst({ where: { orgId, phone: "0772199001" }, select: { followUpAt: true } });
    expect(created?.followUpAt?.toISOString()).toBe(`${START.slice(0, 4)}-02-05T09:00:00.000Z`);
    expect(await followUpOf(ids("a")[0])).toBe(`${START}T09:00:00.000Z`);
    expect(await followUpOf(ids("b")[0])).toBeNull();
    expect(await followUpOf(ids("won")[0])).toBeNull();
  });
});

describe("spread follow ups", () => {
  test("gives the ticked open leads dates a few a working day, in the order ticked, and a new owner", async () => {
    viewer = { id: adminId, role: "ADMIN", branchId: null };
    const result = await actions.spreadLeadFollowUpsAction({
      ids: [...ids("d", "c", "b", "won", "other"), "no-such-lead"],
      start: START,
      perDay: 2,
      assignedToId: salesId,
    });
    expect(result).toMatchObject({ done: 3, skipped: 3 });
    const d = await prisma.lead.findUnique({ where: { id: ids("d")[0] }, select: { followUpAt: true, assignedToId: true } });
    const c = await prisma.lead.findUnique({ where: { id: ids("c")[0] }, select: { followUpAt: true, status: true } });
    const b = await prisma.lead.findUnique({ where: { id: ids("b")[0] }, select: { followUpAt: true } });
    expect(d?.assignedToId).toBe(salesId);
    expect(d?.followUpAt?.toISOString().slice(0, 10)).toBe(c?.followUpAt?.toISOString().slice(0, 10));
    expect(b!.followUpAt!.getTime()).toBeGreaterThan(c!.followUpAt!.getTime());
    expect(c?.status).toBe("STALE"); // the date does not change its stage
    expect(await followUpOf(ids("won")[0])).toBeNull();
    expect(await followUpOf(ids("other")[0])).toBeNull();
    const notes = await prisma.leadActivity.findMany({ where: { leadId: ids("d")[0] }, select: { note: true } });
    expect(notes.map((n) => n.note).join(" | ")).toContain("given to Agnes");
  });

  test("a lead given to someone limited to another branch moves there", async () => {
    viewer = { id: adminId, role: "ADMIN", branchId: null };
    const result = await actions.spreadLeadFollowUpsAction({ ids: ids("e"), start: START, perDay: 4, assignedToId: southSalesId });
    expect(result).toMatchObject({ done: 1 });
    const e = await prisma.lead.findUnique({ where: { id: ids("e")[0] }, select: { branchId: true, assignedToId: true } });
    expect(e).toEqual({ branchId: southId, assignedToId: southSalesId });
  });

  test("refuses a past start, a bad count or someone who cannot take leads", async () => {
    viewer = { id: adminId, role: "ADMIN", branchId: null };
    expect(await actions.spreadLeadFollowUpsAction({ ids: ids("a"), start: "2020-01-01", perDay: 4 })).toEqual({ error: "The start date has passed." });
    expect(await actions.spreadLeadFollowUpsAction({ ids: ids("a"), start: START, perDay: 0 })).toMatchObject({ error: expect.stringContaining("Leads a day") });
    expect(await actions.spreadLeadFollowUpsAction({ ids: ids("a"), start: START, perDay: 4, assignedToId: "nobody" })).toEqual({ error: "That person cannot be given leads." });
    expect(await actions.spreadLeadFollowUpsAction({ ids: [], start: START, perDay: 4 })).toEqual({ error: "Tick at least one lead." });
  });

  test("a person limited to a branch changes only their branch's leads", async () => {
    viewer = { id: southSalesId, role: "SALES", branchId: southId };
    const result = await actions.spreadLeadFollowUpsAction({ ids: ids("a", "e"), start: START, perDay: 4 });
    expect(result).toMatchObject({ done: 1, skipped: 1 });
  });
});
