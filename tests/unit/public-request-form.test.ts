import { afterAll, describe, expect, it, mock } from "bun:test";
import { readFileSync } from "node:fs";

mock.module("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <T,>(fn: T) => fn }));

import { prisma } from "@/lib/prisma";
import {
  businessForPublicForm,
  offersPublicRequestForm,
  publicRequestFormFor,
  publicPosterUrl,
  publicRequestPath,
  publicRequestUrl,
  requestAlertRecipients,
  whatsAppNumberFrom,
} from "@/lib/repair-requests/public-form";
import { welcomeFirstSteps, welcomeHelp, welcomeRequestForm } from "@/lib/email";
import { EIS_ORG_ID } from "@/lib/org";

const stamp = Date.now();
const shop = `org_pf_shop_${stamp}`;
const garage = `org_pf_garage_${stamp}`;
const noRepairs = `org_pf_tills_${stamp}`;
const closed = `org_pf_closed_${stamp}`;
const env = { COMMERCIAL_APP_URL: "https://duukar.com", NEXT_PUBLIC_APP_URL: "https://care.eagleinfosolutions.com" };

afterAll(async () => {
  const ids = [shop, garage, noRepairs, closed];
  await prisma.user.deleteMany({ where: { orgId: { in: ids } } });
  await prisma.orgModuleGrant.deleteMany({ where: { orgId: { in: ids } } });
  await prisma.organization.deleteMany({ where: { id: { in: ids } } });
  await prisma.$disconnect();
});

describe("addresses", () => {
  it("Eagle's form is care's home page; every other business has its own page on the commercial site", () => {
    expect(publicRequestPath(EIS_ORG_ID, "eagle")).toBe("/#book");
    expect(publicRequestUrl(EIS_ORG_ID, "eagle", env)).toBe("https://care.eagleinfosolutions.com/#book");
    expect(publicRequestPath("org_x", "kampala-phone-clinic")).toBe("/repair/kampala-phone-clinic");
    expect(publicRequestUrl("org_x", "kampala-phone-clinic", env)).toBe("https://duukar.com/repair/kampala-phone-clinic");
  });

  it("the WhatsApp button uses the first phone number in the contact line", () => {
    expect(whatsAppNumberFrom("Tel: 0772 006344 / 0754 006344")).toBe("256772006344");
    expect(whatsAppNumberFrom("hello@shop.ug, +256 701 234567")).toBe("256701234567");
    expect(whatsAppNumberFrom("hello@shop.ug")).toBeNull();
    expect(whatsAppNumberFrom("")).toBeNull();
  });

  it("the form is offered to an active repair business with repairs switched on", () => {
    expect(offersPublicRequestForm({ isActive: true, hasJobs: true, staged: false })).toBe(true);
    expect(offersPublicRequestForm({ isActive: false, hasJobs: true, staged: false })).toBe(false);
    expect(offersPublicRequestForm({ isActive: true, hasJobs: false, staged: false })).toBe(false);
    expect(offersPublicRequestForm({ isActive: true, hasJobs: true, staged: true })).toBe(false);
  });

  it("the welcome email names the link and the poster, escaped", () => {
    const part = welcomeRequestForm({ url: "https://duukar.com/repair/a&b", posterUrl: "https://duukar.com/repair/a&b/poster" });
    expect(part).toContain("Your repair request form");
    expect(part).toContain('href="https://duukar.com/repair/a&amp;b"');
    expect(part).toContain('href="https://duukar.com/repair/a&amp;b/poster"');
    expect(part).not.toContain(">https://");
  });

  it("the welcome email's first steps open the business's own pages", () => {
    const repairs = welcomeFirstSteps("https://duukar.com", "job");
    expect(repairs).toContain("https://duukar.com/settings/branding");
    expect(repairs).toContain("https://duukar.com/settings/users");
    expect(repairs).toContain("https://duukar.com/jobs/new");
    expect(welcomeFirstSteps("https://duukar.com", "sale")).toContain("https://duukar.com/pos/till");
  });

  it("help is Duukar's WhatsApp 0772 006344 and its email; the server may set another number", () => {
    const help = welcomeHelp({});
    expect(help).toContain("https://wa.me/256772006344");
    expect(help).toContain("mailto:hello@duukar.com");
    expect(welcomeHelp({ DUUKAR_HELP_WHATSAPP: "0772 000 111" })).toContain("https://wa.me/256772000111");
  });

  it("the poster address sits beside the form's", () => {
    expect(publicPosterUrl("org_x", "kampala-phone-clinic", env)).toBe("https://duukar.com/repair/kampala-phone-clinic/poster");
  });
});

describe("which businesses have a form", () => {
  it("a repair shop has one; another trade, a business without repairs, or a closed one does not", async () => {
    await prisma.organization.createMany({
      data: [
        { id: shop, name: "PF Shop", slug: shop },
        { id: garage, name: "PF Garage", slug: garage, tradeKey: "garage" },
        { id: noRepairs, name: "PF Tills", slug: noRepairs },
        { id: closed, name: "PF Closed", slug: closed, isActive: false },
      ],
    });
    await prisma.orgModuleGrant.createMany({
      data: [
        { orgId: shop, module: "JOBS" },
        { orgId: garage, module: "JOBS" },
        { orgId: noRepairs, module: "POS" },
        { orgId: closed, module: "JOBS" },
      ],
    });

    expect((await businessForPublicForm(shop))?.id).toBe(shop);
    expect((await publicRequestFormFor(shop))?.url).toEndWith(`/repair/${shop}`);
    expect((await publicRequestFormFor(shop))?.posterUrl).toEndWith(`/repair/${shop}/poster`);
    for (const id of [garage, noRepairs, closed]) {
      expect(await businessForPublicForm(id)).toBeNull();
      expect(await publicRequestFormFor(id)).toBeNull();
    }
    expect(await businessForPublicForm(`no-such-${stamp}`)).toBeNull();
  });

  it("a new request is emailed to the business's own active administrators who have not switched it off", async () => {
    await prisma.user.createMany({
      data: [
        { id: `u_pf_a_${stamp}`, name: "Owner", email: `owner_${stamp}@example.test`, orgId: shop, role: "ADMIN" },
        { id: `u_pf_b_${stamp}`, name: "Quiet", email: `quiet_${stamp}@example.test`, orgId: shop, role: "ADMIN" },
        { id: `u_pf_c_${stamp}`, name: "Gone", email: `gone_${stamp}@example.test`, orgId: shop, role: "ADMIN", isActive: false },
        { id: `u_pf_d_${stamp}`, name: "Desk", email: `desk_${stamp}@example.test`, orgId: shop, role: "OPS" },
        { id: `u_pf_e_${stamp}`, name: "Other", email: `other_${stamp}@example.test`, orgId: garage, role: "ADMIN" },
      ],
    });
    await prisma.notificationPreferences.create({ data: { userId: `u_pf_b_${stamp}`, notifyRepairRequest: false } });

    expect(await requestAlertRecipients(shop)).toEqual([`owner_${stamp}@example.test`]);
    expect(await requestAlertRecipients(EIS_ORG_ID)).toEqual([]);
    await prisma.notificationPreferences.deleteMany({ where: { userId: `u_pf_b_${stamp}` } });
  });
});

describe("spam protection on the request API", () => {
  const s = readFileSync("app/api/repair-requests/route.ts", "utf8");
  it("every form, Eagle's too, needs a passing robot check once the keys are set (owner, 2026-12-23)", () => {
    expect(s).toContain("    if (robotCheckOn()) {");
    expect(readFileSync("app/page.tsx", "utf8")).toContain("<RepairRequestForm robotCheckSiteKey={robotCheckSiteKey()} />");
    expect(s).toContain("if (!(await robotCheckPassed(answer, ip))) {");
    // Before anything is written.
    expect(s.indexOf("robotCheckPassed(answer, ip)")).toBeLessThan(s.indexOf("createRepairRequest({"));
  });
  it("one business takes a capped number of requests an hour, whatever address they come from", () => {
    expect(s).toContain("checkRateLimit(`repair-request-org:${resolvedOrgId}`");
    expect(s.indexOf("repair-request-org:")).toBeLessThan(s.indexOf("createRepairRequest({"));
  });
});
