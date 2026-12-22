import { describe, it, expect } from "bun:test";
import { readFileSync } from "node:fs";

import { secretsMatch } from "@/lib/cron-auth";

const src = (p: string) => readFileSync(p, "utf8");

describe("cron secret compare", () => {
  it("matches only the exact secret", () => {
    expect(secretsMatch("s3cret-value", "s3cret-value")).toBe(true);
    expect(secretsMatch("s3cret-valuX", "s3cret-value")).toBe(false);
    expect(secretsMatch("s3cret", "s3cret-value")).toBe(false);
    expect(secretsMatch("", "s3cret-value")).toBe(false);
    expect(secretsMatch("s3cret-value-longer", "s3cret-value")).toBe(false);
  });

  it("uses timingSafeEqual, not !==", () => {
    const s = src("lib/cron-auth.ts");
    expect(s).toContain("timingSafeEqual");
    expect(s).not.toContain("provided !== secret");
  });
});

describe("platform console honours the forced password change", () => {
  const s = src("lib/platform-admin.ts");
  it("checkPlatformAdmin refuses a flagged user", () => {
    expect(s).toMatch(/if \(user\.mustChangePassword\) return null;/);
  });
  it("requirePlatformAdmin sends a flagged user to /change-password", () => {
    expect(s).toContain('redirect("/change-password")');
  });
});

describe("tenant resets cannot target a platform admin", () => {
  it("Settings -> Users password and two-step resets", () => {
    const s = src("app/(app)/settings/users/page.tsx");
    const pw = s.slice(s.indexOf("async function resetUserPassword"), s.indexOf("async function saveAccessChanges"));
    expect(pw).toContain("isPlatformAdminEmail(target.email)");
    const tf = s.slice(s.indexOf("async function resetUserTwoFactor"), s.indexOf("async function resetUserPassword"));
    expect(tf).toContain("isPlatformAdminEmail(target.email)");
  });
  it("Settings -> Profile admin password change", () => {
    const s = src("app/(app)/settings/profile/actions.ts");
    const fn = s.slice(s.indexOf("export async function adminChangeUserPasswordAction"));
    expect(fn.slice(0, fn.indexOf("hashPassword("))).toContain("isPlatformAdminEmail(target.email)");
  });
});

describe("mutating routes check the org can write", () => {
  const routes: Array<[string, string]> = [
    ["app/api/invoices/bulk-void/route.ts", "GENERAL"],
    ["app/api/invoices/add-payment/route.ts", "PAYMENT"],
    ["app/api/invoices/[id]/actions/route.ts", "GENERAL"],
    ["app/api/invoices/bulk-email/route.ts", "GENERAL"],
    ["app/api/invoices/bulk-whatsapp/route.ts", "GENERAL"],
    ["app/api/quotations/bulk-convert/route.ts", "GENERAL"],
    ["app/api/quotations/bulk-email/route.ts", "GENERAL"],
    ["app/api/quotations/bulk-whatsapp/route.ts", "GENERAL"],
    ["app/api/quotations/route.ts", "GENERAL"],
  ];
  for (const [path, kind] of routes) {
    it(path, () => {
      const s = src(path);
      expect(s).toContain("await requireOrgSession()");
      expect(s).not.toContain("getCurrentUserRole");
      expect(s).toContain(`assertOrgCanMutate({ access: orgSession.access, userRole: user.role, userAccessMode: user.accessMode, kind: "${kind}" })`);
      expect(s).toContain("{ status: 403 }");
    });
  }

  it("quotations POST is gated on INVOICING", () => {
    expect(src("app/api/quotations/route.ts")).toContain('apiModuleDenied(orgId, "INVOICING")');
  });

  it("saveATConfigAction checks the org can write", () => {
    const s = src("app/(app)/settings/notifications/whatsapp/actions.ts");
    const fn = s.slice(s.indexOf("export async function saveATConfigAction"));
    expect(fn.slice(0, fn.indexOf("getOrgWhatsAppConfig("))).toContain("assertOrgCanMutate(");
  });
});

