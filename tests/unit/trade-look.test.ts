import { describe, expect, it, mock } from "bun:test";

/**
 * Each trade's look (lib/trades/look): every trade has one, repair keeps the
 * gold, every colour reads clearly in the light and dark themes, and a trade's
 * documents take its accent only until the business picks colours of its own.
 */

mock.module("server-only", () => ({}));

const { TRADE_TEMPLATES } = await import("@/lib/trades/templates");
const { tradeAccentCss, tradeLook, tradeLookKeys } = await import("@/lib/trades/look");

function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("trade looks", () => {
  it("every trade but repair has its own look, and repair has none", () => {
    for (const t of TRADE_TEMPLATES) {
      if (t.key === "repair") expect(tradeLook(t.key)).toBeNull();
      else expect(tradeLook(t.key)).not.toBeNull();
    }
    expect(tradeLook(null)).toBeNull();
    expect(tradeLook("no-such-trade")).toBeNull();
    expect(tradeLookKeys().length).toBe(TRADE_TEMPLATES.length - 1);
  });

  it("every colour reads clearly in the light and dark themes", () => {
    const accents = new Set<string>();
    for (const key of tradeLookKeys()) {
      const look = tradeLook(key)!;
      // Dark labels on the filled accent (buttons, badges).
      expect(contrast(look.accent, "#1a1500")).toBeGreaterThanOrEqual(5);
      // The accent as text on the dark themes' panels.
      expect(contrast(look.accent, "#141414")).toBeGreaterThanOrEqual(4.5);
      expect(contrast(look.accent, "#131D33")).toBeGreaterThanOrEqual(4.5);
      // The ink as text on the light page and panels.
      expect(contrast(look.ink, "#F5F3EF")).toBeGreaterThanOrEqual(4.5);
      expect(contrast(look.ink, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
      expect(contrast(look.documentAccent, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
      accents.add(look.accent);
      expect(look.icon.length).toBeGreaterThan(0);
      expect(look.emptyJobs.title.length).toBeGreaterThan(0);
    }
    // No two trades share a colour.
    expect(accents.size).toBe(tradeLookKeys().length);
  });

  it("the style sheet sets the accent for the light page and both dark themes", () => {
    const css = tradeAccentCss(tradeLook("garage")!);
    expect(css).toContain("html:root {");
    expect(css).toContain("prefers-color-scheme: dark");
    expect(css).toContain("html.theme-blackgold {");
    expect(css).toContain("--accent: #F07C2A");
    expect(css).toContain("--dc-accent-2: #A84A0C");
    expect(css).not.toContain("undefined");
    expect(css).not.toContain("NaN");
  });
});

describe("a trade's documents", () => {
  const DATABASE_URL = process.env.DATABASE_URL;
  it.skipIf(!DATABASE_URL)("print in the trade's accent until the business picks its own", async () => {
    const { prisma } = await import("@/lib/prisma");
    const { getDocumentBrandingSettings, defaultBranding } = await import("@/lib/document-branding");
    const run = Date.now().toString(36);
    const garage = `org_trade_look_garage_${run}`;
    const repair = `org_trade_look_repair_${run}`;
    await prisma.organization.create({ data: { id: garage, name: "Look Garage", slug: `look-garage-${run}`, tradeKey: "garage" } });
    await prisma.organization.create({ data: { id: repair, name: "Look Repair", slug: `look-repair-${run}`, tradeKey: "repair" } });

    expect((await getDocumentBrandingSettings(garage)).accentColor).toBe(tradeLook("garage")!.documentAccent);
    expect((await getDocumentBrandingSettings(repair)).accentColor).toBe(defaultBranding.accentColor);

    // A colour the business chose stays.
    await prisma.documentBrandingSettings.create({ data: { id: `brand_${garage}`, orgId: garage, companyName: "Look Garage", accentColor: "#123456", secondaryColor: "#654321" } });
    const chosen = await getDocumentBrandingSettings(garage);
    expect(chosen.accentColor).toBe("#123456");
    expect(chosen.secondaryColor).toBe("#654321");
  });
});
