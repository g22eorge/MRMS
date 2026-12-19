import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";

import { prisma } from "@/lib/prisma";

mock.module("next/cache", () => ({ unstable_cache: (fn: unknown) => fn, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} }));
const { moneyDocumentDenied } = await import("@/lib/module-access");

const stamp = Date.now();
const id = (name: string) => `org_rcpt_${name}_${stamp}`;
const sql = readFileSync("prisma/migrations/20261213180000_free_plan_invoicing_on/migration.sql", "utf8");

const make = (name: string, plan: "STARTER" | "STANDARD", modules: Array<"JOBS" | "INVOICING" | "POS">) =>
  prisma.organization.create({ data: { id: id(name), name: id(name), slug: id(name), plan, moduleGrants: { create: modules.map((module) => ({ module })) } } });

beforeAll(async () => {
  await make("repairs", "STARTER", ["JOBS"]);
  await make("has", "STARTER", ["INVOICING", "JOBS"]);
  await make("old", "STARTER", []);
  await make("paid", "STANDARD", ["JOBS"]);
  await make("till", "STANDARD", ["POS"]);
});
afterAll(async () => {
  await prisma.organization.deleteMany({ where: { id: { endsWith: `_${stamp}` } } });
});

describe("receipts on the free plan", () => {
  test("a job's receipt opens with Repairs alone; any other needs Invoicing", async () => {
    expect(await moneyDocumentDenied(id("repairs"), "job")).toBeNull();
    expect((await moneyDocumentDenied(id("repairs"), null))?.status).toBe(403);
    expect((await moneyDocumentDenied(id("till"), "job"))?.status).toBe(403);
    expect(await moneyDocumentDenied(id("has"), null)).toBeNull();
  });

  test("the documents the job page links to ask by the record's own job", () => {
    // The renderers report the job; the routes check its module before answering.
    expect(readFileSync("lib/pdf/render-payment-receipt.ts", "utf8")).toContain("jobId: payment.invoice?.job?.id ?? null");
    expect(readFileSync("app/api/payments/[id]/receipt/route.ts", "utf8")).toContain("await moneyDocumentDenied(orgId, result.jobId)");
    expect(readFileSync("lib/pdf/render-refund.ts", "utf8")).toContain("jobId: refund.invoice?.job?.id ?? null");
    expect(readFileSync("app/api/refunds/[id]/route.ts", "utf8")).toContain("await moneyDocumentDenied(orgId, result.jobId)");
    expect(readFileSync("app/api/delivery-notes/[id]/route.ts", "utf8")).toContain("await moneyDocumentDenied(orgId, note.invoice?.jobId)");
  });

  test("the migration adds Invoicing to free businesses only, records it, and runs twice safely", async () => {
    const undo = new Error("undo");
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(sql);
      await tx.$executeRawUnsafe(sql);
      const modules = async (name: string) =>
        (await tx.orgModuleGrant.findMany({ where: { orgId: id(name) } })).map((g) => g.module).sort();
      expect(await modules("repairs")).toEqual(["INVOICING", "JOBS"]);
      expect(await modules("has")).toEqual(["INVOICING", "JOBS"]);
      expect(await modules("old")).toEqual([]);
      expect(await modules("paid")).toEqual(["JOBS"]);
      const events = await tx.systemAuditEvent.findMany({ where: { orgId: { endsWith: `_${stamp}` }, action: "MODULES_SWITCHED_ON" } });
      expect(events.map((e) => e.orgId)).toEqual([id("repairs")]);
      // The scratch database is shared: its other businesses stay as they were.
      throw undo;
    }).catch((e) => { if (e !== undo) throw e; });
  });
});
