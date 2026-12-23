import { describe, expect, it } from "bun:test";

import { TRADE_META_TEMPLATES, tradeMetaParams, tradeMetaPreview, tradeMetaTemplateFor } from "@/lib/notifications/trade-meta-templates";

describe("the trade WhatsApp templates for Meta", () => {
  it("follow Meta's rules: lower case names, no variable at either end or side by side, a sample each", () => {
    const names = new Set<string>();
    for (const t of TRADE_META_TEMPLATES) {
      expect(t.name).toMatch(/^[a-z0-9_]+$/);
      expect(names.has(t.name)).toBe(false);
      names.add(t.name);
      expect(t.body.trim().startsWith("{{")).toBe(false);
      expect(t.body.trim().endsWith("}}")).toBe(false);
      expect(t.body).not.toMatch(/\}\}\s*\{\{/);
      const used = [...t.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
      expect(used).toEqual(t.params.map((_, i) => i + 1));
      expect(t.samples.length).toBe(t.params.length);
      expect(tradeMetaPreview(t)).not.toContain("{{");
    }
  });

  it("speak of no device and no repair, so any trade can send them", () => {
    for (const t of TRADE_META_TEMPLATES) expect(t.body.toLowerCase()).not.toMatch(/device|repair/);
  });

  it("cover booking in, updates, ready reminders, appointments and service reminders", () => {
    for (const key of ["JOB_CREATED", "JOB_STATUS_UPDATE", "JOB_COMPLETED", "READY_FOR_PICKUP_NUDGE_1", "READY_FOR_PICKUP_NUDGE_2", "APPOINTMENT_BOOKED", "SERVICE_REMINDER"]) {
      expect(tradeMetaTemplateFor(key)).not.toBeNull();
    }
    expect(tradeMetaTemplateFor("CAMPAIGN_MESSAGE")).toBeNull();
  });

  it("send a dash for an empty value and one line for each value", () => {
    const t = tradeMetaTemplateFor("JOB_STATUS_UPDATE")!;
    expect(tradeMetaParams(t, { customerName: "Sarah", work: "order", jobNumber: "J-1", newStatusLabel: "Ready\nfor  you", trackingUrl: "", companyName: "Kato" })).toEqual([
      "Sarah",
      "order",
      "J-1",
      "Ready for you",
      "-",
      "Kato",
    ]);
  });
});
