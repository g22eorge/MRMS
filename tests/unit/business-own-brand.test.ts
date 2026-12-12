/** A business on Duukar never shows Eagle Info's name, logo or address. */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { withSenderName } from "@/lib/notifications/sender";
import { sharedSenderId } from "@/lib/notifications/sms";
import { EIS_ORG_ID } from "@/lib/org";
import { linkOriginForOrg } from "@/lib/org-links";

describe("links in a business's messages", () => {
  const care = { NEXT_PUBLIC_APP_URL: "https://care.eagleinfosolutions.com", COMMERCIAL_APP_URL: "https://duukar.com" };

  test("another business's links are on Duukar even when care's process sends them", () => {
    expect(linkOriginForOrg("org_shop_2", care)).toBe("https://duukar.com");
    expect(linkOriginForOrg(EIS_ORG_ID, care)).toBe("https://care.eagleinfosolutions.com");
  });

  test("an install with one address uses it, and none means no link", () => {
    expect(linkOriginForOrg("org_shop_2", { NEXT_PUBLIC_APP_URL: "http://localhost:3000/" })).toBe("http://localhost:3000");
    expect(linkOriginForOrg("org_shop_2", {})).toBe("");
  });
});

describe("who a business's email is from", () => {
  test("its own name, on Duukar's address", () => {
    expect(withSenderName("Duukar <hello@duukar.com>", "Kato Repairs")).toBe('"Kato Repairs" <hello@duukar.com>');
    expect(withSenderName("hello@duukar.com", "Kato Repairs")).toBe('"Kato Repairs" <hello@duukar.com>');
  });

  test("a name cannot change the address or add a header", () => {
    expect(withSenderName("Duukar <hello@duukar.com>", 'A" <x@evil.test>\r\nBcc: y@evil.test')).toBe('"A x@evil.test Bcc: y@evil.test" <hello@duukar.com>');
    expect(withSenderName("Duukar <hello@duukar.com>", "  ")).toBe("Duukar <hello@duukar.com>");
  });
});

test("a text from another business is never sent as Eagle Info", () => {
  expect(sharedSenderId("org_shop_2", "EagleInfo")).toBeUndefined();
  expect(sharedSenderId("org_shop_2", "Duukar")).toBe("Duukar");
  expect(sharedSenderId(EIS_ORG_ID, "EagleInfo")).toBe("EagleInfo");
  expect(readFileSync("lib/notifications/providers.ts", "utf8")).toContain("getAtConfig(await getOrgWhatsAppConfig(orgId), orgId)");
});

describe("what other businesses see", () => {
  test("template previews use the business's own logo and neutral sample details", () => {
    expect(readFileSync("app/api/templates/preview/route.ts", "utf8")).not.toMatch(/eagle/i);
    expect(readFileSync("lib/pdf/template-preview.ts", "utf8")).not.toMatch(/eagle|\bEIS\b/i);
  });

  test("the bundled logo is only for Eagle Info, even on care's process", () => {
    expect(readFileSync("lib/pdf/pdf-utils.ts", "utf8")).toContain("if (orgId ? orgId !== EIS_ORG_ID : !isCare) return undefined;");
  });

  test("Duukar's credit line does not name Eagle Info", () => {
    expect(readFileSync("components/layout/SiteBrand.tsx", "utf8")).not.toContain("a product of");
  });
});
