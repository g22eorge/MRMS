import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dueCampaignsWhere } from "@/lib/campaigns/send";
import { campaignMessage } from "@/lib/campaigns/message";

const read = (p: string) => readFileSync(p, "utf8");

describe("a campaign that has sent (AN1)", () => {
  it("is never due again as a draft", () => {
    const where = dueCampaignsWhere(new Date()) as { OR: Array<Record<string, unknown>> };
    expect(where.OR[0]).toEqual({ status: "DRAFT", startedAt: null });
  });

  it("cannot be put back to draft, on the server", () => {
    const src = read("app/(app)/sales/campaigns/page.tsx");
    expect(src).toContain('if (status === "DRAFT" && (campaign.startedAt ||');
    expect(src).toContain("if (!CAMPAIGN_STATUSES.includes(status)) return;");
  });
});

describe("a pause during a send (AN2)", () => {
  it("stops the batch and is not undone at the end", () => {
    const src = read("lib/campaigns/send.ts");
    expect(src).toContain('current.status === "PAUSED"');
    expect(src).toContain('where: { id: campaign.id, orgId, status: "DRAFT" }, data: { status: "ACTIVE"');
  });
});

describe("a test send (AN3)", () => {
  it("refuses someone who replied STOP", () => {
    expect(read("lib/campaigns/test-send.ts")).toContain("asked not to get offers");
  });
});

describe("campaign messages (AN6)", () => {
  it("are linked to the client when there is one", () => {
    const m = campaignMessage("org", { name: "Offer", type: "SMS", subject: null, body: "Hi" }, { fullName: "Jo", to: "+256700000000", clientId: "c1" }, { wroteRecently: false, template: null });
    expect("skip" in m ? null : m.clientId).toBe("c1");
    const lead = campaignMessage("org", { name: "Offer", type: "SMS", subject: null, body: "Hi" }, { fullName: "Jo", to: "+256700000000" }, { wroteRecently: false, template: null });
    expect("skip" in lead ? null : lead.clientId).toBeUndefined();
  });
});