describe("org WhatsApp does not borrow Eagle's env account", () => {
  it("getConfigForOrg falls back only for care", () => {
    const s = src("lib/notifications/whatsapp.ts");
    const fn = s.slice(s.indexOf("async function getConfigForOrg"), s.indexOf("async function isCareDeployment"));
    // A send naming another organisation never reaches the env account, on
    // any deployment: the worker and retry job serve every organisation.
    expect(fn).toContain("if (orgId === EIS_ORG_ID) return getConfig();");
    expect(fn).toContain("if (!orgId && (await isCareDeployment())) return getConfig();");
    expect(fn).not.toContain("orgId === EIS_ORG_ID ||");
    expect(fn).toMatch(/return null;\n\}/);
  });
});

describe("public repair-request intake", () => {
  const s = src("app/api/repair-requests/route.ts");
  it("an unknown org_slug is a 404", () => {
    expect(s).toMatch(/if \(!org \|\| !org\.isActive\) \{\s*return NextResponse\.json\(\{ success: false, error: "Shop not found" \}, \{ status: 404/);
  });
  it("outbox rows carry the org", () => {
    const wa = s.slice(s.indexOf('channel: "WHATSAPP"'));
    expect(s.indexOf('channel: "WHATSAPP"')).toBeGreaterThan(-1);
    expect(wa.slice(0, wa.indexOf("}"))).toContain("orgId: resolvedOrgId");
    const em = s.slice(s.indexOf("alertTo.map((to) => sendWithin({"));
    expect(s.indexOf("alertTo.map((to) => sendWithin({")).toBeGreaterThan(-1);
    expect(em.slice(0, em.indexOf("}, \"Email\")"))).toContain("orgId: resolvedOrgId");
    // The customer's copy goes out under the org the request was filed with.
    expect(s).toContain("confirmByEmail(shared.email, resolvedOrgId, resolvedOrgName, results)");
  });
  it("Eagle's alert inbox gets Eagle's requests only; another business's go to its own administrators", () => {
    expect(s).toMatch(/resolvedOrgId === EIS_ORG_ID\s*\? \[process\.env\.REPAIR_REQUEST_ALERT_EMAIL\]/);
    expect(s).toContain(": await requestAlertRecipients(resolvedOrgId);");
    expect(s.match(/REPAIR_REQUEST_ALERT_EMAIL/g)?.length).toBe(1);
  });
});

describe("small gates", () => {
  it("photo upload is gated on JOBS in every handler", () => {
    const s = src("app/api/upload/route.ts");
    expect(s.match(/apiModuleDenied\(orgId, "JOBS"\)/g)?.length).toBe(3);
  });
  it("branch rows are made client-safe", () => {
    expect(src("app/(app)/settings/branches/page.tsx")).toContain("branches={toClientSafe(branches)}");
  });
});

describe("inline server actions check access themselves (2026-12-07 audit)", () => {
  it("the invoice edit action reads a fresh session, the write gate, the role and own-documents scope", () => {
    const s = src("app/(app)/documents/invoices/[id]/page.tsx");
    const action = s.slice(s.indexOf("action={async (fd: FormData) => {"));
    const head = action.slice(0, action.indexOf("prisma.invoice.findFirst({\n              where: { id: fdId, orgId: orgId }"));
    expect(head).toContain("await requireOrgSession()");
    expect(head).toContain("assertOrgCanMutate(");
    expect(head).toContain("can.createInvoices(user) || can.approveInvoices(user)");
    expect(head).toContain("createdById: user.id");
  });

  it("the platform overview page guards itself, not only through its layout", () => {
    expect(src("app/(platform)/platform/page.tsx")).toContain("await requirePlatformAdmin();");
  });

  it("a portal login made during a client merge must change its password", () => {
    expect(src("app/(app)/clients/[id]/merge-actions.ts")).toContain("mustChangePassword: true");
  });
});
