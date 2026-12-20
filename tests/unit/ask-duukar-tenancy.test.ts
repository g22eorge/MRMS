import { afterAll, beforeAll, describe, expect, it } from "bun:test";

import { loadBusinessDetail } from "@/lib/ai/business-detail";
import { buildBusinessDataPack } from "@/lib/ai/business-metrics";
import { retrieveAiKnowledge } from "@/lib/ai-knowledge";
import { prisma } from "@/lib/prisma";
import { mainBranch } from "./helpers";

/**
 * Everything Ask Duukar sends the AI for one business comes from that business
 * alone: its figures, the jobs it names and the notes it has written. Two
 * businesses with look-alike records, and each must see only its own. The
 * knowledge search once returned another organisation's private notes; this
 * holds the figures and the records to the same rule against a real database.
 */

const stamp = Date.now().toString(36);
const orgA = `org_askA_${stamp}`;
const orgB = `org_askB_${stamp}`;
const tenDaysAgo = new Date(Date.now() - 10 * 86_400_000);

async function seed(orgId: string, letter: "A" | "B") {
  await prisma.organization.create({ data: { id: orgId, name: `Ask tenancy ${letter}`, slug: orgId } });
  const user = await prisma.user.create({
    data: { id: `${orgId}_u`, orgId, email: `${orgId}@example.test`, name: `Ask ${letter}`, role: "ADMIN" },
  });
  const client = await prisma.client.create({ data: { orgId, fullName: `Ask client ${letter}`, phone: "0700000000" } });
  // Open and waiting for parts, so it is among the held-up jobs listed by number.
  await prisma.job.create({
    data: {
      orgId, branchId: await mainBranch(prisma, orgId), jobNumber: `${orgId}-JOB`, clientId: client.id, createdById: user.id,
      deviceType: "PHONE_ANDROID", brand: "Zebrafone", model: letter, issueDescription: "Screen",
      repairPath: "IN_HOUSE", status: "WAITING_FOR_PARTS", receivedAt: tenDaysAgo,
    } as never,
  });
  // At its reorder level, so the figures name it among the low stock.
  await prisma.part.create({
    data: { orgId, sku: `${orgId}-SKU`, name: `Zebrafinch screen ${letter}`, qtyOnHand: 0, reorderLevel: 5 } as never,
  });
  await prisma.aiKnowledgeArticle.create({
    data: { orgId, title: `Zebrafinch pricing ${letter}`, module: "finance", content: `Zebrafinch pricing note for business ${letter} only.` },
  });
}

beforeAll(async () => {
  await seed(orgA, "A");
  await seed(orgB, "B");
});

afterAll(async () => {
  await prisma.aiKnowledgeArticle.deleteMany({ where: { orgId: { in: [orgA, orgB] } } }).catch(() => {});
  await prisma.aiOrgSettings.deleteMany({ where: { orgId: { in: [orgA, orgB] } } }).catch(() => {});
  for (const id of [orgA, orgB]) await prisma.organization.delete({ where: { id } }).catch(() => {});
});

describe("Ask Duukar reads one business only", () => {
  it("the figures count and name this business's records, not the other's", async () => {
    const pack = await buildBusinessDataPack(orgA, new Date());
    const text = JSON.stringify(pack);
    expect(pack.repairs.openJobs).toBe(1);
    expect(text).toContain("Zebrafinch screen A");
    expect(text).not.toContain("Zebrafinch screen B");
  });

  it("the jobs listed by number are this business's own", async () => {
    const pack = await buildBusinessDataPack(orgA, new Date());
    const details = await loadBusinessDetail({
      orgId: orgA, baseCurrency: pack.currency, now: new Date(), modules: new Set(["JOBS", "INVOICING"]),
    });
    const jobs = details.heldUpJobs.map((job) => job.job);
    expect(jobs).toContain(`${orgA}-JOB`);
    expect(jobs).not.toContain(`${orgB}-JOB`);
    expect(JSON.stringify(details)).not.toContain(orgB);
  });

  it("the workspace notes found for a question are this business's own", async () => {
    const hits = await retrieveAiKnowledge("zebrafinch pricing", orgA, 10);
    const titles = hits.map((hit) => hit.title);
    expect(titles).toContain("Zebrafinch pricing A");
    expect(titles).not.toContain("Zebrafinch pricing B");
    expect(JSON.stringify(hits)).not.toContain("business B");
  });
});
