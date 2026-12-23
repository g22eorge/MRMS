import { readFileSync } from "node:fs";
import { describe, expect, it } from "bun:test";

import { planCoversModule } from "../../lib/module-catalog";
import { modulesGainedOnSwitch, priceListIsUntouchedStarter } from "../../lib/trades/trade-switch";
import { starterPriceItems } from "../../lib/trades/workspace";

/**
 * Round 3 of the staging assessment: a console trade switch gives the
 * business what a new business of that trade starts with, and a garage can
 * email its claim pack to the insurer.
 */

const read = (p: string) => readFileSync(p, "utf8");

describe("a trade switch in the platform console", () => {
  it("adds the new trade's sign up modules the plan already covers, and no more", () => {
    // An installer starts with field visits, which need Growth.
    expect(modulesGainedOnSwitch("installer", "GROWTH")).toContain("FIELD");
    expect(modulesGainedOnSwitch("installer", "STANDARD")).not.toContain("FIELD");
    expect(modulesGainedOnSwitch("installer", "STANDARD")).toContain("INVENTORY");
    // Free plan: only free modules.
    for (const m of modulesGainedOnSwitch("garage", "STARTER")) expect(planCoversModule("STARTER", m)).toBe(true);
    // Clearing is never given the till.
    expect(modulesGainedOnSwitch("clearing", "ENTERPRISE")).not.toContain("POS");
  });

  it("swaps a starter price list nobody touched, and keeps one the business changed", () => {
    const untouched = starterPriceItems("printing").map((r) => ({ name: r.name, unit: r.unit, kind: r.kind, price: null, kitParts: null }));
    expect(priceListIsUntouchedStarter(untouched, "printing")).toBe(true);

    const priced = untouched.map((r, i) => (i === 0 ? { ...r, price: 25_000 } : r));
    expect(priceListIsUntouchedStarter(priced, "printing")).toBe(false);

    const renamed = untouched.map((r, i) => (i === 0 ? { ...r, name: "Glossy cards" } : r));
    expect(priceListIsUntouchedStarter(renamed, "printing")).toBe(false);

    const added = [...untouched, { name: "Stickers", unit: null, kind: "SERVICE", price: null, kitParts: null }];
    expect(priceListIsUntouchedStarter(added, "printing")).toBe(false);

    // No list yet: the new trade's starter list goes in.
    expect(priceListIsUntouchedStarter([], "repair")).toBe(true);
  });

  it("the console action uses both, clears a typed trade's own words, and refreshes the modules", () => {
    const actions = read("app/(platform)/platform/actions.ts");
    expect(actions).toContain("modulesGainedOnSwitch(tradeKey, before.plan)");
    expect(actions).toContain("priceListIsUntouchedStarter(priceRows, before.tradeKey)");
    expect(actions).toContain("tradeWords: Prisma.DbNull, tradeProfileId: null");
  });
});

describe("a garage's claim pack goes to the insurer by email", () => {
  it("is sent through the outbox, with the quotation attached, and written to the job's history", () => {
    const actions = read("app/(app)/jobs/[id]/trade-actions.ts");
    expect(actions).toContain("export async function sendClaimPackAction(jobId: string, to: string)");
    expect(actions).toContain('type: "CLAIM_PACK_SENT"');
    expect(actions).toContain('documentKind: "quotation" as const');
    expect(actions).toContain("if (!workspace?.insurerApproval)");
    expect(actions).toContain("if (!can.viewFinancials(user))");
    expect(read("app/(app)/jobs/[id]/claim-pack/page.tsx")).toContain("<SendClaimPackForm jobId={job.id} />");
    expect(read("prisma/schema.prisma")).toContain("  CLAIM_PACK_SENT\n}");
  });
});
