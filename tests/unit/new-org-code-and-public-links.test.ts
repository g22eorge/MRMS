import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { shortDocumentCode } from "@/lib/commercial/org-number";
import { companyAddressTarget, companySiteTarget } from "@/lib/public-site";

describe("a new organisation's document code", () => {
  const none = new Set<string>();

  it("is the initials of its name", () => {
    expect(shortDocumentCode("Kampala Phone Clinic", "kampala-phone-clinic", none)).toBe("KPC");
    expect(shortDocumentCode("Eagle Info Tech Ltd.", "eagle-info-tech", none)).toBe("EITL");
    expect(shortDocumentCode("A very long business name indeed here", "a-very-long", none)).toBe("AVLBN");
  });

  it("is the first letters of a one-word name", () => {
    expect(shortDocumentCode("Fixit", "fixit", none)).toBe("FIX");
  });

  it("takes a number when another organisation has the code", () => {
    expect(shortDocumentCode("Kampala Phone Clinic", "kampala-phone-clinic", new Set(["KPC"]))).toBe("KPC2");
    expect(shortDocumentCode("Kampala Phone Clinic", "kampala-phone-clinic", new Set(["KPC", "KPC2"]))).toBe("KPC3");
  });

  it("falls back to the slug when the name gives nothing to shorten", () => {
    expect(shortDocumentCode("—", "shop-9", none)).toBe("SHOP-9");
    expect(shortDocumentCode("X", "x-repairs", none)).toBe("X-REPAIRS");
  });

  it("is chosen at sign-up against the codes in use, and nowhere else", () => {
    const onboarding = readFileSync("app/(onboarding)/onboarding/actions.ts", "utf8");
    expect(onboarding).toContain("shortDocumentCode(businessName, slug, await documentCodesInUse(tx))");
    // Two sign-ups at once wait their turn, so the second sees the first one's code.
    const lock = onboarding.indexOf("pg_advisory_xact_lock(hashtext('new-organisation-document-code'))");
    expect(lock).toBeGreaterThan(-1);
    expect(onboarding.indexOf("documentCodesInUse(tx)")).toBeGreaterThan(lock);
    // An organisation without a saved code keeps the slug code its documents already carry.
    expect(readFileSync("lib/document-branding.ts", "utf8")).toContain("defaultDocumentCodeForSlug(org.slug)");
  });
});

describe("the public company and address links", () => {
  it("go to the website in Branding, with or without https", () => {
    expect(companySiteTarget({ companyWebsite: "www.eagleinfosolutions.com" }, "https://fallback.example.org")).toBe("https://www.eagleinfosolutions.com/");
    expect(companySiteTarget({ companyWebsite: "https://eagleinfosolutions.com/repairs" })).toBe("https://eagleinfosolutions.com/repairs");
  });

  it("fall back to the configured site, then to the home page", () => {
    expect(companySiteTarget({ companyWebsite: "  " }, "https://fallback.example.org")).toBe("https://fallback.example.org/");
    expect(companySiteTarget(null, "")).toBe("/");
  });

  it("never follow something that is not a web address", () => {
    expect(companySiteTarget({ companyWebsite: "javascript:alert(1)" })).toBe("/");
    expect(companySiteTarget({ companyWebsite: "not a site" })).toBe("/");
    expect(companySiteTarget({ companyWebsite: "eagle" })).toBe("/");
  });

  it("open the Branding address on a map", () => {
    expect(companyAddressTarget({ companyAddressLine1: "Nalubega Complex, 1st Floor", companyAddressLine2: "Shop L28, Bombo Road" })).toBe(
      "https://www.google.com/maps/search/?api=1&query=Nalubega%20Complex%2C%201st%20Floor%2C%20Shop%20L28%2C%20Bombo%20Road",
    );
    expect(companyAddressTarget({ companyAddressLine1: "", companyAddressLine2: null }, "Plot 1 Kampala Road")).toBe("https://www.google.com/maps/search/?api=1&query=Plot%201%20Kampala%20Road");
    expect(companyAddressTarget(null, undefined)).toBe("/");
  });

  it("are what the two pages use", () => {
    expect(readFileSync("app/company/page.tsx", "utf8")).toContain("companySiteTarget(branding,");
    expect(readFileSync("app/address/page.tsx", "utf8")).toContain("companyAddressTarget(branding,");
  });
});
